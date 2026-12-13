import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, step, idle } from '../public/game.js'
import { planLine } from '../public/pilot.js'
import { cutBridge, cutRamp, express, scenic } from '../public/branches.js'
import { hz, maxLaps, maxRacers } from '../public/track.js'

function setup() {
  const w = createGame(31, { circuit: 0, level: 1, laps: maxLaps }, [{}])
  w.players.length = 2
  w.tick = 1
  w.nextBall = Infinity
  w.track.schedule = []
  const [rival, p] = w.players
  Object.assign(p, { x: 0, v: 50, skin: 0, car: 0, style: 0 })
  return { w, p, rival }
}

test('pilots use the posted fork, driving traits and only the traffic visible at the entrance', () => {
  const { w, p, rival } = setup()
  const fork = w.track.forks.find(f => !cutBridge(f) && !cutRamp(f))
  const side = fork.side
  w.track.bend.fill(0)
  w.track.objects = w.track.zones = w.track.weather = w.track.perils = []
  p.d = fork.start - 52
  const pick = (range = 80) => Math.sign(planLine(w, p, { range, wind: 0 })) * side
  p.skin = 2
  assert.equal(pick(), 1)
  p.skin = 4
  assert.equal(pick(), -1)
  p.skin = 0
  Object.assign(rival, { d: fork.start + 4, route: scenic, v: 55 })
  assert.equal(pick(), 1)
  assert.equal(pick(54), -1)
  rival.route = express
  assert.equal(pick(), -1)
  rival.route = scenic
  rival.rescue = 12
  assert.equal(pick(), -1)
  rival.rescue = 0
  rival.d = fork.start + 24
  assert.equal(pick(), -1)

  // A last-second change in stock cannot make a safe crossover possible.
  Object.assign(p, { d: fork.start - 6, x: -0.45 * side, style: 1, shield: 150, item: 2 })
  assert.equal(pick(), -1)
})

test('short flights take the pad lane, fast karts and long jumpers clear the springboard gate', () => {
  for (const [pace, skin, jump] of [[300, 0, false], [600, 0, false], [600, 1, true], [900, 0, true]]) {
    const { w, p } = setup()
    const f = w.track.forks.find(f => f.shape === 2)
    w.pace = pace
    w.level = 2
    Object.assign(p, { d: f.start - 5, x: 0.5 * f.side, skin })
    const effects = new Set()
    while (p.d < f.end && w.tick < 15 * hz) {
      step(w, [idle])
      if (p.d >= f.start && p.d < f.end) assert.equal(p.route, express)
      if (w.tick === p.stamp) effects.add(p.fx)
      assert.ok(!p.stun && !p.rescue)
    }
    assert.ok(p.d >= f.end && !p.route)
    assert.equal(effects.has('jump'), jump)
    if (!jump) assert.ok(effects.has('turbo'))
  }
})

test('a full field splits across the available roads on all five layouts', () => {
  const base = createGame(345, { circuit: 0, level: 2, power: 2, laps: maxLaps, racers: maxRacers }, [{}])
  base.tick = 1
  base.nextBall = Infinity
  base.track.schedule = []
  for (const [lap, f] of base.track.forks.entries()) {
    const w = structuredClone(base)
    const drivers = w.players.slice(1)
    for (const p of drivers) {
      p.d += f.start - 80
      p.v = 60
    }
    while (drivers.some(p => !p.route) && w.tick < 4 * hz) step(w, [idle])
    assert.deepEqual(new Set(drivers.map(p => p.route)), new Set([express, scenic]), 'lap ' + lap)
  }
})
