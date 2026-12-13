import { shaderPalette } from './stream.js'
import { channel, depth, seabedBlend, seabedDepth, water, waterSample, wetting } from './branches.js'
import { guardRail, outerShore, projectedStrip, visibility } from './environment.js'
import { clamp, mix, sectionAt, sides as signs, smooth } from './math.js'
import { hz, roadHalfWidth, zoneAt, shoreline } from './track.js'
import { instanceBy } from './instance.js'

const { sin, cos } = Math
const white = 0xffffff
// Water column, sunlit surface, sand, outcrop, frond, bloom and shoal.
const reefs = [
  [0x045088, 0x53ffed, 0x93d5dc, 0x2e8a93, 0x3ee397, 0xff7461, 0xffc43e],
  [0x074860, 0x89fff0, 0xf0bf89, 0xb06c56, 0x1be1cc, 0xffb43e, 0xff7148],
  [0x191870, 0x47cdff, 0x8580c3, 0x5257b8, 0xbd6aff, 0xff63c8, 0x62ffe7],
  [0x10477c, 0xacffff, 0xb3e0fb, 0x6c9fd1, 0x63f6ff, 0xa5ffbd, 0xff868b],
  [0x2b1a52, 0x9583ff, 0x916687, 0x6c4c75, 0xff5759, 0xffb12d, 0x83ffdd],
  [0x024659, 0x65ffd2, 0x9edbb1, 0x447654, 0x9bff75, 0xfd80ef, 0xffd962],
]

// The waterline rises as the course dips. Sample the same free surface
// for camera immersion, foam and the light path to the ripples overhead.
export const surface = (q) => 5.1 * q.k
const dry = [0, 0, 0, 0]
export function diveState(track, d, rear = 8, lift = 0, eye = .49 * rear) {
  const f = sectionAt(track.voyages, track.length, d)
  if (f?.kind !== water) return dry
  const q = channel(f, d, water)
  const head = surface(q) - q.y - (eye + .79 * lift)
  const wet = smooth((head + 2.55) / 4.2) * wetting(f, d)
  return [wet, d - rear - f.start, Math.max(0, head), f.phase]
}

const reefKey = Symbol('seabed')
// Sample only once per seeded voyage. Adjacent rows include the exact
// dry shoulders and shore to keep the mouths sealed around banked turns.
function sculpt(f, layout) {
  const coast = layout.edge
  const rows = []
  for (let d = f.start; d <= f.end; d += 3) {
    const q = channel(f, d, water), s = d - f.start, a = depth(f, d)
    const k = seabedBlend(a), lip = smooth(a / 12)
    const bed = q.y - seabedDepth(f, d, k)
    const top = surface(q)
    const sides = signs.map((side) => {
      const phase = f.phase + side * 1.93
      const shelf = sin(phase + .16 * s)
      const ridge = cos(phase - .093 * s)
      const tooth = sin(s * .36 + phase)
      // The outer wing reaches 11.4 m when the pilot runs against the
      // steering limit. Open the shoulder before the dive controls engage.
      const tip = 1.21 + .55 * shelf + .22 * tooth
      const rim = 5.2 + 2.3 * ridge + 1.1 * tooth
      const width = layout.width(d, side)
      const crest = width + coast.taper
      const x = [8, mix(9, 15.8 + 1.2 * ridge + .36 * tooth, lip),
        mix(width, 21.8 + 2 * shelf + 1.7 * ridge, lip),
        mix(crest, 34 + 4.8 * ridge, lip),
        mix(crest + 8, 45 + 4 * shelf, lip), outerShore]
      const heights = [bed, bed + tip * k + layout.height(d, side, 9) * (1 - lip),
        mix(layout.height(d, side, width), bed + rim, k),
        mix(coast.shelf, top + 1.39 + .67 * (1 + shelf) ** 2 + .39 * tooth, lip),
        mix(coast.shelf, top + 3.2 + 2.17 * (1 + ridge) + 1.26 * shelf, lip),
        mix(coast.shelf, top + 1, lip)]
      return x.map((r, j) => ({
        x: q.center + side * r, r: side * r, y: heights[j],
        light: [k, top - heights[j], j > 2 ? 1 : 0],
      }))
    })
    // Continue each crest into its bank. The signed distance to the
    // crossing also sets the foam line on the surface shader.
    const foam = [], rim = []
    for (const bank of sides) {
      let i = 1
      while (i < 3 && bank[i].y < top + .25) i++
      const u = bank[i - 1], v = bank[i]
      const w = clamp((top - u.y) / Math.max(.01, v.y - u.y), 0, 1)
      const cross = mix(u.r, v.r, w)
      const edge = mix(bank[0].r, cross, lip)
      foam.push(edge + Math.sign(edge) * 1.67 * lip)
      rim.push([smooth((d - f.end + 54) / 21), top - bed, Math.abs(edge)])
    }
    rows.push({ f, q, d, s, a, k, lip, top, bed, sides, foam, rim })
  }
  return rows
}

