import { daylight } from './vista.js'
import { sceneryModel } from './scenery-model.js'
import { rampHeight, rampLength } from './gaps.js'
import { bankLevel, bankLip, outerShore, shorelinePoint } from './environment.js'
import { mod, sides, smooth, tau } from './math.js'
import { travel } from './procession.js'
import { boulder } from './pickups.js'

const cream = 0xfff6c8,
  gold = 0xffb409,
  ice = 0xa3fff3,
  aqua = 0x08ecc5
const dark = 0x152043,
  steel = 0x4f6584,
  deep = 0x0f1131
const cliff = [0x8e6c69, 0xcf5126, 0x231653, 0x87fbff, 0x3b2648, 0x4e782c]
const rock = [-32, -32, -34, -41, -42, -44]
const air = [0x80eaff, 0xffb571, 0xed6cff, 0xa4efff, 0xff7323, 0xb5ffd2]

// Swept launch fins point forward at the lip. A second pair on the far
// abutment lights up in sea green to mark the available landing width.
function fin({ quad, billboard }, { at, compact }, d, s, t, h, land) {
  const pick = land ? aqua : gold,
    hot = land ? ice : cream
  const pt = (k, r, v = 0) =>
    at(d + 1.66 * k + v, s * (9.48 + 2.34 * k * k + r * (1 - 0.64 * k)), h + 5.1 * k)
  const stop = compact ? 3 : 6
  for (let i = 0; i < stop; i++) {
    const a = i / stop,
      b = (i + 1) / stop
    const strip = (r, l, f, g, col, m) =>
      quad(pt(a, r, f), pt(a, l, g), pt(b, l, g), pt(b, r, f), col, m)
    strip(-0.23, 1.14, 0, 0, dark, -34)
    strip(-0.23, -0.23, 0, 0.89, steel, -34)
    strip(-0.21, -0.028, -0.018, -0.018, hot)
    strip(0.82, 1.07, -0.018, -0.018, pick)
  }
  quad(pt(1, -0.23), pt(1, 1.14), pt(1, 1.14, 0.9), pt(1, -0.23, 0.9), hot)
  const pulse = t * 0.063
  for (let i = 0; i < 3; i++) {
    const k = i * 0.224 + 0.19
    for (const x of [-0.01, 0.83])
      quad(
        pt(k - 0.027, x, -0.03),
        pt(k + 0.045, 0.41, -0.03),
        pt(k + 0.118, 0.41, -0.03),
        pt(k + 0.046, x, -0.03),
        i === 2 ? hot : pick
      )
    if (!compact)
      billboard(
        pt(k + 0.03, 0.41, -0.11),
        1.89,
        1.54,
        undefined,
        pick,
        0.45 + 0.21 * Math.cos(pulse - 2 * i),
        -9
      )
  }
  billboard(pt(0.97, 0.2, -0.12), 3.7, 3.7, undefined, pick, 0.89, -9)
}

