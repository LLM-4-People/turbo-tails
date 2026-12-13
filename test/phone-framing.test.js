import assert from 'node:assert/strict'
import { test } from 'node:test'
import { glacier, sky, water } from '../public/branches.js'
import { cameraFor, chaseFrame, projector, raceHorizon, rigs, trailing } from '../public/camera.js'
import { chaseMotion, routed } from '../public/channels.js'
import { createGame } from '../public/game.js'
import { skyView } from '../public/stratosphere.js'
import { createVehicle } from '../public/vehicle.js'

test('portrait, split and landscape seats keep the deployed kart and shield on screen at either rail', () => {
  checkFraming(4, [[0], [0, 0, 0], [sky, 64], [water, 58], [water, -36], [glacier]])
  checkFraming(10, [[water, -35], [0, 1292]])
  checkFraming(2, [[sky, 6]])
})

function checkFraming(circuit, poses) {
  const w = createGame(389, { circuit, laps: 3, power: 2 }, [{}])
  const p = Object.assign(w.players[0], { car: 11, skin: 1, v: 62, shield: 180 })
  const vehicle = createVehicle(), vectors = []
  for (const [route, offset = 0, glide = -1] of poses) {
    Object.assign(p, { glide, air: glide >= 0 ? 180 : 0, jump: glide >= 0 ? 90 : 0 })
    const f = w.track.voyages.find(v => v.kind === route)
    // The steep climb and the exit from the dive put the near rim
    // lower on screen than a level, mid-route sample.
    const d = !route ? offset || 90 : !offset ? (f.start + f.end) / 2 : (offset < 0 ? f.end : f.start) + offset
    const rise = skyView(f, d)
    for (const side of [-1, 0, 1]) {
      Object.assign(p, { route, d, x: side * .95, steer: side, lateral: side * 1.7, slide: Math.abs(side), roll: -.09 * side, pitch: side ? .07 : 0 })
      const camera = cameraFor(w.track, p)
      const view = chaseMotion(p)
      // Reproduce the capped landscape lens at cruising speed.
      const wide = 634 * (1 - view.zoom)
      for (const [width, focal, boom = trailing(focal, view.pace), ground = 324] of [
        [260, 310], [345, 310], [640, 439], [345, 318, 6.5, 330], [640, 331, 6.5, 330],
        [890, wide], [954, wide], [960, wide], [1280, wide], [1560, wide], [2160, wide],
      ]) {
        const rig = chaseFrame(undefined, width, focal, boom, raceHorizon(camera, rise), ground, camera)
        const world = projector(w, p, camera, rig.lens, width, rise, view, rig)
        world.compact = width < 768
        const { actor, space } = routed(world, w.track, p)
        const bank = world.bend * view.roll
        let span = 0, top = Infinity, bottom = 0
        vehicle({
          vectors, billboard() {}, driver() {},
          quad(a, b, c, d, color, material) {
            // Sample solid bodywork, wings, tyres and shield, excluding trails.
            if (material !== -5 && material !== -8 && material !== -16) return
            for (const [x, y, z] of [a, b, c, d]) {
              span = Math.max(span, Math.abs(x - bank * y) * rig.lens / z)
              const row = rig.horizon - (y + bank * x) * rig.lens / z
              top = Math.min(top, row)
              bottom = Math.max(bottom, row)
            }
          },
        }, space, actor, true, 211)
        assert.ok(span > Math.min(width, 960) * .12 && span < width / 2 && top > 0 && bottom < 720,
          'circuit ' + circuit + ', route ' + route + ', width ' + width + ', span ' + span + ', rows ' + top + ' to ' + bottom)
      }
    }
  }
}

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
