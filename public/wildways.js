import { mod, sides, tau } from './math.js'
import { spar } from './mesh.js'
import { insect } from './insects.js'
import { instance } from './instance.js'
import { gateSpacing, gridApproach, viewBounds } from './environment.js'
import { occupied, runs, surface, sweep } from './monuments.js'
import { sections, glow, spire, wave } from './expansion.js'

const original = [...runs, ...sections]
const tours = [
  [reef, regatta, avenue(beacon)],
  [sunCourt, oasis, avenue(obelisk)],
  [orbital, clock, avenue(equalizer)],
  [palace, gallery, avenue(spires)],
  [forge, foundry, avenue(mill)],
  [blossoms, bower, avenue(bellflower)],
]
const landmarkKey = Symbol('landmarks')
const order = [0, 1, 2, 0, 2, 1]

// The opening landmark ends before even the first possible jump. Leave
// a window between the last building and each checkpoint gantry.
function survey({ id, length }) {
  const route = []
  const spacing = gateSpacing / 2, opening = 57
  // The last station shares the straight with the grid crane. Reserve
  // its full camera arm once, so the view never has to hide a building.
  const finish = length + viewBounds(-gridApproach).start
  for (let i = 0; i * spacing < length; i++) {
    const d = i * spacing + opening + (i * 13) % 23
    const offset = d % gateSpacing
    const len = i ? Math.min(68 + (i * 7) % 19, gateSpacing - 16 - offset) : 64
    if (d + len > length - 12) continue
    // Reverse the order of the two lighter stretches on alternate runs.
    const build = tours[id][order[i % order.length]]
    // Slide back towards the preceding stand before shortening the run.
    const end = Math.min(d + len, finish)
    const start = Math.max(d - offset + opening, end - len)
    route.push([start, end - start, build === regatta ? 18 : 43, build])
  }
  return route
}

// Stagger the roadside sculptures on the long approaches instead of
// putting a building across the road at every bend.
function avenue(place) {
  return (scene, z, len, visible) => {
    const phase = wave(scene, z)
    for (let i = 0; i < 5; i++) {
      const s = (phase + i) % 2 ? 1 : -1
      const d = z + 10 + (len - 20) * i / 4
      if (visible(d + 7)) place(scene, s, d, i, phase)
    }
  }
}

// Neither camera needs to test the footprints of every tree on every
// frame. Share the surviving sites and clearances with the planting pass.
export function landmarks(track, layout) {
  return instance(layout, landmarkKey, reserve, track)
}
function reserve(layout, track) {
  const { id } = track
  const alternate = track.circuit > id
  const route = alternate ? survey(track) : original[id]
  const clear = site => !occupied(id, site, route)
  const sites = layout.sites.filter(site => (alternate && site.height < 4) || clear(site))
  return { route, sites, clear }
}

const { sin, cos, PI } = Math
const gold = 0xffba2e, cream = 0xfff4cf, teal = 0x0a9fa2, ice = 0x71ffff
const pearl = [[0, 0], [.7, .14], [.94, .32], [1, .5], [.94, .68], [.7, .86], [0, 1]]

// A rigid frame at the foot of a sculpture. The shore bends and tilts
// with the road while sails stay upright on the water.
function local({ pt }, x, y, d) {
  const [a, b, c] = pt(x, y, d), right = pt(x + 1, y, d)
  const u = right[0] - a, v = right[2] - c
  return (dx, dy, dz = 0) => [a + dx * u - dz * v, b + dy, c + dx * v + dz * u]
}

// Bundles of antler coral branch from the same thick trunk.
function coral(scene, x, d, scale, color, lean) {
  const { quad } = scene
  const pos = local(scene, x, -2, d)
  const point = (u, h, v) => pos(scale * u, scale * h, scale * v)
  function arm(u, y, v, a, b, c, r, w) {
    let low, high, last
    for (let i = 0; i <= 5; i++) {
      const angle = i * tau / 5, dx = cos(angle), dz = sin(angle)
      const l = point(u + r * dx, y, v + r * dz)
      const h = point(a + w * dx, b, c + w * dz)
      const normal = [dx, .38, dz]
      if (i) quad(low, l, h, high, color, -16, undefined, 1, last, normal, normal, last)
      low = l
      high = h
      last = normal
    }
  }
  const sway = lean * 2
  arm(0, 0, 0, 0, 7, 0, 2.5, 1.39)
  arm(0, 7, 0, sway, 14, 0, 1.39, 1.02)
  for (let k = -2; k <= 2; k++) {
    const h = 14 - 3.6 * Math.abs(k)
    const a = (h - 7) * sway / 7
    const u = a + k * 3.5, v = sin(4 * k + x) * 2.8
    const tip = h + 7 + 1.8 * sin(k * 2 + d)
    arm(a, h - 1, 0, u, h + 2, v, 1.06, .87)
    arm(u, h + 2, v, u + lean, tip, v, .87, .51)
    const cap = (dx, y, z, r) => {
      arm(dx, y, z, dx, y + .52, z, r, 0)
      scene.billboard(point(dx, y, z - r), scale * r * 1.9, scale * r * 1.9, undefined, 0xffc16f, 1, -4)
      scene.billboard(point(dx, y, z - r), 3.2 * scale, 3.2 * scale, undefined, 0xffd487, .73, -9)
    }
    cap(u + lean, tip, v, .51)
    if (scene.compact && k % 2) continue
    const l = k > 0 ? -2.2 : 2.2
    arm(u, h + 2, v, u + l, h + 3, v - 1, .64, .53)
    arm(u + l, h + 3, v - 1, u + l, h + 5, v - 1, .53, .39)
    cap(u + l, h + 5, v - 1, .39)
  }
}

