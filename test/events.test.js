import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, step } from '../public/game.js'
import { biomes, routes } from '../public/catalog.js'
import { hazard } from '../public/pilot.js'
import { circuits, hz, makeTrack, maxLaps, nearby, powerScale, raceTicks, visibleObjects, updateEvent } from '../public/track.js'

function scene(type, seed = 34, circuit = 0) {
  const w = createGame(seed, { circuit, level: 2 }, [{}])
  w.players.length = 2
  // The second event row must be on a clear stretch of road.
  w.track.objects = w.track.zones = w.track.gaps = []
  w.track.schedule = [{ type, start: hz, end: 7 * hz }]
  w.tick = 2 * hz
  updateEvent(w)
  return w
}
function row(w, d = 80, visual = false) {
  const objects = []
  nearby(w, d, 20, (o) => objects.push(o), visual)
  return objects
}

test('every circuit varies event timing with short breaks between events', () => {
  for (const circuit of circuits.keys()) {
    const starts = new Set()
    let blocked = 0, trials = 0
    for (let seed = 1; seed <= 12; seed++) {
      const laps = 1 + seed % maxLaps
      const power = seed % powerScale.length
      const track = makeTrack(seed, circuit, laps, power)
      const { schedule, length } = track
      assert.ok(schedule.at(-1).end >= raceTicks(laps, length) - 5 * hz)
      starts.add(schedule[0].type)
      const featured = schedule.findIndex(e => e.card)
      if (circuit < biomes.length) assert.equal(featured, -1)
      else {
        assert.ok(featured >= 0 && featured < 3)
        assert.equal(schedule[featured].card, routes[circuit].signature.card)
        const { type, start, end } = schedule[featured]
        const w = { track, seed, tick: start + hz, event: type, eventStart: start, traps: [] }
        // Probe a range of opening speeds. A fork, jump or hazard may
        // hide one player's line, but should seldom mask a whole event.
        for (const pace of [36, 41, 46]) {
          const speed = pace * powerScale[power]
          let found = false
          nearby(w, speed * start / hz - 80, speed * (end - start) / hz, o => {
            if (o.d % 100 === 89) found = true
          })
          if (!found) blocked++
          trials++
        }
      }
      assert.ok(schedule[0].start >= 5 * hz && schedule[0].start <= 7 * hz)
      for (const [i, { start, end }] of schedule.entries()) {
        assert.ok(end - start >= 5 * hz && end - start <= 7 * hz)
        if (i) {
          assert.notEqual(schedule[i].type, schedule[i - 1].type)
          const rest = start - schedule[i - 1].end
          assert.ok(rest >= 3 * hz && rest <= 5 * hz)
        }
      }
    }
    assert.ok(starts.size > 1)
    assert.ok(blocked <= trials * 0.1, circuits[circuit] + ' needs a clearer opening event')
  }
})

test('signature events offer distinct moving lines with a safe choice and a full warning', () => {
  const names = new Set(), formations = new Set()
  for (const circuit of [...circuits.keys()].slice(biomes.length)) {
    const { schedule } = makeTrack(34, circuit)
    const { type, card } = schedule.find(e => e.card)
    assert.ok(card[0] && card[1])
    names.add(card[0])
    const w = scene(type, 34, circuit)
    const first = row(w)
    assert.equal(first.length, 3)
    formations.add(first.map(o => o.type).sort().join(','))
    assert.deepEqual(first, row(scene(type, 34, circuit)))
    assert.notDeepEqual(first, row(scene(type, 35, circuit)))
    for (w.tick = hz; w.tick < 7 * hz; w.tick++) {
      const visible = row(w, 80, true)
      const active = row(w)
      assert.deepEqual(active, w.tick < 2 * hz ? visible.filter(o => !hazard(o.type)) : visible)
      assert.ok(visible.some(o => !hazard(o.type)))
      for (const o of visible) {
        assert.ok(Math.abs(o.x) <= 0.85)
        for (const other of visible) {
          if (o === other) continue
          const spacing = o.type === 'box' || other.type === 'box' ? 0.68 : 0.5
          assert.ok(Math.abs(o.x - other.x) > spacing)
        }
      }
    }
  }
  assert.equal(names.size, circuits.length - biomes.length)
  assert.equal(formations.size, names.size)
})

