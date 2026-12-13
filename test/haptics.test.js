import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame } from '../public/game.js'
import { dizzyTicks, tossTicks } from '../public/fizz.js'
import { defaultBindings, remap } from '../public/bindings.js'
import { inputSession } from './input-session.js'
import { driftThreshold, hz } from '../public/track.js'

function makePad(index = 0) {
  const effects = []
  const pad = {
    connected: true,
    id: 'Simulated pad',
    index,
    axes: [0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    effects,
    resets: 0,
    vibrationActuator: {
      effects: ['dual-rumble'],
      playEffect(effect, values) {
        assert.equal(effect, 'dual-rumble')
        effects.push(values)
        return Promise.resolve('complete')
      },
      reset() {
        pad.resets++
      },
    },
  }
  pad.buttons[7].value = 1
  return pad
}

function seat({ driveRumble }, pad = makePad(), slot = 0) {
  const p = createGame(1000, {}, [{}]).players[0]
  p.v = 52
  function sample(tick, fx, level = 2) {
    if (fx) Object.assign(p, { fx, stamp: tick })
    driveRumble(pad, p, tick, level, (tick * 1000) / hz, slot)
  }
  sample(-1)
  return { p, pad, sample }
}

test('vibration tester detects dual rumble by capability and honors each intensity', async (context) => {
  const { haptics: { canRumble, testRumble } } = inputSession(context)
  const pad = makePad()
  assert.equal(canRumble(), false)
  assert.equal(canRumble({ ...pad, connected: false }), false)
  assert.equal(canRumble({ ...pad, vibrationActuator: null }), false)
  assert.equal(
    canRumble({
      connected: true,
      get vibrationActuator() {
        throw Error()
      },
    }),
    false
  )
  const a = pad.vibrationActuator
  a.effects = ['trigger-rumble']
  assert.equal(canRumble(pad), false)
  assert.equal(await testRumble(pad, 2), false)
  delete a.effects
  a.type = 'dual-rumble'
  assert.equal(canRumble(pad), true)
  for (const level of [0, -1, 100]) assert.equal(await testRumble(pad, level), false)
  for (const level of [1, 2, 3]) assert.equal(await testRumble(pad, level), true)
  assert.equal(pad.effects.length, 3)
  for (const key of ['strongMagnitude', 'weakMagnitude']) {
    const [a, b, c] = pad.effects.map((entry) => entry[key])
    assert.ok(0 < a && a < b && b < c && c <= 1)
  }
})

test('errors on one pad keep the other motor live and transient failures can recover', async (context) => {
  const { haptics: { canRumble, stopRumble, testRumble } } = inputSession(context)
  const pad = makePad()
  const other = makePad(2)
  const a = pad.vibrationActuator
  const play = a.playEffect
  a.playEffect = () => Promise.reject({ name: 'InvalidStateError' })
  assert.equal(await testRumble(pad, 2), false)
  assert.ok(canRumble(pad))
  a.playEffect = () => Promise.reject({ name: 'NotSupportedError' })
  assert.equal(await testRumble(pad, 2), false)
  assert.equal(canRumble(pad), false)
  assert.equal(await testRumble(other, 2), true)
  stopRumble(pad.index)
  a.playEffect = () => {
    throw new Error()
  }
  assert.equal(await testRumble(pad, 2), false)
  stopRumble(pad.index)
  a.playEffect = play
  assert.equal(await testRumble(pad, 2), true)
})

test('empty effect lists, array-only actuators and legacy pulse devices can be tested', async (context) => {
  const { haptics: { rumbleStatus, stopRumble, testRumble } } = inputSession(context)
  const pad = makePad()
  const motor = pad.vibrationActuator
  assert.equal(rumbleStatus(null), 'missing')
  motor.effects = []
  motor.type = 'dual-rumble'
  assert.equal(rumbleStatus(pad), 'ready')
  const request = testRumble(pad, 3)
  assert.equal(rumbleStatus(pad), 'testing')
  assert.equal(await request, true)
  assert.equal(rumbleStatus(pad), 'accepted')
  assert.equal(pad.effects[0].strongMagnitude, 1)
  assert.ok(pad.effects[0].duration > 300)
  pad.vibrationActuator = null
  assert.equal(rumbleStatus(pad), 'unavailable')
  pad.hapticActuators = [{}, motor]
  assert.equal(await testRumble(pad, 3), true)
  assert.equal(pad.effects.length, 2)
  const calls = []
  pad.hapticActuators = [{ pulse: (...args) => calls.push(args) && Promise.resolve(true) }]
  const legacy = testRumble(pad, 1)
  stopRumble(pad.index)
  assert.equal(await legacy, undefined)
  assert.deepEqual(calls, [
    [0.38, pad.effects[0].duration],
    [0, 0],
  ])
})

test('a temporary refusal or hung request can be retried in the same tab', async (context) => {
  const { haptics: { canRumble, rumbleStatus, testRumble } } = inputSession(context)
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const pad = makePad()
  const a = pad.vibrationActuator
  const play = a.playEffect
  for (const name of ['InvalidStateError', 'NotAllowedError', 'SecurityError', 'NetworkError']) {
    a.playEffect = () => Promise.reject({ name })
    assert.equal(await testRumble(pad, 2), false)
    assert.equal(canRumble(pad), true)
    assert.equal(rumbleStatus(pad), name === 'NetworkError' ? 'retry' : 'blocked')
  }
  a.playEffect = async () => 'preempted'
  assert.equal(await testRumble(pad, 2), undefined)
  assert.equal(rumbleStatus(pad), 'interrupted')
  let finish
  a.playEffect = () => new Promise((resolve) => (finish = resolve))
  const hanging = testRumble(pad, 2)
  context.mock.timers.tick(2000)
  assert.equal(await hanging, false)
  assert.equal(rumbleStatus(pad), 'retry')
  assert.equal(pad.resets, 1)
  a.playEffect = play
  assert.equal(await testRumble(pad, 2), true)
  finish('preempted')
  await Promise.resolve()
  assert.equal(rumbleStatus(pad), 'accepted')
})

test('an alternative motor survives a pause, follows one controller and closes on loss', async (context) => {
  const { haptics } = inputSession(context)
  const { canRumble, rumbleAdapter, setRumbleAdapter, stopRumble, testRumble } = haptics
  const pad = makePad()
  pad.vibrationActuator = null
  const other = makePad(1)
  const output = makePad()
  const motor = output.vibrationActuator
  let closed = 0
  motor.close = () => closed++
  assert.equal(setRumbleAdapter(pad, {}), false)
  assert.equal(setRumbleAdapter(pad, motor), true)
  assert.equal(setRumbleAdapter(other, motor), false)
  assert.equal(rumbleAdapter(pad), motor)
  assert.equal(await testRumble(pad, 3), true)
  assert.equal(await testRumble(other, 3), true)
  assert.equal(other.effects.length, 1)
  stopRumble()
  const { sample } = seat(haptics, pad)
  sample(10, 'hit')
  sample(12, undefined, 0)
  assert.equal(output.resets, 1)
  assert.equal(closed, 0)
  assert.equal(output.effects.length, 2)
  assert.equal(pad.effects.length, 0)
  assert.equal(canRumble({ ...pad, id: 'Replacement' }), false)
  stopRumble(pad.index)
  assert.equal(closed, 1)
  assert.equal(rumbleAdapter(pad), undefined)
  assert.equal(canRumble(pad), false)
  assert.equal(canRumble(other), true)
  assert.equal(setRumbleAdapter(pad, motor), true)
  assert.equal(setRumbleAdapter(pad, null), true)
  assert.equal(closed, 2)
  assert.equal(canRumble(pad), false)
})

test('unplugging closes an active adapter once and ignores the old connection’s promises', async (context) => {
  const { haptics: { rumbleStatus, setRumbleAdapter, stopRumble, testRumble } } = inputSession(context)
  const pad = makePad(1)
  let finish
  const direct = makePad()
  const a = direct.vibrationActuator
  a.playEffect = () => new Promise((resolve, reject) => (finish = reject))
  let releases = 0
  a.close = async () => {
    releases++
    throw Error('disconnected')
  }
  assert.equal(setRumbleAdapter(pad, a), true)
  const pending = testRumble(pad, 2)
  stopRumble(pad.index)
  stopRumble(pad.index)
  assert.equal(releases, 1)
  assert.equal(direct.resets, 0)
  assert.equal(await testRumble(pad, 3), true)
  finish({ name: 'NotSupportedError' })
  assert.equal(await pending, undefined)
  assert.equal(rumbleStatus(pad), 'accepted')
  assert.equal(pad.effects.length, 1)
})

test('per-seat cancel, preemption and stale promises never affect a new motor', async (context) => {
  const { haptics: { canRumble, stopRumble, testRumble } } = inputSession(context)
  const pad = makePad()
  const other = makePad(3)
  const waiting = []
  for (const p of [pad, other])
    p.vibrationActuator.playEffect = () =>
      new Promise((resolve, reject) => waiting.push({ resolve, reject }))
  const a = testRumble(pad, 1)
  const b = testRumble(pad, 2)
  const c = testRumble(other, 2)
  waiting[0].resolve('preempted')
  assert.equal(await a, undefined)
  stopRumble(pad.index)
  assert.equal(pad.resets, 1)
  assert.equal(other.resets, 0)
  const next = makePad(pad.index)
  const d = testRumble(next, 3)
  waiting[1].reject(new Error())
  assert.equal(await b, undefined)
  assert.equal(await d, true)
  assert.ok(canRumble(next))
  other.vibrationActuator.reset = () => {
    other.resets++
    return Promise.reject(new Error())
  }
  stopRumble()
  assert.equal(other.resets, 1)
  assert.equal(next.resets, 0)
  waiting[2].resolve('complete')
  assert.equal(await c, undefined)
})

test('a held drift gets a distinct release cue once, even through prediction rollback', (context) => {
  const { haptics } = inputSession(context)
  const { sample, p, pad } = seat(haptics)
  sample(1)
  p.charge = driftThreshold - 0.01
  sample(30)
  assert.equal(pad.effects.length, 1)
  p.charge = driftThreshold
  sample(31)
  const ready = pad.effects.at(-1)
  assert.ok(ready.weakMagnitude > ready.strongMagnitude)
  p.charge = 0
  sample(26)
  p.charge = driftThreshold
  for (let i = 27; i <= 80; i++) sample(i)
  assert.equal(pad.effects.length, 2)
  p.charge = 0
  sample(81, 'drift')
  for (let i = 82; i <= 160; i++) sample(i)
  assert.equal(pad.effects.length, 3)
  assert.ok(pad.effects.at(-1).strongMagnitude > ready.strongMagnitude)
})

test('distinct surfaces and impacts share one bounded motor channel with priority', (context) => {
  const { haptics } = inputSession(context)
  const { sample, p, pad } = seat(haptics)
  const names = [
    'ice',
    'sand',
    'splash',
    'float',
    'soar',
    'jump',
    'stream',
    'turbo',
    'fall',
    'return',
    'trick',
    'perfect',
  ]
  let t = 40
  for (const name of names) {
    sample(t, name, 3)
    t += 40
  }
  assert.equal(new Set(pad.effects.map((f) => JSON.stringify(f))).size, names.length)
  p.landing = t
  sample(t)
  p.contact = t + 20
  sample(t + 20)
  sample(t + 21, 'hit')
  sample(t + 22, 'pick')
  assert.equal(pad.effects.length, names.length + 3)
  for (const fx of pad.effects) {
    assert.ok(fx.duration > 0 && fx.duration <= 200)
    assert.ok(fx.strongMagnitude >= 0 && fx.strongMagnitude <= 1)
    assert.ok(fx.weakMagnitude >= 0 && fx.weakMagnitude <= 1)
  }
  for (let i = 0; i < 240; i++) sample(t + 40 + i, 'sand')
  assert.ok(pad.effects.length <= names.length + 3 + 10)
})

test('a slow frame does not lose impacts or route changes to later surface signals', (context) => {
  const { haptics } = inputSession(context)
  const { sample, p, pad } = seat(haptics)
  p.stamp = 25
  p.fx = 'hit'
  sample(39)
  p.route = -1
  sample(69, 'splash')
  p.stun = 3
  sample(90, 'pick')
  assert.deepEqual(
    pad.effects.map((f) => f.duration),
    [155, 129, 155]
  )
})

test('late starts, hard braking, spring loads and water exits each give a single cue', (context) => {
  const { haptics } = inputSession(context)
  const { sample, p, pad } = seat(haptics)
  p.v = 0
  sample(1)
  sample(60)
  p.v = 1
  sample(61)
  assert.equal(pad.effects.length, 1)
  p.v = 47
  p.brake = 0.8
  for (let t = 100; t <= 200; t++) sample(t)
  assert.equal(pad.effects.length, 2)
  p.brake = 0
  p.heaveRate = -0.35
  for (let t = 201; t <= 300; t++) sample(t)
  assert.equal(pad.effects.length, 3)
  p.heaveRate = 0
  sample(301)
  p.heaveRate = 0.7
  sample(302)
  assert.ok(pad.effects[3].weakMagnitude > pad.effects[2].weakMagnitude)
  p.route = -1
  sample(341)
  p.landing = 390
  sample(390)
  p.route = 0
  sample(412)
  assert.equal(pad.effects.length, 6)
})

test('no rumble for idle controllers, stale events, muted players or finished karts', (context) => {
  const { haptics } = inputSession(context)
  const d = makePad()
  d.buttons[7].value = 0
  const { p, sample, pad } = seat(haptics, d)
  sample(1)
  sample(35, 'turbo')
  d.buttons[7].value = 0.8
  sample(40)
  p.stamp = 41
  sample(100)
  assert.equal(pad.effects.length, 0)
  sample(120, 'hit')
  assert.equal(pad.effects.length, 1)
  sample(121, 'bump', 0)
  assert.equal(pad.resets, 1)
  sample(140)
  sample(170, 'landing')
  p.finish = 171
  sample(171, 'turbo')
  assert.equal(pad.effects.length, 2)
  assert.equal(pad.resets, 2)
})

test('the vibration gate follows each steering stick, pedal zone and remapped driving button', (context) => {
  const profiles = remap(defaultBindings(), 1, 'buttons', 'gas', 0, 3)
  profiles[0].axis = -1
  Object.assign(profiles[1], { axis: 2, deadzone: 0.25, triggerZone: 0.2 })
  const { haptics } = inputSession(context, { settings: { bindings: profiles } })
  const pads = [0, 1, 2].map(makePad)
  for (const pad of pads) {
    pad.axes = [0.85, 0, 0.24, 0]
    pad.buttons[7].value = 0
    for (const i of [10, 11, 12, 13]) pad.buttons[i].pressed = true
    Object.assign(pad.buttons[6], { value: 0.19, pressed: true })
  }
  pads[0].buttons[6].value = 0
  pads[0].buttons[6].pressed = false
  pads[1].buttons[7].value = 1
  const drivers = pads.map((pad, i) => seat(haptics, pad, i ? 1 : 0))
  for (const { sample, pad } of drivers) {
    sample(1, 'turbo')
    assert.equal(pad.effects.length, 0)
  }
  pads[0].buttons[14].pressed = true
  pads[1].axes[2] = -0.26
  pads[2].buttons[3].value = 0.23
  for (const { sample, pad } of drivers) {
    sample(45, 'turbo')
    assert.equal(pad.effects.length, 1)
  }
})

test('disposing a session settles a hung test and leaves the other controller at the same index live', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = inputSession(t), second = inputSession(t)
  const pad = makePad()
  const blocked = makePad()
  blocked.vibrationActuator.playEffect = () => new Promise(() => {})
  assert.ok(first.haptics.setRumbleAdapter(pad, blocked.vibrationActuator))
  assert.equal(second.haptics.rumbleAdapter(pad), undefined)
  const pulse = first.haptics.testRumble(pad, 3)
  assert.equal(first.haptics.rumbleStatus(pad), 'testing')
  assert.equal(second.haptics.rumbleStatus(pad), 'ready')
  first.abort()
  assert.equal(await pulse, undefined)
  assert.equal(blocked.resets, 1)
  assert.equal(first.haptics.rumbleAdapter(pad), undefined)
  assert.equal(await first.haptics.testRumble(pad, 3), false)
  assert.equal(await second.haptics.testRumble(pad, 3), true)
  assert.equal(pad.effects.length, 1)
})

