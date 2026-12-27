import { buildModel, meshKey } from './driver-model.js'

// One worker and one copy of each mesh serve every view in a session.
// The worker transfers its buffers so it must never cache a sent mesh.
export function createCast({ window = globalThis, idleMs = 9000 } = {}) {
  const models = [], chassis = [], shells = []
  let warm, builder, timer, ready
  let building = false, lazy = false, disposed = false

  function model(id, detail) {
    if (!disposed) return models[meshKey(id, detail)] ??= buildModel(id, detail)
  }

  function release() {
    if (timer !== undefined) window.clearTimeout(timer)
    timer = undefined
    if (!builder) return
    builder.onmessage = builder.onerror = builder.onmessageerror = null
    builder.terminate()
    builder = undefined
  }

  function failed() {
    lazy = true
    release()
    ready?.()
    ready = undefined
    building = false
  }

  // A module can load without installing a message handler. Give each
  // reply a full foreground interval, even on a slow or suspended phone.
  function watch() {
    if (timer !== undefined) window.clearTimeout(timer)
    timer = undefined
    if (!builder) return
    const busy = ready || building
    if (!busy || !window.document?.hidden)
      timer = window.setTimeout(busy ? failed : release, idleMs)
  }
  window.document?.addEventListener?.('visibilitychange', watch)

  function dispatch(job) {
    if (lazy || disposed) return
    try {
      if (!builder) {
        const { Worker } = window
        const worker = new Worker(new URL('./sculptor.js', import.meta.url), { type: 'module' })
        builder = worker
        worker.onerror = worker.onmessageerror = () => {
          if (builder === worker) failed()
        }
        worker.onmessage = ({ data }) => {
          if (builder !== worker) return
          if (!data) {
            ready?.()
            ready = undefined
          } else if (data.car !== undefined) {
            if (!data.mesh) return failed()
            if (data.detail === undefined) chassis[data.car] = data.mesh
            else shells[meshKey(data.car, data.detail)] = data.mesh
            building = false
          } else models[data.key] ??= data.mesh
          watch()
        }
      }
      builder.postMessage(job)
      watch()
    } catch {
      failed()
    }
  }

  function prepareModels(first = 0) {
    return warm ??= new Promise(resolve => {
      if (lazy || disposed) return resolve()
      ready = resolve
      dispatch(first)
    })
  }

  // Queue one build at a time. The next frame requests whichever
  // carousel entry or free-camera view is still visible.
  function request(car, detail, build) {
    if (disposed) return
    const shell = detail !== undefined
    const cache = shell ? shells : chassis
    const key = shell ? meshKey(car, detail) : car
    if (cache[key]) return cache[key]
    if (!building && !lazy && detail !== 0) {
      building = true
      dispatch(shell ? { car, detail } : { car })
    }
    // Hover only prefetches. The free camera needs a visible shell
    // immediately, so keep using the nearest available level meanwhile.
    if (!build) return
    if (lazy) return cache[key] = build(car, detail)
    if (!shell) return
    for (let level = detail - 1; level > 0; level--) {
      const lower = shells[meshKey(car, level)]
      if (lower) return lower
    }
    return shells[meshKey(car, 0)] ??= build(car, 0)
  }

  const requestKart = (car, build) => request(car, undefined, build)

  function available(id, detail) {
    return !disposed && (lazy || !!models[meshKey(id, detail)])
  }

  function dispose() {
    if (disposed) return
    disposed = true
    window.document?.removeEventListener?.('visibilitychange', watch)
    release()
    ready?.()
    ready = undefined
    models.length = chassis.length = shells.length = 0
  }

  return { model, available, prepareModels, requestKart, requestShell: request, dispose }
}
