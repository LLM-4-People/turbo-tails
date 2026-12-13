import { anchored, sceneryModel } from './scenery-model.js'
import { sides, smooth, tau } from './math.js'
import { reserved } from './exposure.js'
import { mod, sight } from './track.js'
import { engineLength, halfGauge, locomotive, travel } from './procession.js'

// Start, length, footprint on each bank and builder. Each run fits between
// grandstands so the start and every checkpoint still have open sight lines.
export const runs = [
  [
    [61, 80, 14, awnings],
    [216, 6, 70, aqueduct],
    [362, 196, 13.7, suspension],
    [664, 80, 14, awnings],
    [830, 6, 70, aqueduct],
    [1020, 60, 14, awnings],
  ],
  [
    [68, 34, 39, vault],
    [231, 44, 65, trestle],
    [680, 34, 39, vault],
    [753, 34, 39, vault],
    [1022, 44, 65, trestle],
    [1296, 34, 39, vault],
  ],
  [
    [84, 26, 57, metro],
    [171, 99, 14, arcade],
    [378, 185, 22, skyway],
    [728, 26, 57, metro],
    [960, 121, 14, arcade],
    [1268, 185, 22, skyway],
  ],
]
const cream = 0xfff1ce,
  blue = 0x068fc8
const flags = [0xff4050, 0xffb315, 0x17d5cd, 0xff698e, 0xfff9e4, 0x199bfa]
const buriedBase = 4, buriedTop = 8
// Both faces are flush with a solid support, so paint needs no edges.
const paint = buriedBase | buriedTop

export function occupied(id, site, sections) {
  const r = site.radius
  if (site.height < 4 && id === 2) return false
  return sections.some(
    ([d, len, width, build]) =>
      (build !== skyway || site.side * lane(site.d - d, len) > -6) &&
      site.x - r < width &&
      site.d + r > d &&
      site.d - r < d + len
  )
}

export function renderRuns(draw, world, w, p, start, t, sections) {
  const { length } = w.track
  const { frame } = world
  const { quad, distance, billboard, atlas } = draw
  // Match the road on bends. Only the pavement banks, keeping tower
  // silhouettes vertical even when the track rolls underneath them.
  const scratch = {}
  const point = (f, x, y) => [f.x + f.c * x, f.y + y, f.z - f.s * x]
  const pt = (x, y, z) => point(frame(z, scratch), x, y)
  const plane = z => {
    const f = frame(z)
    return (x, y) => point(f, x, y)
  }

  // Both crossbeams and longitudinal rails have two opposing faces.
  // Close the sides and only the exposed ends of a continuous run.
  function shell(a, b, c, d, A, B, C, D, span, height, depth, color, m, ends) {
    const face = [0, 0, span, height]
    quad(a, b, c, d, color, m, face)
    if (!depth) return // Paint attached to the supporting face.
    quad(B, A, D, C, color, m, face)
    const side = [0, 0, span, depth]
    if (!(ends & buriedBase)) quad(b, a, A, B, color, m, side)
    if (!(ends & buriedTop)) quad(d, c, C, D, color, m, side)
    if (!(ends & 3)) return
    const end = [0, 0, height, depth]
    if (ends & 1) quad(a, d, D, A, color, m, end)
    if (ends & 2) quad(c, b, B, C, color, m, end)
  }

  // Sample each road frame just once, including on a fractional row.
  function beam(x, y, u, v, z, width, depth, color, m = -31, ends = 3, profile = frame) {
    const h = Math.hypot(v - y, u - x),
      a = ((y - v) * width * 0.5) / h,
      b = ((u - x) * width * 0.5) / h
    const f = profile(z, scratch)
    const n = point(f, x + a, y + b), l = point(f, u + a, v + b)
    const r = point(f, u - a, v - b), s = point(f, x - a, y - b)
    const g = depth && profile(z + depth, scratch)
    shell(n, l, r, s, g && point(g, x + a, y + b), g && point(g, u + a, v + b),
      g && point(g, u - a, v - b), g && point(g, x - a, y - b), h, width, depth, color, m, ends)
  }

  function rail(x, y, z, u, v, d, width, height, color, m = -31, ends = 3) {
    const f = frame(z, scratch)
    const a = point(f, x, y), e = point(f, x, y + height)
    const A = width && point(f, x + width, y), E = width && point(f, x + width, y + height)
    const g = frame(d, scratch)
    shell(a, point(g, u, v), point(g, u, v + height), e, A,
      width && point(g, u + width, v), width && point(g, u + width, v + height), E,
      d - z, height, width, color, m, ends)
  }
  // Masonry and vines use the same rigid section as their support.
  // A ground planting follows the bank, including its cross slope.
  function plant(x, y, z, cell, width, height = Math.abs(width), pivot) {
    if (y === null) return anchored(quad, world, z, x, width, height, cell, pivot)
    const f = frame(z, scratch)
    sceneryModel(quad, point(f, x, y), f, width, height, cell, undefined, 1, 0, pivot, world.sideLimit)
  }
  const ground = (x, y, z) => world.at(z, x, world.layout.height(z, Math.sign(x), Math.abs(x)) + y)
  const scene = { world, vectors: draw.vectors, pt, plant, ground, beam, rail,
    quad, billboard, atlas, t, length, seed: w.seed,
    plane, sea: world.sea, compact: world.compact }
  // In the compact software scene, include the bridges carrying traffic.
  const trafficOnly = draw.simple && !(w.track.circuit > w.track.id)
  for (const [s, len, , build] of sections) {
    if (trafficOnly && build !== trestle && build !== skyway && build !== metro) continue
    const z = start + mod(s + len - start, length) - len
    if (z < (world.end ?? p.d + sight) && !reserved(w.track,z,len+4,4))
      build(scene, z, len, (d, limit = sight) => d >= start && distance(d - p.d, limit))
  }
}

