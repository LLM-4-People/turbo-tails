import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skiTrack } from '../public/alpine.js'
import { rearShield } from '../public/graphics.js'
import { mapContext } from './map-context.js'

// Work in rear-sprite units. The lens and display scale the entire
// assembly together, including in the smaller split-screen viewports.
function field(angle, stun, { tilt = 0, span = 0, dive = 0, ski = 0, lift = 145 } = {}) {
  const c = mapContext()
  let w = 1, h = 1
  c.scale = (x, y) => { w *= x; h *= y }
  c.ellipse = (x, y, a, b) => {
    assert.equal(x, 0)
    assert.equal(y, 0)
    c.scale(a, b)
  }
  rearShield(c, angle, stun, tilt, span, dive, ski, lift)
  return { w, h, gap: (x, y) => (1 - Math.hypot(x / w, y / h)) * Math.min(w, h) }
}

test('the rear shield clears ears, tyres, wing lights and dive fins under steering and stun', () => {
  const road = field(0, 0)
  assert.ok(road.w <= 240 && road.h <= 240)
  for (const angle of [-.56, -.43, -.25, 0, .25, .43, .56]) for (const stun of [-.18, 0, .18]) {
    function clears(shield, x, y, radius = 0) {
      for (const side of [-1, 1]) {
        const a = side * x * Math.cos(angle) - angle * (78 + .55 * y)
        const b = y - .16 * angle * x * side
        const u = a * Math.cos(stun) - b * Math.sin(stun)
        const v = a * Math.sin(stun) + b * Math.cos(stun) + 145
        assert.ok(shield.gap(u, v) > radius + 6, [angle, stun, x, y].join(', '))
      }
    }
    // Outermost pixels at neutral and full lean in the rear portrait.
    const body = field(angle, stun)
    clears(body, 64, -366)
    clears(field(angle, stun, { tilt: .344 }), 166, -321)
    clears(body, 154, 3)
    for (const k of [0, .5, .85, .95, 1]) {
      const wings = field(angle, stun, { span: 128 * k }), dive = field(angle, stun, { dive: k })
      clears(wings, 128 + 128 * k, -128, 6)
      clears(dive, 132 + 92 * k, -38 - 29.5 * k)
      clears(dive, 132, -38, 45 * k)
    }
  }
})

test('the rear shield reaches the snow beyond both runners during lift and countersteer', () => {
  for (const angle of [-.56, -.3, 0, .3, .56]) for (const k of [.1, .5, .75, 1]) {
    for (const lift of [134, 154, 167, 316]) {
      const { gap } = field(angle, 0, { ski: k, lift })
      for (const side of [-1, 1]) for (const steer of [-1, 1]) {
        const nose = side * (angle * 196 + steer * 29) - 19
        for (const [x, y] of [[31, 17], [42, 1], [nose + 33, -73], [nose - 11, -125]]) {
          const u = side * (skiTrack(k) * 96 + x * k) - 116 * angle
          assert.ok(gap(u, lift + y * k) > 6)
        }
      }
    }
  }
})
