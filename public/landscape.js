import { sides, tau } from './math.js'
import { spar } from './mesh.js'
import { anchored, sceneryModel } from './scenery-model.js'
import { fromSeed, mod, clamp } from './track.js'
import { roadConditions } from './weather.js'
import { insect } from './insects.js'
import { unitRing } from './mesh.js'
import { reserved } from './exposure.js'
import { landmarks } from './wildways.js'
import { instance } from './instance.js'
import { spectators } from './spectators.js'
import { bankPoint, footprints, gateSpacing, standLength, vergeStart } from './environment.js'

// Draw these soft contact patches before the foliage. Otherwise the faint
// toe of each plant occludes shadows under it and leaves a bright seam.
export const footprint = [0, 0, 1, 1]

// Clip each end separately as the shoreline turns. Sample the rendered
// bank, including its banking limit, just like the object standing on it.
export function bankShade(quad, world, d, x, radius, depth, color, alpha, pin) {
  const { layout, vergeAt = world.at } = world
  const side = Math.sign(x)
  const a = d + depth, b = d - depth, lift = .061
  const front = layout.width(a, side), back = layout.width(b, side)
  const point = (z, u, width) => {
    const r = clamp(Math.abs(u), vergeStart + .3, width)
    return vergeAt(z, side*r, layout.height(z, side, r) + lift, undefined, width)
  }
  const A = point(a,x-radius,front), B = point(a,x+radius,front)
  const C = point(b,x+radius,back), D = point(b,x-radius,back)
  // On a crest the chord through four corners can sit entirely under
  // the pavement. Seat both diagonals on the actual landmark root.
  if (pin && !world.sphere) {
    const h = pin[1] + lift
    const ac = h - (A[1]+C[1])*.5, bd = h - (B[1]+D[1])*.5
    A[1] += ac
    B[1] += bd
    C[1] += ac
    D[1] += bd
  }
  quad(A,B,C,D,color,-4,footprint,alpha)
}

const plantingKey = Symbol('planting')
const leaves = [
  [0x62a225, 0xa7bb32, 0x38742b, 0x648932],
  [0xe3a34b, 0xffde78, 0xa9974b, 0x8aaf4f],
  [0x155cbb, 0x18b8db, 0x8255ce, 0x5830ca],
]
const pots = [0, 0x6754b7, 0x51fbff, 0x452060]
const profiles = [
  [
    [1, -0.61],
    [0.96, 0.42],
    [0.55, 0.91],
    [0, 1],
  ],
  [
    [1, -0.61],
    [0.96, 0.42],
    [0.68, 0.91],
    [0, 1],
  ],
  [
    [0.87, -0.3],
    [1, 0.8],
    [1, 1],
    [0, 1],
  ],
]
const ice = [
  [1, -0.3],
  [0.87, 0.53],
  [0.69, 0.79],
  [0, 1],
]
const basalt = [
  [1, -0.37],
  [0.98, 0.12],
  [0.82, 0.78],
  [0, 1],
]
const particles = [
  [0xff4565, 0xffec98],
  [0xffb853, 0xffe592],
  [0xff8adf, 0xffdefb],
  [0xe4fcff, 0xffffff],
  [0xff6118, 0xffdb4a],
  [0xfff477, 0x75faff],
]

