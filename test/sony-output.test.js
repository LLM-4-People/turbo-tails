import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { crc32 } from 'node:zlib'
import { device, input } from './sony-fixture.js'
import { sonyFilters, sonyInput, sonyOutput } from '../public/sony-output.js'

test('allow only declared Sony IDs with a matching output channel and a usable payload', () => {
  const ids = [0x05c4, 0x09cc, 0x0ce6, 0x0df2]
  assert.deepEqual(
    sonyFilters.map((f) => f.productId).sort((a, b) => a - b),
    ids
  )
  assert.ok(sonyFilters.every((f) => f.vendorId === 0x054c))
  const sense = device(0x0ce6, 0x31, 77)
  assert.ok(sonyOutput({ ...sense, collections: [{ children: sense.collections }] }).wireless)
  for (const d of [
    null,
    { ...sense, vendorId: 0x045e },
    { ...sense, collections: [] },
    { ...sense, collections: [{ inputReports: [{ reportId: 0x31 }] }] },
    { ...sense, collections: [...sense.collections, ...device(0x0ce6, 2).collections] },
    device(0x0ce6, 0x31, 76),
    device(0x0ce6, 0x11),
    device(0x05c4, 0x02),
    device(0x0268, 0x05),
  ])
    assert.equal(sonyOutput(d), null)
})

test('USB motor flags and channel order on both generations, including stop and out-of-range input', () => {
  for (const [id, reportId, prefix, length] of [
    [0x05c4, 0x05, [1, 0, 0], 31],
    [0x09cc, 0x05, [1, 0, 0], 31],
    [0x0ce6, 0x02, [3, 0], 47],
    [0x0df2, 0x02, [3, 0], 47],
  ]) {
    const output = sonyOutput(device(id, reportId, length))
    assert.equal(output.reportId, reportId)
    assert.equal(output.wireless, false)
    for (const [args, expected] of [
      [
        [1, 0.5, 9],
        [128, 255],
      ],
      [
        [0.1, 0.9],
        [230, 26],
      ],
      [
        [-0.5, 1.1],
        [255, 0],
      ],
      [
        [2, -1],
        [0, 255],
      ],
      [
        [NaN, Infinity],
        [0, 0],
      ],
      [[], [0, 0]],
    ]) {
      const bytes = new Uint8Array(length)
      bytes.set([...prefix, ...expected])
      assert.deepEqual(output.encode(...args), bytes)
    }
  }
})

test('Bluetooth motor reports cover all sequence values, clamp magnitudes and sign even the stop', () => {
  for (const [name, ids, reportId, checksum] of [
    ['DualSense', [0x0ce6, 0x0df2], 0x31, 0x4a4b8134],
    ['DualShock 4', [0x05c4, 0x09cc], 0x11, 0x3a16be19],
  ]) {
    for (const id of ids) {
      const output = sonyOutput(device(id, reportId, 77))
      assert.equal(output.reportId, reportId)
      assert.equal(output.wireless, true)
      const early = output.encode(1, 0.5)
      for (let sequence = 0; sequence <= 32; sequence++) {
        for (const on of [true, false]) {
          const prefix = name === 'DualSense' ? [(sequence % 16) * 16, 16, 3, 0] : [196, 0, 1, 0, 0]
          const packet = new Uint8Array(77)
          packet.set(prefix)
          if (on) packet.set([128, 255], prefix.length)
          const crc = crc32(Uint8Array.of(0xa2, reportId, ...packet.subarray(0, 73)))
          new DataView(packet.buffer).setUint32(73, crc, true)
          assert.deepEqual(output.encode(on ? 2 : 0, on ? 0.5 : 0, sequence), packet)
        }
      }
      // An in-flight buffer must remain unchanged by the following effect.
      assert.equal(new DataView(early.buffer).getUint32(73, true), checksum)
    }
  }
})

const pressed = (state) => state.buttons.flatMap((button, i) => (button.pressed ? [i] : []))

test('DualSense 0x31 preserves Chrome axes, trigger pressure, buttons and diagonal directions', () => {
  const state = sonyInput(0x31, input({ 1: 0, 2: 255, 3: 255, 4: 0, 5: 30, 6: 31 }))
  assert.deepEqual(state.axes, [-1, 1, 1, -1])
  assert.deepEqual(pressed(state), [7])
  assert.deepEqual(state.buttons[6], { value: 30 / 255, touched: true, pressed: false })
  assert.equal(state.buttons[7].value, 31 / 255)
  assert.deepEqual(pressed(sonyInput(0x31, input({ 5: 255, 6: 255 }))), [6, 7])
  const slots = [...state.buttons]
  for (const [byte, expected] of [
    [8, [2, 0, 1, 3]],
    [9, [4, 5, null, null, 8, 9, 10, 11]],
    [10, [16, 17, null, null, null, null, null, null]],
  ]) {
    expected.forEach((index, bit) => {
      const mask = 1 << bit
      const packet = input({ [byte]: byte === 8 ? (mask << 4) | 8 : mask })
      assert.equal(sonyInput(0x31, packet, state), state)
      assert.deepEqual(pressed(state), index === null ? [] : [index])
    })
  }
  const directions = [[12], [12, 15], [15], [13, 15], [13], [13, 14], [14], [12, 14]]
  for (let hat = 0; hat < 16; hat++) {
    sonyInput(0x31, input({ 8: hat }), state)
    assert.deepEqual(pressed(state), directions[hat] || [])
  }
  assert.ok(slots.every((button, i) => button === state.buttons[i]))
  assert.ok(state.buttons.every((b) => b.value === 0 && !b.touched && !b.pressed))
})

test('a controller report from a second window keeps its own buffer offset and length', () => {
  const source = input({ 1: 255, 6: 192 })
  const report = runInNewContext('new DataView(source.buffer, source.byteOffset, source.byteLength)', { source })
  assert.equal(report instanceof DataView, false)
  assert.deepEqual(sonyInput(0x31, report), sonyInput(0x31, source))
})

test('input errors discard the whole packet without changing another valid frame', () => {
  const first = input({ 8: 0x28, 9: 0x44, 10: 3, 5: 138 })
  const state = sonyInput(0x31, first)
  const prior = structuredClone(state)
  assert.deepEqual(pressed(state), [0, 6, 10, 16, 17])
  assert.equal(sonyInput(1, first, state), null)
  assert.equal(sonyInput(0x31, null, state), null)
  assert.equal(sonyInput(0x31, new Uint8Array(77), state), null)
  assert.equal(sonyInput(0x31, new DataView(first.buffer, 5, 76), state), null)
  for (let i = 0; i < 77; i++) {
    const corrupt = input()
    corrupt.setUint8(i, corrupt.getUint8(i) ^ 128)
    assert.equal(sonyInput(0x31, corrupt, state), null)
  }
  assert.deepEqual(state, prior)
})
