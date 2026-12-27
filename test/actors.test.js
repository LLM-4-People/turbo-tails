import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCast } from '../public/cast.js'
import { meshKey, meshOrder, trophyId as trophy } from '../public/driver-model.js'
import { players } from '../public/driver3d.js'
import { greet, previewKart } from '../public/exhibit.js'
import { eyeCenter } from '../public/eyes.js'
import { createGame } from '../public/game.js'
import { hoist } from '../public/hoist.js'
import { earCenter, joints, seatFrame, signatures, studioFrame, transform } from '../public/joints.js'
import { gripSpan, wheelHub } from '../public/mittens.js'
import { temperaments } from '../public/persona.js'
import { bones, driverCount, materials, vertexStride as stride, jointOf, surfaceOf, meshIndices, sculpt } from '../public/sculpt.js'
import { performancePose } from '../public/stagecraft.js'
import { createStudio, studioFraming } from '../public/studio.js'
import { handleX } from '../public/trophy.js'
import { pilots } from '../public/track.js'
import { createReaction } from '../public/vehicle.js'

const grid = createGame(107, { circuit: 0 }, [{}, {}]).players
const sides = [['L', -1], ['R', 1]]
// Local centre of a closed glove, shared by the driving and podium poses.
const palm = s => [s * .6, -1.616 - .8245 * .126, .26 + .566 * .126]
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))

function matrices(palette) {
  assert.equal(palette.length, 16 * bones.length)
  assert.ok(palette.every(Number.isFinite), 'all joint transforms are finite')
  return Object.fromEntries(bones.map((bone, i) => {
    const m = palette.subarray(16 * i, 16 * (i + 1))
    assert.deepEqual([m[3], m[7], m[11], m[15]], [0, 0, 0, 1], bone)
    return [bone, m]
  }))
}

test('compact surfaces retain the exact grid diagonal, winding and rigid chassis offsets', () => {
  const panel = (u, v) => [u, v, u - v]
  const features = [({ patch }) => {
    patch('trophy', 'light', 0x7ffe31, 2, 1, panel)
    patch('earR', 'fur', 0x91abf7, 1, 1, panel)
  }]
  const points = [0, 1, 2, 3].map(x => ({ p: [x, 0, 0], n: [0, 2, 0], mat: 4, color: 0x070809 }))
  const mesh = sculpt(0, 2, features, { points, quads: [2, 0, 3, 1], lift: .5 })
  assert.deepEqual([...mesh.topology], [2, 1, 1, 1, 2, 0, 3, 1])
  assert.deepEqual([...meshIndices(mesh)], [
    0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4,
    6, 7, 9, 6, 9, 8, 12, 10, 13, 12, 13, 11,
  ])
  assert.equal(mesh.vertices.byteLength, 14 * 40)
  for (const [i, part, surface] of [[0, 'trophy', 'light'], [6, 'earR', 'fur'], [10, 'body', 'gloss']]) {
    const code = mesh.vertices[i * stride + 3]
    assert.equal(bones[jointOf(code)], part)
    assert.equal(materials[surfaceOf(code)], surface)
  }
  assert.equal(mesh.vertices[1], .5)
  assert.equal(mesh.vertices[10 * stride + 1], 0)
  assert.deepEqual(mesh.vertices.slice(7, 10), new Float32Array([127/255, 254/255, 49/255]))
  assert.throws(() => sculpt(0, 2, [m => m.patch('head', 'fur', 0, 255, 255, panel)]), /index capacity/)
})