// Keep the full width and the swaying crown clear of the guard rail.
// Ground contact stays in the track frame as the camera rotates past it.
export function rooted(quad, at, layout, z, x, width, height, uv, pivot, sway = 0, base = 0, world) {
  const side = Math.sign(x)
  const room = Math.max(0, Math.abs(x) - 9.7)
  width = clamp(width, -1.84 * room, 1.84 * room)
  const limit = (.5 * Math.abs(width) - room) / (height * (.5 + pivot))
  sway = side * Math.max(limit, side * sway)
  if (world?.at === at && layout === world.layout && layout.edge) {
    anchored(quad, world, z, x, width, height, uv, pivot, sway, base)
    return
  }
  // Forks supply their own interpolator over the exact deck triangles.
  // Their cross-section can run right to left, opposite to the road frame.
  const point = (d, u, out) => at(d, u, layout.height(d, side, Math.abs(u)) + base, out)
  const root = point(z, x), right = point(z, x + 1)
  const frame = world?.frame?.(z) ?? { c: 1, s: 0 }
  const reverse = (right[0] - root[0]) * frame.c < (right[2] - root[2]) * frame.s ? -1 : 1
  const floor = (dx, dz, out) => point(z + dz, x + reverse * dx, out)
  sceneryModel(quad, root, frame, width * reverse, height, uv, 0xffffff, 1, sway * reverse,
    pivot, world?.sideLimit, floor)
}

// One planting plan per route, shared by split views and every lap. Small
// tufts hug the barrier. The outer row follows the changing width of land.
function plant(layout, { track, seed }) {
  const { id, length } = track
  const plan = landmarks(track, layout)
  const random = fromSeed(seed ^ 0xecd7188)
  const list = []
  const sites = footprints(length, plan.sites.filter((site) => site.height >= 4))
  for (let d = 0; d < length; d += 5) {
    const row = []
    for (const s of sides) {
      const width = layout.width(d, s)
      const a = random(),
        b = random(),
        c = random()
      const x = Math.min(width - 0.47, 11.24 + 1.62 * b)
      const clear = (x, radius) => plan.clear({ d, x, radius, side: s })
      const near = track.circuit > id || clear(x, 2.7)
      const stands = d % gateSpacing < standLength
      const r = id === 1 ? 3.3 + c * 5.1 : id === 2 ? 2.7 : Math.min(width - 10.3, 2.1 + 2.9 * c)
      let edge = id === 1 ? 15 + r + b * 13 : id === 2 ? Math.min(width - r, 16 + 5 * b) : width
      if (id >= 3) edge -= 1 + b * (width - 19) * 0.65
      if (id === 2 && !near) edge = Math.min(width - r, 25 + b * 3)
      const spread = id === 2 ? r : 1.13 * r
      // Leave space around existing homes, lookout towers and trees. Low
      // cover can still grow around their foundations to soften the seam.
      const outer =
        edge - spread > (stands ? 16 : 10) &&
        clear(edge, spread) &&
        !sites.some(d, s, spread, (site, gap) =>
          (edge - site.x) ** 2 + gap ** 2 < (spread + site.radius * 0.75) ** 2)
      const middle = (edge + x) * 0.5
      const grove = middle > (stands ? 18 : 14) && clear(middle, 2.4)
      const canopy =
        outer &&
        id < 2 &&
        c > 0.66 &&
        edge - r * 0.91 > (id ? 15 : 16) &&
        !sites.some(mod(d - r, length), s, 17, (site, gap) => !site.index && gap < 17)
      row.push({ s, a, b, c, x, r, edge, near, outer, stands, middle, grove, canopy })
    }
    list.push(row)
  }
  return list
}

// Lift pollen at each approaching kart. The slipstream bends stems for a
// few more metres behind the bumper. Both seats see the same disturbance.
export function gust(w, z) {
  let left = 0,
    right = 0
  for (const r of w.players) {
    if (r.finish || r.route || r.v < 5) continue
    const d = z - r.d
    if (d > 23 || d < -49) continue
    const k = Math.min(1, r.v * 0.019) * (1 - d / (d > 0 ? 23 : -49)) ** 2
    left = Math.max(left, k * (0.72 - 0.49 * r.x))
    right = Math.max(right, k * (0.72 + 0.49 * r.x))
  }
  return [left, right]
}