function project(world, row, out = { view: [[], []], foam: [] }, t) {
  const { f, d, q, lip, top, sides } = row
  out.row = row
  const tidal = lip < 1 && world.layout.edge.seaLevel
  for (let i = 0; i < sides.length; i++) {
    const bank = out.view[i]
    for (let j = 0; j < sides[i].length; j++) {
      const { x, y } = sides[i][j]
      const point = bank[j] = world.at(d, x, y, bank[j])
      if (j > 2 && tidal) point[1] = mix(world.sea, point[1], lip)
    }
  }
  // The dry verge begins at nine metres. Start it under the bevel here
  // too, or a raised bank can poke through the striped curb on one side.
  const inset = row.a < 6 ? 1 - smooth(row.a / 6) : 0
  out.toe = inset && signs.map(side => world.at(d, q.center + side * (8 + .98 * inset),
    row.bed - .08 * inset))
  if (t === null) return out
  const { rise, offset } = waterSample(f, d, t, hz)
  const crest = top + .034 + rise
  for (let j = 0; j < row.foam.length; j++)
    out.foam[j] = world.at(d, q.center + row.foam[j] + offset, crest, out.foam[j])
  return out
}

// A profile of height and radius, from the embedded base to the tip.
// Sandstone buttes, submerged pylons, hanging ice and thermal chimneys.
const formations = [
  null,
  [[0, 4.2], [.48, 2.21], [.8, 2.45], [.91, 1.25], [1, 0]],
  [[0, 2.3], [.84, 2.27], [.88, 2.2], [.98, 2.1], [1, 0]],
  [[0, 5.2], [.56, 3.2], [.84, 1.5], [1, 0]],
  [[0, 3.65], [.59, 1.3], [.86, .95], [.97, 1.16], [1, .83], [.91, .6], [.89, 0]],
]
function formation({ quad, billboard }, world, row, side, id, phase, t, alpha) {
  const ice = id === 3, city = id === 2, vent = id === 4
  const ring = formations[id]
  const { d, sides, q } = row
  const bank = sides[side], root = bank[ice ? 3 : 2]
  const foot = root.y + (ice ? .38 : -4.9)
  const height = q.y + (ice ? 2.1 : vent ? 4.8 : 8) + 1.66 * cos(phase)
  const x = q.center + (side ? 1 : -1) * (ice ? 14.8 : 16.7)
  const n = world.compact || city ? 4 : 6
  const tint = vent ? 0xff8031 : reefs[id][5]
  let last
  for (let j = 0; j < ring.length; j++) {
    const [u, r] = ring[j]
    const y = mix(foot, height, u)
    const points = []
    const lamp = (city && j === 2) || (vent && (j === 3 || j === 6))
    for (let i = 0; i < n; i++) {
      const a = phase + i * 6.283 / n
      const l = r * (city ? 1 : 1 + .22 * sin(7 * a))
      points.push(world.at(d + l * cos(a), mix(root.x, x, u) + l * sin(a),
        y + (city ? 0 : l * .32 * cos(a - u))))
    }
    if (last) for (let i = 0; i < n; i++) {
      const k = (i + 1) % n
      const uv = [14 + i * 2, 13 * ring[j - 1][0], 16 + i * 2, 13 * u]
      const light = [1, 5, -.83 - .34 * sin(phase + (i + .5) * 6.283 / n)]
      quad(last[i], last[k], points[k], points[i], lamp ? tint : ice ? 0xacf4ff : reefs[id][3],
        lamp ? -1 : -64, uv, alpha, light)
    }
    last = points
  }
  if (city || vent) {
    const y = vent ? height : mix(foot, height, .87)
    billboard(world.at(d, x, y), 8, 8, undefined, tint, .84 * alpha, -9)
    if (vent) for (let i = 0; i < 9; i++) {
      const v = (t * .0091 + 10 + phase % 1 + i * .22) % 1
      const size = .24 + .41 * v
      const p = world.at(d + sin(i) * v, x + cos(4 * v + i * 2.4) * v, y + v * 5)
      billboard(p, size, size * 1.26, undefined, tint, alpha * (1 - v), -66)
      if (!(i % 3)) billboard(p, 2.6, 4.7, undefined, tint, .53 * alpha * (1 - v), -9)
    }
  }
}

// The city line passes beneath a flooded light rail. In the fjord a
// slab of pack ice breaks through the surface on two irregular buttresses.
// A broad crown leaves the central 20 m clear for racers and swimming rays.
function canopy({ quad, billboard }, world, row, id, phase, t, alpha) {
  const ice = id === 3
  const n = world.compact ? 14 : 24
  const { q, d } = row
  const tint = ice ? 0x98dfff : 0x302882
  const light = [1, 6, 0]
  let last, previousHeight, distance = 14
  for (let i = 0; i <= n; i++) {
    const u = 2 * i / n - 1
    const chip = ice ? .57 * cos(phase + 7.6 * u) + .22 * sin(13 * u) : 0
    const x = 17 * u
    const fall = u ** 12
    const y = q.y + 11.89 + .59 * chip - 17 * fall
    const width = ice ? 4.52 + 1.42 * chip : .73
    const span = ice ? 3.25 + 1.76 * chip : 1.29
    const at = (r, z) => world.at(d + z, q.center + x + 1.22 * u * r, y + r)
    const edge = [at(0, -span), at(0, span), at(width, -span)]
    if (!ice) edge.push(at(.17, -span - .04), at(.34, -span - .04))
    if (last) {
      const next = distance + Math.hypot(34 / n, y - previousHeight)
      const uv = [distance, 0, next, 4.5]
      distance = next
      quad(last[0], edge[0], edge[2], last[2], tint, -64, uv, alpha, light)
      quad(last[1], edge[1], edge[0], last[0], ice ? 0x57accd : 0x242867, -64, uv, alpha, light)
      if (!ice) {
        const color = sin(phase + i * 1.1 - t * .11) > .58 ? 0xff83e1 : 0x60f6ff
        quad(last[3], edge[3], edge[4], last[4], color, -1, undefined, alpha)
        if (i % 3 === 0) billboard(edge[3], 4.7, 4.7, undefined, color, .69 * alpha, -9)
      }
    }
    previousHeight = y
    last = edge
  }
}