function inspectMesh(skin, detail, poses) {
  const { model, available } = createCast()
  const mesh = model(skin, detail)
  assert.ok(available(skin, detail))
  assert.equal(model(skin, detail), mesh)
  const v = mesh.vertices, indices = meshIndices(mesh)
  assert.ok(v instanceof Float32Array && indices instanceof Uint16Array)
  assert.equal(v.length % stride, 0)
  assert.ok(v.length / stride <= 65535)
  assert.equal(indices.length % 3, 0)
  assert.ok(v.every(Number.isFinite))

  const present = new Set()
  let front = -Infinity, back = Infinity
  for (let i = 0; i < v.length; i += stride) {
    const part = bones[jointOf(v[i + 3])]
    assert.ok(part && materials[surfaceOf(v[i + 3])])
    assert.ok(Math.abs(v[i]) < 2.5 && Math.abs(v[i + 1]) < 3 && Math.abs(v[i + 2]) < 2.5)
    assert.ok(Math.abs(Math.hypot(v[i + 4], v[i + 5], v[i + 6]) - 1) < 1e-5)
    for (let j = i + 7; j < i + stride; j++) assert.ok(v[j] >= 0 && v[j] <= 1)
    // Apply the actual joint indices used in both renderers, including the turned profile.
    for (const pose of poses) {
      const [x, y, z] = transform(pose[part], [v[i], v[i + 1], v[i + 2]])
      assert.ok(Math.abs(x) < 3 && Math.abs(y) < 4 && z > 3 && z < 9)
    }
    if (part === 'head') {
      front = Math.max(front, v[i + 2])
      back = Math.min(back, v[i + 2])
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * stride, b = indices[i + 1] * stride, c = indices[i + 2] * stride
    assert.ok(a < v.length && b < v.length && c < v.length)
    // A triangle must not bridge two independently moving parts or materials.
    assert.ok(v[a + 3] === v[b + 3] && v[a + 3] === v[c + 3])
    present.add(bones[jointOf(v[a + 3])])
  }
  if (skin === trophy) {
    assert.deepEqual([...present], ['trophy'])
    return indices.length
  }
  assert.ok(!present.has('trophy'))
  assert.ok(front - back > 1.3, 'head has depth through the full turn')
  const required = ['head', 'body', 'jaw', 'scarf', 'wheel']
  for (const [side] of sides) {
    const limbs = ['eye', 'iris', 'upper', 'fore', 'paw', 'leg', 'boot']
    if (detail) limbs.push('brow', 'index', 'middle')
    for (const limb of limbs) required.push(limb + side)
  }
  for (const name of required) assert.ok(present.has(name), 'missing ' + name + ' at detail ' + detail)
  return indices.length
}

function checkSeams(m, skin, seated = false) {
  function attached(a, b, point, tolerance = 1e-5) {
    const gap = distance(transform(m[a], point), transform(m[b], point))
    assert.ok(gap < tolerance, a + ' and ' + b + ' separated by ' + gap)
  }
  attached('body', 'head', [0, -.68, 0])
  attached('body', 'scarf', [0, -.747, -.46])
  attached('head', 'jaw', [0, -.36, .59])
  attached('head', 'crest', [0, .71, 0])
  const pelvis = transform(m.body, [0, -1.54, -.065])
  for (const [side, s] of sides) {
    const eye = eyeCenter(skin, s)
    attached('head', 'ear' + side, earCenter(skin, s))
    attached('head', 'eye' + side, eye)
    attached('eye' + side, 'iris' + side, eye)
    // The outside clavicle slides forward to hold the wheel while the driver looks back.
    attached('body', 'upper' + side, [s * .5, -.948, -.03], seated ? .43 : 1e-5)
    if (!seated) attached('body', 'leg' + side, [s * .249, -1.54, -.04])
    const hip = transform(m['leg' + side], [s * .249, -1.54, -.04])
    assert.ok(distance(pelvis, hip) < .4, 'hip left the suit')
    attached('upper' + side, 'fore' + side, [s * .6, -1.31, .05])
    attached('fore' + side, 'paw' + side, [s * .6, -1.616, .26])
    attached('leg' + side, 'boot' + side, [s * .25, -2.06, 0])
  }
}

for (const [skin, name] of pilots.entries()) {
  test(name + ' has complete indexed geometry at all three detail levels', () => {
    const idle = matrices(joints(studioFrame(0), { skin }, 0, {}, true))
    const profile = matrices(joints(studioFrame(Math.PI / 2), { skin, steer: 1 }, 92.5,
      { shoulder: .84, focus: 2.3, duck: -.2, tilt: -.28, lift: .6, sign: -1, hand: signatures[skin] }))
    const [far, medium, close] = [0, 1, 2].map(detail => inspectMesh(skin, detail, [idle, profile]))
    assert.ok(far > 0 && far < medium && medium < close)
  })

  test(name + ' stays connected through a turn, gesture, blink and change of gaze', () => {
    const p = { skin }
    const base = studioFrame(0, .25)
    const idle = matrices(joints(base, p, 0, {}, true))
    checkSeams(idle, skin)
    const wink = matrices(joints(base, p, 0, { wink: 1, gazeX: .16, gazeY: -.06 }, true))
    checkSeams(wink, skin)
    assert.deepEqual(wink.eyeR, idle.eyeR)
    assert.notDeepEqual(wink.irisR, idle.irisR)
    assert.notDeepEqual(wink.browL, idle.browL)
    const height = eye => Math.hypot(eye[4], eye[5], eye[6])
    assert.ok(height(wink.eyeL) < .1 * height(idle.eyeL))
    const pose = { lift: 1, sign: -1, hand: signatures[skin] }
    const greeting = matrices(joints(base, p, 0, pose, true))
    checkSeams(greeting, skin)
    assert.notDeepEqual(greeting.jaw, idle.jaw)
    assert.notDeepEqual(greeting.pawL, idle.pawL)
    for (const [t, yaw] of [[.24, -Math.PI], [.52, -Math.PI / 2], [.86, Math.PI / 2], [1.37, 2 * Math.PI]]) {
      const stance = performancePose(skin, t, yaw, t, 0)
      const turn = joints(studioFrame(yaw, .25, 6, .05), p, t * 60, stance, true)
      checkSeams(matrices(turn), skin)
    }
  })

  test(name + ' remains seated through opposite locks, airborne tricks and a finish', () => {
    const reaction = createReaction()
    const base = seatFrame((x, y, z) => [z - 1, y + .5, 8 - x])
    const out = new Float32Array(16 * bones.length)
    for (const sign of [-1, 1]) {
      // Even and odd grid slots use different hands for the same gesture.
      const slot = sign > 0 ? 0 : 1
      const rider = { ...grid[slot], skin, v: 60, steer: sign, d: 125, x: 0 }
      const rival = { ...grid[1 - slot], v: 42, d: 120, x: sign * .4 }
      for (const [time, event] of [
        [0, {}], [-120, {}], [101.5, {}], [135, { jump: 30, air: 60, trick: 2 }],
        [182, { landing: 179, brake: 1 }], [223, { stun: 15 }], [312, { finish: 282, place: 1 }],
      ]) {
        const driver = { ...rider, ...event }
        const racers = slot ? [rival, driver] : [driver, rival]
        const pose = reaction(driver, time, 0, racers)
        if (time === 101.5) {
          const solo = reaction(driver, time, 0)
          assert.ok(sign * (pose.focus - solo.focus) > .1, 'looks towards the passing rival')
        }
        if (event.trick || event.finish) assert.ok(pose.lift > .5, 'raises a hand for the stunt or victory')
        assert.deepEqual(reaction(driver, time, Math.PI, racers), pose, 'shared pose in the other viewport')
        out.fill(NaN)
        assert.equal(joints(base, driver, time, pose, false, out), out)
        const m = matrices(out)
        checkSeams(m, skin, true)
        for (const [side, s] of sides) {
          if (pose.lift && (pose.sign === s || pose.both)) continue
          const grip = [s * gripSpan, wheelHub[1], wheelHub[2]]
          const target = transform(m.wheel, grip)
          assert.ok(distance(transform(m['paw' + side], palm(s)), target) < 2e-6)
          assert.ok((transform(base, grip)[1] - target[1]) * sign * s > .05)
        }
        assert.ok(distance(transform(base, wheelHub), transform(m.wheel, wheelHub)) < 1e-5)
        assert.ok(distance(transform(m.body, [0, -1.5, 0]), transform(base, [0, -1.5, 0])) < .4)
        assert.deepEqual(joints(base, driver, time, pose), out, 'fresh and reused matrix buffers agree')
      }
    }
  })
}

test('hand gestures and blinks leave the next driver’s wrists and gaze unchanged', () => {
  const base = Object.freeze(studioFrame(.34))
  const driver = { skin: 11, steer: -.72 }
  const pose = { gazeX: .09, gazeY: -.03 }
  const expected = joints(base, driver, 0, pose)
  const out = new Float32Array(expected.length)
  for (const [skin, hand] of signatures.entries()) {
    joints(base, { skin }, 43, { hand, both: true, lift: .84, wink: .9 }, true, out)
    assert.deepEqual(joints(base, driver, 0, pose, false, out), expected)
  }
})

test('the trophy is a separate mesh and stays in both hands through the lift and encore', () => {
  const base = studioFrame(.14)
  const poses = []
  for (const skin of pilots.keys()) {
    for (const t of [0, .34, .85, 1.39, 2.14, 3.62, 5]) {
      const cup = hoist(t, skin, true)
      const pose = { cup, duck: cup.duck, tilt: cup.angle[2] * .41 }
      const m = matrices(joints(base, { skin }, t * 60, pose, true))
      checkSeams(m, skin)
      for (const [side, s] of sides) {
        const handle = transform(m.trophy, [s * handleX, 0, 0])
        const glove = transform(m['paw' + side], palm(s))
        assert.ok(distance(handle, glove) < .0001, pilots[skin] + ' lost the handle at ' + t)
      }
      if (skin === 0) poses.push(m)
    }
    assert.notDeepEqual(hoist(0, skin, true), hoist(1, skin, true))
  }
  assert.notDeepEqual(poses[1].trophy, poses[2].trophy)
  for (const level of [0, 1, 2]) assert.ok(inspectMesh(trophy, level, poses) > 0)
})

test('frills, antlers, fins and headphones stay framed through the greeting and turntable', () => {
  const { model } = createCast()
  for (let skin = 8; skin < pilots.length; skin++) {
    const { vertices: v } = model(skin, 2)
    const camera = studioFraming(skin)
    function check([zoom, y], angle, pitch, time, pose, bust = false) {
      const frames = matrices(joints(studioFrame(angle, y, 6, pitch), { skin }, time*60, pose, true))
      let max = 0
      for (let i = 0; i < v.length; i += stride) {
        const [side, rise, depth] = transform(frames[bones[jointOf(v[i+3])]], [v[i], v[i+1], v[i+2]])
        max = Math.max(max, zoom * Math.max(Math.abs(side), bust ? rise : Math.abs(rise)) / depth)
      }
      assert.ok(max < 1, pilots[skin] + ' clipped at ' + angle + ' radians')
    }
    check(camera.badge, .41, .033, 0, { tilt: -.028 }, true)
    for (const t of [.24, .78, 1.37, 2.1]) {
      const cycle = t * 6.283 / temperaments[skin][0]
      const pose = performancePose(skin, t, cycle, t, 0)
      for (let step = 0; step < 8; step++) {
        check(camera.display, step*Math.PI/4, .051, t, pose)
      }
    }
  }
})

test('restarting a greeting between simulation ticks never snaps the neck or wrist', () => {
  const reaction = createReaction()
  const fps = 144
  const profile = { skin: 0, car: 0 }
  let world, before
  for (let frame = 0; frame <= fps * 1.5; frame++) {
    if (frame === fps) {
      assert.ok(Math.abs(before.focus) > 1.5, 'driver is looking back before the tap')
      greet(world)
    }
    world = previewKart(world, profile, { circuit: 0 }, frame * 1000 / fps, 16 / 9)
    const pose = reaction(world.players[0], world.tick, 0, world.players)
    if (before) {
      assert.ok(Math.abs(pose.focus - before.focus) < .25, 'head jumped on frame ' + frame)
      assert.ok(Math.abs(pose.lift - before.lift) < .15, 'hand jumped on frame ' + frame)
    }
    before = pose
  }
})

test('hand signals separate visibly and settle into the same resting grip', () => {
  for (const stage of [false, true]) {
    const make = (hand, lift) => joints(studioFrame(.1), { skin: 0 }, 67, { sign: 1, lift, hand }, stage)
    const rest = make(undefined, 0)
    const raised = [make(undefined, 1)]
    for (const hand of ['peace', 'wave', 'thumb', 'fan', 'bow', 'fin', 'spring']) {
      assert.deepEqual(make(hand, 0), rest)
      const signal = make(hand, 1)
      for (const other of raised) {
        assert.ok(signal.some((x, i) => Math.abs(x - other[i]) > .08), hand + ' repeats an earlier gesture')
      }
      raised.push(signal)
    }
  }
})

test('the sculptor transfers the roster before on-demand karts and never reuses detached buffers', async t => {
  assert.equal(driverCount, pilots.length)
  const first = pilots.length - 1
  const keys = new Set(meshOrder.map(level => meshKey(trophy, level)))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'self')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'self', previous)
    else delete globalThis.self
  })
  let count = 0, ready = false, receive, expected
  globalThis.self = {
    addEventListener(event, listener) {
      assert.equal(event, 'message')
      receive = listener
    },
    postMessage(data, buffers) {
      if (!data) {
        assert.equal(ready, false)
        ready = true
        return
      }
      const { mesh, ...job } = data
      if (ready) {
        assert.deepEqual(job, expected)
        expected = undefined
      } else {
        if (!count) assert.equal(job.key, meshKey(first, 1))
        assert.equal(keys.has(job.key), false, 'duplicate or trophy key ' + job.key)
        keys.add(job.key)
        count++
      }
      if (!ready) assert.ok(mesh.topology.length < mesh.indexCount / 10)
      assert.equal(buffers[0], mesh.vertices.buffer)
      assert.equal(buffers.length, 1)
      assert.equal(mesh.topology.buffer, mesh.vertices.buffer)
      assert.equal(mesh.topology.byteOffset, mesh.vertices.byteLength)
      assert.ok(mesh.vertices.byteLength > 0 && mesh.topology.byteLength > 0)
      structuredClone(data, { transfer: buffers })
      assert.equal(mesh.vertices.byteLength + mesh.topology.byteLength, 0)
    },
  }
  await import('../public/sculptor.js')
  receive({ data: first })
  assert.equal(ready, true)
  assert.equal(count, meshOrder.length * pilots.length)
  for (const skin of pilots.keys()) {
    for (const level of meshOrder) assert.ok(keys.has(meshKey(skin, level)))
  }
  for (const data of [{ car: 0 }, { car: 8, detail: 2 }, { car: 8, detail: 2 }]) {
    expected = data
    await receive({ data })
    assert.equal(expected, undefined)
  }
})

