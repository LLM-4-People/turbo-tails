import { pearlScale } from './bonus.js'
import { glacierBoard } from './blizzard.js'
import { glacier, roadHalfWidth } from './branches.js'
import { mod, sides, tau } from './math.js'
import { unitRing, vectorAt } from './mesh.js'

const { sin, cos, sqrt } = Math
const ivory = 0xfffdf4, ice = 0x58fffa, ink = 0x111447

function rotate(axes, i, j, angle) {
  const c = cos(angle), s = sin(angle)
  const u = axes[i], v = axes[j]
  for (let k = 0; k < 3; k++) {
    const a = u[k], b = v[k]
    u[k] = a * c + b * s
    v[k] = b * c - a * s
  }
  return axes
}

// Aim the enamel face at this seat, including from above or across a fork.
// The collar turns independently so the question never reads backwards.
function face([x, y, z], roll, tilt) {
  const yaw = Math.atan2(x, z) + tilt
  const pitch = Math.atan2(-y, Math.hypot(x, z))
  const a = sin(yaw), b = cos(yaw), h = sin(pitch), k = cos(pitch)
  return rotate([[b, 0, -a], [-a * k, h, -b * k], [a * h, k, b * h]], 0, 2, roll)
}

function unit(x, y, z) {
  const r = Math.hypot(x, y, z) || 1
  return [x / r, y / r, z / r]
}

const cross = (a, b) => unit(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])

// Use the routed pavement itself, including its bank and longitudinal grade.
function footing(at, d, x, origin) {
  const direction = p => unit(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2])
  const right = direction(at(d, x + 1, 0))
  const up = cross(direction(at(d + 1, x, 0)), right)
  return [right, up, cross(right, up)]
}

// One indexed strip builder for the hardware and software renderers. Transform
// each shared vertex just once into the immediate renderer's vehicle scratch.
// The surface basis supplies local texture coordinates in place of normals.
function model({ quad, vectors = [] }, center, scale, frame, alpha = 1, surface = frame) {
  const [u, v, w] = frame, [a, b, c] = surface
  const local = surface !== frame
  let cursor = 0
  function vertex(i, j, steps, x, y, z, nx, ny, nz, color, material = -5) {
    const index = cursor
    const p = vectorAt(vectors, cursor++)
    const normal = vectorAt(vectors, cursor++)
    for (let k = 0; k < 3; k++) {
      p[k] = center[k] + scale * (x * u[k] + y * v[k] + z * w[k])
      normal[k] = nx * a[k] + ny * b[k] + nz * c[k]
    }
    if (!i || !j) return
    const prev = index - 2 * (steps + 1)
    quad(vectors[prev - 2], vectors[prev], p, vectors[index - 2], color, material, undefined, alpha,
      vectors[prev - 1], vectors[prev + 1], normal, vectors[index - 1])
  }
  // Each band ends at a radius, height and axial component of its normal.
  function lathe(steps, rows, shape, material, offset = 0, wave) {
    const ring = unitRing(steps)
    for (let j = 0; j < rows.length; j++) {
      const [radius, height, up, paint, coat = material] = rows[j]
      const outward = local ? 0 : sqrt(1 - up * up)
      for (let i = 0; i <= steps; i++) {
        const [x, z] = ring[i === steps ? 0 : i]
        const r = shape && radius ? radius * shape(x, z, i, j) : radius
        const y = wave && radius ? height + wave(x, z, j) : height
        const color = Array.isArray(paint) ? paint[(i + 3 * j) % paint.length] : paint
        const radial = local ? r : outward
        vertex(i, j, steps, x * r, y, z * r + offset, x * radial, local ? y : up,
          z * radial, color, coat)
      }
    }
  }
  return { lathe, vertex }
}

// Put the shell's samples around the silhouette. The convex back closes
// directly into the equator; the two front slopes cradle the enamel.
const lens = 0x729aff
// Negative U requests the opalescent finish on the front glass only.
const nacre = [-1, 0, -1, 0]
const opal = [
  [0, -.94, -1], [1, .04, .01, 0x4e2ac1], [.982, .224, .25, 0x103677],
  [.85, .518, .54, 0xa7ffff, -1], [.56, .746, .83, lens], [0, .912, 1, lens],
]
const simpleOpal = [opal[0], opal[1], [.85, .58, .54, 0xa7ffff, -1], opal.at(-1)]

