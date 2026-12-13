import { stripMargin } from './environment.js'
import { sides, tau } from './math.js'
import { insect } from './insects.js'
import { mod } from './track.js'
import { surface } from './monuments.js'

export const sections = [
  [
    [64, 55, 34, calving],
    [176, 78, 39, cableway],
    [368, 49, 31, calving],
    [471, 85, 33, glacier],
    [695, 82, 42, cableway],
    [808, 40, 38, calving],
    [975, 90, 36, glacier],
    [1105, 48, 27, calving],
    [1280, 79, 38, cableway],
    [1410, 60, 31, calving],
  ],
  [
    [65, 58, 37, eruption],
    [190, 55, 48, citadel],
    [369, 50, 36, eruption],
    [470, 70, 44, lava],
    [665, 64, 48, citadel],
    [792, 64, 40, eruption],
    [969, 68, 37, lava],
    [1086, 65, 41, eruption],
    [1281, 65, 50, citadel],
    [1391, 66, 39, eruption],
    [1566, 78, 42, lava],
  ],
  [
    [62, 68, 35, meadow],
    [186, 54, 37, grove],
    [358, 65, 36, meadow],
    [466, 72, 35, cascade],
    [681, 59, 38, grove],
    [777, 75, 34, meadow],
    [968, 75, 30, cascade],
    [1085, 58, 38, grove],
    [1273, 70, 36, meadow],
    [1397, 59, 37, grove],
    [1568, 69, 31, cascade],
    [1664, 69, 36, meadow],
  ],
]

const gold = 0xffbd45,
  cyan = 0x72fbff,
  white = 0xfff6d8,
  dark = 0x221a40
export const wave = (scene, z) => mod(scene.seed, 7999) + mod(z, scene.length)
const peak = [
    [1, 0],
    [0.86, 0.51],
    [0.71, 0.68],
    [0, 1],
  ],
  gem = [
    [0, 0],
    [0.85, 0.26],
    [1, 0.63],
    [0, 1],
  ]
// Sweep an irregular profile around a leaning axis. Radius and height
// are expressed as fractions so small shards and giant spires share cuts.
export function spire(scene, x, y, z, r, h, profile, n, col, m, lean = 0, exposed = 3) {
  const ripple = .078
  if (scene.world?.orbit) {
    let width = 0, depth = 0
    for (const [radius, k] of profile) {
      const reach = Math.abs(r * radius) * (1 + ripple)
      depth = Math.max(depth, reach)
      width = Math.max(width, Math.abs(x + lean * k) + reach)
    }
    if (stripMargin(scene.world, z - depth, z + depth) > width) return
  }
  // Ends that converge to a point, meet another solid or sit below the
  // ground need no extra faces. Inverted hanging shapes use the same rule.
  const first = profile[0], last = profile.at(-1)
  const caps = (first[0] > 1e-6 && y + first[1] * h > 0 ? 1 : 0)
    | (last[0] > 1e-6 && y + last[1] * h > 0 ? 2 : 0)
  const local = { pt: (u, v, d) => scene.pt(u + x, v + y, d), quad: scene.quad }
  surface(
    local,
    z,
    profile.length - 1,
    n,
    (u, v) => {
      const [radius, k] = profile[Math.round(v * (profile.length - 1))]
      const a = u * tau + x
      const w = r * radius * (1 + ripple * Math.sin(3 * a + x))
      return [lean * k + w * Math.cos(a), h * k, w * Math.sin(a)]
    },
    col,
    m,
    caps & exposed
  )
}
export function glow({ billboard, pt }, x, y, z, r, col, a = 0.72) {
  billboard(pt(x, y, z), r, r, undefined, col, a, -9)
}
function cluster({ plant, atlas }, i, x, z, h) {
  x = Math.sign(x) * Math.max(11 + h * 0.51, Math.abs(x))
  plant(x, null, z, atlas.wilds[i], Math.sign(x) * h)
}