test('the flyover uploads one missing mesh per frame and shares duplicate pilots and karts', () => {
  const uploads = [], layouts = [], counts = []
  const gl = {
    createVertexArray() { return {} },
    bindVertexArray() {},
    createBuffer() { return {} },
    bindBuffer() {},
    enableVertexAttribArray() {},
    vertexAttribPointer(index, fields, type, normalized, bytes, offset) {
      layouts.push([index, fields, bytes, offset])
    },
    bufferData(_, data) {
      if (data instanceof Float32Array) uploads.push(data)
      else {
        assert.ok(data instanceof Uint16Array)
        counts.push(data.length)
      }
    },
  }
  const { cast, raceShell } = createStudio()
  const { model } = cast
  const draw = players(gl, undefined, cast, raceShell)
  const racers = pilots.map((_, skin) => ({ skin, car: Math.floor(skin / 2) }))
  const seats = [0, racers.length - 1]
  const expected = new Set()
  function expect({ skin, car }, detail) {
    expected.add(model(skin, detail).vertices)
    expected.add(raceShell(car, detail).vertices)
  }
  for (const seat of seats) expect(racers[seat], 2)
  for (const p of racers) for (const detail of [0, 1]) expect(p, detail)
  const count = expected.size
  for (let i = 0; i < count + 3; i++) {
    draw.prepare(racers, seats)
    assert.equal(uploads.length, Math.min(i + 1, count))
  }
  assert.deepEqual(layouts.slice(0, 3), [[0, 4, 40, 0], [1, 3, 40, 16], [2, 3, 40, 28]])
  assert.equal(counts.length, count)
  assert.equal(counts[0], model(0, 2).indexCount)
  for (const data of uploads) assert.ok(expected.delete(data), 'duplicate or unused mesh')
  assert.equal(expected.size, 0)
  // A new local driver needs both close-ups. Switching to an identical
  // kart only needs the second driver at full detail.
  for (const [seat, mesh] of [
    [4, model(racers[4].skin, 2)], [4, raceShell(racers[4].car, 2)], [5, model(racers[5].skin, 2)],
  ]) {
    const before = uploads.length
    draw.prepare(racers, [seat])
    assert.equal(uploads.length, before + 1)
    assert.equal(uploads.at(-1), mesh.vertices)
  }
  draw.prepare(racers, [5, 4])
  assert.equal(uploads.length, count + 3)
})

