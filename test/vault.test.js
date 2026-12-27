import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAssist } from '../public/assists.js'
import { createInputEncoder, decodeInput } from '../public/command.js'
import { routes } from '../public/catalog.js'
import { hoverHeight, hz } from '../public/chassis.js'
import { createGame } from '../public/game.js'
import { snapshot, restore } from '../public/protocol.js'
import { makeTrack } from '../public/track.js'
import { buildCrests, vaultCue, vaultPressure, vaultReady, vaultWindow } from '../public/vault.js'
import { createStateEncoder, decodeState } from '../public/wire.js'
import { gas, run } from './race-fixture.js'

const hold = { ...gas, drift: true }

// Keep the actual seeded climb. Flatten only the line through the bend so
// the two karts can approach the same lane without corrective steering.
function climb(ticks = 0) {
  const w = createGame(17, { circuit: 0, power: 0, laps: 1, events: 'off', prize: 'off' },
    [{ car: 0, skin: 0 }, {}])
  w.tick = 100
  w.players.length = 2
  const t = w.track
  t.bend.fill(0)
  t.zones = t.schedule = t.rings = t.weather = t.objects = t.perils = []
  const peak = t.crests.find(s => s.end - s.d > 95)
  Object.assign(w.players[0], { x: 0, d: peak.d - 40, v: 49 })
  run(w, ticks, hold)
  return w
}

test('every circuit has natural summits and the two directions mark the same road samples', () => {
  for (const c of routes.keys()) {
    const lap = direction => makeTrack(17, c, 3, 0, { direction })
    const track = lap('normal')
    assert.deepEqual(lap('mirror').crests, track.crests)
    assert.ok(track.crests.some(({ d }) => vaultWindow(vaultCue({ track }, { d, v: 48, lateral: 0 }))))
    for (const { d, end } of track.crests) {
      const h = track.height
      assert.ok(h[d] >= h[d - 1] && h[d] > h[d + 1] && end > d)
    }
  }
})

test('the spring needs sustained pressure and one release, with a forgiving early and late window', () => {
  const load = climb()
  const p = run(load, 10, hold)
  assert.ok(!vaultReady(p) && vaultPressure(p) < 1)
  assert.ok(vaultReady(run(load, 1, hold)))
  assert.equal(vaultPressure(p), 1)
  const tap = climb()
  tap.players[0].d += 34
  run(tap, 2, hold)
  assert.equal(run(tap).jump, 0)

  const duration = ticks => {
    const w = climb(ticks)
    const visible = vaultWindow(vaultCue(w, w.players[0]))
    const pilot = run(w)
    assert.equal(!!pilot.jump, visible)
    if (!visible) assert.equal(run(w, 24).jump, 0)
    return pilot.air
  }
  assert.equal(duration(30), 0)
  const early = duration(38), top = duration(49), late = duration(57)
  assert.ok(early > top && top > late && late >= 36)
  assert.equal(duration(61), 0)
})

test('holding over a summit compresses the springs and restores grip when the tyres unload', () => {
  const w = climb(41)
  w.players[0].lateral = -1.8
  const baseline = structuredClone(w)
  baseline.track.crests = []
  const turn = { ...hold, steer: 1 }
  const planted = run(w, 1, turn)
  const free = run(baseline, 1, turn)
  assert.ok(planted.heave < free.heave && planted.tire > free.tire)
  assert.ok(planted.lateral > free.lateral)
  assert.equal(run(w, 27, hold).jump, 0)
  assert.equal(run(w).boost, 0)
})

test('a timed vault passes a real rival where the ground line hits its bumper', () => {
  for (const release of [false, true]) {
    const w = climb(41)
    const [p, rival] = w.players
    Object.assign(rival, { x: 0, d: p.d + 14, v: 12 })
    let clearance = 0
    for (let i = 0; i < hz; i++) {
      run(w, 1, release ? gas : hold)
      if (p.d > rival.d && !clearance) clearance = hoverHeight(p)
    }
    assert.equal(clearance > 1.32, release)
    assert.equal(p.d > rival.d, release)
    assert.equal(!p.contact && !rival.contact, release)
    assert.equal(p.jump, 0)
  }
})

