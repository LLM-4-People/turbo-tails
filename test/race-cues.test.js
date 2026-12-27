import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routes } from '../public/catalog.js'
import { createGame } from '../public/game.js'
import { fromSeed } from '../public/math.js'
import { hz } from '../public/chassis.js'
import { snapshot, restore } from '../public/protocol.js'
import { tickWorld } from '../public/worlds.js'
import { activateSite } from '../public/world-state.js'
import { enterShortcut, shortcutClosedAt, shortcutStatus } from '../public/shortcut.js'
import { advanceContest, passCargo } from '../public/contest.js'
import { damageKart, repairKart } from '../public/impact.js'
import { paintStride, platterRPM, platterBaseRPM } from '../public/play-craft.js'
import { spaceLength, timeFlow } from '../public/play-space.js'
import { createFoley } from '../public/foley.js'
import { createRaceCues, scoreMotion } from '../public/race-cues.js'
import { arrange } from '../public/score.js'
import { strikes } from '../public/recordings.js'

function race(world, format, events = 'off') {
  const circuit = routes.findIndex(r => r.world === world)
  assert.ok(circuit >= 0)
  const w = createGame(42, { circuit, format, events, laps: 2, racers: 4 }, [{}, {}])
  w.tick = 1
  return w
}

// Drive the real cue selector and sample scheduler together. A misspelled
// cue, invalid recording or bad envelope fails at the point of dispatch.
function monitor() {
  const played = []
  const foley = createFoley(fromSeed(321))
  const mix = createRaceCues((key, intensity = 1, seat = -1) => {
    let count = 0
    foley.perform(key, {
      hit(...args) {
        const [id, , level, delay = 0, gate = 1] = args
        assert.ok(args.every(Number.isFinite) && strikes[id] && level > 0 && delay >= 0 && gate > 0, key)
        count++
      },
      burst(...args) {
        const [from, to, duration, level, delay = 0, attack = 0] = args
        assert.ok(args.every(Number.isFinite) && from > 0 && to > 0 && duration > attack && level > 0 && delay >= 0, key)
        count++
      },
    }, intensity, 2, 3)
    assert.ok(count > 0 && count <= 8, key)
    played.push({ key, seat, intensity })
  })
  return { mix, played, keys: () => played.map(p => p.key) }
}

test('every new mechanism sounds once at its owner even with two listeners, replays and corrections', () => {
  const { mix, played } = monitor()
  for (const { world } of routes) if (world) {
    const w = race(world)
    const [a, b] = w.players
    for (const s of w.track.sites) {
      const before = played.length
      w.tick += 13
      a.d = b.d = s.d
      activateSite(w, s, b)
      const state = snapshot(w)
      mix(w, [0, 1])
      mix(w, [0, 1])
      w.tick++
      mix(w, [0, 1])
      restore(w, state)
      mix(w, [0, 1])
      w.tick += 2
      mix(w, [0, 1])
      assert.deepEqual(played.slice(before), [{ key: 'site.' + s.kind, intensity: 1, seat: 1 }])
    }
  }
})

test('distant or stale contacts stay silent, fresh rival sounds fade with distance', () => {
  const w = race('tiny')
  const [p, rival] = w.players
  const s = w.track.sites[0]
  const { mix, played } = monitor()
  activateSite(w, s, rival)
  mix(w, [0])
  p.d = s.d
  w.tick += hz
  mix(w, [0])
  assert.equal(played.length, 0)
  for (const distance of [4, 22]) {
    w.tick += hz
    activateSite(w, s, rival)
    p.d += distance
    mix(w, [0])
  }
  assert.equal(played.length, 2)
  assert.ok(played[0].intensity > played[1].intensity && played[0].intensity < 1)
})

