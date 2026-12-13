import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effects, itemRoad, stack } from './item-fixture.js'
import { cutRamp, express, routeLength } from '../public/branches.js'
import { cleanInput, createGame, step } from '../public/game.js'
import { dizzyTicks, tossTicks } from '../public/fizz.js'
import { planLine } from '../public/pilot.js'
import { bonusReady, hz, items, magnetReach, maxLaps, rampTicks, tournis, traits } from '../public/track.js'
import { gas, mirrorPilot, run, use } from './race-fixture.js'

// Keep both drivers on the same empty stretch, before the first sample
// of human pace. Only the controller changes between the two races.
const road = itemRoad()
road.tick = 2 * hz
road.pace = 1000
for (const p of road.players) Object.assign(p, { d: 100 + p.id * 18, v: 48, x: 0, style: 0 })

// mirrorPilot compares the pilot after every step. Also check the other
// driver and the traps, including the ticks after the item leaves the slot.
function replaySeat(w, pilot, inputs) {
  pilot.bot = true
  const rival = w.players[1 - pilot.id]
  const { replay, advance } = mirrorPilot(w, pilot, inputs)
  return () => {
    const ready = bonusReady(pilot)
    const input = advance()
    if (input.use) assert.ok(ready)
    assert.deepEqual(input, cleanInput(input))
    assert.deepEqual(rival, replay.players[rival.id])
    assert.deepEqual(w.traps, replay.traps)
    return input.use
  }
}

// The first eligible tick after a pickup at full pace, by difficulty.
const reaction = [109, 40, 12]
function trial(item, level, receiving) {
  const { fx, self, rival, trap } = effects[item]
  const w = structuredClone(road)
  w.level = level
  const [source, target] = w.players
  source.item = item
  if (trap) {
    w.track.bend.fill(.65)
    target.d = source.d - 5
  } else if (fx === 'trail') target.d = source.d - 12

  if (!receiving) Object.assign(source, { reserve: item, spare: 1, activeSince: w.tick + 2 - reaction[level] })
  const advance = replaySeat(w, receiving ? target : source, [receiving ? use : gas, gas])
  assert.equal(advance(), false)
  if (receiving) assert.equal(source.item, 0)
  else {
    assert.deepEqual(stack(source), [item, item, 1])
    assert.equal(advance(), true)
    assert.deepEqual([...stack(source), source.activeSince], [item, 1, 0, w.tick])
  }
  assert.equal(source.fx, fx)
  if (trap) {
    assert.ok(w.traps.length && w.traps.every(o => o.owner === source.id && o.type === fx))
    assert.equal(target[rival], 0)
  }
  if (item === tournis) {
    assert.equal(source.target, target.id + 1)
    for (let left = tossTicks; left; left--) {
      assert.equal(source.lob, left)
      assert.equal(target.dizzy, 0)
      assert.equal(bonusReady(source), false)
      assert.equal(advance(), false)
    }
    assert.equal(target.dizzy, dizzyTicks(target))
    assert.equal(bonusReady(source), !receiving)
  }
  for (let n = 0; n < 6; n++) assert.equal(advance(), false)
  if (self) assert.ok(source[self] > 0)
  if (fx === 'star' || fx === 'trail') assert.ok(source.boost)
  if (rival) {
    assert.ok(target[rival] > 0)
    if (rival !== 'boost') assert.equal(source[rival], 0)
  }
}

for (const [item, name] of items.entries()) if (item) {
  test(`${name} gives the same result under human controls at every pilot level`, () => {
    for (const level of traits.level.keys()) {
      trial(item, level, false)
      if (effects[item].rival) trial(item, level, true)
    }
  })
}

test('a stunned pilot waits, attracts one double box and spends each turbo once', () => {
  const w = structuredClone(road)
  Object.assign(w, { tick: hz / 2, level: 2, boxes: 'double', gear: 'turbo' })
  const p = w.players[0]
  Object.assign(p, { item: 7, stun: 2 })
  w.track.objects = [{ type: 'box', d: 108, x: .85 }]
  const advance = replaySeat(w, p, [gas, gas])
  for (let n = 0; n < 2; n++) {
    assert.equal(bonusReady(p), false)
    assert.equal(advance(), false)
  }
  assert.equal(advance(), true)
  assert.ok(p.magnet && p.boxD === 108)
  assert.deepEqual([p.item, p.reserve, p.spare, p.activeSince], [1, 1, 0, w.tick])
  for (let n = 1; n < reaction[w.level]; n++) assert.equal(advance(), false)
  assert.equal(advance(), true)
  assert.deepEqual([p.item, p.reserve, p.activeSince], [1, 0, w.tick])
  for (let n = 0; n < 2 * hz && p.item; n++) {
    const boost = p.boost
    const used = advance()
    assert.equal(used, !p.item)
    if (used) assert.ok(p.boost > boost)
  }
  assert.equal(bonusReady(p), false)
  assert.equal(p.item + p.reserve + p.spare + p.activeSince, 0)
  assert.equal(advance(), false)
})

