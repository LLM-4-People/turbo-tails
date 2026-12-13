import { getEventListeners } from 'node:events'
import { createAssist } from '../public/assists.js'
import { inputSession } from './input-session.js'
import { createPairing } from '../public/pairing.js'
import { createControls } from '../public/controls.js'
import { defaultBindings, driving } from '../public/bindings.js'
import { createGame } from '../public/game.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { padSonyAccessFailed } from '../public/dictionary.js'
import { sonySupport } from '../public/sony.js'
import { sonyInput } from '../public/sony-output.js'
import { device, input } from './sony-fixture.js'

const next = () => new Promise((resolve) => setImmediate(resolve))

function sony(reportId = 0x31) {
  return Object.assign(new EventTarget(), device(0x0ce6, reportId, reportId === 0x31 ? 77 : 47), {
    reports: [], opens: 0, closes: 0, opened: false,
    async open() {
      this.opens++
      if (this.opening) await this.opening
      this.opened = true
    },
    async close() {
      this.closes++
      if (this.closing) await this.closing
      this.opened = false
    },
    async sendReport(id, bytes) { this.reports.push([id, bytes]) },
    emit(bytes) {
      this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data: input(bytes) }))
    }
  })
}
function pad(index, x = 0) {
  return {
    connected: true,
    index,
    id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
    axes: [x, 0, 0, 0],
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
  }
}

async function setup(t, grants, pads, settings = {sony: [0x0ce6]}, changed, hidden = false) {
  const hid = Object.assign(new EventTarget(), {
    async getDevices() { return grants },
    async requestDevice() { return [this.chosen] },
  })
  const session = inputSession(t, { devices: pads, settings, hid, hidden })
  const support = sonySupport({ ...session, save: () => {}, changed })
  const read = () => support.apply(pads.slice())
  const disconnect = d => hid.dispatchEvent(Object.assign(new Event('disconnect'),{device:d}))
  t.after(next)
  await next()
  const connect = device => hid.dispatchEvent(Object.assign(new Event('connect'), {device}))
  return { ...session, hid, support, read, disconnect, connect }
}

test('an adapter failure ending with punctuation uses the localized access message', async t => {
  const { hid, support } = await setup(t, [], [])
  hid.requestDevice = async () => { throw Error('Adapter unavailable.') }
  assert.equal(await support.select(null), padSonyAccessFailed[0])
})

test('a granted Bluetooth pad cannot borrow a second same-model Gamepad or its controls', async t => {
  const first = sony(), second=pad(2,1), pads=[]
  const { read, haptics: { rumbleAdapter, testRumble } } = await setup(t,[first],pads)
  pads.push(second)
  assert.deepEqual(read(), [second])
  assert.equal(await testRumble(read()[0],3),false)
  second.axes[0] = 0
  first.emit({1:0})
  const pair = read()
  assert.equal(pair.length,2)
  assert.equal(pair[0],second)
  assert.equal(pair[1].axes[0],-1)
  assert.ok(rumbleAdapter(pair[1]))
  assert.equal(rumbleAdapter(second),undefined)
  assert.equal(first.reports.length,0)
})

test('a missing Bluetooth grant expires without a disconnect event and cannot take another device', async t => {
  const radio=sony(), local=pad(3), pads=[local], grants=[radio]
  const { hid, support, read, root, haptics: { rumbleAdapter } } = await setup(t,grants,pads)
  hid.chosen=radio
  await support.select(local)
  radio.emit({6:255})
  pads.pop()
  assert.ok(support.alive(local))
  assert.equal(read()[0].buttons[7].value,1)
  root.performance.now = () => 270
  assert.equal(support.alive(local),true)
  assert.equal(read()[0].buttons[7].value,0)
  const twin = grants[0] = sony()
  root.performance.now = () => 1800
  assert.equal(read()[0].awaitingInput, true)
  await next()
  assert.equal(support.alive(local),false)
  assert.equal(read().length,0)
  assert.equal(twin.opens, 0)
  assert.equal(radio.opened,false)
  assert.equal(rumbleAdapter(local),undefined)
})

test('restored enhanced input hides a neutral mirror without swallowing movement from another pad', async t=>{
  const radio=sony(), local=pad(0), pads=[]
  const { read, haptics: { rumbleAdapter } } = await setup(t,[radio],pads)
  radio.emit({1:0})
  const restored = read()[0]
  pads.push(local)
  assert.deepEqual(read(), [restored])
  local.buttons[7].value=.55
  assert.deepEqual(read(), [local,restored])
  local.buttons[7].value=0
  assert.deepEqual(read(), [local,restored])
  assert.equal(rumbleAdapter(local),undefined)
})

function nativePacket(pad, packet) {
  sonyInput(0x31, input(packet), pad)
}

async function mirroredRace(t, { direct, bindings } = {}) {
  const raw = pad(0), radio = sony(), pads = [raw], cameras = [], changes = []
  const session = await setup(t, [radio], pads, direct ? {} : { bindings, sony: [radio.productId] })
  const { controls, support, root, hid } = session
  if (direct) {
    hid.chosen = radio
    await support.select(raw)
  }
  let now = 0
  root.performance.now = () => now
  const poll = controls.bind({
    menu: () => false, players: () => 2, camera: i => cameras.push(i),
    transform: support.apply, alive: support.alive, suspend: support.suspend, resume: support.resume,
    changed: (n, lost, devices, interrupted) => changes.push([n, lost, interrupted]),
  })
  function frame(at, enhanced, native = enhanced) {
    now = at
    if (enhanced) radio.emit(enhanced)
    if (native) nativePacket(raw, native)
    return poll(now)
  }
  return { ...session, devices: pads, radio, raw, frame, cameras, changes }
}

for (const first of ['native', 'enhanced', 'held', 'already visible', 'neutral']) {
  test('a single controller keeps the first seat when the opening report is ' + first, async t => {
    const { controls, cameras, changes, raw, frame } = await mirroredRace(t)
    const held = { 6: 200 }
    function sample(...args) {
      const pads = frame(...args)
      assert.equal(pads.length, 1)
      assert.equal(controls.connected(0, pads), pads[0])
      assert.deepEqual(controls.read(1, true, pads), controls.padActions())
      if (pads[0] !== raw) assert.equal(pads[0].mirror, raw)
      return controls.read(0, true, pads)
    }
    if (first === 'already visible') sample(10, null, held)
    if (first === 'neutral') sample(10, {})
    sample(20, first === 'neutral' || first === 'native' ? {} : held,
      first === 'enhanced' || first === 'already visible' ? {} : held)
    const settled = sample(36, held)
    if (first === 'held') assert.equal(settled.gas, 0)
    sample(52, {})
    assert.equal(sample(68, { 6: 220, 9: 128 }).gas, 220 / 255)
    sample(84, {})
    assert.equal(sample(100, { 6: 182, 9: 128 }).gas, 182 / 255)
    assert.deepEqual(cameras, [0, 0])
    assert.deepEqual(changes, [[1, false, false]])
  })
}

for (const ahead of ['native', 'enhanced']) for (const lead of [1, .5]) {
  test('a continuous turn stays on one seat with a lead of ' + lead + ' frames on ' + ahead, async t => {
    const { controls, frame, cameras, changes } = await mirroredRace(t)
    frame(0, {})
    const change = i => ({ 6: Math.round(i * 19), 1: 128 + i * 10 })
    for (let i = 1; i <= 12; i++) {
      const pressed = change(i), prior = change(i - lead)
      const pads = ahead === 'native' ? frame(16 * i, prior, pressed) : frame(16 * i, pressed, prior)
      assert.equal(pads.length, 1)
      assert.equal(controls.read(1, true, pads).gas, 0)
    }
    frame(208, {})
    const pads = frame(224, { 6: 195, 9: 128 })
    assert.equal(controls.read(0, true, pads).gas, 195 / 255)
    assert.deepEqual(cameras, [0])
    assert.deepEqual(changes, [[1, false, false]])
  })
}

test('a brief unmirrored tap establishes the other controller before its next press', async t => {
  const { controls, raw, frame, cameras } = await mirroredRace(t)
  frame(0, {})
  const tap = { 9: 128 }
  frame(16, {}, tap)
  frame(32, {})
  assert.equal(controls.connected(1, frame(56, {})), raw)
  assert.deepEqual(cameras, [])
  frame(72, {}, tap)
  frame(88, {})
  assert.deepEqual(cameras, [1])
})

test('an independent controller joining with held controls must release them before driving', async t => {
  const { controls, raw, frame, cameras } = await mirroredRace(t)
  const held = { 6: 190, 9: 128 }
  frame(0, {})
  assert.equal(frame(16, {}, held).length, 1)
  const pair = frame(56, {}, held)
  assert.equal(controls.connected(1, pair), raw)
  assert.deepEqual(controls.read(1, true, pair), controls.padActions())
  frame(72, {})
  const both = frame(88, {}, held)
  assert.equal(controls.read(1, true, both).gas, 190 / 255)
  assert.deepEqual(cameras, [1])
})

