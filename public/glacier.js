import { smooth } from './math.js'

export const snow = 3
export const skiDepth = (f, d) => smooth(Math.min(d - f.start, f.end - d) / 18)

// Cross-sections use the same normalized coordinates as steering. The
// polished strip meanders independently of the course's own bends.
export function frozenLane(f, d) {
  const z = d - f.start
  const sweep = z * (0.021 + 0.0024 * f.shape) + f.phase
  const center = f.side * (0.335 * Math.sin(sweep) + 0.062 * Math.sin(z * 0.054 - f.phase))
  const radius = 0.293 + 0.046 * Math.cos(z * 0.047 + f.phase)
  return { center, radius }
}

export const iceDepth = (lane, x) => lane.radius - Math.abs(x - lane.center)
export const glacierTerrain = (f, d, x) => iceDepth(frozenLane(f, d), x) >= 0 ? 2 : snow

export const bermStart = 0.74
export const bankPressure = x => Math.max(0, Math.abs(x) - bermStart) / (1 - bermStart)
// A parabolic shoulder continues beyond the steering limit as a tangent
// so the outside runner can reach the top without clipping into the wall.
export function bermHeight(f, d, x) {
  const reach = Math.max(0, Math.abs(x) - bermStart)
  const width = Math.min(1 - bermStart, reach)
  return skiDepth(f, d) * 3 * width * (2 * reach - width)
}
