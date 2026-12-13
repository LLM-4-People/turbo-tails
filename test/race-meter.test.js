import assert from 'node:assert/strict'
import { test } from 'node:test'
import { itemRoad, stack } from './item-fixture.js'
import { gas, run, use } from './race-fixture.js'
import { express, scenic, sky, water, glacier, wreck, rescue } from '../public/branches.js'
import { createGame, racePlace, standings } from '../public/game.js'
import { snapshot, restore } from '../public/protocol.js'
import { raceMeter } from '../public/race-meter.js'
import { newReport, reportSchema, validReport } from '../public/race-report.js'
import { hz } from '../public/track.js'

function check(report, values) {
  assert.ok(validReport(report))
  for (const [key, expected] of Object.entries(values)) assert.equal(report[key], expected, key)
}

test('capture the chosen seat, resolved circuit and original grid, including a photo finish', () => {
  const w = createGame(123, { laps: 4, power: 2, level: 2, racers: 7 }, [{}, { car: 3, skin: 2 }])
  const report = Object.assign(newReport(), { mode: 'online', locale: 'es', pauses: 2 })
  const meter = raceMeter(report, w, 1)
  assert.equal(w.circuit, -1)
  const [first, local] = w.players
  Object.assign(first, { bot: true, finish: 120.2, contact: 120, d: w.end })
  Object.assign(local, { finish: 120.25, slip: 118, d: w.end })
  w.tick = 121
  w.done = true
  w.players.forEach(Object.freeze)
  Object.freeze(w.players)
  Object.freeze(w)
  // A final network confirmation can arrive between rendered frames.
  meter.confirm(w)
  assert.equal(meter.finish(w), report)
  check(report, {
    mode: 'online', locale: 'es', pauses: 2, starters: 7, humans: 2,
    circuit: w.track.circuit, laps: 4, power: 2, level: 2, car: 3, driver: 2,
    place: 2, progress: 100, finishMs: Math.round(120.25 * 1000 / hz),
    drifts: 1, collisions: 0, seconds: 0, frames: 0,
  })
  Object.freeze(report)
  meter.sample(1000, w, gas)
  meter.interrupt()
  assert.equal(meter.finish(w), report)
})

test('single-seat rank agrees with full standings across ties and photo finishes', () => {
  const world = itemRoad(42, 12)
  for (let i = 0; i < 12; i++) {
    for (const [slot, p] of world.players.entries()) {
      p.d = (i + slot) % 4
      p.finish = slot < i ? 26 + (slot % 3) / 10 : 0
    }
    const order = standings(world)
    world.players.forEach((p, slot) => assert.equal(racePlace(world, slot), order.indexOf(p) + 1))
  }
})

test('leaving a race cannot turn a predicted finish into a confirmed result', () => {
  const w = itemRoad()
  const meter = raceMeter(Object.assign(newReport(), { mode: 'online' }), w)
  const [p, rival] = w.players
  p.d = w.end - .2
  rival.d = w.end - .1
  meter.confirm(w)
  p.d = w.end
  p.finish = ++w.tick
  meter.sample(16, w, gas)
  check(meter.finish(w), { progress: 99, place: 2, finishMs: 0 })
})

test('online counters ignore speculation, hidden packets, bot recovery and unconfirmed exits', () => {
  const w = itemRoad(), p = w.players[0]
  const meter = raceMeter(Object.assign(newReport(), { mode: 'online' }), w)
  meter.sample(0, w, gas)
  p.route = sky
  p.contact = ++w.tick
  meter.sample(16, w, gas)
  meter.interrupt()
  for (const route of [express, water]) {
    p.route = route
    p.slip = ++w.tick
    meter.confirm(w)
  }
  p.route = glacier
  meter.confirm(w, true)
  meter.sample(2000, w, gas)
  p.bot = true
  p.route = scenic
  p.contact = ++w.tick
  meter.confirm(w)
  p.bot = false
  p.route = water
  p.contact = ++w.tick
  meter.confirm(w, true)
  p.route = express
  p.slip = ++w.tick
  meter.confirm(w)
  meter.confirm(w)
  p.route = sky
  p.contact = ++w.tick
  check(meter.finish(w), {
    frames: 1, drifts: 1, shortcuts: 1, detours: 0, dives: 0, flights: 0, iceRuns: 0, collisions: 0,
  })
})

test('count only visible intervals, including two paints per tick and precise slow thresholds', () => {
  const w = itemRoad()
  w.tick = -1
  const meter = raceMeter(newReport(), w)
  meter.sample(0, w, gas)
  w.tick = 0
  meter.sample(3000, w, gas)
  w.tick = 1
  let now = 4000
  meter.sample(now, w, gas)
  meter.sample(now - 1, w, gas)
  for (let i = 0; i < 100; i++) {
    if (i === 10) {
      meter.interrupt()
      meter.sample(now += 30000, w, gas)
    }
    if (i === 20) {
      w.lesson = { waiting: true }
      meter.sample(now += 20000, w, gas)
      w.lesson.waiting = false
      meter.sample(now += 20000, w, gas)
    }
    if (i % 2) w.tick++
    now += i < 94 ? 16 : [20, 25, 100, 100, 100, 101][i - 94]
    meter.sample(now, w, gas)
    meter.sample(now, w, gas)
  }
  w.players[0].d = w.end - .01
  check(meter.finish(w), {
    frames: 100, slowFrames: 5, stalls: 1, worstMs: 101, seconds: 2,
    frameMs50: 16, frameMs95: 25, frameMs99: 101, progress: 99, finishMs: 0,
  })
})