function calving(scene, z, len, visible) {
  const { t, pt, billboard } = scene
  const phase = wave(scene, z)
  for (let j = 0; j < 9; j++) {
    const d = z + (j * len) / 9
    if (!visible(d + 8, 245)) continue
    const s = j % 2 ? -1 : 1,
      x = (19 + 3 * Math.sin(j + phase)) * s
    spire(
      scene,
      x,
      -4,
      d,
      5.4,
      26 + 8 * Math.cos(j * 3.85 + phase),
      peak,
      6,
      0x76d5ff,
      -41,
      s * (2 + Math.cos(j) * 5)
    )
    spire(scene, x + 9 * s, -5, d + 6, 6, 18 + 7 * Math.sin(j * 7), peak, 5, 0xc4f7ff, -41, 3 * s)
    cluster(scene, 1, s * 12.5, d - 2, 4.6)
    // Shards break free in a travelling wave. Snow blooms on impact.
    const f = mod(phase + j * 18 + t, 114) / 114
    const y = 24 - 28 * f * f
    if (y > -2) spire(scene, s * (16 - 3 * f), y, d - 3, 1.05, 5, gem, 5, cyan, -41, 2 * Math.cos(5 * f))
    else
      for (let i = -3; i <= 3; i++)
        billboard(pt(s * 13 + i, 1 + Math.sin(i + f * 40), d - 4), 3, 3, undefined, 0xe9fbff, 0.48, -4)
  }
}
function glacier(scene, z, len, visible) {
  const { t } = scene
  if (visible(z + 12)) {
    for (const s of sides) {
      for (let j = 0; j < 5; j++) {
        const x = s * (17 + 4.7 * j)
        spire(
          scene,
          x,
          -5,
          z + j,
          5.4,
          35 + 10 * Math.cos(j * 5 + s),
          peak,
          7,
          j % 2 ? 0xb8eaff : 0x67b6fb,
          -41,
          s * (j - 3) * 2
        )
      }
    }
    surface(
      scene,
      z,
      8,
      12,
      (u, v) => {
        const a = tau * u
        return [(v - 0.5) * 30, 17.3 + (5 + Math.cos(v * 19)) * Math.cos(a), 5 + 6 * Math.sin(a)]
      },
      0x78c7ff,
      -41
    )
  }
  for (let j = 0; j < 10; j++) {
    const step = len / 10,
      d = z + j * step
    if (!visible(d + step, 234)) continue
    surface(
      scene,
      z,
      2,
      13,
      (u, v) => {
        const a = u * Math.PI,
          b = j + v
        const r = 13 + Math.sin(b * 3.7 + u * 19) + 0.48 * Math.cos(13 * u - 6 * b)
        return [Math.cos(a) * r, Math.sin(a) * r - 0.6, b * step]
      },
      0x45a3de,
      -41
    )
    for (const s of sides) {
      const x = s * (2 + 5 * Math.abs(Math.sin(j * 2 + s)))
      spire(scene, x, 13.1, d, 1.1, -4.85 + Math.sin(mod(d, scene.length)) * 0.8, peak, 5, 0xa6faff, -41)
      spire(scene, s * 11.5, -1, d, 1.4, 7 + 3 * Math.sin(j), peak, 6, 0x5ce4fb, -41)
      glow(scene, 10.5 * s, 3, d - 1, 12, j % 2 ? 0xc081ff : cyan, 0.55 + 0.24 * Math.sin(t * 0.034 + j))
    }
  }
}