for (const [name, direct, index] of [
  ['a restored grant', false, 0], ['the selected slot', true, 0], ['a new slot', true, 1],
]) {
  test('a Bluetooth seat accepts a held mirror returning on ' + name, async t => {
    const { controls, devices, raw, frame, root, changes, cameras } = await mirroredRace(t, { direct })
    const held = { 6: 220 }
    const seat = controls.connection(0, frame(0, {}))
    frame(16, held)
    devices.pop()
    raw.connected = false
    root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: raw }))
    assert.equal(frame(32, held)[0].mirrorGap, undefined)
    const returned = devices[0] = pad(index)
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: returned }))
    function sample(at, packet) {
      nativePacket(returned, packet)
      const pads = frame(at, packet, null)
      assert.equal(pads.length, 1)
      assert.equal(pads[0].mirror.buttons, returned.buttons)
      assert.equal(controls.connection(0, pads), seat)
      return controls.read(0, true, pads)
    }
    sample(48, held)
    sample(64, {})
    assert.equal(sample(80, { 6: 195, 9: 128 }).gas, 195 / 255)
    assert.deepEqual(cameras, [0])
    assert.deepEqual(changes, [[1, false, false]])
  })
}

test('a selected radio never takes the established twin that outlives its native slot', async t => {
  const { controls, devices, raw, frame, root, changes } = await mirroredRace(t, { direct: true })
  const other = pad(1)
  devices.push(other)
  const seat = controls.connection(1, frame(0, {}))
  devices.shift()
  raw.connected = false
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: raw }))
  frame(16, {})
  const held = { 6: 190 }
  nativePacket(other, held)
  const pair = frame(32, held)
  assert.equal(pair.length, 2)
  assert.equal(controls.connection(1, pair), seat)
  assert.equal(controls.read(1, true, pair).gas, 190 / 255)
  assert.deepEqual(changes, [[2, false, false]])
})

test('a matching pedal shared by two radios cannot prove which one owns a returning slot', async t => {
  const { controls, devices, frame, root, cameras, hid, support } = await mirroredRace(t, { direct: true })
  const second = hid.chosen = sony()
  const other = devices[1] = pad(1)
  await support.select(other)
  second.emit({})
  frame(0, {})
  for (const gamepad of devices.splice(0)) {
    gamepad.connected = false
    root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad }))
  }
  frame(16, {})
  const returned = devices[0] = pad(1)
  root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: returned }))
  function sample(at, packet, first) {
    second.emit(packet)
    nativePacket(returned, packet)
    return frame(at, first, null)
  }
  sample(32, {}, {})
  const shared = { 6: 255 }
  for (const at of [48, 64, 80, 96]) {
    const pair = sample(at, shared, shared)
    assert.equal(controls.connected(0, pair).confirmedMirror, undefined)
  }
  sample(400, {})
  sample(416, { 5: 150 })
  sample(432, {})
  const split = sample(448, { 6: 217, 9: 128 })
  assert.deepEqual(controls.read(0, true, split), controls.padActions())
  assert.equal(controls.read(1, true, split).gas, 217 / 255)
  assert.deepEqual(cameras, [1])
})

for (const twin of [false, true]) {
  test('one DualSense drives, orbits and uses items once' + (twin ? ' when another joins' : ''), async t => {
    const { controls, devices, cameras, changes, haptics, raw, frame } = await mirroredRace(t)
    const [pilot] = frame(0, {})
    assert.equal(pilot.mirror, raw)
    assert.equal(pilot.confirmedMirror, undefined)
    const other = pad(1)
    if (twin) devices.push(other)
    frame(16, { 6: 210 })
    assert.equal(pilot.confirmedMirror, raw)
    frame(32, {})
    other.buttons[6].value = .81
    const visible = frame(48, { 1: 255, 3: 255, 6: 255, 8: 0x18, 9: 0x82 })
    assert.equal(visible.length, twin ? 2 : 1)
    const race = [0, 1].map(i => {
      const input = controls.read(i, true, visible)
      controls.queueItem(i, input, controls.connection(i, visible, true))
      return input
    })
    assert.deepEqual(race[0], { gas: 1, steer: 1, brake: false, drift: true, use: true })
    assert.deepEqual(race[1], { ...controls.padActions(), brake: twin ? .81 : false })
    assert.deepEqual(cameras, [0])
    assert.equal(controls.readOrbit(0, controls.connected(0, visible)).x, 1)
    assert.equal(controls.readOrbit(1, controls.connected(1, visible)).x, 0)
    assert.ok(haptics.rumbleAdapter(pilot))
    assert.equal(haptics.rumbleAdapter(other), undefined)
    assert.equal(controls.connected(0, visible), pilot)
    assert.equal(controls.connected(1, visible), twin ? other : undefined)
    assert.deepEqual(changes, twin ? [[1, false, false], [2, false, false]] : [[1, false, false]])
  })
}

test('an idle twin stays on its own seat after the native mirror disconnects', async t => {
  const { controls, raw, devices, frame, root } = await mirroredRace(t)
  frame(0, {})
  const twin = pad(1)
  devices.push(twin)
  const seat = controls.connection(1, frame(16, {}))
  assert.ok(seat)
  raw.connected = false
  devices.shift()
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: raw }))
  assert.equal(controls.connection(1, frame(32, {})), seat)
  twin.buttons[7].value = .73
  const pair = frame(48, { 5: 213 })
  assert.equal(controls.read(0, true, pair).brake, 213 / 255)
  assert.equal(controls.read(1, true, pair).gas, .73)
})

test('an already moving twin keeps its own seat after coincident presses, a blur and a release', async t => {
  const { controls, cameras, radio, frame, root, raw } = await mirroredRace(t)
  frame(0, {})
  const pair = frame(16, { 6: 210 }, { 5: 210 })
  assert.equal(controls.connected(1, pair), raw)
  frame(32, {})
  for (const at of [48, 64]) {
    const both = frame(at, { 1: 240, 6: at, 9: 0x80 })
    assert.equal(controls.connected(1, both), raw)
    assert.equal(controls.read(1, true, both).gas, at / 255)
  }
  assert.deepEqual(cameras, [0, 1])
  root.dispatchEvent(new Event('blur'))
  await next()
  root.dispatchEvent(new Event('focus'))
  await next()
  assert.equal(radio.opens, 2)
  assert.equal(controls.connected(1, frame(80, {})), raw)
  const split = frame(96, { 6: 192 }, { 1: 0 })
  assert.equal(controls.read(0, true, split).gas, 192 / 255)
  assert.equal(controls.read(1, true, split).steer, -1)
})

test('an ambiguous first matching press is insufficient and changed readings identify only one mirror', async t => {
  const radio = sony(), first = pad(0), second = pad(1)
  const { read } = await setup(t, [radio], [first, second])
  const held = { 6: 240 }
  radio.emit(held)
  for (const raw of [first, second]) nativePacket(raw, held)
  for (let i = 0; i < 3; i++) assert.equal(read().length, 3)
  const turn = { 1: 51, 6: 180 }
  nativePacket(second, turn)
  radio.emit(turn)
  const pair = read()
  assert.equal(pair.length, 2)
  assert.equal(pair[0], first)
  assert.equal(pair[1].mirror, second)
})

test('a known mirror tolerates packet skew and yields to an independent stick past the smaller dead zone', async t => {
  const bindings = defaultBindings()
  bindings[1].deadzone = .04
  const { controls, raw, frame } = await mirroredRace(t, { bindings })
  frame(0, {})
  const held = { 6: 110 }, steer = { 6: 178, 1: 218 }
  const partial = frame(16, held, { 6: 109 })
  assert.equal(partial.length, 1)
  assert.equal(frame(32, held, steer).length, 1)
  assert.equal(frame(48, steer).length, 1)
  assert.equal(frame(64, held, steer).length, 1)
  assert.equal(frame(80, held).length, 1)
  const other = { 1: 140, 6: 110 }
  assert.equal(frame(96, held, other).length, 1)
  const split = frame(140, held, other)
  assert.equal(controls.connected(1, split), raw)
  frame(156, {})
  const independent = frame(172, held, other)
  assert.ok(controls.read(1, true, independent).steer > 0)
  assert.equal(controls.read(0, true, independent).steer, 0)
})

test('a latched mirror keeps one neutral seat over a silent radio retry and a held return', async t => {
  const { controls, radio, frame, raw } = await mirroredRace(t)
  const seat = controls.connection(0, frame(0, {}))
  const held = { 6: 210, 1: 32, 8: 0x18 }
  frame(16, held)
  for (const at of [300, 1801, 1817]) {
    const waiting = frame(at)
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0].awaitingInput, true)
    assert.deepEqual(controls.read(0, true, waiting), controls.padActions())
    await next()
  }
  assert.equal(radio.opens, 2)
  assert.deepEqual(controls.read(0, true, frame(1840, held)), controls.padActions())
  frame(1856, {})
  const restored = frame(1872, held)
  assert.equal(restored.length, 1)
  assert.equal(restored[0].mirror, raw)
  assert.equal(controls.connection(0, restored), seat)
  assert.equal(controls.read(0, true, restored).gas, 210 / 255)
})