function garden({ quad, billboard }, world, row, side, palette, t, alpha, forest) {
  const { d, sides } = row
  const { x, y } = sides[side][1]
  const phase = .59 * d + side * 3.1
  const bend = sin(phase * 4.79)
  const fan = bend > (forest ? .81 : .19)
  const h = (fan ? 3.7 : forest ? 8.2 : 5.3) + 1.31 * cos(phase)
  const count = world.compact ? 3 : fan ? 6 : 5
  const n = world.compact ? 3 : 5
  const sway = sin(phase + t * .028)
  const color = fan ? palette[5] : palette[4]
  // Hold each blade at the root. The current rolls up the blade and
  // catches the tip first. Neighbouring leaves trail at different phases.
  for (let j = 0; j < count; j++) {
    const spread = 2 * j / (count - 1) - 1
    const a = phase + j * 2.4
    const height = .92 + h * (1 - .38 * spread * spread + .13 * sin(a))
    let left, right
    for (let u = 0; u <= n; u++) {
      const v = u / n
      const curl = sin(.028 * t + a - v * 5.1)
      const lean = spread * v * (fan ? 2.47 : 1.36) + (.49 * curl + .75 * sway) * v * v
      const width = .035 + (fan ? .39 : .57) * sin(3.14 * v) * (.78 + .22 * curl)
      const z = d + v * (1.2 * sin(a) + .78 * cos(a))
      const at = (sign) => {
        const span = x + lean + sign * width - row.q.center
        const dx = side ? Math.max(span, 12.15) : Math.min(span, -12.15)
        return world.at(z + sign * width * .64 * curl, row.q.center + dx, y + height * v - .71)
      }
      const l = at(-1), r = at(1)
      if (u) quad(left, right, r, l, color, -65, [0, (u - 1) / n, 1, v], alpha)
      left = l
      right = r
    }
  }
  if (fan || forest) billboard(world.at(d, x, y + h * .54), 5.4, 5.9, undefined, color, .41 * alpha, -9)
}

// The shoal swims a banked ellipse, its outer members lagging behind the
// lead fish. Depth and direction change together at the turn.
function shoal({ billboard }, world, row, palette, t, phase, alpha) {
  const { d, q } = row
  const n = world.compact ? 7 : 15
  for (let j = 0; j < n; j++) {
    const a = t * .0074 + phase - j * .073
    const x = (9 + 2.1 * cos(j * 2.4)) * sin(a)
    const y = 7.25 + .82 * sin(a * 2 + j * 2.4) + .59 * sin(a * 3)
    const z = d - 5 * cos(a) + 2.2 * sin(j * .92)
    const size = .91 + .36 * sin(j * 4.5 + phase)
    const yaw = cos(a)
    const width = size * ((yaw < 0 ? -.24 : .24) + .94 * yaw)
    const point = world.at(z, q.center + x, q.y + y)
    billboard(point, width, size * .72, [2, 0, 3, 1], j % 5 ? palette[6] : palette[1],
      alpha * smooth(Math.abs(yaw) * 12), -66, .14 * sin(2 * a + j * 2.4))
  }
}

// Broad rose-shaped colonies occupy the foot of the outcrops. Anchor
// them along the projected edge, including the bank of a twisting turn.
function colony({ billboard }, row, side, phase, palette, alpha) {
  const [l, r] = row.view[side]
  const u = .76 + .113 * sin(phase * 2.3)
  const h = 1.24 + .67 * cos(phase * 3.12) + .44 * sin(phase)
  const p = l.map((v, j) => mix(v, r[j], u))
  p[1] += h * .28
  const tint = palette[4 + Math.floor(1.45 * (1 + sin(phase * 7.6)))]
  billboard(p, h * 2.13, h * 1.47, [6, 0, 7, 1], tint, alpha, -66, .19 * cos(phase))
}

function plankton({ billboard }, world, row, palette, t, phase, alpha) {
  const { d, q, bed, top, k } = row
  const n = world.compact ? 2 : 5
  for (let i = 0; i < n; i++) {
    const a = phase + i * 2.4
    const v = (t * (.0027 + .0012 * sin(a)) + 20 + i * .31 + .77 * sin(a * 8.3)) % 1
    const x = q.center + 10.3 * cos(a) + sin(t * .032 + a) * v
    const p = world.at(d + 1.35 * sin(a), x, mix(bed, top, v))
    const size = .039 + .19 * v * sin(a * 3) ** 4
    const fade = smooth((p[2] - 1.7) / 5) * smooth((1 - v) * 6) * k
    if (fade > .01) billboard(p, size, size * .92, undefined, palette[1], fade * alpha, -66)
  }
}