function reef(scene, z, len, visible) {
  const { t, pt, billboard, quad } = scene
  const phase = wave(scene, z)
  for (const s of sides) {
    const d = z + len * (.54 + .07 * s)
    if (!visible(d + 6)) continue
    const height = 1.14 + .23 * sin(phase + s)
    coral(scene, 21.6 * s, d, height, s > 0 ? 0xff5574 : 0xff7047, -s)
    coral(scene, 14.7 * s, d + 14, .54, 0xffac24, -s)
    const x = 18.5 * s, b = d - 12
    if (mod(z, scene.length) > 150 && s * cos(phase) < -.57) continue
    // A scalloped fan frames a pearl half buried in the cupped shell.
    const shell = (i, r) => {
      const a = i * .139, k = r * (i % 2 ? 8.1 : 8.6)
      return pt(x + k * sin(a), 1.35 + k * cos(a), b + r * (1.7 - i * i * .028 + (i % 2) * .67))
    }
    for (let i = -8; i < 8; i++) {
      quad(shell(i, 0), shell(i, .92), shell(i + 1, .92), shell(i + 1, 0), 0xff9cbe, -34)
      quad(shell(i, .92), shell(i, 1), shell(i + 1, 1), shell(i + 1, .92), cream)
    }
    spire(scene, x, -2.6, b, 4.7, 5, pearl, 9, 0xfa7293, -34)
    spire(scene, x, 1.6, b - 1, 2.37, 4.75, pearl, 14, 0xfffaff, -34)
    glow(scene, x, 4.9, b - 3.7, 8, ice)
    for (let j = 0; j < 16; j++) {
      const f = mod(.0029 * t + j * .38 + s * .6, 1)
      const p = pt(s * (12.1 + 3 * sin(f * 7 + j)), 2 + f * 13, b - 4 + sin(j) * 4)
      const r = .52 + .58 * (1 + cos(13 * j))
      billboard(p, r, r, undefined, 0xfffff4, .8 * sin(f * PI), -8)
    }
  }
}

function regatta(scene, z, len, visible) {
  const { t, billboard, pt, quad, sea } = scene
  const phase = wave(scene, z)
  for (let i = 0; i < 4; i++) {
    const d = z + 10 + (len - 22) * i / 3
    if (!visible(d + 9)) continue
    const s = i % 2 ? 1 : -1
    const x = (50.6 + 1.65 * sin(i + phase)) * s
    const origin = local(scene, x, sea - pt(x, 0, d)[1], d)
    const size = 1 + .22 * sin(i * 5 + phase)
    const rock = .054 * sin(t * .032 + i + d)
    const canvas = [0xff3458, 0x08d8c6, 0xffa014, 0xe03685][i]
    const pos = (u, h, v = 0) =>
      origin((u + h * rock) * size, (h - u * rock) * size + .18 * cos(t * .058 + i), v * size)
    for (const k of sides) {
      quad(pos(-10, 3), pos(0, 2.7, 2 * k), pos(0, -.9, k), pos(-6, -.7), 0x00669e, -34)
      quad(pos(10, 3.7), pos(0, 2.7, 2 * k), pos(0, -.9, k), pos(6, -.7), 0x00669e, -34)
      quad(pos(10 * k, k > 0 ? 3.7 : 3), pos(0, 2.7, -2), pos(0, 2.2, -1.98), pos(9.2 * k, k > 0 ? 3 : 2.4), cream)
      // The foot, leech and head of each triangular sail stay taut.
      const sail = (u, v) => pos(k * (.18 + 8.39 * u * (1 - v)),
        3.4 + v * (21 + k * 3) + u * (1 - v) * (1.36 + k),
        -sin(PI * u) * (1 - v) * (2.2 + .53 * sin(t * .048 + i + v * 5)))
      for (let j = 0; j < 7; j++) for (let m = 0; m < 4; m++) {
        const a = j / 7, b = (j + 1) / 7
        const l = m / 4, r = l + .25
        quad(sail(l, a), sail(r, a), sail(r, b), sail(l, b), j === 3 || (j < 2) === (k < 0) ? canvas : cream, -35)
      }
    }
    // Close the hull on the centre thwart, directly through the mast step.
    quad(pos(0, 2.7, -2), pos(-10, 3), pos(0, 2.7, 2), pos(10, 3.7), 0xffbc74, -33)
    spar(quad, scene.vectors, pos(0, 1), pos(0, 28), pos(1, 1), .26 * size, 0x522b56, cream, 6)
    const tip = pos(5, 27.4 + .5 * sin(t * .071 + d), 1)
    quad(pos(0, 28), pos(0, 26), tip, tip, canvas)
    for (let j = -4; j <= 4; j++) billboard(origin(2 * j, 0, -2.1), 5, .62, undefined, cream, .7, -4)
  }
}

function beacon(scene, s, d, i, phase) {
  const x = 19 * s
  if (i !== 2) return palm(scene, x, d, 13 + 2 * cos(phase + i))
  const white = 0xfff2d5, scarlet = 0xfc3844
  const cone = [[1, 0], [.66, 1], [0, 1]]
  spire(scene, x, -4, d, 5.1, 27, cone, 12, white, -34)
  for (let j = 0; j < 3; j++)
    spire(scene, x, 4 + j * 7, d, 4.65 - .45 * j, 3.55, [[1, 0], [.96, 1]], 12, scarlet, -34)
  spire(scene, x, 22, d, 4.5, 2, cone, 12, scarlet, -34)
  spire(scene, x, 24, d, 2.97, 3.8, [[1, 0], [1, 1]], 12, amber, -1)
  spire(scene, x, 27.8, d, 3.8, 4, point, 12, scarlet, -34)
  for (const k of sides) scene.beam(x + k * 2.2, 23, x + k * 2.2, 28, d - 2.2, .44, 4.4, lapis, -34)
  for (let j = 0; j < 3; j++) {
    const b = d - 5.3 + j * .51, y = 5.9 + j * 7
    rim(scene, x, y, b, 1.4, .32, .89, cream, 12)
    rim(scene, x, y, b + .08, 1.13, 1.13, 0, lapis, 12)
  }
  const turn = scene.t * .034
  glow(scene, x + 2.96 * sin(turn), 26, d - 3.15 * cos(turn), 19, cream, .96)
}

