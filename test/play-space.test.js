import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routes } from '../public/catalog.js'
import { hz, roadHalfWidth } from '../public/chassis.js'
import { createGame, step } from '../public/game.js'
import {
  clockRate, collapse, coreSpeed, magneticPose, magneticSection, magneticWidth,
  polarity, spaceLength, spaceLine,
} from '../public/play-space.js'
import { snapshot, restore } from '../public/protocol.js'
import { integrateWorld, siteRole, siteX } from '../public/worlds.js'
import { siteCount } from '../public/world-state.js'

function course(world, options = {}) {
  const circuit = routes.findIndex(route => route.world === world)
  const w = createGame(21, { circuit, laps: 2, racers: 4, power: 0, ...options }, [{}, {}, {}, {}])
  w.tick = 30
  return w
}

function enter(w, site, id = 0, speed = 55, x = siteX(w, site)) {
  const p = w.players[id]
  p.x = x
  p.d = site.d - .25
  p.v = speed
  step(w, w.players.map(() => ({ gas: 1 })))
  assert.ok(p.d > site.d)
  return p
}

function advance(w, d, x, bot = false) {
  const p = { ...w.players[0], d, x, bot, v: 60, lateral: 1.2 }
  const move = { p, x: x + p.lateral / hz, stride: 1 / hz, distance: 1, surfaceScale: 1 }
  integrateWorld(w, move, () => {})
  return move
}

test('lunar capture follows the visible moving lane and primes each pilot separately', () => {
  const w = course('orbit')
  const [moon, core] = w.track.sites
  const lanes = new Set()
  for (; w.tick < 250; w.tick += 12) lanes.add(siteX(w, moon))
  assert.ok(Math.max(...lanes) > .58 && Math.min(...lanes) < -.58)
  const far = -Math.sign(siteX(w, moon))
  assert.ok((advance(w, moon.d - 3, far).p.lateral - 1.2) * far < 0)
  const first = enter(w, moon)
  assert.equal(first.fx, 'magnet')
  first.d += 20
  enter(w, moon, 1)
  assert.equal(siteCount(w, moon), 2)

  const restored = course('orbit')
  restore(restored, snapshot(w))
  for (const id of [0, 1, 2]) {
    const p = enter(restored, core, id)
    assert.equal(p.fx, 'launch')
    assert.equal(p.air, p.jump)
    assert.ok(p.trick)
    assert.equal(p.trail > 0, id < 2)
    // Clear the landing strip for the next independent racer.
    p.d += 200
  }
})

test('holding a drift fixes the racing line without losing a lunar capture', () => {
  const w = course('orbit')
  const moon = w.track.sites[0]
  const p = w.players[0]
  p.slide = 1
  const x = siteX(w, moon) - .3
  const lateral = steer => {
    p.steer = steer
    return advance(w, moon.d - 1, x).p.lateral
  }
  assert.equal(lateral(1), 1.2)
  assert.equal(lateral(-1), 1.2)
  const easing = lateral(.5)
  assert.ok(easing > 1.2 && easing < lateral(0))
  p.steer = 1
  p.d = moon.d - .2
  p.x = x
  p.v = 50
  step(w, [{ gas: 1, steer: 1, drift: true }])
  assert.equal(p.fx, 'magnet')
  assert.ok(p.boost > 0 && p.charge > 0)
})

test('only a fast approach unlocks the chord and an aligned flight finds the central ring', () => {
  const w = course('orbit')
  const core = w.track.sites[1]
  const slow = enter(w, core, 0, coreSpeed - 5)
  assert.equal(slow.jump, 0)
  slow.d += 250
  const p = enter(w, core, 1)
  const start = w.tick
  const end = core.d + spaceLength(core)
  let through = false
  while (w.tick < start + 170 && p.d < end) {
    const steer = Math.min(1, Math.max(-1, (core.x - p.x) * 6 - p.lateral))
    step(w, [{}, { steer, gas: 1 }])
    if (p.fx === 'ring' && p.stamp === w.tick) {
      assert.ok(Math.abs(p.d - (core.d + end) / 2) < 2)
      assert.ok(p.jump > 0)
      through = true
    }
  }
  assert.ok(through && p.d >= end)
  assert.ok((w.tick - start) * 55 / hz < spaceLength(core) * .85)
  assert.equal(spaceLine(w, end + 1), null)
})

test('temporal lanes dilate a swept turn without altering the stored velocity', () => {
  const w = course('time')
  const rift = w.track.sites[0]
  const x = siteX(w, rift)
  const d = rift.d + spaceLength(rift) / 2
  assert.equal(spaceLine(w, d), x)
  assert.equal(siteX(w, w.track.sites[w.track.siteCount]), -x)
  for (const [line, rate] of [[x, 1.48], [0, 1], [-x, .6]]) {
    for (const bot of [false, true]) {
      const m = advance(w, d, line, bot)
      assert.equal(clockRate(w, m.p), rate)
      assert.equal(m.p.v, 60)
      assert.equal(m.distance, rate)
      assert.ok(Math.abs(m.stride * hz - rate) < 1e-10)
      assert.ok(Math.abs((m.x - line) * hz - 1.2 * rate) < 1e-10)
    }
    for (const at of [rift.d, rift.d + spaceLength(rift)])
      assert.equal(clockRate(w, { d: at, x: line }), 1)
  }
})