function cableway(scene, z, len, visible) {
  const { beam, t, rail } = scene
  const d = z + len * 0.44,
    phase = wave(scene, z)
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const b = z + 6 + len * 0.34 * i
      if (!visible(b + 8, 235)) continue
      if (i === 1) {
        const x = s * 18
        beam(x, -3, x, 21, d - 0.74, 1.7, 1.48, dark, -34)
        for (const k of sides) beam(x, 16, x + 4 * k, 20, d - 0.56, 1.1, 1.1, dark, -34)
        beam(x - 5, 20, x + 5, 20, d - 0.76, 1.1, 1.52, white, -34)
        rail(x - 0.7, 19.64, d - 3.6, x - 0.7, 19.64, d + 3.6, 1.4, 0.82, dark, -34)
      } else {
        const cabin = (i === 0) === (s === 1)
        const spread = Math.sin(phase + i + s)
        cluster(
          scene,
          cabin ? 2 : 0,
          s * (cabin ? 20 : 16),
          b + 4 + 3.5 * spread,
          (cabin ? 14 : 11) + spread
        )
        cluster(scene, cabin ? 0 : 1, s * 14, b - 4 + spread, (cabin ? 8 : 5) - spread)
      }
    }
  }
  if (!visible(d + 8)) return
  for (const s of sides) {
    const a = d + s * 3
    const height = (x) => 14.8 + 0.0145 * Math.min(x * x, 405) + 0.026 * Math.abs(x)
    // Carry the line out over the fjord to a terminal at either end.
    const end = s * 69
    beam(end - 4, -10, end - 4, 22, d - 3.6, 2.3, 7.2, dark, -34)
    beam(end - 8, 20, end + 8, 20, d - 6, 8, 12, 0x35538e, -34)
    beam(end - 8, 24, end + 8, 24, d - 6.5, 0.95, 13, white, -34)
    for (let j = -6; j <= 6; j += 3) beam(end + j - 1, 21, end + j + 1, 21, d - 6.12, 2.8, 0.1, gold, -1)
    for (let x = -69; x <= 66; x += 3) beam(x, height(x), x + 3, height(x + 3), a, 0.17, 0.16, dark, -34)
    for (let i = 0; i < 3; i++) {
      const x = mod(s * t * 0.19 + phase + i * 46 + s * 9, 138) - 69
      const y = height(x),
        c = i === 0 ? gold : s > 0 ? 0xff4661 : 0x088cbc
      const u = x + 0.27 * Math.sin(t * 0.054 + i)
      beam(x, y, u, y - 2, a, 0.34, 0.29, dark, -34)
      beam(u - 3, y - 4, u + 3, y - 4, a - 1.53, 4, 3.2, c, -34)
      beam(u - 3, y - 2, u + 3, y - 2, a - 1.63, 0.54, 3.4, white, -34)
      beam(u - 3, y - 4.07, u + 3, y - 4.07, a - 1.64, 2.22, 3.43, dark, -34)
      for (let k = -2; k <= 2; k += 2) {
        beam(u + k - 0.79, y - 4, u + k + 0.79, y - 4, a - 1.72, 1.46, 0, 0xffdf72, -1)
        glow(scene, u + k, y - 4, a - 1.8, 3, gold)
      }
    }
  }
}

const ember = 0xff5431,
  basalt = 0x514266
const column = [
  [1, 0],
  [0.85, 0.73],
  [0.83, 0.94],
  [0.7, 1],
  [0, 1],
]

function eruption(scene, z, len, visible) {
  const { t, pt, billboard } = scene
  const phase = wave(scene, z)
  const side = phase % 2 ? 1 : -1
  const d = z + len * 0.47
  for (let i = 0; i < 9; i++) {
    const b = z + i * len * 0.11
    if (!visible(b + 6, 237)) continue
    const k = Math.sin(phase + 3 * i)
    spire(scene, -side * (16 + 2 * k), -4, b, 3.69, 18 + k * 9, column, 6, basalt, -42, -side * 4)
    cluster(scene, i % 3 === 1 ? 3 : 4, -side * 12.8, b, 5 + 3 * Math.abs(k))
  }
  if (!visible(d + 15, 254)) return
  const x = side * 26
  spire(
    scene,
    x,
    -3,
    d,
    14,
    21,
    [
      [1, 0],
      [0.7, 0.4],
      [0.43, 0.58],
      [0.31, 1],
      [0, 0.92],
    ],
    13,
    basalt,
    -42
  )
  for (let i = -2; i <= 2; i++) {
    surface(
      scene,
      d,
      7,
      2,
      (u, v) => {
        const a = 0.43 * i + 0.17 * (u - 0.5) + 0.043 * Math.cos(v * 9 + i)
        const r = 3.5 + 10 * v
        return [x + Math.sin(a) * r, 18.3 - 18 * v, -Math.cos(a) * r]
      },
      ember,
      -43
    )
  }
  // The same outburst launches a fan of embers and larger molten rocks.
  // Their parabolas land well outside the opposite barrier.
  for (let i = 0; i < 26; i++) {
    const f = mod(phase + t + i * 4, 141) / 141
    const a = Math.sin(9 * i + phase)
    const b = d + Math.cos(5 * i) * 13 * f
    const u = x - side * (49 + a * 5) * f,
      h = 18 * (1 - f) + 4 * f * (1 - f) * (11 + 8 * Math.abs(a))
    if (i % 4 === 0) spire(scene, u, h - 0.8, b, 1.16, 1.95, gem, 6, 0xff8337, -43)
    billboard(pt(u, h, b), 0.92, 0.92, undefined, 0xffec76, 1, -4)
    glow(scene, u, h, b - 0.56, 7, ember)
    if (i < 12)
      billboard(
        pt(x + f * 7 + Math.sin(i), 17 + f * 31, d),
        7 + 8 * f,
        7 + 8 * f,
        undefined,
        0x412444,
        0.62 * (1 - f),
        -4
      )
  }
  cluster(scene, 4, side * 14, d - 8, 7)
  glow(scene, x, 19, d - 3, 24, ember, 0.93)
}

