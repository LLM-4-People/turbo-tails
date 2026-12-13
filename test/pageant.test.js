import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orb, pageant } from '../public/pageant.js'

// Inspect the two triangles consumed by the actual surface index buffer.
// A cap and its adjoining sides may share positions but have sharp normals.
function solid(emit) {
  const vertices = new Map(), edges = new Set()
  let count = 0, volume = 0
  function index(point) {
    const key = point.join()
    if (!vertices.has(key)) vertices.set(key, vertices.size)
    return vertices.get(key)
  }
  emit((a, b, c, d, color, material, uv, alpha, na, nb, nc, nd) => {
    count++
    const normals = [na, nb, nc, nd], points = [a, b, c, d]
    const ids = points.map(index)
    for (let i = 0; i < 4; i++) {
      const first = ids[i], next = ids[(i + 1) % 4]
      if (first === next) continue
      const key = first + '/' + next
      assert.ok(!edges.has(key), 'overlapping or reversed panel')
      edges.add(key)
    }
    for (let i = 1; i <= 2; i++) {
      if (ids[0] === ids[i] || ids[i] === ids[i+1]) continue
      const [x, y, z] = points[i].map((v, j) => v - a[j])
      const [u, v, w] = points[i+1].map((n, j) => n - a[j])
      const area = [y*w-z*v, z*u-x*w, x*v-y*u]
      const facing = area.reduce((sum, n, j) => sum + n * (na[j] + normals[i][j] + normals[i+1][j]), 0)
      assert.ok(facing > 0, 'inverted or collapsed triangle')
      volume += area[0]*a[0] + area[1]*a[1] + area[2]*a[2]
    }
  })
  for (const edge of edges) {
    const [a, b] = edge.split('/')
    assert.ok(edges.has(b + '/' + a), 'open seam')
  }
  assert.ok(volume > 0)
  return count
}

test('articulated scenery retains closed outward-facing shells at both detail levels', () => {
  for (let kind = 0; kind <= 5; kind++) {
    const draw = compact => solid(quad => pageant(quad, kind, [2, 5, 31], 8, .83, -.62, .19, 46, 1, compact))
    assert.ok(draw(true) < draw(false))
  }
})

test('leaning ellipsoids pair pole triangles and transform each distinct vertex just once', () => {
  const vectors = []
  for (const steps of [3, 4, 5, 8]) for (const rows of [2, 4]) {
    let calls = 0
    function turn(p, n) {
      calls++
      const y = p[1] / 3, x = (p[0] - .7*y) / 2, z = p[2]
      assert.ok(Math.abs(x*x + y*y + z*z - 1) < 1e-12)
      const gradient = [x / 2, (y - .35*x) / 3, z]
      const length = Math.hypot(...gradient)
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(n[i] - gradient[i] / length) < 1e-12)
      for (const v of [p, n]) [v[0], v[2]] = [v[2], -v[0]]
    }
    const faces = solid(quad => orb(quad, 0x88ccff, 0, 0, 0, 2, 3, 1, steps, rows, .7, -5, 1, vectors, turn))
    assert.equal(calls, steps * (rows - 1) + 2)
    assert.equal(faces, steps * (rows - 2) + 2 * Math.ceil(steps / 2))
  }
})