test('rewinding fallen masonry changes the actual passage, holds for the pack and closes again', () => {
  const w = course('time')
  const [, key, gate] = w.track.sites
  assert.equal(siteRole(w, gate), 'danger')
  assert.ok(enter(w, gate, 0).stun > 0)
  enter(w, key, 1)
  w.tick += 16
  const falling = collapse(w, gate)
  assert.ok(falling > .5 && falling < 1)
  // A second racer restarts the rewind mid-animation without a snap.
  w.players[1].d += 60
  enter(w, key, 2)
  assert.ok(Math.abs(collapse(w, gate) - falling) < .02)
  w.tick += Math.round((gate.d - key.d) / 35 * hz)
  assert.equal(collapse(w, gate), 0)
  assert.equal(siteRole(w, gate), 'shortcut')
  w.players[0].d += 100
  assert.equal(enter(w, gate, 3).fx, 'stream')
  w.tick += 30 * hz
  assert.equal(collapse(w, gate), 1)
  assert.equal(siteRole(w, gate), 'danger')

  const safe = course('time', { perils: 'off' })
  const ruin = safe.track.sites[2]
  assert.equal(siteRole(safe, ruin), null)
  assert.equal(enter(safe, ruin).stun, 0)
})

test('the charged line flips once per pack and survives a replay checkpoint', () => {
  const w = course('magnetic')
  const [pole, coil, exit] = w.track.sites
  const sign = polarity(w, coil)
  const x = siteX(w, coil)
  enter(w, pole).d += 30
  enter(w, pole, 1).d += 60
  assert.equal(siteRole(w, pole), null)
  assert.equal(siteCount(w, pole), 1)
  assert.equal(siteX(w, coil), -x)
  assert.equal(polarity(w, exit), -sign)
  const replay = course('magnetic')
  restore(replay, snapshot(w))
  assert.equal(polarity(replay, replay.track.sites[1]), -sign)
  w.tick += 3 * hz
  assert.equal(siteRole(w, pole), 'switch')
  enter(w, pole, 2)
  assert.equal(siteX(w, coil), x)
})

test('coil cross sections preserve tyre distance up the walls and across the ceiling', () => {
  const { track } = course('magnetic')
  const coil = track.sites[1]
  const end = coil.d + spaceLength(coil)
  assert.equal(magneticSection(track, coil.d - .1), null)
  assert.equal(magneticPose(track, end + .1, 1), null)
  for (let i = 0; i <= 50; i++) {
    const d = coil.d + i / 50 * spaceLength(coil)
    const at = x => magneticPose(track, d, x)
    for (const x of [.05, .25, .5, .76, .95]) {
      const q = at(x), other = at(-x), next = at(x + .0001)
      assert.equal(q.x, -other.x)
      assert.equal(q.y, other.y)
      assert.equal(q.roll + other.roll, 0)
      const width = Math.hypot(next.x - q.x, next.y - q.y) * 10000
      assert.ok(Math.abs(width - magneticWidth(q.k)) < 1e-5)
      if (!i || i === 50) assert.deepEqual(q, { x: x * roadHalfWidth, y: 0, roll: 0, k: 0 })
    }
    assert.ok(at(1.3).x > .3, 'opposing railings never intersect')
  }
  const middle = (coil.d + end) / 2
  const wall = magneticPose(track, middle, .55)
  assert.ok(Math.abs(wall.roll - Math.PI / 2) < .1)
  const roof = magneticPose(track, middle, .95)
  assert.equal(roof.roll, Math.PI)
  assert.ok(roof.y >= 13)
})

test('the energized roof trades a longer climb for a faster crossing for either seat type', () => {
  const w = course('magnetic')
  const coil = w.track.sites[1]
  const d = coil.d + spaceLength(coil) / 2
  const x = spaceLine(w, d)
  assert.equal(Math.abs(magneticPose(w.track, d, x).roll), Math.PI)
  for (const bot of [false, true]) {
    const roof = advance(w, d, x, bot)
    const other = advance(w, d, -x, bot)
    assert.ok(roof.distance > 1.5 * other.distance)
    assert.ok(roof.surfaceScale > 3)
    assert.ok(Math.abs((roof.x - x) * hz * roof.surfaceScale - roof.p.lateral) < 1e-10)
    const wall = advance(w, d, x * .55, bot)
    assert.ok((wall.p.lateral - 1.2) * x > 0)
  }
})

test('every space gate gives a human and an AI driver the same boost, launch or impact', () => {
  for (const world of ['orbit', 'time', 'magnetic']) {
    const manual = course(world)
    const seen = new Set()
    for (const s of manual.track.sites) {
      if (seen.has(s.kind)) continue
      seen.add(s.kind)
      const outcomes = [false, true].map(bot => {
        const w = course(world)
        w.players[0].bot = bot
        const site = w.track.sites[s.id]
        const { fx, jump, boost, stun } = enter(w, site)
        assert.ok(fx && (siteCount(w, site) || stun), site.kind)
        return { fx, jump: jump > 0, boosted: boost > 0, stun }
      })
      assert.deepEqual(outcomes[0], outcomes[1], s.kind)
    }
  }
})

test('a pickup and a hazard on the wall do not reach a driver on the ceiling', () => {
  for (const [type, gap] of [['box', .36], ['cone', .19]]) {
    for (const near of [false, true]) {
      const w = course('magnetic')
      const coil = w.track.sites[1]
      const d = coil.d + spaceLength(coil) / 2
      const x = spaceLine(w, d)
      const object = { type, d, x: near ? x : x - Math.sign(x) * gap }
      w.track.objects = [object]
      w.track.rings = []
      const p = enter(w, object, 0, 48, x)
      assert.equal((type === 'box' ? p.item : p.stun) > 0, near, type)
    }
  }
})