function surfaceSpray({ billboard }, world, p, palette, t, wet, seed) {
  if (!p.v || wet <= 0 || wet >= 1) return
  // A few bubbles pass the trailing camera as it crosses the meniscus.
  const wash = Math.min(p.v / 40, 1) * 4 * wet * (1 - wet)
  const count = world.compact ? 12 : 23
  for (let i = 0; i < count; i++) {
    const a = i * 2.87 + seed, u = (i * .61 + t * (.029 + .007 * sin(a))) % 1
    const x = (i % 2 ? 1 : -1) * (.84 + .48 * cos(a * 1.4) + .63 * u)
    const pos = [x, 2.41 * u - 1.38 + .43 * cos(a), 1.8 + .53 * sin(a * .81)]
    const size = .049 + .17 * sin(a * 1.27) ** 4
    billboard(pos, size, size * .81, undefined, palette[1], wash * sin(u * 3.14), -66)
  }
}

// Keep the actual wood, cobbles or asphalt disappearing beneath the
// water. The seabed pass deposits silt over those very same triangles.
// Group the entire apron as one batch before the reef material.
const rampRows = 6
const rampKey = Symbol('dive ramp')
const emptyRamp = () => []
// Both mouths fit the same slots, measured from the dry end.
const rampIndex = row => row.a / 3
function apron({ quad, material }, world, { track, tick }, rows, first, t, projection) {
  const coast = world.layout.edge
  const entering = first < rampRows
  const end = entering ? rampRows : rows.length - 1
  const trim = reefs[track.id][1]
  const canyon = track.id === 1 || track.id === 4
  const pavement = material?.(track, entering ? rows[0].d - 3 : rows[end].d) ?? 0
  let previous
  for (let i = first; i <= end; i++) {
    const { d, q, a, bed } = rows[i]
    const taper = 1 - smooth(a / 15)
    const slot = rampIndex(rows[i])
    projection[slot] = project(world, rows[i], projection[slot], t)
    const post = (x, y) => world.at(d, q.center + x, bed + y)
    const bankView = projection[slot].view
    const points = [bankView[0][0], bankView[1][0]]
    if (a <= 15) {
      for (let side = -1; side <= 1; side += 2) {
        const rail = x => side * (x + (1 - taper) * 1.28)
        const bank = rows[i].sides[side > 0 ? 1 : 0][1]
        const base = (bank.y - bed) * (side * rail(guardRail) - 8) / (side * bank.r - 8)
        // The rail sinks into the silty bank before its last post.
        const subside = .71 * smooth((a - 6) / 6)
        const sill = Math.max(.12 * taper, base + .08) - subside
        const lip = (a ? .16 : .125) * taper - subside
        points.push(post(side * 8.19, lip), post(side * 8.74, lip + .03 * taper),
          post(rail(guardRail), sill), post(rail(9.24), sill + .71 * taper),
          post(rail(9.35), sill + .85 * taper), post(rail(9.69), sill + .85 * taper))
      }
    }
    if (previous) {
      const prev = rows[i - 1]
      const zone = track.zones && zoneAt(track, prev.d)
      const edge = zone && (row => [mix(shoreline(track, zone, row.d, tick) * roadHalfWidth,
        zone.side * 8.8, smooth(row.a / 8)), zone.side, 1])
      const u = edge ? edge(prev) : undefined, v = edge ? edge(rows[i]) : undefined
      quad(previous[0], previous[1], points[1], points[0], white,
        pavement, [-8, d - 3, 8, d], 1, u, u, v, v)
      // Submerged shoulders meet their native sand, ice or paving at
      // both ends. The wet overlay takes over completely after nine metres.
      if (a < 9 || prev.a < 9) banks(quad, projection[rampIndex(prev)], projection[slot], track.id, coast)
      if (previous.length > 2 && points.length > 2) {
        const edge = (u, v, y, h, tint) => quad(previous[u], previous[v], points[v], points[u],
          tint, -11, [y, d - 3, h, d])
        for (let j = 0; j < 2; j++) {
          const n = 2 + 6 * j
          edge(j, n, 0, .125, canyon ? 0xb85442 : 0x3178b1)
          edge(n, n + 1, .125, .155, 0xb6e5ed)
          edge(n + 1, n + 2, .155, .12, canyon ? 0xc67552 : 0x28518b)
          edge(n + 2, n + 3, .12, .83, canyon ? 0x863931 : 0x214d85)
          edge(n + 3, n + 4, .83, .97, trim)
          edge(n + 4, n + 5, .97, .97, 0xf0f9ff)
        }
      }
    }
    previous = points
  }
}

// Both passes share the bank triangles and continuous coordinates. Render
// the native verge first where the wet material still transmits it.
function banks(quad, start, end, id, coast) {
  const a = start.row, b = end.row
  for (let j = 0; j < 2; j++) {
    const lo = start.view[j], hi = end.view[j]
    const v = a.sides[j], u = b.sides[j]
    for (let n = 0; n < lo.length - 1; n++) {
      const l = v[n], r = v[n + 1], L = u[n], R = u[n + 1]
      const p = !n && start.toe ? start.toe[j] : lo[n]
      const q = !n && end.toe ? end.toe[j] : hi[n]
      const uv = [l.r, a.d, r.r, b.d, L.r, R.r]
      if (coast) {
        const mat = n < 2 ? coast.verge : n === 2 ? coast.beach : coast.floor
        const tint = n < 2 || (n === 2 && !id) ? coast.tint : n === 2 ? coast.beachTint : white
        quad(p, lo[n + 1], hi[n + 1], q, tint, mat, uv)
      } else {
        quad(p, lo[n + 1], hi[n + 1], q, reefs[id][3], -64,
          uv, 1, l.light, r.light, R.light, L.light)
      }
    }
  }
}

