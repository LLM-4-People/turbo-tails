import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, cleanInput, idle, racePlace, step } from '../public/game.js'
import { createAssist } from '../public/assists.js'
import { botInput, planLine } from '../public/pilot.js'
import { hz, nearby, visibleObjects } from '../public/track.js'
import { snapshot, restore } from '../public/protocol.js'
import { mirrorPilot } from './race-fixture.js'
import { vaultCue, vaultReady, vaultWindow } from '../public/vault.js'

function straight(level = 1, count = 1) {
  const w = createGame(
    101,
    { circuit: 0, laps: 3, level },
    Array.from({ length: count }, () => ({}))
  )
  w.players.length = count + 1
  w.track.objects = []
  w.track.zones = []
  w.track.schedule = []
  w.track.weather = w.track.perils = w.track.voyages = w.track.forks = w.track.tunnels = w.track.gaps = []
  w.track.bend.fill(0)
  w.tick = 0
  // Keep drafting, items and contact out of pace comparisons.
  Object.assign(w.players.at(-1), { d: 1400, car: 0, style: 0 })
  return w
}
function run(level, throttle, behind = false) {
  const w = straight(level, throttle.length)
  if (behind) w.players.at(-1).d = -1400
  const inputs = throttle.map((gas) => ({ ...idle, gas }))
  for (let i = 0; i < 18 * hz; i++) {
    const previous = w.pace
    step(w, inputs)
    assert.ok(Math.abs(previous - w.pace) <= 100)
    if (w.tick < 3 * hz) assert.equal(w.pace, 500)
  }
  return w
}

test('a visible crest takes the same held drift and timed release through an ordinary seat', () => {
  const releases = []
  for (const level of [0, 1, 2]) {
    const w = straight(level)
    const p = w.players[1]
    const hill = w.track.crests.find(h => h.d > 80 && h.end - h.d > 95)
    Object.assign(p, { d: hill.d - 25, x: 0, v: 43, slide: .16, line: 0 })
    assert.equal(botInput(w, p, { range: 8, wind: 0 }).drift, false)
    assert.equal(botInput(w, p, { range: 80, wind: 0 }).drift, true)
    p.slide = 0
    const { advance } = mirrorPilot(w, p)
    let held = 0
    for (let tick = 0; tick < hz && !p.jump; tick++) {
      const phase = vaultCue(w, p), ready = vaultReady(p)
      const input = advance()
      if (input.drift) held++
      if (p.jump) {
        assert.ok(ready && vaultWindow(phase))
        assert.ok(!input.drift && !input.use)
        releases.push(phase)
      }
    }
    assert.ok(held && p.jump, 'missed crest on difficulty ' + level)
  }
  assert.ok(releases[0] > releases[1] && releases[1] > releases[2])
})

test('a fast kart can load a visible crest without reading a hidden orbital core', () => {
  const w = straight()
  const p = w.players[1]
  const hill = w.track.crests.find(h => h.d > 80 && h.end - h.d > 95)
  Object.assign(p, { d: hill.d - 40, v: 90, x: 0, lateral: 0, steer: 0, line: 0, slide: .25 })
  w.track.world = 'orbit'
  w.track.sites = [{ kind: 'core', d: p.d + 700 }]
  const air = { wind: 0, range: 80 }
  const actual = botInput(w, p, air)
  w.track.sites = []
  assert.deepEqual(actual, botInput(w, p, air))
  assert.ok(actual.drift)
  assert.equal(botInput(w, p, { ...air, range: 30 }).drift, false)
})

test('each tier adjusts gradually to active drivers and keeps its own difficulty', () => {
  const speeds = [0.62, 1].map((gas) => [0, 1, 2].map((level) => run(level, [gas]).players.at(-1).v))
  for (const [easy, medium, expert] of speeds) assert.ok(easy < medium && medium < expert)
  assert.ok(speeds[0][2] < speeds[1][0])
})

test('pace follows the group, ignores idle drivers and never uses position gaps', () => {
  const slow = run(1, [0.62])
  const fast = run(1, [1])
  const mixed = run(1, [0.62, 1])
  assert.ok(slow.pace < mixed.pace && mixed.pace < fast.pace)
  assert.equal(mixed.pace, run(1, [1, 0.62]).pace)
  assert.equal(slow.pace, run(1, [0, 0.62]).pace)
  assert.equal(run(1, [0]).pace, 500)
  const behind = run(1, [0.62], true)
  assert.equal(slow.pace, behind.pace)
  assert.equal(slow.players.at(-1).v, behind.players.at(-1).v)
})

