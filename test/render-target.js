import { createRenderer } from '../public/gpu.js'
import { createStudio } from '../public/studio.js'
import { createVehicle } from '../public/vehicle.js'

// A CPU-only target for the same renderer used in a browser. Record just
// the API calls that matter to a test, including all indexed passes.
export async function renderTarget(hooks, clock = performance, vehicle = createVehicle()) {
  const session = new AbortController()
  const noop = () => {}, handle = () => ({})
  const gl = new Proxy({
    MAX_TEXTURE_SIZE: 1, MAX_VIEWPORT_DIMS: 2, FRAMEBUFFER_COMPLETE: 3,
    getParameter: key => key === 1 ? 4096 : [4096, 4096],
    getProgramParameter: () => true, getUniformLocation: (_, key) => key,
    checkFramebufferStatus: () => 3, fenceSync: handle,
    get drawingBufferWidth() { return this.canvas.width },
    get drawingBufferHeight() { return this.canvas.height },
    ...hooks,
  }, { get: (target, key) => target[key] ?? (key.startsWith('create') ? handle : noop) })
  const ctx = new Proxy({ getImageData: handle }, { get: (target, key) => target[key] ?? noop })
  const window = { performance: clock, requestAnimationFrame: cb => queueMicrotask(cb) }
  const document = {
    defaultView: window,
    createElement: () => ({
      setAttribute: noop, addEventListener: noop, remove: noop,
      getContext(type) {
        if (type === '2d') return ctx
        gl.canvas = this
        return gl
      },
    }),
  }
  const canvas = { ownerDocument: document, width: 640, height: 360, before: noop }
  const image = { width: 960 }
  const art = {
    document, vehicle, material: () => 0, flag: noop,
    garden: image, props: image, places: image,
  }
  const studio = createStudio({ window, signal: session.signal })
  const gpu = await createRenderer(canvas, art, Promise.resolve(), noop, studio, session.signal)
  await gpu.install(0)
  return {
    gpu, gl, canvas,
    dispose() {
      gpu.dispose()
      session.abort()
    },
  }
}