// Butterflies rest over flower beds. As a kart nears, both wings fold
// faster and the insect banks out of reach, then settles over its patch.
function butterfly(quad, billboard, pos, id, a, b, t, lift, s) {
  const phase = t * (0.041 + 0.008 * a) + b * 26
  const sweep = 0.6 * Math.sin(phase) + 0.36 * Math.sin(phase * 0.51)
  const size = (id === 5 ? 0.61 : 0.42) * (0.78 + 0.38 * b)
  const height = 1.86 + 0.23 * Math.sin(phase * 2.4) + lift * 1.73
  const u = 11.3 + sweep + lift * 1.58, v = 2.26 * Math.cos(phase * 0.76) - 0.67
  const center = pos(u, v, height)
  const bank = 0.24 * Math.cos(phase) * Math.sin(phase * 0.51) + lift * 0.36
  const beat = Math.sin(t * 0.34 + 7.1 * a + phase * 1.07 + lift * 3)
  const color = id === 5 ? 0x50faff : id === 2 ? 0xff6edc : id === 1 ? 0xff7735 : 0x029aea
  const edge = id === 2 ? 0x67fff3 : id === 5 ? 0x8263ff : 0x202453
  const dx = s * (0.6 * Math.cos(phase) + 0.1836 * Math.cos(phase * 0.51))
  insect(quad, center, pos(u + s, v, height), size, dx, 0.52 + lift + 0.34 * Math.cos(phase * 2.4),
    -1.7176 * Math.sin(phase * 0.76), beat, bank, color, edge)
  if (id >= 2) billboard(center, size * 2.75, size * 2.75, undefined, color, 0.52, -9)
}

// The stalk starts inside its grass tuft. Give each bank an inward tilt
// in the road frame, so the flower keeps its bearing through a camera orbit.
function blossom(quad, billboard, base, frame, side, h, wind, lift, d, seed) {
  const c = frame?.c ?? 1, s = frame?.s ?? 0
  const x = base[0] + wind * c - .25 * lift * s
  const y = base[1] + 1.25 * h
  const z = base[2] - wind * s - .25 * lift * c
  const center = [x, y, z]
  const rx = .8 * c - .6 * side * s, rz = -.8 * s - .6 * side * c
  const tilt = .46 + .2 * seed + .19 * wind * side
  const up = Math.sin(tilt), out = Math.cos(tilt)
  function head(u, v, depth) {
    const fore = out * depth - up * v
    return [x + rx * u + rz * fore, y + v * out + depth * up, z + rz * u - rx * fore]
  }

  // The four sides taper into the centre of the head.
  const foot = [], neck = [], corners = unitRing(4)
  for (let i = 0; i < 4; i++) {
    const [u, v] = corners[i]
    const dx = .039 * (c * u + s * v), dz = .039 * (c * v - s * u)
    foot.push([base[0] + dx, base[1], base[2] + dz])
    neck.push([x + dx * .63, y, z + dz * .63])
  }
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    quad(foot[i], foot[j], neck[j], neck[i], leaves[0][i])
  }
  quad(foot[3], foot[2], foot[1], foot[0], 0x38742b)
  quad(neck[0], neck[1], neck[2], neck[3], 0x7aad37)

  // Cup both halves of each petal around the solid pollen cone.
  const pink = seed < .5
  const tint = pink ? 0xff72df : 0x58efff
  const petal = unitRing(5), phase = d + .8 * wind
  const a = h * Math.cos(phase), b = h * Math.sin(phase)
  for (let i = 0; i < 5; i++) {
    const [u, v] = petal[i]
    const r = u * a - v * b, q = u * b + v * a
    const tip = (length, width, depth) => head(r * length - q * width, q * length + r * width, depth)
    const left = tip(.28, -.136, .023), right = tip(.28, .136, .023)
    quad(center, left, right, center, pink ? 0xfa40bb : 0x1ccdec, -16)
    quad(left, tip(.463, -.084, .13), tip(.463, .084, .13), right, tint, -16)
  }
  const radius = .092 + .052 * h
  const top = head(0, 0, radius * .78), back = head(0, 0, -.66 * radius)
  const ring = unitRing(8)
  const first = head(radius, 0, .02)
  let last = first
  for (let i = 1; i < 8; i += 2) {
    const mid = head(radius * ring[i][0], radius * ring[i][1], .02)
    const next = i === 7 ? first : head(radius * ring[i + 1][0], radius * ring[i + 1][1], .02)
    quad(top, last, mid, next, i < 4 ? 0xfffea0 : 0xffda44)
    quad(back, next, mid, last, i < 4 ? 0xfbad36 : 0xd66a1c)
    last = next
  }
  billboard(center, 1.8, 1.8, undefined, tint, .63, -9)
}