function citadel(scene, z, len, visible) {
  const { t, pt, beam, quad } = scene
  const d = z + len * 0.35
  if (!visible(d + 28)) return
  const phase = wave(scene, z)
  const tower = [
    [1, 0],
    [0.87, 0.29],
    [0.71, 0.84],
    [0.94, 0.9],
    [0.94, 1],
    [0, 1],
  ]
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const x = s * (16 + i * 10),
        b = d + 5 + 9 * i
      const h = [27, 19, 32][i]
      spire(scene, x, -4, b, 5.7, h + 4, tower, 10, basalt, -42)
      spire(
        scene,
        x,
        h,
        b,
        4.8,
        13,
        [
          [1, 0],
          [0.42, 0.44],
          [0, 1],
        ],
        10,
        0x92163e,
        -42
      )
      beam(x, h + 11, x, h + 17, b, 0.28, 0.4, gold)
      const flag = (k, v) => pt(x + k * 1.32, h + 16.7 - v + Math.sin(k + t * 0.059) * k * 0.19, b)
      for (let a = 0; a < 4; a++)
        quad(flag(a, 0), flag(a + 1, 0), flag(a + 1, 1.9), flag(a, 1.9), 0xfb2457, -35)
      for (let k = -1; k <= 1; k++) {
        beam(x + k * 2, h - 10, x + k * 2, h - 5, b - 4.9, 0.69, 0.54, gold, -1)
        beam(x + k * 2, h - 9, x + k * 2, h - 5.4, b - 5.1, 0.29, 0.44, 0xffffad, -1)
      }
      for (let k = 0; k < 8; k++) {
        const a = k * 0.7854
        const u = x + 4.26 * Math.cos(a)
        beam(u, h - 0.4, u, h + 1.6, b + 4.26 * Math.sin(a), 1.64, 1.4, basalt, -34)
      }
      if (!i) glow(scene, x, h - 8, b - 5.4, 10, ember)
    }
    for (const depth of [.12, 7.88]) {
      const row = scene.plane(d + depth)
      quad(row(11 * s, 6.9), row(11 * s, 16), row(0, 16), row(0, 15), 0x413159, -31)
    }
    beam(10.7 * s, 6.9, 0, 15.1, d - 0.08, 2.48, 8, basalt, -34)
    beam(10.7 * s, 6.9, 0, 15.1, d - 0.15, 0.26, 0, ember, -1)
    beam(13 * s, -2, 13 * s, 20, d, 4.68, 8, dark, -34)
    beam(10.86 * s, 1, 10.86 * s, 19, d - 0.25, 0.66, 0.67, gold, -34)
    cluster(scene, 3, 21 * s, d - 4, 13)
    cluster(scene, 4, 13 * s, d - 6, 5.8)
  }
  beam(-16, 18, 16, 18, d, 5.7, 8, basalt, -34)
  for (let i = -5; i <= 5; i++) beam(i * 2.6, 20, i * 2.6, 22, d, 1.53, 5, basalt, -34)
  const y = 11.57 + 2.35 * Math.sin(t * 0.029 + phase)
  beam(-12, y, 12, y, d - 0.71, 0.64, 1.25, ember, -34)
  for (let x = -10; x <= 10; x += 2) {
    beam(x, y - 0.15, x, 18, d - 0.56, 0.42, 1.1, dark, -34)
    const tip = pt(x, y - 1.85, d - 0.81)
    quad(pt(x - 0.62, y, d - 0.81), pt(x + 0.62, y, d - 0.81), tip, tip, gold, -34)
  }
  for (const s of sides) {
    beam(0, 15.3, 3 * s, 18, d - 0.2, 0.48, 0.4, gold, -34)
    beam(3 * s, 18, 0, 21, d - 0.2, 0.48, 0.4, gold, -34)
  }
  glow(scene, 0, 18, d - 0.9, 12, ember)
  spire(scene, 0, 16, d - 0.95, 1.1, 4.1, gem, 7, ember, -43)
}

