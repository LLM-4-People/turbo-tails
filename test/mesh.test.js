import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectedStrip } from '../public/environment.js'
import { unitRing, vectorAt } from '../public/mesh.js'
import { rgb, shaderPalette, stride, surfaceBuffer } from '../public/stream.js'

test('lighting and texture palettes preserve RGB order and their selected precision', () => {
  for (let i = 0; i < 256; i++) {
    const bytes = [i, 255 - i, (i * 41) % 256]
    const color = bytes.reduce((value, byte) => value * 256 + byte)
    assert.deepEqual(rgb(color), bytes.map(byte => byte / 255))
  }
  const colors = [[0x00ff80, 0x0f80ff], [0xff8040, 0x000001]]
  assert.equal(shaderPalette('mist', colors, 0),
    'const vec3 mist[2]=vec3[2](vec3(0.000,1.000,0.502),vec3(1.000,0.502,0.251));')
  assert.equal(shaderPalette('light', colors, 1, true),
    'const vec3 light[2]=vec3[2](vec3(15,128,255)/255.,vec3(0,0,1)/255.);')
})

test('shared mesh rings close exactly one turn and keep their samples read-only', () => {
  for (const steps of [3, 6, 7, 24]) {
    const points = unitRing(steps)
    assert.equal(points.length, steps + 1)
    assert.equal(unitRing(steps), points)
    assert.ok(Object.isFrozen(points))
    for (const [i, p] of points.entries()) {
      assert.ok(Object.isFrozen(p))
      assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-12)
      if (i) {
        const [x, y] = points[i - 1]
        assert.ok(x * p[1] > y * p[0])
      }
    }
    assert.ok(Math.abs(points.at(-1)[1]) < 1e-12)
    assert.equal(points.at(-1)[0], 1)
  }
})

test('retained meshes and overflow vertices never alias the streaming pool', () => {
  const pool = []
  const point = vectorAt(pool, 0)
  assert.equal(vectorAt(pool, 0), point)
  assert.notEqual(vectorAt([], 0), point)
  assert.notEqual(vectorAt(undefined, 0), vectorAt(undefined, 0))
  const far = Number.MAX_SAFE_INTEGER
  assert.notEqual(vectorAt(pool, far), vectorAt(pool, far))
  assert.deepEqual(Object.keys(pool), ['0'])
})

test('each view reuses exactly two projected edges and resamples both after a seek', () => {
  const key = Symbol('strip'), world = { shift: 4 }
  let samples = 0
  function point(view, row, out = []) {
    samples++
    out[0] = row + view.shift
    return out
  }
  const { first, last } = projectedStrip(world, key, point, 0, 3)
  const next = projectedStrip(world, key, point, 3, 6)
  assert.equal(samples, 3)
  assert.equal(next.first, last)
  assert.equal(next.last, first)
  const seek = projectedStrip(world, key, point, 24, 27)
  assert.equal(samples, 5)
  assert.deepEqual([seek.first, seek.last], [[28], [31]])
  const profile = {}
  projectedStrip(world, key, point, 27, 30, profile)
  assert.equal(samples, 7, 'changing profile resamples both rows even on a shared edge')
  projectedStrip(world, key, point, 30, 33, profile)
  assert.equal(samples, 8)
  const copy = structuredClone(world)
  assert.deepEqual(copy, { shift: 4 })
  assert.notEqual(projectedStrip(copy, key, point, 24, 27).first, seek.first)
})

test('short surface indices preserve all four corners across pages and split passes', () => {
  const capacity = 32768
  const main = []
  let page = main, pattern, draws, cursor, active
  const buffers = [], allocation = [], uploads = []
  const gl = {
    TRIANGLES: 4, UNSIGNED_SHORT: 5123,
    ARRAY_BUFFER: 34962, ELEMENT_ARRAY_BUFFER: 34963,
    createBuffer() {
      const buffer = {}
      buffers.push(buffer)
      return buffer
    },
    getError: () => 0,
    createVertexArray: () => [],
    bindVertexArray(value) { page = value ?? main },
    bindBuffer(target, handle) {
      if (target === this.ARRAY_BUFFER) active = handle
      else assert.equal(handle, buffers[1])
    },
    bufferData(target, value) {
      if (target === this.ARRAY_BUFFER) allocation.push(value)
      else pattern = value
    },
    bufferSubData(target, offset, value, start, count) {
      assert.equal(active, buffers[0])
      assert.equal(target, this.ARRAY_BUFFER)
      assert.equal(offset, 0)
      assert.equal(start, 0)
      assert.ok(count * value.BYTES_PER_ELEMENT <= allocation.at(-1))
      uploads.push(count)
    },
    enableVertexAttribArray() {},
    vertexAttribPointer(index, _size, _type, _unit, pitch, offset) {
      assert.equal(pitch, stride * 4)
      page[index] = offset
    },
    vertexAttribIPointer(index, _size, _type, pitch, offset) {
      this.vertexAttribPointer(index, 1, 0, false, pitch, offset)
    },
    drawElements(kind, count, type, offset) {
      assert.equal(kind, this.TRIANGLES)
      assert.equal(type, this.UNSIGNED_SHORT)
      assert.equal(count % 6, 0)
      assert.ok(count > 0)
      const base = page[0]
      assert.deepEqual(page, [base, base + 12, base + 16, base + 28])
      const start = offset / pattern.BYTES_PER_ELEMENT
      assert.ok(start + count <= pattern.length)
      for (let i = start; i < start + count; i++) {
        const corner = [0, 1, 2, 0, 2, 3][cursor % 6]
        assert.equal(pattern[i] + base / (4 * stride), 4 * Math.floor(cursor / 6) + corner)
        cursor++
      }
      draws++
    },
  }
  const data = new Int32Array(capacity * 4 * stride)
  const { upload, elements: emit } = surfaceBuffer(gl, data)
  assert.ok(pattern instanceof Uint16Array && !pattern.includes(65535))
  assert.ok(pattern.byteLength <= capacity * 6)
  const faces = pattern.length / 6
  const first = faces * 4 * stride
  upload(0)
  upload(first)
  assert.deepEqual(allocation, [first * data.BYTES_PER_ELEMENT])
  active = null
  upload(first + 4 * stride)
  upload(data.length)
  assert.deepEqual(allocation, [first * data.BYTES_PER_ELEMENT, data.byteLength])
  assert.deepEqual(uploads, [first, first + 4 * stride, data.length])
  for (const [first, end, calls] of [
    [0, faces, 1], [0, capacity, 3], [faces - 1, faces + 1, 2],
    [faces + 43, 2 * faces, 1], [capacity - 1, capacity, 1], [1, 10, 1],
  ]) {
    draws = 0
    cursor = first * 6
    emit(cursor, end * 6)
    assert.equal(cursor, end * 6)
    assert.equal(draws, calls)
    assert.equal(page, main)
  }
  for (const [message, failure] of [
    [/could not grow/, { getError: () => 0x0505 }],
    [/vertex array unavailable/, { createVertexArray: () => null }],
  ]) {
    buffers.length = 0
    const second = surfaceBuffer({ ...gl, ...failure }, data)
    assert.throws(() => second.upload(data.length), message)
  }
  assert.throws(() => surfaceBuffer({ ...gl, createBuffer: () => null }, data), /buffers unavailable/)
})