test('air clears a placed trap without spending the shield or auto-collecting a turbo', () => {
  for (const release of [false, true]) {
    const w = climb(41)
    const p = w.players[0]
    p.shield = 99
    w.traps.push({ type: 'gum', owner: 1, d: p.d + 13, x: 0, expires: w.tick + 100 })
    run(w, hz, release ? gas : hold)
    assert.equal(p.shield, release ? 99 - hz : 0)
    assert.equal(p.boost, 0)
  }
})

test('charge and airtime survive network snapshots and a fresh apex tap earns the landing', () => {
  const w = climb(41)
  const next = climb()
  const encode = createStateEncoder()
  const loaded = decodeState(encode(snapshot(w)))
  restore(next, loaded)
  assert.ok(vaultReady(next.players[0]))
  const launched = run(w)
  const peer = run(next)
  assert.equal(launched.air, peer.air)
  assert.ok(peer.jump && peer.trick && !peer.boost)
  run(w, Math.floor(launched.air * .4))
  restore(next, decodeState(encode(snapshot(w), loaded.tick, loaded), loaded))
  for (const world of [w, next]) {
    const pilot = run(world, 1, hold)
    assert.equal(pilot.fx, 'trick')
    run(world, pilot.jump)
    assert.equal(pilot.fx, 'perfect')
    assert.equal(pilot.boost, hz)
    assert.equal(pilot.landing, world.tick)
  }
})

test('a brake can shorten travel, a pad cannot relaunch the kart and a wing catches its real height', () => {
  const w = climb(41)
  const p = w.players[0]
  w.track.objects = [{ d: p.d + 2, x: 0, type: 'ramp' }]
  run(w, 1, { ...gas, brake: true })
  const duration = p.air
  assert.ok(duration && !p.boost)
  run(w, 10)
  assert.equal(p.jump, duration - 10)
  const expected = hoverHeight(p, 1)
  w.track.rings = [{ type: 'ring', index: 0, d: p.d + .25, x: p.x }]
  run(w)
  assert.ok(expected > 1)
  assert.equal(p.glide, expected)
  assert.equal(p.rings, 1)
})

test('vault eligibility respects other routes, jumps, charged drifts and lessons', () => {
  for (const blocked of [{ route: 1 }, { rescue: 40 }, { stun: 3 }, { jump: 1 }, { charge: .1 }, { steer: -.9 }]) {
    const w = climb(41)
    assert.equal(vaultCue(w, Object.assign(w.players[0], blocked)), Infinity)
  }
  const drift = climb(41)
  drift.players[0].charge = .5
  assert.equal(run(drift).fx, 'drift')
  assert.equal(run(drift).jump, 0)
  const lesson = climb(41)
  lesson.lesson = true
  assert.equal(run(lesson).jump, 0)
  const plain = climb(41)
  plain.track.height.fill(0)
  assert.equal(run(plain).jump, 0)
  const gap = climb(41)
  const p = gap.players[0]
  gap.track.gaps = [{ start: p.d + 28, end: p.d + 72 }]
  buildCrests(gap.track)
  assert.equal(vaultCue(gap, p), Infinity)
  assert.equal(run(gap).jump, 0)
})

test('a release at the wire rounding boundary agrees with the authoritative car', () => {
  for (const pressure of [true, false]) {
    const grid = () => createGame(17, { circuit: 0, laps: 1, events: 'off', prize: 'off', racers: 4 }, [{}, {}])
    const w = grid(), peer = grid()
    w.tick = 100
    const crest = w.track.crests.find(h => h.end - h.d > 95)
    Object.assign(w.players[0], { x: 0, d: crest.d - 17, v: 49 })
    if (pressure) {
      for (const bit of '11011011111111') run(w, 1, bit === '1' ? hold : gas)
    } else {
      run(w, 11, hold)
      run(w, 2, { ...hold, steer: -1 })
      run(w, 1, { ...hold, steer: -.527 })
    }
    restore(peer, decodeState(createStateEncoder()(snapshot(w))))
    const local = w.players[0], remote = peer.players[0]
    if (pressure) assert.equal(remote.slide, .85)
    else assert.equal(remote.steer, -.45)
    assert.equal(vaultReady(local), vaultReady(remote))
    assert.equal(vaultWindow(vaultCue(w, local)), vaultWindow(vaultCue(peer, remote)))
    run(w)
    run(peer)
    assert.ok(local.jump > 0)
    assert.equal(local.jump, remote.jump)
  }
})