function ramp(draw, world, z, t, gap) {
  const { quad, billboard } = draw
  const { at, compact } = world
  const section = world.layout.edge
  const dz = z - gap.start
  const y = rampHeight(gap, z),
    rise = rampHeight(gap, z + 3) - y
  const p = (x, v, h = 0) => at(z + v, x, y + (rise * v) / 3 + h)
  const pulse = 0.5 + 0.5 * Math.cos(t * 0.17 - dz * 0.48)
  // The ink follows the exact tessellation of the deck through the curve.
  const stripe = (a, b, col, h = 0.014, m = -1) =>
    quad(p(a, 0, h), p(b, 0, h), p(b, 3, h), p(a, 3, h), col, m, [a, z, b, z + 3])
  stripe(-8, 8, dark, 0, -34)
  if (!compact) {
    // Recessed hinge strip between panels.
    quad(p(-8, 0, 0.018), p(8, 0, 0.018), p(8, 0.09, 0.018), p(-8, 0.09, 0.018), deep)
  }
  for (const s of sides) {
    const rail = (x, r, h, k, c, m = -34) =>
      quad(p(s * x, 0, h), p(s * r, 0, k), p(s * r, 3, k), p(s * x, 3, h), c, m, [h, z, k, z + 3])
    rail(8, 8.34, 0, 0.17, steel)
    rail(8.34, 9.32, 0.17, 0.17, gold, -1)
    rail(9.32, 9.32, 0.17, 0.91, dark)
    rail(9.32, 9.77, 0.91, 0.94, cream)
    rail(9.77, 9.77, 0.94, -2.62, steel)
    rail(9.31, 9.31, 0.5, 0.67, gold, -1)
    stripe(s * 7.33, s * 7.75, cream, 0.042)
    stripe(s * 5.56, s * 7.24, steel, 0.035, -34)
    for (let i = 0; i < 3; i++) {
      const lamp = (x, v) => p(x * s, v + i, 0.058)
      quad(lamp(5.68, 0.27), lamp(7.08, 0), lamp(7.08, 0.58), lamp(5.68, 0.85), i === 1 ? cream : gold)
    }
    for (const j of [0, 1]) {
      const arrow = (x, u) => p(x * s, (1 - x / 5.25) * 1.32 + u, 0.08)
      const [a, b] = j ? [1.38, 1.54] : [0.22, 1.2]
      quad(arrow(0, a), arrow(5.25, a), arrow(5.25, b), arrow(0, b), j ? cream : gold, -35)
      if (!compact && !j) {
        for (const u of [1.52, 4.01]) {
          const point = p(u * s, 1.93 - u * 0.25, 0.17)
          billboard(point, 5.51, 2.16, undefined, cream, 0.13 + 0.61 * pulse ** 3, -9)
        }
      }
    }
    if (dz === -3) fin(draw, world, gap.start - 1.65, s, t, y, false)
    if (!compact)
      billboard(p(s * 6.43, 1.62, 0.18), 3.25, 2.42, undefined, gold, 0.23 + 0.47 * pulse, -9)
    // Pull the banks away from the lift so the road visibly breaks free.
    const shore = (d) => {
      const u = world.layout.width(d, s)
      const v = u + section.taper
      const drop = (1 + (d - gap.start) / rampLength) ** 2
      const crest = world.layout.height(d, s, u)
      const lip = bankLip(u, section.taper, (crest - bankLevel(world.layout, d)) * (1 - drop))
      const point = (x) => {
        const q =
          x <= u
            ? at(d, s * x, x === u ? crest : world.layout.height(d, s, x))
            : shorelinePoint(at, world.sea, section, d, s * x)
        q[1] += (at(d, s * x, -18)[1] - q[1]) * drop
        return q
      }
      return [9, u, v, outerShore].map((x) => [(x === u ? lip : x) * s, point(x)])
    }
    const a = shore(z),
      b = shore(z + 3)
    const panel = (i, col, m) => {
      const j = i + 1
      quad(a[i][1], a[j][1], b[j][1], b[i][1], col, m, [a[i][0], z, a[j][0], z + 3, b[i][0], b[j][0]])
    }
    panel(0, section.tint, section.verge)
    panel(1, section.beachTint, section.beach)
    panel(2, 0xffffff, section.floor)
  }
}

function landing(draw, world, id, t, gap, theme) {
  const { quad, billboard } = draw
  const { at, compact } = world
  const d = gap.end
  const p = (x, h, v = 0) => at(d - v, x, h)
  const front = (y, a, k, b, col, m = -34) =>
    quad(p(-9.8, y, a), p(9.8, y, a), p(9.8, k, b), p(-9.8, k, b), col, m, [-9.8, y, 9.8, k])
  front(-2.2, 0, -1.92, 0.39, steel)
  front(-1.92, 0.39, -0.25, 0.39, deep)
  front(-0.25, 0.39, 0, 0, ice, -1)
  front(-1.91, 0.41, -1.71, 0.41, aqua, -1)
  for (const s of sides) {
    fin(draw, world, d + 0.04, s, t, -0.38, true)
    for (let i = 0; i < 8; i++) {
      const x = i * 1.19
      const v = (a, h) => p((x + a) * s, h, 0.44)
      const col = mod(t * 0.094 + i, 8) < 2 ? ice : aqua
      quad(v(0.04, -1.57), v(0.47, -1.57), v(0.94, -0.42), v(0.51, -0.42), col)
    }
    billboard(p(s * 6.7, -0.31, 0.62), 9, 3.2, undefined, aqua, 0.57, -9)
    const sheer = (x, h, a = 0) => [p(s * x, h, a), [s * x, h, -a]]
    const section = world.layout.edge
    const width = world.layout.width(d, s)
    const lip = width + section.taper
    const bank = (x) => p(s * x, world.layout.height(d, s, x))[1]
    const edge = bank(9),
      slope = (bank(width) - edge) / (width - 9)
    const steps = compact ? 7 : 13
    let prev
    // Cut into the actual bank. Broken ledges catch strips of sunlight
    // above the plunging falls, sandstone or windows of the city below.
    const cuts = [0, 4.5, 8.97]
    for (let i = 0; i < steps; i++) cuts.push(9 + (i / steps) * (width - 9))
    cuts.push(width, lip, outerShore)
    for (const x of cuts) {
      const r = Math.sin(x * (2.49 + s * 0.31) + d)
      const surface =
        x <= width ? edge + slope * (x - 9) : shorelinePoint(at, world.sea, section, d, x * s)[1]
      const h = x < 9 ? -0.25 : surface - at(d, s * x)[1]
      const v = x < 9 ? -0.26 : 0.36 * r
      const row = [
        sheer(x, h),
        sheer(x, h - 0.94, 0.21 + v),
        sheer(x, Math.min(h - 2, -5 + r * 1.5), 1 + r),
        sheer(x, Math.min(h - 3, -25), 2.5 + r),
      ]
      const m = theme ? -34 : x > lip && (id === 0 || id === 4 || id === 5) ? (id === 4 ? -43 : -46) : rock[id]
      if (prev)
        for (let i = 1; i < 4; i++) {
          const [a, b, c, e] = [prev[i - 1], row[i - 1], row[i], prev[i]]
          quad(
            a[0],
            b[0],
            c[0],
            e[0],
            theme ? theme.road : cliff[id],
            m,
            [a[1][0], a[1][1], c[1][0], c[1][1]],
            1,
            a[1],
            b[1],
            c[1],
            e[1]
          )
        }
      prev = row
    }
  }
}