// The sun court, clock station and forge share a machined rim. Faces
// connect to the lip so the relief stays visible from an oblique angle.
function rim({ plane, quad }, x, y, z, r, width, depth, color, n = 24, m = -34) {
  const front = plane(z), rear = depth && plane(z + depth)
  const radius = r - width
  const center = !radius && front(x, y), hub = !radius && depth && rear(x, y)
  sweep(n, true, (v, u) => ({
    edge: front(x + u * r, y + v * r), hole: center || front(x + u * radius, y + v * radius),
    back: depth && rear(x + u * r, y + v * r),
    inner: depth && (hub || rear(x + u * radius, y + v * radius)),
  }), (a, b) => {
    quad(a.edge, b.edge, b.hole, a.hole, color, m)
    if (depth) {
      quad(b.back, a.back, a.inner, b.inner, color, m)
      quad(a.edge, b.edge, b.back, a.back, color, m)
      if (radius) quad(a.hole, b.hole, b.inner, a.inner, color, m)
    }
  })
}

const amber = 0xffdc77, sandstone = 0xffb65f, lapis = 0x106c8e
function pyramid({ quad }, pos, r, h) {
  const peak = (i, k) => {
    const angle = i * PI / 2 + .41
    return pos(r * sin(angle) * (1 - k), h * k, r * cos(angle) * (1 - k))
  }
  const bands = [0, .32, .36, .73, .751, .82, 1]
  for (let i = 0; i < 4; i++) for (let j = 1; j < bands.length; j++) {
    const a = bands[j - 1], b = bands[j]
    const color = j === 6 ? amber : j === 4 ? teal : j === 2 ? lapis : sandstone
    quad(peak(i, a), peak(i + 1, a), peak(i + 1, b), peak(i, b), color,
      j === 6 ? -1 : -31, [0, a * h, (1 - a) * r, b * h, 0, (1 - b) * r])
  }
}
function palm(scene, x, z, h) {
  const { beam, quad, pt, t } = scene
  const top = x - Math.sign(x) * 2.7
  beam(x, -3, x - .55, h * .53, z, 1.15, 1.1, 0x8d4824, -33)
  beam(x - .55, h * .52, top, h, z, .85, .98, 0xb65a22, -33)
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4 + x, lift = 1.7 + sin(i * 3.1 + z)
    const branch = (k, w) => {
      const reach = k * (6.4 - .58 * lift)
      const y = h + 3.8 * lift * k * (1 - k) - k * (3.8 - lift) + .6 * k * sin(.04 * t + i)
      return pt(top + cos(a) * reach - w * sin(a), y - .41 * Math.abs(w), z + .5 + sin(a) * reach + w * cos(a))
    }
    for (const s of sides) {
      const c = [0x42b553, 0x8ac728, 0x01996c][i % 3]
      const mid = branch(.54, .97 * s)
      quad(branch(0, 0), branch(.32, .68 * s), mid, branch(.54, 0), c, -34)
      quad(branch(.54, 0), mid, branch(.83, .58 * s), branch(1, 0), c, -34)
    }
  }
}

function sunCourt(scene, z, len, visible) {
  const { pt, quad, beam, t } = scene
  const d = z + 21
  if (!visible(d + 8)) return
  const front = scene.plane(d), back = scene.plane(d + 7)
  const phase = wave(scene, z)
  for (const s of sides) {
    const x = 16 * s
    const h = 21 + 2.5 * sin(phase)
    for (const row of [front, back])
      quad(row(x - 6, -4), row(x + 6, -4), row(x + 4.2, h), row(x - 4.2, h),
        sandstone, -31, [0, 0, 12, h])
    for (const k of sides) {
      const l = x + k * 6, r = x + k * 4.2
      quad(front(l, -4), back(l, -4), back(r, h), front(r, h),
        sandstone, -31, [0, 0, 7, h])
      beam(x + k * 4, 0, x + k * 2.5, h, d - .14, .58, 0, lapis)
      beam(x, h - 3, x + k * 2.64, h - 5, d - .27, .67, 0, cream, -1)
    }
    beam(x, 1, x, h - 3, d - .18, 2.4, 0, lapis, -34)
    beam(x - 5.9, 2.3, x + 5.9, 2.3, d - .27, .52, .41, amber, -34)
    for (let j = 3; j < h - 4; j += 2.4)
      for (const k of sides) beam(x, j + k, x + .8, j, d - .26, .28, 0, gold, -1)
    for (const [y, width, height, color] of [[h - 1, 9.6, 1, lapis], [h, 11, 1.1, gold], [h + 1, 12, .9, sandstone]])
      beam(x - width / 2, y, x + width / 2, y, d - .7, height, 8.4, color)
    pyramid(scene, local(scene, s * 31, -6, d + 19), 16, 43 + 8 * sin(phase + s))
    palm(scene, s * 20, d - 8, 12.4)
  }
  beam(-14, 13, 14, 13, d + 1, 5, 5, sandstone)
  beam(-14, 13, 14, 13, d + .79, 3.3, .4, lapis)
  beam(-14, 16, 14, 16, d + .5, 1, 6, gold)
  rim(scene, 0, 14, d - .82, 3.9, 1, 1.8, teal)
  rim(scene, 0, 14, d - .86, 3.53, .31, 0, amber, 24, -1)
  const ray = (i, r) => {
    const a = t * .009 + i * PI / 8
    return pt(r * cos(a), 14 + r * sin(a), d - .97)
  }
  for (let i = 0; i < 16; i++) {
    const tip = ray(i + .5, i % 2 ? 5.5 : 4.78)
    quad(ray(i, 3.68), ray(i + 1, 3.68), tip, tip, gold, -34)
  }
  spire(scene, 0, 11, d - .75, 2.96, 6, pearl, 14, 0xff9513, -34)
  glow(scene, 0, 14, d - 4, 14, amber, .9)
}

