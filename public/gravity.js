import { cross, mix, sides, smooth } from './math.js'
import { hoverHeight, roadHalfWidth } from './chassis.js'
import { magneticPose, magneticSection, magneticWidth, spaceLine } from './play-space.js'
import { faceAxis } from './mesh.js'
import { sceneNear } from './environment.js'

// Survey the course on the inside of a sphere. Use the arc length of
// the horizontal displacement, before adding any pursuit-camera pan.
// The local up vector points to the same centre from every road row.
const radius = 420, pavement = 8
export function orbitRow(q, x, z, sin, cos) {
  const distance = Math.sqrt(x * x + z * z)
  const arc = distance / radius
  const gain = distance ? Math.sin(arc) / distance : 1 / radius
  const u = x * cos - z * sin, v = x * sin + z * cos
  q.nx = -u * gain
  q.ny = Math.cos(arc)
  q.nz = -v * gain
  q.x += u * (radius * gain - 1)
  q.y += radius * (1 - q.ny)
  q.z += v * (radius * gain - 1)
}

// Rotate the whole cross section into its tangent plane. A column stays
// the same height even high on the far wall or with a rear-facing lens.
export function orbitVector(q, out) {
  const along = out[0] * q.nx + out[2] * q.nz
  const shift = out[1] - along / (1 + q.ny)
  out[0] += q.nx * shift
  out[1] = out[1] * q.ny - along
  out[2] += q.nz * shift
  return out
}

export function orbitPoint(q, out) {
  out[0] -= q.x
  out[1] -= q.y
  out[2] -= q.z
  orbitVector(q, out)
  out[0] += q.x
  out[1] += q.y
  out[2] += q.z
}

// Track the middle of the chassis as the tyres climb the wall. Settle
// inside the pipe, keeping the horizon upright for the entire crossing.
export function coilView(track, p, eye, lift, center, anchor) {
  const q = magneticPose(track, p.d, p.x)
  if (!q?.k) return
  const cos = Math.cos(q.roll)
  const tilt = (1 - cos) * .5
  const x = q.x - (2 + lift) * Math.sin(q.roll)
  return {
    tilt, k: q.k,
    center: x + (center - p.x * roadHalfWidth) * (1 - q.k),
    anchor: x + (anchor - p.x * roadHalfWidth) * (1 - q.k),
    eye: q.y + lift * cos + mix(eye - lift, -2, tilt),
  }
}

// The walls unroll into ordinary pavement at either mouth. Rails and
// inlays use the full strip width while an axle or a pickup keeps its
// actual width in metres, measured from its lane on the curved surface.
export function magneticRoad(w, flat) {
  const { track } = w
  let previous, section
  function site(d) {
    if (d !== previous) {
      previous = d
      section = magneticSection(track, d)
    }
    return section
  }
  function deck(d, x, y = 0, out) {
    const q = magneticPose(track, d, x / roadHalfWidth, site(d))
    if (!q?.k) return flat(d, x, y, out)
    if (!y) return flat(d, q.x, q.y, out)
    return flat(d, q.x - y * Math.sin(q.roll), q.y + y * Math.cos(q.roll), out)
  }
  function actor(r) {
    const q = magneticPose(track, r.d, r.x, site(r.d))
    if (!q) return
    const x = r.x * roadHalfWidth
    return (d, u, y, out) => {
      const k = d === r.d ? q.k : magneticPose(track, d, 0, site(d))?.k ?? 0
      return deck(d, x + (u - x) * roadHalfWidth / magneticWidth(k), y, out)
    }
  }
  return {
    at: (d, x, y, out) => (Math.abs(x) <= pavement ? deck : flat)(d, x, y, out),
    charge: d => spaceLine(w, d),
    deck, actor,
  }
}

function normalized(v) {
  const length = Math.hypot(...v) || 1
  for (let i = 0; i < 3; i++) v[i] /= length
  return v
}

// Derive the vehicle frame from the same points used for its tread and
// shadow. Orthogonalize on the way into the coil where the strip twists.
export function surfaceFrame(part, at, d, x) {
  const back = at(d - 1, x), front = at(d + 1, x)
  const left = at(d, x - .25), right = at(d, x + .25)
  const forward = normalized(front.map((v, i) => v - back[i]))
  const up = normalized(cross(forward, right.map((v, i) => v - left[i])))
  const axes = [cross(up, forward), up, forward]
  const length = Math.hypot(forward[0], forward[2]) || 1
  return { ...part, s: forward[0] / length, c: forward[2] / length, axes }
}

// The low rig can otherwise crop a wheel as it passes overhead. Fit
// both axles and the helmet, including in a narrow sideways split view.
export function coilLens(world, p, width) {
  const { d } = p, x = p.x * roadHalfWidth
  const { bank, horizon } = world
  const at = world.coilRoad.actor(p)
  const origin = at(d, x)
  const { axes: [right, up, forward] } = surfaceFrame(world.frame(d), at, d, x)
  const lift = hoverHeight(p)
  let lens = world.lens
  for (const top of sides) {
    const h = lift + (top < 0 ? -.28 : 4.17)
    const reach = top < 0 ? 2.32 : 1.32
    for (const a of sides) for (const b of sides) {
      const px = origin[0] + up[0] * h + reach * (a * right[0] + b * forward[0])
      const py = origin[1] + up[1] * h + reach * (a * right[1] + b * forward[1])
      const z = origin[2] + up[2] * h + reach * (a * right[2] + b * forward[2])
      const y = py + bank * px
      lens = Math.min(lens, (width / 2 - 14) * z / Math.abs(px - bank * py),
        ((y > 0 ? horizon : 720 - horizon) - 28) * z / Math.abs(y))
    }
  }
  return mix(world.lens, lens, smooth(world.coil.k * 10))
}

// Each adjacent pair of road cells shares one sampled edge. Reuse the
// same storage on the return trip through the tube in free camera mode.
const panels = 32
const step = pavement * 2 / panels
export function coilRow(road, d, row) {
  row.charge = road.charge(d)
  if (!row.charge) return
  const edge = row.edge ??= []
  for (let i = 0; i <= panels; i++) {
    edge[i] = road.deck(d, i * step - pavement, 0, edge[i])
  }
  const x = row.charge * roadHalfWidth
  row.left = road.deck(d, x - .09, .086, row.left)
  row.right = road.deck(d, x + .09, .086, row.right)
}

// A sideways camera arm can briefly sit outside a banked wall. Remove
// the intervening back faces so that the driver remains visible.
const facing = (i, j, k, a) =>
  i * a[0] + j * a[1] + k * a[2] >= sceneNear * Math.sqrt(i*i + j*j + k*k)
export function coilStrip(quad, first, last, z, end, color, material, near, far, glow) {
  const a = first.edge, b = last.edge
  const uv = [0, z, 0, end]
  for (let i = 0; i < panels; i++) {
    if (a[i][2] < 16 && !faceAxis(a[i], a[i + 1], b[i + 1], b[i], facing, a[i])) continue
    uv[0] = i * step - pavement
    uv[2] = uv[0] + step
    quad(a[i], a[i + 1], b[i + 1], b[i], color, material, uv, 1, near, near, far, far)
  }
  if (first.left[2] >= 16 || faceAxis(first.left, first.right, last.right, last.left, facing, first.left))
    quad(first.left, first.right, last.right, last.left, glow, -5)
}
