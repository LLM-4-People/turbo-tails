import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createArtwork } from '../public/artwork.js'
import { createRenderer } from '../public/gpu.js'
import { createGraphics } from '../public/graphics.js'
import { sceneLoader } from '../public/loading.js'
import { createSchedule, link } from '../public/programs.js'

test('a renderer shares texture requests and reuses fetched bytes on image fallback', async () => {
  const files = []
  const data = new Blob(['pixels'])
  const session = new AbortController()
  const { signal } = session
  const bitmap = { width: 1, close() { this.width = 0 } }
  const window = {
    URL,
    async fetch(path, options) {
      files.push(path)
      assert.equal(options.signal, signal)
      return { ok: true, blob: async () => data }
    },
    Image: class {
      async decode() {
        this.decoded = true
      }
    },
    async createImageBitmap(source, options) {
      assert.equal(source, data)
      assert.deepEqual(options, { premultiplyAlpha: 'none' })
      return bitmap
    },
  }
  const { art, decode } = createArtwork(window, signal)
  await Promise.all([decode(['grid2']), decode(['grid2', 'horizon'])])
  assert.equal(art.grid2, bitmap)
  window.createImageBitmap = async () => {
    throw Error('Unsupported image format')
  }
  await decode(['tempest'])
  assert.ok(art.tempest.decoded)
  assert.match(art.tempest.src, /^blob:/)
  // The panorama already belongs to the CSS image cache.
  assert.equal(art.horizon.src, 'art/horizon.avif')
  window.createImageBitmap = undefined
  await decode(['wilds'])
  assert.equal(art.wilds.src, 'art/wilds.avif')
  assert.deepEqual(files, ['art/grid2.avif', 'art/tempest.avif'])
  art.vehicle = () => {}
  session.abort()
  assert.equal(bitmap.width, 0)
  assert.deepEqual(art, {})
})

test('a closed renderer discards late textures without cancelling a second renderer or its retries', async () => {
  const first = new AbortController(), second = new AbortController()
  const started = Promise.withResolvers(), late = Promise.withResolvers()
  const image = Promise.withResolvers()
  let tries = 0, releases = 0
  const window = {
    Image: class {
      decode() { return image.promise }
      removeAttribute(key) {
        assert.equal(key, 'src')
        image.reject(Error('Image removed'))
      }
    },
    async fetch(url, { signal }) {
      if (signal === second.signal && !tries++) return { ok: false }
      return { ok: true, blob: async () => signal }
    },
    async createImageBitmap(signal) {
      if (signal === first.signal) {
        started.resolve()
        return late.promise
      }
      return { width: 1, close() { releases++ } }
    },
  }
  const a = createArtwork(window, first.signal), b = createArtwork(window, second.signal)
  const bitmap = a.decode(['places'])
  const html = a.decode(['grid'])
  await started.promise
  await assert.rejects(b.decode(['places']), /Unable to load places/)
  await b.decode(['places'])
  first.abort()
  late.resolve({ close() { releases++ } })
  for (const result of [html, bitmap, a.decode(['grid'])])
    await assert.rejects(result, { name: 'AbortError' })
  assert.deepEqual(a.art, {})
  assert.equal(b.art.places.width, 1)
  assert.equal(releases, 1)
  second.abort()
  assert.equal(releases, 2)
})

const compiler = {
  createShader: () => ({}),
  createProgram: () => ({}),
  shaderSource() {},
  compileShader() {},
  attachShader() {},
  detachShader() {},
  deleteShader() {},
  deleteProgram() {},
}

