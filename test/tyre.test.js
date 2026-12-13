import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanInput, createGame, idle } from '../public/game.js'
import { hz, powerScale, roadHalfWidth, shoreline, topSpeed } from '../public/track.js'
import { frost, weatherLine } from '../public/weather.js'
import { restore, snapshot } from '../public/protocol.js'
import { gas, run } from './race-fixture.js'

const stop = { brake: true }

function road({ car = 0, power = 0, terrain = -1, side = 1, v = 49, x = 0, slope = 0 } = {}) {
  const w = createGame(9, { circuit: Math.max(terrain, 0), laps: 1, power }, [{ car }])
  w.players.length = 1
  Object.assign(w.players[0], { x, v, d: 100 })
  w.tick = hz - 1
  w.nextBall = Infinity
  const t = w.track
  t.bend.fill(0)
  for (let i = 0; i < t.height.length; i++) t.height[i] = slope * i
  t.objects = t.rings = t.schedule = t.weather = t.perils = t.voyages = t.forks = t.gaps = t.tunnels = []
  t.zones = terrain < 0 ? [] : [{ d: 0, end: 1100, side }]
  return w
}

test('analogue throttle meters launch torque on all karts and power levels', () => {
  for (const car of topSpeed.keys()) {
    for (const power of powerScale.keys()) {
      let previous = 0
      for (const pressure of [0.05, 0.25, 0.75, 1]) {
        const p = run(road({ car, power, v: 0 }), 5, { gas: pressure })
        assert.ok(p.v > previous)
        previous = p.v
      }
    }
  }
})

test('both digital and analogue braking survive repeated input validation and network restoration', () => {
  for (const brake of [false, true, 0.19, 0.74, 1]) {
    const input = { ...idle, brake }
    assert.deepEqual(cleanInput(cleanInput(input)), input)
  }
  for (const brake of [-3, NaN, Infinity, null, '1', {}, []]) assert.equal(cleanInput({ brake }).brake, false)
  assert.equal(Number(cleanInput({ brake: 12 }).brake), 1)

  const speeds = [0, 0.25, 0.5, 0.75, 1].map((brake) => run(road(), 18, { ...gas, brake }).v)
  for (let i = 1; i < speeds.length; i++) assert.ok(speeds[i] < speeds[i - 1])
  assert.equal(speeds.at(-1), run(road(), 18, stop).v)
  const server = road()
  const client = road()
  const input = { gas: 0.7, brake: 0.35, steer: 0.7 }
  run(server, 8, input)
  restore(client, JSON.parse(JSON.stringify(snapshot(server))))
  const p = run(server, 4, input)
  const q = run(client, 4, input)
  for (const key of ['x', 'v', 'lateral', 'brake']) assert.ok(Math.abs(p[key] - q[key]) < 0.003)
})

test('coast drag builds with speed and has no discontinuity at the engine governor', () => {
  const drag = (v) => (v - run(road({ v }), 1, idle).v) * hz
  const top = topSpeed[0]
  assert.ok(drag(10) < drag(30) && drag(30) < drag(top) && drag(top) < drag(65))
  assert.ok(drag(top + 0.01) - drag(top - 0.01) < 0.1)
})

test('the grade changes stopping distance even when the tyres have saturated on ice', () => {
  for (const terrain of [-1, 2]) {
    const distances = [0.18, 0, -0.18].map((slope) => {
      const p = run(road({ terrain, slope, x: 0.65 }), 180, stop)
      assert.equal(p.v, 0)
      return p.d
    })
    assert.ok(distances[0] < distances[1] && distances[1] < distances[2])
  }
})

function edge(side, offset, weather = false, steer = 0) {
  const w = road({ terrain: weather ? -1 : 2, side })
  const p = w.players[0]
  const f = { type: frost, start: 0, end: 440, side, phase: 0, power: 1 }
  if (weather) w.track.weather = [f]
  const seam = weather ? side * weatherLine(f, p.d) : shoreline(w.track, w.track.zones[0], p.d, w.tick + 1)
  Object.assign(p, { x: seam + side * offset, brake: 1 })
  return run(w, 1, { ...stop, steer: steer * side })
}

test('a wheel touching ice progressively gives up grip before the centre crosses a moving edge', () => {
  for (const weather of [false, true]) {
    for (const side of [-1, 1]) {
      const sample = (offset) => edge(side, offset, weather)
      const a = sample(-0.001)
      const b = sample(0.001)
      assert.equal(a.terrain, -1)
      assert.equal(b.terrain, 2)
      assert.ok((b.v - a.v) * hz < 0.5)
      assert.ok(sample(-0.24).v < a.v && a.v < b.v && b.v < sample(0.24).v)
    }
  }
})

test('mixed-grip braking tugs towards the dry side with mirrored steering and no pull on uniform ground', () => {
  for (const steer of [0, -0.5, 0.5]) {
    const left = edge(-1, 0, false, steer)
    const right = edge(1, 0, false, steer)
    assert.equal(left.x, -right.x)
    assert.equal(left.lateral, -right.lateral)
    assert.equal(left.v, right.v)
    if (!steer) assert.ok(left.lateral > 0 && left.lateral < 0.1)
  }
  for (const offset of [-0.25, 0.25]) assert.equal(edge(1, offset).lateral, 0)
})

test('a full-lock reversal stores only the grip delivered to the road', () => {
  const w = road()
  const p = w.players[0]
  for (let i = 0; i < 36; i++) {
    const { lateral, v } = p
    const input = i < 18 ? { ...gas, steer: 1, drift: true } : { ...stop, steer: -1 }
    run(w, 1, input)
    const ax = (p.v - v) * hz
    const ay = (p.lateral - lateral) * roadHalfWidth * hz
    assert.ok(Math.abs(ay - p.tire) < 1e-9)
    assert.ok(Math.hypot(ax / 56, ay / 64) <= 1 + 1e-9)
  }
  assert.ok(p.lateral < 0)
})

test('a standing-water crossing takes more steering authority away at speed', () => {
  function ratio(v) {
    const turn = (terrain) => run(road({ v, terrain, x: 0.65 }), 1, { ...gas, steer: 1 }).lateral
    return turn(0) / turn(-1)
  }
  const slow = ratio(20), fast = ratio(65)
  assert.ok(slow < 1 && fast < slow && fast > 0)
})