test('the express gate falls audibly at the end of the sweep, on the first fork only', () => {
  const w = race('nested')
  const [main, extra] = w.track.forks
  assert.ok(extra.start < w.track.length && !shortcutStatus(w, extra))
  const { mix, played } = monitor()
  const { capacity } = shortcutStatus(w, main)
  for (const p of w.players.slice(0, capacity)) enterShortcut(w, p, main, main.side)
  w.players[0].d = extra.start
  w.players[1].d = main.start + 8
  w.tick = shortcutClosedAt(w) - 1
  mix(w, [0, 1])
  assert.equal(played.length, 0)
  for (let i = 0; i < 6; i++) {
    w.tick++
    mix(w, [0, 1])
  }
  assert.deepEqual(played.map(({ key, seat }) => [key, seat]), [['collapse', 1]])
})

test('damage, repair, mutation warning and transformation each have their own edge', () => {
  const w = race('tiny', undefined, 'rapid')
  const { mix, played, keys } = monitor()
  damageKart(w, w.players[1], 'left')
  mix(w, [0, 1])
  w.tick++
  repairKart(w, w.players[1])
  for (; w.tick < 15 * hz; w.tick++) mix(w, [0, 1])
  assert.deepEqual(keys().slice(0, 3), ['crack', 'mend', 'change'])
  assert.match(keys()[3], /^site\./)
  assert.deepEqual(played.map(p => p.seat), [1, 1, -1, -1])
})

test('the hot potato changes seats and ticks down once per second before detonation', () => {
  const w = race(undefined, 'potato')
  const { mix, played, keys } = monitor()
  const c = w.contest
  const id = c.carrier, other = (id + 1) % w.players.length
  const local = [id, other]
  for (; w.tick <= c.lock; w.tick++) mix(w, local)
  passCargo(w, w.players[id], w.players[other])
  const next = c.next
  for (; w.tick <= next; w.tick++) {
    advanceContest(w)
    mix(w, local)
  }
  assert.deepEqual(keys().slice(0, 6), ['fuse', 'toss', 'fuse', 'clock', 'clock', 'clock'])
  const pulses = played.slice(3, 6)
  assert.ok(pulses.every(p => p.seat === 1))
  assert.ok(pulses[0].intensity < pulses[1].intensity && pulses[1].intensity < pulses[2].intensity)
  assert.equal(keys().filter(k => k === 'detonate').length, 1)
  assert.equal(keys().filter(k => k === 'toss').length, 1)
})

test('a lone potato defuses without a toss or detonation', () => {
  const w = race(undefined, 'potato')
  const { mix, keys } = monitor()
  const local = [w.contest.carrier]
  mix(w,local)
  for (const p of w.players) if (p.id !== local[0]) p.finish = w.tick
  w.tick++
  advanceContest(w)
  mix(w,local)
  assert.deepEqual(keys(),['fuse'])
})

test('elimination, heist, paired checkpoints, echo rewards and chaos rules sound only on change', () => {
  for (const [format, expected] of [
    ['elimination', ['clock', 'clock', 'clock', 'out']],
    ['heist', ['steal', 'cash', 'lost', 'steal']],
    ['leapfrog', ['team']],
    ['echo', ['echo']],
    ['chaos', ['shuffle']],
  ]) {
    const w = race(undefined, format)
    const { mix, keys } = monitor()
    const c = w.contest
    const id = Math.max(0, c.carrier), p = w.players[id]
    const other = w.players[(id + 1) % w.players.length]
    const local = format === 'heist' || format === 'leapfrog' ? [id, other.id] : [id]
    mix(w, local)
    if (format === 'elimination') {
      p.d = -50
      for (w.tick = c.next - hz * 3; w.tick < c.next; w.tick++) mix(w, local)
      advanceContest(w)
    } else if (format === 'heist') {
      p.d = w.track.length / 4 + 1
      advanceContest(w)
      w.tick++
      mix(w, local)
      w.tick = c.lock
      mix(w, local)
      passCargo(w, p, other)
    } else if (format === 'leapfrog') {
      p.d = other.d = w.track.length / 4 + 1
      advanceContest(w)
    } else if (format === 'echo') c.earned[id] = w.tick
    for (let i = 0; i < 8; i++) {
      w.tick++
      mix(w, local)
    }
    assert.deepEqual(keys(), expected, format)
  }
})

