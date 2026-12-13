import { mixSeed, sides, tau } from './math.js'
import { sculpt, materials, vertexStride, surfaceOf, meshFaces } from './sculpt.js'
import { frontAxle, rearAxle, rearTrack } from './chassis.js'

const { sin, cos, abs, PI } = Math
export const alloy = 0xdce3ed, rubber = 0x191827, ink = 0x0b0918, steel = 0x8492aa
const ember = 0xff3823
const field = [0, 0, 1, 1]

// Longitudinal stations give distance, half-width, deck and keel. The
// cockpit has the same hard points as the steering wheel and seat rig.
export const designs = {
  8: {
    paint: 0x19e7b6, trim: 0x12356d, lamp: 0x77ffed, hub: 0xffa44c,
    head: [0.651, 0.637, 1.717], tail: [0.707, 0.763, -1.416],
    form: 0.84, finish: mistral,
    hull: [
      [-1.423, 0, 0.72, 0.68], [-1.361, 0.913, 1.014, 0.25], [-1.108, 1, 1.123, 0.187],
      [-0.37, 0.987, 1.107, 0.186], [0.25, 1.061, 1.081, 0.183], [0.74, 0.801, 1.06, 0.222],
      [1.41, 0.626, 0.967, 0.218], [1.91, 0.471, 0.868, 0.296], [2.107, 0, 0.651, 0.523],
    ],
  },
  9: {
    paint: 0xfd3188, trim: 0xffeba8, lamp: 0xffdc49, hub: 0xffbe47,
    head: [0.937, 0.939, 1.711], tail: [0.746, 0.831, -1.491],
    form: 0.94, finish: luciole,
    hull: [
      [-1.434, 0, 0.74, 0.66], [-1.357, 0.897, 1.067, 0.263], [-1.11, 1.073, 1.219, 0.224],
      [-0.5, 1.076, 1.236, 0.21], [0.13, 1.084, 1.086, 0.19], [0.63, 0.957, 1.123, 0.18],
      [1.126, 0.894, 1.193, 0.203], [1.682, 0.758, 0.986, 0.245], [1.956, 0, 0.614, 0.562],
    ],
  },
  10: {
    paint: 0xffac49, trim: 0x1454bc, lamp: 0xffc247, hub: 0x407fff,
    head: [0.615, 0.832, 1.841], tail: [0.854, 0.718, -1.413],
    form: 0.38, finish: dune,
    hull: [
      [-1.417, 0, 0.663, 0.634], [-1.349, 0.947, 0.978, 0.286], [-1.039, 0.992, 1.035, 0.202],
      [-0.24, 1.073, 1.073, 0.229], [0.368, 1.061, 1.132, 0.201], [0.863, 0.785, 1.24, 0.245],
      [1.58, 0.844, 1.113, 0.277], [1.756, 0.805, 0.942, 0.374], [1.825, 0, 0.716, 0.672],
    ],
  },
  11: {
    paint: 0x2633a8, trim: 0xc191ff, lamp: 0x48faff, hub: 0xac73ff,
    head: [0.504, 0.509, 2.139], tail: [0.676, 0.709, -1.428],
    form: 0.67, finish: raie,
    hull: [
      [-1.416, 0, 0.598, 0.513], [-1.351, 0.902, 0.882, 0.28], [-1.108, 1.058, 1.071, 0.19],
      [-0.395, 1.1, 1.124, 0.164], [0.131, 1.19, 1.119, 0.186], [0.781, 0.907, 0.952, 0.202],
      [1.374, 0.852, 0.743, 0.205], [1.927, 0.743, 0.586, 0.272], [2.17, 0, 0.47, 0.428],
    ],
  },
}

export function bodyColor(key, original) {
  for (const id in designs) original[id] = designs[id][key]
  return Object.freeze(original)
}

function hullPoint({ hull, form }, t, u, side, offset = 0) {
  const n = hull.length - 1
  const i = Math.min(n - 1, Math.floor(t * n))
  const a = hull[Math.max(0, i - 1)], b = hull[i], c = hull[i + 1], d = hull[Math.min(i + 2, n)]
  const w = t * n - i
  const sample = (k) => b[k] + 0.5 * w * (c[k] - a[k] + w * (2 * a[k] - 5 * b[k] +
    4 * c[k] - d[k] + w * (3 * (b[k] - c[k]) + d[k] - a[k])))
  const y = sample(2), base = sample(3)
  const cy = cos(u * PI)
  const height = (y + base) * 0.5 + ((y - base) * 0.5 + offset) * Math.sign(cy) * abs(cy) ** form
  return [side * (sample(1) + offset) * sin(u * PI) ** form, height, sample(0)]
}