test('studio cancellation releases one pending frame and worker without affecting another session', async () => {
  const frames = new Map(), timers = new Set(), workers = []
  const window = {
    setTimeout(callback) {
      timers.add(callback)
      return callback
    },
    clearTimeout(key) { assert.ok(timers.delete(key)) },
    requestAnimationFrame(next) {
      frames.set(next, next)
      return next
    },
    cancelAnimationFrame(key) { assert.ok(frames.delete(key)) },
    Worker: class {
      constructor() { workers.push(this) }
      postMessage() {}
      terminate() { this.closed = true }
    },
  }
  const a = new AbortController(), b = new AbortController()
  const first = createStudio({ window, signal: a.signal })
  const next = createStudio({ window, signal: b.signal })
  const pending = first.setupStudio()
  assert.equal(first.setupStudio(), pending)
  const ready = next.setupStudio()
  const late = workers[0].onmessage
  assert.equal(workers.length, 2)
  assert.equal(frames.size, 2)
  assert.equal(timers.size, 2)
  assert.equal(first.yieldFrame(), first.yieldFrame())
  a.abort()
  late({ data: { key: 1, mesh: {} } })
  await pending
  assert.equal(workers[0].closed, true)
  assert.ok(!workers[1].closed)
  assert.equal(frames.size, 1)
  assert.equal(timers.size, 1)
  assert.equal(first.cast.available(0, 1), false)
  await assert.rejects(first.yieldFrame(), { name: 'AbortError' })
  b.abort()
  await ready
  assert.equal(workers[1].closed, true)
  assert.equal(frames.size, 0)
  assert.equal(timers.size, 0)
  await createStudio({ window, signal: a.signal }).setupStudio()
  assert.equal(workers.length, 2)
})

