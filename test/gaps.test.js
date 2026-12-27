import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, step } from '../public/game.js'
import { circuits, hz, hoverHeight, maxLaps, nearby, sight, skyRoutesPerLap, terrainAt, topSpeed, powerScale } from '../public/track.js'
import { reformTick, rescueTicks } from '../public/branches.js'
import {
  gapAt, deckLift, rampLength, rampRise, rampHeight, requiredSpeed, spansFor, takeoffRoom, landingRoom,
} from '../public/gaps.js'
import { nextDrop, scatter } from '../public/challenges.js'
import { snapshot, restore } from '../public/protocol.js'
import { gas, run, mirrorPilot } from './race-fixture.js'

function road(span = 24, speed = 40, driver = {}, power = 0) {
  const w = createGame(4221, { circuit: 1, level: 0, power }, [driver])
  w.players.length = 1
  w.tick = hz
  const t = w.track
  t.bend.fill(0)
  t.height.fill(0)
  t.objects = t.zones = t.schedule = t.perils = t.voyages = t.forks = t.tunnels = t.weather = []
  t.gaps = [{ start: 300, end: 300 + span }]
  Object.assign(w.players[0], { d: 299.99, x: 0, v: speed })
  return w
}

test('the ramp and airborne camera agree at the lip and both sides of a lap seam', () => {
  const { track } = road()
  const g = track.gaps[0]
  const next = { start: track.length + 150, end: track.length + 171 }
  track.gaps.push(next)
  assert.equal(gapAt(track, g.start - rampLength, rampLength), g)
  assert.equal(gapAt(track, g.start - 0.001), null)
  assert.equal(gapAt(track, g.start), g)
  assert.equal(gapAt(track, g.end), null)
  assert.equal(gapAt(track, next.end - 1), next)
  assert.equal(gapAt(track, next.end, 0, 3), next)
  assert.equal(deckLift(track, g.start - rampLength), 0)
  assert.equal(deckLift(track, g.start), rampRise)
  assert.equal(deckLift(track, g.end), 0)
  let height = 0
  for (let d = g.start - rampLength; d < g.end; d += 0.25) {
    const y = deckLift(track, d)
    if (d <= g.start) assert.equal(y, rampHeight(g, d))
    assert.ok(y >= 0 && y <= rampRise && Math.abs(y - height) < 0.06)
    height = y
  }
})

test('the displayed approach speed clears every span with every kart and power class', () => {
  for (const power of powerScale.keys()) {
    for (const span of [21,24,27,...spansFor(powerScale[power], maxLaps)]) {
      for (const car of topSpeed.keys()) {
        const w = road(span, 0, { car }, power)
        const g = w.track.gaps[0]
        w.players[0].v = requiredSpeed(g)
        const p = run(w, 1)
        assert.ok(p.jump && p.d >= g.start)
        const rise = p.jump
        run(w, Math.floor(rise / 2))
        assert.ok(hoverHeight(p) > 1.7)
        run(w, p.jump)
        assert.ok(!p.rescue && p.d >= g.end && p.landing === w.tick)
      }
    }
  }
})

test('every course rotates through all jump spans at each engine power', () => {
  for (const power of powerScale.keys()) {
    const scale = powerScale[power]
    const cycle = spansFor(scale, maxLaps)
    for (const circuit of circuits.keys()) {
      const { track } = createGame(385, { circuit, power, laps: maxLaps }, [{}])
      const jumps = skyRoutesPerLap(track.length)
      const spans = track.gaps.map(g => g.end - g.start).sort((a, b) => a - b)
      assert.deepEqual(spans, cycle.flatMap(span => Array(jumps).fill(span)), circuits[circuit])
      for (const gap of track.gaps) {
        const need = requiredSpeed(gap)
        assert.ok(need < Math.min(...topSpeed) * scale)
        assert.ok(need > 26 * scale)
      }
    }
  }
})

test('speed determines the arc and driver and lunar-gravity bonuses extend it', () => {
  const launch = (speed, skin, lunar) => {
    const w = road(21, speed, { skin })
    if (lunar) w.track.schedule = [{ type: 2, start: 0, end: 300 }]
    return run(w, 1).jump
  }
  const normal = launch(35, 0, false)
  assert.ok(normal > launch(18, 0, false))
  assert.ok(launch(35, 1, false) > normal * 1.3)
  assert.ok(launch(35, 0, true) >= normal * 2)
})