// Matched rails ease around both rounded terminals of the question.
// The outline sinks into the glass and the bright inlay follows its
// curvature, so the mark stays attached at grazing angles.
const hook = [
  [-.335, .117, -.335, .117], [-.431, .155, -.225, .155], [-.486, .231, -.176, .229],
  [-.486, .313, -.158, .272], [-.45, .421, -.138, .314], [-.376, .517, -.106, .351],
  [-.268, .596, -.062, .375], [-.135, .643, -.016, .387], [.01, .661, .032, .39],
  [.153, .646, .088, .383], [.285, .595, .128, .362], [.388, .518, .16, .332],
  [.454, .414, .176, .29], [.476, .295, .167, .244], [.455, .185, .134, .2],
  [.393, .091, .067, .156], [.279, .011, -.048, .079], [.168, -.078, -.132, -.019],
  [.144, -.14, -.161, -.139], [.105, -.183, -.115, -.183], [-.01, -.2, -.01, -.2],
]
const relief = [[-.24, -.036], [-.021, .041, ink], [.042, .074, 0xa8fbff],
  [.948, .074, ivory], [1.036, .041, 0x8ce5ff], [1.202, -.036, ink]]
const dot = [[.23, .676, .38], [.156, .836, .8, 0x182066], [0, .855, 1, ivory]]
const crown = (x, z, j) => (j ? .058 : .093) * z

// Match the actual lens profile at each detail level.
function glass(r, shell) {
  const i = r <= shell.at(-2)[0] ? shell.length - 1 : shell.length - 2
  const [x, y] = shell[i], [a, b] = shell[i - 1]
  return y + (b - y) * (r - x) / (a - x)
}

// Compile shared rings only once. The two triangles meeting at the pole
// of a curved band occupy one quad, preserving its diagonal and normals.
function pearlPart(near, shell) {
  const points = [], normals = [], faces = [], indices = new Map()
  function index(p, n) {
    const key = p.join()
    let i = indices.get(key)
    if (i === undefined) {
      i = points.push(p) - 1
      if (shell) normals.push(n)
      indices.set(key, i)
    }
    return i
  }
  let cap
  function quad(p, q, r, s, color, m, uv, alpha, i, j, k, l) {
    const a = index(p, i), b = index(q, j), c = index(r, k), d = index(s, l)
    if (a === b || c === d) {
      if (!cap) cap = [a, b, c, d]
      else {
        if (a === b) faces.push({ a, b: c, c: d, d: cap[3], color, m })
        else faces.push({ a: c, b: cap[0], c: a, d: b, color, m })
        cap = null
      }
    } else faces.push({ a, b, c, d, color, m })
  }
  const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const { vertex, lathe } = model({ quad }, [0, 0, 0], 1, basis)
  const profile = near ? opal : simpleOpal
  if (shell) lathe(near ? 36 : 18, profile)
  else {
    const rails = near ? hook : hook.filter((_, i) => !(i % 2))
    const layers = near ? relief : [relief[0], relief[1], relief[3], relief[5]]
    for (let j = 0; j < layers.length; j++) {
      const [f, h, color] = layers[j]
      for (let i = 0; i < rails.length; i++) {
        const [a, b, c, d] = rails[i]
        const z = b + f * (d - b), x = a + f * (c - a) + .065 * z
        const r = sqrt(x * x + z * z)
        // Keep the visible inlay fixed at a detail switch. Only its
        // buried edges follow the shallower distant profile.
        const lift = i && i < rails.length - 1 ? h : -.036
        const y = glass(r, lift < 0 ? profile : opal) + lift
        vertex(i, j, rails.length - 1, x, y, z, 0, 1, 0, color, -1)
      }
    }
    lathe(near ? 16 : 8, dot, null, -1, -.483, crown)
  }
  return { points, normals, faces }
}
const pearls = [false, true].map(near => [pearlPart(near, true), pearlPart(near, false)])