// The turntable adds fasteners, lens bezels and curved piping to the
// same surfaces. Keep the moving parts off the baked shell.
export function buildBody({ id, detail, patch, ball, tube }) {
  const design = designs[id]
  const { paint, trim, hub, lamp, head, tail } = design
  const studio = detail === 2
  const skin = (color, cols, rows, fn, mat = 'gloss', o) =>
    patch('body', mat, color, cols, rows, fn, o)
  const pod = (c, pos, size, mat = 'gloss', rot) => {
    const large = Math.max(...size) > 0.24
    const cols = studio ? (large ? 24 : 16) : (large ? 12 : 10)
    ball('body', mat, c, pos, size, { cols, rows: cols / 2, rot })
  }
  // A low seatback closes the gap under the cropped Canvas portrait.
  // The garage substitutes the fully upholstered bucket in finish().
  if (!studio) pod(rubber, [0, 1.099, -0.551], [0.645, 0.396, 0.263], 'leather')
  for (const s of sides) {
    const coat = (u, t, lift) => hullPoint(design, t, u, s, lift)
    skin(paint, studio ? 24 : 11, studio ? 36 : 20, (u, t) => coat(u, t), 'gloss', { flip: s > 0 })
    const line = (c, start, end, width, at) => skin(c, studio ? 5 : 2, studio ? 22 : 10, (u, v) => {
      const t = start + (end - start) * v
      return coat(at(v) + u * width, t, studio ? 0.009 : 0.024)
    }, 'gloss', { flip: s > 0 })
    line(trim, 0.11, 0.888, id === 9 ? 0.089 : 0.128, (v) => 0.534 + 0.082 * sin(v * PI))
    const round = (color, x, y, z, w, h, d, mat = 'gloss', rot) =>
      (x || s > 0) && pod(color, [s * x, y, z], [w, h, d], mat, rot)
    const beam = (c, pts, mat = 'metal') => tube('body', mat, c,
      pts.map(([x, y, z, r]) => [s * x, y, z, r]), { cols: studio ? 8 : 6, steps: studio ? 3 : 1 })
    // A turned lamp housing. Its centre and glow share one anchor so
    // the optical axis stays fixed when the chassis rocks on its springs.
    function light([x, y, z], w, h, color, angle = 0) {
      const f = Math.sign(z)
      const rot = [0, s * f * 0.118, angle * s]
      round(rubber, x, y, z - f * 0.094, w * 1.17, h * 1.27, 0.133, 'rubber', rot)
      const bulb = studio ? (u, v) => {
        const k = Math.max(0, cos(tau * u) * cos((v - 0.5) * PI) * f)
        const scale = 0.61 + 0.39 * k
        const dye = shift => Math.round(((color >> shift) & 255) * scale)
        return dye(16) << 16 | dye(8) << 8 | dye(0)
      } : color
      round(bulb, x, y, z, w, h, 0.063, 'light', rot)
      if (!studio) {
        if (f < 0 && detail)
          ball('body', 'light', 0xffb58f, [x * s, y, z - 0.061], [0.711 * w, 0.264 * h, 0.021],
            { cols: 9, rows: 5, rot })
        return
      }
      round(alloy, x, y, z - f * 0.042, w * 1.096, h * 1.146, 0.075, 'metal', rot)
      round(0xfffde3, x, y + h * 0.075, z + f * 0.045, w * 0.737, h * 0.53, 0.036, 'light', rot)
      if (h > 0.13) {
        const rim = Array.from({ length: 24 }, (_, j) => {
          const a = j * tau / 24
          return [s * (x + w * cos(a)), y + h * sin(a), z + f * (0.024 - 0.118 * w * cos(a)), 0.016]
        })
        tube('body', 'metal', alloy, rim, { steps: 1, cols: 5, closed: true })
      }
    }
    function fender(front, color, width, height, sweep, edge) {
      const z = front ? frontAxle(id) : rearAxle
      const point = (t, u, lift = 0) => {
        const a = sweep * (t - 0.5)
        const cut = sin(t * PI)
        const r = height * (0.58 + 0.069 * sin(PI * u) - 0.08 * u ** 5) + lift
        return [
          s * (0.637 + (width - 0.637) * (0.79 + cut * 0.21) * u),
          height * 0.455 + r * cos(a), z + r * sin(a),
        ]
      }
      skin(color, studio ? 26 : 12, studio ? 11 : 5, point, 'gloss', { flip: s < 0 })
      skin(edge, studio ? 26 : 12, 2, (u, v) => point(u, 0.94 + 0.06 * v, 0.006))
      if (studio) {
        skin(ink, 26, 2, (u, v) => point(u, 1, -v * 0.062), 'rubber')
        skin(color, 6, 11, (u, v) => point(1, v, -u * 0.216))
      }
    }
    design.finish({ s, paint, trim, lamp, hub, head, tail, studio, detail, skin, line, coat, round, beam, light, fender })
  }
}