const canopies = [
  [0x087ba0, 0xf64456, 0xfff5d9],
  [0x663745, 0xf77c22, 0xffdc76],
  [0x251460, 0x41efff, 0xef6bee],
  [0x0d5e92, 0x13afdc, 0xecfbff],
  [0x3d2739, 0xd82828, 0xffac20],
  [0x245b47, 0xff739d, 0xffefab],
]

// The roof mast seats in the centre of the outer column.
const standCenter = 13.68
export const standPost = { x: standCenter + 2.9, z: .815 }

// All parts of a stand use the same bank-relative footing. Plant the feet
// while spectators sway and let the wake of each passing kart start a cheer.
export function terrace(quad, vectors, at, layout, w, z, t, variant, world) {
  const id = w.track.id
  const s = mod(z, 18) === 0 ? 1 : -1
  const [frame, bright, stripe] = canopies[id]
  const timber = id === 1 || id === 5
  const metal = timber ? -33 : -34
  const pt = (u, y, v = 0) => {
    const x = standCenter + u
    return at(z + v, x * s, layout.height(z + v, s, x) + y)
  }
  const near = pt(0, 0)[2] < 98
  const deck = 0.54
  const side = (u, a, b, h, k, col, m = metal) =>
    quad(pt(u, h, a), pt(u, h, b), pt(u, k, b), pt(u, k, a), col, m)
  const face = (u, v, y, h, k, col, m = metal) =>
    quad(pt(u, h, y), pt(v, h, y), pt(v, k, y), pt(u, k, y), col, m)
  const steps = variant % 2 ? 8 : 6
  const cheer = gust(w, z)[s < 0 ? 0 : 1]
  const platform = [pt(-3, deck, -1.38), pt(3, deck, -1.38), pt(3, deck, 1.32), pt(-3, deck, 1.32)]
  const foot = [pt(-3, -2.8, -1.38), pt(3, -2.8, -1.38), pt(3, -2.8, 1.32), pt(-3, -2.8, 1.32)]
  quad(...platform, frame, metal)
  // A reverse camera or a return bend can expose any of the four walls.
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    quad(foot[i], foot[next], platform[next], platform[i], frame, metal)
  }
  face(-3, 3, -1.4, deck - 0.31, deck, bright, -1)
  side(-3.02, -1.38, 1.32, deck - 0.31, deck, bright, -1)
  face(-2.86, 2.86, 1.09, deck, deck + 0.93, frame)
  face(-2.86, 2.86, 1.08, deck + 0.82, deck + 0.93, bright, -1)
  if (near) {
    face(-2.83, 2.83, -1.42, deck - 0.084, deck, stripe, -1)
    side(-3.04, -1.38, 1.32, deck - 0.084, deck, stripe, -1)
  }
  for (const direction of sides) {
    const x = direction * (standPost.x - standCenter)
    const a = standPost.z - .135, b = standPost.z + .135
    const left = x - .11, right = x + .11, top = 4.31
    face(left, right, a, deck, top, frame)
    face(left, right, b, deck, top, frame)
    side(left, a, b, deck, top, frame)
    side(right, a, b, deck, top, frame)
    quad(pt(left, top, a), pt(left, top, b), pt(right, top, b), pt(right, top, a), frame, metal)
    face(left, right, a - .004, 3.39, 3.72, stripe, -1)
    if (near) {
      face(x - 0.22, x + 0.22, -1.43, deck - 0.42, deck, stripe, -1)
      spar(quad, vectors, pt(x, 2.68, standPost.z), pt(x, top, -.95), pt(right, 2.68, standPost.z), .123, frame)
    }
  }
  const lip = (i, v) => {
    const u = (i / steps - 0.5) * 6.57
    const wave = 0.061 * Math.sin(t * 0.072 + i * 0.74 + z)
    const h =
      4.1 + (0.36 + 0.06 * (variant % 3)) * Math.sin((Math.PI * i) / steps) + (v < 0 ? wave : 0)
    return pt(u, h - (v === -2 ? 0.25 : 0), v < 0 ? -1.5 : 1.39)
  }
  let top = lip(0, -1),
    bot = lip(0, -2),
    rear = lip(0, 1)
  for (let i = 0; i < steps; i++) {
    const color = (i + variant) % 2 ? stripe : bright
    const a = lip(i + 1, -1),
      b = lip(i + 1, -2),
      c = lip(i + 1, 1)
    quad(top, a, c, rear, color, -35)
    quad(bot, b, a, top, color)
    top = a
    bot = b
    rear = c
  }
  spectators(quad, vectors, platform, s, t, variant, cheer, world, footprint)
  return s
}

