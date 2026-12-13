import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, idle, speedLimit } from '../public/game.js'
import { contactDepth, pathPull, sky, water, glacier } from '../public/branches.js'
import { envelope } from '../public/altitude.js'
import { snapshot, restore } from '../public/protocol.js'
import { cameraRoll, motionLength, replayAt } from '../public/replay.js'
import { cars, hz, roadHalfWidth, hoverHeight, powerScale } from '../public/track.js'
import { frontTrack, rearTrack } from '../public/chassis.js'
import { createVehicle } from '../public/vehicle.js'
import { run } from './race-fixture.js'

function rig(car = 0, setup = {}) {
  const w = createGame(431, { circuit: 0, laps: 1, power: 2 }, [{ car }])
  w.players.length = 1
  w.tick = 0
  Object.assign(w.players[0], { x: 0, d: 100 }, setup)
  w.track.bend.fill(0)
  w.track.height.fill(0)
  for (const k of ['objects', 'weather', 'schedule', 'zones', 'gaps', 'perils', 'voyages', 'forks', 'tunnels'])
    w.track[k] = []
  return w
}

test('a single tyre on a kerb lifts its corner and tips the opposite axle down', () => {
  const edge = (8 - (frontTrack + rearTrack) / 2) / roadHalfWidth
  for (const side of [-1, 1]) {
    const first = run(rig(0, { x: side * edge }), hz, idle)
    const both = run(rig(0, { x: side * 0.945 }), hz, idle)
    assert.ok(first.pitch < -0.01 && Math.abs(both.pitch) < 0.001)
    assert.ok(first.heave > 0 && both.heave > first.heave)
    assert.ok(first.roll * side > 0 && both.roll * side > first.roll * side)
  }
})

test('a sideways kart loads the axle that reaches a kerb first', () => {
  for (const side of [-1, 1]) {
    const touch = (steer) => {
      const w = rig(0, { x: side * 0.875, v: 45, steer: side * steer, lateral: side * steer * 1.22 })
      return run(w, 1, { gas: 1, steer: side * steer })
    }
    const nose = touch(1),
      tail = touch(-1)
    assert.ok(nose.heave > 0 && tail.heave > 0)
    assert.ok(nose.pitch > tail.pitch && nose.roll * tail.roll > 0)
  }
})

test('the loaded chassis compresses on a curved takeoff and unloads over the crest', () => {
  const w = rig(0, { v: 45 })
  w.track.gaps = [{ start: 112, end: 131 }]
  const p = run(w, 11, { gas: 1 })
  assert.equal(p.jump, 0)
  assert.ok(p.heave < -0.03)
  run(w, 20, { gas: 1 })
  assert.ok(p.jump > 0 && p.heave > 0.02)
})

test('the glider flares for a lighter touchdown and the rally chassis has more travel', () => {
  function compression(car, wing) {
    const w = rig(car, { v: 42, air: wing ? 120 : 47, jump: 28, glide: wing ? 0 : -1 })
    const p = run(w, 28, idle)
    assert.equal(p.landing, w.tick)
    const rate = p.heaveRate
    const heave = run(w, 3, idle).heave
    run(w, hz, idle)
    assert.ok(Math.abs(p.heaveRate) < 0.01)
    return { rate, heave }
  }
  const wing = compression(0, true)
  const spring = compression(0, false)
  assert.ok(wing.rate < 0 && spring.rate < wing.rate * 2)
  assert.ok(spring.heave < wing.heave - 0.02)
  assert.ok(compression(6, false).heave < compression(4, false).heave - 0.01)
})

// Sample actual mesh vertices on a level test floor. This catches changes
// to bodywork dimensions as well as changes to the physical travel limits.
function restsOnRoad(p, t, vehicle = createVehicle()) {
  let floor = Infinity
  const quad = (a, b, c, d, color, material) => {
    if (material === -4) return // Translucent shadows, skid marks and exhaust plumes.
    floor = Math.min(floor, a[1], b[1], c[1], d[1])
  }
  const road = { frame: () => ({ s: 0, c: 1, slope: 0, z: 0 }), at: (d, x, y = 0) => [x, y, d] }
  vehicle(
    { quad, billboard() {} },
    road,
    p,
    true,
    t,
    cars.map(() => 0.5),
    0
  )
  assert.ok(floor >= -1e-6 && floor < hoverHeight(p) + 0.005, cars[p.car] + ' floor ' + floor)
}