// Crags, pressure ridges and frozen spires use local coordinates so the
// rock grain stays fixed as the camera turns and banks through the jump.
function peak({ quad, billboard, atlas }, world, id, d, x, rise, width, seed, t) {
  const { at, compact } = world
  if (id === 2) {
    // Staggered glass towers descend into traffic lanes below the circuit.
    const side = Math.sign(x),
      light = mod(seed, 1) < 0.5 ? 0xfe56bf : 0x25f9ff
    const p = (u, h, v) => at(d + v * width, x + side * u * width, h)
    for (const sign of sides) {
      const wall = (a, b, h, k, c, m = -34) => {
        const u = m === -1 ? -1.023 : -1
        quad(p(sign * a, h, u), p(sign * b, h, u), p(sign * b, k, u), p(sign * a, k, u), c, m)
      }
      wall(0, 1, -21, rise, deep)
      quad(p(sign, -21, -1), p(sign, -21, 1), p(sign, rise, 1), p(sign, rise, -1), deep, -34)
      const led = (u, l, y) => [p(sign * u, y, -1.01), p(sign * l, y, -1.01)]
      for (let h = rise - 0.54; h > -13; h += compact ? -3.96 : -1.86) {
        const [a, b] = led(0.2, 0.87, h),
          [c, e] = led(0.87, 0.2, h - 0.46)
        quad(a, b, c, e, h === rise - 0.54 ? light : 0x624497)
        quad(
          p(sign * 1.009, h, -0.92),
          p(sign * 1.009, h, 0.93),
          p(sign * 1.009, h - 0.23, 0.93),
          p(sign * 1.009, h - 0.23, -0.92),
          h === rise - 0.54 ? light : 0x405bb9
        )
      }
      wall(0.89, 0.99, -21, rise, light, -1)
      billboard(p(sign * 0.91, rise - 0.32, -1.07), 3.3, 5.2, undefined, light, 0.78, -9)
    }
    quad(p(-1, rise, -1), p(1, rise, -1), p(1, rise, 1), p(-1, rise, 1), steel, -34)
    return
  }
  const n = compact ? 6 : 11
  let last, ledge
  const tip = id === 3
  for (const [k, h] of [
    [1.21, -22],
    [1, rise - 6],
    [tip ? 0.49 : 0.91, rise - 2],
    [tip ? 0 : 0.61, rise],
    [0, rise + 0.43],
  ]) {
    if (tip && h === rise + 0.43) continue
    const row = []
    for (let i = 0; i <= n; i++) {
      const a = (i * tau) / n
      const r =
        width * k * (1 + 0.14 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 5 + seed * 0.7 + h * 0.32))
      const u = x + Math.cos(a) * r - (h - rise) * 0.07 * Math.sign(x)
      const v = Math.sin(a) * r * 0.82
      const y = h + 0.93 * k * Math.sin(2 * a + seed + h)
      const p = [at(d + v, u, y), [u, y, v]]
      row.push(p)
      if (i && last) {
        const a = last[i - 1],
          b = last[i],
          c = row[i - 1]
        quad(
          a[0],
          b[0],
          p[0],
          c[0],
          id === 5 && h < rise - 4 ? 0x785448 : id === 0 && h >= rise ? 0x82ac50 : cliff[id],
          rock[id],
          undefined,
          1,
          a[1],
          b[1],
          p[1],
          c[1]
        )
      }
    }
    if (h === rise) ledge = row[Math.round(n * 0.75)]
    last = row
  }
  if (id === 0 || id === 5) {
    // Small lifted islands shelter the lips of waterfalls.
    const size = width * (id === 5 ? 1.93 : 1.51)
    const leaf =
      id === 5 ? atlas.wilds[width > 5 ? 6 : 7] : width > 5 ? atlas.props[0] : atlas.foliage[1]
    // Plant into the cap and its front lip, including each crag’s tilt.
    sceneryModel(quad, last[0][0], world.frame(d), Math.sign(x) * size, size, leaf,
      0xdef6cd, 1, -0.038 * Math.sin(t * 0.024 + d), 0.28, world.sideLimit)
    sceneryModel(quad, ledge[0], world.frame(d + ledge[1][2]), size * 1.16, size * 0.83,
      id === 5 ? atlas.wilds[7] : atlas.foliage[2], 0xd9ffb3, 1, 0, 0.24, world.sideLimit)
  }
  if (id === 4) {
    billboard(at(d, x, rise + 2.81), width * 2.6, 8, undefined, gold, 0.95, -18)
    billboard(at(d, x, rise + 1.74), 14, 12, undefined, 0xff6512, 0.69, -9)
  }
}