function pennants({ pt, quad, t }, z, y) {
  const point = (i, h = 0) => {
    const x = i * 1.45
    return pt(x, y + x * x * 0.017 - h, z + 0.37 * h * Math.sin(t * 0.052 + i + z))
  }
  for (let i = -7; i < 7; i++) {
    quad(point(i), point(i + 1), point(i + 1, 0.067), point(i, 0.067), 0x5a392e)
    const tip = point(i + 0.42, 1.49 + 0.2 * Math.sin(i + z + t * 0.039))
    quad(point(i + 0.04), point(i + 0.92), tip, tip, flags[mod(i + Math.floor(z), 6)])
  }
}
function flowers({ plant, atlas }, x, y, z, h) {
  plant(x, y, z, atlas.foliage[0], h, h, 0.24)
  plant(x + Math.sign(x) * h * 0.28, y, z - 0.04, atlas.foliage[2], h * 0.76, h * 0.76, 0.24)
}

// Each radial slice is shared by its neighbours, including the seam
// where the two ends of a circular rim meet.
export function sweep(n, closed, slice, join) {
  const first = slice(1, 0, 0)
  let a = first
  const step = (closed ? tau : Math.PI) / n
  for (let i = 1; i <= n; i++) {
    const b = closed && i === n ? first : slice(Math.cos(i * step), Math.sin(i * step), i)
    join(a, b, i - 1)
    a = b
  }
}

function aqueduct(scene, z, len, visible) {
  const { beam, pt, quad, plane } = scene
  const close = visible(z + len, 168)
  if (!visible(z + len)) return
  const front = plane(z), back = plane(z + len), rim = plane(z - .32)
  for (let n = -2; n <= 2; n++) {
    const x = n * 26
    sweep(close ? 22 : 12, false, (c, s) => {
      const u = x - 10.3 * c, y = 5.1 + 7.9 * s
      return {
        face: front(u, y), rear: back(u, y), top: front(u, 15), cap: back(u, 15),
        lip: rim(u, y), edge: rim(u - 1.28 * c, y + 1.28 * s),
        outer: front(u - 1.51 * c, y + 1.51 * s),
      }
    }, (a, b, i) => {
      quad(a.face, b.face, b.rear, a.rear, 0xfad6ad, -31, [0, 0, 1.5, len])
      quad(a.face, b.face, b.top, a.top, cream, -31)
      quad(b.rear, a.rear, a.cap, b.cap, cream, -31)
      quad(a.lip, b.lip, b.edge, a.edge, i % 2 ? 0xffebba : 0xfff9e7, -31)
      quad(a.lip, b.lip, b.face, a.face, 0xdbb587, -31)
      quad(a.edge, b.edge, b.outer, a.outer, close ? blue : cream)
    })
  }
  for (let x = -65; x <= 65; x += 26) {
    beam(x, -13, x, 15, z, 5.4, 6, cream)
    for (const [y, h, r, col] of [
      [1, 0.86, 6, 0xffcc78],
      [4.4, 0.4, 6.6, blue],
      [5, 0.6, 7, cream],
    ]) {
      beam(x - r / 2, y, x + r / 2, y, z - 0.45, h, 6.9, col)
    }
    if (close) {
      beam(x, 6, x, 14.6, z - 0.2, 2.7, 0.25, 0xffe0aa)
      beam(x, 6.2, x, 14.5, z - 0.24, 1.75, 0.2, blue)
      for (let j = -1; j <= 1; j++) flowers(scene, x + 2 * j, 5.3, z - 0.39, 3.3)
    }
  }
  beam(-68, 15, 68, 15, z - 0.45, 0.67, 7, 0xffae46)
  beam(-68, 15.8, 68, 15.8, z - 0.67, 1, 7.4, cream)
  beam(-68, 17.6, 68, 17.6, z - 0.65, 0.37, 7.4, 0xdf6932)
  for (let x = -66; x <= 66; x += 3) beam(x, 16.1, x, 17.5, z - 0.28, 0.74, 0.82, cream)
  if (close) {
    pennants(scene, z - 0.76, 10.7)
    for (let x = -58; x < 59; x += 2)
      if (Math.sin(x * 0.3) > 0.1) flowers(scene, x, 16.3, z - 0.59, 2.6 + Math.cos(x))
    // The enamel sun has a raised face and a sloped back seated in
    // the lintel. Each ray shares both edges with the adjacent sectors.
    const enamel = plane(z - 1.3), rays = plane(z - .88)
    const sun = enamel(0, 15.65), mount = pt(0, 15.65, z - .4)
    const count = 22
    sweep(count, true, (c, s, i) => {
      const angle = (i + .5) * tau / count
      return { rim: enamel(1.3 * c, 15.65 + 1.3 * s),
        tip: rays(2.1 * Math.cos(angle), 15.65 + 2.1 * Math.sin(angle)) }
    }, (a, b) => {
      quad(sun, b.rim, a.rim, sun, 0xffc230)
      quad(a.rim, b.rim, a.tip, a.tip, 0xf58c25)
      quad(mount, a.rim, a.tip, b.rim, 0xe77224, -34)
    })
  }
}