test('a short jump costs a full recovery and cannot trigger a landing reward or repeat a fall', () => {
  const w = road(27, 14, { skin: 6 })
  Object.assign(w.players[0], { x: 0.25, shield: 300, item: 11 })
  const p = run(w, 1)
  const g = w.track.gaps[0]
  assert.ok(p.jump && !p.rescue)
  run(w, p.jump - 1)
  const trigger = { ...gas, use: true }
  run(w, 1, trigger)
  assert.ok(p.d < g.end && p.d > g.start)
  assert.equal(p.rescue, rescueTicks)
  assert.equal(p.fx, 'fall')
  assert.equal(p.x, 0.25)
  assert.equal(p.jump + p.boost + p.v + p.landing, 0)
  assert.equal(p.item, 11)
  assert.equal(p.tether, false)
  for (let i = rescueTicks; i > reformTick; i--) {
    const previous = p.d
    run(w, 1, trigger)
    assert.ok(p.d >= previous && p.d - previous < 1)
    assert.ok(!p.boost && !p.v && !p.jump)
  }
  assert.equal(p.d, g.end + 3)
  assert.equal(p.x, 0)
  assert.equal(p.fx, 'reform')
  run(w, reformTick, trigger)
  assert.equal(p.fx, 'return')
  assert.ok(!p.rescue && p.immune && p.item === 11 && !p.boost)
  run(w, 120)
  assert.ok(p.d > g.end + 15 && !p.rescue && !p.tether)
})

test('an existing hop catches the lip without snapping altitude, a longer glide passes over', () => {
  const w = road(27, 49)
  const p = w.players[0]
  Object.assign(p, { jump: 20, air: 47 })
  const y = hoverHeight({ ...p, jump: 19 })
  run(w, 1)
  assert.ok(Math.abs(hoverHeight(p) - y) < 0.1)
  run(w, p.jump)
  assert.ok(!p.rescue && p.d >= w.track.gaps[0].end)
  Object.assign(p, { d: 299.99, v: 64, air: 200, jump: 127, glide: 1, rings: 2 })
  run(w, 1)
  assert.deepEqual([p.air, p.jump, p.glide, p.rings], [200, 126, 1, 2])
})

test('a well-timed spring can save a jump and an early shock can cut it short', () => {
  const w = road(27, 23)
  const p = run(w, 1)
  run(w, p.jump - 6)
  p.item = 11
  run(w, 1, { ...gas, use: true })
  run(w, p.jump)
  assert.ok(!p.rescue && p.d > w.track.gaps[0].end)
  const attacked = road(27, 36)
  const victim = attacked.players[0]
  attacked.players.push({ ...victim, id: 1, d: victim.d - 7, item: 3 })
  step(attacked, [gas, { ...gas, use: true }])
  assert.ok(victim.stun && victim.jump)
  run(attacked, victim.jump)
  assert.equal(victim.rescue, rescueTicks)
})

test('no ground hazards, surprise rows or challenge rewards float above missing road', () => {
  const w = road(27)
  const g = w.track.gaps[0]
  w.track.zones = [{ side: 1, d: 270, end: 350 }]
  assert.equal(terrainAt(w.track, 286, 1, 0), 1)
  assert.equal(terrainAt(w.track, 294, 1, 0), -1)
  for (const event of [0, 1, 5, 8, 9, 10, 11, 12, 13]) {
    w.event = event
    const objects = []
    nearby(w, 275, 120, (o) => objects.push(o), true)
    assert.ok(objects.length > 0 && objects.every((o) => o.d === 389))
  }
  Object.assign(w.players[0], { d: 317, air: 62, jump: 34, item: 10 })
  run(w, 1, { ...gas, use: true })
  assert.deepEqual(w.traps, [])
  const fork = { start: g.end + 75, end: g.end + 315 }
  w.track.forks = [fork]
  for (let d = 100; d < 690; d++) {
    const spot = nextDrop(w.track, d)
    assert.ok(spot >= g.end || spot + 150 < g.start - rampLength)
    assert.ok(spot >= fork.end || spot + 150 < fork.start)
  }
  w.ball = { type: 'party', d: 240, x: 0, y: 2, v: 26, vy: 0, vx: 0, hits: 0, born: w.tick, lock: 0 }
  scatter(w)
  assert.equal(w.ball.burst, w.tick)
  assert.ok(w.traps.every((o) => o.d < g.start - rampLength))
})

