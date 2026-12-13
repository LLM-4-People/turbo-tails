import assert from 'node:assert/strict'
import { test } from 'node:test'
import { glacier, sky, water } from '../public/branches.js'
import { cameraFor, chaseFrame, raceView, rigs, trailing } from '../public/camera.js'
import { routed } from '../public/channels.js'
import { createGame, step } from '../public/game.js'
import { rampLength } from '../public/gaps.js'
import { skyView } from '../public/stratosphere.js'
import { glideLanding } from '../public/track.js'
import { createVehicle } from '../public/vehicle.js'
import { gas } from './race-fixture.js'

test('portrait, split and landscape seats keep the deployed kart and shield on screen at either rail', () => {
  checkFraming(4, [[0], [0, 0, 0], [sky, 64], [sky, 57, -1, -3.9], [water, 58], [water, 58, -1, -1.65], [water, -36], [glacier]])
  checkFraming(10, [[water, -35], [0, -1]])
  checkFraming(2, [[sky, 6]])
})

test('an orbit near either rail keeps the near foil and the shield inside the frame', () => {
  checkFraming(4, [[water], [sky], [sky, 64], [sky, 22], [water, 58], [water, -22], [water, -36]], true)
})

test('a side view clears the glider and the uphill shield rim during a camera cut', () => {
  const probe = frameProbe()
  const halfway = rigs[1].map((v, i) => i ? (v + rigs[0][i]) * .5 : null)
  for (const route of [0, glacier]) {
    const w = createGame(389, { circuit: 4, laps: 3, power: 2 }, [{}])
    const gate = w.track.rings[0], pass = w.track.voyages.find(v => v.kind === glacier)
    const d = route ? (pass.start + pass.end) / 2 - 23 : gate.d - .01
    const p = Object.assign(w.players[0], { car: 11, skin: 1, route, d, x: route ? -.7 : gate.x, v: 62, shield: 180 })
    w.players.length = 1
    w.tick = 0
    const turn = { ...gas, steer: -1, drift: !!route }
    step(w, [gas])
    for (let i = 1; i < 40; i++) {
      step(w, [turn])
      if (i !== 24 && i !== 39) continue
      assert.ok(p.shield && (route ? p.route === glacier : p.glide >= 0))
      const camera = cameraFor(w.track, p)
      for (const mix of [rigs[0], halfway, rigs[1]]) {
        for (const [width, x, y] of [[328, 1.5, 0], [640, 1.1, 1], [960, 1.3, -1], [1560, 2.2, -1]]) {
          camera.chase = { mix, x, y, zoom: 0, field: 1, movement: 1 }
          probe(w, p, camera, width, 0)
        }
      }
    }
  }
})

test('the glider opens and folds smoothly through a low orbit without reversing zoom', () => {
  const { track, players: [p] } = createGame(389, { circuit: 4, laps: 3 }, [{}])
  Object.assign(p, { d: track.rings[0].d, x: -.95, steer: -1, glide: 0, air: 4 * glideLanding })
  const view = { mix: rigs[1], x: 1.5, field: 1 }
  const frame = (jump, zoom = 0) => {
    p.jump = jump
    return chaseFrame({ ...view, zoom }, 960, 596, trailing(596, 1), 249, 324, cameraFor(track, p))
  }
  let last = frame(p.air), speed = 0
  for (let i = 1; i <= glideLanding; i++) {
    const next = frame(p.air - i)
    assert.deepEqual(next, frame(i))
    const delta = next.horizon - last.horizon
    assert.ok(Math.abs(delta - speed) < 2)
    const scale = next.lens / next.rear
    assert.ok(Math.abs(scale * last.rear / last.lens - 1) < .02)
    const closer = frame(i, .5)
    assert.ok(closer.lens / closer.rear >= scale)
    last = next
    speed = delta
  }
})

function frameProbe() {
  const vehicle = createVehicle(), vectors = []
  return (w, p, camera, width, rise) => {
    const world = raceView(w, p, camera, width, rise)
    world.compact = width < 768
    const { actor, space } = routed(world, w.track, p)
    const { bank, lens, horizon } = world
    let span = 0, top = Infinity, bottom = 0, near = Infinity
    vehicle({
      vectors, billboard() {}, driver() {},
      quad(a, b, c, d, color, material) {
        // Sample solid bodywork, wings, tyres and shield, excluding trails.
        if (material !== -5 && material !== -8 && material !== -16) return
        for (const [x, y, z] of [a, b, c, d]) {
          near = Math.min(near, z)
          span = Math.max(span, Math.abs(x - bank * y) * lens / z)
          const row = horizon - (y + bank * x) * lens / z
          top = Math.min(top, row)
          bottom = Math.max(bottom, row)
        }
      },
    }, space, actor, true, 211)
    assert.ok(near > 1.1 && span > Math.min(width, 960) * .12 && span < width / 2 && top > 0 && bottom < 720,
      'circuit ' + w.track.circuit + ', route ' + p.route + ', yaw ' + (camera.chase?.x || 0) + ', width ' + width + ', span ' + span + ', rows ' + top + ' to ' + bottom)
  }
}