function mistral({ s, paint, trim, lamp, hub, head, tail, studio, detail, skin, line, coat, round, beam, light }) {
  line(trim, 0.505, 0.981, 0.104, () => 0)
  light(head, 0.189, 0.073, lamp, 0.22)
  light(tail, 0.244, 0.071, ember, 0.32)
  // Hollow turbofan nacelles sit clear of the rear tyres. A swept
  // pylon joins the inner cylinder to the cockpit shoulder.
  const duct = (u, z, radius) => {
    const a = u * tau
    return [s * (1.247 + radius * cos(a)), 1.478 + radius * sin(a) - 0.083 * (z + 1), z]
  }
  const ring = (color, z, z2, r, r2, mat = 'gloss') =>
    skin(color, studio ? 40 : 17, 1, (u, v) => duct(u, z + v * (z2 - z), r + v * (r2 - r)), mat,
      { wrapU: true, flip: s < 0 })
  ring(trim, -1.36, -1.199, 0.371, 0.429)
  ring(paint, -1.199, -0.12, 0.429, 0.384)
  ring(hub, -0.12, 0.026, 0.384, 0.352)
  ring(trim, 0.026, 0.094, 0.352, 0.28)
  ring(ink, 0.094, -1.353, 0.28, 0.294, 'rubber')
  ring(alloy, -1.353, -1.39, 0.294, 0.325, 'metal')
  ring(lamp, -1.39, -1.36, 0.325, 0.371, 'light')
  skin(ink, studio ? 32 : 12, 1, (u, v) => duct(u, -1.226, v * 0.313), 'rubber')
  round(trim, 0.794, 1.117, -0.734, 0.479, 0.192, 0.589, 'gloss', [0, 0, s * 0.51])
  if (detail) {
    beam(hub, [[0.26, 1.105, -0.956, 0.04], [0.886, 1.307, -1.095, 0.054], [1.162, 1.42, -1.107, 0.056]])
    beam(trim, [[0.91, 0.76, 0.351, 0.154], [0.735, 0.691, 1.487, 0.104], [0.614, 0.617, 1.733, 0.092]], 'gloss')
    for (const z of [0.688, 1.616])
      beam(alloy, [[0.43, 0.424, z, 0.052], [1.217, 0.431, 1.31, 0.056]])
  }
  if (!studio) return
  ring(alloy, -1.263, -1.21, 0.419, 0.431, 'metal')
  ring(trim, -0.291, -0.265, 0.399, 0.399)
  ring(lamp, 0.095, 0.096, 0.282, 0.315, 'light')
  ring(alloy, 0.086, 0.105, 0.314, 0.324, 'metal')
  ring(alloy, 0.105, 0.039, 0.324, 0.351, 'metal')
  round(trim, 1.247, 1.512, -1.355, 0.103, 0.103, 0.077)
  round(hub, 1.247, 1.512, -1.421, 0.064, 0.064, 0.039, 'metal')
  round(trim, 1.247, 1.383, -0.242, 0.108, 0.108, 0.34)
  round(hub, 1.247, 1.383, 0.071, 0.047, 0.047, 0.041, 'metal')
  for (let i = 0; i < 9; i++) {
    const a = i * tau / 9
    skin(alloy, 3, 5, (u, v) => {
      const r = 0.087 + 0.197 * v
      const d = a + 0.59 * v + u * 0.546
      return [s * (1.247 + r * cos(d)), 1.383 + r * sin(d), -0.049 + 0.087 * u]
    }, 'metal')
  }
  line(hub, 0.541, 0.958, 0.014, () => 0.115)
  for (let j = 0; j < 4; j++) {
    const t = 0.681 + j * 0.038
    skin(ink, 9, 3, (u, v) => coat(0.209 + u * 0.151, t + 0.021 * u + 0.012 * v, 0.011), 'rubber')
  }
  skin(trim, 14, 6, (u, v) => [s * (0.044 + 1.077 * u),
    0.282 + 0.063 * u ** 3 + 0.033 * sin(PI * v), 1.954 - 0.19 * v - 0.057 * u ** 4])
  beam(hub, [[0.477, 0.428, 1.626, 0.033], [0.476, 0.313, 1.858, 0.046]])
  beam(trim, [[0, 0.294, 1.744, 0.082], [0.534, 0.275, 1.9, 0.078], [1.123, 0.325, 1.882, 0.032]], 'gloss')
  beam(lamp, [[0.31, 0.31, 1.976, 0.014], [0.662, 0.3, 1.974, 0.021], [1.116, 0.34, 1.91, 0.012]], 'light')
}