test('computer takeoff, failed landing and rescue match identical human input and network state', () => {
  for (const speed of [14, 45]) {
    const w = road(24, speed)
    const p = { ...w.players[0], bot: true, id: 1 }
    w.players[0].d = 0
    w.players.push(p)
    const { replay, advance } = mirrorPilot(w, p)
    const client = structuredClone(w)
    for (let frame = 0; frame < 165; frame++) {
      replay.pace = w.pace
      advance()
      if (frame % 4 === 0) {
        restore(client, snapshot(w))
        const copy = client.players[1]
        assert.equal(copy.rescue, p.rescue)
        assert.equal(copy.jump, p.jump)
        assert.equal(copy.tether, p.tether)
        assert.ok(Math.abs(copy.d - p.d) < 0.001)
      }
    }
    assert.ok(!p.rescue && p.d > w.track.gaps[0].end)
    assert.equal(p.landing > 150, speed === 14)
  }
})

test('a broken-road takeoff can earn one timed trick, a missed landing cannot cash it in', () => {
  for (const speed of [22, 45]) {
    const w = road(27, speed)
    const p = run(w, 1)
    run(w, Math.floor(p.air * 0.4))
    run(w, 1, { ...gas, drift: true })
    assert.ok(p.spinAt && p.twist)
    run(w, p.jump)
    if (speed === 22) {
      assert.ok(p.rescue && !p.boost)
    } else {
      assert.equal(p.fx, 'perfect')
      assert.ok(p.boost > hz)
    }
    assert.equal(p.spinAt + p.twist + p.trick, 0)
  }
})

test('long laps reserve every jump even when two flights crowd one opening', () => {
  // The second lap of each layout used to lose a pair when a tunnel
  // took space needed for the third launch.
  for (const [circuit, seed] of [[10, 1514187059], [11, 2285312168]]) {
    const w = createGame(seed, { circuit, power: 2, laps: maxLaps }, [{}])
    w.players.length = 1
    w.nextBall = Infinity
    const { gaps, tunnels, length, objects, rings } = w.track
    assert.equal(gaps.length, 3 * maxLaps)
    assert.equal(tunnels.length, gaps.length)
    assert.equal(rings.length, 3 * gaps.length)
    for (const list of [gaps, tunnels]) {
      for (let i = 0; i < list.length; i++) {
        const section = list[i]
        assert.equal(Math.floor(section.start / length), Math.floor(i / 3))
        if (i) assert.ok(section.start - list[i - 1].end > sight)
      }
    }
    const [p] = w.players
    const start = { ...p }
    for (const g of gaps) {
      assert.ok(objects.every(o => o.d < g.start - takeoffRoom || o.d > g.end + landingRoom))
      // Check the sign's speed on the actual bend with its grade,
      // wind and surface, including the last launch on lap five.
      w.tick = hz
      Object.assign(p, start, { d: g.start - 0.01, x: 0, v: requiredSpeed(g) })
      run(w, 1)
      assert.ok(p.jump > 0)
      run(w, p.jump)
      assert.ok(!p.rescue && p.d > g.end && p.landing === w.tick)
    }
  }
})

test('the final launch row offers independent box and boost lines on either bend', () => {
  for (const [circuit, pads] of [[6, 2], [9, 2], [11, 1]]) {
    const w = createGame(308, { circuit, laps: maxLaps }, [{}])
    w.players.length = 1
    w.nextBall = Infinity
    const [p] = w.players
    const start = { ...p }
    const { objects, gaps, bend } = w.track
    let choices = 0
    for (const gap of gaps) {
      const last = objects.findLast(o => o.d < gap.start)
      if (last.d < gap.start - 65) continue
      const row = objects.filter(o => o.d === last.d)
      if (!row.some(o => o.type === 'boost')) continue
      const boosts = row.filter(o => o.type === 'boost')
      assert.equal(boosts.length, pads)
      assert.ok(row.some(o => o.type === 'box' && o.x === 0))
      const turn = Math.sign(bend[gap.start + 12])
      if (turn) assert.ok(boosts.some(o => Math.sign(o.x) === turn))
      choices++
      for (const o of row) {
        w.tick = hz
        Object.assign(p, start, { d: o.d - .01, x: o.x, v: 40 })
        run(w, 1)
        assert.equal(p.boxD === o.d, o.type === 'box')
        assert.equal(p.boost > 0, o.type === 'boost')
        assert.ok(!p.stun && !p.jump)
      }
    }
    assert.ok(choices > 0)
  }
})
