import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cars } from '../public/track.js'
import { createCast } from '../public/cast.js'
import { frontTrack, rearTrack, frontAxle, rearAxle } from '../public/chassis.js'
import { garageModel, kartView } from '../public/garage.js'
import { artwork } from '../public/showroom.js'
import { studioFrame } from '../public/joints.js'
import { kartBadge } from '../scripts/rally.js'
import { materials, vertexStride, jointOf, surfaceOf, meshIndices } from '../public/sculpt.js'

// A single still supplies the rail, room roster, gallery cards and the
// loading turntable. Keep its silhouette clear of neighbouring tiles.
function checkBadge(id, v) {
  const { camera, zoom } = kartBadge(id)
  const b = new Float32Array(studioFrame(...camera))
  const lights = [{ x: 0, y: 0, n: 0 }, { x: 0, y: 0, n: 0 }]
  let left = 1, right = -1, top = 1, bottom = -1
  for (let i = 0; i < v.length; i += vertexStride) {
    const x = v[i], y = v[i + 1], z = v[i + 2]
    const scale = zoom / (x * b[2] + y * b[6] + z * b[10] + b[14])
    const u = (x * b[0] + y * b[4] + z * b[8] + b[12]) * scale
    const w = -(x * b[1] + y * b[5] + z * b[9] + b[13]) * scale
    left = Math.min(left, u)
    right = Math.max(right, u)
    top = Math.min(top, w)
    bottom = Math.max(bottom, w)
    if (z <= 1.25 || materials[surfaceOf(v[i + 3])] !== 'light') continue
    const lamp = lights[Number(x > 0)]
    lamp.x += u
    lamp.y += w
    lamp.n++
  }
  assert.ok(Math.max(-left, right, -top, bottom) < .99, 'cropped kart badge')
  assert.ok(right - left > 1.7 && bottom - top > 1.25, 'kart too small to read')
  const percent = value => Math.round(50 * (1 + value)) + '%'
  const [lampLeft, lampRight] = lights.map(({ x, y, n }) => percent(x / n) + ' ' + percent(y / n))
  assert.ok(artwork('car', id).includes('--left:' + lampLeft + ';--right:' + lampRight), 'misaligned headlamps')
}

for (const [id, name] of cars.entries())
  test(name + ' is grounded and stays within the turntable through a full orbit', () => {
    const { requestKart } = createCast()
    const mesh = requestKart(id, garageModel)
    assert.equal(
      requestKart(id, () => assert.fail('rebuilt a cached model')),
      mesh
    )
    const v = mesh.vertices, indices = meshIndices(mesh)
    const count = v.length / vertexStride
    assert.ok(v.every(Number.isFinite))
    assert.ok(count < 65536 && Number.isInteger(count))
    assert.ok(indices.length > 0 && indices.length % 3 === 0 && indices.every((i) => i < count))
    const contacts = new Set()
    for (let i = 0; i < v.length; i += vertexStride) {
      const x = v[i],
        y = v[i + 1],
        z = v[i + 2]
      assert.ok(y >= 0)
      assert.ok(jointOf(v[i + 3]) === 0 && materials[surfaceOf(v[i + 3])])
      assert.ok(Math.abs(1 - Math.hypot(v[i + 4], v[i + 5], v[i + 6])) < 1e-5)
      if (y !== 0) continue
      const front = z > 0
      assert.ok(Math.abs(z - (front ? frontAxle(id) : rearAxle)) < 0.35)
      assert.ok(Math.abs(Math.abs(x) - (front ? frontTrack : rearTrack)) < 0.46)
      contacts.add((x < 0 ? 1 : 0) + (front ? 2 : 0))
    }
    assert.equal(contacts.size, 4)
    checkBadge(id, v)
    for (let step = 0; step < 36; step++)
      for (const t of [1.247, 3.74]) {
        const { bones: b, zoom } = kartView(id, (step * Math.PI) / 18, t)
        let worst = 0
        for (let i = 0; i < v.length; i += vertexStride) {
          const x = v[i],
            y = v[i + 1],
            z = v[i + 2]
          const d = x * b[2] + y * b[6] + z * b[10] + b[14]
          const h = x * b[1] + y * b[5] + z * b[9] + b[13]
          const side = x * b[0] + y * b[4] + z * b[8] + b[12]
          worst = Math.max(worst, (zoom * Math.max(Math.abs(side), Math.abs(h))) / d)
        }
        assert.ok(worst < 0.97, 'geometry clipped at step ' + step)
      }
  })