function awnings(scene, z, len, visible) {
  const { pt, quad, t, beam } = scene
  for (let i = 0; i <= len / 20; i++) {
    const d = z + i * 20
    if (!visible(d + 20, 205)) continue
    const high = i % 2 ? 1 : -1
    const axis = scene.world.frame(d + .12)
    for (const s of sides) {
      const x = 10.46 * s,
        y = s === high ? 14 : 9
      beam(x, -1, x, y + 1, d, 0.38, 0.4, cream)
      beam(x, y + 0.3, x, y + 1.26, d - 0.09, 0.56, 0.58, 0xffa631)
      // A glazed bowl wraps the pole. Its narrow foot, rolled lip and
      // dark soil meet the foliage even from above or behind the canopy.
      const center = x + .37 * s
      const top = pt(center, 4, d + .12), base = [top[0], top[1] - .95, top[2]]
      let previous
      sweep(scene.compact ? 6 : 10, true, (u, v) => {
        const dx = 1.31*u*axis.c + 1.02*v*axis.s, dz = 1.02*v*axis.c - 1.31*u*axis.s
        const at = (dy, r) => [top[0] + r*dx, top[1] - dy, top[2] + r*dz]
        return [at(.95, .64), at(.72, .82), at(.19, .94), at(.16, 1), at(0, 1)]
      }, (a, b, j) => {
        if (j % 2 === 0) previous = a
        else {
          quad(base, previous[0], a[0], b[0], 0x883328, -34)
          quad(top, b[4], a[4], previous[4], 0x5b321b, -34)
        }
        quad(b[0], a[0], a[1], b[1], 0xb64423, -34)
        quad(b[1], a[1], a[2], b[2], 0xf06b36, -34)
        quad(b[2], a[2], a[3], b[3], 0x9e3221, -34)
        quad(b[3], a[3], a[4], b[4], 0xffcd6a, -34)
      })
      flowers(scene, x + .08 * s, 4, d + .12, 2.84)
    }
    if (i === len / 20) continue
    const sail = (k, j) => {
      const u = k / 16,
        v = j / 4,
        x = (u - 0.5) * 21
      const lift = Math.sin(u * Math.PI)
      return pt(
        x,
        11.5 +
          0.238 * high * x * (1 - 2 * v) -
          lift * (2.2 + 0.47 * Math.sin(t * 0.042 + u + mod(d, scene.length) + v * 20)),
        d + 0.25 + v * 20 + lift * 3.7
      )
    }
    for (let k = 0; k < 16; k++) {
      const color = k % 2 ? 0xfffae6 : [0xfc3e47, 0x00bfcb, 0xffae13][i % 3]
      for (let j = 0; j < 4; j++)
        quad(sail(k, j), sail(k + 1, j), sail(k + 1, j + 1), sail(k, j + 1), color, -35)
    }
    pennants(scene, d - 0.02, 8.47)
  }
}