function luciole({ s, paint, trim, lamp, hub, head, tail, studio, detail, line, round, beam, light, fender }) {
  line(trim, 0.56, 0.985, 0.077, (t) => 0.143 - t * 0.118)
  fender(true, paint, 1.454, 1.099, 2.711, trim)
  fender(false, paint, 1.599, 1.239, 2.502, trim)
  round(paint, 0.933, 0.934, 1.299, 0.303, 0.314, 0.396)
  light(head, 0.222, 0.23, lamp)
  light(tail, 0.173, 0.179, ember)
  round(trim, 0.541, 1.106, -0.937, 0.533, 0.221, 0.438, 'gloss', [0, -s * 0.127, -s * 0.22])
  if (detail)
    beam(alloy, [[0, 0.357, 1.987, 0.048], [0.707, 0.4, 1.828, 0.065], [1.199, 0.47, 1.484, 0.051]])
  if (!studio) return
  beam(alloy, [[0.636, 0.265, 1.881, 0.056], [0.628, 0.398, 1.926, 0.067], [0.614, 0.55, 1.87, 0.049]])
  round(ink, 0, 0.582, 1.923, 0.427, 0.186, 0.042, 'rubber')
  for (let j = 0; j < 3; j++) {
    const y = 0.488 + j * 0.085
    beam(alloy, [[0, y, 1.984, 0.014], [0.277, y + 0.006, 1.968, 0.017], [0.394, y + 0.046, 1.923, 0.014]])
  }
  round(hub, 0, 0.83, 1.856, 0.088, 0.071, 0.037, 'metal')
  beam(alloy, [[0.816, 0.887, 0.439, 0.039], [1.019, 1.245, 0.32, 0.027], [1.174, 1.293, 0.289, 0.041]])
  round(paint, 1.218, 1.296, 0.267, 0.14, 0.104, 0.107)
  round(alloy, 1.225, 1.302, 0.203, 0.128, 0.087, 0.066, 'metal')
  for (let i = 0; i < 3; i++)
    round(trim, 1.066, 0.772 + i * 0.045, 0.006 + i * 0.144, 0.036, 0.073, 0.066)
  round(trim, 1.086, 0.46, 0.157, 0.19, 0.081, 0.61)
  beam(alloy, [[0.45, 0.366, -1.464, 0.051], [0.852, 0.438, -1.388, 0.056], [1.124, 0.582, -1.195, 0.047]])
}

function dune({ s, paint, trim, lamp, head, tail, studio, detail, line, round, beam, light, fender, skin }) {
  line(trim, 0.482, 0.907, 0.039, () => 0)
  light(head, 0.203, 0.12, lamp)
  light(tail, 0.074, 0.184, ember)
  // The diagonal braces meet at the light rack, leaving a wide opening
  // behind the driver's head. The spare is clamped to the lower pair.
  beam(trim, [[1.081, 0.619, 0.489, 0.059], [0.956, 1.137, 0.152, 0.065],
    [0.853, 1.944, -0.689, 0.064], [0.704, 2.019, -0.76, 0.064], [0, 2.019, -0.76, 0.067]], 'gloss')
  beam(trim, [[0.831, 1.906, -0.702, 0.067], [0.979, 1.298, -1.086, 0.069], [0.792, 0.715, -1.346, 0.071]], 'gloss')
  beam(alloy, [[0, 0.354, 1.983, 0.067], [0.712, 0.388, 1.956, 0.075], [1.046, 0.66, 1.718, 0.055]])
  if (detail) {
    fender(true, trim, 1.333, 1.188, 1.786, rubber)
    fender(false, trim, 1.471, 1.305, 1.571, rubber)
    beam(rubber, [[0.964, 1.302, -1.091, 0.048], [0.621, 1.095, -1.374, 0.056], [0.01, 0.982, -1.412, 0.063]], 'rubber')
    beam(trim, [[0.668, 0.364, 1.951, 0.064], [0.551, 0.79, 1.984, 0.048], [0, 0.798, 1.999, 0.046]], 'gloss')
    beam(ink, [[1.124, 0.404, -0.31, 0.051], [1.379, 0.395, -0.021, 0.063],
      [1.379, 0.395, 0.519, 0.062], [1.042, 0.432, 0.676, 0.054]], 'rubber')
  }
  for (const x of (detail ? [0.211, 0.618] : [0.491])) {
    round(rubber, x, 1.938, -0.758, detail ? 0.192 : 0.368, 0.14, 0.149, 'rubber')
    round(lamp, x, 1.946, -0.642, detail ? 0.151 : 0.32, 0.099, 0.088, 'light')
  }
  if (studio) for (const x of [0.211, 0.618]) {
    round(alloy, x, 1.946, -0.626, 0.17, 0.111, 0.058, 'metal')
    round(0xfff4c9, x, 1.957, -0.573, 0.117, 0.063, 0.027, 'light')
    for (const j of [-1, 0, 1]) {
      const at = x + j * 0.065
      beam(rubber, [[at, 1.856, -0.566, 0.009], [at, 1.948, -0.537, 0.011],
        [at, 2.026, -0.564, 0.009]], 'rubber')
    }
  }
  if (s > 0) {
    const face = (r, a, h) => [r * cos(a), 1.164 + r * sin(a), -1.433 - h + r * sin(a) * 0.296]
    skin(rubber, studio ? 32 : 14, studio ? 12 : 5, (u, v) =>
      face(0.354 + 0.109 * cos(tau * v), tau * u, 0.146 * sin(tau * v)), 'rubber',
      { wrapU: true, wrapV: true, flip: true })
    round(alloy, 0, 1.164, -1.411, 0.312, 0.312, 0.114, 'metal', [0.289, 0, 0])
    round(trim, 0, 1.191, -1.501, 0.206, 0.208, 0.058, 'gloss', [0.289, 0, 0])
    if (studio)
      for (let i = 0; i < 24; i++) {
        const a = i * tau / 24
        skin(ink, 2, 7, (u, v) => face(0.354 + 0.121 * cos(4.41 * (v - 0.5)),
          a + u * 0.148 + v * 0.11, 0.152 * sin(4.41 * (v - 0.5))), 'rubber')
      }
  }
  if (!studio) return
  for (const j of [-1, 0, 1]) {
    const a = PI * j / 3
    round(alloy, 0.137 * cos(a), 1.208 + 0.139 * sin(a),
      -1.555 + 0.036 * sin(a), 0.025, 0.025, 0.025, 'metal')
  }
  round(ink, 0, 0.711, 1.849, 0.465, 0.249, 0.065, 'rubber')
  for (let i = 0; i < 4; i++) {
    const y = 0.576 + i * 0.086
    beam(alloy, [[0, y, 1.917, 0.017], [0.344, y, 1.898, 0.017], [0.422, y - 0.021, 1.879, 0.02]])
    const x = 0.49 + i * 0.081
    round(0xfff8d8, x, 0.838, 1.9, 0.03, 0.075, 0.035, 'light')
  }
  const spring = Array.from({ length: 46 }, (_, i) => [
    0.902 + 0.083 * cos(i * 0.837), 0.41 + 0.016 * i, 1.742 - i * 0.014 + 0.068 * sin(i * 0.837), 0.024,
  ])
  beam(alloy, [spring[0], spring.at(-1)])
  beam(ember, spring, 'gloss')
  for (let i = 0; i < 3; i++) {
    const z = 1.092 + i * 0.154
    beam(ink, [[0.102, 1.267 - 0.022 * i, z, 0.027], [0.472, 1.23 - 0.024 * i, z, 0.035]], 'rubber')
  }
  beam(alloy, [[0.968, 1.157, 0.162, 0.034], [1.216, 1.26, 0.123, 0.044]])
  round(paint, 1.248, 1.263, 0.163, 0.152, 0.115, 0.154)
  beam(alloy, [[1.161, 0.446, -0.021, 0.042], [1.161, 0.446, 0.491, 0.05]])
}