// Both vertical flows use local coordinates so the curtain and spray
// stay attached to the ledge through crests and tight turns.
function lava(scene, z, len, visible) {
  cascade(scene, z, len, visible, true)
}
function cascade(scene, z, len, visible, hot = false) {
  const { t, beam, billboard, pt } = scene
  const color = hot ? ember : cyan
  const phase = wave(scene, z)
  const d = z + len * 0.36
  if (!visible(d + 23)) return
  for (const s of sides) {
    const h = hot ? 17 : s > 0 ? 27 : 19
    for (let i = 0; i < 5; i++) {
      const x = s * (16 + 5 * i),
        b = d + i
      spire(scene, x, -4, b, 5.2, h + 6 + 4 * Math.sin(i), column, 7, hot ? basalt : 0x566e6d, -42)
      if (!hot) {
        if (i % 2) cluster(scene, 8, x, b + 8, 32 + Math.cos(i) * 7)
        spire(scene, x, h + 0.62, b - 2, 6, 6, gem, 9, 0x589913, -44)
        cluster(scene, 7, x, b - 12, 4.1)
      }
    }
    if (hot) {
      beam(s * 16, 12, 0, 16, d, 3, 7, basalt, -34)
      beam(s * 16, 13.52, 0, 17.52, d - 0.1, 0.42, 6.4, ember, -1)
      for (let i = 0; i < 9; i++) {
        const x = s * (1 + i * 1.6)
        const drop = mod(phase + t * 0.7 + i * 8, 64) / 64
        const y = 14.8 - i * 0.4 - drop * drop * 3
        spire(scene, x, y, d - 0.43, 0.4, 3 * drop * drop + 1.3, gem, 6, ember, -43)
        glow(scene, x, y, d - 0.74, 4, ember, 0.53)
      }
    }
    for (let i = 0; i < 3; i++) {
      const x = s * (16 + i * 6),
        b = d - 2 + i
      surface(
        scene,
        b,
        10,
        5,
        (u, v) => {
          const y = (h + 1.3 * Math.sin(i * 3.4 + s)) * (1 - v)
          const f = Math.cos(6 * u + v * 9 + t * 0.043)
          return [x + (u - 0.5) * (hot ? 3.7 : 5.8) + f * 0.27, y, -2.35 - 5.6 * Math.sqrt(v) + 0.35 * f]
        },
        color,
        hot ? -43 : -46
      )
      glow(scene, x, 4, b - 8, 16, color)
      for (let k = 0; k < 19; k++) {
        const f = mod(k * 19 + t, 49) / 49
        const px = x + Math.sin(k * 6.91) * f * 4,
          py = f * (1 - f) * 16
        billboard(pt(px, py, b - 9 - 2 * f), 1 + f, 1 + 2 * f, undefined, hot ? gold : white, 1 - f, -4)
      }
    }
    cluster(scene, hot ? 4 : 7, 12 * s, d - 12, 6)
  }
}

// Wings fold around the spine while the flock climbs through the canopy.
function flock(scene, z) {
  const { t, quad, pt } = scene
  const phase = wave(scene, z)
  for (let j = 0; j < 16; j++) {
    // Complete a return arc instead of snapping across the canopy.
    const a = (phase + t + 6 * j) * Math.PI / 192
    const x = 24 * Math.cos(a) + Math.sin(phase + j) * 2
    const h = 11 + 1.9 * Math.cos(3 * j + 2 * a) + 0.66 * Math.sin(8 * a)
    const d = z + Math.sin(j) * 6 + 2 * Math.sin(4 * a)
    const color = [0xff9b11, 0xff4699, 0x4bf9ea][j % 3]
    const center = pt(x, h, d)
    insect(quad, center, pt(x + 1, h, d), 1.42, -24 * Math.sin(a),
      12 - 3.8 * Math.sin(3 * j + 2 * a) + 5.28 * Math.cos(8 * a), 8 * Math.cos(4 * a),
      Math.sin(t * 0.194 + j), 0.32 * Math.cos(a), color, gold)
    scene.billboard(center, 3.1, 3.1, undefined, color, 0.48, -9)
  }
}