function checkFraming(circuit, poses, orbit = false) {
  const views = orbit
    ? [[345, 1.2], [640, .54], [890, 1.2], [960, .75, 1], [1280, .75], [1280, 1.57], [1280, 2.15]]
    : [260, 345, 405, 640, 720, 840, 890, 954, 960, 1280, 1560, 2160].map(width => [width])
  const w = createGame(389, { circuit, laps: 3, power: 2 }, [{}])
  const p = Object.assign(w.players[0], { car: 11, skin: 1, v: 62 })
  const probe = frameProbe()
  for (const [route, offset = 0, glide = -1, altitude = 0] of poses) {
    Object.assign(p, { glide, altitude, air: glide >= 0 ? 180 : 0, jump: glide >= 0 ? 90 : 0 })
    const f = w.track.voyages.find(v => v.kind === route)
    // The steep climb and the exit from the dive put the near rim
    // lower on screen than a level, mid-route sample.
    const road = route || !offset ? 90 : w.track.gaps[0].start + offset
    const d = !route ? road : !offset ? (f.start + f.end) / 2 : (offset < 0 ? f.end : f.start) + offset
    const rise = skyView(f, d)
    const straight = orbit && !offset
    p.shield = straight ? 0 : 180
    for (const side of [-1, 0, 1]) {
      const steer = straight ? 0 : side
      Object.assign(p, { route, d, x: side * (straight ? .75 : .95), steer, lateral: steer * 1.7, slide: Math.abs(steer), roll: -.09 * steer, pitch: steer ? .07 : 0 })
      const camera = cameraFor(w.track, p)
      for (const [width, yaw, y = 0] of views) {
        if (orbit) camera.chase = { mix: rigs[0], x: side > 0 ? -yaw : yaw, y, zoom: 0, field: 1, movement: 1 }
        probe(w, p, camera, width, rise)
      }
    }
  }
}

test('an orbit follows wing deployment smoothly and respects manual zoom at either rail', () => {
  const { track, players: [p] } = createGame(389, { circuit: 4, laps: 3 }, [{}])
  const f = track.voyages.find(v => v.kind === water)
  p.route = water
  for (const width of [345, 960]) for (const side of [-1, 1]) {
    p.x = .95 * side
    const focal = width < 960 ? 310 : 596
    const view = { mix: rigs[0], x: -side * 1.2, field: 1 }
    let scale = 0
    for (let d = f.start; d <= f.start + 40; d++) {
      p.d = d
      const camera = cameraFor(track, p)
      const at = zoom => {
        const rig = chaseFrame({ ...view, zoom }, width, focal, trailing(focal, 1), 249, 324, camera)
        return rig.lens / rig.rear
      }
      const current = at(0)
      if (scale) assert.ok(Math.abs(current / scale - 1) < .02)
      assert.ok(at(-1) < current && current <= at(.5) && at(.5) <= at(1) + 1e-8)
      scale = current
    }
  }
})

test('the road reserves glider room without adjusting for pickups or body animation', () => {
  const { track, players: [p] } = createGame(385, { circuit: 0, laps: 3 }, [{}])
  Object.assign(p, { d: 0, x: 0, v: 62 })
  const frame = (width, view) => chaseFrame(view, width, 310, trailing(310, 1), 249, 324, cameraFor(track, p))
  const road = frame(345)
  Object.assign(p, { shield: 180, jump: 90, air: 180, glide: 0, roll: .1, pitch: .08, steer: 1 })
  assert.deepEqual(frame(345), road)
  assert.deepEqual(frame(345, { mix: rigs[0], field: 1 }), road)
  const camera = cameraFor(track, p)
  camera.pitch = 0
  for (const width of [960, 1280, 2160])
    assert.equal(chaseFrame(undefined, width, 596, trailing(596, 1), 249, 324, camera), undefined)
  const zoom = frame(345, { mix: rigs[0], field: 1, zoom: .5 })
  assert.ok(zoom.lens / zoom.rear > road.lens / road.rear)
})

test('the chase eases over the launch deck and returns to its original height', () => {
  const { track, players: [p] } = createGame(385, { circuit: 0, laps: 3 }, [{}])
  const { start, end } = track.gaps[0]
  p.x = 0
  const view = { mix: rigs[0], field: 1 }
  let last = 0
  for (let d = start - rampLength; d <= end; d++) {
    p.d = d
    const rig = chaseFrame(view, 1280, 596, trailing(596, 1), 249, 324, cameraFor(track, p))
    const shift = 249 + 324 - rig.horizon - rig.eye * rig.lens / rig.rear
    assert.ok(Math.abs(shift - last) < 3)
    if (d === start) assert.ok(shift > 0)
    last = shift
  }
  assert.ok(Math.abs(last) < 1e-6)
})

test('the view eases out once on each air and water approach and retraces it on landing', () => {
  const { track, players: [p] } = createGame(385, { circuit: 0, laps: 3 }, [{}])
  for (const route of [sky, water]) {
    const f = track.voyages.find(v => v.kind === route)
    const scale = d => {
      Object.assign(p, { d, route })
      const rig = chaseFrame(undefined, 345, 310, trailing(310, 1), 249, 324, cameraFor(track, p))
      return rig.lens / rig.rear
    }
    const road = scale(f.start)
    let last = road
    for (let i = 1; i <= 48; i++) {
      const current = scale(f.start + i)
      assert.equal(current, scale(f.end - i))
      assert.ok(current <= last && current > last * .985)
      last = current
    }
    assert.ok(last < road)
  }
})