function raie({ s, paint, trim, lamp, head, tail, studio, detail, line, round, beam, light, skin }) {
  line(trim, 0.492, 0.959, 0.051, (v) => 0.21 * (1 - v * v))
  light(head, 0.251, 0.05, lamp, 0.27)
  light(tail, 0.334, 0.053, ember, 0.276)
  // Two raised cephalic lobes frame the prow. Their leading edges curl
  // into the bonnet and the outlets taper to a point at the cockpit.
  const lobe = (u, t, k = 0) => {
    const y = sin(t * PI), width = y ** 0.56
    const r = cos(u * tau)
    const x = 1.194 + 0.264 * sin(PI * t * 1.35) - 0.263 * t
    return [s * (x + width * (0.344 + k) * r),
      0.987 + 0.164 * y - 0.494 * t ** 4 + width * (0.226 + k) * sin(u * tau),
      -0.404 + 2.489 * t - 0.137 * r * width]
  }
  skin(paint, studio ? 20 : 8, studio ? 32 : 14, lobe, 'gloss', { wrapU: true, flip: s < 0 })
  skin(trim, 2, studio ? 24 : 13, (u, v) => lobe(0.123 + u * 0.092, v, 0.019), 'gloss', { flip: s < 0 })
  beam(trim, [[0.526, 0.342, 1.736, 0.069], [0.981, 0.397, 1.836, 0.129],
    [1.12, 0.457, 2.014, 0.069], [1.037, 0.601, 2.137, 0.012]], 'gloss')
  round(paint, 0.996, 0.731, -0.123, 0.348, 0.432, 0.713)
  if (detail)
    skin(lamp, 2, studio ? 23 : 11, (u, v) =>
      lobe(0.086 + u * 0.023, v * 0.91 + 0.062, 0.024), 'light')
  if (!studio) return
  beam(trim, [[0.496, 0.332, 1.856, 0.092], [0.88, 0.396, 1.897, 0.086], [1.037, 0.569, 2.102, 0.027]], 'gloss')
  beam(ink, [[0.122, 0.325, 2.093, 0.023], [0.516, 0.302, 2.054, 0.068], [0.895, 0.42, 1.946, 0.046]], 'rubber')
  beam(lamp, [[0.084, 0.354, 2.107, 0.009], [0.536, 0.336, 2.088, 0.015], [0.879, 0.478, 1.979, 0.009]], 'light')
  for (let j = 0; j < 4; j++) {
    const z = 0.089 + 0.126 * j
    beam(ink, [[1.295, 0.578, z, 0.021], [1.364, 0.727, z - 0.176, 0.044],
      [1.286, 0.936, z - 0.253, 0.012]], 'rubber')
  }
  round(lamp, 0.029, 0.742, 1.431, 0.022, 0.025, 0.101, 'light', [0.31, 0, 0])
}