test('one missing poll preserves a known mirror but an unplug releases the index to a twin', async t => {
  const { root, devices, controls, frame, raw } = await mirroredRace(t)
  const held = { 1: 204, 6: 196 }
  frame(0, {})
  frame(16, held)
  devices.pop()
  const [gap] = frame(32, held)
  assert.equal(gap.mirror, undefined)
  assert.equal(gap.mirrorGap.pad, raw)
  assert.ok(gap.mirrorGap.until > 48)
  devices.push(raw)
  assert.equal(frame(48, held).length, 1)
  assert.equal(gap.mirrorGap, undefined)
  const other = devices[0] = pad(0)
  raw.connected = false
  nativePacket(other, held)
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: raw }))
  root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: other }))
  const pair = frame(64, held)
  assert.equal(controls.connected(1, pair), other)
  assert.equal(controls.read(1, true, pair).gas, 0)
  nativePacket(other, {})
  frame(80, {})
  nativePacket(other, { 5: 160 })
  const drive = frame(96, held)
  assert.equal(controls.read(1, true, drive).brake, 160 / 255)
  assert.equal(controls.read(0, true, drive).gas, 196 / 255)
})

for (const timing of ['before', 'after']) {
  test('a native vibration error ' + timing + ' Bluetooth recovery affects only that motor', async t => {
    const { frame, raw, radio, haptics } = await mirroredRace(t)
    const failure = Promise.withResolvers()
    let attempts = 0
    raw.vibrationActuator = { pulse() { attempts++; return failure.promise } }
    frame(0, {})
    frame(16, { 6: 210 })
    frame(300, null, { 6: 210 })
    const [live] = frame(316, null, { 6: 157 })
    const player = createGame(1000, {}, [{}]).players[0]
    player.v = 52
    haptics.driveRumble(live, player, -1, 2, 316)
    haptics.driveRumble(live, player, 1, 2, 330)
    assert.equal(attempts, 1)
    if (timing === 'after') frame(360, {})
    failure.reject(new DOMException('Unsupported', 'NotSupportedError'))
    await next()
    assert.equal(haptics.rumbleStatus(live), 'unsupported')
    const [back] = frame(380, {})
    assert.equal(haptics.rumbleStatus(back), 'ready')
    Object.assign(player, { fx: 'pick', stamp: 2 })
    for (const tick of [1, 2, 2]) haptics.driveRumble(back, player, tick, 2, 390)
    await next()
    assert.equal(radio.reports.length, 1)
  })
}

for (const twin of [false, true]) {
  test('fresh native input stays with the radio driver through a signal gap' + (twin ? ' beside a twin' : ''), async t => {
    const { controls, frame, raw, radio, support, haptics, devices, cameras } = await mirroredRace(t)
    const first = frame(0, {})
    const seat = controls.connection(0, first)
    const output = haptics.rumbleAdapter(first[0])
    const other = pad(1)
    let nativePulses = 0
    raw.vibrationActuator = { pulse() { nativePulses++; return true } }
    if (twin) devices.push(other)
    const held = { 6: 210 }
    frame(16, held)
    other.buttons[6].value = .63
    const input = (i, pair) => controls.read(i, true, pair)
    const wait = frame(300, null, held)
    assert.equal(wait[0].awaitingInput, true)
    assert.equal(await haptics.testRumble(wait[0], 2), false)
    const live = frame(316, null, { 6: 157, 9: 128 })
    assert.equal(live.length, twin ? 2 : 1)
    assert.equal(controls.connection(0, live), seat)
    assert.deepEqual(input(0, live), controls.padActions())
    assert.deepEqual(cameras, [])
    assert.equal(support.label(live[0]), '')
    assert.equal(haptics.rumbleAdapter(live[0]), undefined)
    assert.equal(await haptics.testRumble(live[0], 2), true)
    assert.equal(nativePulses, 1)
    assert.equal(radio.reports.length, 0)
    frame(332, null, {})
    const press = { 6: 184, 9: 128 }
    const fallback = frame(348, null, press)
    assert.equal(input(0, fallback).gas, 184 / 255)
    assert.equal(input(1, fallback).brake, twin ? .63 : false)
    const returning = frame(364, press)
    assert.equal(controls.connection(0, returning), seat)
    assert.deepEqual(input(0, returning), controls.padActions())
    assert.deepEqual(cameras, [0])
    assert.equal(haptics.rumbleAdapter(returning[0]), output)
    frame(380, {})
    const back = frame(396, held)
    assert.equal(input(0, back).gas, 210 / 255)
    assert.equal(input(1, back).gas, 0)
    assert.equal(input(1, back).brake, twin ? .63 : false)
  })
}

test('ambiguous pre-granted controllers stay unbound until explicit assignment', async t=>{
  const first=sony(), second=sony(), a=pad(0), b=pad(1)
  const { hid, support, read, haptics: { rumbleAdapter } } = await setup(t,[first,second],[a,b])
  assert.deepEqual(read(), [a,b])
  assert.ok(!first.opened && !second.opened)
  hid.chosen=second
  await support.select(b)
  assert.ok(rumbleAdapter(b))
  assert.equal(rumbleAdapter(a),undefined)
  await support.select(a)
  assert.equal(rumbleAdapter(a),undefined)
  assert.ok(rumbleAdapter(b))
})

test('releasing one identical controller keeps only the other driver linked across a blur', async t => {
  const first = sony(), second = sony(), a = pad(0), b = pad(1), grants = [first, second]
  const { support, hid, settings, read, connect, haptics } = await setup(t, grants, [a, b], {})
  for (const [radio, local] of [[first, a], [second, b]]) {
    hid.chosen = radio
    await support.select(local)
    radio.emit({})
  }
  read()
  await support.select(a)
  assert.deepEqual(settings.sony, [second.productId])
  support.suspend('blur')
  await next()
  support.resume()
  await next()
  second.emit({ 6: 255 })
  const [left, right] = read()
  assert.equal(left, a)
  assert.equal(haptics.rumbleAdapter(left), undefined)
  assert.ok(haptics.rumbleAdapter(right))
  assert.equal(right.buttons[7].value, 1)
  assert.equal(second.opens, 2)
  grants.pop()
  connect(first)
  await next()
  assert.equal(first.opens, 1)
  assert.equal(first.opened, false)
  await support.select(right)
  assert.deepEqual(settings.sony, [])
})

test('USB restoration requires explicit assignment and cannot mix Sony generations', async t=>{
  const usb=sony(2), ps5=pad(1)
  const ps4={...pad(3),id:'DualShock 4'}
  const { hid, support, haptics: { rumbleAdapter } } = await setup(t,[usb],[ps4,ps5])
  assert.equal(rumbleAdapter(ps5),undefined)
  hid.chosen=usb
  await support.select(ps4)
  assert.equal(rumbleAdapter(ps4),undefined)
  await support.select(ps5)
  assert.ok(rumbleAdapter(ps5))
})

test('explicit opt-out stops the motors, detaches enhanced input and waits for the actual close', async t => {
  const radio = sony(), local = pad(3), pads = [local]
  const stop = Promise.withResolvers(), closing = Promise.withResolvers()
  const { hid, support, settings, read, connect, haptics: { rumbleAdapter, testRumble } } = await setup(t, [radio], pads, {})
  hid.chosen = radio
  await support.select(local)
  radio.emit({6: 255})
  const view = read()[0]
  assert.equal(view.buttons[7].value, 1)
  radio.sendReport = async (id, bytes) => {
    radio.reports.push([id, bytes])
    if (!bytes[4] && !bytes[5]) await stop.promise
  }
  radio.closing = closing.promise
  const pulse = testRumble(view, 3)
  await next()
  const result = support.select(view)
  assert.deepEqual(settings.sony, [])
  assert.equal(rumbleAdapter(view), undefined)
  assert.equal(support.active(), true)
  assert.equal(radio.closes, 0)
  assert.equal(radio.reports.length, 2)
  assert.deepEqual([...radio.reports[1][1].slice(4, 6)], [0, 0])
  radio.emit({6: 0})
  assert.equal(view.buttons[7].value, 1)
  assert.deepEqual(read(), [local])
  stop.resolve()
  await next()
  assert.equal(radio.closes, 1)
  assert.equal(support.active(), true)
  closing.resolve()
  assert.match(await result, /libéré/)
  await pulse
  assert.equal(support.active(), false)
  assert.equal(radio.opened, false)
  support.suspend('hidden')
  support.resume()
  connect(radio)
  await next()
  assert.equal(radio.opens, 1)
  await support.select(local)
  assert.equal(radio.opens, 2)
})