function oasis(scene, z, len, visible) {
  const phase = wave(scene, z)
  for (const s of sides) {
    const d = z + len * .49
    if (!visible(d + 17)) continue
    pyramid(scene, local(scene, 35 * s, -7, d), 19, 25 + 6 * sin(phase + s))
    for (let i = -1; i <= 1; i++) {
      const k = cos(phase + 4 * i + s)
      palm(scene, s * (21 + k * 2), d + i * 18 + s * 3, 14 + 4 * k)
    }
  }
}

function obelisk(scene, s, d, i, phase) {
  const { t, beam, quad, pt } = scene
  const x = s * 16, h = 16 + 5 * cos(i * 2.4 + phase)
  beam(x, -3, x, h, d, 5.6, 5.6, sandstone)
  beam(x, .5, x, h, d - .2, 2.8, .41, lapis, -34)
  rim(scene, x, h - 4, d - .34, 1.08, .28, 0, amber, 12, -1)
  for (const k of sides) {
    beam(x + .61 * k, 1, x + .61 * k, h - 7, d - .28, .19, 0, gold, -1)
    beam(x, h - 5, x + .61 * k, h - 7, d - .28, .19, 0, gold, -1)
  }
  for (const y of [h - 1.5, h])
    beam(x - 3.5, y, x + 3.5, y, d - .54, .66, 6.68, amber, -34)
  pyramid(scene, local(scene, x, h, d + 2.8), 4.26, 5)
  // The heavy border flutters less than the tail of the silk.
  const silk = (u, v) => pt(x + s * (1.89 + u * 13), h - .74 - v * (3.5 - u)
    + .9 * u * sin(t * .054 - u * 8 + i), d + .9 + 1.1 * u * cos(t * .068 - u * 9))
  for (let k = 0; k < 8; k++) {
    const a = k / 8, b = (k + 1) / 8
    quad(silk(a, 0), silk(b, 0), silk(b, 1), silk(a, 1), k === 6 ? gold : teal, -35)
  }
}

const plum = 0x26104f, violet = 0x7331c8, lilac = 0xca76ff, neon = 0xffae1e

// The elevated loop and the articulated train sample the same centreline.
// A carriage spans three chords, keeping the skirts against the guideway
// on the tight return curve. A second train passes on the opposite side.
function orbital(scene, z, len, visible) {
  if (!visible(z + len - 4)) return
  const { pt, quad, beam, t, billboard } = scene
  const phase = wave(scene, z), b = z + len / 2
  const radius = len * .37
  const angle = .013 * t + phase
  const point = (a, w, y) => pt((22 + w) * sin(a), 13 + y + 2.7 * cos(a), b - (radius + w) * cos(a))
  const panel = (a, c, w, y, r, h, color, m = -34) =>
    quad(point(a, w, y), point(c, w, y), point(c, r, h), point(a, r, h), color, m)
  const n = scene.compact ? 28 : 36
  for (let i = 0; i < n; i++) {
    const a = i * tau / n, c = a + tau / n
    panel(a, c, -2.45, -1, 2.45, -1, plum)
    panel(a, c, -2.45, .16, 2.45, .16, violet)
    for (const s of sides) {
      panel(a, c, s * 2.45, -1, s * 2.45, .16, plum)
      panel(a, c, s * 2.48, -.29, s * 2.48, .09, s > 0 ? neon : lilac, -1)
      panel(a, c, s * 1.8, -1.03, s * 1.16, -1.03, i % 3 ? violet : neon, -1)
    }
    if (i % 3 === 0) billboard(point(a, 2.67, 0), 9, 4, undefined, neon, .77, -9)
  }
  for (const k of [-3, -2, -1, 1, 2, 3]) {
    const a = k * PI / 4
    const x = 22 * sin(a), d = b - radius * cos(a) - 1.3, h = 12.2 + 2.7 * cos(a)
    beam(x, -4, x, h, d, 2.6, 2.6, plum, -34)
    beam(x, .2, x, h - .1, d - .03, .49, 0, lilac, -1)
    for (const s of sides) beam(x, h - 4, x + 2.6 * s, h + .2, d + .22, 1.37, 2, violet, -34)
  }
  for (let train = 0; train < 2; train++) {
    const head = angle + train * PI, paint = train ? lilac : amber
    const nose = head + .15
    for (let j = 0; j < 4; j++) {
      const end = head - .52 * j
      for (let k = 0; k < 3; k++) {
        const a = end - .16 * k, c = a - .16
        panel(a, c, -1.9, 4.4, 1.9, 4.4, paint)
        for (const s of sides) {
          const w = 1.9 * s
          panel(a, c, w, .19, w, 1.39, violet)
          panel(a, c, w, 1.39, w, 3.72, plum)
          panel(a, c, w, 3.72, w, 4.4, paint)
          panel(a - .018, c + .018, w * 1.01, 1.86, w * 1.01, 3.39, paint, -1)
          panel(a, c, w * 1.01, .36, w * 1.01, .78, ice, -1)
        }
      }
      for (const a of [end, end - .48])
        quad(point(a, -1.9, .2), point(a, 1.9, .2), point(a, 1.9, 4.4), point(a, -1.9, 4.4), plum, -34)
    }
    for (const s of sides) {
      const u = 1.9 * s
      quad(point(head, u, 4.4), point(nose, u, 1.65), point(nose, u, .22), point(head, u, .22), paint, -34)
      billboard(point(nose + .012, u * .72, 1.12), 1.1, .5, undefined, cream, 1, -4)
      billboard(point(nose + .024, u * .72, 1.12), 9, 5, undefined, amber, .98, -9)
    }
    quad(point(head, -1.9, 4.4), point(head, 1.9, 4.4), point(nose, 1.9, 1.65), point(nose, -1.9, 1.65), plum, -34)
    quad(point(nose, -1.9, .22), point(nose, 1.9, .22), point(nose, 1.9, 1.65), point(nose, -1.9, 1.65), paint)
  }
}