function placePearl({ quad, vectors = [] }, { points, normals, faces }, center, radius, [u, v, w]) {
  const size = points.length
  for (let i = 0; i < size; i++) {
    const p = vectorAt(vectors, i), q = points[i]
    for (let k = 0; k < 3; k++)
      p[k] = center[k] + radius * (q[0] * u[k] + q[1] * v[k] + q[2] * w[k])
  }
  for (let i = 0; i < normals.length; i++) {
    const n = vectorAt(vectors, i + size), q = normals[i]
    for (let k = 0; k < 3; k++) n[k] = q[0] * u[k] + q[1] * v[k] + q[2] * w[k]
  }
  for (const { a, b, c, d, color, m } of faces) {
    if (m === -1) quad(vectors[a], vectors[b], vectors[c], vectors[d], color, m)
    else quad(vectors[a], vectors[b], vectors[c], vectors[d], color, m, color === lens ? nacre : undefined, 1,
      vectors[a + size], vectors[b + size], vectors[c + size], vectors[d + size])
  }
}

function pearl(draw, center, radius, axes, phase, near, spent) {
  const [shell, mark] = pearls[near ? 1 : 0]
  const tilted = [axes[0].slice(), axes[1], axes[2].slice()]
  placePearl(draw, shell, center, radius, rotate(tilted, 0, 2, phase * .65))
  placePearl(draw, mark, center, radius, axes)
  if (near && !spent) {
    const angle = .55 + .13 * sin(phase * .73)
    const flare = .66 + .31 * cos(phase * 1.81)
    const gleam = a => {
      const x = -.756 * cos(a), z = .756 * sin(a)
      return center.map((c, i) => c + radius * (x * axes[0][i] + .627 * axes[1][i] + z * axes[2][i]))
    }
    const light = gleam(angle)
    draw.billboard(light, .84, .76, undefined, 0x94ffff, .61, -9)
    draw.billboard(light, .69 * flare, .046, undefined, ivory, .96, -4, .115)
    draw.billboard(light, .046, .49 * flare, undefined, ivory, .96, -4, .115)
    draw.billboard(gleam(angle - .27), .106, .082, undefined, 0xc7ffff, .9, -4, angle)
  }
}

const starBody = [
  [0, -.35, -1], [.84, -.16, -.79, 0xff9a09], [1, -.06, -.22, 0xff6512],
  [1, .056, .22, 0xff8911], [.854, .158, .78, 0xffd914],
  [.46, .271, .93, 0xffee26], [0, .354, 1, 0xffb807],
]
const tinyStar = [starBody[0], starBody[3], [0, .354, 1, 0xffdd18]]
const points = (x, z, i) => i % 2 ? .531 : 1

export function star(draw, center, radius, roll, tilt, small = false) {
  const axes = face(center, roll + Math.PI / 2, tilt)
  model(draw, center, radius, axes).lathe(10, small ? tinyStar : starBody, points)
}

// Sandstone and basalt use the same grain as the canyon and volcanic
// cliffs. Keep its coordinates in the stone's frame as the rock tumbles.
const grain = [[4.1, .55, 0], [0, 2.77, 0], [0, -.7, 4.5]]
function stone(steps, levels, seed) {
  const points = new Float32Array(steps * levels.length * 4)
  let index = 0
  for (const f of levels) {
    const layer = Math.PI * f, breadth = sin(layer)
    const seam = f === .35 || f === .58
    for (let i = 0; i < steps; i++) {
      // Additional, narrowly spaced samples cut deep crevices across
      // the softer sedimentary layers when close enough to resolve them.
      const crack = steps === 14 && i % 7 === 6
      const a = tau * (steps === 14 ? (i - (i > 6 ? 1 : 0) - (crack ? .81 : 0)) / 12 : i / steps)
      const v = layer + breadth * (.17 * sin(a * 2 + seed + layer)
        + .085 * cos(4 * a + layer * 3) + .049 * sin(7 * a - layer * 6))
      const theta = a + .095 * cos(5 * layer + a * 3)
      const ring = f && f < 1 ? sin(v) : 0
      const chip = (seam && cos(2 * a + seed + 6 * layer) > -.31) || (crack && ring > .66)
      const r = 1.013 + ring * (.066 * sin(3 * a + seed + v * 2) + .046 * cos(5 * a - v * 3)
        + .035 * sin(2 * a + seed * 3)) - (chip ? .065 : 0)
      points[index++] = r * ring * cos(theta)
      points[index++] = -r * cos(v)
      points[index++] = r * ring * sin(theta)
      points[index++] = chip
    }
  }
  return { steps, points }
}

