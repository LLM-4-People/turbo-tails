import assert from 'node:assert/strict'
import { test } from 'node:test'
import { heel, skiTrack } from '../public/alpine.js'
import { glacier } from '../public/branches.js'
import { cameraFor, chaseFrame, projector, raceHorizon, rigs } from '../public/camera.js'
import { chaseMotion, deployment, riderLine, routed } from '../public/channels.js'
import { createGame, heading } from '../public/game.js'
import { bermHeight, frozenLane, snow } from '../public/glacier.js'
import { cars, roadHalfWidth } from '../public/track.js'
import { createReaction, createVehicle } from '../public/vehicle.js'
import { transitionWakes } from '../public/wakes.js'

const level = {
  frame: () => ({ s: 0, c: 1, slope: 0, z: 10 }),
  at: (d, x, y = 0) => [x, y, d],
  immersion: 0,
}

function ride() {
  const w = createGame(8451, { circuit: 1, laps: 3 }, [{}])
  w.players.length = 1
  const f = w.track.voyages.find(v => v.kind === glacier)
  const p = Object.assign(w.players[0], {
    route: glacier, x: 0, v: 64, d: f.start + 75, terrain: 2,
  })
  return { w, p, f }
}

test('wheel handover is reversible and the camera and axles follow the snowbank', () => {
  const { w, p, f } = ride()
  let last = 0
  for (let i = 0; i <= 42; i++) {
    p.d = f.start + i * .5
    const k = deployment(f, p.d)
    assert.equal(k, deployment(f, f.end - i * .5))
    assert.ok(k >= last && k - last < .05)
    assert.equal(routed(level, w.track, p).actor.deploy, k)
    last = k
  }
  assert.equal(last, 1)
  for (const side of [-1, 1]) {
    p.x = side * .94
    assert.equal(riderLine(w.track, p).lift, bermHeight(f, p.d, p.x))
    const { space } = routed(level, w.track, p)
    const frame = space.frame(p.d)
    const x = p.x * roadHalfWidth
    const center = space.at(p.d, x)[1] + frame.bankLift
    assert.ok(frame.slope * side < 0)
    for (const offset of [-skiTrack(1), skiTrack(1)])
      assert.ok(Math.abs(space.at(p.d, x + offset)[1] - center + frame.slope * offset) < 1e-9)
  }
})

test('both cutting edges stay grounded as the chassis moves, with a smaller mesh than the tyres', () => {
  const { p } = ride()
  const vehicle = createVehicle()
  const vectors = []
  const capture = (deploy, self, t) => {
    const floor = [Infinity, Infinity]
    let wheels = 0, faces = 0, seat
    const a = heading(p), c = Math.cos(a), s = Math.sin(a)
    const draw = {
      vectors,
      driver: body => { seat = body(0, .52, 0)[1] },
      billboard() {},
      quad(a, b, c0, d, color, material) {
        faces++
        if (material === -6) wheels++
        if (material === -4) return
        for (const [u, y, z] of [a, b, c0, d]) {
          const x = u * c - (z - p.d) * s
          if (Math.abs(x) < 1.18) continue
          const side = Number(x > 0)
          floor[side] = Math.min(floor[side], y)
        }
      },
    }
    vehicle(draw, level, { ...p, deploy }, self, t)
    return { floor, wheels, faces, seat }
  }
  for (const car of cars.keys()) {
    Object.assign(p, { car, steer: 1, slide: .92, roll: .105, heave: -.018 })
    for (const self of [true, false]) {
      const road = capture(0, self, 782.5)
      const ski = capture(1, self, 782.5)
      for (const k of [.21, .28, .5]) {
        const transition = capture(k, self, 782.5)
        assert.ok(transition.floor.every(y => y >= -1e-8))
      }
      assert.ok(road.wheels > 0 && !ski.wheels)
      assert.ok(ski.faces < road.faces)
      assert.ok(ski.floor.every(y => Math.abs(y) < 1e-8))
      assert.ok(ski.seat > road.seat)
      const launch = capture(1, self, 0)
      assert.ok(!launch.wheels && Math.abs(launch.seat - capture(1, self, .001).seat) < 1e-5)
      assert.ok(launch.floor.every(y => Math.abs(y) < 1e-8))
    }
  }
})

