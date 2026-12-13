import { sides, tau } from './math.js'
import { reserved } from './exposure.js'
import { mod, sight } from './track.js'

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
  function pt(x, y, z) {
    const f = frame(z, scratch)
    return [f.x + f.c * x, f.y + y, f.z - f.s * x]
  }
  // Extrude a cut beam in the plane across the road. U follows the grain.
  function beam(x, y, u, v, z, width, depth, color, m = -31) {
    const h = Math.hypot(v - y, u - x),
      a = ((y - v) * width * 0.5) / h,
      b = ((u - x) * width * 0.5) / h
    const n = pt(x + a, y + b, z),
      l = pt(u + a, v + b, z),
      r = pt(u - a, v - b, z),
      s = pt(x - a, y - b, z)
    quad(n, l, r, s, color, m, [0, 0, h, width])
    if (!depth) return
    const N = pt(x + a, y + b, z + depth),
      L = pt(u + a, v + b, z + depth),
      R = pt(u - a, v - b, z + depth),
      S = pt(x - a, y - b, z + depth)
    quad(s, r, R, S, color, m, [0, 0, h, depth])
    quad(n, l, L, N, color, m, [0, 0, h, depth])
    quad(n, s, S, N, color, m, [0, 0, width, depth])
    quad(l, r, R, L, color, m, [0, 0, width, depth])
  }
  // Extrusions following the racing line also serve as cables and rails.
  function rail(x, y, z, u, v, d, width, height, col, m = -31) {
    const a = pt(x, y, z),
      b = pt(u, v, d),
      c = pt(u, v + height, d),
      e = pt(x, y + height, z)
    const uv = [0, 0, d - z, height]
    quad(a, b, c, e, col, m, uv)
    if (width) {
      quad(a, b, pt(u + width, v, d), pt(x + width, y, z), col, m, [0, 0, d - z, width])
      quad(e, c, pt(u + width, v + height, d), pt(x + width, y + height, z), col, m, [
        0,
        0,
        d - z,
        width,
      ])
    }
  }
  const ground = (x, y, z) => world.at(z, x, world.layout.height(z, Math.sign(x), Math.abs(x)) + y)
  const scene = { pt, ground, beam, rail, quad, billboard, atlas, t, length, seed: w.seed,
    sea: world.sea, compact: world.compact }
  for (const [s, len, , build] of sections) {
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
function flowers({ pt, billboard, atlas }, x, y, z, h) {
  billboard(pt(x, y, z), h, h, atlas.foliage[0])
  billboard(pt(x + h * 0.45, y - 0.24, z - 0.19), h * 0.76, h * 0.76, atlas.foliage[2])
}

function aqueduct(scene, z, len, visible) {
  const { beam, pt, quad } = scene
  const close = visible(z + len, 168)
  if (!visible(z + len)) return
  for (let n = -2; n <= 2; n++) {
    const x = n * 26
    const arch = (i, r, b = 0) => pt(x + (10.3 + r) * Math.sin(i), 5.1 + (7.9 + r) * Math.cos(i), z + b)
    const steps = close ? 22 : 12
    for (let i = 0; i < steps; i++) {
      const a = (i / steps - 0.5) * Math.PI,
        b = ((i + 1) / steps - 0.5) * Math.PI
      const A = arch(a, 0),
        B = arch(b, 0)
      quad(A, B, arch(b, 0, 6), arch(a, 0, 6), 0xfad6ad, -31, [0, 0, 1.5, 6])
      quad(A, B, pt(x + 10.3 * Math.sin(b), 15, z), pt(x + 10.3 * Math.sin(a), 15, z), cream, -31)
      quad(
        arch(a, 0, -0.32),
        arch(b, 0, -0.32),
        arch(b, 1.28, -0.32),
        arch(a, 1.28, -0.32),
        i % 2 ? 0xffebba : 0xfff9e7,
        -31
      )
      quad(arch(a, 0, -0.32), arch(b, 0, -0.32), B, A, 0xdbb587, -31)
      if (close)
        quad(arch(a, 1.3, -0.24), arch(b, 1.3, -0.24), arch(b, 1.51, -0.24), arch(a, 1.51, -0.24), blue)
    }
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
      for (let j = -1; j <= 1; j++) flowers(scene, x + 2 * j, 5.95, z - 1, 3.3)
    }
  }
  beam(-68, 15, 68, 15, z - 0.45, 0.67, 7, 0xffae46)
  beam(-68, 15.8, 68, 15.8, z - 0.67, 1, 7.4, cream)
  beam(-68, 17.6, 68, 17.6, z - 0.65, 0.37, 7.4, 0xdf6932)
  for (let x = -66; x <= 66; x += 3) beam(x, 16.1, x, 17.5, z - 0.28, 0.74, 0.82, cream)
  if (close) {
    pennants(scene, z - 0.76, 10.7)
    for (let x = -58; x < 59; x += 2)
      if (Math.sin(x * 0.3) > 0.1) flowers(scene, x, 16.9, z - 0.9, 2.6 + Math.cos(x))
    for (let i = 0; i < 22; i++) {
      const ray = (j, r) => pt(r * Math.sin(j * 0.2856), 15.65 + r * Math.cos(j * 0.2856), z - 1.3)
      quad(ray(i, 1.3), ray(i + 1, 1.3), ray(i + 1, 0), ray(i, 0), 0xffc230)
      const tip = ray(i + 0.5, 2.1)
      quad(ray(i, 1.3), ray(i + 1, 1.3), tip, tip, 0xf58c25)
    }
  }
}

