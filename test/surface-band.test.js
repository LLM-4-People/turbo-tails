import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor } from '../public/camera.js'
import { rescueTicks } from '../public/branches.js'
import { createGame } from '../public/game.js'
import { ink, stride } from '../public/stream.js'
import { createVehicle, paint } from '../public/vehicle.js'
import { renderTarget } from './render-target.js'
import { panelMap } from './panel-map.js'

test('indexed vehicle rows preserve every corner and active shader input', async t => {
  const render = createVehicle()
  let batch, calls, rows = 0, wheels = 0
  function vehicle(draw, ...args) {
    const original = draw.quad.band
    assert.equal(typeof original, 'function')
    draw.quad.band = batch ? (...row) => {
      if (row[4]) {
        if (row[7]) wheels++
        else rows++
      }
      original(...row)
    } : undefined
    const result = render(draw, ...args)
    draw.quad.band = original
    return result
  }
  const { gpu, gl, canvas, dispose } = await renderTarget({}, performance, vehicle)
  t.after(dispose)
  const panels = panelMap()
  gl.bindVertexArray = panels.bindVertexArray
  gl.vertexAttribPointer = panels.vertexAttribPointer
  gl.bufferSubData = (_, offset, words, first, count) => {
    calls.bytes += count * words.BYTES_PER_ELEMENT
    if (words instanceof Uint16Array) {
      assert.equal(offset, first * 2)
      panels.load(words, first, count)
      return
    }
    panels.reset()
    calls.faces = count / (4 * stride)
    calls.data = words.slice(first, first + count)
  }
  gl.drawElements = (_, count, type, offset) => {
    panels.draw(count, offset)
    calls.indices += count
  }
  const w = createGame(311, { circuit: 1, racers: 12 }, [{}])
  const [p] = w.players
  function frame(fast) {
    batch = fast
    calls = { indices: 0, bytes: 0 }
    gpu.frame(canvas.width, canvas.height, w.track, 2)
    gpu.view(0, false, false, w, p, 1280, cameraFor(w.track, p))
    calls.faces += panels.saved
    return { ...calls, points: new Float32Array(calls.data.buffer) }
  }
  for (const car of paint.keys()) {
    w.tick = 531 + car
    for (const r of w.players) {
      r.car = (car + r.id) % paint.length
      r.d = 12.41 * car + 4.78 * r.id
      r.steer = Math.sin(car + r.id)
      r.v = 57.3
      r.rescue = [0, rescueTicks, 68, 39][r.car % 4]
      r.coastAlpha = r.id % 3 === 1 ? .53 : 1
    }
    const reference = frame(false), actual = frame(true)
    assert.ok(actual.bytes < reference.bytes)
    assert.equal(actual.indices, reference.indices)
    assert.equal(actual.faces, reference.faces)
    for (let i = 0; i < reference.faces * 4; i++) {
      const a = panels.vertex(i >> 2, i & 3) * stride, b = i * stride
      for (let j = 0; j < stride; j++) {
        if (actual.data[a + j] === reference.data[b + j]) continue
        // Only neutral paint U may differ. Negative U denotes a pearl
        // finish, U above 1.5 a bevel. Tyres keep both exact coordinates.
        assert.equal(j, 4, 'vertex ' + i + ', car ' + car)
        assert.equal(reference.data[b + 3] >> 24, -5)
        assert.equal(reference.points[b + j], 1)
        assert.equal(actual.points[a + j], 0)
      }
    }
  }
  assert.ok(rows > 0 && wheels > 0)
})

test('the panel page retains only matching layouts and falls back at a UV seam or index limit', async t => {
  const marker = 0x285617, normal = [0, 1, 0], uv = [-1, 0, 1, 1]
  const strip = Array.from({ length: 22 }, (_, i) => ({ p: [i, .5, 8], n: normal }))
  let emit, vertices, updates
  const { gpu, gl, canvas, dispose } = await renderTarget({}, performance, ({ quad }) => {
    function row(count, phase) {
      const wheel = phase !== undefined
      quad.band(strip, 0, count + 1, count + 1, 1, marker, wheel ? -6 : -5, wheel, uv, phase)
    }
    const face = () => quad(normal, normal, normal, normal, marker, -5)
    emit(row, face)
  })
  t.after(dispose)
  gl.bufferSubData = (_, offset, data, first, count) => {
    if (data instanceof Uint16Array) {
      assert.equal(offset, first * 2)
      updates.push([first / 6, count / 6])
    } else vertices = data.subarray(first, first + count)
  }
  const w = createGame(701, { circuit: 2 }, [{}])
  w.players.length = 1
  const [p] = w.players
  function view(scene, expected) {
    emit = scene
    updates = []
    gpu.frame(canvas.width, canvas.height, w.track, 2)
    gpu.view(0, false, false, w, p, 1280, cameraFor(w.track, p))
    assert.deepEqual(updates, expected)
  }
  const original = (row, face) => { row(6); face(); row(8, 4) }
  view(original, [[0, 15]])
  view((row, face) => { face(); original(row, face) }, [])
  view((row, face) => { row(6); face(); row(8) }, [[6, 9]])
  view(row => row(6), [])
  view(original, [[6, 9]])
  view(row => row(10, 3.6), [])
  const values = new Float32Array(vertices.buffer)
  const start = vertices.findIndex((word, i) => i % stride === 3 && word === ink(-6, marker)) - 3
  assert.ok(start >= 0)
  assert.equal(values[start + 10 * stride + 5], Math.fround(2.4 - 3.6 + 1.2))
  assert.equal(values[start + 12 * stride + 5], 0)
  // The last row beyond the short page must be ordinary quads.
  const capacity = 0xffff >> 2
  view(row => { for (let i = 0; i <= capacity; i += 3) row(3) }, [[0, capacity]])
  const end = vertices.findLastIndex((word, i) => i % stride === 3 && word === ink(-5, marker)) - 3
  assert.equal(values[end - 2 * stride + 4], 1)
  view(original, [[0, 15]])
})