test('shader linking yields between synchronous jobs and preserves parallel batching', async () => {
  let frame = 0
  const yieldFrame = createSchedule({ requestAnimationFrame: cb => queueMicrotask(() => cb(++frame)) })
  const sources = [['v', 'a'], ['v', 'b'], ['v', 'c']]
  for (const parallel of [false, true]) {
    frame = 0
    const links = []
    const finishes = []
    const compiled = new Set(), attached = new Set(), active = []
    const gl = {
      LINK_STATUS: 1,
      getExtension: () => parallel ? { COMPLETION_STATUS_KHR: 2 } : null,
      ...compiler,
      compileShader(shader) {
        assert.equal(compiled.has(shader), false)
        compiled.add(shader)
      },
      attachShader(program, shader) {
        assert.ok(compiled.has(shader))
        const link = { program, shader }
        attached.add(link)
      },
      detachShader(program, shader) {
        const link = [...attached].find(item => item.program === program && item.shader === shader)
        assert.ok(attached.delete(link))
      },
      deleteShader(shader) {
        assert.ok(compiled.delete(shader))
        assert.ok([...attached].every(item => item.shader !== shader))
      },
      linkProgram: () => links.push(frame),
      isContextLost: () => false,
      getProgramParameter(program, key) {
        if (key === 2) return frame >= 3
        assert.equal(key, 1)
        finishes.push(frame)
        return true
      },
      useProgram(program) { active.push(program) },
    }
    const programs = await link(gl, sources, yieldFrame)
    assert.equal(programs.length, 3)
    assert.equal(active.length, 1)
    assert.equal(compiled.size, 0)
    assert.equal(attached.size, 0)
    assert.deepEqual(links, parallel ? [0, 0, 0] : [0, 1, 2])
    assert.deepEqual(finishes, parallel ? [3, 3, 3] : [1, 2, 3])
  }
})

test('shader stages belong to a single context and release on error or cancellation', async () => {
  const sources = [['v', 'a'], ['v', 'b'], ['v', 'a']]
  for (const issue of ['cancel', 'lost', 'link']) {
    const stages = new Set(), pending = new Set()
    const gl = {
      ...compiler,
      LINK_STATUS: 1,
      getExtension: () => ({ COMPLETION_STATUS_KHR: 2 }),
      linkProgram(program) { pending.add(program) },
      compileShader(shader) { stages.add(shader) },
      isContextLost: () => issue === 'lost',
      getProgramParameter(program, key) { return key === 2 },
      getShaderInfoLog: () => '',
      getProgramInfoLog: () => 'Broken link',
      deleteProgram(program) { assert.ok(pending.delete(program)) },
      deleteShader(shader) { assert.ok(stages.delete(shader)) },
    }
    const result = link(gl, sources, async () => {
      assert.equal(stages.size, 3)
      assert.equal(pending.size, 3)
      if (issue === 'cancel') throw Error('cancel')
    })
    await assert.rejects(result, new RegExp(issue))
    assert.equal(stages.size, 0)
    assert.equal(pending.size, 0)
  }
})

function rendererSession(failure) {
  const session = new AbortController()
  const requests = []
  let prepared = false
  const window = {
    Image: class {
      async decode() {
        requests.push(this.src)
        if (this.src === failure) {
          failure = undefined
          throw Error('Connection interrupted')
        }
      }
      removeAttribute() {}
    },
  }
  window.document = {
    defaultView: window,
    createElement() {
      return { setAttribute() {}, getContext: () => null }
    },
  }
  const studio = { cast: {}, setupStudio() { prepared = true }, yieldFrame: async () => {} }
  const canvas = { ownerDocument: window.document }
  const graphics = createGraphics({ window, signal: session.signal, canvas, studio, controls: {} })
  return { session, requests, graphics, get prepared() { return prepared } }
}

test('scene progress and regional installation belong to each renderer', async () => {
  const a = rendererSession(), b = rendererSession()
  const first = a.graphics.loadScene(0)
  assert.equal(a.graphics.loadScene(6), first)
  assert.equal(a.graphics.sceneProgress(6).stage, 'textures')
  await Promise.all([first, b.graphics.loadScene(3)])
  assert.equal(a.graphics.sceneReady(6), true)
  assert.equal(a.graphics.sceneReady(3), false)
  assert.equal(b.graphics.sceneReady(6), false)
  assert.equal(b.graphics.sceneProgress(9).stage, 'ready')
  assert.equal(new Set(a.requests).size, a.requests.length)
  a.session.abort()
  assert.equal(a.graphics.sceneReady(0), false)
  await assert.rejects(a.graphics.loadScene(), { name: 'AbortError' })
  assert.equal(b.graphics.sceneReady(3), true)
  await b.graphics.loadScene()
  assert.equal(b.graphics.sceneReady(), true)
  assert.equal(new Set(b.requests).size, b.requests.length)
  b.session.abort()
})

test('cancelling a cold start never installs a course or prepares a new studio', async () => {
  const state = rendererSession()
  const region = state.graphics.loadScene(7)
  state.session.abort()
  await Promise.all([state.graphics.ready, region].map(p => assert.rejects(p, { name: 'AbortError' })))
  assert.equal(state.graphics.sceneReady(7), false)
  assert.equal(state.prepared, false)
})