const exposedEnds = (offset, last) => (offset === 0 ? 1 : 0) | (offset === last ? 2 : 0)

function suspension(scene, z, len, visible) {
  const { rail, beam } = scene
  for (const s of sides) {
    const x = s * 12.6
    for (const b of [z + 43, z + len - 43]) {
      if (!visible(b + 3)) continue
      beam(x, -5, x * 0.67, 26, b, 2.24, 3, 0xfffbeb, -34)
      beam(x, -3, x * 0.67, 26, b - 0.06, 0.68, 3.12, blue, -1, paint)
      beam(x * 0.67, 25.3, x * 0.67, 27.2, b - 0.2, 2.1, 3.4, 0xffb33a)
      beam(x * 0.89, 9.6, 0, 15.2, b + 0.42, 1.72, 2.1, cream, -34)
      if (s === 1) pennants(scene, b + 0.4, 10.5)
      beam(x * 0.71, 21, 0, 21, b, 0.94, 3.1, 0xfa9847)
      beam(x * 0.99, 7.6, x * 0.81, 8, b - 0.18, 1, 3, cream)
    }
    const width = .44 * s, height = .45
    const cable = (i) => {
      const k = Math.abs(i - len / 2) / 55,
        h = k < 1 ? k * k : (98 - 55 * k) / 43
      return [x * (1 - h * 0.32), 2.6 + 22.7 * h, z + i]
    }
    for (let j = 0; j < len; j += 4) {
      if (!visible(z + j + 4)) continue
      const [u, y, d] = cable(j)
      const ends = exposedEnds(j, len - 4)
      rail(u, y, d, ...cable(j + 4), width, height, cream, -34, ends)
      // The hanger runs into the cable core and the blue girder.
      beam(x, .3, u + width / 2, y + height / 2, d, .13, .17, 0xff9851, -34, 0)
      if (ends) {
        const edge = j ? d + 3 : d
        beam(x, -2, x, 3.21, edge, 1.58, 1.55, cream)
      }
      rail(11.55 * s, -1.6, d, 11.55 * s, -1.6, d + 4, 1.7 * s, 2.4, 0x276793, -34, ends | buriedTop)
      rail(11.42 * s, 0.79, d, 11.42 * s, 0.79, d + 4, 1.94 * s, 0.22, cream, -31, ends)
    }
  }
}

const red = 0xfc8342,
  wood = 0x9b512b
