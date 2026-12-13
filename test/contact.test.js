import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, idle, speedLimit, step } from '../public/game.js'
import { cars, forwardSpeed, fromSeed, hz, powerScale, roadHalfWidth } from '../public/track.js'
import { contacts, mass } from '../public/contact.js'
import { sky, water } from '../public/branches.js'

function straight(...drivers) {
  const w = createGame(23, { power: 2, circuit: 0 }, drivers)
  w.players.length = drivers.length
  w.tick = hz
  w.track.bend.fill(0)
  w.track.height.fill(0)
  w.track.schedule = w.track.zones = w.track.weather = w.track.objects = []
  for (const p of w.players) Object.assign(p, { d: 100, x: 0, v: 50 }, drivers[p.id])
  return w
}

test('sliding along a rail costs less than hitting it squarely and leaves room to steer back', () => {
  function strike(lateral, car = 0, shield = 0) {
    const side = Math.sign(lateral)
    const w = straight({ lateral, car, shield, x: 0.9999 * side, boost: 48 })
    step(w, [idle])
    const p = w.players[0]
    assert.ok(p.lateral * side < 0 && p.x * side < 1 && p.x * side > 0.97)
    const hit = { ...p }
    for (let i = 0; i < hz / 3; i++) step(w, [{ gas: 1, steer: -side }])
    assert.ok(p.x * side < 0.75)
    return hit
  }
  const graze = strike(0.14)
  const hard = strike(1.6)
  assert.equal(graze.contact, 0)
  assert.ok(graze.boost && graze.v > 48)
  assert.equal(hard.fx, 'bump')
  assert.ok(hard.contact && !hard.boost)
  assert.ok(hard.v < graze.v - 4 && hard.v > 30)
  assert.ok(hard.v < strike(1.6, 2).v)
  assert.ok(hard.v < strike(1.6, 0, 120).v)
  assert.equal(hard.v, strike(-1.6).v)
})

test('the sweep catches a Hyper sideswipe even with both frame endpoints outside the bumper', () => {
  const w = straight({ v: 130, x: 3.09 / roadHalfWidth }, { v: 0, d: 101 })
  const [a, b] = w.players
  const distance = () => Math.hypot((b.x - a.x) * roadHalfWidth, b.d - a.d)
  assert.ok(distance() > 3.2)
  step(w, [idle, idle])
  assert.ok(distance() > 3.2 && a.d > b.d)
  assert.equal(a.contact, w.tick)
  assert.equal(b.contact, w.tick)
  assert.ok(a.lateral > 0 && b.lateral < 0 && b.v > 0)
})

test('impact changes this tick’s travel before checking pickups, without moving anyone backwards', () => {
  const w = straight({ v: 130 }, { d: 103.25, v: 0 })
  const [a, b] = w.players
  w.track.objects = [{ type: 'boost', x: 0, d: 101.32 }]
  step(w, [idle, idle])
  assert.ok(a.d > 100 && a.d < 101.32 && !a.boost)
  assert.ok(b.d > 103.25 && b.d - a.d > 3)
  for (let i = 0; i < 3; i++) step(w, [idle, idle])
  assert.ok(a.d > 101.32 && a.boost)
})

test('the finish respects the exact crossing time before and after a mid-step impact', () => {
  function race(rear, line) {
    const w = straight({ x: rear ? 0 : -0.75, v: 135 }, { v: 40 }, { x: 0.75, v: 40 })
    const [a, b, c] = w.players
    a.d = w.end - line - 4
    b.d = w.end - line
    c.d = w.end - 0.09
    step(w, [])
    assert.ok(c.finish < b.finish)
    return { a, b, tick: w.tick }
  }
  const clean = race(false, 0.1)
  const late = race(true, 0.1)
  assert.equal(late.b.finish, clean.b.finish)
  assert.equal(late.b.contact, 0)

  const free = race(false, 0.6)
  const hit = race(true, 0.6)
  assert.equal(hit.b.contact, hit.tick)
  // For equal masses on a straight, the travel lost by the rear kart
  // is exactly the distance gained by the front kart during this tick.
  const runout = free.b.v / hz + (free.a.d - hit.a.d) - 0.6
  const expected = hit.tick - (runout * hz) / hit.b.v
  assert.ok(Math.abs(hit.b.finish - expected) < 1e-9 && hit.b.finish < free.b.finish)

  function rail(x) {
    const w = straight({ x, v: 58, lateral: 1.2 })
    const [p] = w.players
    p.d = w.end - 0.1
    step(w, [])
    assert.equal(p.contact, 0)
    return p.finish
  }
  assert.equal(rail(0.99), rail(0.966))
})

