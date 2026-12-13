import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effects, itemRoad } from './item-fixture.js'
import { tossTicks } from '../public/fizz.js'
import { step } from '../public/game.js'
import { items, rampTicks, tournis, trapTicks } from '../public/track.js'
import { gas, use } from './race-fixture.js'

// The front bumper clears the other kart, but a trap placed three metres
// back is crossed on the very tick it is laid. Reuse only the quiet road.
function duels() {
  const base = itemRoad()

  return (lead, chase, incoming = false, timers, duration = 0) => {
    function play(slot) {
      const front = { ...base.players[0], id: slot, x: 0, d: 100, v: 49, item: lead }
      const rear = { ...base.players[1], id: 1 - slot, x: 0, d: 96.5, v: 49, item: chase }
      const world = { ...base, players: slot ? [rear, front] : [front, rear], traps: [] }
      if (incoming) {
        front.reserve = front.item
        front.item = tournis
        step(world, slot ? [gas, use] : [use, gas])
        for (let i = 1; i < tossTicks; i++) step(world, [gas, gas])
        assert.equal(front.lob, 1)
        assert.equal(front.target, rear.id + 1)
      }
      Object.assign(rear, timers)
      step(world, [use, use])
      // Only identifiers and trap insertion order follow the grid.
      // Compare every driver field, including the cue and actual trajectory.
      function read() {
        const drivers = [front, rear].map((p, id) => ({
          ...p, id, target: p.target && 1 + ((p.target - 1) ^ slot),
        }))
        const traps = world.traps.map(o => ({ ...o, owner: o.owner ^ slot })).sort((a, b) => a.owner - b.owner)
        return { drivers, traps }
      }
      return { world, read }
    }
    const normal = play(0)
    const swapped = play(1)
    const name = items[lead] + ' vs ' + (items[chase] || 'unarmed')
    const first = normal.read()
    assert.deepEqual(swapped.read(), first, name)
    for (let i = 0; i < duration; i++) {
      step(normal.world, [gas, gas])
      step(swapped.world, [gas, gas])
      assert.deepEqual(swapped.read(), normal.read(), name + ' + ' + (i + 1))
    }
    if (!duration) return first.drivers
    assert.equal(normal.world.traps.length, 0)
    return normal.read().drivers
  }
}

const attacks = new Map(effects.flatMap((fx, id) =>
  fx?.rival && fx.rival !== 'boost' ? [[id, fx.rival]] : []
))

function checkHit(attack, reply, driver) {
  const guard = effects[reply].self === 'shield'
  const jump = effects[reply].self === 'jump'
  const effect = guard || jump ? null : attacks.get(attack)
  const label = items[attack] + ' vs ' + items[reply]
  for (const name of new Set(attacks.values()))
    assert.equal(!!driver[name], effect === name, label + ' · ' + name)
  assert.equal(!!driver.jump, jump, label)
  assert.equal(driver.shield, 0, label)
  if (guard) assert.ok(driver.immune, label)
  if (effect === 'stun') assert.equal(driver.boost, 0, label)
}

test('every pair of simultaneous items gives both racers the same outcome after a seat swap', () => {
  const duel = duels()
  for (let lead = 1; lead < items.length; lead++) for (let chase = 1; chase < items.length; chase++) {
    const [front, rear] = duel(lead, chase)
    assert.equal(front.item, 0, items[lead])
    assert.equal(rear.item, 0, items[chase])
    if (lead === tournis) assert.equal(front.target, 2)
    if (chase === tournis) assert.equal(rear.target, 1)
    if (attacks.has(lead) && lead !== tournis) checkHit(lead, chase, rear)
    if (attacks.has(chase) && !effects[chase].trap && chase !== tournis) checkHit(chase, lead, front)
  }
})

test('every reply on the tick a bottle lands preserves the shield, jump or hit outcome', () => {
  const duel = duels()
  for (let item = 1; item < items.length; item++) {
    // Sillage awards a simultaneous boost, which must not hide a block in one seat.
    const [front, rear] = duel(12, item, true)
    assert.equal(front.target, 0)
    assert.equal(rear.item, 0)
    checkHit(tournis, item, rear)
    if (item === 2) {
      assert.ok(rear.boost)
      assert.equal(rear.fx, 'guard')
    }
  }
})

test('the last tick of cover or stun expires before simultaneous item resolution in either seat', () => {
  const duel = duels()
  for (const [item, effect] of attacks) {
    const defend = (reply, timers) => duel(item === tournis ? 12 : item, reply, item === tournis, timers)[1]
    for (const ticks of [1, 2]) {
      for (const timers of [{ shield: ticks }, { jump: ticks, air: rampTicks }, { immune: ticks }, { immune: -ticks }])
        assert.equal(!!defend(1, timers)[effect], ticks === 1, items[item] + ' · ' + JSON.stringify(timers))
      const blocked = defend(2, { stun: ticks })
      assert.equal(blocked.item, ticks === 1 ? 0 : 2)
      assert.equal(!!blocked[effect], ticks === 2)
    }
  }
})

test('every item keeps identical steering and physics through recovery and trap expiry', () => {
  const duel = duels()
  for (let item = 1; item < items.length; item++) {
    const { fx, self, rival } = effects[item]
    const [sender, receiver] = duel(item, 0, false, undefined, trapTicks(fx))
    if (self) assert.equal(sender[self], 0, items[item])
    // A new drafting boost can start after the original trail expires.
    if (attacks.has(item)) assert.equal(receiver[rival], 0, items[item])
  }
})

// All six ways to seat the same three physical drivers. Fix the recipient
// for an airborne item and resolve it on the same tick as the other two.
// Target selection is random and has its own distribution tests.
function pack() {
  const base = itemRoad(73, 3)
  const orders = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]]
  const inputs = [use, use, use]
  function play(combo, order, offset) {
    const positions = [100, 105 + offset, 96.5]
    const players = Array(3)
    const drivers = base.players.map((p, i) => {
      const id = order[i]
      const kart = { ...p, id, x: 0, d: positions[i], v: 49, item: combo[i] }
      if (kart.item === tournis) {
        kart.item = 0
        kart.target = order[(i + 1) % 3] + 1
        kart.lob = 1
      }
      players[id] = kart
      return kart
    })
    const w = { ...base, players, traps: [] }
    step(w, inputs)
    for (const [i, p] of drivers.entries()) {
      assert.equal(p.target, 0)
      assert.equal(p.item, 0)
      p.id = i
    }
    return drivers
  }
  return (combo, offset = 0) => {
    const expected = play(combo, orders[0], offset)
    for (let i = 1; i < orders.length; i++)
      assert.deepEqual(play(combo, orders[i], offset), expected, combo.map(k => items[k]).join(' / ') + ' · seats ' + orders[i])
    return expected
  }
}

test('all triples of item effects resolve identically in every grid order', () => {
  const play = pack()
  for (let a = 1; a < items.length; a++)
    for (let b = 1; b < items.length; b++)
      for (let c = 1; c < items.length; c++) play([a, b, c])
})

test('the first trap crossed applies first and an exact tie favors the single hit', () => {
  const play = pack()
  for (const gap of [-.14, 0, .14]) {
    const rear = play([4, 10, 1], gap)[2]
    assert.ok(rear.stun > 0)
    assert.equal(!!rear.frost, gap < 0)
  }
})