export function landscape({ quad, billboard, atlas, distance }, world, w, p, start, t) {
  const { at, layout, sideLimit, compact } = world
  const { id, length } = w.track
  const city = id === 2,
    desert = id === 1
  const wild = id >= 3,
    frost = id === 3,
    lava = id === 4,
    forest = id === 5
  const list = instance(layout, plantingKey, plant, w)
  const range = city || wild ? (compact ? 88 : 142) : compact ? 98 : 154
  const end = Math.min(world.end ?? Infinity, p.d + range)
  const first = Math.max(start, p.d - range)
  for (let z = Math.floor(end / 5) * 5; z >= first; z -= 5) {
    if (reserved(w.track,z,5)) continue
    const wake = gust(w, z)
    const air = roadConditions(w.track, z, t)
    const d = mod(z, length),
      gap = z - p.d
    for (const { s, a, b, c, x, r, edge, near, outer, stands, middle, grove, canopy } of list[d / 5]) {
      const flip = a > 0.5 ? -1 : 1
      const lift = wake[s < 0 ? 0 : 1]
      const breeze =
        0.58 * Math.sin(0.044 * t + 0.4 * d) +
        0.33 * Math.sin(0.071 * t + d + b) +
        1.58 * air.wind +
        s * lift
      const pos = (u, v, h = 0) => {
        const p = bankPoint(world, z + v, s * u)
        p[1] += h
        return p
      }
      const seen = ([u, , v], radius) => v > -radius && Math.abs(u) < sideLimit * v + radius * 1.6
      const flower = (u, v, h, i, scale = 1, base = 0) => {
        // Mix species within a patch without changing the silhouette of a
        // skyline tree or a building. Low ferns grow between forest blooms.
        const kind = mod(Math.floor((a + b * 3.4 + c * 0.83) * 6) + i, 5)
        const fern = forest && kind >= 3
        const sprite = fern
          ? atlas.foliage[kind === 3 ? 0 : 2]
          : forest
            ? atlas.wilds[kind === 0 ? 6 : 7]
            : lava
              ? atlas.wilds[kind === 0 ? 3 : 4]
              : frost
                ? atlas.wilds[kind < 2 ? 0 : 1]
                : atlas.foliage[id * 3 + i]
        const pivot = fern
          ? 0.302
          : wild
            ? lava
              ? 0.351
              : 0.397
            : city
              ? 0.265
              : desert
                ? 0.291
                : 0.305
        const sway = frost || lava || (city ? i === 2 : !forest && i === 1) ? 0 : breeze * 0.039
        const width = h * scale * flip
        const px = Math.max(9.83 + Math.abs(width) * 0.47, Math.min(u, layout.width(z + v, s) - 0.47))
        rooted(quad, at, layout, z + v, px * s, width, h, sprite, pivot, sway, base, world)
      }
      const shadow = (u, r, v = 0) =>
        bankShade(quad, world, z+v, s*u, r, r*.69, 0x171032, frost ? .28 : city ? .49 : .43)
      if (!distance(gap, range)) continue
      if (outer && seen(pos(edge, 0), r + 4)) {
        const anchor = d % 10 === (s > 0 ? 0 : 5)
        if (anchor) {
          const h = city ? 1.25 : r * (desert || lava ? 0.48 + 0.99 * a : 0.38 + 0.45 * a)
          shadow(edge, r * 1.23)
          mound(quad, world, id, z, s * edge, layout.height(z, s, edge), r, h, a, compact)
          if (city) {
            const tree = c > 0.39
            flower(edge, 0, tree ? 6.5 + 4 * a : 4, tree ? 0 : 2, 1, h)
            flower(edge - 0.79, -1.06, 2.68, 1, -1.11, h)
            billboard(pos(edge - 1.3, -2.35, h * 0.79), 7.2, 3.1, undefined, 0x17cfff, 0.48, -9)
          } else {
            const u = edge - r * 0.91
            flower(u, -r * 0.82, 2.65 + 2 * b, desert ? 0 : 2, -1.18)
            if (canopy) {
              const height = desert ? 4 + a * 4 : 7 + b * 5
              rooted(
                quad,
                at,
                layout,
                z - r * 0.99,
                s * (u - 0.75),
                height * flip,
                height,
                atlas.props[id * 2],
                0.381,
                desert ? 0 : breeze * 0.025, 0, world
              )
            }
          }
        } else if (!city && (!wild || c > 0.61)) flower(edge - 1.65, 0, 2 + 3 * a, 1, -1.24)
      }
      // Break up broad lawns and conceal the feet of larger landmarks.
      if (
        grove &&
        b > (wild ? 0.45 : 0.19) &&
        seen(pos(middle, 0), 4) &&
        distance(gap, range * 0.78)
      ) {
        const h = 2.2 + 1.8 * a
        shadow(middle, h * 0.86)
        flower(middle, 0, h, city ? 1 : desert ? 2 : c > 0.6 ? 0 : 2, 1.19)
        if (c > 0.54 && !wild) flower(middle + 1.9, -0.86, h * 0.78, city ? 2 : 1, -1.23)
      }
      if (!seen(pos(x, 0), 7)) continue
      if (near && !stands && (!wild || c > 0.29) && distance(gap, range * 0.81)) {
        const index = city ? 1 : a < 0.42 ? 0 : b > 0.27 ? 2 : 1
        const h = 1.61 + 1.48 * c
        const v = 0.9 - b * 1.8
        shadow(x, h * 0.69, v - 0.19)
        flower(x, v, h, index, 0.93 + 0.44 * a)
        if (c > 0.21 && !wild)
          flower(x + 0.32 + b, 1.7 + b, h * 0.83, city ? 2 : (index + 1) % 3, -1.16)
      }
      if (!distance(gap, compact ? 34 : wild ? 52 : 71)) continue
      if (near && !stands && (frost || lava) && a > 0.22) {
        const cluster = 11.78 + 0.35 * c
        if (frost)
          mound(
            quad,
            world,
            id,
            z - 1,
            s * cluster,
            layout.height(z - 1, s, cluster),
            1.24,
            0.52 + 0.21 * b,
            a,
            true
          )
        // Clusters of glistening ice and angular black basalt rise from
        // the same ring mesh that shapes the banks, with a slight lean.
        for (let i = 0; i < (compact || c < 0.4 ? 1 : 2); i++) {
          const u = 10.98 + i * 0.86 + 0.84 * c,
            v = i - 1.44 - b * 0.51
          const h = (i ? 0.7 : 1.17) + b * (frost ? 1.33 : 0.88)
          shadow(u, 0.93, v)
          mound(
            quad,
            world,
            id,
            z + v,
            u * s,
            layout.height(z + v, s, u),
            0.28 + 0.28 * c,
            h,
            a + i,
            compact
          )
          billboard(
            pos(u, v - 0.57, h * 0.47),
            2.7,
            2.9,
            undefined,
            frost ? 0x65ecff : 0xff4e08,
            0.57,
            -9
          )
          if (frost) {
            const flash = Math.max(0, Math.sin(t * 0.044 + d + i * 2.55)) ** 14
            if (flash > 0.05) {
              const tip = pos(u, v - 0.23, h * 0.96)
              billboard(tip, 2, 0.17, undefined, 0xeaffff, 0.89 * flash, -9)
              billboard(tip, 0.15, 1.21, undefined, 0xffffff, flash, -9)
            }
          }
        }
      } else if (near && !frost && !lava && !stands) {
        // A staggered fringe with folded, wind-bent blades. The angle
        // around each root also determines its length and sun exposure.
        const u = 10.63 + 1.08 * b
        const v = -0.72 - 1.62 * a
        const base = pos(u, v, -0.09)
        const h = 0.47 + 0.67 * c
        const wind = 0.22 * breeze
        shadow(u, h * 0.79, v)
        for (let i = 0; i < (compact ? 5 : 8); i++) {
          const k = 2.4 * i + d + b * 11
          const dx = Math.cos(k),
            dz = Math.sin(k)
          const point = (l, y, width) => [
            base[0] + h * (dx * l + dz * width + wind * y * y),
            base[1] + h * y,
            base[2] + h * (dz * l - dx * width - lift * y * 0.21),
          ]
          const arch = 0.56 + 0.43 * Math.cos(k * 3)
          const y = 0.37 + 0.34 * arch
          const wide = 0.043 + 0.058 * arch
          const angle = 0.49 - 0.29 * arch
          const l = point(angle, y, -wide),
            m = point(angle, y, wide)
          const tip = point(0.86 - arch * 0.38, y * 0.89 + 0.38 * arch + 0.11, 0.008)
          const color = leaves[forest ? 0 : id][i % 4]
          const dark = [0, -1, 0],
            n = [dx, 0.52, dz],
            light = [0, 0.94, 0.24]
          quad(
            point(0.075, 0, -wide * 0.52),
            point(0.075, 0, wide * 0.52),
            m,
            l,
            color,
            -16,
            undefined,
            1,
            dark,
            dark,
            n,
            n
          )
          quad(l, m, tip, tip, color, -16, undefined, 1, n, n, light, light)
        }
        if (forest && c > 0.17)
          blossom(quad, billboard, base, world.frame?.(z + v), s, h, wind, lift, d, a)
        if (a > 0.78 && b > 0.19) {
          butterfly(quad, billboard, pos, id, a, b, t, lift, s)
          if (!compact && c > 0.47) butterfly(quad, billboard, pos, id, b, c, t + 63, lift, s)
        }
      }
      if (wild || c > 0.29)
        for (let i = 0; i < (frost ? 6 : 3); i++) {
          const phase = t * (0.028 + b * 0.014) + d + i * 5.45 + 6 * b
          const y = mod(phase * (wild ? 0.68 : 0.43), 5)
          const u =
            (frost ? 1 : lava ? 10 : 7) +
            a * 4 +
            (frost ? 8 : lava ? 1.72 : 3.8) * Math.sin(phase * 0.48)
          const size = desert ? 0.084 : (city ? 0.17 : 0.115) + c * 0.045
          const pt = at(
            z + 2.3 * Math.cos(phase) - 1.13 * lift,
            u * s + breeze * (0.3 + lift),
            (lava ? y : forest ? 2 + 1.6 * Math.sin(phase * 0.57) : 5 - y) + lift * (0.24 + b * 1.23)
          )
          if (pt[2] <= 2) continue
          const tint = particles[id][i % 2],
            alpha = Math.min(0.94, (pt[2] - 2) * 0.3) * Math.sin(y * 0.628)
          if (forest || lava) billboard(pt, 1.24, 1.24, undefined, tint, 0.64 * alpha, -9)
          const turn = 0.45 + 0.55 * Math.abs(Math.sin(phase * 1.38))
          billboard(
            pt,
            size * turn,
            size * (forest || frost ? 1 : 1.62),
            undefined,
            tint,
            alpha,
            -4,
            phase + breeze * 0.71
          )
        }
    }
  }
}