test('swapping the drivers who lay gum and frost cannot steer the following pilot', () => {
  const base = itemRoad(73, 3)
  base.tick = 302
  for (const p of base.players) Object.assign(p, { v: 49, style: 0, x: 0 })
  function approach(slot, item, shield) {
    const w = structuredClone(base)
    const p = w.players[2]
    Object.assign(p, { bot: true, d: 96.5, item, shield })
    Object.assign(w.players[slot], { d: 118.14, item: 4 })
    Object.assign(w.players[1 - slot], { d: 123.28, item: 10, x: .12 })
    step(w, [use, use])
    step(w, [gas, gas])
    return p
  }
  // One more tick clears the gum and leaves only the frost to dodge.
  for (const shield of [23, 24]) for (const item of items.keys()) {
    const p = approach(0, item, shield)
    assert.deepEqual(approach(1, item, shield), p, items[item])
    if (!item) assert.equal(Math.sign(p.steer), shield === 23 ? 1 : -1)
  }
})

test('a shared turn still times each hazard and pickup at its own distance', () => {
  const w = itemRoad(73, 1), p = w.players[0]
  Object.assign(p, { d: 96.5, x: 0, v: 49, style: 0 })
  const expiry = p.d + p.v * 22 / hz
  const early = { type: 'gum', x: 0, d: expiry - .07 }
  const late = { type: 'frost', x: .12, d: expiry + .07 }
  for (const timer of ['shield', 'jump']) {
    p[timer] = 23
    w.traps = [early]
    assert.equal(planLine(w, p), 0)
    w.traps = [late]
    const avoid = planLine(w, p)
    assert.ok(avoid < 0)
    for (const traps of [[early, late], [late, early]]) {
      w.traps = traps
      assert.equal(planLine(w, p), avoid)
    }
    p[timer] = 0
  }
  w.traps = []
  p.magnet = 23
  w.track.objects = [
    { type: 'box', x: 0, d: early.d + magnetReach },
    { type: 'box', x: .44, d: late.d + magnetReach },
  ]
  assert.ok(planLine(w, p) > 0)
})

test('gum halfway between frost patches cannot merge two turns by arriving first', () => {
  const w = itemRoad(73, 1), p = w.players[0]
  Object.assign(p, { d: 100, x: 0, v: 49, style: 0 })
  const gum = { type: 'gum', d: 120.5, x: -.22 }
  const frost = [123, 118, 113].map(d => ({ type: 'frost', d, x: .22 }))
  w.traps = [gum, ...frost]
  const line = planLine(w, p)
  w.traps = [...frost, gum]
  assert.equal(planLine(w, p), line)
})

test('the planner counts the tick of contact against shields, jumps and magnets', () => {
  const base = itemRoad(73, 1)
  for (const timer of ['shield', 'jump', 'magnet']) for (const ticks of [22, 23]) {
    const w = structuredClone(base), p = w.players[0]
    Object.assign(p, { d: 96.5, x: 0, v: 49, style: 0, [timer]: ticks })
    if (p.jump) p.air = rampTicks
    const crossing = p.d + 22 * p.v / hz - .07
    w.track.objects = [p.magnet
      ? { type: 'box', x: .63, d: crossing + magnetReach }
      : { type: 'gum', x: 0, d: crossing }]
    const covered = ticks > 22
    assert.equal(planLine(w, p) === 0, covered)
    // Continue straight to check the forecast against the real sweep.
    run(w, 21)
    assert.ok(p.d < crossing && !p.pickup && !p.stun)
    run(w)
    assert.ok(p.d >= crossing)
    assert.equal(timer === 'magnet' ? p.pickup === w.tick : !p.stun, covered)
  }
})

test('a shield must last until the cone gate to protect a short springboard jump', () => {
  const w = createGame(31, { circuit: 0, laps: maxLaps, level: 2 }, [{}])
  w.players.length = 1
  const p = w.players[0], fork = w.track.forks.find(cutRamp)
  const rows = w.track.objects.filter(o => o.route === express && o.d > fork.start && o.d < fork.end)
  const ramp = rows.find(o => o.type === 'ramp')
  const gate = rows.find(o => o.type === 'cone' && o.d > ramp.d)
  Object.assign(p, { d: ramp.d - 10, x: 0, v: 32, style: 0, route: express })
  const avoid = planLine(w, p)
  p.shield = Math.ceil(routeLength(fork, express, p.d, gate.d) * hz / p.v)
  assert.equal(planLine(w, p), avoid)
  p.shield++
  assert.notEqual(planLine(w, p), avoid)
})