test('bump stops keep every kart mesh on the road at full power and braking', () => {
  const vehicle = createVehicle()
  for (const car of cars.keys()) {
    const w = rig(car, { boost: 40, v: 38 })
    restsOnRoad(run(w, 11, { gas: 1 }), w.tick, vehicle)
    restsOnRoad(run(w, 14, { brake: true }), w.tick, vehicle)
    const p = run(w, 9, { gas: 1, steer: 1 })
    assert.ok(p.roll > 0)
    restsOnRoad(p, w.tick, vehicle)
  }
})

test('streamed kart vertices and normals survive reuse between rival and chase views', () => {
  const vehicle = createVehicle()
  const road = {
    power: 2,
    frame: d => ({ s: 0, c: 1, slope: 0.06, z: d - 88 }),
    at: (d, x, y = 0) => [x, y, d],
  }
  const seams = cars.map(() => 0.5)
  function mesh(render, p, self, vectors) {
    const data = []
    const quad = (a, b, c, d, color, m, uv, alpha, na, nb = na, nc = na, nd = na) => {
      if (na) data.push(...a, ...b, ...c, ...d, ...na, ...nb, ...nc, ...nd, color, m, alpha, ...uv)
    }
    render({ quad, billboard() {}, vectors }, road, p, self, 172.5, seams, 0)
    return Float64Array.from(data)
  }
  const racer = rig(6, { v: 95, steer: 0.8, roll: 0.16, boost: 15 }).players[0]
  const rival = rig(4, { v: 60, steer: -1, route: sky, deploy: 0.46, climb: 2 }).players[0]
  const coast = { ...racer, d: 104.5, steer: -0.26, roll: -0.01, boost: 0, charge: 0, shield: 1 }
  const far = { ...coast, d: 169 }
  const ski = { ...racer, route: glacier, deploy: 1 }
  const dive = { ...rival, car: 11, route: water, deploy: 1 }
  const vectors = []
  // Alternate the wide spring coils with narrow ducts. A fresh renderer
  // never sees corners left by a different driver or level of detail.
  for (const [p, self] of [
    [racer, true], [rival, false], [ski, true], [far, false], [coast, false], [dive, false], [racer, true],
  ]) {
    road.power = p === coast ? 0 : 2
    const first = vectors[0]
    for (const point of vectors) point.fill(NaN)
    const actual = mesh(vehicle, p, self, vectors)
    assert.ok(vectors.length && actual.length && actual.every(Number.isFinite))
    assert.deepEqual(actual, mesh(createVehicle(), p, self))
    if (first) assert.equal(vectors[0], first)
  }
})

test('the rolling tyre shares hub positions and parallel normals while inspection keeps its cap segments', () => {
  const render = createVehicle()
  const p = rig(6, { v: 70, steer: -0.78, x: 0.9 }).players[0]
  const frame = () => ({ s: 0, c: 1, slope: -0.09, z: 7 })
  const at = (d, x, y = 0) => [x, y, d]
  for (const studio of [false, true]) {
    const hubs = new Set()
    const quad = (a, b, c, d, color, material, uv, alpha, na, nb, nc, nd) => {
      if (material !== -6 || uv[0] !== uv[2]) return
      assert.equal(a === d, !studio)
      assert.equal(na, nb)
      assert.equal(nc, nd)
      hubs.add(a)
    }
    render({ quad, billboard() {} }, { frame, at, studio }, p, true, 19)
    if (studio) assert.ok(hubs.size > 4)
    else assert.equal(hubs.size, 4)
  }
})

test('the banked wing releases the axle smoothly as its tyres approach the road', () => {
  const w = rig(2, { v: 15, air: 120, jump: 33, glide: 0 })
  const p = run(w, 32, { gas: 1, steer: 1 })
  assert.equal(p.jump, 1)
  assert.ok(p.roll < 0)
  restsOnRoad(p, w.tick)
})

function approach(kind, distance, setup = {}) {
  const f = { kind, start: 120, end: 420, peak: kind === sky ? 13 : 7, side: 1, shape: 1, phase: 0.62 }
  const w = rig(0, { route: kind, d: f.end - distance, v: 65, terrain: kind === water ? 0 : -1, ...setup })
  w.track.voyages = [f]
  w.track.rings = []
  w.nextBall = Infinity
  return { w, f, p: w.players[0] }
}

test('the wing takes steering load gradually and the nose rises clear of the apron', () => {
  const { w, f, p } = approach(sky, 300)
  const turn = (d) => pathPull(f, d, 0, sky, 1, 0, p.v)
  assert.equal(turn(f.start), 1)
  assert.equal(turn(f.end), 1)
  assert.ok(turn(f.end - 7) > turn(f.end - 20) && turn(f.end - 20) > turn(f.end - 38))
  run(w, 7, { gas: 1 })
  assert.ok(p.heave < -0.01 && p.pitch < 0.05)
  run(w, 21, { gas: 1 })
  assert.ok(p.pitch > 0.055 && !p.landing)
})

