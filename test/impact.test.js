import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, idle, step } from '../public/game.js'
import { hz, roadHalfWidth } from '../public/chassis.js'
import { snapshot, restore } from '../public/protocol.js'
import { water } from '../public/branches.js'
import { contacts } from '../public/contact.js'
import {
  damage, damageKart, driveImpact, mutation, mutationCue, mutationScale, mutationStrength, repairKart,
} from '../public/impact.js'

function race(options = {}) {
  const w = createGame(21, { format: 'chaos', circuit: 0, racers: 4, ...options }, [{}, {}, {}, {}])
  w.tick = hz
  for (const p of w.players) Object.assign(p, { v: 45, x: 0, d: 20 + 8 * p.id })
  return w
}

// Seek through the same public clock as the renderer. No seed or track
// in these tests has to produce an effect at a hard-coded instant.
function starts(seed, events) {
  const w = { living: [], seed, events }
  const result = []
  let active = false
  for (w.tick = 0; w.tick < 400 * hz && result.length < 10; w.tick++) {
    const form = mutation(w)
    if (!active && form) result.push({ kind: form.kind, tick: w.tick })
    active = !!form
  }
  return result
}
const times = Object.fromEntries(starts(21).slice(0, 5).map(({ kind, tick }) => [kind, tick]))

test('a seeded rotation warns before every mutation, eases in both directions and leaves a rest', () => {
  const forms = ['amphibious', 'giant', 'magnetic', 'tiny', 'weightless']
  for (const [events, rest] of [['rapid', 9], [undefined, 18], ['rare', 32]]) {
    const w = { living: [], seed: 5, events }
    const sequence = starts(w.seed, events)
    assert.deepEqual(sequence, starts(w.seed, events))
    assert.notDeepEqual(sequence, starts(w.seed + 1, events))
    assert.deepEqual(sequence.slice(0, 5).map(e => e.kind).sort(), forms)
    assert.deepEqual(sequence.slice(5).map(e => e.kind).sort(), forms)
    let last
    for (const { kind, tick } of sequence) {
      if (last) {
        assert.notEqual(kind, last.kind)
        assert.ok(tick - last.tick >= (rest + 6) * hz)
      }
      last = { kind, tick }
      w.tick = tick - 3 * hz - 1
      assert.equal(mutationCue(w), undefined)
      w.tick++
      assert.deepEqual(mutationCue(w), { kind, warning: true, seconds: 3 })
      assert.equal(mutation(w), undefined)
      w.tick = tick
      assert.deepEqual(mutationCue(w), { kind, warning: false, seconds: 6 })
      assert.equal(mutationStrength(w), 0)
      w.tick += 0.2 * hz
      assert.equal(mutationStrength(w), 0.5)
      w.tick += hz
      assert.equal(mutationStrength(w), 1)
      w.tick = tick + 6 * hz - 0.5
      assert.equal(mutationCue(w).seconds, 1)
      assert.ok(mutationStrength(w) > 0 && mutationStrength(w) < 0.01)
      w.tick += 0.5
      assert.equal(mutation(w), undefined)
      assert.equal(mutationCue(w), undefined)
      assert.equal(mutationScale(w), 1)
    }
  }
})

test('old circuits keep classic handling, hosts can disable mutations and disable damage independently', () => {
  const scenarios = [
    [{ format: undefined }, undefined, undefined],
    [{ events: 'off' }, undefined, 'panel'],
    [{ variety: 'speed' }, undefined, 'panel'],
    [{ perils: 'off' }, 'giant', undefined],
  ]
  for (const [options, form, part] of scenarios) {
    const w = race(options)
    const p = w.players[0]
    w.tick = times.giant + hz
    damageKart(w, p)
    assert.equal(damage(w, p), part)
    assert.equal(mutation(w)?.kind, form)
  }
})

test('every form applies the same forces to a bot and a player with matching controls', () => {
  const w = race()
  const p = w.players[0]
  for (const [kind, tick] of Object.entries(times)) {
    w.tick = tick + (kind === 'weightless' ? 0 : hz)
    const move = bot => ({
      p: { ...p, bot, x: 0.86, terrain: 0 },
      input: { ...idle, steer: 0.6, gas: 1 },
    })
    const player = move(false)
    const cpu = move(true)
    driveImpact(w, player)
    driveImpact(w, cpu)
    cpu.p.bot = false
    assert.deepEqual(cpu, player, kind)
    assert.notDeepEqual(player, move(false), kind)
  }
})

test('body size affects contact and steering, with local scale applied to each bumper', () => {
  const w = race()
  const [a, b] = w.players
  a.d = b.d
  a.v = b.v = 0
  function width(kind, gap) {
    w.tick = times[kind] + hz
    a.x = -gap / (2 * roadHalfWidth)
    b.x = -a.x
    const moves = [a, b].map(p => ({ p, x: p.x, distance: 0, stride: 1 / hz }))
    contacts(moves, w.tick, 100, w.end, w)
    return (moves[1].x - moves[0].x) * roadHalfWidth
  }
  assert.ok(width('giant', 3.4) > 4)
  assert.ok(Math.abs(width('tiny', 2.6) - 2.6) < 1e-8)
  w.track.world = 'nested'
  w.track.house = [{ start: 0, end: 100, from: 0.54, scale: 0.54 }]
  assert.ok(width('giant', 2) > 2)
  assert.ok(Math.abs(width('giant', 2.6) - 2.6) < 1e-8)
  assert.equal(mutationScale(w, a), mutationScale(w) * 0.54)

  const steer = kind => {
    const world = race()
    if (kind) world.tick = times[kind] + hz
    step(world, [Object.freeze({ gas: 1, steer: 1 })])
    return world.players[0].steer
  }
  const normal = steer()
  assert.ok(steer('giant') < normal)
  assert.ok(steer('tiny') > normal)
})

