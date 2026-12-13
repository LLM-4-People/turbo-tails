import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInterpolation } from '../public/interpolation.js'
import { createGame, step } from '../public/game.js'
import { frameSteps, fromSeed } from '../public/math.js'
import { hz } from '../public/track.js'
import { express, reformTick, rescueTicks } from '../public/branches.js'
import { chaseMotion } from '../public/channels.js'
import { cameraRoll } from '../public/replay.js'

function race() {
  const w = createGame(384, { circuit: 2, power: 2 }, [{ car: 7 }, { car: 4 }])
  w.tick = 120
  w.players.length = 2
  w.track.forks = w.track.voyages = w.track.gaps = []
  for (const p of w.players) Object.assign(p, { v: 60, d: p.id ? 40 : 20 })
  return w
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' differs from ' + b)

test('every refresh follows the signed remainder, including irregular and skipped frames', () => {
  for (const rate of [30, 60, 90, 120, 144]) for (const jitter of [false, true]) {
    const w = race()
    const present = createInterpolation()
    const noise = fromSeed(472)
    const history = new WeakMap()
    const camera = present(w, 0).players[0]
    let acc = 0, now = 0, previous = camera.d
    for (let i = 1; i <= rate * 5; i++) {
      const elapsed = (jitter ? (i % 31 === 0 ? 1.75 : .7 + noise() * .6) : 1) / rate
      now += elapsed
      acc += elapsed
      const steps = frameSteps(elapsed * hz, acc * hz)
      acc -= steps / hz
      w.tick += steps
      for (const p of w.players) p.d += steps
      const view = present(w, acc * hz)
      assert.equal(view.players[0], camera)
      const chase = chaseMotion(camera, history, view.tick)
      near(chase.tick, 120 + now * hz)
      near(camera.d - previous, elapsed * hz)
      near(view.players[1].d - camera.d, 20)
      previous = camera.d
    }
  }
})

test('the view follows observed network correction, gesture and flight clocks without writing back', () => {
  const w = race()
  const p = w.players[0]
  const present = createInterpolation()
  present(w, 0)
  w.tick++
  Object.assign(p, {
    d: p.d + .25, x: p.x + .02, steer: .2, jump: 26, air: 39, boost: 7,
    pitch: .02, pitchRate: 1.2, landing: w.tick, contact: w.tick, item: 3,
  })
  w.ball = { d: 99, y: .1, x: 0, vx: .6, vy: -36, v: 30, spin: 6, hits: 0, born: w.tick - 1 }
  const snapshot = structuredClone(w)
  const old = present(w, -.4)
  near(old.players[0].d, p.d - .1)
  assert.equal(old.players[0].contact, 0)
  assert.equal(old.players[0].landing, 0)
  const view = present(w, .4)
  const car = view.players[0]
  near(car.d, p.d + .1)
  near(car.x, p.x + .008)
  near(car.steer, .28)
  near(car.pitch, .028)
  near(car.jump, 25.6)
  near(car.boost, 6.6)
  assert.equal(car.contact, w.tick)
  assert.equal(car.landing, w.tick)
  assert.equal(car.item, 3)
  near(view.ball.d, 99.2)
  near(view.ball.x, .004)
  assert.equal(view.ball.y, 0)
  assert.deepEqual(w, snapshot)
})

test('a same-tick steering correction preserves the measured stride on both axes', () => {
  const w = race()
  const p = w.players[0]
  const present = createInterpolation()
  present(w, 0)
  w.tick++
  Object.assign(p, { d: p.d + .74, x: p.x + .025, steer: .21746 })
  const car = present(w, .2).players[0]
  const { d, x } = car
  // Reconciling a rounded input can change the wheel angle between
  // refreshes without a physics step. Subtracting offsets adds roundoff.
  p.steer = .217
  present(w, .45)
  near(car.d - d, .25 * .74)
  near(car.x - x, .25 * .025)
  assert.equal(car.steer, p.steer)
  p.d += 1e-12
  p.x -= 1e-15
  present(w, .6)
  near(car.d - d, .4 * .74)
  near(car.x - x, .4 * .025)
  // A real correction on the same tick still cuts to its new location.
  p.d -= 3
  present(w, .7)
  assert.equal(car.d, p.d)
  assert.equal(car.x, p.x)
})

