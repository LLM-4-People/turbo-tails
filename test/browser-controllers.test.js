import assert from 'node:assert/strict'
import test from 'node:test'
import { isolateControllers } from '../scripts/browser-session.js'

test('browser fixtures isolate native devices and preserve synthetic inputs in either setup order', () => {
  for (const first of [true, false]) {
    const native = {
      getGamepads() { assert.fail('Native pad poll') },
      get hid() { assert.fail('Native HID access') },
    }
    const target = Object.assign(new EventTarget(), { navigator: Object.create(native) })
    const dispatch = target.dispatchEvent.bind(target)
    const fake = { devices: [{}], hid: new EventTarget() }
    const install = () => {
      target.navigator.getGamepads = () => fake.devices
      Object.defineProperty(target.navigator, 'hid', { value: fake.hid })
    }
    if (first) install()
    isolateControllers(target)
    if (!first) {
      assert.deepEqual(target.navigator.getGamepads(), [])
      assert.equal(target.navigator.hid, undefined)
      install()
    }
    assert.equal(target.navigator.getGamepads(), fake.devices)
    assert.equal(target.navigator.hid, fake.hid)
    let changes = 0
    const change = () => changes++
    target.addEventListener('gamepaddisconnected', change)
    dispatch(new Event('gamepaddisconnected'))
    assert.equal(changes, 0)
    target.dispatchEvent(new Event('gamepaddisconnected'))
    assert.equal(changes, 1)
    target.removeEventListener('gamepaddisconnected', change)
    target.dispatchEvent(new Event('gamepaddisconnected'))
    assert.equal(changes, 1)
    target.addEventListener('blur', change)
    dispatch(new Event('blur'))
    assert.equal(changes, 2)
  }
})

test('controller isolation stops the document and closes the context if a mask fails', () => {
  for (const accessor of [false, true]) {
    // A silent no-op must fail the descriptor check. Never read an unexpected getter.
    const proto = accessor ? {} : new Proxy({}, { defineProperty: () => true })
    const navigator = Object.create(proto)
    if (accessor) Object.defineProperty(navigator, 'hid', { get() { assert.fail('Native HID read') } })
    const actions = []
    const target = {
      navigator,
      stop() { actions.push('stop') },
      failControllerIsolation() { actions.push('close') },
    }
    assert.throws(() => isolateControllers(target), accessor
      ? /Unexpected navigator accessor hid/ : /Failed to isolate getGamepads/)
    assert.deepEqual(actions, ['stop', 'close'])
  }
})