test('no late hold request after chasm landings and no fixed-speed cutoff after a route', () => {
  for (const [circuit, d, summit] of [[8, 3179, 3266], [13, 5882, 5971]]) {
    const w = createGame(17, { circuit, laps: 3, power: 2, events: 'off' }, [{}])
    w.tick = 100
    w.players.length = 1
    const p = w.players[0]
    Object.assign(p, { x: 0, d, v: 75.95 })
    for (let i = 0; i < 150 && p.d < summit + 15; i++) {
      run(w)
      assert.equal(vaultCue(w, p), Infinity)
    }
    assert.ok(p.d > summit && p.landing > 100)
  }
  const w = climb(), p = w.players[0]
  const peak = w.track.crests[0].d
  w.track.forks = [{ start: peak - 125, end: peak - 30, kind: 0 }]
  buildCrests(w.track)
  p.d = peak - 23
  p.v = 65
  assert.equal(vaultCue(w, p), Infinity)
  p.v = 32
  assert.ok(Number.isFinite(vaultCue(w, p)))
  p.landing = w.tick
  p.d = peak - 7
  assert.equal(vaultCue(w, p), Infinity)
  p.landing = w.tick - 32
  assert.ok(vaultWindow(vaultCue(w, p)))
})

test('mobile throttle, keyboard and pad keep a neutral hold through a bend at low input rates', () => {
  for (const [source, interval] of [['keyboard', 1], ['touch', 2], ['pad', 4]]) {
    for (const steeringAssist of [0, 1, 2]) {
      const w = createGame(17, { circuit: 1, power: 2, laps: 3, events: 'off', prize: 'off' }, [{}])
      w.tick = 100
      w.players.length = 1
      const t = w.track, p = w.players[0]
      t.objects = t.zones = t.rings = t.perils = t.weather = []
      const hill = t.crests.find(h => h.d - h.start > 70 && h.end - h.d > 85)
      Object.assign(p, { x: 0, d: hill.d - 70, v: 75.95 })
      const pad = source === 'pad' ? { id: 'Pad', index: 0 } : undefined
      const touch = source === 'touch'
      const assist = createAssist(), encode = createInputEncoder()
      const options = { steeringAssist, autoDrift: true }
      let first = 0, release = 0
      while (w.tick < 185 && !p.jump) {
        const phase = vaultCue(w, p)
        if (!first && Number.isFinite(phase)) first = w.tick
        if (!release && vaultReady(p) && vaultWindow(phase)) release = w.tick
        // Give a person 300 ms to react to each prompt.
        const drift = !!first && w.tick >= first + 18 && (!release || w.tick < release + 18)
        const input = { ...gas, gas: touch ? 0 : 1, drift }
        assist(w, p, input, options, pad, true, touch)
        assert.equal(input.gas, 1)
        const command = decodeInput(encode(w.tick, input)).input
        run(w, interval, command)
        assert.equal(p.charge, 0)
      }
      assert.ok(release && p.jump && !p.contact, source + ' steering ' + steeringAssist)
    }
  }
})

test('a deliberate turn or imminent rail still overrides the neutral vault assist', () => {
  const w = climb(35), p = w.players[0]
  const assist = createAssist()
  for (const steeringAssist of [1, 2]) {
    for (const steer of [-.15, 1]) {
      const input = { ...hold, steer }
      assist(w, p, input, { steeringAssist }, undefined, true)
      assert.equal(input.steer, steer)
    }
    p.x = .95
    const input = { ...hold }
    assist(w, p, input, { steeringAssist }, undefined, true)
    assert.ok(input.steer < -.8)
    p.x = 0
  }
})