// Ridged stone surfaces share a local coordinate system. Pass positions
// through the spare vertex attribute for continuous bedding across faces.
// A caps mask also marks a closed sweep, even when both ends are buried.
export function surface({ pt, quad }, z, rows, steps, shape, col = red, m = -32, caps) {
  const local = [], projected = []
  for (let j = 0; j <= rows; j++) {
    let a, na
    for (let i = 0; i <= steps; i++) {
      const seam = i === steps && caps !== undefined
      const v = seam ? local[0] : shape(i / steps, j / rows)
      const p = seam ? projected[0] : pt(v[0], v[1], z + v[2])
      const b = projected[i], nb = local[i]
      if (i && j) quad(a, b, p, projected[i - 1], col, m, undefined, 1, na, nb, v, local[i - 1])
      local[i] = v
      projected[i] = p
      a = b
      na = nb
    }
    // Close exposed ends of a radial sweep with pairs of triangles.
    // Use the rim's own projected positions and local texture coordinates.
    if ((j === 0 && (caps & 1)) || (j === rows && (caps & 2))) {
      for (let i = 1; i < steps - 1; i += 2) {
        const end = Math.min(i + 2, steps - 1)
        const a = j ? i : end, b = i + 1, c = j ? end : i
        quad(projected[0], projected[a], projected[b], projected[c], col, m, undefined, 1,
          local[0], local[a], local[b], local[c])
      }
    }
  }
}
function butte(scene, z, x, r, h) {
  const profile = [1.24, 1.13, 0.89, 0.79, 0.75, 0.83, 0.82, 0.74, 0.7, 0.62, 0.6, 0.64, 0.56, 0.47, 0]
  surface(scene, z, profile.length - 1, 12, (u, v) => {
    const a = u * tau
    const radius =
      r *
      profile[Math.round(v * (profile.length - 1))] *
      (1 + 0.103 * Math.sin(3 * a + x) + 0.09 * Math.sin(a * 5 + v * 8))
    const dx = x + radius * Math.cos(a) + v * Math.sin(x) * 2
    return [
      Math.sign(x) * Math.max(10, Math.abs(dx)),
      h * Math.min(v, 0.95) - 3 + (v === 1 ? 0 : Math.cos(a * 3 + v * 4) * 0.67),
      radius * Math.sin(a),
    ]
  })
}
function vault(scene, z, len, visible) {
  if (!visible(z + len)) return
  const phase = mod(z, scene.length)
  const k = Math.cos(phase) > 0 ? 1 : -1
  for (const s of sides) {
    butte(scene, z + 17, s * 17, 7.6, s === k ? 27 : 20)
    butte(scene, z + 7, s * 19, 6, s === k ? 31 : 14)
    butte(scene, z + 22, s * 29, 10, s === k ? 38 : 17)
    const { plant, atlas } = scene
    for (let i = 0; i < 5; i++) {
      const d = z + 2 * Math.sin(i)
      const x = (12 + i * 3.7) * s,
        h = 3.6 + 1.89 * Math.cos(i * 2)
      plant(x, null, d, atlas.foliage[3 + (i % 3)], s * h, h, 0.31)
    }
  }
  surface(scene, z + 16, 23, 14, (u, v) => {
    const a = (v - 0.5) * Math.PI,
      b = u * tau
    const r =
      4.5 + 1.15 * Math.sin(3 * a + phase) + 0.6 * Math.cos(4 * b + v * 2) + 0.3 * Math.sin(a * 14 + b)
    return [
      Math.sin(a) * (15 + Math.cos(b) * r),
      5.6 + Math.cos(a) * (12 + Math.cos(b) * r) + Math.sin(a * 2) * k * 2,
      Math.sin(b) * r * 1.84 + 3 * Math.sin(a * 2),
    ]
  })
}
// Both railways need one rigid deck frame. Following the road under
// each carriage would shear its windows and change the track gauge.
function crossing(scene, center) {
  const f = scene.world.frame(center)
  const pt = (x, y, r = 0) => [f.x + x*f.c + r*f.s, f.y + y, f.z - x*f.s + r*f.c]
  function deck(z, out) {
    out.x = f.x + (z - center) * f.s
    out.y = f.y
    out.z = f.z + (z - center) * f.c
    out.s = f.s
    out.c = f.c
    return out
  }
  const beam = (x, y, u, v, z, width, depth, color, m, ends = 3) =>
    scene.beam(x, y, u, v, z, width, depth, color, m, ends, deck)
  return { pt, beam }
}

function trestle(scene, z, len, visible) {
  if (!visible(z + len)) return
  const { t, world } = scene
  const d = z + 19, center = d + 2.04
  const { pt, beam } = crossing(scene, center)
  for (const s of sides) {
    butte(scene, z + 16, s * 49, 16, 24)
    for (let i = 0; i < 3; i++) {
      const x = (15 + i * 11) * s
      for (const k of sides) {
        beam(x + 4 * k, -1, x + 2 * k, 13, d, 0.78, 5, wood, -33)
        beam(x + k * 4, 1, x - k * 3, 11, d - 0.45, 0.52, 0.62, 0xc47238, -33)
      }
      beam(x - 5, 6, x + 5, 6, d - 0.72, 0.67, 0.52, wood, -33)
    }
    beam(13 * s, 6, 5 * s, 12.9, d + 1, 1, 2.1, wood, -33)
  }
  for (const h of [12, 13, 14.3])
    beam(-49, h, 49, h, d - 0.64, h < 14 ? 0.95 : 0.31, h < 14 ? 5 : 0.35, wood, -33)
  for (let x = -44; x < 46; x += 4) beam(x, 13, x, 14.5, d - 0.55, 0.35, 0.4, wood, -33)
  const rail = 13.475 + .18
  for (const s of sides)
    beam(-49, rail - .09, 49, rail - .09, center + s * halfGauge - .09, .18, .18, 0x69515a, -34)
  const distance = t * .37
  const x = mod(z - distance, 92) - 46
  locomotive(scene, world, pt(x, rail), pt(x - 1, rail), distance, t)
  // The trailing carriage rests on the same rails as the engine.
  const car = x + engineLength
  beam(car - 4.65, 13.83, car + 3.65, 13.83, d + .43, .35, 3.22, 0x342638, -34)
  beam(car - 5, 16, car + 4, 16, d + 0.3, 4, 3.7, 0xe6391e, -33)
  beam(car - 5, 16, car + 4, 16, d + 0.27, 0.34, 3.76, cream, -1, paint)
  beam(car - 5, 18, car + 4, 18, d + 0.1, 0.45, 4, 0x472c3e, -34)
  pennants(scene, d - 0.82, 9.4)
}

const indigo = 0x302d71,
  cyan = 0x43ffff,
  pink = 0xff32cc
