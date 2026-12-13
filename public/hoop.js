import { unitRing, vectorAt } from './mesh.js'
import { smooth } from './math.js'
import { obstruction, orbitCoverage, visibleModel } from './environment.js'

// A closed, lacquered collar. Radius offset and depth are in metres.
// The two narrow inlays straddle the nominal target on both faces.
const profile = [
  [-.19, 0, -1, 0], [-.045, -.16, -.2, -1], [.066, -.16, .2, -1],
  [.22, 0, 1, 0], [.066, .16, .2, 1], [-.045, .16, -.2, 1],
]
const halo = [0, -.46, 1, .46], glow = [0, 0, 1]
const white = 0xfffee7, metal = 0x34456c

// The centre is an opening. Test the band against the line of sight
// instead, then dissolve its housing, inlays, contacts and glow together.
function hoopCoverage(world, [x, y, z], [a, bank, b], height) {
  const focus = world.pilot.point
  if (z - Math.abs(b) >= focus[2] || z + Math.abs(b) <= 0) return 1
  let blocked = 0
  // Use the same samples in both detail levels so the fade cannot jump
  // when the second seat switches to the compact mesh.
  const rim = unitRing(36)
  for (let i = 0; i < rim.length - 1 && blocked < 1; i++) {
    const [u, v] = rim[i]
    blocked = Math.max(blocked, obstruction(focus, x + a*u, y + bank*u + height*v, z + b*u, .38))
  }
  return orbitCoverage(world.sin, blocked)
}

export function hoop(draw, center, across, height, options) {
  const { world } = options
  if (world?.orbit) {
    // Include the luminous collar and the contact bevel on either face.
    const ring = Math.max(1 + halo[3], 1 + .35 / height)
    const reach = Math.max(Math.abs(across[0]), Math.abs(across[2])) * ring + .17
    if (!visibleModel(world, center, reach)) return
  }
  if (!world?.pilot) return collar(draw, center, across, height, options)
  world.groupCoverage = hoopCoverage(world, center, across, height)
  try {
    if (world.groupCoverage) collar(draw, center, across, height, options)
  } finally {
    world.groupCoverage = undefined
  }
}

// The across vector includes the local road bank and the actual half width
// of the target. Its horizontal perpendicular gives the depth of the metal,
// even when the camera looks down the lip from the side.
function collar({ quad, vectors = [] }, center, across, height, { angle, paint, light, compact, jet }) {
  const [x, y, z] = center
  const [a, bank, b] = across
  const width = Math.hypot(a, b)
  const reach = Math.abs(b) * (1 + halo[3])
  const alpha = jet ? smooth((z + reach - 1.1) / 2.5) * smooth((197 - z + reach) / 140) : 1
  if (!width || alpha < .008) return
  const cos = a / width, sin = -b / width
  const close = z < 48 && !compact
  const steps = close ? 36 : z < 95 ? 24 : 12
  const circle = unitRing(steps)
  let count = 0
  function put(x, y, z) {
    const p = vectorAt(vectors, count++)
    p[0] = x
    p[1] = y
    p[2] = z
  }
  function point(u, v, r, d) {
    put(x + a*u*r + sin*d, y + (bank*u + height*v)*r, z + b*u*r + cos*d)
  }

  // Keep the aperture still while the three jet contacts orbit it.
  // Transform shared vertices once, including normals for the rear bevel.
  const stride = 2 * profile.length + (jet ? 2 : 0)
  for (let i = 0; i < steps; i++) {
    const [u, v] = circle[i]
    const slope = (height*u - bank*v) / width
    const scale = 1 / Math.sqrt(slope*slope + v*v)
    const nx = slope * scale * cos, ny = v * scale, nz = -slope * scale * sin
    for (const [dr, d, radial, axial] of profile) {
      point(u, v, 1 + dr / height, d)
      put(nx*radial + sin*axial, ny*radial, nz*radial + cos*axial)
    }
    if (jet) {
      point(u, v, 1 + halo[1], 0)
      point(u, v, 1 + halo[3], 0)
    }
  }
  const rows = count
  for (let i = 0; i < rows; i += stride) {
    const k = (i + stride) % rows
    for (let j = 0; j < profile.length; j++) {
      const s = j * 2, t = (j + 1) % profile.length * 2
      const inlay = j === 1 || j === 4
      const color = inlay ? white : j === 0 || j === 5 ? paint : light
      quad(vectors[i+s], vectors[k+s], vectors[k+t], vectors[i+t], color, inlay ? -1 : -5, undefined, alpha,
        vectors[i+s+1], vectors[k+s+1], vectors[k+t+1], vectors[i+t+1])
    }
    if (jet) {
      const p = i + stride, q = k + stride
      quad(vectors[p-2], vectors[q-2], vectors[q-1], vectors[p-1], paint, -62, halo, alpha, glow)
    }
  }

  // Each rotating clasp is a short extruded arc with two end caps. The
  // inner edge bites into the bevel so no strip floats above the casing.
  const contacts = jet ? 3 : close ? 8 : 4
  const dial = jet ? 36 : 24
  const arc = unitRing(dial)
  const span = jet || close ? 2 : 4
  const slices = z >= 95 ? span / 2 : span
  const outer = jet ? 1.23 : 1 + .35 / height
  const inner = 1 + .14 / height
  const section = jet ? 6 : 4
  const c = Math.cos(angle), s = Math.sin(angle)
  for (let i = 0; i < contacts; i++) {
    for (let j = 0; j <= slices; j++) {
      const step = i * dial / contacts + j * span / slices - (jet ? 1 : 0)
      const [u, v] = arc[step < 0 ? step + dial : step]
      const h = u*c - v*s, k = u*s + v*c
      const p = count
      point(h, k, inner, -.104)
      if (jet) point(h, k, 1.135, -.143)
      point(h, k, outer, -.063)
      point(h, k, outer, .063)
      if (jet) point(h, k, 1.135, .143)
      point(h, k, inner, .104)
      if (j) for (let n = 0; n < section; n++) {
        const m = (n + 1) % section
        const color = jet
          ? n === 2 ? white : n === 1 || n === 3 ? paint : metal
          : n === 3 ? metal : n === 1 || j === 1 ? white : paint
        quad(vectors[p-section+n], vectors[p+n], vectors[p+m], vectors[p-section+m], color, -1, undefined, alpha)
      }
      if (!j || j === slices) for (let q = p + 1; q < p + section - 1; q += 2) {
        const a = vectors[p], b = vectors[q], c = vectors[q+1], d = vectors[q+2]
        if (j) quad(d, c, b, a, metal, -1, undefined, alpha)
        else quad(a, b, c, d, metal, -1, undefined, alpha)
      }
    }
  }
}
