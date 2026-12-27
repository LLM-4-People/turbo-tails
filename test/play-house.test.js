import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { forwardSpeed, hoverHeight, hz } from '../public/chassis.js'
import { createGame } from '../public/game.js'
import { housePhase, houseScale } from '../public/house-scale.js'
import { mutationScale } from '../public/impact.js'
import { butterflyLift, catLocked, catReach } from '../public/play-house.js'
import { snapshot, restore } from '../public/protocol.js'
import { siteCount, siteOwner, siteState, siteValue } from '../public/world-state.js'
import { integrateWorld, siteRole, siteX, tickWorld } from '../public/worlds.js'
import { mirrorPilot, run } from './race-fixture.js'

function race(world, seed = 1234, options = {}) {
  const circuit = routes.findIndex(r => r.world === world)
  const w = createGame(seed, {
    circuit, laps: 2, racers: 4, boxes: 'off', prize: 'off', events: 'off', weather: 'off', ...options,
  }, [{}])
  w.tick = 100
  w.players.length = 1
  return w
}

function site(w, kind, lap = 0) {
  return w.track.sites.find(s => s.kind === kind && s.lap === lap)
}

// Use the real swept contact, suspension and item protections.
function approach(w, s, initial = {}) {
  return Object.assign(w.players[0], { v: 64, d: s.d - .33, x: siteX(w, s) }, initial)
}

function sweep(w, s, x) {
  const p = approach(w, s, { d: s.d, x, lateral: 0 })
  const m = { p, x, distance: p.v / hz, stride: 1 / hz }
  integrateWorld(w, m)
  assert.ok(Math.abs(m.distance - forwardSpeed(p) * m.stride) < 1e-8)
  return m
}

test('a spoon launches a trick, rolls the orange, then releases it again without snapping back', () => {
  const w = race('tiny')
  const spoon = site(w, 'spoon'), orange = site(w, 'orange')
  approach(w, spoon)
  const p = run(w)
  assert.ok(p.jump > 0 && p.trick)
  assert.equal(siteX(w, orange), orange.x)
  w.tick += hz
  assert.ok(siteX(w, orange) * orange.x < 0)
  w.tick += 11 * hz
  const resting = siteX(w, orange)
  assert.equal(resting, -orange.x)
  approach(w, site(w, 'spoon', 1), { jump: 0 })
  run(w)
  assert.equal(siteCount(w, spoon), 2)
  assert.equal(siteX(w, orange), resting)
})

test('toppled dominoes stay down across a lap, reconnect and repeated crossings', () => {
  const w = race('tiny')
  const first = site(w, 'domino'), later = site(w, 'domino', 1)
  assert.equal(siteRole(w, first), 'switch')
  approach(w, first)
  const p = run(w)
  assert.equal(p.fx, 'bump')
  w.tick += hz
  const copy = race('tiny')
  restore(copy, snapshot(w))
  assert.equal(siteRole(copy, later), 'shortcut')
  assert.equal(siteOwner(copy, later), p.id)
  assert.ok(sweep(copy, later, later.x).distance > p.v / hz)
  approach(copy, later)
  assert.ok(run(copy).boost > 0)
  assert.equal(siteCount(copy, later), 1)
})

test('the cat commits to a lane before contact and cannot retarget a feint or another lap', () => {
  const w = race('tiny')
  const cat = site(w, 'cat')
  const p = approach(w, cat, { d: cat.d - 48, x: -.4 })
  tickWorld(w)
  assert.equal(catReach(w, cat), 0)
  assert.ok(catLocked(w, cat))
  assert.equal(catLocked(w, site(w, 'cat', 1)), false)
  w.tick += hz
  p.x = .65
  tickWorld(w)
  assert.equal(catReach(w, cat), 1)
  assert.equal(siteX(w, cat), -.4)
  const copy = race('tiny')
  restore(copy, snapshot(w))
  approach(w, cat, { x: p.x })
  assert.equal(run(w).stun, 0)
  approach(copy, cat)
  assert.ok(run(copy).stun > 0)
  w.tick += hz
  assert.equal(siteRole(w, cat), null)
  w.tick += 2 * hz
  assert.equal(siteRole(w, cat), 'danger')
  assert.equal(catReach(w, cat), 0)
})

test('garden springs use suspension load and a kart can surf the moving jet', () => {
  function jump(heave) {
    const w = race('garden')
    approach(w, site(w, 'leaf'), { heave })
    return run(w).jump
  }
  assert.ok(jump(-.06) > jump(.06))
  const w = race('garden')
  const hose = site(w, 'hose')
  const x = siteX(w, hose)
  const outside = sweep(w, hose, x > 0 ? -.9 : .9)
  const rider = sweep(w, hose, x + .1)
  assert.ok(rider.distance > outside.distance && rider.x < x + .1)
  approach(w, hose)
  const p = run(w)
  assert.ok(p.boost > 0 && p.fx === 'splash')
})

test('a rolling pea moves the mower off the road for the pack without restarting mid-flight', () => {
  const w = race('garden')
  const pea = site(w, 'pea'), mower = site(w, 'mower')
  assert.equal(siteRole(w, mower), 'danger')
  approach(w, pea)
  run(w)
  const release = siteState(w, pea)
  const delay = siteValue(w, pea)
  assert.ok(delay > 0)
  w.tick += delay
  assert.equal(siteRole(w, mower), null)
  assert.ok(Math.abs(siteX(w, mower)) > 1 + mower.radius)
  approach(w, pea)
  run(w)
  assert.equal(siteState(w, pea), release)
  assert.equal(siteRole(w, mower), null)
  w.tick += 7 * hz
  approach(w, mower)
  assert.ok(run(w).stun > 0)
})

