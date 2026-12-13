import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChaseView } from '../public/orbit.js'
import { hz } from '../public/track.js'

const screen = () => ({ tick: 10, track: {} })
const controls = (x, y, button) => ({
  axes: [0, 0, x, y],
  buttons: button === undefined ? [] : { [button]: { pressed: true } },
})
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' ≠ ' + expected)

test('opposite sticks orbit independently through both rear seams and stop on release', () => {
  const chaseView = createChaseView()
  const w = screen()
  const settings = { cameras: [1, 2], view: [{ cameraMotion: 0 }, { cameraMotion: 0 }] }
  const left = controls(-1, -1, 12), right = controls(1, 1, 13)
  let previous = 0, turn = 0
  for (let n = 0; n < hz * 2; n++) {
    const a = chaseView(w, 0, settings, left)
    const b = chaseView(w, 1, settings, right)
    assert.equal(a.index, 1)
    assert.equal(b.index, 2)
    assert.ok(Math.abs(a.x) <= Math.PI && Math.abs(b.x) <= Math.PI)
    close(a.x, -b.x)
    close(a.y, -b.y)
    close(a.zoom, -b.zoom)
    const step = Math.atan2(Math.sin(b.x - previous), Math.cos(b.x - previous))
    assert.ok(step > 0 && step < 0.1)
    turn += step
    previous = b.x
    w.tick++
  }
  assert.ok(turn > Math.PI * 2)
  const a = chaseView(w, 0, settings)
  close(a.x, -previous)
  assert.equal(a.y, 1)
  assert.equal(a.zoom, 1)
  w.tick += hz * 20
  const after = chaseView({ ...w }, 0, settings, controls(0.1, -0.15))
  close(after.x, -previous)
  assert.equal(after.y, 1)
  assert.equal(after.zoom, 1)
  settings.cameras[1] = 3
  const other = chaseView(w, 1, settings, right)
  assert.deepEqual([other.index, other.x, other.y, other.zoom], [3, 0, 0, 0])
  close(chaseView(w, 0, settings).x, -previous)
  assert.equal(chaseView(screen(), 0, {}), undefined)
})

test('right-stick steering frees the left stick for that driver only', () => {
  const chaseView = createChaseView()
  const w = screen()
  const settings = { bindings: [{ axis: 2 }, { axis: -1 }] }
  const pad = controls(1, 0)
  assert.equal(chaseView(w, 0, settings, pad), undefined)
  const right = chaseView(w, 1, settings, pad).yaw
  assert.ok(right > 0)
  w.tick++
  pad.axes = [-1, 1, 0, 0]
  const first = chaseView(w, 0, settings, pad)
  close(first.yaw, -right)
  assert.ok(first.y < 0)
  assert.equal(chaseView(w, 1, settings, pad).yaw, right)
  assert.equal(chaseView(w, 1, settings, controls(0, 0, 10)).yaw, 0)
})

test('rotation follows elapsed fractional ticks and ignores repeated paints and clock corrections', () => {
  const chaseView = createChaseView()
  const settings = { view: [{ cameraMotion: 0 }] }
  for (const rate of [20, 30, 60, 90, 120, 144, 240]) {
    const w = screen(), pad = controls(1, 0)
    chaseView(w, 0, settings)
    for (let n = 1; n <= rate; n++) {
      w.tick = 10 + n * hz / rate
      const x = chaseView(w, 0, settings, pad).x
      assert.equal(chaseView(w, 0, settings, pad).x, x)
    }
    const x = chaseView(w, 0, settings).x
    close(x, -Math.PI * 0.75)
    w.tick -= 1
    assert.equal(chaseView(w, 0, settings, pad).x, x)
    w.tick += 50 * hz
    assert.ok(Math.abs(chaseView(w, 0, settings, pad).x - x) < 0.4)
  }
})

test('damping crosses the seam continuously, settles at the chosen angle and recenters promptly', () => {
  const chaseView = createChaseView()
  const w = screen()
  const pad = controls(1, -0.45, 12)
  const options = {}
  let x = 0
  for (let i = 0; i < hz; i++) {
    const v = chaseView(w, 0, options, pad)
    const delta = Math.atan2(Math.sin(v.x - x), Math.cos(v.x - x))
    assert.ok(delta > 0 && delta < 0.08)
    x = v.x
    w.tick++
  }
  assert.ok(x < 0)
  const release = chaseView(w, 0, options)
  assert.ok(release.x > x && release.x < 0)
  for (let i = 0; i < hz; i++) {
    w.tick++
    chaseView(w, 0, options)
  }
  close(release.x, -Math.PI * 0.75)
  assert.ok(release.y > 0 && release.zoom > 0)
  w.tick++
  const reset = chaseView(w, 0, options, controls(1, 0, 10)).x
  assert.ok(reset < 0 && reset > -Math.PI * 0.75)
  for (let i = 0; i < hz / 2; i++) {
    w.tick++
    chaseView(w, 0, options, pad)
  }
  assert.equal(chaseView(w, 0, options, pad), undefined)
  w.tick++
  assert.equal(chaseView(w, 0, options), undefined)
  w.tick++
  assert.ok(chaseView(w, 0, options, pad).x > 0)
})

test('camera sensitivity and vertical inversion work per seat with stabilization enabled', () => {
  const chaseView = createChaseView()
  const w = screen()
  const settings = {
    bindings: [{ axis: 0, deadzone: 0.3 }, { axis: 0 }],
    view: [{ cameraMotion: 0, orbitSpeed: 50, invertLook: true }, { cameraMotion: 0 }],
  }
  const pad = controls(1, -1)
  const a = chaseView(w, 0, settings, pad)
  const b = chaseView(w, 1, settings, pad)
  close(a.x, b.x / 2)
  close(a.y, -b.y / 2)
  const before = a.x
  w.tick++
  assert.equal(chaseView(w, 0, settings, controls(0.29, NaN)).x, before)
  assert.equal(chaseView(w, 0, settings, controls(0, 0, 10)).x, 0)
  assert.equal(chaseView(w, 1, settings).x, b.x)
})