// Vary the spacing and the plant species without breaking contact. The
// pivot stays planted on the exact crest vertex even when a palm sways.
function beach({ billboard, atlas }, world, start, i, id, t, wet, phase) {
  const wild = id >= 3
  if (!atlas?.foliage || !(wild ? atlas.wilds : atlas.props)) return
  const canopy = i % 4 === 2
  const bank = ((i >> 2) + (i % 3 === 0 ? 1 : 0) + (canopy ? 0 : 1)) & 1
  const [x, y, z] = start.view[bank][3]
  const height = canopy ? (id === 2 ? 19 : 12) + 4.5 * sin(phase) : 4.9 + 1.7 * cos(phase)
  if (Math.abs(x) > z * world.sideLimit + height || z < 1) return
  const variant = sin(phase * 3.5) > .27 ? 1 : id === 3 || id === 4 ? 0 : 2
  const sprite = wild
    ? id === 5 && !canopy && variant === 2 ? atlas.foliage[0] : atlas.wilds[(id - 3) * 3 + (canopy ? 0 : variant)]
    : canopy ? atlas.props[id === 1 ? 3 : id * 2] : atlas.foliage[id * 3 + variant]
  const angle = id === 0 || id === 5 ? .027 * sin(phase + t * .026) : 0
  const rise = height * (canopy || wild ? .34 : .24)
  billboard([x - rise * sin(angle), y + rise, z], bank ? -height : height, height,
    sprite, white, 1 - wet, -10, angle)
}

export function diveSection(draw, world, w, p, z, f, t) {
  const { quad, billboard } = draw
  const { id } = w.track, palette = reefs[id]
  const rows = instanceBy(f, reefKey, world.layout, sculpt)
  const i = (z - f.start) / 3
  const a = rows[i], b = rows[i + 1]
  const wet = (world.immersion ??= diveState(w.track, p.d, world.rear)[0])
  const wave = wet < .72 ? t ?? 0 : null
  let start, end
  if (Math.min(a.a, b.a) < 3 * rampRows) {
    const ramp = instanceBy(world, rampKey, wave, emptyRamp)
    const begin = rampIndex(a), finish = rampIndex(b)
    if (ramp[begin]?.row !== a || ramp[finish]?.row !== b) apron(draw, world, w, rows, i, wave, ramp)
    start = ramp[begin]
    end = ramp[finish]
  } else {
    const strip = projectedStrip(world, reefKey, project, a, b, wave)
    start = strip.first
    end = strip.last
  }
  const left = start.view[0][0], right = start.view[1][0]
  const near = a.sides[0][0].light, far = b.sides[0][0].light
  quad(left, right, end.view[1][0], end.view[0][0], palette[2], -63,
    [-8, a.d, 8, b.d], 1, near, near, far, far)
  banks(quad, start, end, id)
  if (wet < 1 && a.lip === 1 && (i % 4 === 2 || (!world.compact && sin(z * .89 + f.phase) > -.19)))
    beach(draw, world, start, i, id, t, wet, z + f.phase)
  if (wave !== null) quad(start.foam[0], start.foam[1], end.foam[1], end.foam[0],
    palette[1], -67, [a.foam[0], a.s, a.foam[1], b.s, b.foam[0], b.foam[1]],
    1 - smooth(wet / .72), a.rim[0], a.rim[1], b.rim[1], b.rim[0])
  if (p.d >= z && p.d < z + 3) surfaceSpray(draw, world, p, palette, t, wet, f.phase)
  const alpha = visibility(z - p.d, world.compact ? 94 : 126, world)
  if (alpha < .01 || a.a < 12) return
  const phase = .72 * z + f.phase
  const fade = alpha * a.k
  plankton(draw, world, a, palette, t, phase, alpha)
  if (a.a < 27) return
  const side = (i & 1) ? f.side : -f.side
  const bank = side === 1 ? 1 : 0
  if (!world.compact || i % 2) colony(draw, start, 1 - bank, phase, palette, fade)
  if (i % 3 === 0 || (!world.compact && sin(phase) > .78))
    garden(draw, world, a, bank, palette, t, fade, id === 5)
  if (a.a < 45) return
  if ((id === 2 || id === 3) && i === Math.round((rows.length - 1) * (.5 + .09 * sin(f.phase))))
    canopy(draw, world, a, id, phase, t, fade)
  if (formations[id] && (i + f.shape) % (world.compact ? 9 : 5) === 0)
    formation(draw, world, a, bank, id, phase, t, fade)
  if (a.a >= 54 && (i + f.shape) % 14 === 3) shoal(draw, world, a, palette, t, phase, fade)
  if ((i + f.shape) % 7 === 1) {
    const u = phase + t * .023
    const size = 1.75 + .71 * cos(phase)
    const h = a.q.y + 4.62 + sin(u) + 1.21 * cos(phase * 3)
    const pos = world.at(z, a.q.center + side * (13.4 + .93 * sin(u * .46)), h)
    const color = i % 2 ? palette[5] : palette[1]
    billboard(pos, size, 2.05 * size, [4, 0, 5, 1], color, fade, -66, .13 * sin(u))
    billboard(pos, 3.8 * size, 3.8 * size, undefined, color, .68 * fade, -9)
  }
  if (i % 5 === 2) {
    const x = a.q.center + 8.4 * sin(phase) + 1.5 * sin(t * .012 + phase)
    const h = a.top + 1.7, l = a.bed
    const at = (u, y) => world.at(z, x + u + .48 * (y - l), y)
    quad(at(-3.1, h), at(3.1, h), at(6.3, l), at(-6.3, l), palette[1], -67,
      [0, 0, 1, 1], .49 * fade, [-1, phase, 0])
  }
}

