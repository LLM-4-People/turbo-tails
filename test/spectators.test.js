import assert from 'node:assert/strict'
import test from 'node:test'
import { spectators } from '../public/spectators.js'

// Both triangles have a different slope. Keep copies as the renderer
// consumes the same temporary vectors for every part of every mascot.
function render({ side = 1, angle = 0, depth = 18, tick = 41, cheer = 0, variant = 3, compact = false } = {}) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const deck = [[-3, 0, -1.38], [3, .32, -1.38], [3, .63, 1.32], [-3, -.13, 1.32]]
    .map(([x, y, z]) => [x * side * c - z * s, y, depth + x * side * s + z * c])
  const seats = [], faces = []
  function quad(a, b, c, d, color, material, uv, alpha, ...normals) {
    if (material === -4) {
      seats.push(faces.length)
      return
    }
    assert.equal(material, -16)
    const points = [a, b, c, d].map((p, i) => [...p, ...normals[i]])
    faces.push({ color, points })
  }
  spectators(quad, [], deck, side, tick, variant, cheer, { sideLimit: 1, compact })
  return { seats, faces }
}

test('each fan keeps both feet on the boards while the body and paws cheer', () => {
  for (const variant of [3, 5]) {
    const idle = render({ variant })
    const active = render({ variant, cheer: 1 })
    assert.equal(active.seats.length, variant === 3 ? 3 : 2)
    assert.deepEqual(active.seats, idle.seats)
    function contacts(points) {
      const feet = new Set()
      for (const [x, y, z] of points) {
        const u = (x + 3) / 6, v = (z - 18 + 1.38) / 2.7
        const floor = u > v ? .32 * (u - v) + .63 * v : .63 * u - .13 * (v - u)
        assert.ok(u > 0 && u < 1 && v > 0 && v < 1)
        assert.ok(y - floor > -1e-8 && y - floor < 3.5)
        if (Math.abs(y - floor) < 1e-8) feet.add(x + ',' + z)
      }
      return feet
    }
    for (const [i, start] of active.seats.entries()) {
      const row = frame => frame.faces.slice(start, frame.seats[i + 1]).flatMap(face => face.points)
      const body = row(active)
      const feet = contacts(body)
      assert.equal(feet.size, 2)
      assert.deepEqual(contacts(row(idle)), feet)
      assert.notDeepEqual(row(idle), body)
      const depth = body.map(p => p[2])
      assert.ok(Math.max(...depth) - Math.min(...depth) > .94)
    }
  }
})

test('the corner positions and lighting normals rotate with the stand, including a side view', () => {
  const { faces } = render()
  const side = render({ angle: Math.PI / 2 }).faces
  const opposite = render({ side: -1 }).faces
  const close = (a, b) => Math.abs(a - b) < 1e-8
  for (const [i, face] of faces.entries()) {
    for (const [j, [x, y, z, u, v, w]] of face.points.entries()) {
      assert.ok(close(u * u + v * v + w * w, 1))
      const across = [18 - z, y, 18 + x, -w, v, u]
      const mirror = [-x, y, z, -u, v, w]
      assert.ok(side[i].points[j].every((value, k) => close(value, across[k])))
      assert.ok(opposite[i].points[j].every((value, k) => close(value, mirror[k])))
    }
  }
})

test('the spectator mesh stays bounded and retains depth through every detail level', () => {
  let previous = Infinity
  for (const [depth, compact, limit] of [[18, false, 1000], [18, true, 610], [94, false, 240], [180, false, 120]]) {
    const { faces } = render({ depth, compact })
    assert.ok(faces.length <= limit && faces.length < previous)
    previous = faces.length
    const positions = faces.flatMap(face => face.points.map(p => p[2]))
    assert.ok(Math.max(...positions) - Math.min(...positions) > .8)
    assert.ok(new Set(faces.map(face => face.color)).size >= 6)
  }
  assert.equal(render({ depth: -12 }).faces.length, 0)
})
