import { sides, tau } from './math.js'
import { frills, sharkFins } from './fins.js'

// Centre, half-extents, taper, splay, cup depth and lining tint.
// Keeping a single shell per ear lets the rim roll into the lining even
// in profile as the ears flick back under braking.
const shapes = [
  [0.66, 0.812, 0.262, 0.443, 0.226, 0.67, 0.174, 1.12, 0xef9a76],
  [0.519, 1.058, 0.283, 0.72, 0.193, -0.23, 0.169, 1.17, 0xf585a0],
  [0.644, 0.758, 0.348, 0.354, 0.246, 0, 0.045, 0.39, 0x352839],
  [0.678, 0.762, 0.291, 0.398, 0.216, 0.53, 0.207, 1.06, 0xed9dc9],
  [0.643, 0.751, 0.331, 0.342, 0.225, 0.025, 0.043, 0.8, 0x2d1d28],
  [0.662, 0.656, 0.264, 0.268, 0.174, 0.06, 0.078, 0.98, 0xe2aba5],
  null,
  [0.65, 0.801, 0.273, 0.437, 0.234, 0.63, 0.16, 1.09, 0xb79db8],
  null,
  [0.811, 0.583, 0.287, 0.256, 0.213, 0.42, 0.389, 1.17, 0xf1ab79],
]

// Velvet antlers grow from the skull, leaving the ears free to flick
// underneath. The tines turn to amber just before their rounded tips.
function antlers({ p, tube, mix, detail }) {
  for (const s of sides) {
    const tine = (path) => tube('head', 'velvet',
      (u, v) => mix(p.shade, 0xffb651, Math.max(0, v - 0.52) ** 2 * 4.1),
      path.map(([x, y, z, r]) => [s * x, y, z, r]), { cols: detail ? 10 : 8, steps: 2 })
    tine([
      [0.414, 0.46, -0.079, 0.126],
      [0.478, 0.795, -0.086, 0.105],
      [0.661, 0.979, -0.126, 0.09],
      [0.733, 1.195, -0.206, 0.076],
      [0.686, 1.377, -0.239, 0.05],
      [0.664, 1.432, -0.229, 0],
    ])
    tine([
      [0.537, 0.859, -0.088, 0.069],
      [0.473, 1.027, -0.015, 0.069],
      [0.45, 1.188, 0.056, 0.043],
      [0.468, 1.236, 0.069, 0],
    ])
    tine([
      [0.692, 1.052, -0.143, 0.071],
      [0.853, 1.107, -0.192, 0.069],
      [0.968, 1.219, -0.208, 0.045],
      [0.996, 1.272, -0.197, 0],
    ])
  }
}

export function ears(m) {
  const {
    id,
    p: { fur, shade, cream },
    mix,
  } = m
  if (id === 8) return frills(m)
  if (id === 10) return sharkFins(m)
  if (id === 9) antlers(m)
  if (!shapes[id]) return
  const [x, y, width, height, depth, taper, splay, cup, lining] = shapes[id]
  const rabbit = id === 1
  const dark = id === 2 || id === 4
  const velvet = mix(lining, shade, 0.31)

  for (const side of sides) {
    const part = side < 0 ? 'earL' : 'earR'
    const flip = side < 0

    // Bend each outer edge slightly away from the face. Pixel's ears
    // diverge at their tips, with a soft forward curl on her left.
    function form(k, t, d) {
      const reach = width * (1 - taper * t) * k
      const arch = rabbit ? 0.069 * side * t * (1 + t) - 0.063 * (1 - t * t) : 0
      return [
        side * (x + splay * t - (rabbit ? 0.031 * side * (1 + t) : 0) + reach),
        y + height * t - (id === 9 ? reach * 0.32 + 0.045 * t * t : 0),
        -0.028 + depth * d - reach * 0.3 - arch,
      ]
    }

    function shell(u, v) {
      const angle = u * tau
      const a = rabbit ? angle - 0.32 * Math.sin(angle) : angle
      const r = Math.sin(v * Math.PI)
      const z = Math.cos(v * Math.PI)
      const k = r * Math.sin(a)
      let d = z - cup * Math.max(0, z) ** 5 * (1 - 0.24 * k)
      if (id === 4) d += 0.37 * Math.max(0, z) ** 15
      return form(k, r * Math.cos(a), d)
    }

    function paint(u, v, _, h) {
      const t = (h - y) / height
      let outer = dark ? shade : fur
      if (id === 0) {
        const rim = Math.max(0, 1 - Math.abs(v - 0.32) * 5)
        const tip = (t - 0.18) * 3.7 + rim * 1.91 + 0.13 * Math.sin(18 * Math.PI * u)
        outer = mix(fur, 0x322636, tip)
      }
      if (id === 7) outer = mix(fur, shade, t * 0.78 + 0.33)
      if (id === 9) outer = mix(fur, shade, 0.1 + 0.92 * (t + 0.1) ** 2)
      const inside = mix(
        lining,
        velvet,
        0.32 - 0.38 * t + 0.26 * Math.sin(tau * u) * Math.sin(Math.PI * v)
      )
      const color = mix(outer, inside, (0.253 - v) * 19)
      // Tiger ocelli sit on both surfaces of the pinna.
      if (id === 4) return mix(color, cream, (0.154 - Math.min(v, 1 - v)) * 28)
      return color
    }

    const deer = id === 9
    m.patch(part, 'fur', paint, deer ? (m.detail ? 24 : 18) : 30, deer ? (m.detail ? 20 : 13) : 24, shell, { wrapU: true, flip })
    if (!m.detail || (taper < 0.5 && id !== 9)) continue

    // Overlapping locks grow from inside the bowl and taper to
    // different lengths, keeping each tip legible on a turning head.
    const tint = mix(cream, lining, id === 3 ? 0.66 : 0.11)
    for (let i = 0; i < 3; ++i) {
      m.patch(
        part,
        'fur',
        (u, v) => mix(velvet, tint, 0.44 + v),
        16,
        9,
        (u, v) => {
          const a = u * tau
          const w = Math.sin(v * Math.PI) ** 0.64 * (1 - 0.62 * v)
          return form(
            -0.55 + (0.826 - 0.099 * i) * v,
            -0.39 + i * 0.148 + v * (0.257 + 0.173 * i) + 0.37 * w * Math.cos(a),
            0.21 + 0.25 * v + w * (0.44 - 0.071 * i + 0.18 * Math.sin(a))
          )
        },
        { wrapU: true, flip }
      )
    }
  }
}
