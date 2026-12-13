import { sides, tau } from './math.js'
import { smoothSkin } from './grin.js'

const eyeDepth = 0.65
export const eyeSquash = 0.45,
  eyeTilt = 0.36

// The cornea, gaze and lid all pivot about the same socket. Flip's eyes
// sit higher and farther apart, in raised domes over the head.
export const eyeCenter = (id, side) =>
  id === 11 ? [side * 0.449, 0.38, 0.57] : [side * 0.34, 0.005, eyeDepth]

// Aperture angle, iris width and lashes shape each driver's resting expression.
const looks = [
  [0.82, 0.54, 1],
  [0.12, 0.62, 4],
  [0, 0.64, 0],
  [1, 0.56, 3],
  [0.93, 0.55, 0],
  [0.22, 0.59, 2],
  [0.54, 0.58, 1],
  [0.88, 0.54, 3],
  [0.09, 0.653, 3],
  [0.37, 0.625, 3],
  [0.97, 0.548, 0],
  [0.02, 0.689, 0],
]

export function eyes(m) {
  const { id, detail, p, mix } = m
  const [focus, size, lashes] = looks[id]
  const frog = id === 11
  const scale = frog ? 1.27 : 1
  const ink = 0x25172b
  const under = id === 2 ? p.shade : smoothSkin(id) ? p.fur : mix(p.cream, p.fur, id === 3 || id === 7 ? 0.48 : 0)
  const over = id === 2 ? p.shade : id === 6 ? p.cream : p.fur
  const { sin, cos, sqrt, PI } = Math
  const tx = cos(eyeTilt),
    tz = sin(eyeTilt)
  const tilt = 0.05 + 0.21 * focus,
    top = (u) => (frog ? 1.27 : 1.03) + (-0.46 + 0.82 * (u - 0.5)) * focus,
    low = frog ? -1.04 : -0.62
  const lift = (s) => s < 0 && (id === 0 || id === 5 || id === 6 || id === 8 || id === 10)
  const cx = cos(tilt),
    cy = sin(tilt)
  const rings = [
    [0, 0.59, 0.65, 0.88, 1],
    [0, 0.54, 0.59, 0.62, 0.8, 0.91, 0.95, 1],
    [0, 0.38, 0.55, 0.59, 0.615, 0.72, 0.83, 0.92, 0.946, 0.99, 1],
  ][detail]
  const step = (v) => rings[Math.round(v * (rings.length - 1))]
  const tint = (u, v, x, y) => {
    const r = step(v),
      h = (y - (frog ? 0.38 : 0.005)) / (0.226 * scale)
    if (r <= 0.59) return mix(0x0e081d, 0x392542, 0.32 + h * 0.54)
    if (r > 0.93) return mix(0x17122b, p.iris, 0.18)
    const gleam = sin(7 * u * tau) ** 2 * 0.07
    return mix(mix(p.iris, 0xffef9d, -0.52 * h + gleam), ink, h + 0.12 + (r < 0.68 ? 0.29 : 0))
  }
  const white = (u, v) => mix(0xfffcfa, 0x756381, v ** 4 * (detail ? 0.78 : 1) + (u - 0.5) ** 2 * 0.85)

  for (const s of sides) {
    const side = s < 0 ? 'L' : 'R',
      eye = 'eye' + side,
      iris = 'iris' + side
    // The iris follows the same ellipsoid as the whites, tucked behind both lids.
    const [ox, oy, oz] = eyeCenter(id, s)
    const at = (x, y, z) => [s * (s * ox + scale * x * tx + scale * z * tz), oy + scale * y, oz + scale * z * tx - scale * x * tz]
    if (frog) {
      m.ball('head', 'gloss', (u,v) => mix(p.shade, p.fur, 0.7 + v * 0.32),
        [s * 0.43, oy, 0.354], [0.355, 0.374, 0.262], { cols: 22, rows: 16 })
    }
    if (id >= 8 && detail) {
      const blink = Array.from({length:7}, (_, i) => {
        const t = (i-3)/3, h = 1-t*t
        return [...at(t*0.151, 0.042*h-0.022, 0.042+0.021*h), 0.016*h**0.51]
      })
      m.tube('head','rubber',ink,blink,{cols:6,steps:2})
    }
    const arc = (u, a, r = 0.217, extra = 0) => {
      const f = (u - 0.5) * PI,
        x = sin(f) * r,
        y = cos(f) * sin(a) * r
      return at(x * cx - y * cy, x * cy + y * cx, cos(f) * (eyeSquash * r * cos(a) + extra))
    }
    m.patch(eye, 'eye', white, 22, 12, (u, v) => arc(u, low - 0.12 + (top(u) - low + 0.24) * v), {
      flip: s < 0,
    })
    for (const upper of [true, false]) {
      const edge = upper ? over : under
      // Preserve clearance over the iris through a blink, even on the coarsest mesh.
      const clearance = detail ? (upper ? 0.014 : 0.007) : 0.018
      m.patch(
        eye,
        smoothSkin(id) ? 'gloss' : 'fur',
        (u, v) => mix(edge, ink, (1 - v) ** 4 * (upper ? 0.28 : 0.025)),
        22,
        detail ? 4 : upper ? 9 : 6,
        (u, v) => {
          const a = upper ? top(u) : low
          return arc(u, a + ((upper ? 1.82 : -1.57) - a) * v, 0.227, clearance * (1 - v))
        },
        { flip: upper ? s < 0 : s > 0 }
      )
    }

    // Polar rings on a convex cornea keep the pupil and dark outer rim crisp
    // even when the mesh is simplified across the track.
    const point = (x, y, r = 0.226) => {
      const z = sqrt(1 - x * x - y * y)
      return at(r * (0.968 * x - 0.25 * z), r * y, r * eyeSquash * (0.25 * x + 0.968 * z))
    }
    m.patch(
      iris,
      'eye',
      tint,
      [10, 17, 28][detail],
      rings.length - 1,
      (u, v) => {
        const r = step(v)
        const flat = frog ? 0.57 + 0.43 * Math.min(1, Math.max(0, (r - 0.59) * 3)) : 1
        return point(cos(u * tau) * size * r, sin(u * tau) * (size + 0.069) * r * flat)
      },
      { fixed: true, wrapU: true, flip: s > 0 }
    )
    const glint = (color, x, y, r, cols) =>
      m.patch(
        iris,
        'light',
        color,
        cols,
        2,
        (u, v) => point(x + cos(u * tau) * r * v, y + sin(u * tau) * r * v, 0.229),
        { wrapU: true, flip: s > 0 }
      )
    glint(0xfffefd, -0.124 * s, 0.219 - 0.036 * focus, 0.113, 14)
    if (!detail) continue
    glint(0xb9efff, 0.246 * s, -0.244, 0.042, 8)

    const rim = (u) => arc(u, top(u), 0.226, 0.017)
    const lid = Array.from({ length: 11 }, (_, i) => [
      ...rim(i * 0.1),
      i === 10 || !i ? 0 : 0.014 + sin((i - 4) * 0.37) * 0.006,
    ])
    m.tube(eye, 'rubber', ink, lid, { cols: 8 })
    for (let i = 0; i < lashes; i++) {
      const [x, y, z] = rim(0.883 - i * 0.055)
      m.tube(
        eye,
        'rubber',
        ink,
        [
          [x, y, z, 0.015],
          [x + s * 0.039, y + 0.008 + i * 0.004, z + 0.007, 0.012],
          [x + s * (0.071 - i * 0.012), y + 0.046 + i * 0.01, z + 0.013, 0],
        ],
        { cols: 6 }
      )
    }

    const brow = (x, y, r) => {
      if (frog) {
        const a = (x - 0.34) * 0.86
        const h = 0.286 + y - 0.292
        return [
          ox + s * a,
          oy + h,
          0.354 + 0.262 * sqrt(Math.max(0, 1 - ((a + 0.019) / 0.355) ** 2 - (h / 0.374) ** 2)),
          0.84 * r,
        ]
      }
      x = 0.34 + (x - 0.34) * (0.83 + 0.17 * focus)
      if (lift(s)) y += 0.014
      return [
        s * x,
        y,
        0.765 * sqrt(1 - (x / 0.87) ** 2 - (y / 0.815) ** 2) + (r ? 0.005 : -0.007),
        r * (0.8 + 0.2 * focus),
      ]
    }
    m.tube(
      'brow' + side,
      'fur',
      mix(ink, p.shade, 0.27),
      [
        brow(0.122, 0.227 - 0.126 * focus, 0),
        brow(0.176, 0.255 - 0.133 * focus, 0.026),
        brow(0.348, 0.29 - 0.04 * focus, 0.021),
        brow(0.486, 0.255 + 0.03 * focus, 0.014),
        brow(0.554, 0.204 + 0.052 * focus, 0),
      ],
      { cols: 9 }
    )
  }
}
