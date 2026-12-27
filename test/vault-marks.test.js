import assert from 'node:assert/strict'
import test from 'node:test'
import { guardRail } from '../public/environment.js'
import { forwardSpeed, roadHalfWidth } from '../public/chassis.js'
import { vaultTiming } from '../public/vault.js'
import { vaultMarks } from '../public/vault-marks.js'

function view(phase, slide, { correction, ...state } = {}, start = 0, end = 600) {
  const d = 300
  const track = { height: new Float32Array(end + 300), crests: [{ d, end: 520 }] }
  track.height[d] = 10
  const p = { id: 0, v: 50, lateral: 0, steer: 0, slide, ...state }
  p.d = d - phase * forwardSpeed(p)
  const corners = Array.from({ length: 4 }, () => [])
  const faces = []
  const slope = .17
  vaultMarks({
    corners,
    distance: gap => Math.abs(gap) < 100,
    quad(a, b, c, e, color) {
      assert.deepEqual([a, b, c, e], corners)
      faces.push({ color, points: corners.map(([x, y, z]) => [x, y - z * slope, z]) })
    },
  }, {
    start, end,
    at(z, x, y, out) {
      out[0] = x
      out[1] = y + z * slope
      out[2] = z
      return out
    },
  }, { track, physicsPlayers: correction ? [{ ...p, d: p.d + correction }] : undefined }, p)
  return faces
}

test('vault wings stay attached to both rails and double only on a charged release', () => {
  const hold = view(.5, 1)
  const fire = view(.1, 1)
  assert.deepEqual(view(.6, 1, { v: 78, lateral: .41 }), hold)
  assert.deepEqual(view(-.1, 1), fire)
  const pins = frame => frame.filter(f => f.points[0][1] < 1)
  const wings = (frame, color) => frame.filter(f => f.color === color)
  assert.deepEqual(pins(hold).map(f => f.points[0][2]), [290, 290, 305, 305, 320, 320])
  assert.equal(pins(fire).length, pins(hold).length)
  for (const [i, { points }] of pins(hold).entries()) {
    const [x, y] = points[0]
    assert.ok(Math.abs(x) > guardRail && y > .8 && y < .97)
    assert.equal(Math.sign(x), i % 2 ? 1 : -1)
  }
  for (const face of fire) {
    for (const [x, y, z] of face.points) {
      assert.ok(Math.abs(x) > roadHalfWidth && y > 0 && Number.isFinite(z))
    }
  }
  assert.equal(wings(hold, 0x4ef4ff).length, 12)
  assert.equal(wings(view(.1, .5), 0x4ef4ff).length, 12)
  assert.equal(wings(fire, 0xffdb18).length, 24)
})

test('a corrected online pose changes wing timing without displacing the rail pins', () => {
  const { start } = vaultTiming
  assert.deepEqual(view(start - .04, 1, { correction: -4 }), view(start + .04, 1))
  assert.deepEqual(view(start + .04, 1, { correction: 4 }), view(start - .04, 1))
})

test('vault marks obey the local camera, action window and seat eligibility', () => {
  const partial = view(.5, 1, {}, 300, 310)
  assert.ok(partial.length)
  for (const face of partial) assert.ok(face.points.every(([, , z]) => z >= 300 && z <= 310))
  assert.equal(view(.5, 1, {}, 100, 220).length, 0)
  assert.equal(view(vaultTiming.lead + .01, 1).length, 0)
  assert.equal(view(vaultTiming.end - .01, 1).length, 0)
  assert.equal(view(-.1, 0).length, 0)
  for (const state of [{ jump: 3 }, { route: 2 }, { charge: .5 }, { rescue: 1 }])
    assert.equal(view(.2, 1, state).length, 0)
})