test('chase and free views frame the deployed runners at full steer, even beside the berm', () => {
  const { w, p, f } = ride()
  w.tick = 84
  const vehicle = createVehicle()
  const vectors = []
  for (const [width, lens, boom] of [[260, 318, 6.5], [320, 330, 6.1], [1280, 552, 9.2]]) {
    for (const side of [-1, 1]) {
      Object.assign(p, { x: .95 * side, steer: side, lateral: side * .92, slide: 1, v: 88 })
      const view = chaseMotion(p)
      // Exercise the first look, both profiles, the rear and three-quarter
      // views. Preset cycling recentres the stick, so specify each pose.
      for (const [yaw, y, zoom, distance = 75] of [
        [0, 0, 0], [-Math.PI / 48, -.0375, 0], [Math.PI / 2, 1, 1],
        [-Math.PI / 2, -1, 1], [Math.PI, 0, 1], [-2.6, -1, 1], [1.83, 0, 1],
        [.08, 1, 1, 2], [2.1, -.5, 1, 12],
      ]) {
        p.d = f.start + distance
        const camera = cameraFor(w.track, p)
        for (const [preset, mix] of rigs.entries()) {
          const chase = preset || yaw ? { mix, x: yaw * side, y, zoom, field: 1 } : undefined
          camera.chase = chase
          const rig = chaseFrame(chase, width, lens, boom, raceHorizon(camera, 0), 324, camera)
          const world = projector(w, p, camera, rig.lens, width, 0, view, rig)
          const { space, actor } = routed(world, w.track, p)
          const bank = world.bend * view.roll * world.cos
          let span = 0, bottom = 0, top = Infinity, near = Infinity
          vehicle({
            vectors, billboard() {},
            quad(a, b, c, d, color, material) {
              if (material !== -5) return
              for (const [x, y, z] of [a, b, c, d]) {
                span = Math.max(span, Math.abs(x - bank * y) * rig.lens / z)
                const row = rig.horizon - (y + bank * x) * rig.lens / z
                bottom = Math.max(bottom, row)
                top = Math.min(top, row)
                near = Math.min(near, z)
              }
            },
          }, space, actor, true, w.tick)
          assert.ok(span > 0 && span < width / 2)
          assert.ok(top > 0 && bottom > top && bottom < 720)
          assert.ok(near > 1.1)
        }
      }
    }
  }
})

test('recentering at full lock preserves framing across the glacier entrance', () => {
  const { w, p, f } = ride()
  Object.assign(p, { steer: 1, x: .95, slide: 1 })
  for (const distance of [-1, .001, 5, 12, 21]) {
    p.d = f.start + distance
    const camera = cameraFor(w.track, p)
    const frame = view => chaseFrame(view, 260, 318, 6.5, 249, 330, camera)
    const centered = frame(undefined)
    const moving = frame({ mix: rigs[0], x: 1e-7, field: 1 })
    for (const key of ['rear', 'lens', 'horizon', 'eye'])
      assert.ok(Math.abs(centered[key] - moving[key]) < .001)
  }
})

test('the driver crouches into powder and braces on a bank hit', () => {
  const { p } = ride()
  p.deploy = 1
  const reaction = createReaction()
  const ice = reaction(p, 621)
  p.terrain = snow
  const deep = reaction(p, 621)
  Object.assign(p, { fx: 'bank', stamp: 613 })
  const bank = reaction(p, 621)
  assert.ok(ice.duck < deep.duck && deep.duck < bank.duck)
  assert.ok(ice.squint < deep.squint && deep.squint < bank.squint)
  assert.ok(bank.flutter > deep.flutter)
})

test('the two heels can throw powder and ice at once, and leave no trails off the snow', () => {
  const { w, p, f } = ride()
  function spray(tick = 372.5, compact = false) {
    const chips = [], powder = [], glints = []
    let count = 0
    transitionWakes({
      distance() {},
      billboard(pos, w, h, uv, color, alpha, m) {
        count++
        assert.ok(pos.every(Number.isFinite) && w > 0 && h > 0 && alpha >= 0 && alpha <= 1)
        if (m === -17) powder.push(pos)
        if (m === -9) glints.push(pos)
      },
      quad(a, b, c, d, color, m, uv, alpha) {
        count++
        assert.ok(alpha >= 0 && alpha <= 1 && [a, b, c, d].every(v => v.every(Number.isFinite)))
        if (color === 0x90f6ff) chips.push(a)
      },
    }, { ...level, compact }, w, p, tick)
    return { chips, powder, glints, count }
  }
  const lane = frozenLane(f, p.d + heel)
  p.x = lane.center + lane.radius
  const edge = spray()
  assert.ok(edge.powder.length && edge.chips.length && !edge.glints.length)
  const launch = spray(0)
  assert.ok(launch.powder.length && launch.chips.length)
  assert.deepEqual(spray(), edge)
  assert.notDeepEqual(spray(372.75), edge)
  assert.ok(spray(372.5, true).count < edge.count / 2)
  p.charge = .74
  assert.ok(spray().glints.length)
  p.x = -.88
  assert.ok(spray().powder.length && !spray().chips.length)
  for (const [key, value] of [['jump', 6], ['finish', 98], ['v', 0], ['rescue', 17], ['route', 0], ['d', f.end]]) {
    const previous = p[key]
    p[key] = value
    assert.equal(spray().count, 0)
    p[key] = previous
  }
})
