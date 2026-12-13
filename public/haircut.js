import { tau } from './math.js'
// Each lock follows a curved spine. A broad tapered section gives it a
// continuous silhouette as it turns, including from the driver's rear.
export function haircut(m) {
  const {
    id,
    detail,
    mix,
    p: { fur, cream },
  } = m
  const { cos, sin, PI } = Math
  const fox = id === 0,
    bunny = id === 1,
    panda = id === 2,
    otter = id === 5
  const cat = id === 3,
    tiger = id === 4,
    bird = id === 6,
    wolf = id === 7
  if (id === 8 || id === 10 || id === 11) return
  const cols = bird ? 9 : 10
  const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a]
  const unit = (a) => {
    const d = Math.hypot(...a)
    return a.map((t) => t / d)
  }

  const tint = (color) => (u, v) =>
    mix(color, v < 0.45 ? m.p.shade : cream, v < 0.45 ? 0.108 * (1 - v / 0.45) : 0.11 * (v - 0.45))
  const taper = (t) => 2.54 * Math.sqrt(t) * (1 - t) ** 0.91

  // Blend the root normal into the ellipsoid. The loose ends keep their
  // own lighting as the crest lifts in a turn.
  function comb(u, v, x, y, z, nx, ny, nz) {
    const r = Math.hypot(x / 0.87, y / 0.815, z / 0.765)
    const t = Math.max(0, Math.min(1, (r - 1.004) * 14)) * 0.89
    const k = 1 - t
    return [x * k + nx * t, y * k * 1.17 + ny * t, z * k * 1.31 + nz * t]
  }

  function lock(part, a, b, c, width, depth) {
    const along = unit(c.map((t, i) => t - a[i]))
    const normal = unit(cross(along, [1, 0, 0]))
    const wide = cross(normal, along)
    m.patch(
      part,
      'fur',
      tint(fur),
      cols,
      bird ? 6 : 7,
      (u, v) => {
        const t = (1 - cos(PI * v)) * 0.5,
          r = 1 - t
        const bulb = taper(t)
        const w = width * cos(tau * u) * bulb,
          d = depth * sin(tau * u) * bulb
        return a.map(
          (x, i) => r * r * x + 2 * t * r * b[i] + t * t * c[i] + w * wide[i] + d * normal[i]
        )
      },
      { wrapU: true, normal: comb }
    )
  }

  // The articulated crown moves independently of the fitted fringe.
  const tuft = (...args) => lock('crest', ...args)
  if (bird) {
    for (let i = 0; i < 4; i++) {
      const s = i / 3
      tuft(
        [0.073 - 0.125 * s, 0.61, 0.264 - 0.215 * s],
        [0.15 - 0.395 * s, 1.256 - 0.294 * s, -0.069 - 0.325 * s],
        [-0.38 - 0.115 * s, 1.133 - 0.552 * s, -0.341 - 0.388 * s],
        0.17 + 0.07 * s,
        0.163
      )
    }
  } else if (!bunny) {
    const h = [0.284, 0, 0.053, 0.126, 0.229, 0.164, 0, 0.16, 0, 0.194][id]
    const s = tiger || otter || wolf ? -1 : 1
    tuft(
      [-0.175 * s, 0.635, 0.213],
      [-0.128 * s, 0.751 + h * 0.711, 0.104],
      [0.279 * s, 0.795 + h, 0.045],
      0.142,
      0.139
    )
    if (!panda && (detail || h > 0.14)) {
      tuft(
        [0.042 * s, 0.597, 0.277],
        [0.111 * s, 0.827 + h * 0.541, 0.157],
        [(tiger ? 0.324 : 0.376) * s, 0.772 + h * 0.523, 0.091],
        0.137,
        0.108
      )
      tuft(
        [-0.152 * s, 0.657, 0.106],
        [-0.212 * s, 0.801 + h * 0.551, -0.084],
        [0.071 * s, 0.766 + h * 0.587, -0.271],
        0.134,
        0.121
      )
    }
  }
  if (bunny || (detail && (cat || wolf || otter || fox || id === 9))) {
    const s = wolf || bunny ? -1 : 1
    lock(
      'head',
      [-0.082 * s, 0.501, 0.563],
      [0.089 * s, 0.374, 0.792],
      [0.008 * s, fox ? 0.217 : 0.151, 0.781],
      0.105,
      0.057
    )
    if (detail)
      lock(
        'head',
        [-0.153 * s, 0.404, 0.608],
        [-0.024 * s, 0.359, 0.781],
        [-0.078 * s, 0.247, 0.746],
        0.062,
        0.035
      )
  }

  // Fan the tufts outwards along the latitude rings. Tapering the arc
  // instead of a flat chord lets every strand hug the round skull.
  function fan(color, n, root, tip, arc, lift, offset = 0) {
    const dye = tint(color)
    const rake = tip > 0 ? 0.491 : bird ? 0.922 : 0.824
    for (let i = -n; i <= n; i++) {
      const k = (i + offset) / n
      const start = root + 0.03 * cos(4.61 * i)
      const end = tip + 0.093 * Math.abs(k) + 0.068 * cos(i * 3.853 + arc * 1.61)
      const curl = 0.081 * sin(1.37 * i + tip)
      m.patch(
        'head',
        'fur',
        dye,
        8,
        detail === 2 ? 5 : 6,
        (u, v) => {
          const t = (1 - cos(PI * v)) * 0.5
          const spread = taper(t)
          const f = tau * u
          const a =
            k * arc * (0.43 + 0.57 * t) + (cos(f) * spread * 0.682 * arc) / n + curl * sin(t * PI)
          const b = start + (end - start) * t + 0.018 * k * k
          const d = -0.036 + lift * (rake * t + 0.62 * spread * (-sin(f) + 0.528))
          const radius = cos(b)
          return [sin(a) * (0.87 + d) * radius, (0.815 + d) * sin(b), -cos(a) * (0.765 + d) * radius]
        },
        { wrapU: true, normal: comb }
      )
    }
  }
  if (bird) {
    fan(m.p.scarf, 3, -0.183, -0.837, 1.162, 0.071)
    fan(0xffc929, 3, -0.078, -0.684, 1.134, 0.117, 0.059)
  }
  if (wolf && detail) fan(fur, 5, -0.106, -0.719, 1.368, 0.085, 0.287)
  if (bird || (detail && (cat || wolf || fox))) {
    fan(
      fur,
      4,
      0.063,
      bird ? -0.328 : -0.471,
      bird ? 1.134 : 1.347,
      bird ? 0.139 : fox ? 0.063 : 0.096
    )
  }
  if (detail && (cat || wolf || bird || fox || otter)) {
    const lift = fox || otter ? 0.069 : 0.096
    fan(fur, 5, 1.469, 0.44, 1.15, lift)
    if (detail === 2) fan(fur, 4, 1.488, 0.738, 1.197, lift * 1.197, -0.241)
  }
}