const stones = [0, 2, 4].map(seed => [
  stone(6, [0, .34, .67, 1], seed),
  stone(8, [0, .24, .5, .75, 1], seed),
  stone(10, [0, .19, .33, .35, .56, .58, .77, 1], seed),
  stone(14, [0, .12, .23, .33, .35, .45, .56, .58, .69, .8, .9, 1], seed),
])

export function boulder(draw, center, radius, roll, hot, alpha = 1, axes, close = false) {
  const frame = axes ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const up = axes?.[1].slice()
  rotate(frame, 0, 1, roll)
  const id = Math.floor(radius * 13) % stones.length
  rotate(frame, 0, 2, .39 + id)
  const distance = axes ? 0 : Math.hypot(...center) / radius
  const detail = axes && !close ? 2 : distance < 19 ? 3 : distance < 35 ? 2 : distance < 62 ? 1 : 0
  const { steps, points } = stones[id][detail]
  if (up) {
    // Roll over each protrusion. The supplied origin is on the pavement.
    const [u, v, w] = frame.map(axis => axis[0] * up[0] + axis[1] * up[1] + axis[2] * up[2])
    let bottom = 0
    for (let k = 0; k < points.length; k += 4)
      bottom = Math.min(bottom, points[k] * u + points[k + 1] * v + points[k + 2] * w)
    center = center.map((x, i) => x - up[i] * (radius * bottom + .024))
  }
  const { vertex } = model(draw, center, radius, frame, alpha, grain)
  for (let start = 0; start < points.length; start += steps * 4) {
    for (let i = 0; i <= steps; i++) {
      const k = start + (i === steps ? 0 : i * 4)
      const x = points[k], y = points[k + 1], z = points[k + 2], chip = points[k + 3]
      const color = hot ? chip ? 0xff6514 : 0x932236 : chip ? 0x813521 : 0xd97446
      vertex(i, start, steps, x, y, z, x + id, y, z, color, hot ? -42 : -32)
    }
  }
}

const orange = 0xff5211
const cone = [
  [0, -.036, -1], [.91, -.036, -.77, ink], [.978, .051, -.14, 0x29243a],
  [.978, .19, .08, 0x362d4f], [.919, .263, .89, 0x676485], [.765, .265, .98, 0x201837],
  [.755, .315, .3, orange], [.66, .626, .28, orange], [.574, .916, .28, ivory],
  [.466, 1.28, .28, orange], [.376, 1.573, .28, ivory], [.267, 1.957, .28, orange],
  [.217, 2, .82, 0xff8411], [.155, 2, .94, 0xffb34a], [0, 1.92, .96, 0x700e13],
]
const basicCone = [cone[0], cone[2], cone[3], cone[5], ...cone.slice(7, 12), cone.at(-1)]
const squareFoot = (x, z) => 1 / sqrt(sqrt(x ** 4 + z ** 4))
const movingLight = [[1, .058, 0], [1, .165, 0, [0xffe813, orange]]]
function pylon(draw, center, size, axes, near, pulse) {
  const { lathe } = model(draw, center, size, axes)
  lathe(near ? 16 : 8, near ? cone : basicCone, (x, z, i, j) => j < (near ? 5 : 3) ? squareFoot(x, z) : 1)
  if (pulse !== undefined) {
    lathe(near ? 16 : 8, movingLight, squareFoot)
    const q = center.map((c, i) => c + 2 * axes[1][i])
    draw.billboard(q, 1.1, 1.1, undefined, 0xffb719, .58 + .36 * sin(pulse), -9)
  }
}

// The fork emblems are attached to the gantry, not to the viewer.
export function emblem(draw, at, d, center, fast, t) {
  const [right, up, forward] = footing(at, d, 0, at(d, 0, 0))
  if (fast) pylon(draw, center, .984, [right, up, forward], false)
  else pearl(draw, center, 1, [right, forward.map(x => -x), up], t * .041, false)
}