function clock(scene, z, len, visible) {
  const { t, beam } = scene
  const d = z + len * .48
  if (!visible(d + 14)) return
  for (const s of sides) {
    const x = s * 16
    beam(x, -3, x, 25, d, 10.6, 10, plum, -34)
    beam(x, 24, x, 30, d + 1, 7, 7, violet, -34)
    beam(x, 29, x, 35, d + 3, 2, 2, amber, -1)
    for (let k = -2; k <= 2; k++) {
      beam(x + k * 1.8, .1, x + k * 1.8, 24.1 - Math.abs(k) * 2, d - .13, .78, .28, violet, -34)
      beam(x + k * 1.8, .1, x + k * 1.8, 24.1 - Math.abs(k) * 2, d - .17, .35, 0, k ? lilac : amber, -1)
    }
    for (let k = 0; k < 3; k++) {
      beam(11 * s, 8.4 + k * 2, 3.5 * s, 12.5 + k * 2, d + 1, 1.83, 6, plum, -34)
      beam(11 * s, 8.4 + k * 2, 3.5 * s, 12.5 + k * 2, d + .9, .54, 0, k === 1 ? lilac : gold, -1)
    }
  }
  beam(-5, 15, 5, 15, d, 9.4, 6, plum, -34)
  rim(scene, 0, 15, d - .7, 6.6, 1.42, 2, violet)
  rim(scene, 0, 15, d - .77, 6.13, .32, 0, amber, 32, -1)
  rim(scene, 0, 15, d - .3, 5.38, 5.38, 0, plum)
  for (let i = 0; i < 12; i++) {
    const a = i * tau / 12, u = sin(a), v = cos(a)
    beam(u * 4.2, 15 + v * 4.2, u * 5, 15 + v * 5, d - .38, i % 3 ? .28 : .58, 0, amber, -1)
  }
  for (const [a, r] of [[t * .006, 4.1], [t * .0005 + 2.4, 3]])
    beam(0, 15, r * sin(a), 15 + r * cos(a), d - .6, .39, .15, cream, -1)
  glow(scene, 0, 15, d - 1, 6, amber)
}

function equalizer(scene, s, d, i, phase) {
  const { beam, t } = scene
  const x = 19 * s, h = 26 + 8 * sin(phase + i)
  beam(x, -3, x, h, d, 10, 8, plum, -34)
  for (let j = -2; j <= 2; j++) {
    const u = x + j * 1.88, light = j % 2 ? neon : lilac
    const level = 3 + (h - 4) * (.54 + .42 * sin(.043 * t + phase + i + .91 * j))
    beam(u, .2, u, level, d - .08, 1.25, 0, light, -1)
    glow(scene, u, level, d - .17, 7, light)
  }
  for (let y = 1; y < h; y += 1.46) beam(x - 5, y, x + 5, y, d - .23, .32, .19, plum, -34)
}

const jade = 0x1ccbbd, frost = 0x8ee9ff
const tower = [[1, 0], [.88, .27], [.72, .82], [.89, .88], [.89, 1], [0, 1]]
const point = [[1, 0], [.61, .45], [0, 1]]

function steeple(scene, x, d, r, h) {
  const { beam } = scene
  spire(scene, x, -6, d, r, 6 + h, tower, 8, jade, -41)
  spire(scene, x, h - .42, d, r, 3.3 * r, point, 8, frost, -41)
  const b = d - .94 * r
  beam(x - .81 * r, 1.9, x + .81 * r, 1.9, b - .29, 1.28, r * 1.86, cream, -34)
  beam(x - .62 * r, h - 3.14 * r, x + .62 * r, h - 3.14 * r, b - .27, .44, .9 * r, ice, -34)
  for (let k = -1; k <= 1; k++) {
    const a = x + k * r * .32
    const y = h - r * (1.51 + .46 * Math.abs(k))
    beam(a, h - 3.2 * r, a, y, b, .26 * r, r * .84, 0x055491, -34)
    beam(a, h - 3 * r, a, y, b - .06, .11 * r, 0, ice, -1)
    for (const s of sides) beam(a + s * r * .13, y, a, y + .34 * r, b - .1, .22, r * .82, cream, -1)
  }
  for (const k of [0, -1.4])
    beam(x - r * .82, h + k, x + r * .82, h + k, b - .16, .48, r * 1.8, cream, -34)
  glow(scene, x, h + 3.3 * r, d, 7, ice)
}

// Forked ice tracery holds a luminous snowflake in a recessed rose window.
function palace(scene, z, len, visible) {
  const d = z + 22
  if (!visible(d + 21)) return
  const { t, beam } = scene
  const phase = wave(scene, z)
  for (const s of sides) {
    steeple(scene, 16 * s, d + 4, 5.5, 23 + sin(phase) * 3)
    steeple(scene, 25 * s, d + 13, 6.2, 30 + 5 * sin(phase + s))
    steeple(scene, 34 * s, d + 18, 4, 17)
    for (const k of [0, 2]) {
      beam(14 * s, 7 + k, 0, 17 + k, d, 1.78, 6, jade, -34)
      beam(14 * s, 7 + k, 0, 17 + k, d - .06, .4, .14, k ? cream : ice, -1)
    }
    beam(14 * s, 20, 0, 25, d + .3, 3.4, 6, frost, -34)
    for (let j = 1; j <= 4; j++) {
      const y = 26 - j * .95
      spire(scene, s * j * 2.52, y - 1.2, d + 2.1, 1.36, 5 + (4 - j) * 2, point, 6, jade, -41)
    }
  }
  const y = 21.6
  rim(scene, 0, y, d - 1, 7.23, 1.23, 2.3, frost)
  rim(scene, 0, y, d - 1.16, 6.9, .42, 0, amber, 24, -1)
  rim(scene, 0, y, d - .79, 6.1, 6.1, 0, 0x0953aa)
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3 + .005 * t, u = sin(a), v = cos(a)
    beam(0, y, 6 * u, y + 6 * v, d - 1.29, .54, .32, ice, -1)
    for (const s of sides) beam(3.1 * u, y + 3.1 * v,
      4.3 * u + s * v * 1.5, y + 4.3 * v - s * u * 1.5, d - 1.29, .45, .32, ice, -1)
  }
  glow(scene, 0, y, d - 2, 18, ice)
}

