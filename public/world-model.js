import { orbitVector } from './gravity.js'
import { faceAxis, projectionPool, spar, vectorAt } from './mesh.js'
import { orb } from './pageant.js'

// One set of scratch vertices per immediate renderer. Landmarks, animated
// obstacles and the course picker all share the same units and topology.
const toolkit = Symbol('world models')
const forward = { s: 0, c: 1 }
// Reserve a UV cell for the four edges of a solid panel. Other lacquer
// surfaces use the same stream but can span many smooth interior seams.
export const bevelU = 32
const bevel = [bevelU, 0, bevelU+1, 1]
const boxFaces = [
  [0,2,3,1], [4,5,7,6], [0,4,6,2], [1,3,7,5], [0,1,5,4], [2,6,7,3],
]

function normalize(x, y, z, n) {
  const length = Math.sqrt(x*x + y*y + z*z)
  if (length < 1e-9) return false
  n[0] = x / length
  n[1] = y / length
  n[2] = z / length
  return true
}

function kit() {
  const points = [], vectors = [], frame = {}, origin = [], axis = []
  let c, s, ox, oy, oz, sphere
  function place(d, x, y = 0, pin) {
    // Keep a trailing prop moving away after its pivot leaves the
    // projector. A rigid gate never piles up on the nearest sampled row.
    const pivot = d < m.world.start ? m.world.start : d
    const q = m.world.frame?.(pivot, frame) ?? forward
    const location = pin ?? m.world.at(pivot, x, y, origin)
    c = q.c
    s = q.s
    sphere = m.world.sphere && q
    ox = location[0] + s * (d - pivot)
    oy = location[1]
    oz = location[2] + c * (d - pivot)
    m.matte = false
    m.d = d
    m.x = x
    m.y = y
    m.near = Math.abs(d - m.p.d) <= 110
    m.detail = m.near && !m.world.compact && !m.draw.simple
    return m
  }
  function orient(p, x, y, z) {
    p[0] = x*c + z*s
    p[1] = y
    p[2] = z*c - x*s
    if (sphere) orbitVector(sphere, p)
  }
  function translate(p, x, y, z) {
    orient(p, x, y, z)
    p[0] += ox
    p[1] += oy
    p[2] += oz
    return p
  }
  function point(i, x, y, z) {
    return translate(vectorAt(points, i), x, y, z)
  }
  function turn(p, n) {
    translate(p, p[0], p[1], p[2])
    orient(n, n[0], n[1], n[2])
  }
  const surface = () => m.matte ? -16 : -5
  function face(a, b, u, v, color, alpha = 1, uv) {
    if (faceAxis(a, b, u, v, normalize, axis))
      m.draw.quad(a, b, u, v, color, alpha < 1 ? -1 : surface(), uv, alpha, axis)
  }
  function corner(i, p) {
    return point(i, p[0], p[1], p[2])
  }
  function panel(a, b, u, v, color, alpha) {
    face(corner(0, a), corner(1, b), corner(2, u), corner(3, v), color, alpha)
  }
  // Roll, pitch, yaw about +z, +x and +y respectively. A model stays
  // rigid even when two road cross sections straddle a sharp hairpin.
  function box(x, y, z, width, height, depth, color, yaw = 0, pitch = 0, roll = 0) {
    const a = Math.cos(roll), b = Math.sin(roll)
    const g = Math.cos(pitch), h = Math.sin(pitch)
    const r = Math.cos(yaw), t = Math.sin(yaw)
    for (let i = 0; i < 8; i++) {
      const u = (i & 1 ? .5 : -.5) * width
      const v = (i & 2 ? .5 : -.5) * height
      const w = (i & 4 ? .5 : -.5) * depth
      const dx = u*a - v*b, rise = u*b + v*a, dz = rise*h + w*g
      point(i, x + dx*r + dz*t, y + rise*g - w*h, z + dz*r - dx*t)
    }
    for (let i = 0; i < boxFaces.length; i++) {
      const f = boxFaces[i]
      face(points[f[0]], points[f[1]], points[f[2]], points[f[3]], color, 1, bevel)
    }
  }
  function ball(x, y, z, rx, ry, rz, color, steps = 8) {
    if (rx > 0 && ry > 0 && rz > 0)
      orb(m.draw.quad, color, x, y, z, rx, ry, rz, steps, Math.ceil(steps/2), 0, surface(), 1, vectors, turn)
  }
  function rod(x, y, z, X, Y, Z, radius, color, steps = 6, tipRadius = radius) {
    const base = point(0, x, y, z), tip = point(1, X, Y, Z)
    // Avoid a vanishing cross product when the shaft is nearly vertical.
    const rim = Math.abs(X-x) < Math.abs(Y-y) ? point(2, x+1, y, z) : point(2, x, y+1, z)
    spar(m.draw.quad, vectors, base, tip, rim, radius, color, 0, steps, tipRadius, surface())
  }
  function glow(x, y, z, radius, color, alpha = .5) {
    m.draw.billboard?.(point(0, x, y, z), radius*2, radius*2, undefined, color, alpha, -9)
  }
  const m = { place, point, panel, box, ball, rod, glow }
  return m
}

export function worldModel(draw, world, w, p, t) {
  const m = projectionPool(draw.quad, toolkit, kit)
  m.matte = false
  m.draw = draw
  m.world = world
  m.w = w
  m.p = p
  m.t = t
  return m
}

// Persistent vector storage must not retain a previous race, its player
// snapshots or either viewport's projection after the scenery pass.
export function releaseWorld(draw) {
  const m = (draw.quad.renderer ?? draw.quad)[toolkit]
  if (m) m.draw = m.world = m.w = m.p = null
}