test('butterfly lift is a steerable glide, synchronized during replay and ends on landing', () => {
  const w = race('garden')
  const gate = site(w, 'butterfly')
  approach(w, gate)
  const p = run(w)
  assert.equal(butterflyLift(w, p), 0)
  run(w, 24, { gas: 1, steer: -.5 })
  assert.ok(hoverHeight(p) > 2 && p.lateral < 0)
  const copy = race('garden')
  restore(copy, snapshot(w))
  assert.equal(butterflyLift(copy, copy.players[0]), 24 / hz)
  run(w, p.jump)
  assert.equal(butterflyLift(w, p), -1)
  assert.equal(hoverHeight(p), 0)
})

test('high-speed butterflies flare within the available space on tightly packed mirrored layouts', () => {
  for (const [i, lap] of [[32, 3], [1226, 2]]) {
    const w = race('garden', i * 73745, { boxes: 'normal', power: i % 3, laps: 5, direction: 'mirror' })
    const s = site(w, 'butterfly', lap)
    assert.ok(s.clear >= 75 && s.d + s.clear <= site(w, 'mower', lap).d)
    approach(w, s, { v: 110 })
    const p = run(w)
    assert.ok(p.air > 0)
    run(w, p.jump)
    assert.ok(p.d - s.d < s.clear)
    assert.equal(p.glide, -1)
  }
})

test('nested worlds rearrange all twelve paths and keep the USB pair linked and powered across laps', () => {
  const orders = new Set()
  for (let seed = 1; seed <= 48; seed++) {
    const w = race('nested', seed)
    const { track } = w
    const order = track.sites.slice(0, track.siteCount).map(s => s.kind)
    assert.deepEqual(track.sites.slice(track.siteCount).map(s => s.kind), order)
    orders.add(order.join())
    const circuit = site(w, 'circuit')
    const plug = site(w, 'plug')
    assert.equal(track.sites[plug.link], circuit)
    assert.equal(track.sites[circuit.link], plug)
    assert.equal(Math.abs(plug.id - circuit.id), 1)
  }
  assert.equal(orders.size, 12)
  const w = race('nested')
  const first = site(w, 'plug')
  approach(w, first)
  const base = run(w).boost
  approach(w, site(w, 'circuit', 1), { boost: 0 })
  assert.ok(base > 0 && run(w).boost > base)
})

test('each nested boundary is continuous for chassis and scenery, including the five-lap finish', () => {
  const w = race('nested', 46, { laps: 5 })
  const { track } = w
  const p = w.players[0]
  assert.equal(housePhase(track, -100), 'street')
  assert.equal(housePhase(track, w.end + 50), 'street')
  assert.equal(houseScale(track, w.end), 1)
  for (const s of track.house) {
    const d = (s.start + s.end) / 2
    assert.equal(housePhase(track, d), s.name)
    assert.ok(Math.abs(houseScale(track, s.start - .001) - houseScale(track, s.start)) < .001)
    p.d = d
    assert.equal(mutationScale(w, p), houseScale(track, d))
  }
  for (let lap = 0; lap < w.laps; lap++) {
    assert.ok(houseScale(track, site(w, 'plug', lap).d) < .6)
    assert.equal(houseScale(track, lap * track.length), 1)
  }
  const drain = site(w, 'drain')
  const center = siteX(w, drain)
  const inside = sweep(w, drain, center)
  const outside = sweep(w, drain, center > 0 ? -.9 : .9)
  assert.ok(inside.distance > outside.distance)
  assert.equal(Math.sign(outside.x - outside.p.x), Math.sign(center - outside.p.x))
})

test('real and simulated drivers can trigger every house interaction with identical inputs', () => {
  for (const world of ['tiny', 'garden', 'nested']) {
    const count = race(world).track.siteCount
    for (let i = 0; i < count; i++) {
      const w = race(world)
      const s = w.track.sites[i]
      if (s.kind === 'cat') {
        approach(w, s, { d: s.d - 40 })
        tickWorld(w)
        w.tick += hz
      }
      const p = approach(w, s, { bot: true })
      const { replay, advance } = mirrorPilot(w, p)
      advance()
      assert.equal(siteState(w, s), w.tick, s.kind)
      assert.deepEqual(w.living, replay.living)
    }
  }
})

test('mowers, fruit, spray and paws respect shields and the hazard toggle', () => {
  for (const kind of ['mower', 'orange', 'jets', 'cat']) {
    const w = race(kind === 'mower' ? 'garden' : 'tiny')
    const s = site(w, kind)
    if (kind === 'cat') {
      approach(w, s, { d: s.d - 40 })
      tickWorld(w)
      w.tick += hz
    }
    approach(w, s, { shield: 20 })
    assert.equal(run(w).fx, 'guard')
    w.perils = 'off'
    assert.equal(siteRole(w, s), null)
    approach(w, s, { x: s.x, immune: 0 })
    const p = run(w)
    assert.equal(p.stun + p.storm, 0)
    assert.equal(siteCount(w, s), 1)
  }
})