function gallery(scene, z, len, visible) {
  const { beam, t } = scene
  const phase = wave(scene, z)
  const width = (len - 20) / 3
  for (let i = 0; i < 4; i++) {
    const d = z + 10 + width * i
    if (!visible(d + 7)) continue
    for (const s of sides) {
      const h = 25 + 9 * sin(i * 3.7 + s + phase)
      spire(scene, s * 17, -5, d, 5.9, h + 5, point, 6, i % 2 ? frost : jade, -41, s * 3)
      spire(scene, s * 24, -5, d, 4.6, 33 - h * .37, point, 6, frost, -41, s * 7)
      beam(s * 17, 5.48, 0, 18.4, d, 2.62, 2.8, jade, -34)
      beam(s * 17, 5.48, 0, 18.4, d - .08, .39, .43, ice, -1)
      for (let k = 0; k < 4; k++) {
        const x = (1.6 + 2.74 * k) * s, b = 18.4 - Math.abs(x) * .76
        spire(scene, x, b, d + 1, 1.13, -4.1 + k * .52, point, 5, frost, -41)
        glow(scene, x, b - 4.1 + k * .52, d + .15, 6, ice, .56 + .3 * sin(t * .052 - i - k))
      }
    }
  }
}

function spires(scene, s, d, i, phase) {
  const h = 21 + 4 * cos(i * 3.9 + phase)
  steeple(scene, s * 19, d, 4.8, h)
  for (const k of sides)
    spire(scene, 14 * s, -3, d + k * 4, 2.7, h * .74, point, 5, frost, -41, -2 * s)
  glow(scene, s * 18, h - 7, d - 5, 11, ice, .6 + .32 * sin(scene.t * .047 + i))
}

const iron = 0x3d344d, brass = 0xee8026, hot = 0xff4b0e
function gear(scene, x, y, d, turn) {
  const { pt, quad, beam } = scene
  rim(scene, x, y, d, 7, 1.58, 1.52, brass, 32)
  rim(scene, x, y, d - .06, 6.46, .52, 0, hot, 32, -1)
  rim(scene, x, y, d - .32, 1.96, 1.96, 2.6, brass, 12)
  rim(scene, x, y, d - .4, 1.24, .41, 0, amber, 12, -1)
  for (let i = 0; i < 16; i++) {
    const a = i * PI / 8 + turn, u = cos(a), v = sin(a)
    const tooth = (r, s, z = 0) => pt(x + r * u - s * v, y + r * v + s * u, d + z)
    const l = tooth(6.93, -.75), r = tooth(6.93, .75)
    const b = tooth(8.02, -.53), c = tooth(8.02, .53)
    const B = tooth(8.02, -.53, 1.52), C = tooth(8.02, .53, 1.52)
    const L = tooth(6.93, -.75, 1.52), R = tooth(6.93, .75, 1.52)
    quad(l, r, c, b, brass, -34)
    quad(R, L, B, C, brass, -34)
    quad(b, c, C, B, brass, -34)
    quad(l, b, B, L, brass, -34)
    quad(r, c, C, R, brass, -34)
    if (i % 2) continue
    beam(x, y, x + 5.61 * u, y + 5.61 * v, d + .13, 1.22, 1.23, brass, -34)
    beam(x + 2 * u, y + 2 * v, x + 5.5 * u, y + 5.5 * v, d + .06, .32, 0, gold, -1)
  }
  glow(scene, x, y, d - 1, 9, hot)
}

// Drive both outer gears off the centre gear. A half-tooth offset
// keeps each pair engaged even while the race clock is stationary.
function forge(scene, z, len, visible) {
  const d = z + len * .4
  if (!visible(d + 15)) return
  const { beam, rail, pt, quad, t } = scene
  const angle = t * .014 + wave(scene, z)
  beam(-16, 17, 16, 17, d + 2, 3.54, 7, iron, -34)
  for (const s of sides) {
    const x = 15 * s, half = 4.5, start = d + 2, depth = 8
    beam(x, -3, x, 24, start, 2 * half, depth, iron, -34)
    // Project the vents along the flat pier. Following the curve of
    // the road between its ends can bury the paint inside the wall.
    const edge = x - s * (half + .03), plate = x - s * (half - .04)
    const a = pt(edge, 0, start), b = pt(edge, 0, start + depth)
    const at = (z, y) => {
      const k = .5 + z / depth
      return [a[0] + k * (b[0] - a[0]), y + a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2])]
    }
    const vent = (u, y, v, h, size, color, m = -34) =>
      quad(at(u, y), at(v, h), at(v, h + size), at(u, y + size), color, m, [0, 0, v - u, size])
    for (const k of sides) {
      const outer = k * 3.32
      vent(outer, 0, outer + .37 * k, 0, 17, brass)
      const tip = outer - k * .55
      for (let i = 0; i < 5; i++) {
        const y = 1.97 + i * 2.36
        vent(0, y, tip, y + .87, .53, hot, -1)
        vent(0, y - .23, tip, y + .64, .23, brass)
      }
    }
    for (const y of [0, 14]) rail(plate, y, start + .03, plate, y, start + depth - .03, -s * .37, .69, brass, -34)
    glow(scene, 10.26 * s, 5.7, d + 6, 12, hot, .51)
    surface(scene, d, 5, 6, (u, v) =>
      [x + (u - .5) * 4.8, 10.6 - 11 * v, 1.77 - v * v * 4.2], hot, -43)
    for (const y of [1.4, 7.5]) glow(scene, x, y, d - 3, 13, hot)
    beam(x - 3.5, 10.3, x + 3.5, 10.3, d + 1.49, .74, .86, brass, -34)
    for (const k of sides)
      beam(x + k * 3.62, 0, x + k * 3.62, 23.9, d + 1.93, .68, .12, hot, -1)
    for (let i = 0; i < 3; i++) {
      const a = x + 6.6 * s * i, h = 32 + 6 * sin(i + z)
      spire(scene, a, -4, d + 7, 3.65, h, tower, 8, iron, -42)
      beam(a - 3, h - 5, a + 3, h - 5, d + 3, .83, 7.5, brass, -34)
      glow(scene, a, h - 4, d + 3, 13, hot)
    }
    gear(scene, x, 17, d, -angle + PI / 16)
  }
  gear(scene, 0, 17, d, angle)
}