function meadow(scene, z, len, visible) {
  const { t } = scene
  const cap = [
    [0.05, 0.13],
    [0.52, 0.09],
    [0.81, 0.025],
    [0.96, 0],
    [1, 0.14],
    [0.97, 0.36],
    [0.87, 0.62],
    [0.67, 0.84],
    [0.39, 0.99],
    [0, 1.04],
  ]
  const stem = [
    [1, 0],
    [0.81, 0.22],
    [0.73, 0.48],
    [0.59, 0.78],
    [0.94, 0.85],
    [0.68, 0.86],
    [0.85, 1],
  ]
  const phase = wave(scene, z)
  for (let j = 0; j < 7; j++) {
    const d = z + (j * len) / 7
    if (!visible(d + 10, 256)) continue
    const s = j % 2 ? 1 : -1
    const a = Math.sin(phase * 3 + j * 4),
      h = 13 + 4 * a,
      r = h * 0.63
    const x = s * (15.7 + Math.cos(j))
    const lean = -s * (2.5 + Math.cos(t * 0.027 + j) * 1.28)
    spire(scene, x, -2, d, 3.3, h + 3.72, stem, 11, 0xffd395, -44, lean, 0)
    spire(scene, x + lean, h, d, r, r * 0.77, cap, 19, [0xfd224e, 0xc83af3, 0xff7827][j % 3], -45, 0, 0)
    glow(scene, x + lean, h - 0.27, d - 1, r * 1.5, gold)
    cluster(scene, j % 3 === 0 ? 6 : 7, x, d - 4, 6 + Math.sin(j))
    for (let k = 0; k < 10; k++) {
      const f = mod(k * 19 + t, 91) / 91
      const u = x + s * 5 * Math.sin(0.03 * t + k)
      const y = h * (1 - f)
      scene.billboard(scene.pt(u, y, d - 3.9), 0.25, 0.25, undefined, white, 1, -4)
      glow(scene, u, y, d - 3.9, 2.3, gold)
    }
  }
  if (visible(z + len * 0.55, 146)) flock(scene, z + len * 0.5)
}

function grove(scene, z, len, visible) {
  const { beam, t } = scene
  const d = z + len * 0.42
  if (!visible(d + 26)) return
  for (const s of sides) {
    const x = 18 * s
    spire(
      scene,
      x,
      -3,
      d,
      7.6,
      51,
      [
        [1, 0],
        [0.65, 0.25],
        [0.59, 0.73],
        [0.38, 1],
      ],
      15,
      0xab542b,
      -44,
      s * 2.4
    )
    for (let j = 0; j < 4; j++) {
      const u = (24 + j * 4.3) * s
      cluster(scene, 8, u, d + j * 6, 32 + 8 * Math.sin(s + j))
      spire(scene, s * (6 + j * 6), 24 - 2 * Math.sin(s + j), d + j * 1.7, 9, 11, gem, 10, 0x539718, -44)
      beam(x, 15, 4 * s, 30, d + j, 3.9, 4, 0x784226, -33)
    }
    for (let j = 0; j < 12; j++) {
      const a = j * 0.38 + s
      const vine = (u) => x + 4.2 * Math.sin(u)
      const h = 5 + j * 1.92
      beam(vine(a), h, vine(a + 0.38), h + 1.92, d - 5.36, 0.34, 0.43, 0x46952a, -34)
      if (j % 2 === 0)
        scene.plant(vine(a), h, d - 5.32, scene.atlas.wilds[7], 2.9, 2.8)
    }
    for (let k = 0; k < 3; k++) {
      const h = 4 + k * 4
      beam(x - 2 * s, h - 0.24, x - 2 * s, h + 2.23, d - 5.8, 1.55, 1, 0x552c21, -33)
      beam(x - 2 * s, h, x - 2 * s, h + 2, d - 5.9, 0.97, 0.15, gold, -1)
      beam(x - 2.76 * s, h + 1, x - 1.24 * s, h + 1, d - 5.96, 0.16, 0.17, 0x552c21, -33)
      glow(scene, x - 2 * s, h + 1, d - 6.11, 6, gold)
    }
    cluster(scene, 7, x - s * 3, d - 6, 6.8)
  }
  const sag = (x) => 14 + x * x * 0.012
  for (let x = -14; x < 14; x += 2) {
    const y = sag(x),
      v = sag(x + 2)
    beam(x, y, x + 2, v, d - 1, 0.48, 5, 0xab582b, -33)
    beam(x, y, x, y + 2, d - 1, 0.15, 0.32, 0x553e21, -33)
    beam(x, y + 2, x + 2, v + 2, d - 1, 0.21, 0.31, 0x417a19, -33)
    const h = y - 3 - 1.61 * Math.cos(4 * x + wave(scene, z))
    const u = x + 0.73 * Math.sin(t * 0.047 + x)
    beam(x, y, u, h, d - 0.85, 0.13, 0.18, 0x5cab21, -1)
    if (x % 4 === 0) {
      spire(scene, u, h - 1.2, d - 1, 0.87, 2.46, gem, 8, 0xffce47, -1)
      glow(scene, u, h, d - 1.8, 6, gold)
    } else {
      scene.plant(u, h - 1.3, d - 0.8, scene.atlas.wilds[7], 1.7)
    }
  }
  if (visible(d + 14, 159)) flock(scene, d + 6)
}