test('a one-tick network lead adjustment cannot interrupt a moving subframe', () => {
  for (const shift of [-1, 1]) {
    const w = race()
    const p = w.players[0]
    const present = createInterpolation()
    present(w, 0)
    w.tick++
    p.d++
    const car = present(w, -.2).players[0]
    near(car.d, p.d - .2)
    w.tick += shift
    present(w, .2)
    near(car.d, p.d + .2)
    present(w, .45)
    near(car.d, p.d + .45)
    // An actual stop on a new step clears the old stride.
    w.tick++
    p.v = 0
    present(w, .5)
    assert.equal(car.d, p.d)
  }
})

test('stalls, gaps, forks, rescue and camera cuts never become artificial speed', () => {
  const w = race()
  const p = w.players[0]
  const present = createInterpolation()
  w.track.forks = [{ start: 23, end: 100, kind: 0 }]
  w.track.gaps = [{ start: 111, end: 141 }]
  p.d = 22.8
  const car = present(w, .25).players[0]
  const first = car.d
  present(w, .6)
  assert.ok(car.d > first && car.d < 23)
  w.tick++
  Object.assign(p, { route: express, d: 23.8, x: .8 })
  present(w, -.5)
  assert.equal(car.x, p.x)
  assert.ok(car.d >= 23 && car.d < p.d)
  w.tick++
  Object.assign(p, { route: 0, d: 109.8 })
  present(w, .4)
  assert.equal(car.d, p.d)
  w.tick++
  p.d++
  present(w, .2)
  const lip = car.d
  present(w, .6)
  assert.ok(car.d > lip && car.d < 111)
  w.tick++
  Object.assign(p, { d: 122, rescue: rescueTicks, v: 0 })
  present(w, -.4)
  assert.equal(car.rescue, rescueTicks)
  w.tick += rescueTicks - reformTick
  Object.assign(p, { d: 144, rescue: reformTick, x: 0 })
  present(w, -.4)
  assert.equal(car.rescue, reformTick)
  assert.equal(car.d, 144)
  w.tick++
  Object.assign(p, { d: 145, rescue: 0, v: 60 })
  present(w, .4)
  assert.equal(car.d, 145)
  w.tick++
  p.d++
  present(w, .5, true)
  assert.equal(car.d, 146)
  w.tick++
  p.d++
  present(w, .3)
  present(w, -.4, true)
  near(car.d, 147.3)
  w.tick = 1
  p.d = 0
  present(w, .5)
  assert.equal(car.d, 0)
  for (const phase of [undefined, NaN, Infinity, 25]) {
    const view = present(w, phase)
    assert.equal(view.tick, w.tick)
    assert.equal(car.d, p.d)
  }
  const other = race()
  assert.notEqual(present(other, 0).players[0], car)
})

test('film and race results are unchanged by live subframes for both seats', () => {
  const w = race()
  for (const p of w.players) p.d += w.end - 200
  const present = createInterpolation()
  const control = structuredClone(w)
  const film = cameraRoll(w, [0, 1])
  const reference = cameraRoll(control, [0, 1])
  for (let n = 0; n < 300 && !w.done; n++) {
    const inputs = [{ gas: 1, steer: Math.sin(n / 25) * .3 }, { gas: 1 }]
    step(w, inputs)
    step(control, inputs)
    film.capture()
    reference.capture()
    present(w, -.35)
    present(w, .15)
  }
  assert.ok(w.done)
  assert.deepEqual(w, control)
  const clips = film.cut()
  assert.equal(clips.length, 2)
  assert.deepEqual(clips, reference.cut())
})
