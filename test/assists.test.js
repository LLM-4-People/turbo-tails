import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAssist } from '../public/assists.js'
import { aidOptions } from '../public/aid-options.js'
import { cleanInput, createGame, idle, step } from '../public/game.js'
import { circuits, hz } from '../public/track.js'
import { sky, water } from '../public/branches.js'
import { decodeInput, createInputEncoder } from '../public/command.js'
import { snapshot } from '../public/protocol.js'

const all = { autoGas: true, steeringAssist: 2, autoDrift: true, autoUse: true }
function race() {
  const w = createGame(135, { circuit: 1, laps: 1 }, [{}, {}])
  w.players.length = 2
  w.tick = 3 * hz
  w.track.bend.fill(0.7)
  const [p] = w.players
  Object.assign(p, { x: 0, d: 30, v: 42 })
  const assist = createAssist()
  function read(raw = {}, options = all, pad, active = true) {
    const input = { ...idle, ...raw }
    assist(w, p, input, options, pad, active)
    return input
  }
  return { w, p, read, assist }
}

test('all assists default off and stay out of lessons, menus, countdowns and inactive seats', () => {
  const { w, p, read } = race()
  p.item = 1
  const defaults = Object.fromEntries(aidOptions.map((o) => [o.key, o.default]))
  assert.deepEqual(defaults, { autoGas: false, steeringAssist: 0, autoDrift: false, autoUse: false })
  const raw = { ...idle, steer: 0.8, gas: 0.35 }
  assert.deepEqual(read(raw, defaults), raw)
  assert.deepEqual(read({}, all, undefined, false), idle)
  for (const [target, key, value] of [
    [w, 'lesson', {}], [w, 'done', true], [w, 'tick', -1],
    [p, 'bot', true], [p, 'finish', 94], [p, 'rescue', 53], [p, 'stun', 12],
  ]) {
    const before = target[key]
    target[key] = value
    assert.deepEqual(read(), idle, key)
    target[key] = before
  }
  assert.equal(read().gas, 1)
})

test('automatic throttle yields to analogue gas and even a light brake', () => {
  const { read } = race()
  assert.equal(read({ gas: 0.32 }).gas, 0.32)
  for (const brake of [true, 1, 0.03]) {
    assert.deepEqual(read({ gas: 1, brake }), { ...idle, brake })
    assert.deepEqual(read({ brake }), { ...idle, brake })
  }
  assert.equal(read().gas, 1)
})

test('both steering levels leave all manual directions intact, including a faint stick input', () => {
  const { p, read } = race()
  const edges = { steeringAssist: 1 }
  assert.equal(read({}, edges).steer, 0)
  assert.ok(read().steer > 0)
  for (const side of [-1, 1]) {
    p.x = 0.9 * side
    for (const options of [all, edges]) {
      assert.ok(read({}, options).steer * side < 0)
      for (const steer of [side, side * 0.001, -side * 0.42])
        assert.equal(read({ steer }, options).steer, steer)
    }
  }
})

test('drift follows active turns only and a manual release still spends the charge', () => {
  const { w, p, read } = race()
  const turn = { steer: 1 }
  assert.equal(read().drift, false)
  assert.equal(read({ steer: -1 }).drift, false)
  assert.equal(read(turn).drift, true)
  assert.equal(read({ ...turn, drift: true }).drift, true)
  p.charge = 0.6
  const release = read(turn)
  assert.equal(release.drift, false)
  step(w, [release])
  assert.equal(p.fx, 'drift')
  assert.ok(p.boost > 0)
  assert.equal(read(turn).drift, false)
  read()
  assert.equal(read(turn).drift, true)
  assert.equal(read({ ...turn, brake: 0.12 }).drift, false)
  for (const route of [sky, water, 0]) {
    Object.assign(p, { route, jump: route ? 0 : 25 })
    assert.equal(read(turn).drift, false)
    assert.equal(read({ ...turn, drift: true }).drift, true)
    read()
  }
})

test('each bonus gets its own delay and a delayed snapshot cannot replay a press', () => {
  const { w, p, read } = race()
  Object.assign(p, { item: 1, reserve: 2, activeSince: w.tick - 2 * hz + 1 })
  assert.equal(read().use, false)
  w.tick++
  assert.equal(read({ brake: true }).use, false)
  const first = read()
  assert.equal(first.use, true)
  assert.equal(read().use, false)
  step(w, [first])
  assert.equal(p.item, 2)
  w.tick += 2 * hz - 1
  assert.equal(read().use, false)
  assert.equal(read({ use: true }).use, true)
  w.tick++
  assert.equal(read().use, false)
  w.tick += 2 * hz
  assert.equal(read().use, true)
})

test('losing a pad suspends only its driver until a driving input resumes', () => {
  const { w, p, read } = race()
  const pad = { index: 2, id: 'Gamepad' }
  assert.equal(read({}, all, pad).gas, 1)
  assert.deepEqual(read(), idle)
  assert.deepEqual(read({}, all, pad), idle)
  const second = { ...idle }
  createAssist()(w, w.players[1], second, all, undefined, true)
  assert.equal(second.gas, 1)
  assert.equal(read({ steer: -1 }, all, pad).gas, 1)
  p.item = 2
  assert.deepEqual(read({}, all, { ...pad, index: 3 }), idle)
  assert.equal(read({ brake: true }).gas, 0)
  assert.equal(read().gas, 1)
})

test('touch takeover only rearms a controller handoff, either side of the next sample', () => {
  for (const sampled of [false, true]) {
    const { read, assist } = race()
    read({ steer: 1 })
    assert.equal(assist.resumeTouch(), false)
    read({}, all, { index: 0 })
    if (sampled) {
      assert.deepEqual(read(), idle)
      assert.ok(assist.waiting())
    }
    assert.ok(assist.resumeTouch())
    assert.equal(read().gas, 1)
    assert.equal(assist.waiting(), false)
    assert.equal(assist.resumeTouch(), false)
  }
})

test('assisted controls round trip on a non-host seat without touching the simulation', () => {
  const { w } = race()
  const assist = createAssist()
  const driver = w.players[1]
  Object.assign(driver, { x: 0.9, v: 50, item: 1 })
  const before = snapshot(w)
  const input = { ...idle }
  assist(w, driver, input, all, undefined, true)
  assert.deepEqual(snapshot(w), before)
  assert.ok(input.gas && input.use && input.steer < 0)
  assert.deepEqual(cleanInput(decodeInput(createInputEncoder()(7, input)).input), input)
})

test('both steering levels reduce time near the rail on real courses at low frame rates', () => {
  const edges = [0, 0, 0]
  for (let circuit = 0; circuit < circuits.length; circuit++) {
    for (const steeringAssist of edges.keys()) {
      const w = createGame(19, { circuit, power: circuit % 3, laps: 1 }, [{ car: circuit }])
      w.players.length = 1
      const [p] = w.players
      const assist = createAssist()
      const options = { autoGas: true, steeringAssist }
      while (!w.done) {
        const input = { ...idle }
        assist(w, p, input, options, undefined, true)
        for (let i = 0; i < 3; i++) step(w, [input])
        if (Math.abs(p.x) > 0.8) edges[steeringAssist]++
      }
      assert.ok(p.finish)
    }
  }
  assert.ok(edges[0] > edges[1] && edges[1] > edges[2], edges.join(', '))
})