export const expansionMaterial = `
// @glsl
vec3 formation(int m, vec3 col){
  vec3 n=normalize(cross(dFdx(view),dFdy(view)));
  if(dot(n,view)>0.) n=-n;
  float bright=max(dot(n,lightDir),0.);
  vec2 p=vec2(normal.x+.62*normal.z,normal.y);
  vec3 ray=reflect(normalize(view),n);
  if(m==-41){
    vec3 ice=mix(tile(8,p*.096),tile(8,normal.zy*.091),.32);
    col=col*(ice*.84+.25)*(.61+bright*.44);
    col+=vec3(.13,.42,.57)*pow(max(0.,1.-abs(dot(n,normalize(view)))),2.);
    col+=vec3(.01,.19,.19)*sin(p.y*.36+normal.z*.25+clock*.022);
    col+=vec3(.49,.63,.76)*smoothstep(.43,.99,n.y)+.23*pow(abs(ray.y),7.);
  }
  if(m==-42){
    float grit=tile(7,p*.092).g-.42;
    col*=vec3(.68,.6,.76)+bright*.73+grit*.79;
    if(col.b>col.g) col+=vec3(.85,.085,.019)*smoothstep(.14,.34,-grit);
    float fissure=tile(7,p*.045).g;
    col*=.84+.45*fissure;
    col+=vec3(.22,.058,.01)*max(0.,-n.y);
  }
  if(m==-43||m==-46){
    vec2 flow=p*vec2(.18,.09);
    flow.y+=clock*.015;
    vec3 q=tile(3,flow);
    float stream=sin(p.x*7.+q.g*4.+normal.z+sin(p.y*.61+clock*.031));
    float f=.62*q.g+.28*q.r+.14*stream+.12*sin(normal.x*4.+sin(normal.y+clock*.043));
    if(m==-43) col=vec3(1.,.09,.008)+vec3(.26,1.1,.24)*smoothstep(.31,.87,f);
    else col=vec3(.14,.62,.81)+vec3(.84,.53,.35)*smoothstep(.14,.87,f);
  }
  if(m==-44){
    if(col.g>col.r) col*=.23+tile(6,p*.08).g*1.54+n.y*.27;
    else if(col.r>.9){
      float fiber=tile(1,p.yx*vec2(.031,.085)+.53).g;
      col*=.42+.39*fiber+.57*bright;
      col+=vec3(.37,.22,.07)*smoothstep(7.,12.,p.y);
    } else {
      float bark=tile(1,p.yx*vec2(.019,.23)+.37).g;
      col*=.43+.88*bark+.31*bright;
    }
  }
  if(m==-45){
    float a=atan(normal.z,normal.x);
    float h=atan(normal.y*1.38,length(normal.xz));
    if(n.y<-.06) {
      float ribs=.82+.16*cos(a*41.)+.095*cos(a*23.);
      col=vec3(1.34,.68,.14)*ribs;
      col+=vec3(.12,.28,.06)*smoothstep(.06,.22,h);
    }else{
      vec2 dots=vec2(a*2.22817,h*2.91);
      dots.x+=.5*floor(dots.y);
      float radius=.197+.081*sin(floor(dots.x)*2.3+floor(dots.y)*.9);
      float f=length(fract(dots)-.5);
      col=mix(vec3(1.,.94,.79),col,smoothstep(radius-.02,radius+.02,f));
      vec3 dome=normalize(normal*vec3(1.,1.55,1.));
      col*=.65+.54*max(0.,dot(dome,lightDir));
      col+=vec3(.4,.17,.04)*(1.-smoothstep(0.,.3,h));
      col+=.31*pow(max(0.,dot(dome,normalize(lightDir-normalize(view)))),13.);
    }
  }
  return col;
// @endglsl
}`