const bowl = [[.55, 0], [.9, .27], [1, 1], [.82, 1], [.79, .81], [0, .81]]
function foundry(scene, z, len, visible) {
  const { t, beam, pt, billboard } = scene
  const phase = wave(scene, z)
  for (const s of sides) {
    const x = 18 * s, d = z + len * (.54 + .16 * s)
    if (!visible(d + 10)) continue
    const h = 14 + 2.28 * sin(phase + t * .031 + s)
    beam(x + 8 * s, -5, x + 8 * s, 27, d, 4.4, 7, iron, -34)
    beam(x + 8 * s, 19, x, 26, d + .34, 2, 4, brass, -34)
    beam(x - 6 * s, 26, x + 12 * s, 26, d, 2.92, 5, iron, -34)
    for (const k of sides) beam(x + 4 * k, 26, x + 4 * k, h - 2, d + 2, .58, .75, brass, -34)
    spire(scene, x, h - 5, d + 2, 5, 6, bowl, 12, iron, -42)
    spire(scene, x, -4, d - 6, 6.8, 7, bowl, 12, iron, -42)
    spire(scene, x, 1.77, d - 6, 5.75, .41, pearl, 12, hot, -43)
    // The molten stream leaves the raised vessel and widens on impact.
    surface(scene, d, 8, 7, (u, v) => {
      const r = 1.02 + .2 * sin(v * 15 - .17 * t) + .52 * v * v
      return [x + r * cos(tau * u), h + .2 - (h - 1.66) * v, -1.78 - 5.3 * Math.sqrt(v) + r * sin(tau * u)]
    }, hot, -43)
    glow(scene, x, 4, d - 9, 19, hot, 1)
    glow(scene, x, h, d - 4, 12, hot)
    for (let i = 0; i < 32; i++) {
      const f = mod(t + i * 13, 54) / 54
      const p = pt(x + sin(5 * i) * f * 6, 2.3 + f * (1 - f) * (26 + 10 * cos(i)), d - 7 - 5 * f)
      billboard(p, .26, .86, undefined, amber, 1 - f, -4, .8 * sin(i * 5))
      billboard(p, 3, 3, undefined, hot, 1 - f, -9)
    }
  }
}

function mill(scene, s, d, i, phase) {
  const { t, beam, billboard, pt } = scene
  const x = s * 20
  if (i % 2) {
    beam(x, -3, x, 14, d, 4.5, 6, iron, -34)
    for (const k of sides) beam(x + k * 6, -1, x, 10, d + .2, 1.87, 4.4, brass, -34)
    gear(scene, x, 10, d - 1.93, phase + t * .021 * s)
    return
  }
  spire(scene, x, -4, d, 4, 23, tower, 8, iron, -42)
  for (const y of [5, 15, 18])
    spire(scene, x, y, d, 4, .81, [[1, 0], [1, 1]], 8, y === 18 ? gold : brass, -1)
  glow(scene, x, 19, d - 2, 15, hot)
  for (let k = 0; k < 12; k++) {
    const f = mod(t + k * 14 + phase, 168) / 168
    const r = 3.94 + 6.3 * f
    billboard(pt(x + s * f * 8, 19 + f * 22, d), r, r,
      undefined, f < .2 ? brass : 0x432039, .64 * (1 - f), -4)
  }
}

const lime = 0xcaff33, leaf = 0x33974a, violetBell = 0x963ff0, pink = 0xff62ad
const fireflySize = .36, swarmRadius = 5, swarmDrift = 3.2
function fireflies(scene, d, y, phase) {
  const { t, pt, billboard } = scene
  // Keep the lowest pass clear of the road and of the drivers' helmets.
  const bob = Math.min(1, (y - 2.8) / (3.63 + 1.36))
  for (let i = 0; i < (scene.compact ? 21 : 39); i++) {
    const k = phase + i * 2.4
    const a = k + .021 * t
    const x = 14 * sin(a * .57) + 3.5 * sin(k)
    const h = y + bob * (3.63 * sin(a * 1.41) + 1.36 * cos(a * .68))
    const z = d + swarmRadius * cos(k) + swarmDrift * sin(a * .75)
    const p = pt(x, h, z)
    if (p[2] < -fireflySize) continue
    const beat = .67 + .33 * cos(2 * a - k), r = .41 * beat
    const color = i % 4 ? lime : lilac
    // Keep the light attached to the same moving tail at every distance.
    const tail = insect(scene.quad, p, pt(x + 1, h, z), fireflySize,
      7.98 * cos(a * .57), bob * (5.1183 * cos(a * 1.41) - .9248 * sin(a * .68)),
      swarmDrift * .75 * cos(a * .75), sin(.93 * t + k), .14 * cos(a), color)
    billboard(tail, r, r, undefined, cream, .9, -4)
    billboard(tail, r * 10, r * 10, undefined, color, beat, -9)
  }
}