function waterfall({ quad, billboard }, { at, compact }, id, z, s, x, y, width, t) {
  const n = compact ? 5 : 9
  let prev
  for (let i = 0; i <= n; i++) {
    const k = i / n
    const h = y - 19 * k * k
    const r = width * (1 + 0.08 * Math.sin(k * 7 + t * 0.059 + s))
    const v = k * 6
    const l = at(z - v, s * (x - r), h),
      b = at(z - v, s * (x + r), h)
    const row = [l, b, [x - r, h, -v], [x + r, h, -v]]
    if (prev)
      quad(
        prev[0],
        prev[1],
        b,
        l,
        cream,
        id === 4 ? -43 : -46,
        undefined,
        1,
        prev[2],
        prev[3],
        row[3],
        row[2]
      )
    prev = row
  }
  const jet = (u, d, h) => at(z + d, s * (x + u * width), y + h)
  // A stream feeds each fall from a notch in the far bank.
  quad(
    jet(-1, 0, 0),
    jet(1, 0, 0),
    jet(0.52, 9, -0.37),
    jet(-0.52, 9, -0.37),
    0xf0ffff,
    id === 4 ? 11 : 3,
    [-width, z, width, z + 9]
  )
  billboard(
    at(z - 2.4, s * x, y - 0.53),
    width * 4,
    6,
    undefined,
    id === 4 ? 0xff9527 : ice,
    0.76,
    -17
  )
}