test('one worker prioritizes the cast, coalesces intermediate karts and survives a failed job', async () => {
  const sent = []
  let worker,
    closed = 0
  class Worker {
    constructor() {
      worker = this
    }
    postMessage(job) {
      sent.push(job)
    }
    terminate() {
      closed++
    }
  }
  const { requestKart, prepareModels } = createCast({ window: { Worker, setTimeout, clearTimeout } })
  const warmed = prepareModels(3)
  const compile = (id) => ({ id })
  assert.equal(requestKart(1, compile), undefined)
  assert.equal(requestKart(4, compile), undefined)
  assert.deepEqual(sent, [3, { car: 1 }])
  worker.onmessage({ data: null })
  await warmed
  const source = { id: 1 }
  worker.onmessage({ data: { car: 1, mesh: source } })
  assert.equal(requestKart(1, compile), source)
  assert.equal(requestKart(7, compile), undefined)
  assert.deepEqual(sent, [3, { car: 1 }, { car: 7 }])
  worker.onmessageerror()
  assert.equal(closed, 1)
  assert.equal(requestKart(7), undefined, 'hover must not build synchronously on the fallback path')
  assert.deepEqual(requestKart(7, compile), { id: 7 })
  assert.equal(requestKart(1, compile), source)
})

test('a silent model worker falls back after a visible interval without progress', async () => {
  const document = new EventTarget()
  let alarm, worker, closed = 0
  const cast = createCast({ window: {
    document,
    Worker: class {
      constructor() { worker = this }
      postMessage() {}
      terminate() { closed++ }
    },
    setTimeout(callback) { return alarm = { callback } },
    clearTimeout(id) { assert.equal(id, alarm); alarm = undefined },
  } })
  const warm = cast.prepareModels()
  const original = alarm
  const partial = { vertices: [] }
  worker.onmessage({ data: { key: 0, mesh: partial } })
  assert.notEqual(alarm, original)
  assert.equal(cast.model(0, 0), partial)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(alarm, undefined)
  assert.equal(closed, 0)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  alarm.callback()
  await warm
  assert.equal(closed, 1)
  assert.equal(cast.model(0, 0), partial)
  assert.equal(cast.requestKart(4, car => car), 4)
  cast.dispose()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(alarm, undefined)
})

test('a free camera uses cached shells while one finer mesh is in flight and ignores retired workers', () => {
  const jobs = [], workers = []
  let expire
  const window = {
    Worker: class {
      constructor() { workers.push(this) }
      postMessage(job) { jobs.push(job) }
      terminate() { this.closed = true }
    },
    setTimeout(next, ms) {
      assert.equal(ms, 127)
      expire = next
      return 1
    },
    clearTimeout() { expire = undefined },
  }
  const cast = createCast({ window, idleMs: 127 })
  const compile = (car, detail) => ({ car, detail })
  const first = cast.requestShell(1, 1, compile)
  assert.deepEqual(first, { car: 1, detail: 0 })
  assert.equal(first, cast.requestShell(1, 2, compile))
  assert.equal(cast.requestKart(2), undefined)
  assert.deepEqual(jobs, [{ car: 1, detail: 1 }])
  const medium = compile(1, 1)
  const late = workers[0].onmessage
  late({ data: { ...jobs[0], mesh: medium } })
  assert.equal(cast.requestShell(1, 1, compile), medium)
  expire()
  assert.ok(workers[0].closed)
  assert.equal(cast.requestShell(1, 2, compile), medium)
  assert.equal(workers.length, 2)
  const full = compile(1, 2)
  late({ data: { ...jobs[1], mesh: full } })
  assert.equal(cast.requestShell(1, 2, compile), medium)
  workers[1].onmessage({ data: { ...jobs[1], mesh: full } })
  assert.equal(cast.requestShell(1, 2, compile), full)
  assert.equal(jobs.length, 2)
  cast.dispose()
  assert.ok(workers[1].closed)
  assert.equal(expire, undefined)
  assert.equal(cast.requestShell(1, 2, compile), undefined)
})