test('full trim at top speed levels every chassis onto the deck without clipping or repeating a hit', () => {
  const vehicle = createVehicle()
  for (const kind of [sky, water]) for (const car of cars.keys()) for (const rise of [true, false]) {
    const { low, high, limit } = envelope(kind)
    const { w, f, p } = approach(kind, 108.3, {
      car, v: speedLimit * powerScale[2], boost: 2 * hz, altitude: rise ? high : low, air: 47,
    })
    const at = f.end - contactDepth(kind)
    while (!p.landing && w.tick < 2 * hz) {
      const { d, altitude } = p
      run(w, 1, { gas: 1, drift: rise, brake: !rise })
      assert.ok(Math.abs(p.altitude - altitude) <= limit / hz + 1e-8)
      assert.equal(p.landing === w.tick, d < at && p.d >= at)
    }
    assert.ok(p.landing && p.heaveRate < -0.8)
    assert.equal(p.route, kind)
    assert.deepEqual([p.jump, p.air, p.climb, p.altitude, p.contact], [0, 0, 0, 0, 0])
    const { landing, heave } = p
    run(w, 3, { gas: 1 })
    assert.ok(p.heave < heave - 0.01)
    restsOnRoad(p, w.tick, vehicle)
    run(w, hz, { gas: 1 })
    assert.equal(p.landing, landing)
    assert.ok(!p.route && !p.rescue && Math.abs(p.heaveRate) < 0.01)
  }
})

test('late jump items keep their boost and settle at a physically reachable rate', () => {
  for (const kind of [sky, water]) for (const distance of [57, 43, 19]) {
    const { w, p } = approach(kind, distance, { car: 7, v: 124, item: 5 })
    const { limit } = envelope(kind)
    let peak = 0
    while (!p.landing && w.tick < hz) {
      const before = p.altitude
      run(w, 1, { gas: 1, drift: true, use: true })
      assert.ok(Math.abs(p.altitude - before) <= limit / hz + 1e-8)
      peak = Math.max(peak, p.altitude)
    }
    assert.ok(peak > 0 && !p.jump && !p.item && p.boost && p.landing)
    assert.equal(p.altitude, 0)
  }
})

test('the wet shelf softens the impact and Pico earns the landing turbo only from flight', () => {
  function impact(kind, v) {
    const { w, p } = approach(kind, contactDepth(kind) + 0.0004, { v, skin: 6, roll: 0.03 })
    const copy = structuredClone(w)
    restore(copy, JSON.parse(JSON.stringify(snapshot(w))))
    for (const race of [w, copy]) {
      const q = run(race, 1, { gas: 1 })
      assert.equal(q.landing, race.tick)
      assert.equal(q.boost, kind === sky ? hz : 0)
      assert.ok(q.heaveRate < 0 && q.rollRate < 0)
    }
    assert.ok(Math.abs(p.heaveRate - copy.players[0].heaveRate) < 0.001)
    return -p.heaveRate
  }
  for (const kind of [sky, water]) assert.ok(impact(kind, 84) > 2 * impact(kind, 30))
  assert.ok(impact(water, 60) < impact(sky, 60))
})

test('sparse network snapshots and a finish replay preserve the same wheel contact', () => {
  for (const kind of [sky, water]) {
    const { w, f, p } = approach(kind, 56)
    w.end = f.end + 49
    const mirror = structuredClone(w)
    const film = cameraRoll(mirror, [0])
    while (!w.done && w.tick < 3 * hz) {
      run(w, 1, { gas: 1 })
      if (w.tick % 4 === 0 || w.done) {
        restore(mirror, JSON.parse(JSON.stringify(snapshot(w))))
        film.capture()
      } else run(mirror, 1, { gas: 1 })
      assert.equal(mirror.players[0].landing, p.landing)
      assert.ok(Math.abs(mirror.players[0].heave - p.heave) < 0.002)
    }
    const [clip] = film.cut()
    assert.ok(w.done && clip && p.landing)
    let landed = false
    for (let i = 0; i <= 120; i++) {
      const { world } = replayAt(mirror, clip, motionLength * i / 120)
      const q = world.players[0]
      if (q.landing) {
        assert.equal(q.landing, p.landing)
        landed = true
      } else assert.ok(!landed)
    }
    assert.ok(landed)
  }
})