const syrup = [
  [0, -.027, -1], [1.09, .015, -.14, 0xa3196d], [1.16, .14, .1, 0xe60682],
  [.92, .36, .76, 0xff2695], [.59, .523, .8, 0xff41ae], [0, .62, 1, 0xff68bd],
]
const bead = [[0, -1, -1], [.89, -.44, -.44, 0xc91077], [1, .24, .24, 0xff3291], [0, 1, 1, 0xff86ce]]
const drop = [[0, -.94, -1], [.94, -.29, -.29, 0x00aaff], [.887, .45, .45, ice], [0, 1, 1, ivory]]
const pool = [[.619, .048, .53], [.961, .135, .91, ice], [1.28, -.021, .31, 0x09bfff]]
// Reverse the falls' texture along the jet to send the foam upwards.
const current = [[2.05, 0, 0], [0, -3.81, 0], [0, 0, 2.27]]
function fountain(draw, base, axes, phase, near) {
  const h = 1.62 + .19 * sin(phase)
  const flow = [[0, -.021, -1], [1, .03, 0, 0x0067fa],
    [.691, .33, .54, 0x04b9ff], [.52, .787, .11, 0x1badf7], [.546, h - .27, 0, 0x15deff],
    [.66, h, -.46, 0x57eeff], [.509, h + .123, .75, ice], [0, h + .06, 1, ivory]]
  model(draw, base, 1, axes, 1, current).lathe(near ? 20 : 10, flow,
    (x, z, i, j) => 1 + .132 * sin(x * 2.4 + z * 3 - phase + j * .65), -46, 0,
    (x, z, j) => j < 2 ? 0 : .0094 * j * j * sin(2 * x - 1.7 * z + phase - j * .3))
  model(draw, base, 1, axes).lathe(near ? 14 : 8, pool, (x, z) => 1 + .067 * sin(3 * x + 4 * z + phase))
}