test('signature cards respect disabled bubbles and the host’s speed or skill theme', () => {
  for (const [circuit, { signature }] of routes.entries()) {
    if (!signature) continue
    const featured = options => makeTrack(34, circuit, 3, 0, options).schedule.some(e => e.card)
    const supplies = signature.lanes.includes('box')
    const obstacles = signature.lanes.some(hazard)
    assert.equal(featured({ boxes: 'off' }), !supplies, circuits[circuit])
    assert.equal(featured({ variety: 'skill' }), obstacles, circuits[circuit])
    assert.equal(featured({ variety: 'speed' }), !obstacles && !supplies, circuits[circuit])
  }
})

test('shared course descriptions and event formations are immutable', () => {
  assert.ok([biomes, circuits, routes].every(Object.isFrozen))
  for (const route of routes) {
    assert.ok(Object.isFrozen(route))
    assert.ok(Object.isFrozen(route.passages))
    for (const segments of [route.turns, route.hills])
      assert.ok(Object.isFrozen(segments) && segments.every(Object.isFrozen))
    const { signature } = route
    if (signature) assert.ok([signature, signature.card, signature.lanes].every(Object.isFrozen))
  }
})

test('moving event rows replay by seed, stay separated and leave a safe line', () => {
  for (let event = 8; event <= 13; event++) {
    const w = scene(event)
    const first = row(w)
    assert.deepEqual(first, row(scene(event)))
    assert.notDeepEqual(first, row(scene(event, w.seed + 1)))
    assert.notDeepEqual(first, row({ ...w, tick: w.tick + 30 }))
    for (; w.tick < 7 * hz; w.tick += 7) {
      const objects = row(w)
      assert.deepEqual(row(w, 80, true), objects)
      for (const [i, o] of objects.entries()) {
        assert.ok(Math.abs(o.x) <= 0.85)
        for (const other of objects.slice(i + 1)) assert.ok(Math.abs(o.x - other.x) > 0.5)
      }
      const threats = objects.filter((o) => hazard(o.type))
      assert.ok([-0.7, 0, 0.7].some((x) => threats.every((o) => Math.abs(x - o.x) > 0.23)))
    }
  }
})

test('moving hazards are visible for a full second before they can hit anyone', () => {
  for (const event of [1, 9, 10, 12]) {
    const w = scene(event)
    for (w.tick = hz; w.tick < 2 * hz; w.tick++) {
      assert.ok(row(w, 80, true).some((o) => hazard(o.type)))
      assert.ok(row(w).every((o) => !hazard(o.type)))
    }
    assert.deepEqual(row(w), row(w, 80, true))
  }
})

test('both drivers and computers can take each route through a moving event', () => {
  // Place the two karts one sector apart so both can take the same choice.
  const choices = [
    [8, 'box', 'pick'],
    [9, 'moving', 'hit'],
    [10, 'moving', 'hit'],
    [10, 'portal', 'turbo'],
    [11, 'gold', 'turbo'],
    [11, 'ramp', 'jump'],
    [12, 'star', 'star'],
    [12, 'frost', 'ice'],
    [13, 'box', 'pick'],
    [13, 'geyser', 'jump'],
  ]
  for (const [event, type, fx] of choices) {
    const w = scene(event)
    for (const p of w.players) {
      const o = row(w, 80 + 100 * p.id).find((o) => o.type === type)
      Object.assign(p, { d: o.d - 0.25, x: o.x, v: 49 })
    }
    w.tick--
    step(w, [{ gas: 1 }])
    for (const p of w.players) {
      assert.equal(p.fx, fx)
      if (type === 'frost') assert.ok(p.frost && !p.stun)
      if (type === 'moving') assert.ok(p.stun && p.v < 42)
    }
    if (type === 'box') {
      const p = w.players[0]
      w.tick += 7
      const visible = (driver) => {
        const objects = []
        visibleObjects(w, driver, (o) => objects.push(o), 15)
        return objects.filter((o) => o.type === 'box')
      }
      assert.equal(visible(p).length, 0)
      assert.equal(visible({ ...w.players[1], d: p.d }).length, 1)
    }
  }
})
