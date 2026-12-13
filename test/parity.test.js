import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, idle, step } from '../public/game.js'
import { hz, nearby } from '../public/track.js'
import { scatter } from '../public/challenges.js'
import { use, mirrorPilot } from './race-fixture.js'

// Cross one live object or patch, then replay the same controls in a human seat.
// Keep the same driver, vehicle and seat so the item draw is identical too.
function race({ event = -1, type, terrain = -1, human, kart, ballHits, bend = 0 } = {}) {
  const w = createGame(17, { circuit: Math.max(0, terrain), level: 2 }, [{}])
  w.players.length = 2
  w.tick = hz - 1
  w.pace = 1000
  const [a, p] = w.players
  Object.assign(a, human)
  Object.assign(p, { d: 88.7, x: 0, v: 49, car: 0, skin: 0, style: 0 })
  const t = w.track
  t.perils = []
  t.height.fill(0)
  t.bend.fill(bend)
  t.zones = terrain < 0 ? [] : [{ d: 50, end: 140, side: 1 }]
  t.schedule = event < 0 ? [] : [{ type: event, start: event === 1 ? 0 : hz, end: 2 * hz }]
  if (ballHits !== undefined) {
    w.nextBall = p.d
    scatter(w)
    Object.assign(w.ball, { x: p.x, d: p.d, y: 0.2, hits: ballHits })
  }
  t.objects = type ? [{ type, x: 0, d: 89 }] : []
  // Use the actual position of a moving rock or slalom gate at impact.
  nearby({ ...w, tick: hz, event }, p.d, 1, (o) => (p.x = o.x))
  Object.assign(p, kart)
  p.line = p.x

  const { replay, advance } = mirrorPilot(w, p, [use])
  advance(event)
  assert.deepEqual(a, replay.players[0])
  assert.deepEqual(w.traps, replay.traps)
  assert.deepEqual(w.ball, replay.ball)
  return w
}
const cross = (scenario) => race(scenario).players[1]

test('obstacles and human attacks slow, stun and cancel computer boosts', () => {
  const wave = { human: { item: 3, d: 70 } }
  const gum = { human: { item: 4, d: 92, x: 0 } }
  for (const danger of [{ type: 'cone' }, { type: 'rock' }, { event: 1 }, gum, wave]) {
    const p = cross({ ...danger, kart: { boost: 40, charge: 0.6 } })
    assert.equal(p.fx, 'hit')
    assert.ok(p.v < 30 && p.stun > 0 && !p.boost && !p.charge)
  }
  // An unactivated shield offers no protection during the reaction delay.
  const attack = { item: 3, d: 97 }
  const late = cross({ human: attack, kart: { item: 2, activeSince: hz - 1 } })
  assert.ok(late.stun && late.item === 2)
  const guarded = cross({ human: attack, kart: { item: 2 } })
  assert.equal(guarded.fx, 'guard')
  assert.equal(guarded.item + guarded.shield + guarded.stun, 0)
  assert.equal(cross({ ...gum, kart: { jump: 20, air: 47 } }).stun, 0)
  const standard = cross(wave)
  const tough = cross({ ...wave, kart: { car: 2, skin: 2 } })
  assert.ok(tough.v > standard.v && tough.stun < standard.stun)
})

test('computers spend their held items to get the same benefits and affect other racers', () => {
  function use(item) {
    const w = race({ kart: { item }, human: { d: 100 }, bend: item === 4 ? 0.7 : 0 })
    const [target, driver] = w.players
    assert.equal(driver.item, 0)
    return { driver, target, traps: w.traps }
  }
  assert.ok(use(1).driver.boost)
  assert.ok(use(2).driver.shield)
  assert.ok(use(3).target.stun)
  const gum = use(4)
  assert.equal(gum.traps[0].type, 'gum')
  assert.equal(gum.traps[0].owner, gum.driver.id)
  assert.ok(use(5).driver.jump)
  const star = use(6).driver
  assert.ok(star.shield && star.boost)
})

test('computers collect track rewards and receive every surprise event', () => {
  const box = cross({ type: 'box' })
  assert.ok(box.item && box.boxD === 89)
  assert.ok(cross({ event: 3 }).item)
  assert.ok(cross({ event: 4 }).v > cross().v)
  const leader = { d: 120, x: 0 }
  const draft = { human: leader, kart: { draft: 21 } }
  assert.equal(cross(draft).boost, 0)
  assert.ok(cross({ ...draft, event: 6 }).boost > 0)
  const pad = cross({ type: 'boost' })
  assert.ok(pad.boost && cross({ type: 'portal' }).boost > pad.boost)
  assert.ok(cross({ event: 0 }).boost)
  for (const star of [cross({ event: 5 }), cross({ type: 'star' })]) assert.ok(star.shield && star.boost)
  const ramp = cross({ type: 'ramp' })
  assert.ok(ramp.jump && ramp.boost)
  assert.equal(cross({ type: 'geyser' }).jump, ramp.jump)
  assert.equal(cross({ type: 'cone', event: 7 }).jump, ramp.jump)
  assert.ok(cross({ type: 'ramp', event: 2 }).jump > ramp.jump)
  const first = cross({ ballHits: 0 })
  const last = cross({ ballHits: 2 })
  assert.equal(first.fx, 'volley')
  assert.equal(last.fx, 'burst')
  assert.ok(last.boost > first.boost && first.boost > 0)
})

test('terrain, walls and kart contact change computer motion', () => {
  const kart = { x: 0.65 }
  const dry = cross({ kart })
  for (const terrain of [0, 1]) assert.ok(cross({ terrain, kart }).v < dry.v)
  assert.ok(cross({ terrain: 0, kart: { ...kart, terrain: 0 } }).boost)
  const turn = { ...kart, boost: 50, steer: 1 }
  const ice = cross({ terrain: 2, kart: turn })
  const road = cross({ kart: turn })
  assert.ok(ice.boost > road.boost && ice.lateral < road.lateral)
  const wall = cross({ kart: { x: 0.999, lateral: 1 } })
  assert.ok(wall.fx === 'bump' && wall.v < dry.v && wall.lateral < 0)
  const crash = cross({ human: { x: 0, d: 90.5, v: 25 } })
  assert.ok(crash.contact === hz && crash.v < dry.v)
})

test('restoring a room forgets prior attacks, seats, object sweeps and weather samples', () => {
  const original = createGame(73, { racers: 12, laps: 5, level: 2 }, [{}, {}, {}])
  original.tick = 5 * hz
  const players = original.players
  Object.assign(players[0], { d: 87, v: 48, x: 0 })
  Object.assign(players[1], { d: 91, v: 42, x: 0, item: 3 })
  Object.assign(players[2], { d: 98, v: 42, x: 0, item: 8 })
  const w = structuredClone(original)
  for (const p of w.players) {
    p.d += 4 * w.track.length
    p.bot = p.id >= 6
  }
  step(w, players.map(() => ({ gas: 1, use: true })))
  assert.ok(w.players[0].stun || w.players[0].storm)

  Object.assign(w, structuredClone(original))
  w.players[3].rescue = original.players[3].rescue = 1
  for (let tick = 0; tick < hz; tick++) {
    const inputs = [{ gas: 1 }, { gas: 0.7, brake: 0.25 }, idle]
    step(w, inputs)
    step(original, inputs)
  }
  assert.deepEqual(w.players, original.players)
  assert.deepEqual(w.traps, original.traps)
  assert.equal(w.done, original.done)
})