test('releasing every handle cancels late choices, pending opens and unused virtual controllers', async t => {
  const radio = sony(), choice = Promise.withResolvers(), opening = Promise.withResolvers()
  let changes = 0
  const {hid, support, settings, read, connect} = await setup(t, [radio], [], {}, () => changes++)
  hid.requestDevice = () => choice.promise
  const selecting = support.select(null)
  await support.release()
  choice.resolve([radio])
  await selecting
  assert.equal(radio.opens, 0)
  radio.opening = opening.promise
  const delayed = support.select(null)
  await next()
  assert.equal(support.active(), true)
  const releasing = support.release()
  opening.resolve()
  await Promise.all([releasing, delayed])
  assert.equal(radio.opened, false)
  assert.equal(radio.closes, 1)
  assert.equal(support.active(), false)
  await support.select(null)
  assert.equal(support.active(), true)
  assert.deepEqual(read(), [])
  await Promise.all([support.release(), support.release()])
  assert.equal(radio.opened, false)
  assert.equal(radio.closes, 2)
  assert.ok(changes > 0)
  radio.emit({1: 0})
  assert.deepEqual(read(), [])
  assert.deepEqual(settings.sony, [])
  connect(radio)
  await next()
  assert.equal(radio.opens, 2)
})

test('a background tab never opens a grant and cannot restore a preference cleared by another tab', async t => {
  const radio = sony()
  const { support, connect, read, settings, document } = await setup(t, [radio], [], undefined, undefined, true)
  connect(radio)
  await next()
  assert.equal(radio.opens, 0)
  document.hidden = false
  support.resume()
  await next()
  radio.emit({6: 255})
  assert.equal(read()[0].buttons[7].value, 1)
  support.suspend('hidden')
  connect(radio)
  await next()
  assert.equal(radio.opened, false)
  assert.deepEqual(read(), [])
  settings.sony = []
  support.resume()
  await next()
  assert.equal(radio.opens, 1)
  assert.deepEqual(read(), [])
})

function syncSony({ support, settings }, ids = []) {
  const before = settings.sony
  settings.sony = ids
  support.sync(before)
}

test('a cross-tab opt-out retires only the removed model and cannot be undone by a late choice', async t => {
  const radio = sony(), edge = Object.assign(sony(), { productId: 0x0df2 })
  const local = pad(0), other = { ...pad(1), id: 'DualSense Edge' }
  const session = await setup(t, [radio, edge], [local, other], {})
  const { support, hid, read, settings, haptics, connect } = session
  for (const [device, slot] of [[radio, local], [edge, other]]) {
    hid.chosen = device
    await support.select(slot)
    device.emit({ 6: 210 })
  }
  assert.deepEqual(read().map(p => p.buttons[7].value), [210 / 255, 210 / 255])
  const late = sony(), choice = Promise.withResolvers()
  hid.requestDevice = () => choice.promise
  const selecting = support.select(null)
  syncSony(session, [edge.productId])
  assert.equal(haptics.rumbleAdapter(local), undefined)
  assert.ok(haptics.rumbleAdapter(other))
  choice.resolve([late])
  await selecting
  connect(radio)
  await next()
  assert.equal(late.opens, 0)
  assert.equal(radio.opens, 1)
  assert.equal(radio.opened, false)
  assert.equal(getEventListeners(radio, 'inputreport').length, 0)
  radio.emit({ 6: 255 })
  edge.emit({ 6: 127 })
  assert.equal(read()[0], local)
  assert.equal(read()[1].buttons[7].value, 127 / 255)
  assert.deepEqual(settings.sony, [edge.productId])
})

test('storage changes leave unrelated opens intact and retire a revoked open as soon as it settles', async t => {
  const radio = sony(), opening = Promise.withResolvers()
  radio.opening = opening.promise
  const session = await setup(t, [radio], [], { sony: [radio.productId, 0x0df2] })
  assert.equal(radio.opens, 1)
  syncSony(session, [radio.productId])
  assert.equal(session.support.active(), true)
  syncSony(session)
  opening.resolve()
  await next()
  assert.equal(radio.closes, 1)
  assert.equal(session.support.active(), false)
  assert.deepEqual(session.settings.sony, [])
})

test('fast focus restoration waits for close and keeps the original seat neutral until a fresh packet', async t => {
  const radio = sony(), local = pad(4), pads = [local], closing = Promise.withResolvers()
  const { hid, support, read, haptics: { rumbleAdapter, stopRumble, testRumble } } = await setup(t, [radio], pads, {})
  hid.chosen = radio
  await support.select(local)
  const pulse = testRumble(local, 2)
  pads.pop()
  assert.equal(support.alive(local), true)
  assert.equal(read()[0].index, local.index)
  assert.equal(read()[0].buttons[7].value, 0)
  radio.emit({6: 255})
  assert.equal(read()[0].buttons[7].value, 1)
  radio.closing = closing.promise
  support.suspend('blur')
  support.suspend('hidden')
  support.resume()
  await next()
  assert.equal(radio.opens, 1)
  assert.equal(radio.closes, 1)
  assert.equal(read()[0].buttons[7].value, 0)
  closing.resolve()
  await next()
  await pulse
  assert.equal(radio.opens, 2)
  assert.equal(read()[0].index, local.index)
  assert.equal(read()[0].buttons[7].value, 0)
  radio.emit({6: 192})
  assert.equal(read()[0].buttons[7].value, 192 / 255)
  assert.ok(rumbleAdapter(local))
  stopRumble(local.index)
  await next()
  assert.equal(radio.opened, false)
})

test('a chooser may blur the page, but hiding it cancels the pending selection', async t => {
  const radio = sony(), local = pad(1)
  const {hid, support} = await setup(t, [radio], [local], {})
  hid.chosen = radio
  const first = support.select(local)
  support.suspend('blur')
  await next()
  assert.equal(radio.opens, 0)
  support.resume()
  await first
  assert.equal(radio.opens, 1)
  await support.release()
  const second = support.select(local)
  support.suspend('blur')
  await next()
  support.suspend('hidden')
  support.resume()
  await second
  assert.equal(radio.opens, 1)
  assert.equal(support.busy(), false)
})

test('a virtual grant without a valid enhanced report expires and cannot create a phantom seat', async t => {
  t.mock.timers.enable({apis: ['setTimeout']})
  const radio = sony()
  const {hid, support, read, settings} = await setup(t, [radio], [], {})
  hid.chosen = radio
  await support.select(null)
  assert.equal(radio.opened, true)
  t.mock.timers.tick(2000)
  await next()
  assert.equal(radio.opened, false)
  assert.equal(settings.sony, undefined)
  radio.emit({6: 255})
  assert.deepEqual(read(), [])
  let testing = true
  await support.select(null, () => testing)
  testing = false
  radio.emit({6: 255})
  await next()
  assert.equal(radio.opened, false)
  assert.deepEqual(read(), [])
})

test('an old native trigger sample cannot latch after release and new native inputs work immediately', async t => {
  const radio = sony(), local = pad(2)
  const {hid, support, read} = await setup(t, [radio], [local], {})
  hid.chosen = radio
  await support.select(local)
  local.buttons[7].value = .8
  local.buttons[0].pressed = true
  radio.emit({6: 128})
  assert.equal(read()[0].buttons[7].value, 128 / 255)
  await support.release()
  assert.equal(read()[0].buttons[7].value, 0)
  assert.equal(read()[0].buttons[0].pressed, false)
  local.buttons[7].value = .3
  local.buttons[0].pressed = false
  assert.equal(read()[0], local)
  assert.equal(read()[0].buttons[7].value, .3)
})

test('a failed close stays visible, can be retried and never silently reopens', async t => {
  const radio = sony()
  const {support, connect} = await setup(t, [radio], [])
  radio.closing = Promise.reject(Error('Busy'))
  assert.match(await support.release(), /impossible/)
  assert.equal(support.active(), true)
  connect(radio)
  await next()
  assert.equal(radio.opens, 1)
  radio.closing = null
  assert.match(await support.release(), /libéré/)
  assert.equal(support.active(), false)
  assert.equal(radio.opened, false)
})

test('a radio reconnecting before its close finishes reopens exactly once', async t => {
  const radio = sony(), closing = Promise.withResolvers()
  const {disconnect, connect, read} = await setup(t, [radio], [])
  radio.emit({})
  radio.closing = closing.promise
  disconnect(radio)
  connect(radio)
  await next()
  assert.equal(radio.opens, 1)
  closing.resolve()
  await next()
  radio.emit({1: 0})
  assert.equal(radio.opens, 2)
  assert.equal(read().length, 1)
  assert.equal(read()[0].axes[0], -1)
})

test('a returning tab retries a busy grant and cancels the wait immediately on explicit release', async t => {
  t.mock.timers.enable({apis: ['setTimeout']})
  const radio = sony(), local = pad(0)
  const {hid, support, read} = await setup(t, [radio], [local], {})
  hid.chosen = radio
  await support.select(local)
  radio.emit({6: 255})
  support.suspend('blur')
  await next()
  const open = radio.open.bind(radio)
  let busy = true, attempts = 0
  radio.open = () => {
    attempts++
    if (busy) throw new DOMException('Controller in use', 'NetworkError')
    return open()
  }
  support.resume()
  await next()
  assert.equal(attempts, 1)
  assert.equal(read()[0].awaitingInput, true)
  busy = false
  t.mock.timers.tick(120)
  await next()
  assert.equal(attempts, 2)
  assert.equal(read()[0].awaitingInput, true)
  radio.emit({6: 255})
  assert.equal(read()[0].awaitingInput, undefined)
  assert.equal(read()[0].buttons[7].value, 1)
  support.suspend('blur')
  await next()
  busy = true
  support.resume()
  await next()
  assert.equal(attempts, 3)
  await support.release()
  t.mock.timers.tick(2000)
  await next()
  assert.equal(attempts, 3)
  assert.equal(radio.opened, false)
})