// Each design owns one stationary shape per detail level. Each renderer
// keeps its cache for as long as its working vectors are in use.
export function bodyShape(bodies, id, detail, build) {
  const level = Number(!!detail)
  return bodies[id * 2 + level] ??= build(id, level)
}

// Index positions and normals independently. A short probe into a
// half-empty table finds candidate vertices. The original Float32
// bits verify matches exactly, including the sign of zero.
function uniqueTriples(v, offset) {
  const bits = new Uint32Array(v.buffer, v.byteOffset, v.length)
  const count = v.length / vertexStride
  const map = new Uint16Array(count), values = new Float32Array(3 * count)
  // Sculpted models have at most 65,535 vertices. Reserve zero for
  // an empty slot and keep the load at or below one half.
  const slots = new Uint16Array(1 << Math.ceil(Math.log2(2 * count)))
  const mask = slots.length - 1
  let size = 0
  for (let i = offset, j = 0; i < v.length; i += vertexStride, j++) {
    const x = bits[i], y = bits[i + 1], z = bits[i + 2]
    let slot = mixSeed(x + 31 * (y + 31 * z)) & mask
    while (slots[slot]) {
      const k = (slots[slot] - 1) * vertexStride + offset
      if (bits[k] === x && bits[k + 1] === y && bits[k + 2] === z) break
      slot = (slot + 1) & mask
    }
    if (slots[slot]) map[j] = map[slots[slot] - 1]
    else {
      slots[slot] = j + 1
      map[j] = size / 3
      values[size++] = v[i]
      values[size++] = v[i + 1]
      values[size++] = v[i + 2]
    }
  }
  return { map, data: values.slice(0, size) }
}

// Preserve each sculpted quad in draw order. The upper byte of its
// colour carries the emissive flag, so no source mesh is kept alive.
const light = materials.indexOf('light')
const emissive = 0x1000000
function sculptedBody(id, level) {
  const shape = sculpt(id, level, [buildBody])
  const v = shape.vertices, p = uniqueTriples(v, 0), n = uniqueTriples(v, 4)
  const colors = new Uint32Array(shape.indexCount / 6), indices = new Uint16Array(8 * colors.length)
  let j = 0
  meshFaces(shape, (a, b, c, d) => {
    const i = a * vertexStride
    const red = Math.round(v[i + 7] * 255), green = Math.round(v[i + 8] * 255), blue = Math.round(v[i + 9] * 255)
    const material = surfaceOf(v[i + 3]) === light ? emissive : 0
    colors[j] = material | red << 16 | green << 8 | blue
    let k = 8 * j++
    for (const corner of [a, b, c, d]) {
      indices[k] = p.map[corner]
      indices[k + 4] = n.map[corner]
      k++
    }
  })
  return { p: p.data, n: n.data, indices, colors, points: [], normals: [] }
}

function staticBody(bodies, id, detail, quad, body, axis) {
  const { p, n, indices, colors, points, normals } = bodyShape(bodies, id, detail, sculptedBody)
  for (let j = 0, i = 0; i < p.length; i += 3, j++) points[j] = body(p[i], p[i + 1], p[i + 2])
  for (let j = 0, i = 0; i < n.length; i += 3, j++) normals[j] = axis(n[i], n[i + 1], n[i + 2])
  for (let j = 0, i = 0; i < indices.length; i += 8, j++) {
    const tint = colors[j]
    quad(points[indices[i]], points[indices[i + 1]], points[indices[i + 2]], points[indices[i + 3]],
      tint & 0xffffff, tint & emissive ? -1 : -5, field, 1,
      normals[indices[i + 4]], normals[indices[i + 5]], normals[indices[i + 6]], normals[indices[i + 7]])
  }
}

