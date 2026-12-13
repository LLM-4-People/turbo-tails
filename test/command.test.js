import test from 'node:test'
import assert from 'node:assert/strict'
import { createInputEncoder, decodeInput } from '../public/command.js'
import { cleanInput } from '../public/game.js'

test('digital and analogue controls preserve every axis, action and acknowledgement exactly', () => {
  const encodeInput = createInputEncoder()
  const commands = [
    { steer: 0, gas: 0, brake: false, drift: false, use: false },
    { steer: 1, gas: 1, brake: true, drift: true, use: true },
    { steer: -1, gas: 1, brake: 1, drift: false, use: true },
    { steer: -0, gas: 0, brake: false, drift: true, use: false },
    { steer: 0, gas: -0, brake: -0, drift: false, use: false },
    { steer: Math.SQRT1_2, gas: 0.523456789, brake: 0.048, drift: false, use: true },
  ]
  for (const seq of [1, 255, 2047, 2048, 65534, 65535, 65536, Number.MAX_SAFE_INTEGER]) {
    for (const input of commands) {
      const data = encodeInput(seq, input)
      const expected = { type: 'input', seq, input }
      assert.deepEqual(decodeInput(data), expected)
      assert.deepEqual(decodeInput(data.buffer), expected)
      const padded = new Uint8Array(data.length + 6)
      padded.set(data, 3)
      assert.deepEqual(decodeInput(padded.subarray(3, -3)), expected)
      assert.deepEqual(JSON.parse(encodeInput(seq, input, false)), JSON.parse(JSON.stringify(expected)))
    }
  }
  assert.equal(encodeInput(1, commands[1]).byteLength, 3)
  assert.equal(encodeInput(1, commands.at(-1)).byteLength, 27)
})

test('short inputs preserve every stick exponent and reject partial or padded samples', () => {
  const encode = createInputEncoder()
  for (let power = -15; power <= 0; power++) {
    for (const sign of [-1, 1]) {
      for (const drift of [true, false]) {
        const steer = sign * (2 - Number.EPSILON) * 2 ** power
        const input = { gas: 1, steer, drift, use: false, brake: false }
        for (const seq of [1, 2047, 2048]) {
          const data = encode(seq, input)
          assert.equal(data.length, seq < 2048 ? 9 : 11)
          assert.deepEqual(decodeInput(data), { type: 'input', seq, input })
        }
      }
    }
  }
  for (const steer of [0, 1, -1, -0, 0.375, 2 ** -16, Number.MIN_VALUE]) {
    const input = { gas: 1, steer, brake: false, drift: false, use: false }
    const bytes = encode(1234, input)
    assert.deepEqual(decodeInput(bytes), { type: 'input', seq: 1234, input })
    if (Object.is(steer, 0) || Math.abs(steer) === 1) assert.equal(bytes.length, 2)
    for (let i = 0; i < bytes.length; i++)
      assert.throws(() => decodeInput(bytes.subarray(0, i)), RangeError)
    assert.throws(() => decodeInput(Uint8Array.of(...bytes, 0)), RangeError)
  }
})

test('continuous mixed steering saves bytes while preserving taps and drifting', () => {
  const encode = createInputEncoder()
  let bytes = 0
  for (let seq = 1; seq <= 1800; seq++) {
    const steer = seq % 2 ? Math.sin(seq / 18) * 0.44 : (seq % 3) - 1
    const input = { steer, gas: 1, brake: false, drift: steer > 0.4, use: seq % 41 === 0 }
    const data = encode(seq, input)
    assert.deepEqual(decodeInput(data), { type: 'input', seq, input })
    bytes += data.byteLength
  }
  assert.ok(bytes < 10800, 'Expected under six bytes per sample, sent ' + bytes)
})

test('controls reject malformed frames and still pass through the game input limits', () => {
  const encodeInput = createInputEncoder()
  const data = encodeInput(9, { steer: 100, gas: -1, brake: 2 })
  for (let i = 0; i < data.byteLength; i++)
    assert.throws(() => decodeInput(data.subarray(0, i)), RangeError)
  assert.throws(() => decodeInput(Uint8Array.of(...data, 1)), RangeError)
  assert.throws(() => decodeInput(Uint8Array.of(0, 0, 0)), RangeError)
  assert.throws(() => encodeInput(0.1, {}), RangeError)
  assert.deepEqual(cleanInput(decodeInput(data).input), {
    steer: 1, gas: 0, brake: 1, drift: false, use: false,
  })
})

test('control encoders own their scratch space and queued frames retain their bytes', () => {
  const first = createInputEncoder()
  const second = createInputEncoder()
  const controls = { gas: 1, brake: 0.5, drift: true, use: false }
  let nested
  const data = first(123, {
    ...controls,
    get steer() {
      nested = second(456, { steer: -1 })
      return 0.375
    },
  })
  first(Number.MAX_SAFE_INTEGER, { brake: 1, gas: 0.1 })
  second(1, {})
  assert.deepEqual(decodeInput(data), { type: 'input', seq: 123, input: { ...controls, steer: 0.375 } })
  assert.deepEqual(decodeInput(nested), {
    type: 'input',
    seq: 456,
    input: { steer: -1, gas: 0, brake: false, drift: false, use: false },
  })
})
