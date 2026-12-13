import { sides, tau } from './math.js'
// Sweep an airfoil from root to tip. Its flattened cross-section keeps
// the front and trailing edges together as the appendage flexes.
const { cos, sin, PI } = Math
const circle = { wrapU: true }

function plume(m, part, colour, section, cols, rows, flip = false) {
  m.patch(part, 'gloss', colour, cols, rows, (u, v) => {
    const t = 0.5 - 0.5 * cos(v * PI)
    const r = Math.sqrt(t * (1 - t)) * 2
    return section(t, r * sin(u * tau), r * cos(u * tau))
  }, { ...circle, flip })
}

// Corail's feathered gills follow the ear joints. The pale filaments
// grow from both sides of a scarlet stalk that is visible from behind.
export function frills(m) {
  const { mix, detail, p: { fur, shade, cream } } = m
  const coral = 0xfd426e
  for (const side of sides) {
    const part = side < 0 ? 'earL' : 'earR'
    for (let k = -1; k <= 1; k++) {
      const arch = 0.39 + k * 0.74
      const dx = cos(arch), dy = sin(arch)
      const length = k === 1 ? 0.93 : k ? 0.61 : 0.78
      const root = [0.626 - 0.057 * k, 0.115 + 0.273 * k, -0.058]
      const axis = (t, w, z) => {
        const along = length * t
        const bend = 0.118 * t * (2.48 * t - 1.51) + w
        return [
          side * (root[0] + along * dx - bend * dy),
          root[1] + along * dy + bend * dx,
          root[2] - t * t * 0.253 + z,
        ]
      }
      const dye = (u, v) => {
        const fringe = Math.abs(sin(u * tau))
        const base = mix(shade, coral, 2 * v - 0.16)
        return mix(base, fur, 0.67 * fringe ** 3 + 0.36 * v)
      }
      plume(m, part, dye, (t, w, z) => {
        const width = 0.155 + 0.018 * k + (detail ? 0.023 * cos(33 * t) : 0)
        return axis(t, width * w, z * 0.063)
      }, 12, detail ? 23 : 12, side > 0)
      if (detail) {
        const stalk = [0, 0.24, 0.48, 0.71, 0.91, 1].map(t =>
          [...axis(t, 0, 0), 0.086 * Math.sqrt(1 - t ** 3)])
        m.tube(part, 'gloss', (u, v) => mix(shade, coral, v * 0.83), stalk, {cols: 9})
      }
    }
  }
  // A low, rippled dorsal crest above the frames.
  plume(m, 'crest', (u, v) => mix(coral, cream, 0.23 + 0.35 * sin(v * PI)), (t, w, h) =>
    [w * 0.083, 0.61 + h * 0.344 + 0.068 * sin(t * PI * 4), 0.42 - 1.04 * t], 16, 17)
}

// Squal's swept dorsal fin curves over its trailing edge. The short
// pectoral fins bank with the driver's head instead of facing the camera.
export function sharkFins(m) {
  const { mix, p: { fur, shade, cream } } = m
  const colour = (u, v) => mix(fur, shade, 0.16 + 0.74 * v ** 3)
  plume(m, 'crest', colour, (t, w, z) => [
    w * (0.192 - 0.118 * t) - 0.112 * t ** 3,
    0.52 + 0.797 * t,
    -0.159 - 0.574 * t * t + z * (0.659 - 0.618 * t),
  ], 18, 18)
  for (const s of sides) {
    const fin = s < 0 ? 'earL' : 'earR'
    plume(m, fin, (u, v) => mix(colour(u, v), cream, -2.4 * cos(tau * u) - 0.81),
      (t, z, h) => [
        s * (0.624 + 0.563 * t),
        -0.014 + t * (0.32 * t - 0.24) + h * (0.19 - 0.17 * t),
        -0.062 - 0.789 * t ** 2 + z * (0.427 - 0.382 * t),
      ], 14, 13, s < 0)
  }
}
