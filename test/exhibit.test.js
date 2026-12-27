import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cameraFor, raceView } from '../public/camera.js'
import { greet, kartAt, previewKart } from '../public/exhibit.js'
import { cars, circuits, hz, pilots, roadHalfWidth } from '../public/track.js'
import { createReaction } from '../public/vehicle.js'

const pilot = { skin: 0, car: 0, name: pilots[0] }
const show = (w, tick, driver = pilot, circuit = 0, power = 1) =>
  previewKart(w, driver, { circuit, power }, (tick * 1000) / hz, 16 / 9)

test('each pilot opens facing the lens, then turns back without overextending the neck', () => {
  for (const skin of pilots.keys()) {
    const reaction = createReaction()
    const w = show(null, 0, { ...pilot, skin })
    const p = w.players[0]
    const view = raceView(w, p, { ...cameraFor(w.track, p), exhibit: w.exhibit }, 1280, 0)
    assert.ok(view.aim > 0 && !view.orbit)
    let pose
    for (let tick = 0; tick <= 3 * hz; tick++) {
      if (tick) show(w, tick, { ...pilot, skin })
      pose = reaction(p, tick, -view.yaw, w.players)
      assert.ok(Math.abs(pose.focus - pose.shoulder) <= 1.181)
      if (!tick) assert.ok(pose.focus < -1.5 && pose.gazeY > 0)
    }
    assert.ok(Math.abs(pose.focus) < 0.6)
  }
})

test('car, circuit and rule changes keep the live driver, road motion and camera clock', () => {
  let w = show(null, 0)
  const driver = w.players[0]
  for (let tick = 1; tick <= 3 * hz; tick++) {
    const circuit = Math.floor(tick / 12) % circuits.length
    const car = Math.floor(tick / 6) % cars.length
    const before = { ...driver }
    w = show(w, tick, { ...pilot, car }, circuit, tick % 3)
    assert.equal(w.tick, tick)
    assert.equal(w.track.circuit, circuit)
    assert.equal(w.players[0], driver)
    assert.equal(driver.car, car)
    assert.equal(w.power, tick % 3)
    assert.ok(driver.d > before.d)
    assert.ok(Math.abs(driver.steer - before.steer) <= 3 / hz + 1e-6)
    assert.ok(Math.abs(driver.intro - tick / hz) < 1e-6)
    assert.equal(w.track.objects.length, 0)
  }
  const steady = w.exhibit
  for (let tick = 3 * hz + 1; tick < 8 * hz; tick++) {
    w = show(w, tick, pilot, -1)
    assert.deepEqual(w.exhibit, steady)
  }
})

test('a gesture never replays the camera entrance, even if tapped twice or the model changes', () => {
  const reaction = createReaction()
  let w
  for (let tick = 0; tick <= 3 * hz; tick++) w = show(w, tick)
  const steady = w.exhibit
  const driver = w.players[0]
  greet(w)
  w = show(w, 3 * hz + 1)
  assert.deepEqual(w.exhibit, steady)
  assert.equal(driver.intro, 0)
  let aim
  for (let tick = 3 * hz + 2; tick <= 4 * hz; tick++) {
    if (tick === 3 * hz + 30) greet(w)
    w = show(w, tick)
    assert.deepEqual(w.exhibit, steady)
    const current = reaction(driver, w.tick, 0, w.players)
    if (aim) assert.ok(Math.abs(aim.focus - current.focus) < 0.25)
    aim = current
  }
  assert.ok(driver.intro > 0.95)
  assert.ok(Math.abs(aim.focus) > 1.5)
  const next = { ...pilot, skin: 1, name: pilots[1] }
  w = show(w, 4 * hz + 1, next)
  assert.deepEqual(w.exhibit, steady)
  assert.ok(Math.abs(driver.intro - 1) < 1e-6)
  for (let tick = 4 * hz + 2; tick <= 6 * hz; tick++) w = show(w, tick, next)
  w = show(w, 6 * hz + 1, pilot)
  assert.equal(driver.intro, 0)
  assert.deepEqual(w.exhibit, steady)
})

test('tapping a preview can only restart its own driver greeting', () => {
  let a, b
  for (let tick = 0; tick <= 3 * hz; tick++) {
    a = show(a, tick)
    b = show(b, tick)
  }
  greet(a)
  const next = 3 * hz + 1
  assert.equal(show(a, next).players[0].intro, 0)
  assert.ok(show(b, next).players[0].intro >= 3)
})

test('gallery returns skip elapsed wall time and preserve the active camera', () => {
  let w = show(null, 0)
  for (let tick = 1; tick <= hz; tick++) w = show(w, tick)
  const steady = w.exhibit
  w = show(w, 40 * hz)
  assert.equal(w.tick, hz + 1)
  assert.deepEqual(w.exhibit, steady)
})

