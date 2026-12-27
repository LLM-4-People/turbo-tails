import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame } from '../public/game.js'
import { sky, water } from '../public/branches.js'
import { frontTrack, rearTrack } from '../public/chassis.js'
import { sides } from '../public/math.js'
import { restore, snapshot } from '../public/protocol.js'
import { cars, hz, roadHalfWidth, shoreline } from '../public/track.js'
import { axleKerb, tyreSlip, wheelLoad } from '../public/traction.js'
import { frost, weatherLine } from '../public/weather.js'
import { gas, run } from './race-fixture.js'

function bench(setup = {}, bend = 0) {
  const w = createGame(3, { circuit: 2, laps: 1, power: 0 }, [{ car: setup.car }])
  w.players.length = 1
  w.tick = 100
  w.nextBall = Infinity
  Object.assign(w.players[0], { x: 0, d: 100, v: 43 }, setup)
  const t = w.track
  t.height.fill(0)
  t.bend.fill(bend)
  for (const key of ['objects', 'rings', 'schedule', 'zones', 'weather', 'perils', 'voyages', 'forks', 'gaps', 'tunnels', 'crests'])
    t[key] = []
  return w
}

const loads = (p) => [true, false].flatMap(front => sides.map(side => wheelLoad(p, front, side)))

function straddle(side, metres, roll = 0, steer = 0) {
  const w = bench({ brake: 1, v: 49, roll: roll * side, steer: steer * side })
  const p = w.players[0]
  const zone = { d: 0, end: 300, side }
  w.track.zones = [zone]
  p.x = shoreline(w.track, zone, p.d, w.tick + 1) + side * metres / roadHalfWidth
  return run(w, 1, { brake: true, steer: p.steer })
}

test('only the tyre actually climbing the kerb sees the extra compression', () => {
  const edge = (8 - (frontTrack + rearTrack) / 2) / roadHalfWidth
  for (const side of sides) {
    const p = bench({ x: side * edge }).players[0]
    assert.equal(axleKerb(p, true), 0)
    assert.ok(axleKerb(p, false) > 0)
    assert.ok(wheelLoad(p, false, side) > 1)
    assert.equal(wheelLoad(p, false, -side), 1)
    for (const s of sides) assert.equal(wheelLoad(p, true, s), 1)
  }
})

test('at the same speed and input, compressing the front axle tightens the line', () => {
  const turn = pitch => run(bench({ pitch }), 1, { ...gas, steer: .5 })
  const dive = turn(-.07), level = turn(0), squat = turn(.07)
  assert.equal(dive.v, squat.v)
  assert.ok(dive.tire > level.tire && level.tire > squat.tire)
  assert.ok(dive.lateral > squat.lateral * 1.15)
})

test('trail braking loads the outside front, while driving out settles the rear', () => {
  for (const side of sides) {
    const steer = side * .62
    const braking = run(bench({}, side * .55), 14, { steer, brake: .27 })
    const powered = run(bench({}, side * .55), 14, { steer, gas: 1 })
    assert.ok(braking.x * side > powered.x * side * 1.15)
    assert.ok(wheelLoad(braking, true, -side) > wheelLoad(braking, true, side))
    assert.ok(wheelLoad(braking, true, -side) > wheelLoad(braking, false, -side))
    assert.ok(wheelLoad(powered, false, -side) > wheelLoad(powered, true, -side))
  }
})

test('loading the dry outside pair sustains more turning and braking force at full lock', () => {
  for (const side of sides) {
    const dry = straddle(side, 0, .07, 1)
    const ice = straddle(side, 0, -.07, 1)
    assert.ok(dry.v < ice.v)
    assert.ok(dry.tire * side > ice.tire * side)
  }
})

test('opposite lock catches a dry slide within 200 ms while staying on the throttle', () => {
  for (const side of sides) {
    const w = bench({ v: 49 })
    const p = run(w, 16, { ...gas, steer: side, drift: true })
    assert.ok(p.lateral * side > 1)
    run(w, hz / 5, { ...gas, steer: -side, drift: true })
    assert.ok(p.lateral * side < 0)
    assert.ok(p.v > 40)
  }
})

test('brake and yaw forces stay continuous at both ends of the tyre footprint', () => {
  for (const side of sides) for (const end of sides) for (const steer of [0, .8]) {
    const a = straddle(side, end * rearTrack - .0001, .07, steer)
    const b = straddle(side, end * rearTrack + .0001, .07, steer)
    assert.ok(Math.abs(a.v - b.v) * hz < .001)
    assert.ok(Math.abs(a.tire - b.tire) < .001)
  }
})

test('crossing between opposing frost and ice patches cannot snap the steering', () => {
  const cross = offset => {
    const w = bench({ d: 123, brake: 1, v: 49 })
    const zone = { side: 1, d: 0, end: 300 }
    const front = { type: frost, start: 0, end: 300, side: -1, phase: 0, power: 1 }
    w.track.weather = [front]
    w.track.zones = [zone]
    const p = w.players[0]
    const left = -weatherLine(front, p.d), right = shoreline(w.track, zone, p.d, w.tick + 1)
    assert.ok((right - left) * roadHalfWidth < 2 * rearTrack)
    p.x = (left + right) / 2 + offset
    return run(w, 1, { brake: true })
  }
  const l = cross(-.00001), r = cross(.00001)
  assert.ok(Math.abs(l.tire - r.tire) < .001)
  assert.ok(Math.abs(l.v - r.v) * hz < .001)
})

test('every chassis shares a bounded friction budget across all four moving corners', () => {
  for (const car of cars.keys()) {
    const w = bench({ car })
    for (let i = 0; i < 48; i++) {
      const p = w.players[0]
      const { v, lateral } = p
      const steer = i % 24 < 12 ? 1 : -1
      run(w, 1, { ...gas, steer, brake: i % 16 < 8, drift: i >= 24 })
      const ax = (p.v - v) * hz, ay = (p.lateral - lateral) * roadHalfWidth * hz
      assert.ok(Math.hypot(ax / 56, ay / 64) <= 1 + 1e-9)
      assert.ok(Math.abs(ay - p.tire) < 1e-9)
      assert.ok(loads(p).every(n => n >= 0 && n <= 2))
      assert.ok(tyreSlip(p) >= 0 && tyreSlip(p) <= 1)
    }
  }
})

test('a restored drift reproduces the same tyre feedback and stowed wheels fall silent', () => {
  const w = bench({}, .55), replica = bench({}, .55)
  const p = run(w, 14, { ...gas, steer: 1, drift: true })
  restore(replica, JSON.parse(JSON.stringify(snapshot(w))))
  const q = replica.players[0]
  assert.ok(tyreSlip(p) > .3)
  assert.ok(Math.abs(tyreSlip(p) - tyreSlip(q)) < .005)
  const live = loads(p)
  assert.ok(loads(q).every((n, i) => Math.abs(n - live[i]) < .01))
  for (const state of [{ route: sky }, { route: water }, { jump: 1 }, { rescue: 1 }]) {
    const airborne = { ...q, ...state }
    assert.deepEqual(loads(airborne), [0, 0, 0, 0])
    assert.equal(tyreSlip(airborne), 0)
  }
})
