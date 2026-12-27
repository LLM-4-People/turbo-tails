import { instance } from './instance.js'
import { tau } from './math.js'

// Cross sections are fixed model data. A repeated end point closes
// each strip and keeps the texture seam on the same two triangles.
const rings = Object.fromEntries([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 36].map(steps => [
  steps, Object.freeze(Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (i * tau) / steps
    return Object.freeze([Math.cos(angle), Math.sin(angle)])
  })),
]))
export const unitRing = steps => rings[steps]

// Per-view and occlusion callbacks are short lived. Keep temporary
// coordinates with the renderer that consumes them, across both seats.
export function projectionPool(quad, key, build) {
  const owner = quad.renderer ?? quad
  return owner[key] ?? instance(owner, key, build)
}

// Only immediate renderers lend their scratch storage. Retained meshes
// and oversized components always receive independent coordinates.
const vectorLimit = 4096
export function vectorAt(vectors, index) {
  if (!vectors || index >= vectorLimit) return [0, 0, 0]
  return vectors[index] ??= [0, 0, 0]
}

// Only light, weather and spray face the camera. Both renderers copy
// these four points before the next effect can reuse them.
function particleCorner(p, x, y, z) {
  p[0] = x
  p[1] = y
  p[2] = z
}

export function particlePlane(points, pos, width, height, angle) {
  const x = pos[0], y = pos[1], z = pos[2]
  const s = Math.sin(angle), c = Math.cos(angle)
  const w = width * .5, h = height * .5
  const wx = w * c, wy = w * s, dx = h * s, dy = h * c
  const left = x - wx, right = x + wx, low = y - wy, high = y + wy
  particleCorner(points[0], left - dx, low + dy, z)
  particleCorner(points[1], right - dx, high + dy, z)
  particleCorner(points[2], right + dx, high - dy, z)
  particleCorner(points[3], left + dx, low - dy, z)
}

// Cross the two diagonals for an area-weighted normal. Passing the
// components to the consumer avoids allocating a vector per drawn face.
export function faceAxis(a, b, u, v, apply, extra) {
  const x = a[0] - u[0],
    y = a[1] - u[1],
    d = a[2] - u[2]
  const X = b[0] - v[0],
    Y = b[1] - v[1],
    D = b[2] - v[2]
  const i = y * D - d * Y,
    j = d * X - x * D,
    k = x * Y - y * X
  return apply(i, j, k, extra)
}

// A closed tapered spar. Project its rim into the plane perpendicular to
// the shaft, so banking, hull roll and camera yaw also rotate the facets.
export function spar(quad, vectors = [], base, tip, rim, radius, color, sleeve, steps = 4, tipRadius = .83 * radius, material = -16) {
  const up = vectorAt(vectors, 0), down = vectorAt(vectors, 1)
  const right = vectorAt(vectors, 2), front = vectorAt(vectors, 3)
  for (let j = 0; j < 3; j++) {
    up[j] = tip[j] - base[j]
    right[j] = rim[j] - base[j]
  }
  const length = Math.sqrt(up[0] ** 2 + up[1] ** 2 + up[2] ** 2)
  if (length < 1e-8) return
  const skew = (up[0] * right[0] + up[1] * right[1] + up[2] * right[2]) / length
  for (let j = 0; j < 3; j++) {
    up[j] /= length
    down[j] = -up[j]
    right[j] -= up[j] * skew
  }
  const width = Math.sqrt(right[0] ** 2 + right[1] ** 2 + right[2] ** 2)
  if (width < 1e-8) return
  for (let j = 0; j < 3; j++) right[j] /= width
  for (let j = 0; j < 3; j++) {
    const a = (j + 1) % 3, b = (j + 2) % 3
    front[j] = right[a] * up[b] - right[b] * up[a]
  }
  const ring = unitRing(steps)
  const taper = (radius - tipRadius) / length, scale = 1 / Math.sqrt(1 + taper * taper)
  for (let i = 0; i < steps; i++) {
    const k = 4 * (1 + i), [x, z] = ring[i]
    const a = vectorAt(vectors, k), b = vectorAt(vectors, k + 1)
    const n = vectorAt(vectors, k + 2), trim = sleeve && vectorAt(vectors, k + 3)
    for (let j = 0; j < 3; j++) {
      const r = x * right[j] + z * front[j]
      a[j] = base[j] + radius * r
      b[j] = tip[j] + tipRadius * r
      n[j] = (r + up[j] * taper) * scale
      if (trim) trim[j] = a[j] + .67 * (b[j] - a[j])
    }
  }
  for (let i = 0; i < steps; i++) {
    const k = 4 * (1 + i), j = i + 1 < steps ? k + 4 : 4
    const a = vectors[k + 2], b = vectors[j + 2], end = sleeve ? 3 : 1
    quad(vectors[k], vectors[k + end], vectors[j + end], vectors[j], color, material, undefined, 1, a, a, b, b)
    if (sleeve) quad(vectors[k + 3], vectors[k + 1], vectors[j + 1], vectors[j + 3],
      sleeve, material, undefined, 1, a, a, b, b)
  }
  for (let k = 8; k < 4 * steps; k += 8) {
    const last = Math.min(k + 8, 4 * steps)
    quad(vectors[4], vectors[k], vectors[k + 4], vectors[last], color, material, undefined, 1, down)
    if (tipRadius) quad(vectors[5], vectors[last + 1], vectors[k + 5], vectors[k + 1], sleeve || color, material, undefined, 1, up)
  }
}