function soundtrack(w, p = w.players[0]) {
  const scene = {}
  scoreMotion(w, p, scene)
  const bars = Array.from({ length: 64 }, (_, i) => arrange(i, w.seed, w.circuit, 0, -1, false, scene))
  return { notes: bars.map(b => b.notes), seconds: bars.reduce((sum, b) => sum + b.duration, 0) }
}

test('a rival on the turntable speeds up the same tune and clearing the switch restores it exactly', () => {
  const w = race('vinyl')
  const [button, platter] = w.track.sites
  w.players[0].d = platter.d
  const slow = soundtrack(w)
  activateSite(w, button, w.players[1])
  const fast = soundtrack(w)
  assert.ok(fast.seconds < slow.seconds)
  assert.ok(Math.abs(slow.seconds / fast.seconds - platterRPM(w, platter) / platterBaseRPM) < 1e-8)
  assert.notDeepEqual(fast.notes, slow.notes)
  w.tick += 30 * hz
  assert.deepEqual(soundtrack(w), slow)
})

test('time changes follow the driving line and reversing polarity preserves the pulse', () => {
  const w = race('time')
  const s = w.track.sites[0], p = w.players[0]
  p.d = s.d + spaceLength(s) * 0.5
  p.x = 0
  const normal = soundtrack(w)
  p.x = timeFlow(w, s)
  const fast = soundtrack(w)
  p.x *= -1
  const slow = soundtrack(w)
  assert.ok(fast.seconds < normal.seconds && normal.seconds < slow.seconds)
  assert.deepEqual(fast.notes, normal.notes)
  assert.notDeepEqual(slow.notes, normal.notes)
  const field = race('magnetic')
  const pole = field.track.sites[0]
  field.players[0].d = pole.d
  const north = soundtrack(field)
  activateSite(field, pole, field.players[0])
  const south = soundtrack(field)
  assert.equal(north.seconds, south.seconds)
  assert.notDeepEqual(north.notes, south.notes)
})

test('powered rides, the atlas and orbit add an answering player to rests in the lead', () => {
  for (const world of ['park', 'clock', 'atlas', 'orbit', 'paint']) {
    const w = race(world)
    const p = w.players[0]
    const [button, target] = w.track.sites
    p.d = world === 'atlas' ? button.d : target.d
    const before = soundtrack(w)
    if (world === 'orbit') p.jump = 30
    else if (world === 'paint') {
      p.d = paintStride * 2
      p.v = 38
      tickWorld(w)
    } else activateSite(w, button, p, w.tick)
    w.tick += hz
    const after = soundtrack(w)
    assert.equal(before.seconds, after.seconds)
    assert.ok(after.notes.flat().length > before.notes.flat().length, world)
    for (const [i, notes] of before.notes.entries()) {
      assert.ok(after.notes[i].every(n => n.every(Number.isFinite)))
      assert.deepEqual(after.notes[i].slice(0, notes.length), notes)
    }
  }
})

test('moving from room to room changes accompaniment without restarting or retiming the bar', () => {
  for (const world of ['tiny', 'garden', 'nested']) {
    const w = race(world), timbres = new Set()
    const start = soundtrack(w)
    for (const s of w.track.sites) {
      w.players[0].d = s.d
      const here = soundtrack(w)
      assert.equal(here.seconds, start.seconds)
      timbres.add(JSON.stringify(here.notes))
    }
    assert.ok(timbres.size >= 4, world)
  }
})

test('watching another driver does not award cargo, repair a wheel, or score old points', () => {
  const w = race('park', 'heist')
  const c = w.contest, driver = c.carrier, viewer = (driver + 1) % w.players.length
  const { mix, keys } = monitor()
  mix(w, [viewer])
  w.tick++
  damageKart(w, w.players[driver], 'right')
  c.score[driver] = 2
  mix(w, [driver])
  w.tick++
  mix(w, [viewer])
  w.tick++
  repairKart(w, w.players[driver])
  mix(w, [driver])
  assert.deepEqual(keys(), [])
  w.tick++
  c.score[driver]++
  mix(w, [driver])
  assert.deepEqual(keys(), ['cash'])
})
