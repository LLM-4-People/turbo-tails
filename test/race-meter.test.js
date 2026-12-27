import assert from 'node:assert/strict'
import { test } from 'node:test'
import { itemRoad, stack } from './item-fixture.js'
import { gas, run, use } from './race-fixture.js'
import { express, scenic, sky, water, glacier, wreck, rescue } from '../public/branches.js'
import { createGame, racePlace, standings } from '../public/game.js'
import { snapshot, restore } from '../public/protocol.js'
import { raceMeter } from '../public/race-meter.js'
import { frameGroups, frameStages, newReport, reportSchema, validReport } from '../public/race-report.js'
import { raceFormats } from '../public/race-rules.js'
import { circuits, hz } from '../public/track.js'

function check(report, values) {
  assert.ok(validReport(report))
  for (const [key, expected] of Object.entries(values)) assert.equal(report[key], expected, key)
}

test('the resolved circuit and race format are independent of how players join', () => {
  const circuit = circuits.length - 1
  for (const format of Object.keys(raceFormats)) {
    const world = createGame(310, { circuit, format }, [{}, {}])
    const report = { ...newReport(), mode: 'split' }
    raceMeter(report, world).finish(world)
    check(report, { mode: 'split', circuit, format })
  }
})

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
    mode: 'online', format: 'classic', locale: 'es', pauses: 2, starters: 7, humans: 2,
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

test('identical hitches retain the dominant stage and all parts of the same worst frame', () => {
  const w = itemRoad()
  for (const group of frameGroups) {
    const meter = raceMeter(newReport(), w)
    let now = 0
    meter.sample(now, w, gas)
    for (const delay of [0, 4, 4.25, 84, 84.25]) {
      const part = stage => 4 + (group === 'Mixed' ? delay / 4 : group === stage ? delay : 0)
      const entry = now + part('Gap')
      const stepped = entry + part('Update')
      const rendering = stepped + part('Feedback')
      now = rendering + part('Render')
      meter.sample(now, w, gas, entry, stepped, rendering, delay ? 2 : 1, delay < 5 ? 'full' : 'reduced')
    }
    const report = meter.finish(w)
    check(report, {
      frames: 5, measuredFrames: 5, slowFrames: 3, stalls: 1, worstMs: 100,
      catchupFrames: 4, reducedFrames: 2, canvasFrames: 0,
    })
    for (const key of frameGroups) {
      // 8.25 ms out of 20.25 ms remains mixed even in the named case.
      assert.equal(report['slow' + key], (key === group ? 2 : 0) + (key === 'Mixed' ? 1 : 0))
      assert.equal(report['stall' + key], key === group ? 1 : 0)
    }
    for (const stage of frameStages) {
      assert.equal(report['total' + stage + 'Ms'], group === 'Mixed' ? 64 : stage === group ? 197 : 20)
      assert.equal(report['worst' + stage + 'Ms'], group === 'Mixed' ? 25 : stage === group ? 88 : 4)
    }
  }
})

test('only complete ordered phases contribute, including sub-millisecond work and exact half ties', () => {
  const w = itemRoad(), meter = raceMeter(newReport(), w)
  meter.sample(0, w, gas)
  for (let i = 0; i < 4; i++) meter.sample(i + 1, w, gas, i + .25, i + .5, i + .75, 0, 'canvas')
  meter.sample(44, w, gas, 24, 44, 44, 1, 'full')
  meter.sample(164, w, gas, 48, 47, 51, 3, 'canvas')
  meter.sample(200, w, gas, 163, 175, 178, 3, 'reduced')
  meter.sample(320, w, gas, 201, 210, 321)
  meter.sample(350, w, gas, 321, NaN, 331)
  meter.sample(500, w, gas)
  check(meter.finish(w), {
    frames: 10, measuredFrames: 5, slowFrames: 6, stalls: 3, worstMs: 150,
    catchupFrames: 0, reducedFrames: 0, canvasFrames: 4, slowMixed: 1, stallMixed: 0,
    totalGapMs: 21, totalUpdateMs: 21, totalFeedbackMs: 1, totalRenderMs: 1,
    worstGapMs: 20, worstUpdateMs: 20, worstFeedbackMs: 0, worstRenderMs: 0,
  })
})

test('a fresh snapshot after holds, rebase or hidden updates starts a new arrival clock', () => {
  const w = itemRoad(), meter = raceMeter({ ...newReport(), mode: 'online' }, w)
  function confirm(ms, reset) {
    w.tick++
    meter.confirm(w, reset, ms)
  }
  confirm(0)
  meter.sample(10, w, gas)
  confirm(20)
  confirm(70)
  meter.confirm(w, false, 2000)
  confirm(70)
  meter.interrupt()
  confirm(5000)
  confirm(7000)
  meter.sample(7200, w, gas)
  confirm(7700)
  confirm(7800)
  confirm(9800, true)
  confirm(11000)
  confirm(11400)
  check(meter.finish(w), { stateGaps: 4, maxStateGapMs: 400 })
})

test('bound long frames and counters while leaving a cancelled countdown unranked', () => {
  const w = itemRoad()
  w.tick = -1
  check(raceMeter(newReport(), w).finish(w), { place: 0, progress: 0, frames: 0, seconds: 0 })
  const report = newReport()
  const meter = raceMeter(report, w)
  w.tick = 1
  meter.sample(0, w, gas)
  meter.sample(NaN, w, gas)
  meter.sample(1000, w, gas)
  w.tick++
  meter.sample(10000000, w, gas, 9999900, 9999950, 9999951, 2, 'canvas')
  check(meter.finish(w), {
    frames: 1, stalls: 1, worstMs: reportSchema.worstMs, seconds: reportSchema.seconds,
    measuredFrames: 1, totalGapMs: reportSchema.totalGapMs, worstGapMs: reportSchema.worstGapMs, stallGap: 1,
    frameMs50: reportSchema.frameMs50, frameMs95: reportSchema.frameMs95, frameMs99: reportSchema.frameMs99,
  })
})

test('a saturated stall count remains valid when multiple groups each hold smaller counts', () => {
  const w = itemRoad(), meter = raceMeter(newReport(), w)
  meter.sample(0, w, gas)
  for (let i = 0; i <= reportSchema.stalls; i++) {
    const now = (i + 1) * 110
    meter.sample(now, w, gas, i % 2 ? now : now - 110, now, now, 1, 'full')
  }
  const count = reportSchema.stalls + 1
  check(meter.finish(w), {
    frames: count, measuredFrames: count, slowFrames: count, stalls: reportSchema.stalls,
    stallGap: Math.floor(count / 2), stallUpdate: Math.ceil(count / 2),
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