test('a late atlas failure leaves the next screen alone and reports an active retry', async () => {
  const { promise: ready, reject } = Promise.withResolvers()
  const notices = []
  const loader = sceneLoader({
    modal: {
      ownerDocument: { defaultView: { setTimeout() {}, clearTimeout() {}, cancelAnimationFrame() {} } },
      querySelector() {}, hasAttribute() { return false },
    },
    graphics: { ready, loadScene: () => ready, sceneReady: () => false, sceneProgress: () => ({ retryable: true }) },
    notice: text => notices.push(text),
  })
  const start = () => assert.fail('failed image started a race')
  loader.wait(0, {}, start)
  assert.equal(loader.cancel(), true)
  reject(Error('Offline'))
  await new Promise(setImmediate)
  assert.deepEqual(notices, [])
  loader.wait(0, {}, start)
  await new Promise(setImmediate)
  assert.equal(notices.length, 1)
})

test('a shared atlas retries once on departure and reuses both regions and the studio', async () => {
  const file = 'art/surfaces.avif'
  const { graphics, session, requests } = rendererSession(file)
  const original = graphics.ready
  await assert.rejects(graphics.loadScene(), /Connection interrupted/)
  assert.equal(graphics.sceneProgress().retryable, true)
  const before = requests.length
  // A preview can change rapidly as the player browses. It cannot trigger retries.
  await assert.rejects(graphics.loadScene(0), /Connection interrupted/)
  assert.equal(requests.length, before)
  const launch = graphics.loadScene(undefined, true)
  const next = graphics.ready
  assert.notEqual(original, next)
  await Promise.all([launch, graphics.loadScene(3, true), next])
  assert.deepEqual(requests.slice(before), [file])
  assert.equal(graphics.ready, next)
  assert.equal(graphics.sceneReady(), true)
  assert.equal(graphics.sceneProgress().stage, 'ready')
  session.abort()
})

test('a failed region retries only its missing texture and leaves installed courses playable', async () => {
  const { graphics, session, requests } = rendererSession('art/wilds.avif')
  await graphics.loadScene(0)
  await assert.rejects(graphics.loadScene(3), /Connection interrupted/)
  assert.equal(graphics.sceneProgress(3).retryable, true)
  assert.equal(graphics.sceneProgress(3).stage, 'failed')
  assert.equal(graphics.sceneProgress(0).stage, 'ready')
  const count = requests.length
  await graphics.loadScene(9)
  assert.deepEqual(requests.slice(count), ['art/wilds.avif'])
  assert.equal(graphics.sceneReady(), true)
  assert.equal(graphics.sceneProgress(3).stage, 'ready')
  session.abort()
})

test('failed WebGL warmup releases the context and stops outstanding shader or atlas work', async () => {
  for (const shaderFailure of [true, false]) {
    const images = Promise.withResolvers(), frame = Promise.withResolvers()
    const { signal } = new AbortController()
    let surfaces = 0, releases = 0, queries = 0
    const gl = {
      ...compiler,
      MAX_TEXTURE_SIZE: 1,
      getParameter(param) { return param === this.MAX_TEXTURE_SIZE ? 2048 : [2048, 2048] },
      linkProgram() {
        if (shaderFailure) throw Error('Shader unavailable')
      },
      isContextLost() { return false },
      getExtension(name) {
        return name === 'WEBGL_lose_context' ? { loseContext() { releases++ } } : null
      },
      getProgramParameter() { queries++ },
    }
    const document = {
      defaultView: {},
      createElement() {
        surfaces++
        return { setAttribute() {}, getContext: () => gl, remove() {} }
      },
    }
    const canvas = { ownerDocument: document }
    const studio = { yieldFrame: () => frame.promise }
    const warmup = createRenderer(canvas, { document }, images.promise, () => {}, studio, signal)
    if (!shaderFailure) images.reject(Error('Image unavailable'))
    await assert.rejects(warmup, shaderFailure ? /Shader unavailable/ : /Image unavailable/)
    assert.equal(releases, 1)
    // Resolve the other job only after the failed context is gone.
    images.resolve()
    frame.resolve()
    await new Promise(setImmediate)
    assert.equal(surfaces, 1)
    assert.equal(queries, 0)
  }
})