test('a clean jump clears a rival but two karts can touch at the same height', () => {
  function crossing(second) {
    const flight = { jump: 25, air: 47 }
    const w = straight(
      { x: -0.2, lateral: 1, ...flight },
      { x: 0.2, lateral: -1, ...(second && flight) }
    )
    step(w, [idle, idle])
    return w.players
  }
  const [air, ground] = crossing(false)
  const [left, right] = crossing(true)
  assert.ok(air.lateral > 0 && ground.lateral < 0 && !air.contact && !ground.contact)
  assert.ok(left.lateral < 0 && right.lateral > 0 && left.contact && right.contact)
})

test('a vertical pass clears bumpers in the clouds and underwater, while a level pass makes contact', () => {
  for (const route of [sky, water])
    for (const level of [false, true]) {
      const w = straight(
        { x: -0.2, lateral: 1, altitude: 1.1 },
        { x: 0.2, lateral: -1, altitude: level ? 1.1 : -1.1 }
      )
      const d = w.track.voyages.find((f) => f.kind === route).start + 90
      for (const p of w.players) Object.assign(p, { route, d })
      step(w, [idle, idle])
      const [a, b] = w.players
      if (level) assert.ok(a.lateral < 0 && b.lateral > 0 && a.contact && b.contact)
      else assert.ok(a.lateral > 0 && b.lateral < 0 && !a.contact && !b.contact)
    }
})

test('a shove over the open edge causes a fall, while a shield or a reef catches it', () => {
  function shove(route, shield = 0) {
    const w = straight({ x: 0.6, lateral: 2.25 }, { x: 0.999, shield })
    const d = w.track.voyages.find((f) => f.kind === route).start + 90
    for (const p of w.players) Object.assign(p, { route, d })
    step(w, [idle, idle])
    const p = w.players[1]
    assert.equal(p.contact, w.tick)
    return p
  }
  assert.ok(shove(sky).rescue)
  const guarded = shove(sky, 90)
  assert.ok(!guarded.rescue && !guarded.shield && guarded.fx === 'guard')
  const bank = shove(water)
  assert.ok(!bank.rescue && bank.lateral < 0)
})

test('a chain collision propagates through the whole pack independently of player seats', () => {
  const grid = [135, 110, 90, 50, 10, 0].map((v, i) => ({ x: 0, d: 100 + i * 3.2, v }))
  function pileup(drivers) {
    const w = straight(...drivers)
    step(w, [])
    const ordered = w.players
      .map(({ id, d, v }) => {
        assert.ok(d >= drivers[id].d)
        return [d, v]
      })
      .sort(([a], [b]) => a - b)
    assert.ok(ordered.at(-1)[1] > 40)
    for (let i = 1; i < ordered.length; i++) assert.ok(ordered[i][0] - ordered[i - 1][0] > 3)
    return ordered
  }
  assert.deepEqual(pileup(grid), pileup(grid.toReversed()))
})

test('oblique impacts preserve both momentum components and stay within the energy and speed bounds', () => {
  const random = fromSeed(88121)
  const limit = powerScale[2] * speedLimit
  const w = straight({}, {})
  const total = (quantity) => w.players.reduce((s, p) => s + mass(p) * quantity(p), 0)
  const energy = (p) => p.v ** 2
  const lateral = (p) => p.lateral * roadHalfWidth
  let hits = 0
  for (let i = 0; i < 1024; i++) {
    const angle = random() * 2 * Math.PI
    const gap = 3.2 + random()
    const moves = w.players.map((p) => {
      const v = random() * limit
      Object.assign(p, {
        car: Math.floor(random() * cars.length),
        v,
        lateral: ((random() * 2 - 1) * 0.68 * v) / roadHalfWidth,
        contact: 0,
        x: (Math.sin(angle) * gap * p.id) / roadHalfWidth,
        d: Math.cos(angle) * gap * p.id,
      })
      return { p, x: p.x + p.lateral / hz, distance: forwardSpeed(p) / hz, stride: 1 / hz }
    })
    const start = [total(forwardSpeed), total(lateral), total(energy)]
    contacts(moves, hz, limit)
    if (moves[0].p.contact) hits++
    const [a, b] = moves
    const distance = Math.hypot((a.x - b.x) * roadHalfWidth, a.p.d + a.distance - b.p.d - b.distance)
    assert.ok(distance > 3.17)
    assert.ok(Math.abs(total(forwardSpeed) - start[0]) < 1e-8)
    assert.ok(Math.abs(total(lateral) - start[1]) < 1e-8)
    assert.ok(total(energy) <= start[2] + 1e-8)
    for (const { p, distance } of moves) assert.ok(p.v <= limit && distance >= 0)
  }
  assert.ok(hits > 100)
})