function pier({ beam }, x, z, y, col) {
  beam(x, -3, x, y, z, 2.3, 3, indigo, -34)
  beam(x, 0.4, x, y, z - 0.02, 0.21, 3.04, col, -1, paint)
  for (const s of sides) {
    beam(x, y - 4.7, x + s * 4, y, z - 0.3, 1.3, 3.8, 0x656ae2, -34)
    beam(x, y - 4.7, x + s * 4, y, z - 0.32, 0.21, 3.84, col, -1, paint)
  }
}
function station({ beam }, x, d) {
  beam(x, -4, x, 33, d, 12, 9, indigo, -34)
  for (let k = 2; k <= 32; k += 2) {
    beam(x - 5, k, x + 5, k, d - 0.04, 0.56, 9.08, k % 6 ? cyan : pink, -1, paint)
    beam(x - 4, k, x - 4, k + 0.95, d - 0.06, 0.21, 9.12, indigo, -34, paint)
  }
  beam(x, 33, x, 37, d + 1, 0.42, 0.6, cyan, -1)
}

// A single closed shell runs from the coupler to the headlight. Each
// pair of vertices is a transverse chord shared by the two flanks.
const platform = 79, carriages = 7
const coach = [indigo, 0xe5f6ff, indigo, 0xc8edff]
function carriage({ quad, billboard }, { pt, beam }, x, center, index) {
  const radius = 1.85
  const ring = (u, w, floor, skirt, sill, lintel, roof) => [
    pt(u, floor, -.78*w), pt(u, floor, .78*w),
    pt(u, skirt, -w), pt(u, skirt, w),
    pt(u, sill, -w), pt(u, sill, w),
    pt(u, lintel, -w), pt(u, lintel, w),
    pt(u, roof, -.8*w), pt(u, roof, .8*w),
  ]
  const body = u => ring(u, radius, 12.1, 12.44, 13.74, 15.4, 16.03)
  // Cut only inside the two terminus buildings. The train must not
  // stick out past a station or appear partway across the open span.
  const left = Math.max(-platform, x - 10), right = Math.min(platform, x + 9)
  if (right <= left) return
  // Both ends of each gangway disappear into the adjacent end walls.
  if (index && left - 1 >= -platform)
    beam(left - 1, 14, left, 14, center - 1.42, 2.76, 2.84, 0x232452, -34, 0)
  const tip = right + 6
  const cab = index === carriages - 1 && tip < platform
  const tail = body(left)
  let a = tail
  function join(b, top, glass = indigo) {
    for (let j = 0; j < 8; j += 2) {
      const col = j === 4 ? glass : coach[j / 2]
      quad(a[j], a[j+2], b[j+2], b[j], col, -34)
      quad(a[j+1], b[j+1], b[j+3], a[j+3], col, -34)
    }
    quad(a[0], b[0], b[1], a[1], indigo, -34)
    quad(a[8], a[9], b[9], b[8], top, -34)
    a = b
  }
  join(body(right), 0x8bbaf5)
  if (cab) {
    join(ring(right + 2.1, 1.77, 12.1, 12.44, 13.58, 15.16, 15.55), 0x8bbaf5)
    join(ring(right + 5.3, 1.32, 12.18, 12.45, 13.04, 13.39, 13.63), indigo, 0x1284d5)
    join(ring(tip, 1.04, 12.38, 12.56, 12.93, 13.14, 13.26), 0xd7f4ff, cyan)
    billboard(pt(tip + .04, 13.04), 8, 3.6, undefined, cyan, .78, -9)
  }
  for (let j = 0; j < 8; j += 2) {
    quad(tail[j], tail[j+1], tail[j+3], tail[j+2], coach[j / 2], -34)
    const lit = cab && j === 4
    quad(a[j], a[j+2], a[j+3], a[j+1], lit ? cyan : coach[j / 2], lit ? -1 : -34)
  }
  const stripe = (u, v, y, h, offset, color, m = -1) => {
    const r = radius + offset
    const start = Math.max(left, x + u), end = Math.min(right, x + v)
    if (end <= start) return
    const top = y + h/2, low = y - h/2
    const uv = [0, 0, end - start, h]
    quad(pt(start, top, -r), pt(end, top, -r), pt(end, low, -r), pt(start, low, -r), color, m, uv)
    quad(pt(end, top, r), pt(start, top, r), pt(start, low, r), pt(end, low, r), color, m, uv)
  }
  stripe(-10, 9, 13, .29, .02, 0x0082fa)
  for (let j = -6.55; j < 8; j += 2.45) {
    stripe(j, j + 2, 14.6, 1.06, .02, 0x18a0fa)
    stripe(j, j + 2, 14.89, .46, .04, cyan)
  }
  if (cab) stripe(8.05, 8.88, 14.6, .46, .02, pink)
  stripe(-8.82, -7.18, 14, 2.84, .05, 0x4567ae, -34)
  stripe(-8.63, -7.37, 14.93, .66, .07, cyan)
}

