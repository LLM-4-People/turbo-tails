import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { createTilt } from '../public/tilt.js'

function phone(options = {}) {
  let now = 1000
  const document = Object.assign(new EventTarget(), { hidden: false })
  const window = Object.assign(new EventTarget(), {
    document, isSecureContext: true, DeviceMotionEvent: class {},
    performance: { now: () => now }, screen: { orientation: { angle: 0 } }, ...options,
  })
  const tilt = createTilt(window)
  function send(vector, interval = 16, age = 0) {
    now += interval
    const event = new Event('devicemotion')
    Object.defineProperty(event, 'timeStamp', { value: now - age })
    event.accelerationIncludingGravity = vector
    window.dispatchEvent(event)
  }
  function hide(hidden) {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  function listeners(sensor, visibility) {
    assert.equal(getEventListeners(window, 'devicemotion').length, sensor)
    assert.equal(getEventListeners(document, 'visibilitychange').length, visibility)
  }
  return { window, tilt, send, hide, listeners, wait(ms) { now += ms } }
}

// A positive turn lowers the right edge of the display. Rotate the simulated
// gravity vector back into the device's natural coordinates.
function pose(turn, rotation = 0, sign = 1, pitch = 90) {
  const radians = Math.PI / 180
  const g = sign * 9.81
  const side = -g * Math.sin(turn * radians)
  const top = g * Math.cos(turn * radians) * Math.sin(pitch * radians)
  const z = g * Math.cos(turn * radians) * Math.cos(pitch * radians)
  const a = rotation * radians
  return { x: side * Math.cos(a) + top * Math.sin(a), y: top * Math.cos(a) - side * Math.sin(a), z }
}

test('insecure and missing motion APIs stay neutral without prompting', async () => {
  let prompts = 0
  for (const options of [
    { isSecureContext: false, DeviceMotionEvent: { requestPermission() { prompts++ } } },
    { DeviceMotionEvent: undefined },
  ]) {
    const { tilt, listeners } = phone(options)
    tilt.start()
    assert.equal(await tilt.request(), false)
    assert.equal(tilt.status, 'unsupported')
    tilt.center()
    assert.equal(tilt.read(), 0)
    tilt.stop()
    listeners(0, 0)
  }
  assert.equal(prompts, 0)
})

test('steering respects both sensor polarities, each screen orientation and the starting grip', () => {
  for (const rotation of [0, 90, 180, 270]) for (const sign of [-1, 1]) for (const pitch of [0, 40, 90]) {
    const { tilt, send } = phone({ screen: { orientation: { angle: rotation } } })
    tilt.start()
    const grip = turn => send(pose(turn, rotation, sign, pitch), 120)
    grip(7)
    assert.equal(tilt.status, 'active')
    assert.equal(tilt.read(), 0)
    grip(37)
    assert.equal(tilt.read(), 1)
    grip(-23)
    assert.equal(tilt.read(), -1)
    tilt.center()
    assert.equal(tilt.read(), 0)
    grip(-23)
    assert.equal(tilt.read(), 0)
    grip(7)
    assert.equal(tilt.read(), 1)
    tilt.stop()
  }
})

test('small wobbles stay centered and the filtered response is bounded and independent of poll rate', () => {
  function response(interval) {
    const { tilt, send } = phone()
    tilt.start()
    send(pose(0))
    for (const roll of [-1.9, 1.9, -0.4, 0]) {
      send(pose(roll), 100)
      assert.equal(tilt.read(150), 0)
    }
    tilt.center()
    for (let i = 0; i < 48; i += interval) send(pose(16), interval)
    const turn = tilt.read()
    assert.ok(turn > 0.4 && turn < 0.6)
    assert.ok(tilt.read(50) > 0 && tilt.read(50) < turn && turn < tilt.read(150))
    assert.equal(tilt.read(0), tilt.read(50))
    assert.equal(tilt.read(500), tilt.read(150))
    assert.equal(tilt.read(NaN), turn)
    assert.equal(tilt.read(), turn)
    send(pose(0), 64)
    assert.equal(tilt.read(), 0)
    return turn
  }
  assert.ok(Math.abs(response(8) - response(16)) < 1e-10)
})

test('rotation clears a held turn on either a read or a new event, including legacy orientation', () => {
  const { window, tilt, send } = phone()
  tilt.start()
  send(pose(0))
  send(pose(30), 120)
  assert.equal(tilt.read(), 1)
  window.screen.orientation.angle = 90
  assert.equal(tilt.read(), 0)
  assert.equal(tilt.status, 'waiting')
  send(pose(-15, 90))
  assert.equal(tilt.read(), 0)
  send(pose(15, 90), 120)
  assert.equal(tilt.read(), 1)
  window.screen = undefined
  window.orientation = -90
  send(pose(10, 270))
  assert.equal(tilt.status, 'active')
  assert.equal(tilt.read(), 0)
  send(pose(-20, 270), 120)
  assert.equal(tilt.read(), -1)
})

test('queued motion cannot set the center across rotation or a listener restart', () => {
  for (const restart of ['read', 'sensor', 'resume']) {
    const { tilt, window, send, wait } = phone()
    tilt.start()
    send(pose(0, 0, 1, 40))
    wait(200)
    if (restart === 'resume') tilt.stop()
    window.screen.orientation.angle = 90
    if (restart === 'read') assert.equal(tilt.status, 'waiting')
    if (restart === 'resume') tilt.start()
    send(pose(0, 0, 1, 40), 8, 80)
    assert.equal(tilt.status, 'waiting')
    send(pose(0, 90, 1, 40), 8)
    send(pose(0, 90, 1, 40), 120)
    assert.equal(tilt.status, 'active')
    assert.equal(tilt.read(), 0)
  }
})

test('missing, malformed and delayed samples cannot sustain a turn, recovery starts centered', () => {
  const { tilt, wait, send } = phone()
  tilt.start()
  wait(1000)
  assert.equal(tilt.status, 'stale')
  for (const vector of [null, {}, { x: 0, y: 9, z: null }, { x: 0, y: '9', z: 0 }, { x: NaN, y: 9, z: 0 },
    { x: 0, y: 9, z: Infinity }, { x: 0, y: 0, z: 0 }, { x: 0, y: 19, z: 0 }, pose(90)]) {
    send(vector)
    assert.equal(tilt.status, 'stale')
  }
  send(pose(-4))
  assert.equal(tilt.read(), 0)
  send(pose(30), 120)
  assert.equal(tilt.read(), 1)
  send(null, 150)
  send(pose(30), 100, 300)
  assert.equal(tilt.status, 'stale')
  assert.equal(tilt.read(), 0)
  tilt.center()
  send(pose(30))
  assert.equal(tilt.status, 'active')
  assert.equal(tilt.read(), 0)
})

test('queued samples expire from capture time and out-of-order samples cannot rewind a turn', () => {
  const { tilt, wait, send } = phone()
  tilt.start()
  send(pose(0))
  send(pose(30), 200, 80)
  assert.equal(tilt.read(), 1)
  send(pose(-30), 60, 200)
  assert.equal(tilt.read(), 1)
  wait(110)
  assert.equal(tilt.status, 'stale')
  assert.equal(tilt.read(), 0)
})

test('visibility and race lifetime bound all motion listeners and calibration', async () => {
  const { tilt, hide, listeners, send } = phone()
  assert.equal(await tilt.request(), true)
  assert.equal(tilt.status, 'idle')
  listeners(0, 0)
  hide(true)
  tilt.start()
  tilt.start()
  listeners(0, 1)
  for (const turn of [30, -30]) {
    hide(false)
    listeners(1, 1)
    assert.equal(tilt.status, 'waiting')
    send(pose(0))
    send(pose(turn), 120)
    assert.equal(tilt.read(), Math.sign(turn))
    hide(true)
    listeners(0, 1)
    send(pose(turn))
    assert.equal(tilt.read(), 0)
  }
  tilt.stop()
  hide(false)
  listeners(0, 0)
  tilt.start()
  send(pose(-12))
  assert.equal(tilt.read(), 0)
  tilt.stop()
  tilt.stop()
  listeners(0, 0)
})

test('permission runs in the gesture and late approval cannot reactivate an exited race', async () => {
  let prompts = 0
  const grant = Promise.withResolvers()
  const { tilt, listeners } = phone({ DeviceMotionEvent: { requestPermission() { prompts++; return grant.promise } } })
  tilt.start()
  assert.equal(tilt.status, 'permission')
  assert.equal(prompts, 0)
  const pending = tilt.request()
  assert.equal(prompts, 1)
  assert.equal(tilt.request(), pending)
  listeners(0, 0)
  tilt.stop()
  grant.resolve('granted')
  assert.equal(await pending, true)
  assert.equal(tilt.status, 'idle')
  listeners(0, 0)
  tilt.start()
  assert.equal(tilt.status, 'waiting')
  listeners(1, 1)
  assert.equal(await tilt.request(), true)
  assert.equal(prompts, 1)
  tilt.stop()
  listeners(0, 0)
})

test('activation failures, refusals and exceptions stay neutral until an explicit grant', async () => {
  const motion = { requestPermission() { throw new DOMException('gesture required', 'NotAllowedError') } }
  const { tilt, listeners } = phone({ DeviceMotionEvent: motion })
  tilt.start()
  assert.equal(await tilt.request(), false)
  assert.equal(tilt.status, 'permission')
  for (const reply of [async () => 'denied', async () => { throw new Error('blocked') }]) {
    motion.requestPermission = reply
    assert.equal(await tilt.request(), false)
    assert.equal(tilt.status, 'denied')
    assert.equal(tilt.read(), 0)
    listeners(0, 0)
  }
  motion.requestPermission = async () => 'granted'
  assert.equal(await tilt.request(), true)
  listeners(1, 1)
  tilt.stop()
  listeners(0, 0)
})