function frond({ quad, pt }, x, y, d, a, span, height) {
  const l = cos(a), r = sin(a)
  const p = (u, v) => pt(x + span * (u * l - v * r),
    y + u * height + span * (1.4 * u * (1 - u) - .54 * Math.abs(v)),
    d + span * (u * r + v * l))
  const mid = p(.54, 0), base = p(0, 0), tip = p(1, 0)
  for (const s of sides) {
    const edge = p(.5, s * .25)
    const color = s > 0 ? 0x469641 : 0x226745
    quad(base, p(.21, s * .15), edge, mid, color, -1)
    quad(mid, edge, p(.76, s * .19), tip, color, -1)
  }
}

function blossoms(scene, z, len, visible) {
  const { t, quad, beam, pt } = scene
  const phase = wave(scene, z)
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? -1 : 1, d = z + 12 + i * (len - 24) / 3
    if (!visible(d + 7)) continue
    const a = .026 * t + phase + i * 4
    const x = s * (18.6 + sin(phase + i)), h = 13.9 + 2.7 * cos(phase + i * 2)
    const u = x + 1.1 * sin(a)
    beam(x, -3, x + 1.3 * s, h * .58, d, 2.57, 2.27, leaf, -34)
    beam(x + 1.3 * s, h * .56, u, h, d, 1.8, 2, leaf, -34)
    for (let j = 0; j < 7; j++)
      frond(scene, x + s * .73, 2 + (j % 2) * 2.3, d + .7, j * 2.4, 6.3, 3 + sin(a + j))
    // Two offset tiers of folding petals curl back from a glowing heart.
    const color = (i + Math.floor(phase / 4)) % 2 ? violetBell : pink
    const petals = scene.compact ? 8 : 14
    for (let j = 0; j < petals; j++) {
      const angle = j * tau / petals + .09 * sin(a)
      const r = (j % 2 ? .77 : 1) * (7.31 + .48 * sin(j * 3 + a))
      const petal = (v, w) => {
        const k = angle + w
        const curl = r * (.67 * sin(v * PI) - .96 * Math.abs(w) + .19 * (j % 2))
        return pt(u + v * r * cos(k), h + v * r * sin(k), d - curl + .4 * v * r * sin(k))
      }
      const mid = petal(.57, 0)
      for (const k of sides) {
        const edge = petal(.64, k * .28)
        quad(petal(0, 0), petal(.39, k * .24), edge, mid, j % 2 ? amber : color, -34)
        quad(mid, edge, petal(.89, k * .17), petal(1, 0), j % 2 ? pink : lilac)
      }
    }
    spire(scene, u, h - 2.6, d - 3.7, 2.82, 5.55, pearl, 9, gold, -1)
    glow(scene, u, h, d - 6.8, 13, amber, 1)
  }
  if (visible(z + len * .65, 167)) fireflies(scene, z + len * .49, 7, phase)
}

function bellflower(scene, s, d, i, phase) {
  const { t } = scene
  const h = 17 + 4 * cos(phase + i)
  const x = s * 20, u = s * 14.6 + .73 * sin(t * .042 + i)
  surface(scene, d, 8, 6, (a, v) => {
    const bend = v ** 4, r = 1.37 - .64 * v
    return [x + (u - x) * bend + r * cos(a * tau), -4 + (h + 6) * (v + .61 * v * (1 - v)),
      1 + r * sin(a * tau)]
  }, 0x356749, -1)
  for (let k = 0; k < 8; k++) {
    frond(scene, s * 18, h - .42, d + 1, k * 2.4, 6.7, 3.7 * sin(k))
    frond(scene, x, 1.7, d + 1, k * 2.4, 5.9, 4 + 1.08 * cos(k))
  }
  const shade = [[0, 0], [.46, .11], [.72, .39], [.76, .85], [1, 1], [.46, .79]]
  spire(scene, u, h + 2.1, d + 1, 3.8, -6.92, shade, 12, i % 2 ? pink : lilac, -34)
  spire(scene, u, h - 6.7, d + 1, 2.07, 4.7, pearl, 8, lime, -1)
  glow(scene, u, h - 5, d - 1.6, 14, lime)
  if (i === 2) fireflies(scene, d, 5, phase)
}

function bower(scene, z, len, visible) {
  const { beam, t } = scene
  const phase = wave(scene, z)
  for (const s of sides) {
    const d = z + len * (.49 + .23 * s)
    if (!visible(d + 13)) continue
    // Each flowering branch grows back into the trunk on the other bank.
    surface(scene, d, 18, 7, (u, v) => {
      const b = v * PI, a = u * tau
      const h = sin(b), r = 4.1 - h * 2.1 + .41 * cos(a * 3 + b * 6)
      return [s * (16 + r * cos(a)) * cos(b), -4 + h * (23 + r * cos(a)), r * sin(a) + 6 * v]
    }, 0x793e55, -44)
    for (let i = -4; i <= 4; i++) {
      const a = i * .29, x = 16 * sin(a), y = -4 + 23 * cos(a)
      const b = d + 3 - 6 * s * a / PI
      for (let j = 0; j < 5; j++) frond(scene, x, y + 1, b, j * 2.4 + i, 5.8, 3 * cos(phase + i + j))
      const h = Math.max(Math.abs(x) < 11.7 ? 10 : 3.7, y - 5.1 - 1.34 * sin(i + phase))
      const u = x + .63 * sin(.038 * t + i)
      beam(x, y, u, h, b - 1.6, .23, .31, leaf, -34)
      const color = i % 2 ? lilac : lime
      spire(scene, u, h - 1.55, b - 1.56, 1.14, 3.24, pearl, 7, color, -1)
      glow(scene, u, h, b - 2.86, 8, color)
    }
    // Keep wing tips inside the shortest bower at full reach.
    const first = z + swarmRadius + swarmDrift + fireflySize
    fireflies(scene, Math.max(first, d - 6), 6.4, phase + s)
  }
}
