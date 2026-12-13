import { sides, tau } from './math.js'
// Flip's eyes sit where the other racers keep their glasses. Run padded
// headphones over the crown and carry the mic on the left earpiece.
function headphones(m) {
  const { detail, p: { band, suit, scarf }, mix } = m
  const ink = 0x1a1330, gold = 0xffaf13
  m.patch('head', 'leather', (u) => mix(suit, scarf, Math.abs(Math.sin(u * tau)) ** 12),
    14, 26, (u, v) => {
      const a = Math.PI * (v - 0.5)
      const b = tau * u
      const pad = 0.065 * Math.cos(b)
      return [(0.883 + pad) * Math.sin(a), (0.855 + pad) * Math.cos(a), -0.1 + 0.156 * Math.sin(b)]
    }, { wrapU: true })
  for (const s of sides) {
    const part = s < 0 ? 'earL' : 'earR'
    const cup = (material, color, x, r, depth) =>
      m.ball(part, material, color, [s*x, 0.062, -0.128], [r, depth, r],
        {cols: 18, rows: 14, rot: [0,0,Math.PI/2]})
    cup('leather', ink, 0.88, 0.323, 0.144)
    cup('gloss', band, 0.975, 0.285, 0.135)
    cup('gloss', gold, 1.047, 0.241, 0.092)
    cup('rubber', ink, 1.083, 0.213, 0.074)
    if (!detail) continue
    for (let i=-2;i<=2;i++) {
      const x = s * (1.164 - 0.007 * i * i)
      const h = [0.052,0.108,0.077,0.122,0.045][i+2]
      const z = -0.128 + i * 0.059
      m.tube(part, 'light', 0xbaff35,
        [[x,0.062-h,z,0],[x,0.078-h,z,0.017],[x,0.046+h,z,0.017],[x,0.062+h,z,0]],
        {steps: 1, cols: 6})
    }
  }
  m.tube('earL','rubber',ink,[
    [-1.04,0.026,0.02,0.034],
    [-0.99,-0.164,0.423,0.032],
    [-0.84,-0.243,0.686,0.028],
    [-0.557,-0.253,0.806,0.025],
  ])
  m.ball('earL','velvet',ink,[-0.54,-0.253,0.811],[0.125,0.083,0.092],{cols:14,rows:10})
}

