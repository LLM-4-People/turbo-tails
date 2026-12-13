import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spire } from '../public/expansion.js'
import { tunnels } from '../public/tunnels.js'

function capture() {
  const faces = []
  function quad(a, b, c, d, color, m, uv, alpha, ...axes) {
    faces.push({ points: [a, b, c, d], color, m, uv, axes })
  }
  return { faces, quad }
}

function chamber(id, compact, yaw = 0) {
  const { faces, quad } = capture()
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const world = {
    compact, frame: () => ({ c, s }),
    layout: { width: () => 100, height: () => 0 },
    at: (z, x, y) => [c * x + s * z, y, c * z - s * x],
  }
  const draw = {
    quad, atlas: { foliage: [], wilds: [] }, distance: () => true, billboard() {},
  }
  const track = { id, tunnels: [{ start: 60, end: 114 }] }
  tunnels(draw, world, { track }, { d: 57 }, 0, 23)
  return faces
}

// The renderer splits a quad along its first diagonal. Check both
// triangles, including the common edge, so a folded pair cannot pass.
function closed(faces) {
  const edges = new Map()
  let volume = 0
  const key = p => p.map(x => Math.round(1e6 * x)).join(',')
  for (const { points: [a, b, c, d] } of faces) {
    for (const [u, v] of [[b, c], [c, d]]) {
      const x = key(a), y = key(u), z = key(v)
      if (x === y || y === z || z === x) continue
      for (const [p, q] of [[x, y], [y, z], [z, x]]) {
        assert.ok(!edges.has(p + '/' + q))
        edges.set(p + '/' + q, q + '/' + p)
      }
      volume += a[0] * (u[1] * v[2] - u[2] * v[1]) + a[1] * (u[2] * v[0] - u[0] * v[2])
        + a[2] * (u[0] * v[1] - u[1] * v[0])
    }
  }
  assert.ok(Math.abs(volume) > 1e-5)
  for (const opposite of edges.values()) assert.ok(edges.has(opposite), opposite)
}

function connected(faces, start) {
  assert.ok(start)
  const points = new Set(start.points)
  const group = new Set()
  for (const p of points) for (const face of faces) {
    if (!group.has(face) && face.points.includes(p)) {
      group.add(face)
      for (const q of face.points) points.add(q)
    }
  }
  return group
}

test('the oak lintel, its braces and hanging lantern housings are solid from below and behind', () => {
  for (const compact of [false, true]) {
    const faces = chamber(1, compact)
    const beam = faces.find(f => f.m === -33 && f.points.every(p => p[1] > 16)
      && Math.abs(f.points[0][0] - f.points[1][0]) > 30)
    const timber = connected(faces, beam)
    assert.equal(timber.size, 6)
    closed(timber)
    const brace = faces.find(f => f.m === -33 && f.color === 0xb6612d)
    closed(connected(faces, brace))
    const cup = faces.find(f => f.color === 0x864119)
    closed(connected(faces, cup))
    const glass = faces.filter(f => f.m === -26 && f.uv?.[1] === -4 && f.points[0][2] > 60)
    assert.ok(glass.length > 0)
    for (const f of glass) {
      assert.equal(f.axes.length, 4)
      assert.ok(f.axes.every(n => n.every(Number.isFinite)))
    }
  }
})

test('raised lamps, shell flutes and swimming fish enclose nonzero volumes', () => {
  for (const compact of [false, true]) {
    const bay = chamber(0, compact)
    for (const tint of [0xffd87f, 0x0a3246, 0x164863]) {
      closed(connected(bay, bay.find(f => f.color === tint)))
    }
    const city = chamber(2, compact)
    const strip = city.find(f => f.m === -26 && f.points[0][2] > 60 && f.uv?.[2] === .17)
    closed(connected(city, strip))
    const ice = chamber(3, compact)
    closed(connected(ice, ice.find(f => f.color === 0x307faa)))
  }
})

test('a radial sweep closes exposed rings and reuses their local coordinates on the end faces', () => {
  for (const n of [5, 6]) for (const height of [-3, 3]) {
    const { faces, quad } = capture()
    let calls = 0
    const pt = (x, y, z) => {
      calls++
      return [x, y, z]
    }
    const profile = [[1, 0], [.76, .61], [.57, 1]]
    spire({ pt, quad }, 0, 6, 19, 2, height, profile, n, 0xffffff, -34, .61)
    closed(faces)
    assert.equal(calls, n * profile.length)
    const ends = faces.filter(f => f.points.every(p => p[1] === f.points[0][1]))
    assert.equal(ends.length, 2 * Math.ceil((n - 2) / 2))
    for (const f of ends) for (const [i, p] of f.points.entries()) {
      const [x, y, z] = f.axes[i]
      assert.deepEqual(p, [x, 6 + y, 19 + z])
    }
    faces.length = 0
    spire({ pt, quad }, 0, -1, 19, 2, 5, profile, n, 0xffffff, -34)
    assert.equal(faces.length, 2 * n + ends.length / 2)
  }
})

test('turning the camera leaves all six chambers and their fixtures in track coordinates', () => {
  for (let id = 0; id < 6; id++) {
    const front = chamber(id, false), reverse = chamber(id, false, Math.PI)
    assert.equal(front.length, reverse.length)
    for (const [i, face] of front.entries()) for (const [j, p] of face.points.entries()) {
      const q = reverse[i].points[j]
      assert.ok(Math.abs(p[0] + q[0]) + Math.abs(p[2] + q[2]) < 1e-8)
      assert.equal(p[1], q[1])
    }
  }
})
