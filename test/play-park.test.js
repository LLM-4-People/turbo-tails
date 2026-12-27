import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routes } from '../public/catalog.js'
import { forwardSpeed, hz, roadHalfWidth } from '../public/chassis.js'
import { createGame } from '../public/game.js'
import { ridePose, rideSpec } from '../public/play-park.js'
import { integrateWorld, packLiving, restoreLiving, siteRole, siteX } from '../public/worlds.js'
import { siteCount, siteOwner } from '../public/world-state.js'
import { mirrorPilot, run } from './race-fixture.js'

function race(name, options = {}, seed = 1337) {
  const circuit = routes.findIndex(r => r.world === name)
  return createGame(seed, {
    circuit, laps: 2, racers: 4, events: 'off', weather: 'off', prize: 'off', ...options,
  }, [{}, {}])
}

// Use the exact deck position at the crossing, including the simulation tick
// increment and the travel from the previous frame.
function approach(w, s, tick, seat = 0, extra = {}) {
  w.tick = tick
  const x = siteX(w, s)
  w.tick--
  return Object.assign(w.players[seat], { d: s.d - 0.2, x, v: 56, ...extra })
}

function phaseTick(w, s, accept, start = 700) {
  for (w.tick = start; w.tick < start + 500; w.tick++) if (accept(ridePose(w, s))) return w.tick
  assert.fail('Missing stroke on ' + s.kind)
}

test('every moving contact mirrors its model, and cabin pairs share a clear flight path', () => {
  for (const name of ['park', 'clock']) {
    const w = race(name, { laps: 5 })
    const mirror = race(name, { direction: 'mirror', laps: 5 })
    const other = race(name, {}, 119)
    for (const s of w.track.sites) {
      const reflected = mirror.track.sites[s.id]
      if (s.lap === 0) assert.notEqual(other.track.sites[s.id].phase, s.phase)
      if (s.kind === 'wheel') {
        const second = w.track.sites[s.id + 1]
        const gap = second.d - s.d
        assert.equal(second.kind, 'relay')
        assert.ok(gap >= 21 && gap <= 38 && gap <= s.clear)
      }
      for (const tick of [0, 101, 601, 5027]) {
        w.tick = mirror.tick = tick
        const pose = ridePose(w, s)
        assert.equal(pose.x, siteX(w, s))
        assert.ok(Math.abs(pose.x) < 1 && pose.y >= 0)
        assert.ok(Math.abs(pose.x + siteX(mirror, reflected)) < 1e-9)
        if (s.kind === 'wheel') {
          const r = rideSpec.wheelRadius
          assert.ok(Math.abs(Math.hypot(pose.x * roadHalfWidth, r + rideSpec.wheelFloor - pose.y) - r) < 1e-9)
        }
      }
    }
  }
})

test('riding the coaster powers a true aerial cabin transfer that a grounded kart misses', () => {
  const w = race('park')
  const [rail, first, second, house] = w.track.sites
  approach(w, rail, 50)
  const p = run(w)
  assert.ok(p.boost > 0)
  const tick = phaseTick(w, first, pose => Math.abs(pose.x) < 0.02)
  assert.equal(ridePose(w, first).charged, 1)
  approach(w, first, tick, 0, { lateral: 0 })
  run(w)
  const air = p.air
  assert.ok(air && p.trick)
  for (let i = 0; i < air && p.d < second.d; i++) run(w)
  assert.equal(siteCount(w, second), 1)
  assert.ok(p.jump > air && p.takeoff > 0)
  approach(w, second, w.tick + 1, 1)
  run(w)
  assert.equal(siteCount(w, second), 1)
  assert.equal(w.players[1].jump, 0)
  approach(w, second, w.tick + 1, 1, { glide: 0, air: 240, jump: 100 })
  run(w)
  assert.equal(siteCount(w, second), 1)
  Object.assign(w.players[1], { glide: -1, air: 0, jump: 0 })
  approach(w, house, w.tick + 900, 1)
  run(w)
  w.tick += 2 * hz
  assert.equal(siteRole(w, house), 'shortcut')
  w.tick += 2 * hz
  assert.equal(siteRole(w, house), 'danger')
})

test('the roof collapses once, leaving debris on later laps and reconnected clients', () => {
  const w = race('park')
  const gate = w.track.sites[3]
  const next = w.track.sites[gate.id + w.track.siteCount]
  approach(w, gate, 400, 1)
  run(w)
  assert.equal(siteOwner(w, gate), 1)
  assert.equal(siteRole(w, gate), 'shortcut')
  const client = race('park')
  restoreLiving(client, packLiving(w))
  approach(client, next, 400 + 2 * hz)
  assert.equal(ridePose(client, next).progress, 1)
  assert.ok(run(client).stun > 0)
  assert.equal(siteCount(client, next), 1)
  assert.equal(siteOwner(client, next), 1)
  assert.equal(ridePose(w, gate).progress, 0)
  client.perils = 'off'
  assert.equal(siteRole(client, next), null)
})