test('bound long frames and counters while leaving a cancelled countdown unranked', () => {
  const w = itemRoad()
  w.tick = -1
  check(raceMeter(newReport(), w).finish(w), { place: 0, progress: 0, frames: 0, seconds: 0 })
  const report = newReport()
  const meter = raceMeter(report, w)
  report.stalls = reportSchema.stalls
  w.tick = 1
  meter.sample(0, w, gas)
  meter.sample(NaN, w, gas)
  meter.sample(1000, w, gas)
  w.tick++
  meter.sample(10000000, w, gas)
  check(meter.finish(w), {
    frames: 1, stalls: reportSchema.stalls, worstMs: reportSchema.worstMs, seconds: reportSchema.seconds,
    frameMs50: reportSchema.frameMs50, frameMs95: reportSchema.frameMs95, frameMs99: reportSchema.frameMs99,
  })
})

test('measure real item use through stacked duplicates, same-step refills, stuns and instant gifts', () => {
  const w = itemRoad(73, 1), p = w.players[0]
  Object.assign(p, { d: 100, x: 0, v: 48 })
  const meter = raceMeter(newReport(), w)
  function advance(input) {
    run(w, 1, input)
    // The session has already consumed the one-shot button here.
    meter.sample(w.tick * 1000 / hz, w, gas)
  }
  w.boxes = 'double'
  w.track.objects = [{ type: 'box', d: 101, x: 0, reward: 1 }]
  advance(gas)
  assert.deepEqual(stack(p), [1, 1, 0])
  advance(use)
  assert.deepEqual(stack(p), [1, 0, 0])
  w.boxes = 'normal'
  w.track.objects[0].d = p.d + 1
  advance(use)
  assert.deepEqual(stack(p), [1, 0, 0])
  p.stun = 3
  for (let i = 0; i < 4; i++) advance(use)
  assert.deepEqual(stack(p), [0, 0, 0])
  w.gear = 'turbo'
  w.track.schedule = [{ start: w.tick + 1, end: w.tick + 2, type: 3 }]
  advance(use)
  assert.deepEqual(stack(p), [0, 0, 0])
  check(meter.finish(w), { pickups: 3, uses: 4, stuns: 1, boosts: 4 })
})

test('replaying a rail impact, drift and brake after a snapshot correction counts each once', () => {
  const w = itemRoad(73, 1), p = w.players[0]
  Object.assign(p, { d: 100, x: .9999, v: 48, lateral: 1.6 })
  const slide = Object.freeze({ ...gas, drift: true, steer: .8, brake: true })
  const meter = raceMeter(newReport(), w)
  const before = snapshot(w)
  for (let i = 0; i < 2; i++) {
    restore(w, before)
    meter.sample(i * 50, w, gas)
    for (let j = 1; j <= 2; j++) {
      run(w, 1, slide)
      meter.sample(i * 50 + 16 * j, w, slide)
    }
  }
  run(w)
  meter.sample(100, w, gas)
  run(w, 1, slide)
  meter.sample(116, w, slide)
  check(meter.finish(w), { collisions: 1, drifts: 1, brakes: 2 })
})

test('count route entries and jumps once through recovery, relaunch and transport controls', () => {
  const w = itemRoad(), p = w.players[0]
  const meter = raceMeter(newReport(), w)
  const brake = Object.freeze({ ...gas, brake: .8 })
  function advance(input = gas) {
    w.tick++
    meter.sample(w.tick * 1000 / hz, w, input)
  }
  for (const route of [express, sky, scenic, glacier, water, express]) {
    p.route = route
    const input = route === sky || route === water ? brake : gas
    advance(input)
    advance(input)
    if (route === sky) {
      wreck(p, w.tick + 1)
      advance()
      while (p.rescue) {
        rescue(p, w.tick + 1)
        advance(brake)
      }
    }
    p.route = 0
    advance()
  }
  p.jump = 15
  advance()
  p.jump--
  advance()
  p.landing = w.tick + 1
  p.jump = 15
  advance()
  check(meter.finish(w), {
    shortcuts: 2, detours: 1, flights: 1, iceRuns: 1, dives: 1, rescues: 1, jumps: 2, brakes: 0,
  })
})

test('skip a hidden race start but preserve the first action after a held lesson at 30 Hz', () => {
  const w = itemRoad(73, 1), p = w.players[0]
  w.tick = 0
  const meter = raceMeter(newReport(), w)
  meter.interrupt()
  w.tick = 180
  Object.assign(p, { pickup: 177, item: 1, activeSince: 177, slip: 100 })
  meter.sample(3000, w, gas)
  w.lesson = { waiting: true }
  meter.sample(5000, w, gas)
  w.lesson.waiting = false
  run(w, 1, use)
  run(w)
  meter.sample(6000, w, gas)
  meter.interrupt()
  p.contact = ++w.tick
  check(meter.finish(w), { frames: 0, pickups: 0, uses: 1, boosts: 1, drifts: 0, collisions: 0 })
})

test('rebase after a hidden gap and ignore erased inventory on tutorial retry', () => {
  const w = itemRoad(), p = w.players[0]
  const meter = raceMeter(newReport(), w)
  meter.sample(0, w, gas)
  meter.interrupt()
  w.tick += 600
  Object.assign(p, { item: 1, pickup: w.tick, boost: 40, route: sky, contact: w.tick })
  meter.sample(10000, w, gas)
  w.tick++
  p.boost--
  meter.sample(10017, w, gas)
  meter.interrupt()
  p.route = water
  p.contact = ++w.tick
  meter.sample(12000, w, gas)
  w.lesson = { waiting: true }
  meter.sample(13000, w, gas)
  w.lesson.waiting = false
  p.pickup = p.item = 0
  w.tick++
  meter.sample(14000, w, gas)
  check(meter.finish(w), { frames: 1, pickups: 0, uses: 0, boosts: 0, flights: 0, dives: 1, collisions: 1 })
})