test('a waiting controller consumes race events without sending or replaying vibration', t => {
  const { pad, sample } = seat(inputSession(t).haptics)
  pad.awaitingInput = true
  sample(10, 'hit')
  assert.equal(pad.effects.length, 0)
  delete pad.awaitingInput
  sample(11)
  assert.equal(pad.effects.length, 0)
  sample(12, 'hit')
  assert.equal(pad.effects.length, 1)
})

test('a bottle throw pops once and its recipient feels a longer light fizz', (context) => {
  const { haptics } = inputSession(context)
  const thrower = seat(haptics)
  const recipient = seat(haptics, makePad(1), 1)
  for (const [driver, key] of [[thrower, 'lob'], [recipient, 'fizz']]) {
    driver.sample(hz, key, 3)
    driver.sample(hz + 1)
    driver.sample(hz, key, 3)
    driver.sample(2 * hz, key, 0)
    assert.equal(driver.pad.effects.length, 1)
    const { strongMagnitude, weakMagnitude } = driver.pad.effects[0]
    assert.ok(strongMagnitude < weakMagnitude && weakMagnitude < 0.4)
  }
  assert.ok(thrower.pad.effects[0].duration < recipient.pad.effects[0].duration)
})

test('toss and impact survive other item signals between pad samples while a crash keeps priority', (context) => {
  const { haptics } = inputSession(context)
  const cases = [['pick', false, 'lob'], ['lob', true, 'fizz'], ['hit', true, 'hit']]
  for (const [index, [fx, hit, expected]] of cases.entries()) {
    const direct = seat(haptics, makePad(index + cases.length))
    direct.sample(hz, expected)
    const { sample, p, pad } = seat(haptics, makePad(index))
    sample(hz - 3)
    p.lob = tossTicks - 1
    if (hit) p.dizzy = dizzyTicks(p) - 1
    sample(hz, fx)
    assert.equal(pad.effects.length, 1)
    assert.deepEqual(pad.effects, direct.pad.effects)
    p.lob -= 24
    if (hit) p.dizzy -= 24
    sample(hz + 24)
    assert.equal(pad.effects.length, 1)
  }
})
