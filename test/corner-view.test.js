import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { express, join, leave, paths } from '../public/branches.js'
import { hoverHeight, roadHalfWidth } from '../public/chassis.js'
import { racerVisibility, visibleRacer } from '../public/environment.js'
import { createGame } from '../public/game.js'

function corner(sign = 1) {
  const w = createGame(68, { circuit: 1 }, [{}])
  const p = w.players[0]
  Object.assign(p, { x: .72, d: 104, v: 70 })
  w.track.bend.fill(0).fill(sign * .92, 110, 300)
  w.track.height.fill(0)
  w.track.forks = w.track.voyages = w.track.gaps = []
  return w
}

const seat = (w, camera, width = 1280) =>
  raceView(w, w.players[0], camera ?? cameraFor(w.track, w.players[0]), width, 0)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
const position = (view, d, x = 0) => {
  const [u, y, z] = view.at(d, x * roadHalfWidth)
  return [(u - view.bank * y) * view.lens / z, view.horizon - (y + view.bank * u) * view.lens / z, z]
}

test('the next apex comes into view before turn-in while the lens and player stay fixed', () => {
  for (const sign of [-1, 1]) for (const width of [320, 1280]) {
    const w = corner(sign), [p] = w.players
    p.x = -.72 * sign
    const camera = cameraFor(w.track, p)
    const straight = seat(w, { ...camera, look: 0 }, width)
    const ahead = seat(w, camera, width)
    assert.ok(sign * ahead.aim > .03 && Math.abs(ahead.aim) < .12)
    assert.equal(ahead.orbit, false)
    assert.equal(ahead.lens, straight.lens)
    assert.equal(ahead.end, straight.end)
    const axle = position(ahead, p.d, p.x)
    position(straight, p.d, p.x).forEach((v, i) => close(axle[i], v))
    assert.ok(Math.abs(position(ahead, p.d + 45)[0]) < Math.abs(position(straight, p.d + 45)[0]))
    const marker = p.d + 94
    let last = Infinity, yaw = ahead.yaw
    for (; p.d < marker; p.d += .5) {
      const current = seat(w, null, width)
      const depth = current.at(marker, 3)[2]
      assert.ok(depth < last && Math.abs(current.yaw - yaw) < .005)
      last = depth
      yaw = current.yaw
    }
  }
})

test('manual rotation, stationary cameras, flyovers and replays retain their own heading', () => {
  const w = corner(), [p] = w.players
  const camera = cameraFor(w.track, p)
  for (const x of [-Math.PI, -1, .72, Math.PI]) {
    const chase = { mix: rigs[0], field: 1, x }
    const view = seat(w, { ...camera, chase })
    close(view.yaw, x)
    close(view.aim, 0)
  }
  for (const option of [{ chase: { mix: rigs[0], field: 1, movement: 0 } }, { flyover: { eye: 8 } },
    { replay: { side: 0 } }, { exhibit: { bias: 0 } }]) {
    close(seat(w, { ...camera, ...option }).yaw, 0)
  }
  p.v = 0
  close(seat(w).yaw, 0)
})

test('braking lifts the sight line without moving the axle and landing settles before contact', () => {
  const w = corner(), [p] = w.players
  const reference = seat(w)
  Object.assign(p, { pitch: -.12, brake: 1 })
  const braking = seat(w)
  assert.ok(braking.eye > reference.eye && braking.eye - reference.eye < .2)
  close(position(reference, p.d, p.x)[1], position(braking, p.d, p.x)[1])
  Object.assign(p, { brake: 0, pitch: 0, air: 47, jump: 1, glide: -1 })
  const landing = seat(w)
  assert.ok(landing.eye > reference.eye)
  assert.ok(landing.eye - reference.eye < .5 * hoverHeight(p))
  p.jump = 0
  close(seat(w).eye, reference.eye)
})

test('a pursuer near the opposite shoulder survives the forward depth estimate on both turns', () => {
  for (const sign of [-1, 1]) {
    const w = corner(sign), [p, r] = w.players
    p.d = 145
    p.x = -.9 * sign
    const world = seat(w)
    r.x = .9 * sign
    r.d = p.d - world.rear + .96
    const focus = world.at(p.d, p.x * roadHalfWidth)
    const passing = world.at(r.d, r.x * roadHalfWidth)
    assert.ok(racerVisibility(focus, passing) > 0)
    assert.equal(visibleRacer(r, p, world.rear, 0, false, world), r)
  }
})

test('automatic aim hands off continuously to the selected branch at each mouth', () => {
  const w = createGame(22, { circuit: 1, laps: 1 }, [{}])
  const [p] = w.players
  p.v = 70
  for (const f of [...w.track.forks, ...w.track.voyages]) for (const route of paths(f)) {
    p.d = f.start
    p.x = route === express ? .6 * f.side : -.6 * f.side
    const start = seat(w)
    join(p, f, p.x)
    assert.equal(p.route, route)
    close(seat(w).yaw, start.yaw)
    p.d = f.end - 1e-6
    const end = seat(w)
    leave(p, f)
    close(seat(w).yaw, end.yaw)
  }
})