test('magnetic karts attract distant boxes and repel the rails without cancelling a held magnet', () => {
  const w = race()
  const [a, b, c] = w.players
  w.tick = times.magnetic + hz
  w.track.objects = [{ type: 'box', d: a.d + 0.2, x: 0.93 }]
  b.magnet = 2 * hz
  c.x = 0.95
  step(w, [])
  assert.ok(a.item)
  assert.equal(b.magnet, 2 * hz - 1)
  assert.ok(c.steer < 0)
  w.tick = times.magnetic + 6 * hz - 1
  step(w, [])
  assert.equal(a.magnet, 0)
  assert.ok(b.magnet > 0)
})

test('weightless hops permit tricks and preserve an existing flight, amphibious thrust respects braking', () => {
  const w = race()
  const [a, b, c, d] = w.players
  b.jump = b.air = 12
  c.stun = 3
  d.v = 5
  w.tick = times.weightless - 1
  step(w, [])
  assert.ok(a.jump > hz && a.trick)
  assert.equal(b.jump, 11)
  assert.equal(c.jump, 0)
  assert.equal(d.jump, 0)
  w.tick++
  Object.assign(d, { v: 33, slide: 0.97 })
  driveImpact(w, { p: d, input: { ...idle } })
  assert.ok(d.jump > hz)

  w.tick = times.amphibious + hz
  for (const brake of [true, false]) {
    const p = { ...a, route: water, jump: 0, boost: 0 }
    driveImpact(w, { p, input: { ...idle, gas: 1, brake } })
    assert.equal(p.boost > 0, !brake)
  }
  const input = { ...idle, steer: 0.5 }
  driveImpact(w, { p: { ...a, slide: 1, jump: 0, steer: -0.4 }, input })
  assert.ok(input.steer > 0.5 && input.steer <= 1)
})

test('a rail hit bends the struck wheel, a graze and a shield leave the steering intact', () => {
  const w = race()
  for (const p of w.players) {
    const side = p.id % 2 ? 1 : -1
    p.x = side * 0.9999
    p.lateral = side * (p.id === 2 ? 0.14 : 1.6)
    if (p.id === 3) p.shield = 4
  }
  step(w, [])
  assert.deepEqual(w.players.map(p => damage(w, p)), ['left', 'right', undefined, undefined])
  const [a, b] = w.players
  a.rescue = 1
  step(w, [])
  assert.equal(damage(w, a), undefined)
  assert.equal(damage(w, b), 'right')
})

test('a shock loosens a panel only on exposed seats, pads and real boxes repair it on contact', () => {
  const w = race()
  const [a, b, c, d] = w.players
  b.item = 3
  d.shield = 3
  step(w, [idle, { use: true }])
  assert.deepEqual(w.players.map(p => damage(w, p)), ['panel', undefined, 'panel', undefined])
  w.track.objects = [{ type: 'boost', x: 0, d: a.d + 0.1 }, { type: 'box', x: 0, d: c.d + 0.1 }]
  step(w, [])
  assert.ok(a.boost && c.item)
  assert.ok(w.players.every(p => !damage(w, p)))
})

test('damage pulls or slows equally for AI and humans and never consumes full opposite lock', () => {
  const w = race()
  for (const [i, part] of ['left', 'right', 'panel'].entries()) {
    const p = w.players[i]
    damageKart(w, p, part)
    const effect = (bot, steer = 0) => {
      const input = { ...idle, gas: 1, brake: true, steer }
      driveImpact(w, { p: { ...p, bot }, input })
      return input
    }
    const human = effect(false)
    assert.deepEqual(effect(true), human)
    assert.equal(human.brake, true)
    if (part === 'panel') assert.ok(human.gas > 0.8 && human.gas < 1)
    else {
      const side = part === 'left' ? -1 : 1
      assert.ok(human.steer * side > 0)
      assert.equal(effect(false, -side).steer, -side)
    }
  }
})

test('reconnect preserves mutation timing, unrefreshable damage and the safe interval after a repair', () => {
  const w = race(), client = race()
  w.tick = times.tiny + hz
  const [a, b] = w.players
  damageKart(w, a, 'left')
  damageKart(w, b)
  const saved = snapshot(w)
  repairKart(w, b)
  restore(client, saved)
  assert.equal(mutationScale(client), mutationScale(w))
  assert.equal(damage(client, client.players[1]), 'panel')
  restore(client, snapshot(w))
  const [left, repaired] = client.players
  assert.equal(damage(client, repaired), undefined)
  client.tick += 2 * hz - 1
  damageKart(client, repaired, 'right')
  assert.equal(damage(client, repaired), undefined)
  client.tick++
  damageKart(client, repaired, 'right')
  assert.equal(damage(client, repaired), 'right')
  client.tick = saved.tick + 8 * hz - 1
  damageKart(client, left)
  assert.equal(damage(client, left), 'left')
  client.tick++
  damageKart(client, left)
  assert.equal(damage(client, left), undefined)
  client.tick += 2 * hz
  damageKart(client, left)
  assert.equal(damage(client, left), 'panel')
  client.tick += 10 * hz
  for (const p of client.players) driveImpact(client, { p, input: { ...idle } })
  assert.equal(snapshot(client).living, undefined)
})
