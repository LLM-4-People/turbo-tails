import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stack as inventory } from './item-fixture.js'
import { createGame, step } from '../public/game.js'
import { raceFields } from '../public/race-rules.js'
import { hz, items, maxRacers, minRacers } from '../public/track.js'

const grid = racers => createGame(0, {
  racers, circuit: 0, laps: 1, route: 'fixed', weather: 'off', prize: 'off', boxes: 'double',
}, Array(racers).fill({}))

// Cross the same opening row with a rival in a separate lane. Use the row's
// metre number as the tick to exercise a coincident gift in the clock test.
function collect(w, seat, seed, gap, bot, held = []) {
  const { d, x } = w.track.objects[0]
  w.tick = d - 1
  w.event = -1
  w.seed = seed
  for (const q of w.players) {
    q.d = -5 * q.id
    q.bot = false
    q.item = q.reserve = q.spare = q.v = 0
  }
  const p = w.players[seat]
  const front = w.players[(seat + 1) % w.players.length]
  Object.assign(front, { x: -x, d: d + gap })
  Object.assign(p, { d, x, bot, boxD: -1, pickup: 0, boost: 0, activeSince: w.tick })
  if (held.length) [p.item, p.reserve = 0, p.spare = 0] = held
  step(w, [])
  return p
}

test('human and bot opening draws match in every seat, gear and field size within each catch-up band', () => {
  const worlds = []
  for (let n = minRacers; n <= maxRacers; n++) worlds.push(grid(n))
  const full = worlds.at(-1)
  for (const gear of raceFields.find(field => field.key === 'gear').choices) {
    for (const w of worlds) w.gear = gear
    for (const seat of full.players.keys()) {
      const seed = [0, 1, 0x80000000, 0xffffffff][seat % 4]
      const lead = inventory(collect(full, seat, seed, 0, false))
      const chase = inventory(collect(full, seat, seed, 45.01, true))
      for (const w of worlds) if (w.players[seat]) {
        assert.deepEqual(inventory(collect(w, seat, seed, 45, true)), lead)
        assert.deepEqual(inventory(collect(w, seat, seed, 90, false)), chase)
      }
      if (gear === 'turbo') for (const row of [lead, chase]) assert.deepEqual(row, [1, 1, 0])
    }
  }
})

test('double rows preserve the first reward and trade only excess draws for boost', () => {
  const w = grid(minRacers)
  for (const bot of [false, true]) {
    w.boxes = 'off'
    const disabled = collect(w, 1, 0, 0, bot)
    assert.deepEqual(inventory(disabled), [0, 0, 0])
    assert.equal(disabled.boost + disabled.pickup, 0)
    w.boxes = 'normal'
    const first = collect(w, 1, 0, 0, bot).item
    w.boxes = 'double'
    const [a, b] = inventory(collect(w, 1, 0, 0, bot))
    assert.ok(a === first && a && b)
    for (const held of [[2, 3], [2, 3, 4]]) {
      const p = collect(w, 1, 0, 0, bot, held)
      assert.deepEqual(inventory(p), [2, 3, held[2] ?? first])
      assert.ok(p.boost > 0 && p.fx === 'overflow')
    }
  }
})

test('the high seed bit, gift clock and two draws from one row allow both repeats and surprises', () => {
  const w = grid(minRacers)
  const start = w.track.objects[0].d
  w.track.schedule = [{ type: 3, start, end: start + 1 }]
  const repeats = [0, 0, 0]
  const draws = [new Set(), new Set()]
  const samples = 256
  for (let seed = 0; seed < samples; seed++) {
    const [gift, first, second] = inventory(collect(w, 0, seed, 0, false))
    const high = collect(w, 0, seed + 0x80000000, 0, false)
    draws[0].add(first).add(high.reserve)
    draws[1].add(second).add(high.spare)
    assert.ok(gift && first && second && high.spare)
    if (gift === first) repeats[0]++
    if (second === first) repeats[1]++
    if (high.reserve === first) repeats[2]++
  }
  // A linear roll shifts every high-bit pair apart by exactly half a
  // cycle. Ignoring that bit or reusing the same draw instead locks them.
  for (const slot of draws) assert.deepEqual(slot, new Set([...items.keys()].slice(1)))
  for (const n of repeats) assert.ok(n > 0 && n < samples / 4, n)
})

// Compare every seat against the same empirical deck. Consecutive seeds
// expose bias that checking a few unrelated races cannot reveal.
function odds(gear) {
  const w = grid(maxRacers)
  w.gear = gear
  w.track.objects = []
  w.track.schedule = [{ type: 3, start: hz, end: hz + 1 }]
  const samples = 1024
  const counts = [0, 1].map(() => w.players.map(() => items.map(() => 0)))
  const previous = []
  function award(seed, lead, swap) {
    w.tick = hz - 1
    w.event = -1
    w.seed = seed
    for (const p of w.players) {
      // Each driver gets a turn within 44 m of the lead and over 45 m back.
      p.d = 150 - 4 * p.id - ((p.id % 2) ^ lead) * 100
      p.bot = (p.id % 4 < 2) !== swap
      p.item = p.v = 0
    }
    step(w, [])
    for (const p of w.players) {
      assert.ok(items[p.item] && !p.reserve && !p.spare)
      if (swap) assert.equal(p.item, previous[p.id])
      else {
        previous[p.id] = p.item
        counts[(p.id % 2) ^ lead][p.id][p.item]++
      }
    }
  }
  for (let seed = 0; seed < samples; seed++) for (const lead of [0, 1]) {
    award(seed, lead, false)
    award(seed, lead, true)
  }
  return counts.map(seats => items.map((name, id) => {
    const mean = seats.reduce((sum, c) => sum + c[id], 0) / seats.length
    // Allow five standard deviations from the pooled seat mean. Every
    // eligible seat must also see every item available in its band.
    const tolerance = 5 * Math.sqrt(mean * (1 - mean / samples))
    for (const [seat, c] of seats.entries())
      assert.ok(Math.abs(c[id] - mean) <= tolerance && (!mean || c[id]), gear + ' ' + name + ' seat ' + seat)
    return mean
  }))
}

test('all seeded items follow seat-independent odds and preserve the intended catch-up advantage', () => {
  assert.equal(items.length - 1, 13)
  assert.equal(new Set(items.slice(1)).size, items.length - 1)
  const all = odds('all')
  assert.ok(items.slice(1).every((name, i) => name.trim() && all[0][i + 1]))
  const friendly = odds('friendly')
  for (const [lead, chase] of [all, friendly]) {
    assert.ok(lead[2] > chase[2] * 1.5, items[2])
    assert.ok(chase[1] > lead[1] * 1.5, items[1])
    assert.ok(chase[6] > lead[6] * 2, items[6])
  }
  assert.ok(!all[1][4] && all[1].filter(Boolean).length === items.length - 2)
  for (const group of [0, 1]) assert.equal(all[group][6], friendly[group][6])
  assert.deepEqual(friendly[0].map(Boolean), friendly[1].map(Boolean))
  assert.equal(friendly[0].filter(Boolean).length, 8)
})
