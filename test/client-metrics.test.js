import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInNewContext } from 'node:vm'
import { countViews, measureFrames } from '../scripts/frame-meter.js'
import { footprint, graphics, telemetry, transfers } from '../scripts/client-metrics.js'

test('the meter counts final views by shadow detail and ignores offscreen and preview draws', () => {
  class Drawing {
    canvas = { id: 'world' }
    viewport() {}
    bindFramebuffer() {}
    drawArrays() {}
  }
  const world = new Drawing(), preview = new Drawing()
  preview.canvas.id = 'garage'
  const read = countViews(Drawing.prototype)
  function paint(edge) {
    world.bindFramebuffer(0, {})
    world.viewport(0, 0, edge, edge)
    world.viewport(0, 0, 640, 360)
    preview.bindFramebuffer(0, null)
    preview.drawArrays()
    world.drawArrays()
    world.bindFramebuffer(0, null)
    world.drawArrays()
  }
  paint(1024)
  const first = read()
  paint(512)
  paint(1024)
  assert.deepEqual(first, { 1024: 1 })
  assert.deepEqual(read(), { 1024: 2, 512: 1 })
})

test('frame pacing distinguishes repeated animation timestamps, missed draws and split seats', async () => {
  async function sample(seats, repeat, skip, draws = seats) {
    let index = -1, now = 0
    const gl = {
      drawingBufferWidth: 3840, drawingBufferHeight: 2160, canvas: { id: 'world' },
      viewport() {}, drawArrays() {}, bindFramebuffer() {}, isContextLost: () => false, getError: () => 0,
    }
    const context = {
      document: {
        querySelector: () => ({ getContext: () => gl, isConnected: true }),
        getElementById: () => ({ width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }),
        body: { classList: { contains: () => true } },
      },
      performance: { now: () => now },
      requestAnimationFrame(callback) {
        const t = ++index * 1000 / 60
        if (!skip || index % 2 === 0) for (let i = 0; i < draws; i++) {
          now = t + i
          gl.bindFramebuffer(0, {})
          gl.viewport(0, 0, 1024, 1024)
          gl.bindFramebuffer(0, null)
          gl.drawArrays()
        }
        now = t + seats
        callback(repeat ? Math.floor(index / 2) * 1000 / 30 : t)
      },
    }
    // Both scripts run in the page realm. Ensure they remain self-contained.
    const viewCount = runInNewContext('(' + countViews + ')', context)(gl)
    return runInNewContext('(' + measureFrames + ')', context)({ seats, ms: 1000, viewCount })
  }
  // A single view per callback would otherwise pass as 30 full split frames.
  await assert.rejects(sample(2, false, false, 1), /Incomplete draw sample/)
  for (const seats of [1, 2]) {
    const repeated = await sample(seats, true, false)
    assert.equal(repeated.fps, 60)
    assert.equal(repeated.raf.count, 60)
    assert.equal(repeated.raf.nonAdvancing, 30)
    assert.equal(repeated.raf.over25ms, 30)
    assert.equal(repeated.raf.withoutDraw, 0)
    assert.equal(repeated.submissions.p50ms, 16.67)
    const skipped = await sample(seats, false, true)
    assert.equal(skipped.fps, 30)
    assert.equal(skipped.raf.withoutDraw, 30)
    assert.equal(skipped.raf.nonAdvancing, 0)
    assert.equal(skipped.raf.p50ms, 16.67)
    assert.equal(skipped.submissions.p50ms, 33.33)
    assert.equal(skipped.submissions.over25ms, 29)
  }
})

test('a new page and every new race require their own start and acknowledged state', () => {
  const page = new EventEmitter(), observe = telemetry(page)
  function connect() {
    const ws = new EventEmitter()
    page.emit('websocket', ws)
    return packet => ws.emit('framereceived', { payload: JSON.stringify(packet) })
  }
  const start = { type: 'start', seed: 7, slot: 0 }
  const state = { type: 'state', cars: [{}], tick: 2104, ack: [1293] }
  const cold = connect()
  cold(start)
  cold(state)
  assert.equal(observe().ack, 1293)
  const warm = connect()
  assert.equal(observe().tick, undefined)
  warm(state)
  assert.equal(observe().count, 0)
  warm(start)
  cold(state)
  assert.equal(observe().ack, undefined)
  assert.equal(observe().generation, 2)
  warm({ ...state, tick: -120, ack: [1] })
  assert.equal(observe().tick, -120)
  assert.equal(observe().count, 1)
  warm(start)
  assert.equal(observe().generation, 3)
  assert.equal(observe().tick, undefined)
  page.emit('pageerror', Error('render failed'))
  assert.throws(observe, /render failed/)
})

test('traffic windows separate HTTP, cached responses, and WebSocket traffic', () => {
  const server = new EventEmitter(), read = transfers(server)
  const socket = { bytesRead: 60, bytesWritten: 120 }
  const ws = { bytesRead: 47, bytesWritten: 112 }
  server.emit('connection', socket)
  const get = (status) => {
    const response = { writeHead(code) { return code } }
    server.emit('request', { url: '/example', socket }, response)
    assert.equal(response.writeHead(status, { 'Content-Length': 20 }), status)
  }
  get(200)
  const first = read()
  assert.equal(first.httpBodyBytes, 20)
  assert.deepEqual(first.httpSocket, { uploadBytes: 60, downloadBytes: 120 })
  server.emit('connection', ws)
  server.emit('upgrade', {}, ws)
  get(304)
  socket.bytesWritten += 70
  socket.bytesRead += 93
  const next = read()
  assert.deepEqual(next.httpSocket, { uploadBytes: 93, downloadBytes: 70 })
  assert.equal(next.uploadBytes, 140)
  assert.equal(next.downloadBytes, 182)
  assert.equal(next.httpBodyBytes, 0)
  assert.equal(read().downloadBytes, 0)
  server.emit('upgrade', {}, socket)
  assert.throws(read, /mixed game and HTTP/)
})

test('missing GPU details and software rasterizers are distinct from hardware', () => {
  assert.deepEqual(graphics(), { renderer: null, gpu: null, webgl: null })
  const devices = [{ deviceString: 'ANGLE (GPU)' }]
  const featureStatus = { webgl2: 'enabled' }
  assert.deepEqual(graphics({ devices, featureStatus }), {
    renderer: devices[0].deviceString, gpu: devices, webgl: 'enabled',
  })
  for (const glRenderer of ['ANGLE (Vulkan, SwiftShader Device)', 'Mesa llvmpipe']) {
    assert.deepEqual(graphics({ devices, auxAttributes: { glRenderer } }), {
      renderer: glRenderer, gpu: null, webgl: null,
    })
  }
})

test('profile sizes count nested HTTP cache once and skip Chromium singleton links', t => {
  const profile = mkdtempSync(join(tmpdir(), 'turbo-tails-profile-'))
  t.after(() => rmSync(profile, { recursive: true, force: true }))
  const cache = join(profile, 'Default', 'Cache', 'Cache_Data')
  mkdirSync(cache, { recursive: true })
  writeFileSync(join(cache, 'index'), '1234567')
  writeFileSync(join(profile, 'Default', 'Preferences'), '123')
  if (process.platform === 'linux') {
    symlinkSync(cache, join(profile, 'LinkedCache'))
    symlinkSync('missing', join(profile, 'SingletonSocket'))
  }
  assert.deepEqual(footprint(profile), { profileBytes: 10, cacheBytes: 7 })
  assert.deepEqual(footprint(join(profile, 'missing')), { profileBytes: null, cacheBytes: null })
})