test('studio sessions retain independent raster buffers and resize only the affected viewport', () => {
  const first = createStudio(), second = createStudio()
  const canvas = {
    width: 4, height: 5,
    getContext: () => ({ createImageData: (width, height) => ({ width, height }) }),
  }
  const buffer = first.rasterFrame(canvas)
  buffer.depth[0] = .5
  assert.equal(first.rasterFrame(canvas), buffer)
  assert.equal(second.rasterFrame(canvas).depth[0], 0)
  canvas.width = 6
  assert.equal(first.rasterFrame(canvas).depth.length, 30)
  assert.equal(buffer.depth[0], .5)
})

test('teardown revokes badge URLs, preserves replacement styles and ignores a late sheet', async t => {
  const session = new AbortController()
  t.after(() => session.abort())
  const late = Promise.withResolvers()
  const styles = new Map(), revoked = []
  const style = {
    setProperty: styles.set.bind(styles),
    getPropertyValue: styles.get.bind(styles),
    removeProperty: styles.delete.bind(styles),
  }
  let releases = 0, frames = 0
  const sheets = new Set()
  const gl = {
    createShader() { throw Error('Studio shader unavailable') },
    getExtension(name) {
      if (name === 'WEBGL_lose_context') return { loseContext() { releases++ } }
    },
    isContextLost() { return false },
  }
  const context = {
    drawImage() {},
    clearRect() {},
    createImageData(width, height) {
      frames++
      return { width, height, data: new Uint8ClampedArray() }
    },
    putImageData() {},
  }
  const window = {
    requestAnimationFrame: cb => queueMicrotask(cb),
    setTimeout, clearTimeout,
    Worker: class {
      postMessage() {
        const mesh = { vertices: [], topology: [], gridEnd: 0, indexCount: 0 }
        for (const skin of pilots.keys()) this.onmessage({ data: { key: meshKey(skin, 1), mesh } })
        this.onmessage({ data: null })
      }
      terminate() {}
    },
    document: {
      documentElement: { style },
      createElement() {
        return {
          getContext: type => type === '2d' ? context : gl,
          toBlob(callback) {
            sheets.add(this)
            if (styles.size < 2) callback('sheet-' + styles.size)
            else late.resolve(callback)
          },
        }
      },
    },
    URL: { createObjectURL: blob => blob, revokeObjectURL: url => revoked.push(url) },
  }
  const studio = createStudio({ window, signal: session.signal })
  const warming = studio.setupStudio()
  const finish = await late.promise
  assert.equal(styles.size, 2)
  assert.equal(releases, 1, 'discard a failed GPU viewport before rendering the sheets')
  assert.equal(frames, 1, 'all still portraits share one temporary image and depth target')
  assert.equal(sheets.size, 1, 'the encoder snapshots a single reusable sheet')
  styles.set('--faces-a', 'url(replacement)')
  session.abort()
  await warming
  finish('late')
  await Promise.resolve()
  assert.deepEqual([...styles], [['--faces-a', 'url(replacement)']])
  assert.deepEqual(revoked, ['sheet-0', 'sheet-1'])
  assert.equal(releases, 1)
})