// The strap, its adjusters and both lens seats follow the same skull curvature.
// The larger ridges stay in silhouette when the karts are seen from behind.
export function glasses(m) {
  const { detail, id, mix } = m
  if (id === 11) return headphones(m)
  const { band } = m.p
  const tint = [0x2558ca, 0xd54ac3, 0xd98522, 0x14917d, 0x2768d2, 0xe77926, 0xf8a801, 0x743bd3, 0x0098b4, 0x0d7147, 0xe3440d][id]
  const twoTone = id === 2 || id === 3 || id === 10
  const dark = 0x1c182c
  const silver = id === 9 ? 0xffc563 : id === 8 ? 0xadffff : 0xffedda
  const steel = 0x767185
  const pi = Math.PI
  const rim = [12, 22, 36][detail]

  // Fixed rows preserve bevels and guarantee matching boundaries between materials.
  function sweep(mat, cols, profile, location, wrapU = true, flip = false) {
    const n = profile.length - 1
    const row = (v) => profile[Math.round(v * n)]
    m.patch(
      'head',
      mat,
      (u, v) => {
        const color = row(v)[2]
        return typeof color === 'function' ? color(u) : color
      },
      cols,
      n,
      (u, v) => location(u, row(v)[0], row(v)[1]),
      { fixed: true, wrapU, flip }
    )
  }

  function wrap(a, y, lift) {
    const s = 1 + lift / 0.815
    const r = s * Math.sqrt(1 - (y / 0.815) ** 2)
    return [0.87 * r * Math.sin(a), y * s, 0.765 * r * Math.cos(a)]
  }

  function strap(a, offset, lift) {
    const t = 1 + Math.cos(a)
    return wrap(a, 0.16 + 0.023 * t + 0.088 * t * t + offset, lift)
  }

  const belt = (u) => (twoTone && Math.abs(u - 0.5) > 0.152 ? 0x343247 : band)
  const hem = (u) => mix(belt(u), dark, 0.65)
  const webbing = detail
    ? [
        [-1, -0.02, dark],
        [-1, 0.025, hem],
        [-0.9, 0.035, belt],
        [0, 0.039, belt],
        [0.9, 0.035, belt],
        [1, 0.025, hem],
        [1, -0.02, dark],
      ]
    : [
        [-1, 0.018, hem],
        [0, 0.052, belt],
        [1, 0.018, belt],
      ]
  sweep(
    'leather',
    [18, 28, 44][detail],
    webbing,
    (u, v, h) => strap(pi + (u * 2 - 1) * 2.45, v * 0.086, h),
    false
  )

  const bridge = detail
    ? [
        [-1, -0.01, dark],
        [-1, 0.047, dark],
        [-0.83, 0.074, band],
        [0.78, 0.074, band],
        [1, 0.06, band],
        [1, -0.01, dark],
      ]
    : [
        [-1, 0.054, band],
        [1, 0.054, band],
      ]
  sweep(
    'gloss',
    [4, 8, 12][detail],
    bridge,
    (u, v, h) => wrap((u - 0.5) * 0.42, 0.552 + v * 0.046 - 0.11 * (u - 0.5) ** 2, h),
    false
  )

  const buckle = [
    [1, -0.012, dark],
    [1, 0.055, steel],
    [0.933, 0.067, silver],
    [0.755, 0.067, silver],
    [0.686, 0.058, steel],
    [0.686, 0.019, dark],
  ]
  const gasket = detail
    ? [
        [1, -0.025, dark],
        [1.018, 0.025, dark],
        [1.01, 0.035, mix(band, dark, 0.53)],
        [1.033, 0.052, band],
        [1.005, 0.077, band],
        [0.95, 0.086, band],
        [0.9, 0.079, dark],
      ]
    : [
        [1.05, -0.01, dark],
        [1, 0.075, band],
        [0.9, 0.079, band],
      ]
  const bezel = detail
    ? [
        [0.935, 0.078, dark],
        [0.943, 0.092, steel],
        [0.916, 0.11, silver],
        [0.825, 0.114, silver],
        [0.79, 0.108, steel],
        [0.78, 0.097, dark],
      ]
    : [
        [0.93, 0.073, silver],
        [0.78, 0.097, silver],
      ]
  for (const side of sides) {
    if (detail) {
      for (const a of [0.68, 1.94]) {
        sweep('metal', detail === 2 ? 24 : 12, buckle, (u, r, h) => {
          const x = Math.cos(2 * pi * u),
            y = Math.sin(2 * pi * u)
          const d = r / (x ** 8 + y ** 8) ** 0.125
          return strap(pi + side * a + x * d * 0.11, y * d * 0.113, h)
        })
      }
    }

    // The outer corner slopes toward its strap attachment, the inner corner
    // rises toward the bridge. Project those contours back onto the forehead.
    function orbit(u, r, h) {
      const a = 2 * pi * u
      const c = r * Math.cos(a),
        s = r * Math.sin(a)
      const w = 0.302 * c * (1 + (id === 10 ? 0.51 : id === 2 || id === 7 ? 0.31 : 0.17) * s * s)
      const d = (id === 10 ? 0.17 : 0.201) * s * (1 + 0.15 * c * c) - (id === 8 ? 0.008 : 0.053) * c
      const x = 0.338 + 0.895 * w - 0.278 * d
      const y = 0.55 + 0.782 * d
      const z = 0.523 - 0.45 * w - 0.55 * d
      const scale = (1 + h / 0.815) / Math.hypot(x / 0.87, y / 0.815, z / 0.765)
      return [side * x * scale, y * scale, z * scale]
    }
    sweep('gloss', rim, gasket, orbit, true, side < 0)
    sweep('metal', rim, bezel, orbit, true, side < 0)
    m.patch(
      'head',
      'lens',
      (u, v, x, y) => mix(tint, 0x120c40, 0.19 + 0.5 * (0.62 - y) + 0.4 * (1 - v) ** 2),
      rim,
      [2, 5, 8][detail],
      (u, v) => {
        const r = (1 - v) ** 1.35
        return orbit(u, 0.78 * r, 0.145 - 0.048 * r * r)
      },
      { fixed: true, wrapU: true, flip: side < 0 }
    )
  }
}