export const underwater = `
// @glsl
uniform vec4 dive; // immersion, distance from lip, water over eye, seed phase
${shaderPalette('depths', reefs, 0)}
${shaderPalette('shallows', reefs, 1)}

// The waterline sweeps up the lens and retreats in the opposite direction.
// The factor goes to zero at both ends so a dry or submerged seat has no
// extra noise sample and the horizon remains stable at full immersion.
float waterCover(vec2 slope){
  if(dive.x>=1. || dive.x<=0.)return dive.x;
  float curl=texture(weatherField,vec2(slope.x*.61+dive.w,clock*.002)).r-.5;
  return saturate(dive.x+4.*dive.x*(1.-dive.x)*(.31*curl-.84*slope.y));
}

vec3 waterMist(vec2 slope){
  float rise=smoothstep(-.23,.4,slope.y);
  float reach=exp(-4.5*sq(slope.x-.25-.64*slope.y));
  return depths[circuit]*(.65+.4*rise)+shallows[circuit]*(.27+.34*reach)*rise*rise;
}

// @endglsl
`

export const diveBackdrop = `
// @glsl
// Evaluate the ripples along the camera ray. Their angular speed depends
// on vertical clearance, so a dive or rise actually moves the surface.
vec3 diveSky(vec3 drySky){
  vec2 slope=view.xy/view.z;
  vec3 c=waterMist(slope);
  float cover=waterCover(slope);
  if(slope.y<.055)return mix(drySky,c,cover);
  float level=max(.073,slope.y);
  vec2 p=vec2(slope.x,1.)*(max(1.,dive.z)/level)+vec2(dive.w,dive.y);
  vec2 speed=clock*vec2(.00061,-.00032);
  vec2 bend=texture(weatherField,p*.039+speed).rg-.5;
  vec3 crest=tile(3,p*vec2(.09,.061)+bend*.17-speed);
  vec3 rim=tile(3,p*vec2(.051,.12)-bend*.22+speed*.68);
  float ripple=(crest.g-.67)*1.28+(rim.g-.67)*1.19;
  float light=exp(-10.*sq(slope.x-.41+bend.x*.39)-14.*sq(slope.y-.43));
  float fade=smoothstep(.055,.31,slope.y);
  float glint=smoothstep(.08,.72,crest.r+rim.r*.74);
  c+=fade*(shallows[circuit]*(.073+ripple*.59)+vec3(.76,.95,1.)*(.39*glint+light*(.49+.53*ripple)));
  return mix(drySky,c,cover);
}

// @endglsl
`

export const diveFog = `
// @glsl
vec3 diveLight(vec3 c){
  if(dive.x<=0.)return c;
  float z=max(0.,length(view)-8.);
  float trans=exp2(-.017*z)*(1.-smoothstep(53.,116.,z));
  // The clear centre preserves driver colours. Warm wavelengths disappear
  // sooner than green or blue in the distance.
  vec3 tint=mix(vec3(.47,.77,.94),vec3(.96,1.,1.),trans);
  vec3 water=mix(waterMist(view.xy/view.z),c*tint,trans);
  return mix(c,water,waterCover(view.xy/view.z));
}

// @endglsl
`
const waveSample = `vec2 speed=clock*vec2(.00052,-.00066);
  vec2 grain=texture(weatherField,uv*.045+speed).rg;
  vec3 wave=tile(3,uv*.094+grain*.21-speed);`
