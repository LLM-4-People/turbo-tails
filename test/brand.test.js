import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { crc32, inflateSync } from 'node:zlib'

const asset = name => readFileSync(new URL('../public/art/' + name, import.meta.url))

// Reverse the generated Sub rows independently of the build compressor.
function inspectPng(png, size, alpha) {
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  let cursor = 8
  const chunk = name => {
    const start = cursor + 4
    const end = start + 4 + png.readUInt32BE(cursor)
    assert.equal(png.toString('ascii', start, start + 4), name)
    assert.equal(crc32(png.subarray(start, end)), png.readUInt32BE(end))
    cursor = end + 4
    return png.subarray(start + 4, end)
  }
  const header = chunk('IHDR')
  assert.equal(header.readUInt32BE(), size)
  assert.equal(header.readUInt32BE(4), size)
  assert.deepEqual([...header.subarray(8)], [8, alpha ? 6 : 2, 0, 0, 0])
  const rows = inflateSync(chunk('IDAT'))
  assert.equal(chunk('IEND').length, 0)
  assert.equal(cursor, png.length)
  const channels = alpha ? 4 : 3
  const stride = 1 + size * channels
  assert.equal(rows.length, size * stride)
  for (let offset = 0; offset < rows.length; offset += stride) {
    assert.equal(rows[offset], 1)
    for (let i = offset + 1 + channels; i < offset + stride; i++) rows[i] += rows[i - channels]
  }
  const pixel = (x, y) => rows.readUIntBE(1 + stride * y + channels * x, channels)
  const corner = pixel(0, 0)
  for (const x of [0, size - 1]) for (const y of [0, size - 1]) assert.equal(pixel(x, y), corner)
  if (alpha) assert.equal(corner & 255, 0)
  assert.equal(pixel(size / 2, size / 4), alpha ? 0xffffffff : 0xffffff)
  assert.notEqual(pixel(size / 2, 3 * size / 4), corner)
}

test('the touch icon and every ICO entry decode at the advertised size with intact corners', () => {
  inspectPng(asset('apple-touch-icon.png'), 180, false)
  const ico = asset('favicon.ico')
  const sizes = [16, 32, 48]
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, sizes.length, 0])
  let pos = 6 + sizes.length * 16
  for (const [index, size] of sizes.entries()) {
    const entry = 6 + 16 * index
    assert.deepEqual([...ico.subarray(entry, entry + 8)], [size, size, 0, 0, 1, 0, 32, 0])
    assert.equal(ico.readUInt32LE(entry + 12), pos)
    const end = pos + ico.readUInt32LE(entry + 8)
    inspectPng(ico.subarray(pos, end), size, true)
    pos = end
  }
  assert.equal(pos, ico.length)
})
