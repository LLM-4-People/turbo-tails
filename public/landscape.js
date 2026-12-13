import { sides, tau } from './math.js'
import { fromSeed, mod, clamp } from './track.js'
import { roadConditions } from './weather.js'
import { reserved } from './exposure.js'
import { landmarks } from './wildways.js'
import { instance } from './instance.js'
import { footprints, gateSpacing, standLength } from './environment.js'

// Draw these soft contact patches before the foliage. Otherwise the faint
// toe of each plant occludes shadows under it and leaves a bright seam.
export const footprint = [0, 0, 1, 1]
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

// A planted sprite wraps over a rounded footprint. Its lower edge flares
// toward the camera and samples the slope below each root. Move just the
// crown in the breeze so the base never swings away from its shadow.
export function rooted(quad, at, layout, z, x, width, height, uv, pivot, sway = 0, base = 0, world) {
  const side = Math.sign(x)
  const grass = uv[0] < 1 && uv[2] - uv[0] < 0.102
  const foot = Math.min(pivot + 0.5, grass ? 0.795 : 0.899)
  const root = at(z, x, layout.height(z, side, Math.abs(x)) + base)
  const spread = clamp((Math.min(76, 26 + height * 4) - root[2]) * 0.058, 0, 1)
  const columns = spread ? 2 : 1
  const tip = height * foot
  const depth = spread * Math.min(height * (grass ? 0.224 : 0.092), 1.15)
  const room = Math.max(0, Math.abs(x) - 9.7)
  width = clamp(width, -1.84 * room, 1.84 * room)
  const bend = side * Math.max(Math.abs(width) * 0.5 - room, side * sway * tip)
  // Keep the toe just inside the soil, fading before the clipped portion
  // of the art. Near cards subdivide smoothly into a shallow curved skirt.
  let last
  for (let i = 0; i <= columns; i++) {
    const u = i / columns
    const edge = u * 2 - 1
    const left = uv[0] + (uv[2] - uv[0]) * u
    const row = []
    for (let j = 0; j <= columns; j++) {
      const v = j === columns ? 1 : j * 0.72
      const t = uv[1] + (uv[3] - uv[1]) * foot * v
      const normal = [u, 1 - v * (grass ? 0.855 : 1), 0]
      const skirt = v === 1
      const flare = skirt ? 1 - spread * (grass ? 0.27 : 0.084) : 1
      // Rotate the skirt across the bank with the camera. A side view
      // would otherwise see only the thin edge of a tree or building.
      const lateral = width * 0.5 * edge * flare
      const front = depth * ((1 - edge * edge) * (0.13 + 0.87 * v) + (skirt ? 0.43 : 0))
      const a = x + (world?.orbit ? world.cos * lateral - world.sin * front : lateral)
      const d = z - (world?.orbit ? world.sin * lateral + world.cos * front : front)
      const p = at(d, a, layout.height(d, side, Math.abs(a)) + base)
      p[0] += (1 - v) * bend
      p[1] += (1 - v) * tip + (skirt ? -0.016 : 0)
      row.push({ p, normal, left, t })
      if (i && j) {
        const a = last[j - 1],
          b = row[j - 1],
          c = row[j],
          d = last[j]
        quad(
          a.p,
          b.p,
          c.p,
          d.p,
          0xffffff,
          -10,
          [a.left, a.t, left, t],
          1,
          a.normal,
          b.normal,
          c.normal,
          d.normal
        )
      }
    }
    last = row
  }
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
function gust(w, z) {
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
function butterfly(quad, billboard, pos, id, a, b, t, lift) {
  const phase = t * (0.041 + 0.008 * a) + b * 26
  const sweep = 0.6 * Math.sin(phase) + 0.36 * Math.sin(phase * 0.51)
  const size = (id === 5 ? 0.61 : 0.42) * (0.78 + 0.38 * b)
  const height = 1.86 + 0.23 * Math.sin(phase * 2.4) + lift * 1.73
  const center = pos(11.3 + sweep + lift * 1.58, 2.26 * Math.cos(phase * 0.76) - 0.67, height)
  const bank = 0.24 * Math.cos(phase) * Math.sin(phase * 0.51) + lift * 0.36
  const beat = Math.sin(t * 0.34 + 7.1 * a + phase * 1.07 + lift * 3)
  const color = id === 5 ? 0x50faff : id === 2 ? 0xff6edc : id === 1 ? 0xff7735 : 0x029aea
  const edge = id === 2 ? 0x67fff3 : id === 5 ? 0x8263ff : 0x202453
  const [x, y, z] = center
  for (const s of sides) {
    const angle = 0.46 + beat * 0.68 + s * bank
    const dx = s * Math.cos(angle)
    const dy = Math.sin(angle)
    const wing = (u, v) => [
      x + size * (dx * u - v * sweep * 0.32),
      y + size * (dy * u + 0.63 * v),
      z + size * (0.73 * v + 0.15 * u),
    ]
    const base = wing(0, -0.08),
      top = wing(0.82, 0.44),
      corner = wing(0.72, -0.03)
    quad(base, wing(0.29, 0.33), top, corner, color)
    quad(top, wing(0.99, 0.49), wing(0.8, -0.1), corner, edge)
    quad(base, corner, wing(0.59, -0.48), wing(0.28, -0.54), edge)
    quad(wing(0.26, -0.22), wing(0.62, -0.18), wing(0.53, -0.39), wing(0.35, -0.43), color)
  }
  billboard([x, y, z - 0.01], size * 0.18, size * 0.67, undefined, edge, 1, -4)
  if (id >= 2) billboard(center, size * 2.75, size * 2.75, undefined, color, 0.52, -9)
}

const canopies = [
  [0x087ba0, 0xf64456, 0xfff5d9],
  [0x663745, 0xf77c22, 0xffdc76],
  [0x251460, 0x41efff, 0xef6bee],
  [0x0d5e92, 0x13afdc, 0xecfbff],
  [0x3d2739, 0xd82828, 0xffac20],
  [0x245b47, 0xff739d, 0xffefab],
]

// All parts of a stand use the same bank-relative footing. Plant the feet
// while spectators sway and let the wake of each passing kart start a cheer.
export function terrace(quad, atlas, at, layout, w, z, t, variant, world) {
  const id = w.track.id
  const s = mod(z, 18) === 0 ? 1 : -1
  const [frame, bright, stripe] = canopies[id]
  const timber = id === 1 || id === 5
  const metal = timber ? -33 : -34
  const pt = (u, y, v = 0) => {
    const x = 13.68 + u
    return at(z + v, x * s, layout.height(z + v, s, x) + y)
  }
  const near = pt(0, 0)[2] < 98
  const deck = 0.54
  const side = (u, a, b, h, k, col, m = metal) =>
    quad(pt(u, h, a), pt(u, h, b), pt(u, k, b), pt(u, k, a), col, m)
  const face = (u, v, y, h, k, col, m = metal) =>
    quad(pt(u, h, y), pt(v, h, y), pt(v, k, y), pt(u, k, y), col, m)
  const count = variant % 5 === 0 ? 2 : 3
  const steps = variant % 2 ? 8 : 6
  const cheer = gust(w, z)[s < 0 ? 0 : 1]
  quad(pt(-3, deck, -1.38), pt(3, deck, -1.38), pt(3, deck, 1.32), pt(-3, deck, 1.32), frame, metal)
  face(-3, 3, -1.38, -2.8, deck, frame)
  side(-3, -1.38, 1.32, -2.8, deck, frame)
  face(-3, 3, -1.4, deck - 0.31, deck, bright, -1)
  side(-3.02, -1.38, 1.32, deck - 0.31, deck, bright, -1)
  face(-2.86, 2.86, 1.09, deck, deck + 0.93, frame)
  face(-2.86, 2.86, 1.08, deck + 0.82, deck + 0.93, bright, -1)
  if (near) {
    side(3, -1.38, 1.32, -2.8, deck, frame)
    face(-2.83, 2.83, -1.42, deck - 0.084, deck, stripe, -1)
    side(-3.04, -1.38, 1.32, deck - 0.084, deck, stripe, -1)
  }
  for (const direction of sides) {
    const x = direction * 2.9
    face(x - 0.11, x + 0.11, 0.68, deck, 4.14, frame)
    side(x - 0.11, 0.68, 0.95, deck, 4.14, frame)
    face(x - 0.12, x + 0.12, 0.65, 3.39, 3.72, stripe, -1)
    if (near) {
      face(x - 0.22, x + 0.22, -1.43, deck - 0.42, deck, stripe, -1)
      quad(pt(x, 2.54, 0.68), pt(x, 4.112, -1.08), pt(x, 4.112, -0.83), pt(x, 2.82, 0.68), frame)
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
  for (let k = 0; k < count; k++) {
    const phase = t * 0.093 + variant + k * 1.43
    const power = 0.11 * Math.max(0, Math.sin(phase * 0.3)) + cheer
    const hop = 0.32 * power * Math.max(0, Math.sin(phase))
    const sway = (0.071 + power * 0.11) * Math.sin(phase * 0.69)
    const u = ((k - (count - 1) * 0.5) * 5.46) / count
    if (near)
      quad(
        pt(u - 0.86, deck + 0.045, -0.6),
        pt(u + 0.86, deck + 0.045, -0.6),
        pt(u + 0.86, deck + 0.045, 0.44),
        pt(u - 0.86, deck + 0.045, 0.44),
        0x0a0921,
        -4,
        footprint,
        0.57 - 0.31 * hop
      )
    const h = 2.54 + 0.11 * Math.cos(variant + k) + (count === 2 ? 0.13 : 0)
    const y = deck + hop - h * 0.049
    const x = h * 0.5
    const fan = (dx, height) => world?.orbit
      ? pt(u + dx * world.cos, height, -s * dx * world.sin)
      : pt(u + dx, height)
    quad(
      fan(-x + sway, y + h),
      fan(x + sway, y + h),
      fan(x, y),
      fan(-x, y),
      0xffffff,
      -2,
      atlas.life[6 + mod(variant + k, 3)]
    )
  }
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
      const pos = (u, v, h = 0) => at(z + v, s * u, layout.height(z + v, s, u) + h)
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
      const shadow = (u, r, v = 0) => {
        const depth = r * 0.69
        const l = Math.max(9.72, u - r),
          h = Math.min(u + r, layout.width(z + v, s))
        quad(
          pos(l, v + depth, 0.074),
          pos(h, v + depth, 0.074),
          pos(h, v - depth, 0.074),
          pos(l, v - depth, 0.074),
          0x171032,
          -4,
          footprint,
          frost ? 0.28 : city ? 0.49 : 0.43
        )
      }
      if (!distance(gap, range)) continue
      if (outer && seen(pos(edge, 0), r + 4)) {
        const anchor = d % 10 === (s > 0 ? 0 : 5)
        if (anchor) {
          const h = city ? 1.25 : r * (desert || lava ? 0.48 + 0.99 * a : 0.38 + 0.45 * a)
          shadow(edge, r * 1.23)
          mound(quad, at, id, z, s * edge, layout.height(z, s, edge), r, h, a, compact)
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
            at,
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
            at,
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
        if (forest && c > 0.17) {
          const [x, y, z] = base,
            v = y + 1.25 * h
          const center = [x + wind, v, z - lift * 0.25]
          quad(base, [x + 0.067, y, z], [x + wind + 0.05, v, center[2]], center, 0x7aad37)
          const tint = a < 0.5 ? 0xff72df : 0x58efff
          for (let i = 0; i < 5; i++) {
            const angle = d + 1.2566 * i + 0.8 * wind
            const tip = (j, r) => [
              center[0] + Math.cos(angle + j) * r * h,
              v + Math.sin(angle + j) * r * h,
              center[2] - 0.18 * r,
            ]
            const l = tip(-0.45, 0.31),
              r = tip(0.45, 0.31)
            quad(center, l, r, center, tint, -16)
            quad(l, tip(-0.18, 0.47), tip(0.18, 0.47), r, tint, -16)
          }
          billboard(center, 1.8, 1.8, undefined, tint, 0.63, -9)
          billboard([center[0], v, center[2] - 0.13], 0.31, 0.31, undefined, 0xfff171, 1, -4)
        }
        if (a > 0.78 && b > 0.19) {
          butterfly(quad, billboard, pos, id, a, b, t, lift)
          if (!compact && c > 0.47) butterfly(quad, billboard, pos, id, b, c, t + 63, lift)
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
function mound(quad, at, id, z, x, y, r, h, phase, compact) {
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
      const a = (i / n) * tau + phase * 6
      const dx = Math.cos(a),
        dz = Math.sin(a)
      const q = city ? r : r * (1 + 0.13 * Math.sin(a * 2 + j))
      const v = [
        q * dx * radius + level * lean,
        h * (level + (city ? 0 : 0.18 * dx * radius)),
        q * dz * radius,
      ]
      row.push({
        p: at(z + v[2], x + v[0], y + v[1]),
        normal: small ? v.map((x) => x * 6) : material <= -32 ? v : [dx * radius, level, dz * radius],
      })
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