export const surfMaterial = `
// @glsl
// Bioluminescent bell with a contracting skirt and trailing tentacles.
vec4 medusa(vec4 c,vec2 p){
  float t=clock*.042+.63*sin(view.x*.074+view.z*.023);
  float a=sin(t);
  float y=p.y-.21-.032*a;
  float x=(p.x-.5)*(1.14+.17*a);
  float rim=.079+.019*cos(46.*x);
  float r=length(vec2(x,y*1.84));
  float rib=sin(24.*atan(x,.56-y*1.74)+2.*r);
  float shell=(1.-smoothstep(.437,.466,r))*(1.-smoothstep(rim,rim+.013,y));
  float edge=exp(-99.*abs(y-rim))*(1.-smoothstep(.39,.44,r));
  float v=max(0.,p.y-.24);
  float tentacle=(x-.082*sin(15.*v-t)*v+.03*sin(t-17.*v))*(.91+v);
  float tip=.55+.17*sin(floor(tentacle*8.+.5)*3.6);
  float thread=abs(fract(8.*tentacle+.5)-.5);
  float lace=(1.-smoothstep(.024,.142,thread))*smoothstep(.008,.064,v)
      *(1.-smoothstep(tip-.14,tip,v))*(1.-smoothstep(.37,.42,abs(tentacle)));
  float halo=smoothstep(.21,.46,r);
  float glow=halo*.61+.32*sq(rib)+.25*exp(-80.*r*r);
  c.rgb=c.rgb*(.89+.49*glow)+.37*glow+.74*edge+.38*lace;
  c.a*=max(max(shell*(.43+.48*glow),edge),lace*.83);
  return c;
}

vec4 reefFish(vec4 c,vec2 p){
  float y=p.y-.49;
  float x=p.x-.59;
  float beat=sin(clock*.13+view.x*.97);
  float body=length(vec2(x,1.45*y+.079*x));
  float tail=max(abs(y)+.81*p.x-.298,.115+.05*cos(11.*y)+.043*beat-p.x);
  float fin=abs(x+.048+.61*abs(y))+.54*abs(y)-.222;
  float mask=min(body-.353,min(tail,fin));
  float stripes=smoothstep(.37,.67,cos(27.*x+3.1*y))*(1.-smoothstep(.12,.31,abs(x)));
  c.rgb=mix(c.rgb,vec3(1.,.98,.87),stripes*.86);
  c.rgb*=1.21-.58*smoothstep(.14,.36,body)+.6*y;
  c.rgb+=.34*exp(-67.*sq(y+.12));
  c.rgb=mix(c.rgb,vec3(.01,.05,.12),1.-smoothstep(.041,.067,length(p-vec2(.795,.456))));
  c.a*=1.-smoothstep(-.01,.018,mask);
  return c;
}

vec4 coralFan(vec4 c,vec2 p){
  vec2 q=vec2((p.x-.5)*2.,1.-p.y);
  float a=atan(q.x,q.y+.07),r=length(q);
  float rib=6.*a+1.72*r;
  float reach=.72+.14*cos(rib)+.074*sin(19.*a);
  float web=abs(sin(rib+.47*sin(8.*r+2.*a)));
  float lace=abs(sin(rib*3.7-5.1*r+.43*sin(13.*r)));
  float tips=smoothstep(.29,.81,r);
  float holes=smoothstep(.29,.48,min(web,lace)+.092*sin(38.*r));
  c.rgb*=.47+.71*tips-.18*web;
  c.rgb+=vec3(.46,.52,.58)*tips*(1.-lace);
  c.a*=(1.-smoothstep(reach-.05,reach,r))*(1.-.87*holes);
  return c;
}

vec4 surfLayer(int m,vec4 c){
  vec3 blue=shallows[circuit];
  if(m==-66){
    if(uv.x>5.5)c=coralFan(c,uv-vec2(6.,0.));
    else if(uv.x>3.5)c=medusa(c,uv-vec2(4.,0.));
    else if(uv.x>1.5)c=reefFish(c,uv-vec2(2.,0.));
    else{
      vec2 p=2.*uv-1.;
      float r=dot(p,p);
      float shine=exp(-51.*dot(p+.43,p+.43));
      c.rgb=mix(c.rgb,vec3(1.),.47+.53*shine);
      c.a*=(.061+.59*smoothstep(.39,.86,r)+shine)*(1.-smoothstep(.84,1.,r));
    }
    if(c.a<.008)discard;
    return c;
  }
  if(m==-67 && normal.x<-.5){
    float u=uv.x-.5;
    float grain=texture(weatherField,vec2(uv.x*.41,normal.y+clock*.00081)).g;
    c.rgb+=.27;
    c.a*=exp(-16.*u*u)*smoothstep(.29,.79,grain)
        *smoothstep(.01,.33,uv.y)*(1.-smoothstep(.43,.99,uv.y))*dive.x;
    return c;
  }
  ${waveSample}
  // Foam follows the irregular wash on the ramp and then breaks along
  // each bank. The wet film extends beyond the crest and thins to zero.
  float rill=.21*sin(uv.x*1.31+uv.y*.54+clock*.053)+.65*(grain.x-.47)+.57*(wave.g-.65);
  float lip=normal.y-.52+rill;
  float rim=normal.z-abs(uv.x)+rill-.64;
  float reach=min(lip,.44*rim);
  float flood=smoothstep(-.09,.17,reach);
  float froth=1.-smoothstep(.025,.18+.41*wave.r,abs(reach));
  float lace=.5+.5*sin(16.*reach+19.*wave.g-clock*.071);
  float foam=saturate(froth*(.39+1.12*wave.r+.49*lace)+.34*smoothstep(.58,.91,wave.r));
  float wet=smoothstep(.0,.32,normal.y)*smoothstep(-1.48,-.08,rim);
  // Ripple distortion and Fresnel falloff leave the hull legible as
  // the view dips through the water. Grazing rays favour the sky.
  vec3 ray=normalize(view*vec3(1.,-1.,1.));
  float fresnel=sq(1.-abs(ray.y));
  // Approaching the surface from below, a grazing ray sees open sky
  // through the lip. The rippled line breaks up before the eye emerges.
  vec3 face=normalize(cross(dFdx(view),dFdy(view)));
  float angle=abs(dot(face,ray*vec3(1.,-1.,1.)));
  c.a*=mix(1.,smoothstep(.013,.137,angle+.041*rill),normal.x);
  ray.xy+=(wave.rg-vec2(.2,.67))*vec2(.25,.49)+(grain-.5)*.114;
  vec3 sky=environmentMap(ray);
  float sunlit=smoothstep(.73,.95,wave.g+.19*grain.r)*exp(-7.*sq(ray.x-lightDir.x));
  vec3 sea=mix(depths[circuit],blue,.25+.27*wave.g);
  c.rgb=mix(sea,sky,.08+.42*fresnel)+sun*(.65*sunlit+.17*wave.r);
  c.rgb+=blue*.13*wave.g;
  c.rgb=mix(c.rgb,vec3(.87,1.,1.),foam);
  float stain=mix(.16,.35,grain.y);
  float glass=.28+.27*fresnel+.33*smoothstep(5.,22.,view.z);
  c.a*=wet*mix(stain,max(.84*foam,glass),max(flood,froth));
  c.a*=.26+.74*smoothstep(1.1,9.4,view.z);
  return c;
}
// @endglsl
`
export const submergeMaterial = `
// @glsl
${shaderPalette('blooms', reefs, 5)}
vec4 diveSurface(int m,vec4 c) {
  vec3 blue=shallows[circuit];
  if(m==-65){
    float u=abs(uv.x-.5), v=uv.y;
    float vein=exp(-21.*u)+.25*sq(cos(37.*v-8.*u));
    float pearl=smoothstep(.67,.99,v);
    c.rgb*=.31+.65*v+.16*vein+.24*smoothstep(.33,.51,u);
    c.rgb+=.26*pearl+.11*vein;
    return c;
  }
  ${waveSample}
  vec4 stone=texture(weatherField,uv*.103);
  float relief=stone.r;
  float depthFade=smoothstep(0.,8.,normal.y);
  float sparkle=wave.g-.64+.49*wave.r;
  float light=.51+.44*relief+.51*grain.g+.48*sparkle;
  vec3 toe=depths[circuit]*.53+blue*(.07+.18*relief);
  if(m==-63){
    float ripple=tile(4,uv*vec2(.121,.087)+.15*grain).g-.53;
    float grainFine=tile(0,uv*.39).r-.38;
    float x=abs(uv.x);
    float path=abs(x-6.96-.29*sin(.76*uv.y)-.33*sin(.25*uv.y));
    float glow=exp(-3.1*path);
    float lights=exp(-4.4*sq(sin(.43*uv.y+.45*x)));
    float pebble=(1.-smoothstep(.07,.19,stone.b))*smoothstep(.36,.87,stone.a);
    c.rgb*=light*.72+2.17*ripple+grainFine-.29*pebble;
    // The grains gather first in the quieter water by each shoulder.
    c.a*=smoothstep(.018,.4,normal.x*(.84+.34*relief+.28*smoothstep(3.,8.,x)));
    float wash=smoothstep(2.8,7.91,x+(8.-x)*.82*(relief-.5));
    c.rgb=mix(c.rgb,toe,wash);
    c.rgb+=blue*(.11*sparkle+.13*glow)+vec3(.79,.99,1.)*(glow*lights);
  }else{
    vec2 rock=tile(8,uv*.073+relief*.19).rg;
    float n=rock.x+relief*.63;
    float seam=sin(11.*n+uv.y*.42);
    c.rgb*=n*(.59+.24*depthFade)*light;
    if(circuit==1)c.rgb*=.91+.18*seam;
    if(circuit==2)c.rgb+=tile(5,uv*.068+relief*.12)*.31;
    if(circuit==3)c.rgb+=blue*rock.x*rock.x*.32;
    if(circuit==4)c.rgb+=blooms[circuit]*smoothstep(.92,.99,seam)*relief*.61;
    if(circuit==5)c.rgb+=tile(6,uv*.169)*.28;
    c.rgb*=.81+.21*smoothstep(.42,.76,relief);
    if(normal.z<0.)c.rgb*=-normal.z;
    c.rgb=mix(toe,c.rgb,smoothstep(8.,12.,abs(uv.x)));
  }
  c.rgb*=.68+.32*sunlight(view);
  c.rgb+=blue*(.084*depthFade+.31*sparkle);
  if(m==-64)c.a*=smoothstep(0.,.14,normal.x);
  if(m==-64 && dive.x<1.){
    float seam=normal.y+.74*(relief-.5)+.51*(grain.y-.5);
    vec3 sand=tile(circuit==1?4:circuit==2||circuit==4?7:circuit==3?8:6,uv*.13);
    vec3 dry=circuit==2?sand*vec3(.52,.47,.86):circuit==3?.73*sand+.29:
        circuit==4?sand*vec3(.71,.47,.56):sand;
    vec3 bank=vec3(.94,.79,.57)*(.61+.57*relief);
    if(circuit==2||circuit==3||circuit==4)bank=mix(bank,blue,.51);
    dry=mix(dry,bank,smoothstep(-3.8,-.65,seam)*smoothstep(.0,.086,normal.x));
    dry*=1.-.33*smoothstep(-.69,.06,seam);
    float shore=max(1.-smoothstep(-.13,1.12,seam),1.-smoothstep(.02,.31,normal.x));
    c.rgb=mix(c.rgb,dry*(.81+.33*relief),shore*(1.-dive.x));
  }
  c.rgb=mix(c.rgb,haze,(1.-dive.x)*smoothstep(64.,293.,view.z));
  return c;
}
// @endglsl
`