function sweep(w, s, x, z, extra = {}) {
  const p = { ...w.players[1], x, d: s.d + z - 0.5, v: hz, ...extra }
  const move = { p, x, distance: 1, stride: 1 / hz }
  integrateWorld(w, move)
  assert.ok(Math.abs(move.distance - forwardSpeed(p) * move.stride) < 1e-10)
  return move
}

test('a gear accelerates opposite halves in opposite directions, with braking and air disengagement', () => {
  const w = race('clock')
  const [gear] = w.track.sites
  const fast = sweep(w, gear, gear.x, 0)
  const slow = sweep(w, gear, -gear.x, 0)
  assert.ok(fast.distance > 1 && slow.distance < 1)
  assert.ok(sweep(w, gear, 0, 2).x * sweep(w, gear, 0, -2).x < 0)
  for (const condition of [{ brake: 1 }, { jump: 10 }, { route: 1 }]) {
    assert.equal(sweep(w, gear, gear.x, 0, condition).distance, 1)
  }
})

test('the gear lifts the pendulum for following karts, then releases it without defeating shields', () => {
  const w = race('clock')
  const [gear, bob] = w.track.sites
  approach(w, gear, 500)
  run(w)
  w.tick += hz
  assert.equal(siteRole(w, bob), null)
  assert.ok(ridePose(w, bob).y > 3)
  approach(w, bob, w.tick + 1, 1, { lateral: 0 })
  run(w)
  assert.equal(w.players[1].stun, 0)
  phaseTick(w, bob, pose => Math.abs(pose.x) < 0.05, w.tick + 30 * hz)
  assert.equal(siteRole(w, bob), 'danger')
  approach(w, bob, w.tick, 0, { shield: hz })
  const p = run(w)
  assert.ok(p.immune && !p.shield && !p.stun)
  p.d += 12
  approach(w, bob, w.tick + 1, 1, { lateral: 0 })
  run(w)
  assert.ok(w.players[1].stun && w.players[1].lateral * ridePose(w, bob).drive > 0.5)
  assert.equal(siteCount(w, bob), 2)
})

test('a second driver winds up a fading clock motor from its current angle', () => {
  const w = race('clock')
  const [gear, bob] = w.track.sites
  approach(w, gear, 200)
  run(w).d += 12
  w.tick += hz
  while (w.tick < 4000 && ridePose(w, bob).charged > 0.5) w.tick++
  const half = ridePose(w, bob)
  assert.ok(half.charged > 0.45 && half.charged <= 0.5)
  assert.equal(ridePose({ ...w, power: 2 }, bob).charged, 0)
  approach(w, gear, w.tick, 1)
  run(w)
  assert.equal(siteCount(w, gear), 2)
  assert.ok(Math.abs(ridePose(w, bob).angle - half.angle) < 0.04)
  w.tick += hz
  assert.equal(ridePose(w, bob).charged, 1)
})

test('a descending ramp jump can board the wheel but a high arc clears the platform', () => {
  const w = race('park')
  const wheel = w.track.sites[1]
  const tick = phaseTick(w, wheel, pose => Math.abs(pose.x) < 0.04)
  approach(w, wheel, tick, 0, { jump: 24, air: 48 })
  run(w).d += 12
  assert.equal(siteCount(w, wheel), 0)
  approach(w, wheel, tick + 1, 1, { jump: 4, air: 48 })
  run(w)
  assert.equal(siteOwner(w, wheel), 1)
  assert.ok(w.players[1].jump > 4)
})

test('a spring rewards the upstroke and supplies the next piston even across a long sector', () => {
  const w = race('clock')
  const [, , spring, piston] = w.track.sites
  const rising = phaseTick(w, spring, pose => pose.drive > 0.98)
  const falling = phaseTick(w, spring, pose => pose.drive < -0.98)
  approach(w, spring, rising)
  const p = run(w)
  const other = race('clock')
  // Compare the same stroke before and after storing power.
  other.tick = phaseTick(w, piston, pose => pose.drive > 0.98, rising + 12 * hz)
  assert.ok(sweep(w, piston, piston.x, 0).distance > sweep(other, piston, piston.x, 0).distance)
  approach(w, piston, w.tick, 1)
  run(w)
  assert.ok(w.players[1].boost > hz)
  assert.ok(w.players[1].jump > 0)
  assert.equal(w.players[1].takeoff, ridePose(w, piston).y + rideSpec.platformTop)
  approach(other, spring, falling)
  assert.ok(p.jump > run(other).jump)
})

test('every park and machine interaction applies identical physics to a replayed human seat', () => {
  for (const name of ['park', 'clock']) {
    const w = race(name)
    const pilot = w.players.at(-1)
    const initial = { ...pilot }
    for (const s of w.track.sites.slice(0, 4)) {
      Object.assign(pilot, initial)
      approach(w, s, 701 + s.slot, pilot.id, s.kind === 'relay' ? { jump: 23, air: 46 } : {})
      const { advance, replay } = mirrorPilot(w, pilot)
      advance()
      assert.deepEqual(packLiving(w), packLiving(replay))
      if (s.kind === 'pendulum') assert.ok(pilot.stun)
      assert.equal(siteOwner(w, s), pilot.id)
    }
  }
})