test('rivals see only live, nearby targets and the same moving obstacles as drivers', () => {
  const w = straight(2)
  const p = w.players[1]
  Object.assign(p, { d: 65, x: 0, v: 72, item: 2 })
  w.tick = 150
  const line = planLine(w, p)
  // If a future slalom or rebound were read, these decisions could change.
  Object.defineProperty(w.track, 'schedule', {
    get() {
      throw Error('unrevealed event')
    },
  })
  w.track.objects = [{ type: 'boost', d: p.d + 90, x: 0.63 }]
  assert.equal(planLine(w, p), line)
  assert.equal(botInput(w, p).use, false)
  w.track.objects.unshift({ type: 'cone', d: p.d + 8, x: 0 })
  assert.equal(botInput(w, p).use, true)
  w.event = 7
  assert.equal(botInput(w, p).use, false)
  w.track.objects.unshift({ type: 'rock', d: p.d + 5, x: 0 })
  w.event = 1
  const seen = [],
    crossed = []
  visibleObjects(w, p, (o) => seen.push(o), 27)
  nearby(w, p.d, 27, (o) => crossed.push(o))
  assert.deepEqual(
    seen.map((o) => o.type),
    ['rock', 'cone', 'moving']
  )
  assert.deepEqual(seen, crossed)
})

test('equal-cost lanes keep the last destination but the first approach to a shared pickup', () => {
  const w = straight()
  const [rival, p] = w.players
  Object.assign(p, { d: 0, x: 0, v: 40 })
  const pick = range => planLine(w, p, { wind: 0, range })
  w.track.objects = [{ d: 18, x: 0, type: 'cone' }, { d: 45, x: 0, type: 'boost' }]
  // Identical room on either side of the cone. A centre pad is just
  // visible at 45 m and both approaches to it cost the same.
  assert.equal(pick(44), 0.44)
  assert.equal(pick(45), -0.44)
  assert.equal(pick(80), -0.44)
  assert.equal(pick(10), 0)
  w.track.objects = []
  Object.assign(rival, { d: 3, x: 0, v: p.v })
  assert.equal(pick(80), 0.44)
  rival.d = 4
  assert.equal(pick(80), 0)
})

test('a reused seat replaces all pilot controls and leaves retained inputs alone', () => {
  const w = straight(2)
  const p = w.players[1]
  const out = { ...idle, brake: true, steer: -1 }
  w.tick = hz
  w.track.bend.fill(1)
  Object.assign(p, { x: 0, v: 45, item: 7 })
  const held = botInput(w, p)
  assert.ok(held.drift && held.use)
  assert.equal(botInput(w, p, undefined, out), out)
  assert.deepEqual(out, held)
  w.track.bend.fill(0)
  p.item = 0
  p.x = 0.4
  botInput(w, p, undefined, out)
  assert.deepEqual(out, cleanInput(botInput(w, p)))
  assert.ok(held.drift && held.use && !out.drift && !out.use)
  assert.notEqual(out.steer, held.steer)
})

test('replaying AI controls as a human yields the same motion, items and collisions', () => {
  const w = straight(2)
  const p = w.players[1]
  Object.assign(p, { d: 0, v: 43, x: 0, item: 1 })
  w.tick = hz
  w.track.objects = [
    { type: 'box', d: 12, x: 0 },
    { type: 'cone', d: 90, x: 0 },
    { type: 'boost', d: 135, x: 0.63 },
  ]
  w.track.bend.fill(0.7, 40, 180)
  const { replay, advance } = mirrorPilot(w, p)
  for (let i = 0; i < hz * 5; i++) {
    if (i === 230) {
      const cone = { type: 'cone', d: p.d + 0.01, x: p.x }
      w.track.objects.push(cone)
      replay.track.objects.push(cone)
    }
    const input = advance()
    const clean = cleanInput(input)
    assert.equal(input.gas, clean.gas)
    assert.equal(input.steer, clean.steer)
    if (i === 230) assert.equal(p.fx, 'hit')
  }
  assert.equal(p.boxD, 12)
  assert.deepEqual(w.traps, replay.traps)
})

test('multiplayer snapshots carry the same adapted decisions across prediction frames', () => {
  const server = run(1, [0.62, 0.7])
  const client = straight(1, 2)
  assert.notEqual(server.pace, client.pace)
  const packet = JSON.parse(JSON.stringify(snapshot(server)))
  restore(client, packet)
  assert.equal(client.pace, server.pace)
  const input = [0.62, 0.7].map((gas) => ({ ...idle, gas }))
  for (let i = 0; i < hz; i++) {
    const actual = botInput(client, client.players[2])
    const expected = botInput(server, server.players[2])
    // Position and lateral velocity are quantized to three decimal places.
    assert.ok(Math.abs(actual.steer - expected.steer) < 0.001)
    assert.deepEqual({ ...actual, steer: expected.steer }, expected)
    step(server, input)
    step(client, input)
    assert.equal(client.pace, server.pace)
    if (i % 4 === 3) restore(client, snapshot(server))
  }
})

test('holding throttle without steering cannot win a level 0 race against adapting rivals', () => {
  function place(circuit, steering) {
    const w = createGame(circuit * 131, { circuit, laps: 1, level: 0, racers: 4 }, [{}])
    const p = w.players[0]
    const assist = createAssist()
    const options = { autoGas: false, steeringAssist: 2 }
    while (!w.done && w.tick < 60 * 60 * 3) {
      const input = { ...idle, gas: 1 }
      if (steering) assist(w, p, input, options, undefined, true)
      step(w, [input])
    }
    return racePlace(w, 0)
  }
  for (const circuit of [0, 1]) {
    assert.equal(place(circuit, true), 1)
    assert.ok(place(circuit, false) > 1)
  }
})