test('pagehide forces a pending stop to complete and restores a virtual seat without duplicating its mirror', async t => {
  const radio = sony(), pads = [pad(2)], stalled = Promise.withResolvers()
  const { support, read, haptics: { testRumble } } = await setup(t, [radio], pads)
  radio.emit({6: 255})
  const [first] = read()
  assert.notEqual(first.index, pads[0].index)
  const send = radio.sendReport.bind(radio)
  radio.sendReport = (id, bytes) => {
    send(id, bytes)
    return stalled.promise
  }
  const pulse = testRumble(first, 2)
  support.suspend('blur')
  support.suspend('hidden')
  support.suspend('pagehide')
  await next()
  assert.equal(radio.opened, false)
  assert.equal(radio.closes, 1)
  assert.equal(radio.reports.length, 2)
  assert.deepEqual([...radio.reports.at(-1)[1].slice(4, 6)], [0, 0])
  support.resume()
  assert.deepEqual(read().map(p => p.index), [first.index])
  await next()
  assert.deepEqual(read().map(p => p.index), [first.index])
  assert.ok(read()[0].awaitingInput)
  radio.emit({1: 0})
  stalled.resolve()
  await pulse
  await next()
  assert.equal(radio.reports.length, 2)
  assert.deepEqual(read().map(p => p.index), [first.index])
  assert.equal(read()[0].axes[0], -1)
})

test('manual selection can supersede a remembered open without racing it or leaking its handle', async t => {
  const radio = sony(), local = pad(1), opening = Promise.withResolvers()
  radio.opening = opening.promise
  const {hid, support, read} = await setup(t, [radio], [local])
  hid.chosen = radio
  const manual = support.select(local)
  await next()
  assert.equal(radio.opens, 1)
  opening.resolve()
  assert.match(await manual, /Sony actif/)
  radio.emit({6: 127})
  assert.equal(read()[0].buttons[7].value, 127 / 255)
  assert.equal(radio.opens - radio.closes, 1)
  await support.release()
  assert.equal(radio.opens, radio.closes)
})

test('light trigger pressure cannot leak from a frozen interface between polls on release', async t => {
  const radio = sony(), local = pad(2)
  const {hid, support, read} = await setup(t, [radio], [local], {})
  hid.chosen = radio
  await support.select(local)
  radio.emit({})
  local.buttons[7].value = .08
  local.buttons[6].value = .05
  await support.release()
  assert.equal(read()[0].buttons[7].value, 0)
  assert.equal(read()[0].buttons[6].value, 0)
  local.buttons[7].value = .09
  assert.equal(read()[0], local)
})

test('losing focus between the first motor write and the first enhanced input preserves the seat', async t => {
  const radio = sony(), local = pad(1), pads = [local]
  const { hid, support, read, haptics: { testRumble } } = await setup(t, [radio], pads, {})
  hid.chosen = radio
  await support.select(local)
  const pulse = testRumble(local, 3)
  support.suspend('blur')
  pads.pop()
  await next()
  await pulse
  assert.equal(radio.opened, false)
  support.resume()
  assert.equal(read()[0]?.index, local.index)
  await next()
  assert.equal(radio.opened, true)
  radio.emit({6: 128})
  assert.equal(read()[0].index, local.index)
  assert.equal(read()[0].buttons[7].value, 128 / 255)
})

for (const axis of [0, 1, 2, 3]) {
  test('a released Sony handle cannot restore stale input on axis ' + axis, async t => {
    const radio = sony(), local = pad(0)
    local.axes[axis] = .8
    const { hid, support, read } = await setup(t, [radio], [local], {})
    hid.chosen = radio
    await support.select(local)
    radio.emit({})
    read()
    await support.release()
    assert.equal(read()[0].axes[axis], 0)
  })

  test('independent movement on axis ' + axis + ' keeps a second Sony seat', async t => {
    const radio = sony(), local = pad(0)
    local.axes[axis] = .8
    const { read, root } = await setup(t, [radio], [local])
    let now = 0
    root.performance.now = () => now
    radio.emit({})
    assert.equal(read().length, 1)
    now = 39
    assert.equal(read().length, 1)
    now = 40
    const pair = read()
    assert.equal(pair.length, 2)
    assert.equal(pair[0].axes[axis], .8)
    assert.equal(pair[0], local)
  })
}

for (const slot of [0, 1]) for (const control of ['stick', 'pedal'])
test('retiring Bluetooth respects the ' + control + ' threshold on profile ' + slot, async t => {
  const profiles = defaultBindings()
  profiles[slot].deadzone = .04
  profiles[slot].triggerZone = .005
  const radio = sony(), local = pad(2)
  if (control === 'stick') local.axes[0] = .11
  else local.buttons[7].value = .02
  assert.equal(driving(local, profiles[slot]), true)
  const { hid, support, read } = await setup(t, [radio], [local], { bindings: profiles })
  hid.chosen = radio
  await support.select(local)
  radio.emit({})
  assert.equal(driving(read()[0], profiles[slot]), false)
  await support.release()
  assert.equal(driving(read()[0], profiles[slot]), false)
})

test('disposing a session stops active Sony output once, keeps preferences and detaches listeners', async t => {
  let changes = 0
  const radio = sony(), local = pad(0)
  const session = await setup(t, [radio], [local], {}, () => changes++)
  const { hid, support, read, settings, abort, haptics } = session
  hid.chosen = radio
  await support.select(local)
  radio.emit({6: 255})
  const view = read()[0]
  const pulse = haptics.testRumble(view, 2)
  assert.equal(radio.reports.length, 1)
  const before = changes
  abort()
  abort()
  assert.equal(radio.reports.length, 2)
  assert.deepEqual([...radio.reports[1][1].slice(4, 6)], [0, 0])
  assert.equal(getEventListeners(radio, 'inputreport').length, 0)
  for (const event of ['connect', 'disconnect']) assert.equal(getEventListeners(hid, event).length, 0)
  assert.equal(await pulse, undefined)
  await next()
  assert.equal(radio.closes, 1)
  assert.equal(support.active(), false)
  assert.deepEqual(settings.sony, [radio.productId])
  assert.deepEqual(read(), [])
  assert.equal(changes, before)
  session.connect(radio)
  support.resume()
  await next()
  assert.equal(radio.opens, 1)
})

for (const mode of ['immediate', 'delayed', 'cancelled']) {
  test('remounting in the same window waits for the Sony handle to close ' + mode, async t => {
    const { window, settings, abort, radio, frame } = await nativeRadio(t, null)
    frame(0, {})
    const closing = Promise.withResolvers()
    if (mode !== 'immediate') radio.closing = closing.promise
    abort()
    const lifetime = new AbortController()
    t.after(() => lifetime.abort())
    const owner = { window, settings, signal: lifetime.signal }
    const controls = createControls(owner)
    const support = sonySupport({ ...owner, controls, save() {} })
    await next()
    if (mode !== 'immediate') assert.equal(radio.opens, 1)
    if (mode === 'cancelled') await support.release()
    closing.resolve()
    await next()
    radio.emit({})
    const live = mode !== 'cancelled'
    assert.equal(radio.opened, live)
    assert.equal(radio.opens, 1 + Number(live))
    assert.equal(radio.closes, 1)
    assert.equal(support.apply([]).length, Number(live))
    assert.equal(getEventListeners(radio, 'inputreport').length, Number(live))
  })
}

test('another session cannot claim or close an opening controller', async t => {
  const radio = sony(), opening = Promise.withResolvers()
  radio.opening = opening.promise
  const first = await setup(t, [radio], [])
  const second = await setup(t, [radio], [])
  assert.equal(radio.opens, 1)
  opening.resolve()
  await next()
  radio.emit({})
  assert.equal(first.read().length, 1)
  assert.equal(second.read().length, 0)
  second.abort()
  assert.equal(radio.closes, 0)
  assert.equal(radio.opened, true)
})

for (const stage of ['requestDevice', 'open'])
  test('disposing during a pending Sony ' + stage + ' cannot reactivate the session', async t => {
    const radio = sony(), wait = Promise.withResolvers()
    const { hid, support, settings, abort } = await setup(t, [radio], [], {})
    if (stage === 'open') {
      hid.chosen = radio
      radio.opening = wait.promise
    } else hid.requestDevice = () => wait.promise
    const selected = support.select(null)
    await next()
    abort()
    wait.resolve([radio])
    await selected
    await next()
    assert.equal(support.active(), false)
    assert.equal(support.busy(), false)
    assert.equal(radio.opens, stage === 'open' ? 1 : 0)
    assert.equal(radio.closes, radio.opens)
    assert.equal(settings.sony, undefined)
  })