function metro(scene, z, len, visible) {
  if (!visible(z + len)) return
  const d = z + 10, center = d + 2
  const deck = crossing(scene, center)
  const { beam } = deck
  for (const s of sides) for (let x = 14; x < 70; x += 25) pier(deck, s * x, d, 11, cyan)
  for (const s of sides) station(deck, s * 76, d - 3)
  beam(-platform, 11, platform, 11, d - 1, 2.2, 6, indigo, -34)
  for (const h of [10.35, 11.67])
    beam(-platform, h, platform, h, d - 1.1, .16, 6.2, h > 11 ? pink : cyan, -1, paint)
  const start = mod(scene.t * .54 + z, 287) - 205
  for (let i = 0; i < carriages; i++) carriage(scene, deck, start + 20 * i, center, i)
}

function arcade(scene, z, len, visible) {
  const { plane, quad, billboard, t, rail } = scene
  for (let i = 0; i <= len; i += 11) {
    const d = z + i
    if (!visible(d + 11, 206)) continue
    const tint = i % 22 ? pink : cyan
    const face = plane(d), back = plane(d + 2.7), next = i < len && plane(d + 11)
    const strip = plane(d - .04), light = plane(d - .23)
    const near = plane(d + .72), far = plane(d + 1.08)
    const beat = 0.45 + 0.25 * Math.cos(i * 0.16 - t * 0.052)
    sweep(24, false, (c, s, k) => {
      const at = (row, r) => row(c * r, 1.46 + s * r)
      const roof = next && k >= 4 && k <= 20
      const lit = roof && (k % 4 === 1 || k % 4 === 2)
      return {
        inner: at(face, 10), outer: at(face, 11), edge: at(back, 11), rear: at(back, 10),
        lip: at(strip, 10.17), rim: at(strip, 10.17 + beat),
        near: at(near, 9.98), far: at(far, 9.98), flare: k % 3 === 0 && at(light, 10),
        roof: roof && at(back, 10.9), end: roof && at(next, 10.9),
        top: roof && at(next, 11), lit, border: roof && (k === 4 || k === 20),
      }
    }, (a, b) => {
      quad(a.inner, b.inner, b.outer, a.outer, indigo, -34)
      quad(a.inner, b.inner, b.rear, a.rear, indigo, -34)
      quad(a.outer, b.outer, b.edge, a.edge, indigo, -34)
      quad(b.rear, a.rear, a.edge, b.edge, indigo, -34)
      quad(a.lip, b.lip, b.rim, a.rim, tint)
      quad(a.near, b.near, b.far, a.far, tint)
      if (a.flare) billboard(a.flare, 5, 5, undefined, tint, beat, -9)
      if (a.roof && b.roof) {
        const lit = a.lit && b.lit
        quad(a.roof, b.roof, b.end, a.end, lit ? 0x5f6bdf : indigo, lit ? -1 : -34)
        quad(b.edge, a.edge, a.top, b.top, indigo, -34)
        if (a.border) quad(a.edge, a.roof, a.end, a.top, indigo, -34)
        if (b.border) quad(b.roof, b.edge, b.top, b.end, indigo, -34)
      }
    })
    for (const s of sides) {
      scene.beam(10.55 * s, -2, 10.55 * s, 1.5, d, 1.22, 2.7, indigo, -34)
      // Bury both ends in the nearest hoop. Its front and back seal
      // the light channel without a coplanar cap.
      if (next) rail(10.5 * s, 4, d + 2.68, 10.5 * s, 4, d + 11.02, -.23 * s, .23, tint, -1, 0)
    }
  }
}