test('a portrait preview keeps driving and greeting across circuit changes', () => {
  const profile = { ...pilot, car: 4 }
  let w = previewKart(null, profile, { circuit: 1 }, 0, 9 / 16)
  const start = w.players[0].d
  for (let tick = 1; tick <= hz / 2; tick++)
    w = previewKart(w, profile, { circuit: 2 }, (tick * 1000) / hz, 9 / 16)
  assert.equal(w.exhibit.bias, 0)
  assert.equal(w.tick, hz / 2)
  assert.ok(w.players[0].salute > 0)
  assert.ok(w.players[0].d > start)
})

test('the preview responds to taps on the pilot and chassis, leaving the scenery alone', () => {
  for (const [width, height] of [
    [900, 460],
    [545, 232],
    [390, 270],
  ]) {
    const frame = { left: 30, top: 65, width, height }
    const inside = (x, y) => kartAt(frame, frame.left + x * width, frame.top + y * height) === 0
    assert.ok(inside(0.5, 0.27) && inside(0.62, 0.72))
    assert.ok(!inside(0.05, 0.1) && !inside(0.95, 0.1))
    assert.ok(!inside(0.99, 0.63) && !inside(0.02, 0.71))
  }
})

test('a second seat joins the same moving road and leaves the original camera and line intact', () => {
  const partner = { skin: 3, car: 5, name: 'Lea' }
  let w = show(null, 0, partner)
  let solo = show(null, 0, partner)
  const leader = w.players[0]
  let guest
  for (let tick = 1; tick <= 3 * hz; tick++) {
    const circuit = Math.floor(tick / 12) % circuits.length
    const guestProfile = tick < hz ? pilot : partner
    solo = show(solo, tick, pilot, circuit)
    w = previewKart(w, pilot, { circuit, power: 1 }, (tick * 1000) / hz, 16 / 9, guestProfile)
    guest ??= w.players[1]
    assert.equal(w.players.length, 2)
    assert.equal(w.players[0], leader)
    assert.equal(w.players[1], guest)
    assert.equal(guest.id, 1)
    assert.equal(guest.bot, false)
    assert.equal(guest.name, guestProfile.name)
    assert.equal(guest.skin, guestProfile.skin)
    assert.equal(guest.car, guestProfile.car)
    assert.equal(w.track.circuit, circuit)
    assert.equal(leader.d, solo.players[0].d)
    assert.equal(leader.steer, solo.players[0].steer)
    assert.ok(guest.d >= leader.d && guest.x > leader.x)
    if (tick === hz / 2) {
      assert.ok(leader.salute > 0 && guest.salute > 0)
      assert.notEqual(leader.salute, guest.salute)
    }
  }
  const camera = w.exhibit
  greet(w, 1)
  const next = 3 * hz + 1
  w = previewKart(w, pilot, { circuit: 0 }, (next * 1000) / hz, 16 / 9, partner)
  assert.deepEqual(w.exhibit, camera)
  assert.ok(leader.intro > 3)
  assert.equal(guest.intro, 0)
  solo = show(solo, next)
  w = show(w, next + 1)
  solo = show(solo, next + 1)
  assert.deepEqual(w.players, solo.players)
  assert.deepEqual(w.exhibit, solo.exhibit)
})

test('both projected drivers fit beside the choices and own their taps from phone to ultrawide', () => {
  for (const width of [300, 405, 700, 719, 720, 721, 960, 1280, 1652, 2560]) {
    const portrait = width < 720
    const viewport = 2 * Math.round(width / 2)
    const bounds = portrait
      ? { left: 0, top: 0.08 * 720, width, height: 0.32 * 720 }
      : { left: 0.34 * width, top: 0.12 * 720, width: 0.66 * width, height: 0.6 * 720 }
    let w
    for (let frame = 0; frame < circuits.length; frame++) {
      w = previewKart(w, pilot, { circuit: frame }, frame * 75, width / 720, pilot)
      const p = w.players[0]
      const camera = { ...cameraFor(w.track, p), exhibit: w.exhibit }
      const view = raceView(w, p, camera, viewport, 0)
      for (const r of w.players) {
        for (const height of [0.6, 2.9]) {
          const [x, y, z] = view.at(r.d, r.x * roadHalfWidth, height)
          const u = width / 2 + ((x - view.bank * y) * view.lens * width / viewport) / z
          const v = view.horizon - ((y + view.bank * x) * view.lens) / z
          assert.ok(u > (portrait ? 0.1 : 0.5) * width && u < width * 0.9)
          assert.ok(v > bounds.top && v < bounds.top + bounds.height)
          assert.equal(kartAt(bounds, u, v, true), r.id)
        }
      }
    }
    const y = bounds.top + bounds.height * 0.6
    for (const side of [0.02, 0.5, 0.98])
      assert.equal(kartAt(bounds, bounds.left + side * bounds.width, y, true), -1)
  }
})