for (const direct of [true, false])
  test('a Bluetooth input gap neutralizes the same seat until fresh reports resume' + (direct ? ' after native handoff' : ' on a restored grant'), async t => {
    const radio = sony(), local = pad(1), pads = direct ? [local] : []
    const { hid, root, support, controls, disconnect } = await setup(t, [radio], pads, direct ? {} : undefined)
    const changes = []
    const poll = controls.bind({
      menu: () => false, transform: support.apply, alive: support.alive,
      changed: (count, lost) => changes.push([count, lost]),
    })
    let now = 0
    root.performance.now = () => now
    const frame = ms => controls.read(0, false, poll(now = ms))
    if (direct) {
      hid.chosen = radio
      await support.select(local)
    }
    radio.emit({})
    frame(0)
    radio.emit({ 1: 255, 6: 255 })
    assert.equal(frame(16).gas, 1)
    now = direct ? 330 : 3300
    if (direct) {
      pads.pop()
      root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: local }))
    }
    assert.deepEqual(frame(now), controls.padActions())
    await next()
    assert.deepEqual(changes, [[1, false]])
    assert.equal(radio.closes, 0)
    assert.equal(getEventListeners(radio, 'inputreport').length, 1)
    radio.emit({})
    frame(now + 70)
    radio.emit({ 1: 0, 6: 192 })
    const resumed = frame(now + 16)
    assert.equal(resumed.gas, 192 / 255)
    assert.equal(resumed.steer, -1)
    assert.deepEqual(changes, [[1, false]])
    assert.equal(radio.opens, 1)
    assert.deepEqual(frame(now + 384), controls.padActions())
    disconnect(radio)
    frame(now + 1)
    await next()
    assert.deepEqual(changes, [[1, false], [0, true]])
    assert.equal(radio.closes, 1)
    assert.equal(getEventListeners(radio, 'inputreport').length, 0)
  })

test('an enhanced report replacing a single neutral native mirror keeps the current seat', async t => {
  const radio = sony(), local = pad(0), pads = [local]
  const { controls, support } = await setup(t, [radio], pads)
  const changes = []
  const poll = controls.bind({
    menu: () => false, transform: support.apply, alive: support.alive,
    changed: (count, lost) => changes.push([count, lost]),
  })
  const seat = controls.connection(0, poll(0))
  radio.emit({ 6: 230 })
  const handoff = poll(16)
  assert.equal(controls.connection(0, handoff), seat)
  assert.deepEqual(changes, [[1, false]])
  assert.deepEqual(controls.read(0, false, handoff), controls.padActions())
  radio.emit({})
  poll(32)
  radio.emit({ 6: 170 })
  assert.equal(controls.read(0, false, poll(48)).gas, 170 / 255)
  local.axes[0] = 1
  const pair = poll(64)
  assert.equal(controls.connected(1, pair), local)
  assert.equal(controls.connection(0, pair), seat)
  assert.equal(controls.read(0, false, pair).gas, 170 / 255)
  assert.deepEqual(changes, [[1, false], [2, false]])
})

test('only a single neutral native sample is marked as the Bluetooth mirror', async t => {
  const radio = sony(), first = pad(0), second = pad(1), pads = [first, second]
  const { read, support } = await setup(t, [radio], pads)
  radio.emit({})
  const mixed = read()
  assert.equal(mixed.length, 3)
  assert.equal(mixed[2].mirror, undefined)
  pads.pop()
  assert.equal(read()[0].mirror, first)
  support.suspend('blur')
  support.resume()
  assert.equal(read()[0].mirror, first)
  await next()
  radio.emit({})
  assert.equal(read()[0].mirror, first)
  first.axes[0] = 1
  assert.equal(read()[1].mirror, undefined)
  first.axes[0] = 0
  assert.equal(read()[1].mirror, undefined)
  pads.pop()
  assert.equal(read()[0].mirror, undefined)
})

for (const survivor of [0, 1]) {
  test('each active native pad stays independent when its same-model peer leaves, slot ' + survivor, async t => {
    const radio = sony(), pads = [pad(0, 1), pad(1)]
    pads[1].buttons[7].value = .55
    const { read, support, haptics: { rumbleAdapter } } = await setup(t, [radio], pads)
    radio.emit({ 1: 0 })
    const mixed = read()
    assert.equal(mixed.length, 3)
    const enhanced = mixed[2]
    assert.equal(enhanced.mirror, undefined)
    const local = pad(survivor)
    pads.splice(0, 2, local)
    assert.deepEqual(read(), [local, enhanced])
    assert.equal(enhanced.mirror, undefined)
    assert.equal(rumbleAdapter(local), undefined)
    assert.ok(rumbleAdapter(enhanced))
    local.axes[0] = 1
    assert.deepEqual(read(), [local, enhanced])
    local.axes[0] = 0
    support.suspend('blur')
    support.resume()
    assert.equal(read().length, 2)
    await next()
    radio.emit({})
    assert.equal(read()[0], local)
    assert.equal(read().length, 2)
  })
}

test('only prior motion on the surviving slot prevents a neutral mirror', async t => {
  const radio = sony(), moving = pad(1, 1), still = pad(3), pads = [moving, still]
  const { read } = await setup(t, [radio], pads)
  radio.emit({})
  assert.equal(read().length, 3)
  pads.shift()
  const [enhanced] = read()
  assert.equal(enhanced.mirror, still)
  pads[0] = pad(1)
  assert.equal(read()[0].mirror, pads[0])
})

async function nativeRadio(t, local, menu = () => false) {
  const radio = sony()
  const session = await setup(t, [radio], local ? [local] : [], local ? {} : undefined)
  const { controls, support, root, hid } = session
  let now = 0
  root.performance.now = () => now
  if (local) {
    hid.chosen = radio
    await support.select(local)
  }
  const changes = [], actions = []
  const poll = controls.bind({
    menu, view: () => menu() ? 'home' : 'race', unlock: () => {},
    suspend: support.suspend, resume: support.resume,
    transform: support.apply, alive: support.alive, nav: action => actions.push(action),
    changed: (count, lost, pads, driverLost) => changes.push([count, lost, driverLost]),
  })
  function frame(ms, packet) {
    now = ms
    if (packet) radio.emit(packet)
    return poll(ms)
  }
  return { ...session, changes, actions, radio, frame }
}

for (const direct of [false, true]) {
  test('a late disconnect reports the physical loss without pausing the same driver twice ' +
    (direct ? 'with a native slot' : 'without a native slot'), async t => {
    const { changes, frame, radio, disconnect, navigator } = await nativeRadio(t, direct ? pad(0) : null)
    frame(0, {})
    if (direct) navigator.getGamepads().length = 0
    frame(300)
    frame(1801)
    await next()
    frame(2100)
    assert.deepEqual(changes.at(-1), [0, false, true])
    disconnect(radio)
    frame(4000)
    assert.deepEqual(changes, [[1, false, false], [0, false, true], [0, true, false]])
  })

  test('pairing follows usable input through a two-second gap ' + (direct ? 'on a direct pad' : 'on a restored grant'), async t => {
    const session = await nativeRadio(t, direct ? pad(0) : null, () => true)
    const { controls, frame, document, support, settings, radio, haptics } = session
    const label = {}
    document.querySelectorAll = () => [{ dataset: {}, querySelector: () => label }]
    const { pairing, showPairing } = createPairing(session)
    pairing(() => {}, () => '', () => '')
    const start = frame(0, {})
    const seat = controls.connection(0, start)
    showPairing(start)
    assert.match(label.textContent, /Connectée/)
    assert.equal(support.label(start[0]), 'Sony actif')
    const [gap] = frame(300)
    assert.equal(support.label(gap), '')
    await support.select(start[0])
    assert.equal(radio.opened, true)
    assert.equal(haptics.canRumble(gap), false)
    assert.equal(await haptics.testRumble(gap, 2), false)
    frame(1801)
    await next()
    const waiting = frame(2000)
    assert.equal(controls.connection(0, waiting), undefined)
    assert.equal(controls.connected(0, waiting).index, start[0].index)
    showPairing(waiting)
    assert.match(label.textContent, /attente/i)
    assert.equal(support.label(waiting[0]), '')
    assert.equal(haptics.canRumble(waiting[0]), false)
    assert.equal(await haptics.testRumble(waiting[0], 2), false)
    assert.equal(radio.reports.length, 0)
    // A click may have started before the automatic reopen.
    await support.select(start[0])
    await support.select(waiting[0])
    assert.equal(radio.opened, true)
    assert.equal(radio.opens, 2)
    const recovered = frame(2016, {})
    assert.equal(controls.connection(0, recovered), seat)
    showPairing(recovered)
    assert.match(label.textContent, /Connectée/)
    assert.equal(support.label(recovered[0]), 'Sony actif')
    assert.equal(haptics.canRumble(recovered[0]), true)
    await support.select(waiting[0])
    assert.deepEqual(settings.sony, [radio.productId])
    await support.select(recovered[0])
    assert.equal(radio.opened, false)
    assert.deepEqual(settings.sony, [])
  })

  test('a paired but silent DualSense reopens with backoff and recovers the same seat ' +
    (direct ? 'over a frozen native sample' : 'without a native slot'), async t => {
    const { controls, radio, changes, frame } = await nativeRadio(t, direct ? pad(0, 1) : null)
    const start = frame(0, {})
    const seat = controls.connection(0, start)
    assert.equal(start[0].sony, true)
    const drive = { 1: 0, 6: 255, 8: 0x18 }
    assert.equal(controls.read(0, false, frame(16, drive)).gas, 1)
    const wait = async (ms, opens) => {
      const pads = frame(ms)
      assert.equal(pads.length, 1)
      assert.equal(pads[0].index, start[0].index)
      assert.equal(pads[0].sony, true)
      assert.equal(pads[0].awaitingInput, true)
      assert.deepEqual(controls.read(0, false, pads), controls.padActions())
      await next()
      assert.equal(radio.opens, opens)
      assert.equal(radio.closes, opens - 1)
      assert.equal(getEventListeners(radio, 'inputreport').length, 1)
    }
    await wait(330, 1)
    await wait(1831, 2)
    await wait(3332, 3)
    await wait(5100, 3)
    await wait(6333, 4)
    assert.deepEqual(controls.read(0, false, frame(6500, drive)), controls.padActions())
    frame(6516, {})
    const recovered = frame(6532, drive)
    assert.equal(controls.connection(0, recovered), seat)
    assert.equal(controls.read(0, false, recovered).gas, 1)
    assert.equal(controls.read(0, false, recovered).steer, -1)
    assert.equal(controls.read(0, false, recovered).use, true)
    // The seat survives all retries. Report one interruption to the
    // local race, then restore its controller count without a new seat.
    assert.deepEqual(changes, [[1, false, false], [0, false, true], [1, false, false]])
    assert.equal(radio.reports.length, 0)
  })
}

