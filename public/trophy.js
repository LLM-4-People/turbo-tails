import { sides as signs, tau as turn } from './math.js'
// The gloves pivot around the parallel sections of the cast handles.
export const handleX = 0.418

export function trophy(m) {
  const part = 'trophy'
  const { sin, cos, PI } = Math
  const gold = 0xffba0d,
    sun = 0xffe34a,
    shine = 0xfffed1,
    copper = 0xa74306
  const ink = 0x0a1949
  const sides = [16, 32, 56][m.detail]
  // Turn the profile from the foot, over the rolled lip and back down
  // into the hollow bowl. The lower flutes spiral around the stem.
  const profile = [
    [0, -0.46, ink],
    [0.153, -0.46, ink],
    [0.179, -0.455, copper],
    [0.191, -0.441, sun],
    [0.191, -0.429, shine],
    [0.185, -0.421, gold],
    [0.179, -0.42, copper],
    [0.175, -0.413, ink],
    [0.166, -0.369, 0x15357b],
    [0.163, -0.365, ink],
    [0.168, -0.36, gold],
    [0.169, -0.348, sun],
    [0.158, -0.338, shine],
    [0.122, -0.332, gold],
    [0.106, -0.321, copper],
    [0.081, -0.307, gold],
    [0.057, -0.282, sun],
    [0.052, -0.24, gold],
    [0.057, -0.215, copper],
    [0.078, -0.206, gold],
    [0.088, -0.193, shine],
    [0.083, -0.181, gold],
    [0.079, -0.177, copper],
    [0.09, -0.161, gold],
    [0.128, -0.145, sun, 0.006],
    [0.193, -0.108, gold, 0.012],
    [0.232, -0.052, 0xff8e08, 0.009],
    [0.248, 0.035, gold, 0.003],
    [0.266, 0.142, sun],
    [0.293, 0.28, gold],
    [0.3, 0.303, copper],
    [0.31, 0.31, sun],
    [0.31, 0.321, shine],
    [0.3, 0.328, gold],
    [0.3, 0.39, copper],
    [0.309, 0.397, sun],
    [0.319, 0.404, gold],
    [0.327, 0.419, 0xe17100],
    [0.328, 0.434, sun],
    [0.323, 0.45, shine],
    [0.305, 0.46, sun],
    [0.293, 0.457, shine],
    [0.282, 0.446, gold],
    [0.279, 0.43, copper],
    [0.28, 0.405, 0xe98103],
    [0.26, 0.3, 0xb64604],
    [0.233, 0.12, 0x742714],
    [0.21, 0.02, 0x64220e],
    [0.14, -0.08, 0x8e2f02],
    [0, -0.125, copper],
  ]
  const ring = (v) => profile[Math.round(v * (profile.length - 1))]
  m.patch(
    part,
    'lens',
    (u, v) => ring(v)[2],
    sides,
    profile.length - 1,
    (u, v) => {
      const [r, y, , flute = 0] = ring(v)
      const a = u * turn,
        x = r + flute * cos(a * 12 - y * 24)
      return [x * sin(a), y, x * cos(a)]
    },
    { fixed: true, wrapU: true }
  )
  // Narrow enamel inlay between two burnished gold beads.
  const checks = m.detail ? 32 : 16
  for (let i = 0; i < checks; i++)
    for (let j = 0; j < 2; j++) {
      m.patch(
        part,
        'gloss',
        (i + j) % 2 ? ink : 0xf2faff,
        2,
        1,
        (u, v) => {
          const a = (turn * (i + u)) / checks,
            height = j + v
          const r = 0.304 + 0.003 * height
          return [sin(a) * r, 0.324 + 0.0375 * height, cos(a) * r]
        },
        { fixed: true }
      )
    }
  const grip = [
    [0.271, 0.262, 0],
    [0.293, 0.286, 0.026],
    [0.336, 0.316, 0.036],
    [0.393, 0.323, 0.039],
    [0.432, 0.285, 0.041],
    [0.435, 0.219, 0.033],
    [handleX, 0.12, 0.046],
    [handleX, 0, 0.046],
    [handleX, -0.12, 0.046],
    [0.4, -0.176, 0.038],
    [0.345, -0.2, 0.03],
    [0.288, -0.171, 0.026],
    [0.212, -0.125, 0.031],
    [0.176, -0.092, 0.036],
  ]
  for (const s of signs)
    m.tube(
      part,
      'lens',
      (_, v) => m.mix(gold, sun, sin(v * PI)),
      grip.map(([x, y, r]) => [s * x, y, 0, r]),
      { cols: 16, steps: 4 }
    )
  // The rim blends back into the cup without piercing the inner wall.
  const face = (x, y, z) => [x, 0.129 + y, z + 0.182 * y]
  const rim = [
    [0, 0.294, 0x16449d],
    [0.128, 0.293, 0x0d2869],
    [0.138, 0.293, ink],
    [0.14, 0.295, copper],
    [0.144, 0.302, gold],
    [0.153, 0.304, shine],
    [0.159, 0.301, sun],
    [0.165, 0.293, gold],
    [0.172, 0.272, copper],
    [0.173, 0, copper],
  ]
  const edge = (v) => rim[Math.round(v * (rim.length - 1))]
  m.patch(
    part,
    'lens',
    (_, v) => edge(v)[2],
    sides,
    rim.length - 1,
    (u, v) => {
      const [r, z] = edge(v)
      const x = r * sin(turn * u),
        y = r * cos(turn * u)
      const back = Math.sqrt((0.264 + 0.182 * y) ** 2 - x * x) - 0.01
      return z ? face(x, y, z) : [x, 0.129 + y, back]
    },
    { wrapU: true, fixed: true }
  )
  const ray = (k) => {
    const a = (k * PI) / 5,
      r = k % 2 ? 0.065 : 0.137
    return [sin(a) * r, cos(a) * r]
  }
  for (let i = 0; i < 10; i++) {
    const [x, y] = ray(i),
      [a, b] = ray(i + 1)
    m.patch(
      part,
      'gloss',
      (_, v) => (v === 0 ? copper : i % 2 ? gold : sun),
      1,
      2,
      (u, v) => {
        const k = v === 1 ? 0 : v === 0 ? 1 : 0.89
        const h = k * (y + (b - y) * u)
        return face(k * (x + (a - x) * u), h, v === 1 ? 0.33 : v === 0 ? 0.289 : 0.307)
      },
      { fixed: true }
    )
  }
  const stoneRadius = [0.049, 0.044, 0.037, 0.026, 0],
    stoneHeight = [0.308, 0.325, 0.326, 0.334, 0.341]
  for (let i = 0; i < 8; i++) {
    m.patch(
      part,
      'gloss',
      (_, v) =>
        v === 0 ? copper : v === 0.25 ? shine : v === 0.5 ? ink : i % 2 ? 0x46e5ff : 0x1878e5,
      1,
      4,
      (u, v) => {
        const a = ((i + u) * PI) / 4
        const r = stoneRadius[v * 4]
        const z = stoneHeight[v * 4],
          h = cos(a) * r
        return face(sin(a) * r, h, z)
      },
      { fixed: true }
    )
  }
}