// The elevated carriageway weaves across the track twice. Support it
// on the banks, leaving the apex and the view out of each bend clear.
const lane = (i, len) => -17 * Math.cos((tau * i) / len)
function skyway(scene, z, len, visible) {
  const { pt, t, rail, billboard, quad, world } = scene
  for (let i = 0; i < 3; i++) {
    const j = mod(t * 0.6 + 61 * i, len)
    if (j > 4 && j < len - 4 && visible(z + j)) {
      const x = lane(j, len)
      const height = 13.8 + .18 * Math.sin(t * .06 + i)
      const bank = .18 * Math.cos(tau * j / len)
      const fade = smooth((Math.min(j, len - j) - 4) / 8)
      travel(quad, world, 5, pt(x, height, z + j), pt(lane(j + 1, len), height, z + j + 1),
        6.2, t, undefined, bank, fade)
      billboard(pt(x, height - 1, z + j - .5), 9, 5, undefined, pink, .41 * fade, -9)
    }
  }
  for (let i = 0; i < len; i += 5) {
    const d = z + i
    if (!visible(d + 5)) continue
    const x = lane(i, len),
      u = lane(i + 5, len)
    const ends = exposedEnds(i, len - 5)
    rail(x - 4.5, 10, d, u - 4.5, 10, d + 5, 9, 1.7, indigo, -34, ends)
    if (i % 10 === 0 && Math.abs(x) > 12.8) pier(scene, x, d, 10, pink)
    for (const s of sides) {
      const a = x + s * 4.5, b = u + s * 4.5
      rail(a - .02 * s, 11.66, d, b - .02 * s, 11.66, d + 5, -.26 * s, .58, indigo, -34, ends | buriedBase)
      rail(a + .03 * s, 11, d, b + .03 * s, 11, d + 5, 0, .31, s === 1 ? pink : cyan, -1)
      const glow = mod(i + t * .64 * s, 33)
      const l = x + 2 * s, r = u + 2 * s
      scene.quad(pt(l, 9.96, d), pt(r, 9.96, d + 5), pt(r + .56, 9.96, d + 5),
        pt(l + .56, 9.96, d), glow < 12 ? cyan : 0x295ce9)
      if (glow < 4) billboard(pt(a, 11, d), 7, 6, undefined, cyan, 0.62, -9)
    }
    if (i === 0 || i === len - 5) station(scene, x, d)
  }
}

// Microdetail in local metres stays locked to the masonry as the road
// curves. Screen derivatives provide the normal of each cut face.
export const monumentMaterial = `
// @glsl
vec3 landmark(int m,vec3 col){
  vec3 n=normalize(cross(dFdx(view),dFdy(view)));
  if(dot(n,view)>0.)n=-n;
  float diffuse=max(0.,dot(n,lightDir));
  float grain=tile(0,uv*.31).g-.45;
  float detail=1.-smoothstep(40.,130.,view.z);
  vec3 light=vec3(.57,.605,.72)+n.y*.085+sun*diffuse*.85;
  if(m==-31){
    vec2 brick=uv*vec2(.59,1.44);
    brick.x+=floor(brick.y)*.5;
    vec2 edge=abs(fract(brick)-.5);
    float joint=smoothstep(.455,.5,max(edge.x*.978,edge.y));
    col*=1.+(.26*grain-.15*joint)*detail;
  }else if(m==-32){
    vec2 p=vec2(normal.x+.41*normal.z,normal.y);
    vec2 strata=p*vec2(.049,.16);
    float grit=tile(4,strata).g-.55;
    float cracks=tile(7,vec2(normal.z-.41*normal.x,p.y)*.067).g-.41;
    float fine=tile(0,p*.094).g-.39;
    float h=p.y+sin(p.x*.46)*.17+sin(p.x*.21+p.y*.5)*.3+sin(p.y*2.)*.06+grit*.8+cracks*.23;
    float shelf=sin(h*2.4)+.29*sin(h*5.2);
    float seam=abs(fract(h*.38)-.5);
    col*=vec3(1.,.97,.91)+vec3(.07,.14,.14)*shelf;
    col*=.99+.88*grit+.62*cracks+.57*fine-.14*smoothstep(.39,.50,seam);
    col+=vec3(.02,.07,.04)*smoothstep(.4,.8,shelf);
    light=vec3(.64,.57,.67)+sun*(diffuse*.68+.09*n.y+.08);
  }else if(m==-33){
    vec3 oak=tile(1,uv*vec2(.098,.123)+.018);
    col=col*(.41+oak.g*1.48)+oak*.054;
    light*=1.21;
  }else if(m==-34){
    vec3 ray=reflect(normalize(view),n);
    if(circuit==2){
      col+=tile(2,uv*.12)*.24;
      col+=tile(5,uv*.06+ray.xy*.6)*(.14+.17*abs(n.x));
      light=vec3(.77,.75,.86)+diffuse*.21;
    }
    col+=sun*.21*pow(max(dot(ray,lightDir),0.),13.);
  }else if(m==-35){
    vec2 seam=abs(uv-.5);
    col*=1.-.12*smoothstep(.45,.5,seam.x);
    light=vec3(.96,.93,.89)+sun*(.12*grain+.08*sin(uv.x*3.14));
  }
  return col*light;
// @endglsl
}`
