import { sides } from './math.js'
// The mesh and arm targets share a steering axis and a grip centre.
// The palm runs from the wrist through the handle. The knuckles run along it.
export const wheelHub = [0, -0.703, 0.422]
export const gripSpan = 0.941
export const glove = 1.25
const rake = 0.792
const fingerH = 0.126,
  handY = 0.8245,
  handZ = 0.566
const length = Math.hypot(handY, handZ)
export const palmAxis = [0, -handY / length, handZ / length]
export const wristPitch = rake - Math.atan2(handY, handZ)
export const wristReach = fingerH * length * glove
export const wheelNormal = [0, Math.sin(rake), -Math.cos(rake)]

export function mittens(m) {
  const { suit, scarf, band } = m.p
  const { detail } = m
  const snow = 0xfffaff,
    ink = 0x161a2d,
    silver = 0xc5d2ed
  const shadow = m.mix(ink, suit, 0.42)
  for (const side of sides) {
    const arm = side < 0 ? 'L' : 'R'
    const paw = 'paw' + arm
    const hand = (x, h, k) => [
      side * (0.6 + x),
      -1.616 - handY * h + handZ * k,
      0.26 + handZ * h + handY * k,
    ]
    const sleeve = (part, at, profile) => {
      const rings = detail ? profile : profile.filter((_, i) => !(i % 2) || i === profile.length - 1)
      m.tube(
        part + arm,
        'leather',
        (_, v) => rings[Math.round(v * (rings.length - 1))][2] ?? suit,
        rings.map(([h, r]) => [...at(h), r]),
        { cols: 13, steps: 1 }
      )
    }
    sleeve('upper', (h) => [side * (0.5 + h * 0.1), -0.948 - h * 0.362, -0.03 + h * 0.08], [
      [-0.43, 0],
      [-0.37, 0.095],
      [-0.24, 0.15],
      [-0.1, 0.171],
      [0.04, 0.175],
      [0.32, 0.164],
      [0.37, 0.164, snow],
      [0.44, 0.16, snow],
      [0.48, 0.156, scarf],
      [0.53, 0.153, scarf],
      [0.565, 0.154],
      [0.82, 0.143],
      [1, 0.131, shadow],
      [1.2, 0.1, shadow],
      [1.33, 0, shadow],
    ])
    sleeve('fore', (h) => hand(0, h, 0), [
      [-0.49, 0, shadow],
      [-0.465, 0.08, shadow],
      [-0.38, 0.128, shadow],
      [-0.27, 0.137],
      [-0.17, 0.119],
      [-0.15, 0.118, ink],
      [-0.13, 0.132, ink],
      [-0.117, 0.137, band],
      [-0.066, 0.142, band],
      [-0.055, 0.144, snow],
      [-0.023, 0.143, snow],
      [-0.012, 0.132, silver],
      [0, 0.104, shadow],
      [0.072, 0, shadow],
    ])
    m.ball(
      paw,
      'leather',
      snow,
      hand(detail ? 0.068 : 0, 0.111, 0),
      [detail ? 0.089 : 0.133, 0.129, 0.143],
      { cols: detail ? 14 : 16, rows: detail ? 9 : 12, rot: [-0.602, 0, 0] }
    )
    if (!detail) continue
    const digit = (part, points) =>
      m.tube(
        part,
        'leather',
        (u, v) => m.mix(snow, silver, Math.max(0, 3 * v - 2)),
        points.map(([x, h, k, r]) => [...hand(x, h, k), r]),
        { cols: 9, steps: 2 }
      )
    for (let i = -1; i <= 1; i++) {
      const k = i * 0.082,
        h = fingerH - 0.006 * i * i,
        r = 0.055 - 0.004 * i * i
      const bone = i > 0 ? 'index' + arm : i === 0 ? 'middle' + arm : paw
      digit(bone, [
        [0.106, h + 0.015, k * 0.9, 0],
        [0.078, h + 0.059, k, r],
        [0.045, h + 0.081, k, r],
        [-0.018, h + 0.084, k, r],
        [-0.081, h + 0.065, k, r * 0.95],
        [-0.105, h + 0.034, k, r * 0.86],
        [-0.112, h + 0.008, k, r * 0.6],
        [-0.114, h - 0.008, k, 0],
      ])
    }
    digit(paw, [
      [-0.008, -0.021, 0, 0],
      [-0.018, 0.032, 0.044, 0.068],
      [-0.059, 0.059, 0.09, 0.062],
      [-0.1, 0.099, 0.086, 0.058],
      [-0.103, 0.135, 0.052, 0.047],
      [-0.1, 0.15, 0.032, 0.031],
      [-0.096, 0.156, 0.017, 0],
    ])
    // The knuckle guard remains attached as the hand pivots.
    m.ball(paw, 'rubber', shadow, hand(0.134, 0.093, 0), [0.031, 0.056, 0.114], {
      cols: 10,
      rows: 6,
      rot: [-0.602, 0, 0],
    })
    if (detail === 2) {
      for (const k of [-0.043, 0.043])
        m.ball(paw, 'gloss', scarf, hand(0.156, 0.093, k), [0.016, 0.033, 0.041], {
          cols: 8,
          rows: 5,
          rot: [-0.602, 0, 0],
        })
    }
  }

  const [, a, b] = wheelNormal
  const frame = (x, y, z) => [x, wheelHub[1] - b * y + a * z, wheelHub[2] + a * y + b * z]
  const spoke = (color, points, mat = 'metal', steps = 1) =>
    m.tube(
      'wheel',
      mat,
      color,
      points.map(([x, y, z, r]) => [...frame(x, y, z), r]),
      { cols: 8, steps }
    )
  // Keep the shaft on the steering axis, seated in the dashboard.
  spoke(ink, [
    [0, 0, -1.09, 0],
    [0, 0, -1.05, 0.084],
    [0, 0, -0.394, 0.082],
    [0, 0, -0.355, 0.155],
    [0, 0, -0.236, 0.159],
    [0, 0, -0.22, 0],
  ])
  if (detail)
    spoke(band, [
      [0, 0, -0.522, 0.077],
      [0, 0, -0.501, 0.095],
      [0, 0, -0.459, 0.095],
      [0, 0, -0.443, 0.077],
    ], 'gloss')
  for (const s of sides) {
    const x = s * gripSpan
    spoke(ink, [
      [0, 0, -0.303, 0.097],
      [x * 0.426, -0.072, -0.17, 0.114],
      [x * 0.707, -0.134, -0.123, 0.102],
      [x * 0.881, -0.123, -0.065, 0.084],
      [x, -0.096, 0, 0.039],
    ], 'rubber', 2)
    spoke(silver, [
      [0, -0.047, -0.315, 0.044],
      [x * 0.426, -0.122, -0.259, 0.037],
      [x * 0.68, -0.166, -0.208, 0.039],
      [x * 0.89, -0.165, -0.126, 0.034],
      [x, -0.141, 0, 0.036],
    ])
    // Upright handles continue past the glove, with a narrow thumb rest.
    spoke(ink, [
      [x * 0.81, -0.137, -0.065, 0],
      [x * 0.913, -0.179, -0.033, 0.067],
      [x, -0.143, 0, 0.074],
      [x, -0.089, 0, 0.066],
      [x, 0.108, 0, 0.067],
      [x, 0.209, 0, 0.082],
      [x * 0.962, 0.246, -0.016, 0.064],
      [x * 0.888, 0.242, -0.046, 0],
    ], 'rubber', 2)
    if (!detail) continue
    spoke(band, [
      [x, 0.149, 0, 0.061],
      [x, 0.17, 0, 0.082],
      [x, 0.2, 0, 0.087],
      [x, 0.21, 0, 0.063],
    ], 'gloss')
    spoke(scarf, [
      [x * 0.427, -0.091, -0.048, 0],
      [x * 0.57, -0.11, -0.033, 0.021],
      [x * 0.7, -0.12, -0.029, 0.026],
      [x * 0.816, -0.11, -0.008, 0.021],
      [x * 0.888, -0.12, -0.02, 0],
    ], 'light')
  }
  if (!detail) return
  const button = (x, y, z, r, color) =>
    m.ball('wheel', 'gloss', color, frame(x, y, z), [r, r, 0.38 * r], {
      cols: 10,
      rows: 6,
      rot: [rake, 0, 0],
    })
  button(0, 0, -0.223, 0.12, band)
  button(0, 0, -0.192, 0.089, ink)
  if (detail === 2)
    for (const s of sides) button(s * 0.768, -0.088, -0.018, 0.042, s < 0 ? 0xff3246 : 0x40eacc)
}
