import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, rules, step } from '../public/game.js'
import { circuits, curve, driftThreshold, hz, powerScale, topSpeed } from '../public/track.js'
import { run } from './race-fixture.js'

function road(power, circuit = 0, car = 0) {
  const w = createGame(49, { power, circuit, laps: 1 }, [{ car, skin: 1 }])
  w.tick = 0
  w.players.length = 1
  w.players[0].x = 0
  w.track.objects = w.track.zones = w.track.schedule = w.track.weather = w.track.perils = w.track.voyages = w.track.forks = w.track.tunnels = w.track.gaps = []
  return w
}

function drive(w, frames = 1, steer = 0, drift = false) {
  return run(w, frames, { gas: 1, steer, drift })
}

test('all karts accelerate harder and race the same distance in higher power classes', () => {
  for (const power of [-1, 3, '2', 0.5, Infinity]) assert.equal(rules({ power }).power, 0)
  for (const [car, speed] of topSpeed.entries()) {
    let launch = 0,
      finish = Infinity
    for (const [power, factor] of [1, 1.25, 1.55].entries()) {
      const w = road(power, 0, car)
      w.track.bend.fill(0)
      w.track.height.fill(0)
      const p = drive(w, hz)
      assert.ok(p.v > launch)
      launch = p.v
      drive(w, 5 * hz)
      assert.equal(p.v, speed * factor)
      while (!w.done) drive(w)
      assert.equal(p.d, w.track.length)
      assert.ok(p.finish > 0 && p.finish < finish)
      finish = p.finish
    }
  }
})

test('adaptive throttle measures driving relative to the shared engine class', () => {
  const results = powerScale.map((factor, power) => {
    const w = road(power)
    w.track.height.fill(0)
    w.track.bend.fill(0)
    const bot = createGame(w.seed, { power }, [{}]).players[1]
    w.players.push(Object.assign(bot, { d: 400, car: 0, x: 0, style: 0 }))
    drive(w, 6 * hz)
    assert.ok(w.pace > 500 && bot.v > 0)
    return [w.pace, bot.v / factor]
  })
  for (const result of results) assert.deepEqual(result, results[0])
})

test('held steering sustains a clean drift through every opening bend and boosts on exit', () => {
  for (const circuit of circuits.keys()) {
    for (const power of powerScale.keys()) {
      for (const car of topSpeed.keys()) {
        const w = road(power, circuit, car)
        const p = w.players[0]
        const bend = () => curve(w.track, p.d)
        while (!w.done && Math.abs(bend()) < 0.18) drive(w)
        const start = p.d,
          steer = Math.sign(bend())
        while (!w.done && steer * bend() > 0.16) {
          drive(w, 1, steer, true)
          assert.ok(Math.abs(p.x) < 0.95)
        }
        assert.ok(p.d - start > 90 && p.charge > 0.9)
        const speed = p.v
        drive(w)
        assert.equal(p.fx, 'drift')
        assert.ok(!p.charge && p.boost > hz)
        assert.ok(drive(w, 20).v > speed)
      }
    }
  }
})

test('stick corrections preserve charge and a second slide can start under boost', () => {
  const w = road(1)
  const p = w.players[0]
  while (!w.done && p.d < 108) drive(w)
  const sign = Math.sign(curve(w.track, p.d))
  const { charge, x } = drive(w, 44, sign * 0.86, true)
  assert.ok(charge >= driftThreshold && p.lateral * sign > 0)
  drive(w, 8, 0, true)
  drive(w, 9, -sign * 0.8, true)
  assert.ok((p.x - x) * sign < -0.1 && p.lateral * sign < 0)
  assert.equal(p.charge, charge)
  drive(w)
  const { boost } = drive(w, 38, sign, true)
  assert.ok(boost > 0 && p.charge >= driftThreshold)
  drive(w)
  assert.ok(p.boost > boost && !p.charge && !p.contact)
})

test('drift alone cannot steer the kart or earn a boost on a straight', () => {
  const w = road(1)
  w.track.bend.fill(0)
  drive(w, hz)
  const p = drive(w, 25, 1, true)
  assert.equal(drive(w).boost, 0)
  w.track.bend.fill(-1)
  drive(w, hz, 0, true)
  assert.ok(p.contact && !p.charge)
})

test('contact between boosted Hyper karts preserves excess speed up to their own limit', () => {
  const w = road(2, 0, 1)
  w.track.bend.fill(0)
  w.track.height.fill(0)
  w.track.schedule = [{ type: 4, start: 0, end: 5 * hz }]
  w.players[0].boost = 5 * hz
  const p = drive(w, 3 * hz)
  const limit = p.v
  const q = { ...p, id: 1, d: p.d + 1.5, v: limit - 10 }
  w.players.push(q)
  step(w, [{ gas: 1 }, { gas: 1 }])
  assert.equal(p.contact, w.tick)
  assert.ok(limit > 120 && limit - 10 < p.v && p.v < q.v && q.v <= limit)
})
