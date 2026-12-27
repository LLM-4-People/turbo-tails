import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraFor, raceView } from '../public/camera.js'
import { queueObjects } from '../public/event-exit.js'
import { createGame, step } from '../public/game.js'
import { drawActors } from '../public/gpu.js'
import { createInterpolation } from '../public/interpolation.js'
import { hz, nearby, updateEvent, visibleObjects } from '../public/track.js'
import { gas } from './race-fixture.js'

function scene(type) {
  const w = createGame(847, { circuit: 0, laps: 1, racers: 4 }, [{}, {}])
  w.track.schedule = [{ type, start: hz, end: 7 * hz }]
  w.tick = 7 * hz - 1
  for (const p of w.players.slice(0, 2)) p.d = 62
  updateEvent(w)
  return w
}

function queued(w, p = w.players[0], replay = false) {
  const rows = []
  const age = queueObjects(w, p, {}, o => rows.push(o), replay)
  return { rows, age }
}

function geometry(w, d) {
  const p = w.players[0]
  const camera = cameraFor(w.track, p)
  const view = raceView(w, p, camera, 1280, 0)
  const frame = { faces: 0, alpha: [], streaks: [] }
  const draw = {
    distance: gap => Math.abs(gap + p.d - d) < .01,
    fade: a => frame.alpha.push(a),
    quad() { frame.faces++ },
    billboard(point, width, height, texture, color, opacity) {
      assert.ok(point.every(Number.isFinite))
      frame.streaks.push(opacity)
    },
  }
  drawActors(draw, view, w, p, w.tick, camera, 1280, view.horizon, view.bank)
  return frame
}

test('a real pickup four ticks before a chicane expires keeps the cone and portals solid to the deadline', () => {
  const w = createGame(1, { circuit: 8, laps: 1, racers: 4 }, [{}])
  const p = w.players[0]
  const { end } = w.track.schedule[0]
  while (w.tick < end - 4) step(w, [gas])
  assert.equal(p.pickup, w.tick)
  assert.equal(p.boxD, 565)
  const row = 589
  while (w.tick < end) {
    const live = geometry(w, row)
    assert.ok(live.faces > 0)
    assert.deepEqual(live.alpha, [1, 1, 1])
    step(w, [gas])
  }
  const burst = geometry(w, row)
  assert.equal(burst.faces, 0)
  assert.ok(burst.streaks.length)
  for (let i = 0; i < 10; i++) step(w, [gas])
  const fading = geometry(w, row)
  assert.equal(fading.faces, 0)
  assert.equal(fading.streaks.length, burst.streaks.length)
  assert.ok(fading.streaks.every((a, i) => a > 0 && a < burst.streaks[i]))
  for (let i = 0; i < 11; i++) step(w, [gas])
  assert.deepEqual(geometry(w, row), { faces: 0, alpha: [], streaks: [] })
})

test('every timed formation leaves fragments at the last live positions and replay seeks reproduce them', () => {
  for (const type of [0, 1, 5, 7, 8, 9, 10, 11, 12, 13]) {
    const w = scene(type)
    const p = w.players[0]
    const live = queued(w)
    assert.equal(live.age, -1)
    const ending = live.rows.filter(o => o.timed)
    assert.ok(ending.length)
    w.tick++
    updateEvent(w)
    const done = queued(w)
    assert.equal(done.age, 0)
    assert.deepEqual(done.rows.filter(o => o.departed), ending.map(o => ({ ...o, departed: true })))
    const active = []
    visibleObjects(w, p, o => active.push(o))
    assert.deepEqual(done.rows.filter(o => !o.departed), active)
    assert.ok(!active.some(o => o.timed))
    if (type === 7) assert.ok(active.some(o => o.type === 'cone' && ending.some(r => r.d === o.d)))
    const late = { ...w, event: type }
    assert.deepEqual(queued(late, p, true), done)
    assert.equal(late.event, type)
    const early = { ...w, tick: w.tick - 1 }
    assert.deepEqual(queued(early, p, true), live)
    assert.equal(early.event, -1)
  }
})

test('a moving cone can still hit on its last tick and its departing sparks never collide', () => {
  for (const last of [true, false]) {
    const w = scene(1)
    const p = w.players[0]
    const cone = queued(w).rows.find(o => o.type === 'moving')
    Object.assign(p, { d: cone.d - .25, x: cone.x, v: 42 })
    if (last) w.tick--
    step(w, [gas, gas])
    const contact = []
    nearby(w, cone.d - 1, 2, o => contact.push(o))
    assert.equal(contact.some(o => o.type === 'moving'), last)
    assert.equal(p.stun > 0, last)
    assert.equal(queued(w).rows.some(o => o.d === cone.d && o.departed), !last)
  }
})

test('subframes and changes to prediction lead cannot leave a blank frame at expiry', () => {
  const w = createGame(1, { circuit: 0, laps: 3, power: 2 }, [{}])
  w.players[0].d = 3154
  w.motionClock = { tick: 0 }
  const present = createInterpolation()
  const frames = [
    [3539, .48, -.52], [3540, -.48, 0], [3540, -.12, 0], [3540, .27, .27],
    [3539, .3, 0], [3540, .66, .66],
  ]
  for (const [tick, phase, expectedAge] of frames) {
    w.tick = tick
    w.motionClock.tick++
    updateEvent(w)
    const view = present(w, phase)
    const { age, rows } = queued(view)
    const cone = rows.filter(o => o.d === 3189)
    assert.equal(cone.length, 1)
    assert.equal(!!cone[0].departed, tick >= 3540)
    assert.ok(Math.abs(age - expectedAge) < 1e-9)
    const frame = geometry(view, 3189)
    assert.equal(frame.faces > 0, tick < 3540)
    assert.ok(frame.streaks.some(a => a > 0))
  }
})

test('an already claimed event bubble cannot reappear as sparks in the collecting seat', () => {
  const w = scene(8)
  const [p, other] = w.players
  const box = queued(w).rows.find(o => o.mobile)
  Object.assign(p, { d: box.d - 2, x: box.x, v: 30 })
  w.tick--
  step(w, [gas, gas])
  assert.equal(p.boxD, box.d)
  step(w, [gas, gas])
  const fragments = r => queued(w, r).rows.filter(o => o.d === box.d && o.departed)
  assert.equal(fragments(p).length, 0)
  assert.equal(fragments(other).length, 1)
})