export function specialBody(bodies, quad, billboard, body, axis, p, detail, t, power, studio, loft) {
  const { car, steer, brake, v } = p
  const { paint, trim, lamp, hub } = designs[car]
  if (!studio) staticBody(bodies, car, detail, quad, body, axis)
  const speed = Math.min(1, v / 74)
  const open = (power === 2 ? 0.18 : 0) + speed * 0.66 + (p.boost ? 0.16 : 0)
  const phase = t * 0.094 + p.d * 0.11
  for (const s of sides) {
    const at = (x, y, z) => body(s * x, y, z)
    const glow = (pos, r, hue, a) => {
      billboard(pos, r, r, field, hue, a, -9)
      billboard(pos, r * 0.16, r * 0.12, field, 0xffffff, a, -4)
    }
    if (car === 8) {
      // Paired fans spin in opposite directions. The thrust vanes
      // behind the ducts flare when the driver hits the brakes.
      const fan = (a, r, z) => at(1.247 + cos(a) * r, 1.503 + sin(a) * r, z)
      const count = detail ? 10 : 5
      for (let i = 0; i < count; i++) {
        const a = phase + i * tau / count
        quad(fan(a, 0.014, -1.395), fan(a + 0.385, 0.307, -1.321),
          fan(a + 0.729, 0.31, -1.296), fan(a + 0.847, 0.025, -1.353),
          i % 2 ? alloy : hub, -5, field, 1, axis(s * sin(a), cos(a), -1))
      }
      glow(at(1.247, 1.504, -1.434), 0.966, lamp, 0.52 + 0.36 * open)
      const blade = [
        [0, -0.108, -0.154, -1, 0], [trim, -0.038, -0.271, -0.5, -0.9],
        [hub, 0.048, -0.204, 0.28, -1], [paint, 0.083, 0.111, 0.74, 0.26],
        [paint, 0, 0.332, 0.23, 0.93], [trim, -0.108, -0.154, -1, 0],
      ]
      loft(quad, detail ? 6 : 2, blade, (corner, u, row) => {
        const w = row[1], z = row[2], a = row[3], b = row[4]
        corner.p = at(
          1.393 + u * (0.291 + 0.247 * open) + w * (1 - 0.69 * u),
          1.614 + u * (0.549 + brake * 0.123),
          -0.676 - u * 0.617 + z * (1 - u * 0.751)
        )
        corner.n = axis(s * a, 0.114 - 0.55 * a + 0.8 * b, b)
      })
    } else if (car === 10) {
      // The rubber skirt flexes rearward with speed. It folds clear
      // of the propeller duct before water and air transformations.
      const fold = p.deploy || 0
      const flap = (u, v) => at(rearTrack + u * 0.284, 0.933 - 0.702 * v * (1 - fold),
        -1.456 - v * v * (0.054 + speed * (0.137 + 0.052 * sin(phase + s))) + fold * 0.714)
      const n = axis(0, 0.29, -1)
      for (let j = 0; j < 4; j++)
        quad(flap(-1, j / 4), flap(1, j / 4), flap(1, (j + 1) / 4), flap(-1, (j + 1) / 4),
          j === 3 ? trim : rubber, -5, field, 1, n)
      const rail = (u, h) => at(0.923 + u * 0.612, 0.921 + h - 0.043 * u, -1.477)
      quad(rail(0, 0), rail(1, 0), rail(1, 0.097), rail(0, 0.097), paint, -5, field, 1, n)
      for (let i = 0; i < 3; i++) {
        const pos = (u, h) => at(1.061 + 0.131 * i + u, 0.942 + h, -1.49)
        quad(pos(0, 0), pos(0.099, 0), pos(0.099, 0.044), pos(0, 0.044),
          open * 3 > i ? lamp : ink, -1, field, 1, n)
      }
      if (open > 0.34) glow(at(1.239, 0.98, -1.523), 0.56, lamp, open * 0.74)
    } else {
      const bug = car === 9
      const flex = 0.07 * sin(phase + s) * speed
      const lift = (bug ? 0.38 : 0.691) + 0.27 * brake + flex - s * steer * 0.17 * speed
      const fan = (u, y, z) => {
        const curve = u * u
        const width = bug ? 0.391 * (1 - 0.76 * curve) : 0.633 * (1 - 0.941 * u)
        const start = bug ? 0.392 : 0.577
        return at(
          start + (bug ? 1.037 + open * 0.21 : 1.213 + open * 0.214) * u,
          (bug ? 1.205 : 1.039) + (bug ? sin(u * PI) * 0.163 : 0.251 * u) + curve * lift +
            y * (1 - 0.657 * curve) - 0.24 * z * brake * u,
          (bug ? -0.897 - 0.369 * u : -0.528 - 0.951 * curve) + width * z
        )
      }
      const section = [
        [0, -0.057, -0.876, -0.87, -0.27], [trim, -0.011, -1, -0.12, -1],
        [lamp, 0.054, -0.963, 0.46, -1], [trim, 0.111, -0.781, 0.87, -0.42],
        [paint, 0.174, -0.103, 1, 0.13], [paint, 0.112, 0.789, 0.76, 0.53],
        [trim, -0.019, 1, -0.07, 1], [paint, -0.091, 0.384, -1, 0.06],
        [rubber, -0.057, -0.876, -0.87, -0.27],
      ]
      loft(quad, detail ? 13 : 4, section, (corner, u, row) => {
        const y = row[1], z = row[2], h = row[3], n = row[4]
        corner.p = fan(u, y, z)
        corner.n = axis(s * (n * u * 0.39 - h * lift * u), h, n)
      })
      const end = fan(0.97, 0.044, -1)
      glow(end, bug ? 0.914 : 0.763, lamp, 0.727 + open * 0.21 + 0.06 * sin(phase))
      if (bug) {
        const stalk = (u, r) => at(0.848 + 0.231 * u + r + 0.063 * u * u * sin(phase),
          1.263 + 0.636 * u, -0.638 - (0.23 + speed * 0.289) * u * u)
        for (let j = 0; j < 4; j++) {
          const a = j / 4, b = a + 0.25
          quad(stalk(a, -0.018), stalk(a, 0.018), stalk(b, 0.017), stalk(b, -0.017),
            hub, -5, field, 1, axis(s * 0.05, 0.11, -1))
        }
        const tip = stalk(1, 0)
        glow(tip, 1.03, lamp, 0.771 + 0.21 * sin(phase + s))
        const ring = [
          [0, -0.101, 0, -1], [hub, -0.058, 0.084, -0.5], [lamp, 0.029, 0.097, 0.28],
          [0xffed95, 0.078, 0.073, 0.77], [lamp, 0.098, 0, 1],
        ]
        loft(quad, detail ? 9 : 5, ring, (corner, u, row) => {
          const y = row[1], r = row[2], h = row[3]
          const a = cos(u * tau), b = sin(u * tau)
          corner.p = at(1.079 + 0.063 * sin(phase) + a * r, 1.899 + y, -0.868 - speed * 0.289 + b * r)
          corner.n = axis(s * a, h, b)
        })
      }
    }
  }
}