export function bonus(draw, space, o, t, spent = false) {
  const { quad, billboard } = draw
  const { at } = space
  const { type, d } = o
  const x = o.x * roadHalfWidth
  if (type === 'frost') {
    // The broken lip sits on the banked road. Keep the ice sheet low
    // enough for the wheels to drive over it and inside the trap width.
    const half = 2.232
    const spot = (u, v, h = .082) => at(d + v, x + u, h)
    // Keep the reflective sheet contiguous before switching to the rim shader.
    for (let layer = 0; layer < 2; layer++) {
      for (let i = 0; i < 3; i++) {
        const a = (2 * i - 3) * half / 3, b = (2 * i - 1) * half / 3
        if (!layer)
          quad(spot(-1.43, a), spot(1.43, a), spot(1.43, b), spot(-1.43, b), 0xe6ffff, 8,
            [x - 1.43, d + a, x + 1.43, d + b])
        else for (const s of sides)
          quad(spot(s * 1.43, a), spot(s * 1.43, b), spot(s * 1.57, b, -.025),
            spot(s * 1.57, a, -.025), i === 1 ? 0x62ddff : 0xa2faff, -5)
      }
    }
    for (const s of sides)
      quad(spot(-1.43, s * half), spot(1.43, s * half), spot(1.57, s * 2.29, -.025),
        spot(-1.57, s * 2.29, -.025), 0xd1fbff, -5)
    for (let i = 0; i < 9; i++) {
      const off = 1.34 * Math.sin(i * 2.39),
        v = 1.65 * Math.cos(i * 2.39)
      const q = at(d + v, x + off, 0.38 + 0.29 * Math.sin(t * 0.07 + i))
      billboard(q, 0.083, 0.49, undefined, 0x61fbff, 0.87, -4, 0.36)
      billboard(q, 0.43, 0.06, undefined, 0xffffff, 0.92, -4, 0.36)
    }
    return
  }
  const ramp = type === 'ramp'
  const y = ramp ? 1.1 : 0.07
  if (ramp || type === 'gold' || type === 'boost') {
    const pt = o.route === glacier ? glacierBoard(at, d, x, y)
      : (a, b, h = 0.04) => at(d + b, x + a, h + ((b + 2) * y) / 4)
    const board = (r, f, b, col, h) => quad(pt(-r, f, h), pt(r, f, h), pt(r, b, h), pt(-r, b, h), col)
    const accent = ramp ? 0xff6c30 : type === 'gold' ? 0xffcf29 : 0x31faff
    const bottom = (s, b) => at(d + b, x + s * 1.73, -.023)
    for (const s of sides) {
      quad(bottom(s, -2), bottom(s, 2), pt(1.73 * s, 2), pt(1.73 * s, -2), ramp ? 0x551d37 : 0x283560)
      quad(bottom(-1, 2 * s), bottom(1, 2 * s), pt(1.73, 2 * s), pt(-1.73, 2 * s), ramp ? 0xe35322 : 0x15203b)
    }
    board(1.73, -2, 2, 0x292441)
    board(1.69, -1.92, 1.96, accent, 0.047)
    for (const s of sides) {
      const gleam = pt(s * 1.51, mod(0.05 * t, 3.5) - 1.75, 0.13)
      billboard(gleam, 1.5, 1.2, undefined, accent, 0.91, -9)
    }
    board(1.61, -1.86, 1.88, ramp ? 0xff592e : type === 'gold' ? 0xffb600 : 0x00bcd9, 0.068)
    for (const side of sides)
      for (const step of [-1.35, -0.12, 1.11]) {
        quad(
          pt(side * 1.32, step - 0.24, 0.097),
          pt(0, step + 0.3, 0.097),
          pt(0, step + 0.77, 0.097),
          pt(side * 1.32, step + 0.21, 0.097),
          0xffffff
        )
      }
    return
  }
  const hover = type === 'box' || type === 'star'
  const jet = type === 'geyser'
  const scale = 2.76 * (type === 'box' ? pearlScale : 1)
  const h = scale * (type === 'box' ? .418 : .373) + (hover ? .29 + sin(t * .07 + x) * .17 : 0)
  const center = at(d, x, h)
  const near = center[2] < (space.compact ? 19 : 37)
  const shadow = (a, b) => at(d + b, x + a, .086)
  quad(shadow(-2, -1), shadow(2, -1), shadow(2, 1), shadow(-2, 1), 0x080724, -4, undefined, .56)
  if (hover) {
    // The row pays once per seat. Retire the bonus lights for this
    // driver without making the enamel, its shadow or its reflection fade.
    const glow = spent ? .35 : 1
    const aura = type === 'box' ? 0x108bff : 0xffd423
    const r = 1.45 + .09 * sin(t * .053 + x)
    quad(shadow(-r, -r), shadow(r, -r), shadow(r, r), shadow(-r, r), aura, -8, undefined, .65 * glow)
    billboard(center, scale * 2.1, scale * 2.1, undefined, aura, .48 * glow, -9)
    const roll = .11 * sin(t * .03)
    if (type === 'box') pearl(draw, center, scale * .44, face(center, roll, .135 * sin(t * .042 + x)), t * .041 + x, near, spent)
    else star(draw, center, 1.12, roll, .43 * sin(t * .051 + x))
  } else {
    const base = at(d, x, 0)
    const axes = footing(at, d, x, base)
    if (type === 'rock') {
      boulder(draw, base, 1.041, -x, false, 1, axes, near)
    } else if (type === 'gum') {
      const beat = t * .085 + d
      model(draw, base, 1, axes).lathe(near ? 20 : 10, syrup,
        (u, v) => 1 + .23 * u * (4 * u * u - 3) + .077 * sin(beat + 5 * v))
      if (near) for (const s of sides) {
        const p = at(d + .79 * s, x + s * .87, .144 + .043 * cos(beat + s))
        model(draw, p, .185, axes).lathe(8, bead)
      }
    } else if (jet) {
      const phase = t * .095 + d
      fountain(draw, base, axes, phase, near)
      if (near) for (let j = 0; j < 5; j++) {
        const k = mod(t * .027 + j * .381, 1)
        const a = j * 2.4 + t * .021
        const p = at(d + k * cos(a), x + k * sin(a), 1.57 + k * (4.15 - 5.6 * k))
        model(draw, p, .18 - .1 * k, axes).lathe(8, drop)
      }
    } else pylon(draw, base, 1, axes, near, type === 'moving' ? t * .096 + d : undefined)
  }
  if ((hover && !spent) || jet) {
    billboard(at(d + .01, x, h), scale * 1.78, scale * 1.78, undefined, type === 'star' ? 0xffde33 : 0x49ffff, .63, -9)
    for (let i = 0; i < 8; i++) {
      const a = i * 2.39 + t * .035
      const pos = at(d + cos(a) * 1.1, x + sin(a) * 1.34, mod(t * .047 + 2.3 * i, 3.1))
      billboard(pos, .12, .12, undefined, ivory, .95, -4)
    }
  }
}
