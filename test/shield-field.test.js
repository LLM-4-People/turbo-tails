import assert from 'node:assert/strict'
import { test } from 'node:test'
import { glacier, sky, water } from '../public/branches.js'
import { cameraFor, chaseFrame, projector, raceHorizon, rigs, trailing } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { bodyFrame, joints, seatFrame, transform } from '../public/joints.js'
import { unitRing } from '../public/mesh.js'
import { jointOf, vertexStride } from '../public/sculpt.js'
import { createStudio } from '../public/studio.js'
import { cars } from '../public/track.js'
import { createVehicle } from '../public/vehicle.js'

// Compare projected extents, including diagonals and the nearest point
// to the eye. The back of the shield is culled before submission.
function bounds() {
  const axes = unitRing(16)
  const span = new Float64Array(axes.length).fill(-Infinity)
  function point([x, y, z]) {
    const u = x / z, v = y / z
    for (let i = 0; i < axes.length - 1; i++)
      span[i] = Math.max(span[i], u * axes[i][0] + v * axes[i][1])
    span[axes.length - 1] = Math.max(span[axes.length - 1], -z)
  }
  function mesh({ vertices }, bones) {
    const matrices = Array.from({ length: bones.length / 16 }, (_, i) => bones.slice(i * 16, (i + 1) * 16))
    for (let i = 0; i < vertices.length; i += vertexStride) {
      point(transform(matrices[jointOf(vertices[i + 3])], vertices.subarray(i, i + 3)))
    }
  }
  return { span, point, mesh }
}

test('the shield surrounds every kart, moving wheel, folded or deployed foil and articulated pilot', () => {
  const vehicle = createVehicle(), vectors = []
  const { raceShell, cast } = createStudio()
  const w = createGame(770, { circuit: 0 }, [{}])
  const poses = [
    [320, 0, {}],
    [640, 1.1, { steer: -1, slide: 1, roll: .12, pitch: -.1, brake: 1 }],
    [1280, Math.PI, { route: sky, deploy: 1, climb: 8, steer: 1 }],
    [345, -1.52, { route: water, deploy: 1, climb: -6, steer: -1 }],
    [640, -.83, { route: sky, deploy: .41, steer: 1 }],
    [720, -.68, { route: glacier, deploy: 1, steer: 1, slide: 1 }],
    [360, .19, { jump: 51, air: 98, glide: 0 }],
    [1280, -2.2, { jump: 27, air: 55, spinAt: 26, twist: 40, trick: 2 }],
  ]
  for (const car of cars.keys()) for (const [i, [width, x, pose]] of poses.entries()) {
    const p = { ...w.players[0], d: 75, x: 0, car, skin: car, shield: 82, v: 66, ...pose }
    const camera = cameraFor(w.track, p)
    const lens = Math.max(330, Math.min(634, width * .73))
    const chase = { mix: rigs[i % rigs.length], field: 1, x, y: Math.sin(i), zoom: .6 }
    const rig = chaseFrame(chase, width, lens, trailing(lens, .8), raceHorizon(camera, 0), 318, camera)
    const space = projector(w, p, camera, rig.lens, width, 0, undefined, rig)
    space.compact = width < 700
    space.power = 2
    const shell = bounds(), kart = bounds()
    let near = false, far = false
    vehicle({
      vectors, billboard() {},
      quad(a, b, c, d, color, material, uv, alpha = 1) {
        const shield = material === -8 && uv[1] < 0
        if (shield) {
          near ||= uv[0] < 0
          far ||= uv[0] > 0
          assert.ok(uv.every(Number.isFinite) && alpha > 0 && alpha < 1)
        } else if (material === -4 || material === -19 || material === -1 && alpha < 1) return
        const { point } = shield ? shell : kart
        point(a)
        point(b)
        point(c)
        point(d)
      },
      driver(body, racer, tick, pose, level) {
        kart.mesh(raceShell(car, level), bodyFrame(body))
        kart.mesh(cast.model(racer.skin, level), joints(seatFrame(body), racer, tick, pose))
      },
    }, space, p, true, 39, null, 0)
    assert.ok(near && far)
    assert.ok(shell.span.every((edge, j) => edge > kart.span[j]), 'kart ' + car + ' pose ' + i)
  }
})

test('the distant shield clears swept wings and fins at full trim and retracts when cleared', () => {
  const vehicle = createVehicle()
  const base = createGame(770, { circuit: 0 }, [{ skin: 1, car: 11 }]).players[0]
  for (const [angle, pose] of [
    [0, { route: sky, d: 70, steer: 1, lateral: 1.7, climb: -13 }],
    [Math.PI / 3, { route: water, d: 64, steer: -1, lateral: -1.7, climb: 7.5, altitude: -1.7 }],
  ]) {
    const p = { ...base, x: 0, v: 29, shield: 180, deploy: 1, slide: 1, ...pose }
    const space = {
      power: 2,
      frame: () => ({ s: Math.sin(angle), c: Math.cos(angle), z: p.d, slope: 0, grade: 0 }),
      at: (d, x, y = 0) => [x, y - 4, d],
    }
    const wing = bounds(), shield = bounds()
    let panels = 0
    const draw = {
      billboard() {},
      quad(a, b, c, d, color, material, uv) {
        const field = material === -8 && uv[1] < 0
        if (field) panels++
        for (const corner of [a, b, c, d]) (field ? shield : wing).point(corner)
      },
    }
    vehicle(draw, space, p, false, 221)
    assert.ok(panels && shield.span.every((limit, i) => limit > wing.span[i]))
    p.shield = panels = 0
    vehicle(draw, space, p, false, 222)
    assert.equal(panels, 0)
  }
})