// The nose and seat still ride on the indexed shell. Close the tub
// beneath them so the rear paint never has to stand in for a side.
export function distantBody(quad, body, axis, car, paint, trim, shift) {
  const hull = designs[car]?.hull
  const station = (z, width, top, floor) => [
    body(-width * .91, floor, z), body(width * .91, floor, z),
    body(width, top, z), body(-width, top, z),
  ]
  const join = (a, b) => {
    quad(a[0], a[1], b[1], b[0], rubber, -5, field, 1, axis(0, -1, 0))
    quad(a[1], a[2], b[2], b[1], paint, -5, field, 1, axis(1, .16, .09))
    quad(a[2], a[3], b[3], b[2], paint, -5, field, 1, axis(0, 1, .16))
    quad(a[3], a[0], b[0], b[3], paint, -5, field, 1, axis(-1, .16, .09))
  }
  const back = hull
    ? station(hull[1][0], hull[1][1] + .47 * shift, hull[1][2] + .57 * shift, hull[1][3])
    : station(-1.13, 1, 1.08, .19)
  const nose = hull ? station(...hull[7]) : station(1.57, car === 4 ? .31 : .54, .61, .17)
  quad(back[3], back[2], back[1], back[0], paint, -5, field, 1, axis(0, 0, -1))
  quad(...nose, trim, -5, field, 1, axis(0, 0, 1))
  if (shift === 1) return join(back, nose)
  const center = hull ? station(...hull[4]) : station(.14, 1.33, 1.11, .24)
  // Let the folding pods take over the shoulders continuously. At
  // full extension the intermediate section is exactly redundant.
  if (shift) for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++)
      center[i][j] += shift * ((back[i][j] + nose[i][j]) * .5 - center[i][j])
  join(back, center)
  join(center, nose)
  if (!hull) return
  // The vanes, turbine cowls and roll bar keep their own silhouettes.
  // Their roots sit inside the tub, behind the driver's shoulders.
  const top = car === 10 ? 2 : car === 8 ? 1.87 : car === 9 ? 1.69 : 1.79
  const span = car === 10 ? .91 : car === 11 ? 1.96 : 1.57
  for (const s of sides) {
    const at = (x, y, z) => body(s * x * (1 - shift), y + (.7 - y) * shift, z * (1 - shift))
    const a = at(.79, .91, -1.31), b = at(.79, 1.24, -.42)
    const c = at(.42, 1.16, -1.11)
    const tip = at(span, top, car === 10 ? -.76 : -1.34)
    const edge = at(span, top - .25, car === 8 ? 0 : -.97)
    quad(a, b, edge, tip, paint, -5, field, 1, axis(s, 0, 0))
    quad(c, tip, edge, b, trim, -5, field, 1, axis(-s * .5, 1, .1))
    quad(c, a, tip, tip, trim, -5, field, 1, axis(0, .2, -1))
    quad(a, c, b, b, paint, -5, field, 1, axis(0, -1, 0))
  }
}