export function ravine(draw, world, track, z, t, gap) {
  const { id } = track
  if (z < gap.start) return ramp(draw, world, z, t, gap)
  const { quad, billboard } = draw
  const { at, compact } = world
  const theme = track.world && daylight[track.circuit]
  const lava = !theme && id === 4,
    city = id === 2
  const r = z - gap.start
  if (z === gap.end - 3) landing(draw, world, id, t, gap, theme)
  const bottom = (x, d) => at(d, x, -18 + 0.4 * Math.sin(x + t * 0.051 + d * 0.16))
  quad(
    bottom(-85, z),
    bottom(85, z),
    bottom(85, z + 3),
    bottom(-85, z + 3),
    lava || id === 0 ? 0xffffff : 0x7287b7,
    theme ? 6 : lava ? 11 : city ? 5 : id === 1 ? 4 : 3,
    [-85, z, 85, z + 3]
  )
  for (const s of sides) {
    const seed = s * 9 + z * 0.017
    if (!theme && r % 9 === 3) {
      const x = 17 + 2.31 * Math.sin(seed)
      const h = [-0.8, 7, 6, 6, 1.9, 4][id] + Math.sin(seed * 4.41) * 3.3
      peak(draw, world, id, z, s * x, h, 3.6, seed, t)
      if (!compact) peak(draw, world, id, z, s * (x + 11), h + 5, 6, seed + 9, t)
    }
    if (!theme && z === gap.end - 6 && (id === 4 || id === 5 || id === 0)) {
      const x = 13.3 + 0.73 * Math.sin(seed)
      const y = world.layout.height(gap.end, s, x) + 0.19
      waterfall(draw, world, id, gap.end, s, x, y, 2.06 + 0.33 * Math.sin(seed * 1.95), t)
    }
    if (!theme && r === 6) {
      const centre = gap.start + (gap.end - gap.start) * 0.54
      if (city) {
        // Traffic dashes across the canyon on two express routes below.
        for (let i = 0; i < (compact ? 2 : 4); i++) {
          const x = s * (mod(t * 0.54 + i * 13 + z * 0.6, 52) - 26)
          const p = (u, h) => at(centre + 3 * s, x - u * s, -3.6 + s * 1.35 + h)
          const fade = smooth((26 - Math.abs(x)) / 5)
          travel(quad, world, 5, p(0, 0), p(-1, 0), 4.8, t + i * 13, .015, .09 * s, fade)
          quad(
            p(1, 0.04),
            p(1, 0.19),
            p(11, 0.14),
            p(11, 0.09),
            s > 0 ? 0x8affff : 0xfc3bbf,
            -1,
            undefined,
            0.55 * fade
          )
        }
      } else if (id === 0) {
        // Dolphins breach beside the takeoff lane, clear of every kart.
        const k = mod(t / 133 + z * 0.029 + s * 0.19, 1)
        const x = s * (10.2 + 2.1 * k)
        const d = centre + (k - .5) * 8
        const pos = bottom(x, d)
        // Start below the actual water, including the ripple at the lip.
        pos[1] += -2.5 + 25.5 * 4 * k * (1 - k)
        const pitch = Math.atan2(102 * (1 - 2 * k), Math.hypot(8, 2.1))
        travel(quad, world, 2, pos, at(d + 8, x + s * 2.1), 3.84, t, pitch)
      }
      // Vary debris by scene and keep particles clear of the racing line.
      for (let i = 0; i < (compact ? 5 : 18); i++) {
        const q = mod(t * (lava ? 0.013 : 0.008) + i * 0.318 + z * 0.37 + s * 0.3, 1)
        const width = 9.71 + 5.74 * Math.sin(2.41 * i) ** 2
        const x = (width + Math.sin(i + q * 4)) * s
        const h = id === 1 ? 10 - 17 * q * q : lava ? -2 + 8 * 4 * q * (1 - q) : q * 12 - 5
        const point = at(centre + 5.17 * Math.cos(i * 5.9), x, h)
        const fade = Math.sin(q * Math.PI)
        const c = lava ? gold : id === 5 ? 0xffdc26 : id === 1 ? 0xf2ab55 : ice
        if (id === 1) {
          const radius = 0.42 + 0.67 * Math.sin(i * 2.68) ** 2
          boulder(draw, point, radius * .39, q * 4, false, fade)
        } else {
          billboard(point, lava ? 0.18 : 0.13, lava ? 0.48 : 0.17, undefined, c, fade, -4, i + q)
          if (i % 2) billboard(point, 1.49, 1.49, undefined, c, fade * 0.87, -9)
        }
      }
    }
    const x = (10.54 + Math.sin(seed * 8 + t * 0.037) * 1.83) * s
    const y = -3.48 + 2 * Math.sin(r + t * 0.045)
    billboard(at(z, x, y), 7.92, 7.93, undefined, theme ? theme.verge : air[id], 0.68, -17)
    // Broken gusts trace the ballistic envelope outside the driving width.
    const wake = (k, h) =>
      at(
        z + k,
        s * (9.6 + Math.sin((z + k) * 0.26) * 0.28),
        h + 1.1 + 4.83 * Math.sin((Math.PI * (r + k)) / (gap.end - gap.start))
      )
    const light = mod(t * 0.038 - r * 0.077, 1)
    if (light < 0.77)
      quad(
        wake(0, 0.03),
        wake(0, 0.082),
        wake(2.97, 0.082),
        wake(2.97, 0.03),
        cream,
        -1,
        undefined,
        0.48 * Math.sin(light * 4.08)
      )
    if (!compact || r % 6 === 0) {
      const phase = mod(t * 0.02 + r * 1.63 + s * 2.08, 1)
      const u = 8.7 + 1.63 * Math.sin(r * 0.4 + phase * 1.7)
      const h = phase * 7 - 3.5
      billboard(
        at(z, s * u, h),
        0.56,
        1.9,
        undefined,
        theme ? theme.trim : lava ? gold : ice,
        0.72 * Math.sin(phase * Math.PI),
        -9,
        s * 0.25
      )
    }
  }
}
