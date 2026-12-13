import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, speedLimit } from '../public/game.js'
import { scatter, prizeRadius } from '../public/challenges.js'
import { guardRail, gateAhead, archFloor } from '../public/environment.js'
import { circuits, hz, roadHalfWidth, powerScale, forwardSpeed, clamp } from '../public/track.js'
import { sandstorm } from '../public/weather.js'
import { snapshot, restore } from '../public/protocol.js'

function arena(circuit = 1) {
  const w = createGame(697, { circuit }, [{}, {}])
  w.players.length = 2
  w.track.height.fill(0)
  w.track.bend.fill(0)
  for (const field of ['perils', 'voyages', 'forks', 'gaps', 'weather', 'zones', 'tunnels']) w.track[field] = []
  w.tick = 1
  w.ball = {
    type: 'party',
    d: 120,
    v: 24,
    x: 0,
    vx: 0,
    y: 0,
    vy: 0,
    hits: 0,
    spin: 0,
    born: w.tick,
    lock: 0,
    burst: 0,
  }
  return w
}

test('a driver can intercept a fresh drop on every circuit at cruise or full Hyper speed', () => {
  for (const circuit of circuits.keys()) {
    for (const v of [40, 70, speedLimit * Math.max(...powerScale)]) {
      const w = createGame(101 + circuit, { circuit }, [{}])
      w.players.length = 1
      w.tick = hz
      const p = w.players[0]
      Object.assign(p, { v, d: w.nextBall, x: 0 })
      for (let i = 0; i < 3 * hz; i++) {
        scatter(w)
        const b = w.ball
        assert.ok(b && b.y >= 0)
        if (b.hits) break
        // Aim using the visible velocity with bounded steering and lateral grip.
        const aim = clamp(b.x + 0.24 * b.vx, -0.91, 0.91)
        const turn = clamp((aim - p.x) * 6, -1.5, 1.5)
        p.lateral += clamp((turn - p.lateral) * 0.18, -0.105, 0.105)
        p.x += p.lateral / hz
        p.d += forwardSpeed(p) / hz
        w.tick++
      }
      assert.equal(p.fx, 'volley')
      assert.ok(w.ball.v > forwardSpeed(p) && p.boost > 0 && p.pitchRate < 0)
    }
  }
})

test('a swept high-speed side contact counts, with vertical and route separation', () => {
  function skim(x, y = 0, state) {
    const w = arena()
    // Both frame endpoints miss. At closest approach the sphere brushes a tire.
    Object.assign(w.players[0], { d: 121.3, v: 132, x: x / roadHalfWidth }, state)
    w.ball.y = y
    scatter(w)
    return w.ball
  }
  assert.equal(skim(3.04).hits, 1)
  assert.equal(skim(3.2).hits, 0)
  assert.equal(skim(0, 4.4).hits, 0)
  assert.equal(skim(0, 4.4, { air: 100, jump: 50, glide: 2.8 }).hits, 1)
  for (const state of [{ route: -1 }, { route: 1 }, { rescue: 80 }, { finish: 19 }])
    assert.equal(skim(0, 0, state).hits, 0)
})

test('one winner per volley, independent of the order of human and computer seats', () => {
  const w = arena()
  for (const p of w.players) Object.assign(p, { x: p.id ? -0.23 : 0.23, d: 119, v: 55 })
  w.players[1].bot = true
  const reverse = structuredClone(w)
  reverse.players.reverse()
  for (const game of [w, reverse]) {
    scatter(game)
    const winners = game.players.filter((p) => p.boost)
    assert.equal(winners.length, 1)
    assert.ok(winners[0].x * game.ball.vx < 0)
    game.tick++
    scatter(game)
    assert.equal(game.ball.hits, 1)
  }
  assert.deepEqual(w.ball, reverse.ball)
  assert.deepEqual(w.players, reverse.players.reverse())
})

test('rolling, rail rebound and gantry clearance match the growing sphere', () => {
  for (const hits of [0, 1, 2]) {
    const w = arena()
    const b = w.ball
    b.hits = hits
    const edge = (guardRail - prizeRadius(b)) / roadHalfWidth
    Object.assign(b, { x: edge - 0.4 / hz, vx: 1 })
    scatter(w)
    assert.ok(Math.abs(b.x - (edge - (0.6 * 0.94) / hz)) < 1e-10)
    assert.equal(b.vx, -0.94)
    assert.equal(b.spin, b.v / (hz * prizeRadius(b)))
  }
  const near = arena()
  Object.assign(near.ball, { x: 1, vx: 0.3 })
  Object.assign(near.players[0], { x: 0.83, v: 55, d: 119 })
  scatter(near)
  assert.equal(near.ball.hits, 1)
  assert.ok(near.ball.vx < 0 && near.ball.x * roadHalfWidth + prizeRadius(near.ball) <= guardRail)

  for (const circuit of circuits.keys()) {
    const w = arena(circuit)
    const { length } = w.track
    assert.equal(gateAhead(w.track, length - 82), 82)
    assert.equal(gateAhead(w.track, length + 1), 299)
    w.ball = null
    w.nextBall = length - 40
    Object.assign(w.players[0], { d: w.nextBall, v: 45 })
    for (let i = 0; i < 2 * hz; i++) {
      scatter(w)
      assert.ok(w.ball.y + 2 * prizeRadius(w.ball) < archFloor)
      if (w.ball.d >= length + 4) break
      w.tick++
    }
    assert.ok(w.ball.d >= length + 4)
  }
})

test('surface-specific rebound decays into rolling without clipping below the road', () => {
  const effects = []
  for (const circuit of [0, 1, 2, 3]) {
    const w = arena(circuit)
    if (circuit < 3) w.track.zones.push({ d: 20, end: 240, side: 1 })
    Object.assign(w.ball, { x: 0.6, y: 0.012, vy: -5, vx: 0.5 })
    scatter(w)
    const b = w.ball
    assert.ok(b.y >= 0 && b.vy > 0 && b.vy < 5)
    effects.push(b.vy)
    for (let i = 0; i < 4 * hz; i++) {
      w.tick++
      scatter(w)
      assert.ok(b.y >= 0)
    }
    assert.equal(b.y, 0)
    assert.equal(b.vy, 0)
  }
  const [water, sand, ice, dry] = effects
  assert.ok(sand < water && water < dry && dry < ice)
})

test('crosswind deflects the prize and a synchronized client reproduces each bounce', () => {
  const w = arena()
  w.track.weather = [{ type: sandstorm, start: 0, end: 600, side: -1, power: 1, phase: 0 }]
  Object.assign(w.ball, { y: 2, vy: 1 })
  const copy = structuredClone(w)
  scatter(w)
  assert.ok(w.ball.vx < 0)
  restore(copy, snapshot(w))
  for (let i = 0; i < 3 * hz; i++) {
    for (const game of [w, copy]) {
      game.tick++
      scatter(game)
    }
    assert.deepEqual(copy.ball, w.ball)
  }
})