function awnings(scene, z, len, visible) {
  const { pt, quad, t, beam } = scene
  for (let i = 0; i <= len / 20; i++) {
    const d = z + i * 20
    if (!visible(d + 20, 205)) continue
    const high = i % 2 ? 1 : -1
    for (const s of sides) {
      const x = 10.46 * s,
        y = s === high ? 14 : 9
      beam(x, -1, x, y + 1, d, 0.38, 0.4, cream)
      beam(x, y + 0.3, x, y + 1.26, d - 0.09, 0.56, 0.58, 0xffa631)
      beam(x, 3, x, 4, d - 0.3, 2.8, 1.3, 0xda5629)
      flowers(scene, x, 4.77, d - 0.54, 3.3)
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

function suspension(scene, z, len, visible) {
  const { rail, beam } = scene
  for (const s of sides) {
    const x = s * 12.6
    for (const b of [z + 43, z + len - 43]) {
      if (!visible(b + 3)) continue
      beam(x, -5, x * 0.67, 26, b, 2.24, 3, 0xfffbeb, -34)
      beam(x, -3, x * 0.67, 26, b - 0.06, 0.68, 0, blue)
      beam(x * 0.67, 25.3, x * 0.67, 27.2, b - 0.2, 2.1, 3.4, 0xffb33a)
      beam(x * 0.89, 9.6, 0, 15.2, b + 0.42, 1.72, 2.1, cream, -34)
      if (s === 1) pennants(scene, b + 0.4, 10.5)
      beam(x * 0.71, 21, 0, 21, b, 0.94, 3.1, 0xfa9847)
      beam(x * 0.99, 7.6, x * 0.81, 8, b - 0.18, 1, 3, cream)
    }
    const cable = (i) => {
      const k = Math.abs(i - len / 2) / 55,
        h = k < 1 ? k * k : (98 - 55 * k) / 43
      return [x * (1 - h * 0.32), 2.6 + 22.7 * h, z + i]
    }
    for (let j = 0; j < len; j += 4) {
      if (!visible(z + j + 4)) continue
      const [u, y, d] = cable(j)
      rail(u, y, d, ...cable(j + 4), 0.44 * s, 0.45, cream, -34)
      beam(x, 0.3, u, y, d, 0.13, 0.17, 0xff9851, -34)
      if (j === 0 || j === len - 4) {
        const edge = j ? d + 3 : d
        beam(x, -2, x, 3.21, edge, 1.58, 1.55, cream)
      }
      rail(11.55 * s, -1.6, d, 11.55 * s, -1.6, d + 4, 1.7 * s, 2.4, 0x276793, -34)
      rail(11.42 * s, 0.79, d, 11.42 * s, 0.79, d + 4, 1.94 * s, 0.22, cream)
    }
  }
}

const red = 0xfc8342,
  wood = 0x9b512b
// Ridged stone surfaces share a local coordinate system. Pass positions
// through the spare vertex attribute for continuous bedding across faces.
export function surface({ pt, quad }, z, rows, steps, shape, col = red, m = -32) {
  const local = [], projected = []
  for (let j = 0; j <= rows; j++) {
    let a, na
    for (let i = 0; i <= steps; i++) {
      const v = shape(i / steps, j / rows)
      const p = pt(v[0], v[1], z + v[2])
      const b = projected[i], nb = local[i]
      if (i && j) quad(a, b, p, projected[i - 1], col, m, undefined, 1, na, nb, v, local[i - 1])
      local[i] = v
      projected[i] = p
      a = b
      na = nb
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
      h * Math.min(v, 0.95) - 3 + Math.cos(a * 3 + v * 4) * 0.67,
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
    const { pt, billboard, atlas } = scene
    for (let i = 0; i < 5; i++) {
      const d = z + 2 * Math.sin(i)
      const x = (12 + i * 3.7) * s,
        h = 3.6 + 1.89 * Math.cos(i * 2)
      billboard(pt(x, 1 + 0.31 * h, d), s * h, h, atlas.foliage[3 + (i % 3)])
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
function trestle(scene, z, len, visible) {
  if (!visible(z + len)) return
  const { beam, pt, billboard, atlas, t, quad } = scene
  const d = z + 19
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
  for (let i = 0; i < 2; i++) {
    const x = mod(z - t * 0.37, 92) - 46 + 10 * i
    if (!i) {
      const train = (u, y) => pt(u + x, y, d + 1)
      quad(train(-6, 23), train(6, 23), train(6, 11), train(-6, 11), 0xffffff, -2, atlas.life[3])
      for (let j = 0; j < 7; j++)
        billboard(
          pt(x - 2 + j * 0.59, 20 + j * 0.64, d + 0.3),
          1 + j * 0.5,
          1 + j * 0.5,
          undefined,
          cream,
          0.55 - j * 0.055,
          -4
        )
    } else {
      beam(x - 5, 16, x + 4, 16, d + 0.3, 4, 3.7, 0xe6391e, -33)
      beam(x - 5, 16, x + 4, 16, d + 0.2, 0.34, 0.21, cream)
      beam(x - 5, 18, x + 4, 18, d + 0.1, 0.45, 4, 0x472c3e, -34)
    }
  }
  pennants(scene, d - 0.82, 9.4)
}

const indigo = 0x302d71,
  cyan = 0x43ffff,
  pink = 0xff32cc
function pier({ beam }, x, z, y, col) {
  beam(x, -3, x, y, z, 2.3, 3, indigo, -34)
  beam(x, 0.4, x, y, z - 0.02, 0.21, 0, col, -1)
  for (const s of sides) {
    beam(x, y - 4.7, x + s * 4, y, z - 0.3, 1.3, 3.8, 0x656ae2, -34)
    beam(x, y - 4.7, x + s * 4, y, z - 0.32, 0.21, 0, col, -1)
  }
}
function station({ beam }, x, d) {
  beam(x, -4, x, 33, d, 12, 9, indigo, -34)
  for (let k = 2; k <= 32; k += 2) {
    beam(x - 5, k, x + 5, k, d - 0.08, 0.56, 0, k % 6 ? cyan : pink, -1)
    beam(x - 4, k, x - 4, k + 0.95, d - 0.12, 0.21, 0.12, indigo, -34)
  }
  beam(x, 33, x, 37, d + 1, 0.42, 0.6, cyan, -1)
}
function metro(scene, z, len, visible) {
  if (!visible(z + len)) return
  const { beam, billboard, pt, t, quad } = scene
  const d = z + 10
  for (const s of sides) for (let x = 14; x < 70; x += 25) pier(scene, s * x, d, 11, cyan)
  for (const s of sides) station(scene, s * 76, d - 3)
  beam(-79, 11, 79, 11, d - 1, 2.2, 6, indigo, -34)
  for (const h of [10.35, 11.67]) beam(-79, h, 79, h, d - 1.1, 0.16, 0.24, h > 11 ? pink : cyan, -1)
  for (let i = 0; i < 7; i++) {
    const x = mod(t * 0.54 + z, 287) - 205 + 20 * i
    if (Math.abs(x) > 80) continue
    beam(x - 10, 14, x + 9, 14, d, 3.3, 3.7, 0xe5f6ff, -34)
    beam(x - 9.8, 15.73, x + 8.7, 15.73, d + 0.31, 0.59, 3, 0x8bbaf5, -34)
    beam(x - 10, 12.26, x + 9, 12.26, d + 0.24, 0.38, 3, indigo, -34)
    beam(x - 10, 13, x + 9, 13, d - 0.02, 0.29, 0, 0x0082fa, -1)
    beam(x - 10, 14.55, x + 9, 14.55, d - 0.04, 1.63, 0, indigo, -34)
    for (let j = -9; j < 8; j += 2.45) {
      beam(x + j, 14.6, x + j + 2, 14.6, d - 0.07, 1.06, 0, 0x18a0fa, -1)
      beam(x + j, 14.89, x + j + 2, 14.89, d - 0.08, 0.46, 0, cyan, -1)
    }
    beam(x - 8, 12.6, x - 8, 15.44, d - 0.09, 1.65, 0, 0x4567ae, -34)
    beam(x - 8, 14.6, x - 8, 15.26, d - 0.1, 1.26, 0, cyan, -1)
    if (i === 6) {
      const nose = (u, h, r = 0) => pt(x + 9 + u, h, d + r)
      quad(nose(0, 12.1), nose(0, 16), nose(6, 13.1), nose(6, 12.1), 0xc8edff, -34)
      quad(nose(0, 16), nose(6, 13.1), nose(6, 13.1, 3.7), nose(0, 16, 3.7), indigo, -34)
      quad(
        nose(0, 15.4, -0.06),
        nose(0, 16, -0.06),
        nose(6, 13.1, -0.06),
        nose(4.8, 13.1, -0.06),
        indigo,
        -34
      )
      billboard(nose(5, 13, -0.22), 14, 6, undefined, cyan, 0.9, -9)
    }
  }
}

function arcade(scene, z, len, visible) {
  const { pt, quad, billboard, t, rail } = scene
  for (let i = 0; i <= len; i += 11) {
    const d = z + i
    if (!visible(d + 11, 206)) continue
    const tint = i % 22 ? pink : cyan
    const arc = (a, r, h = 0) => {
      const b = (Math.PI * a) / 24
      return pt(Math.cos(b) * r, 1.46 + Math.sin(b) * r, d + h)
    }
    const beat = 0.45 + 0.25 * Math.cos(i * 0.16 - t * 0.052)
    for (let k = 0; k < 24; k++) {
      const band = (r, h, v, l, col, m = -1) =>
        quad(arc(k, r, h), arc(k + 1, r, h), arc(k + 1, v, l), arc(k, v, l), col, m)
      band(10, 0, 11, 0, indigo, -34)
      band(10, 0, 10, 2.7, indigo, -34)
      band(10.17, -0.04, 10.17 + beat, -0.04, tint)
      band(9.98, 0.72, 9.98, 1.08, tint)
      if (k % 3 === 0) billboard(arc(k, 10, -0.23), 5, 5, undefined, tint, beat, -9)
      if (i < len && k > 3 && k < 20) {
        band(10.9, 2.7, 10.9, 11, indigo, -34)
        if (k % 4 === 1) band(10.86, 2.7, 10.86, 11, 0x5f6bdf)
      }
    }
    for (const s of sides) {
      scene.beam(10.55 * s, -2, 10.55 * s, 1.5, d, 1.22, 2.7, indigo, -34)
      if (i < len) rail(10.5 * s, 4, d, 10.5 * s, 4, d + 11, 0, 0.23, tint, -1)
    }
  }
}

// The elevated carriageway weaves across the track twice. Support it
// on the banks, leaving the apex and the view out of each bend clear.
const lane = (i, len) => -17 * Math.cos((tau * i) / len)
function skyway(scene, z, len, visible) {
  const { pt, t, rail, billboard, atlas } = scene
  for (let i = 0; i < 3; i++) {
    const j = mod(t * 0.6 + 61 * i, len)
    if (j > 4 && j < len - 4 && visible(z + j)) {
      const x = lane(j, len)
      billboard(pt(x, 14, z + j), 7, 7, atlas.life[5])
      billboard(pt(x, 13, z + j - 0.5), 9, 5, undefined, pink, 0.41, -9)
    }
  }
  for (let i = 0; i < len; i += 5) {
    const d = z + i
    if (!visible(d + 5)) continue
    const x = lane(i, len),
      u = lane(i + 5, len)
    rail(x - 4.5, 10, d, u - 4.5, 10, d + 5, 9, 1.7, indigo, -34)
    if (i % 10 === 0 && Math.abs(x) > 12.8) pier(scene, x, d, 10, pink)
    for (const s of sides) {
      const a = x + s * 4.51,
        b = u + s * 4.51
      rail(a, 10, d, b, 10, d + 5, 0, 2.24, indigo, -34)
      rail(a + 0.1 * s, 11, d, b + 0.1 * s, 11, d + 5, 0, 0.31, s === 1 ? pink : cyan, -1)
      const glow = mod(i + t * 0.64 * s, 33)
      rail(x + 2 * s, 9.96, d, u + 2 * s, 9.96, d + 5, 0.56, 0.01, glow < 12 ? cyan : 0x295ce9, -1)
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