// Three rings share their vertices. In town the same sweep forms the
// turned pedestal and luminous lip of each raised cherry garden.
function mound(quad, world, id, z, x, y, r, h, phase, compact) {
  const city = id === 2,
    desert = id === 1
  const stone = desert ? 0xf3844d : phase > 0.4 ? 0x8d8076 : 0x786e69
  const small = r < 1,
    frost = id === 3,
    lava = id === 4
  const lean = small ? h * 0.24 * Math.cos(phase * 6) : 0
  const n = compact ? (small ? 4 : 5) : small ? 5 : id >= 3 ? 6 : 7
  const profile = lava ? basalt : frost && small ? ice : profiles[id] || profiles[0]
  let previous
  for (let j = 0; j < profile.length; j++) {
    const row = []
    const [radius, level] = profile[j]
    const glow = city && j === 2
    const material = city
      ? glow
        ? -1
        : -34
      : lava
        ? -42
        : frost && small
          ? -41
          : desert || !id
            ? -32
            : id === 5
              ? -44
              : -16
    let color = city ? pots[j] : stone
    if (!id && j === 3) color = phase > 0.4 ? 0xb4a79a : 0x978b74
    if (frost)
      color =
        j === 3 ? 0xfbffff : small ? (j === 2 ? 0x79f3ff : 0x6fd2ff) : j === 2 ? 0xecfaff : 0xcadfff
    if (lava) color = j === 1 ? 0xff762c : j === 3 ? 0x664058 : 0x48314e
    if (id === 5) color = j === 1 ? 0x344d43 : j === 3 ? 0x8fb53b : 0x51802e
    for (let i = 0; i <= n; i++) {
      // Share the closing vertex and the summit. Sampling a curved shore
      // twice at a seam can also select different sides of a metre boundary.
      if (i===n || (!radius && i)) row.push(row[0])
      else {
        const a = (i / n) * tau + phase * 6
        const dx = Math.cos(a),
          dz = Math.sin(a)
        const q = city ? r : r * (1 + 0.13 * Math.sin(a * 2 + j))
        const v = [
          q * dx * radius + level * lean,
          h * (level + (city ? 0 : 0.18 * dx * radius)),
          q * dz * radius,
        ]
        // Seat the bottom ring below the actual shore, including a falling
        // shelf. The raised beds also need their rims to meet the roots.
        const d = z + v[2], u = x + v[0]
        let p
        if (city || !j) {
          p = bankPoint(world, d, u)
          p[1] += v[1]
        } else p = world.at(d, u, y + v[1])
        row.push({
          p,
          normal: small ? v.map((x) => x * 6) : material <= -32 ? v : [dx * radius, level, dz * radius],
        })
      }
      if (!i || !j) continue
      const A = previous[i - 1],
        B = previous[i],
        C = row[i],
        D = row[i - 1]
      quad(A.p, B.p, C.p, D.p, color, material, undefined, 1, A.normal, B.normal, C.normal, D.normal)
      if (lava && j === 2 && i === 1 + Math.floor(mod(phase * 7, n))) {
        const crack = (a, b, k) => a.map((v, j) => v + (b[j] - v) * k - (j === 2 ? 0.031 : 0))
        quad(
          crack(A.p, B.p, 0.31),
          crack(A.p, B.p, 0.405),
          crack(D.p, C.p, 0.66),
          crack(D.p, C.p, 0.63),
          0xffb438
        )
      }
    }
    previous = row
  }
}