test('a newly active Chrome slot can drive after a virtual grant stalls under a different name', async t => {
  const { controls, frame, navigator } = await nativeRadio(t, null)
  const [radio] = frame(0, {})
  const raw = pad(2, 1)
  assert.notEqual(raw.id, radio.id)
  frame(300)
  frame(1801)
  await next()
  navigator.getGamepads()[2] = raw
  const pair = frame(1820)
  const waiting = controls.connected(0, pair, false)
  assert.equal(waiting.nativeMatch, raw.index)
  assert.equal(controls.read(0, false, pair).steer, 0)
  raw.axes[0] = 0
  frame(1836)
  assert.equal(waiting.nativeMatch, undefined)
  raw.buttons[7].value = .8
  const live = frame(1852)
  assert.equal(controls.connected(0, live, false), raw)
  assert.equal(controls.read(0, false, live).gas, .8)
})

test('a virtual seat ignores established, ambiguous and wrong-product native matches', async t => {
  const { frame, navigator } = await nativeRadio(t, null)
  const pads = navigator.getGamepads()
  pads.push(pad(0, 1))
  frame(0, {})
  const waiting = () => frame(300).find(p => p.awaitingInput)
  assert.equal(waiting().nativeMatch, undefined)
  pads.push(pad(1, 1))
  assert.equal(waiting().nativeMatch, undefined)
  pads.splice(0, 2, { ...pad(2, 1), id: 'DualSense Edge (Vendor: 054c Product: 0df2)' })
  assert.equal(waiting().nativeMatch, undefined)
})

test('manual release returns a neutral native slot before its next press, including during recovery', async t => {
  for (const releaseAt of [20, 300, 1850]) {
    const local = pad(0)
    const { controls, support, frame, changes } = await nativeRadio(t, local)
    frame(0, {})
    if (releaseAt >= 300) frame(300)
    if (releaseAt >= 1850) {
      frame(1835)
      await next()
    }
    frame(releaseAt)
    await support.release()
    assert.equal(frame(releaseAt + 10)[0], local)
    local.buttons[7].value = .7
    assert.equal(controls.read(0, false, frame(releaseAt + 40)).gas, .7)
    assert.deepEqual(changes, [[1, false, false]])
  }
})

for (const reason of ['storage event', 'settings change', 'missing grant', 'HID disconnect']) {
  test('a neutral native controller works on refocus after a ' + reason, async t => {
    const local = pad(0)
    const session = await nativeRadio(t, local)
    const { frame, root, hid, settings, controls, radio, changes } = session
    frame(0, {})
    root.dispatchEvent(new Event('blur'))
    await next()
    if (reason === 'storage event') syncSony(session)
    else if (reason === 'settings change') settings.sony = []
    else if (reason === 'HID disconnect') session.disconnect(radio)
    else hid.getDevices = async () => []
    root.dispatchEvent(new Event('focus'))
    frame(17)
    await next()
    assert.equal(frame(30)[0], local)
    assert.equal(frame(7000)[0], local)
    local.buttons[7].value = .85
    assert.equal(controls.read(0, false, frame(7016)).gas, .85)
    assert.equal(radio.opens, 1)
    assert.deepEqual(changes, [[1, false, false]])
  })
}

test('an opt-out during a radio gap returns neutral input but keeps stale native pedals blocked', async t => {
  for (const held of [false, true]) {
    const local = pad(0)
    if (held) local.buttons[7].value = .8
    const session = await nativeRadio(t, local)
    const { frame, controls, radio } = session
    frame(0, {})
    frame(300)
    syncSony(session)
    await next()
    assert.equal(radio.opened, false)
    assert.deepEqual(frame(320, { 6: 255 }), held ? [] : [local])
    local.buttons[7].value = 0
    assert.equal(frame(340)[0], local)
    local.buttons[7].value = .7
    assert.equal(controls.read(0, false, frame(360)).gas, .7)
  }
})

test('a silently closed handle must still be the same granted device before reopening', async t => {
  const { radio, frame, changes } = await nativeRadio(t, pad(2))
  frame(0, {})
  radio.opened = false
  assert.equal(frame(16)[0].awaitingInput, true)
  await next()
  assert.equal(radio.opens, 2)
  radio.opened = false
  for (let ms = 32; ms < 1500; ms += 16) assert.equal(frame(ms)[0].awaitingInput, true)
  await next()
  assert.equal(radio.opens, 2)
  assert.equal(frame(1520)[0].awaitingInput, true)
  await next()
  assert.equal(radio.opens, 3)
  assert.equal(frame(1536, {})[0].awaitingInput, undefined)
  assert.deepEqual(changes, [[1, false, false]])
})

test('native motion works while the radio closes and while its replacement waits for input', async t => {
  const local = pad(0, 1)
  const { radio, frame, changes } = await nativeRadio(t, local)
  const closing = Promise.withResolvers()
  radio.closing = closing.promise
  frame(0, {})
  frame(300)
  assert.equal(frame(1801)[0].awaitingInput, true)
  await next()
  assert.equal(radio.opens, 1)
  local.axes[0] = -.75
  assert.equal(frame(1817)[0], local)
  closing.resolve()
  await next()
  assert.equal(radio.opens, 2)
  local.axes[0] = .2
  assert.equal(frame(1833)[0], local)
  assert.equal(frame(3500)[0], local)
  await next()
  assert.equal(radio.opens, 2)
  assert.deepEqual(changes, [[1, false, false]])
})

test('a failed close blocks a radio retry until the player releases the handle', async t => {
  const { radio, frame, support } = await nativeRadio(t, pad(0))
  frame(0, {})
  frame(300)
  radio.closing = Promise.reject(Error('Busy'))
  frame(1801)
  await next()
  assert.equal(radio.opens, 1)
  assert.equal(support.active(), true)
  assert.deepEqual(frame(1820), [])
  radio.closing = null
  await support.release()
  assert.equal(radio.opened, false)
})

for (const stop of ['release', 'blur', 'hide', 'disconnect', 'abort', 'cross-tab opt-out']) {
  test('a pending radio retry cannot reopen after ' + stop, async t => {
    const session = await nativeRadio(t, pad(0))
    const { radio, frame, hid, support, disconnect, abort } = session
    const grant = Promise.withResolvers()
    hid.getDevices = () => grant.promise
    frame(0, {})
    frame(300)
    frame(1810)
    await next()
    assert.equal(radio.closes, 1)
    assert.equal(radio.opened, false)
    if (stop === 'release') await support.release()
    else if (stop === 'cross-tab opt-out') syncSony(session)
    else if (stop === 'disconnect') disconnect(radio)
    else if (stop === 'abort') abort()
    else support.suspend(stop === 'hide' ? 'hidden' : stop)
    grant.resolve([radio])
    await next()
    assert.equal(radio.opens, 1)
    assert.equal(getEventListeners(radio, 'inputreport').length, 0)
    assert.equal(support.active(), false)
  })
}

