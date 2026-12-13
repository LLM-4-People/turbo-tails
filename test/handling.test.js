import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, step, idle } from '../public/game.js'
import { forwardSpeed, hoverHeight, roadHalfWidth, hz } from '../public/track.js'
import { restore, snapshot } from '../public/protocol.js'
import { gas, run } from './race-fixture.js'

function straight(drivers = [{}]) {
  const w = createGame(138, { circuit: 0, laps: 2 }, drivers)
  w.players.length = drivers.length
  w.tick = hz
  w.track.bend.fill(0)
  w.track.height.fill(0)
  w.track.objects = w.track.zones = w.track.schedule = []
  Object.assign(w.players[0], { d: 100, x: 0, v: 40 })
  return w
}

test('the suspension loads up under acceleration, steering and braking, then settles', () => {
  const w = straight()
  const p = run(w, 9, { ...gas, steer: 0.75 })
  assert.ok(p.pitch > 0.01 && p.roll > 0.02 && p.tire > 0)
  const copy = straight()
  restore(copy, snapshot(w))
  for (const key of ['pitch', 'roll', 'heave', 'pitchRate', 'rollRate', 'heaveRate', 'tire'])
    assert.ok(Math.abs(copy.players[0][key] - p[key]) < 0.001)
  run(w, 12, { ...idle, brake: true })
  assert.ok(p.pitch < -0.05)
  run(w, hz * 2, { ...idle, brake: true })
  assert.equal(p.v, 0)
  assert.ok(Math.abs(p.pitch) + Math.abs(p.roll) + Math.abs(p.heave) < 0.001)
})

test('grade opposes thrust and the outside wheels lift the body on the curb', () => {
  function hill(slope) {
    const w = straight()
    for (let i = 0; i < 150; i++) w.track.height[i] = i * slope
    return run(w, 10, gas).v
  }
  assert.ok(hill(0.1) < hill(0) && hill(0) < hill(-0.1))
  for (const side of [-1, 1]) {
    const w = straight()
    w.players[0].x = side * 0.93
    const p = run(w, 15, gas)
    assert.ok(p.roll * side > 0.03 && p.heave > 0.04)
  }
})

test('combined braking and cornering share available grip across materials', () => {
  function sample(steer, ice = false) {
    const w = straight()
    if (ice) {
      w.track.id = 2
      w.track.zones = [{ side: 1, d: 0, end: 190 }]
      w.players[0].x = 0.6
    }
    return run(w, 9, { ...idle, brake: true, steer })
  }
  const dry = sample(0)
  const turning = sample(1)
  const sliding = sample(1, true)
  assert.ok(turning.v > dry.v && sliding.v > turning.v)
  assert.ok(turning.lateral > sliding.lateral && sliding.lateral > 0)
})

test('a jump follows a symmetric arc, limits air steering and damps the landing', () => {
  const w = straight()
  const p = w.players[0]
  p.item = 5
  run(w, 1, { ...gas, use: true })
  assert.equal(hoverHeight(p), 0)
  const start = p.v
  run(w, 9, { ...gas, steer: 1, brake: true })
  assert.ok(p.v <= start && p.v > start - 1 && p.lateral < 0.15 && p.pitch > 0)
  const rise = hoverHeight(p)
  run(w, p.jump - 9, idle)
  assert.ok(Math.abs(hoverHeight(p) - rise) < 1e-8 && p.pitch < 0)
  run(w, 9, idle)
  assert.equal(hoverHeight(p), 0)
  assert.equal(p.landing, w.tick)
  run(w, 3, idle)
  assert.ok(p.heave < -0.03)
  run(w, hz, idle)
  assert.ok(Math.abs(p.heave) < 0.001)
})

test('glancing contact conserves both momentum components and dissipates energy', () => {
  const w = straight([{}, { car: 2 }])
  const [a, b] = w.players
  Object.assign(a, { d: 98.4, v: 48, x: -0.15, lateral: 0.45 })
  Object.assign(b, { d: 100, v: 28, x: 0.075, lateral: -0.2 })
  const solo = w.players.map((p) => {
    const one = straight()
    Object.assign(one.players[0], p, { id: 0 })
    return run(one, 1, gas)
  })
  step(w, [gas, gas])
  assert.equal(a.contact, w.tick)
  assert.equal(b.contact, w.tick)
  const total = ([u, v], measure) => measure(u) + 1.28 * measure(v)
  for (const measure of [forwardSpeed, (p) => p.lateral * roadHalfWidth])
    assert.ok(Math.abs(total(w.players, measure) - total(solo, measure)) < 1e-8)
  const energy = (p) => p.v ** 2
  assert.ok(total(w.players, energy) < total(solo, energy))
  assert.ok(b.v > solo[1].v && a.v < solo[0].v)
})