for (const loss of ['timeout', 'disconnect', 'release']) {
  test('a latched native stick cannot hold the seat after Bluetooth ' + loss, async t => {
    const local = pad(0, 1)
    const { controls, support, radio, changes, frame, disconnect, hid } = await nativeRadio(t, local)
    assert.equal(frame(0, { 1: 0 })[0].axes[0], -1)
    if (loss === 'release') await support.release()
    const gap = frame(330)
    assert.equal(gap[0].awaitingInput, true)
    assert.equal(gap[0].axes[0], 0)
    assert.deepEqual(changes, [[1, false, false]])
    if (loss === 'disconnect') disconnect(radio)
    if (loss === 'timeout') {
      hid.getDevices = async () => []
      assert.equal(frame(1831)[0].awaitingInput, true)
      await next()
    }
    assert.deepEqual(frame(loss === 'disconnect' ? 340 : 1832), [])
    await next()
    assert.equal(radio.opened, false)
    assert.equal(radio.closes, 1)
    assert.equal(support.alive(local), false)
    assert.deepEqual(frame(60000), [])
    assert.deepEqual(changes, [[1, false, false], [0, true, true]])
    local.axes[0] = 0
    assert.deepEqual(frame(60001), [local])
    local.axes[0] = -1
    assert.equal(controls.read(0, false, frame(60017)).steer, -1)
  })
}

for (const held of ['neutral', 'steering', 'gas']) {
  test('native jitter cannot repeat a held confirmation during a radio gap with ' + held, async t => {
    const local = pad(0, held === 'steering' ? .3 : 0)
    if (held === 'gas') local.buttons[7] = { pressed: true, value: .82 }
    const { frame, actions } = await nativeRadio(t, local, () => true)
    const base = held === 'steering' ? { 1: 166 } : held === 'gas' ? { 6: 209 } : {}
    const accept = { ...base, 8: 0x28 }
    frame(0, base)
    frame(10, accept)
    local.axes[2] = .004
    assert.equal(frame(300)[0].awaitingInput, true)
    local.buttons[6].value = .012
    assert.equal(frame(316)[0].awaitingInput, true)
    frame(332, accept)
    assert.deepEqual(actions, ['ok'])
    frame(348, base)
    frame(364, accept)
    assert.deepEqual(actions, ['ok', 'ok'])
  })
}

test('only the changed native control can prove movement at its configured threshold', async t => {
  for (const stick of [true, false]) {
    const local = pad(0, .3)
    const { frame, controls } = await nativeRadio(t, local)
    const alternate = controls.getBindings()[1]
    alternate.axis = 2
    alternate.deadzone = .04
    alternate.triggerZone = .005
    frame(0, {})
    local.axes[2] = .03
    local.buttons[6].value = .004
    assert.equal(frame(300)[0].awaitingInput, true)
    if (stick) local.axes[2] = .05
    else local.buttons[6].value = .006
    assert.equal(frame(316)[0], local)
  }
})

test('a shared stick honours the smaller of two widened steering dead zones', async t => {
  const local = pad(0)
  const { frame, controls } = await nativeRadio(t, local)
  const [first, second] = controls.getBindings()
  first.deadzone = .35
  second.deadzone = .2
  frame(0, {})
  local.axes[0] = .18
  assert.equal(frame(300)[0].awaitingInput, true)
  local.axes[0] = .23
  assert.equal(frame(316)[0], local)
})

test('switching live input streams never replays a button held on either one', async t => {
  const local = pad(0)
  const { frame, actions } = await nativeRadio(t, local, () => true)
  const accept = { 8: 0x28 }
  frame(0, {})
  frame(10, accept)
  local.axes[0] = .3
  assert.equal(frame(300)[0], local)
  frame(316, accept)
  frame(332, accept)
  assert.deepEqual(actions, ['ok'])
  frame(348, {})
  local.buttons[0].pressed = true
  assert.equal(frame(660)[0], local)
  frame(676)
  assert.deepEqual(actions, ['ok'])
  local.buttons[0].pressed = false
  frame(692)
  local.buttons[0].pressed = true
  frame(708)
  assert.deepEqual(actions, ['ok', 'ok'])
})

test('a fresh native pedal works on the handoff frame while held buttons stay consumed', async t => {
  const local = pad(0)
  local.buttons[6].value = .45
  const { frame, controls } = await nativeRadio(t, local)
  const drive = (ms, packet) => controls.read(0, false, frame(ms, packet))
  drive(0, {})
  local.buttons[7].value = .82
  local.buttons[2].pressed = local.buttons[5].pressed = true
  const initial = drive(300)
  assert.deepEqual(initial, { ...controls.padActions(), gas: .82 })
  assert.deepEqual(drive(316), initial)
  local.buttons[2].pressed = local.buttons[5].pressed = false
  drive(332)
  const held = { 8: 0x18, 9: 2, 6: 209 }
  assert.deepEqual(drive(348, held), controls.padActions())
  assert.deepEqual(drive(364, held), controls.padActions())
  drive(380, {})
  assert.deepEqual(drive(396, held), { ...controls.padActions(), gas: 209 / 255, use: true, drift: true })
})

test('switching sources drops only the old pad’s deferred taps', async t => {
  for (const keyboard of [false, true]) {
    const local = pad(0)
    const { frame, controls, root } = await nativeRadio(t, local)
    function sample(pads, defer) {
      const input = controls.read(0, false, pads, defer)
      controls.queueItem(0, input, controls.connection(0, pads, false))
      return input
    }
    frame(0, {})
    if (keyboard) for (const type of ['keydown', 'keyup'])
      root.dispatchEvent(Object.assign(new Event(type), { code: 'KeyF' }))
    const first = sample(frame(10, { 8: 0x18, 9: 2 }), true)
    assert.equal(first.drift, true)
    assert.equal(first.use, true)
    local.axes[2] = .4
    assert.deepEqual(sample(frame(300)), { ...controls.padActions(), use: keyboard })
    controls.consumeItems()
    assert.deepEqual(sample(frame(316)), controls.padActions())
  }
})

test('a source change on refocus still requires release and cannot outlive disposal', async t => {
  const local = pad(0)
  const { frame, root, radio, abort, controls } = await nativeRadio(t, local)
  frame(0, {})
  root.dispatchEvent(new Event('blur'))
  await next()
  assert.equal(radio.opened, false)
  local.buttons[7].value = .7
  root.dispatchEvent(new Event('focus'))
  await next()
  const drive = ms => controls.read(0, false, frame(ms))
  assert.deepEqual(drive(400), controls.padActions())
  assert.deepEqual(drive(420), controls.padActions())
  abort()
  await next()
  assert.equal(radio.opened, false)
  assert.deepEqual(frame(440, { 8: 0x28 }), [])
})

for (const [order, hidFirst, held, gap] of [
  ['native first', false], ['HID first', true], ['HID first with a held pedal', true, true],
  ['HID one frame earlier', true, false, true],
]) {
  test('a newly announced native pad can reuse a frozen Sony slot, ' + order, async t => {
    const previous = pad(0)
    if (held) previous.buttons[7].value = .85
    const { controls, frame, root, navigator, disconnect, radio } = await nativeRadio(t, previous)
    frame(0, {})
    if (hidFirst) disconnect(radio)
    if (gap) assert.deepEqual(frame(16), [])
    previous.connected = false
    root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: previous }))
    if (!hidFirst) disconnect(radio)
    const fresh = navigator.getGamepads()[0] = pad(0)
    if (held) fresh.buttons[7].value = .85
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: fresh }))
    await next()
    assert.equal(frame(25).length, 1)
    assert.equal(controls.read(0, false, frame(7000)).gas, 0)
    if (held) {
      fresh.buttons[7].value = 0
      frame(7008)
    }
    fresh.buttons[7].value = .85
    assert.equal(controls.read(0, false, frame(7016)).gas, .85)
  })
}

test('changed native input keeps driving through a Bluetooth gap and disconnect', async t => {
  const local = pad(0, 1)
  const { frame, disconnect, radio, changes } = await nativeRadio(t, local)
  assert.equal(frame(0, { 1: 0 })[0].axes[0], -1)
  assert.equal(frame(330)[0].awaitingInput, true)
  local.axes[0] = -1
  assert.deepEqual(frame(350), [local])
  disconnect(radio)
  await next()
  assert.deepEqual(frame(370), [local])
  assert.deepEqual(changes, [[1, false, false]])
})

for (const stamped of [false, true]) {
  test('a neutral native sample cannot invent button releases during a gap' +
    (stamped ? ' with a frozen timestamp' : ' without timestamps'), async t => {
    const local = pad(0)
    if (stamped) local.timestamp = 1234
    let menu = false
    const { frame, controls, actions, changes } = await nativeRadio(t, local, () => menu)
    const assist = createAssist()
    function drive(ms, packet) {
      const pads = frame(ms, packet)
      const value = controls.read(0, false, pads)
      assist({ tick: 42 }, {}, value, { autoGas: true }, controls.connection(0, pads, false), true)
      return value
    }
    assert.equal(drive(0, {}).gas, 1)
    const item = { 8: 0x18 }, accept = { 8: 0x28 }
    assert.equal(drive(17, item).use, true)
    assert.equal(drive(330).gas, 0)
    assert.equal(drive(360, item).use, false)
    menu = true
    frame(380, accept)
    assert.equal(frame(680)[0].awaitingInput, true)
    frame(720, accept)
    assert.deepEqual(actions, ['ok'])
    frame(736, {})
    frame(752, accept)
    assert.deepEqual(actions, ['ok', 'ok'])
    assert.deepEqual(changes, [[1, false, false]])
  })
}
