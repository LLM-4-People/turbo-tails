import { mod, sides } from './math.js'
import { pageant, railOffset, stackTop, wheelRadius } from './pageant.js'
import { reserved } from './exposure.js'

// Reject a whole moving model only when its full extent and its shadow
// have left the view. The model itself never rotates to face the viewer.
function visible(world, point, size) {
  const far = point[2] + size
  return far > .27 && Math.abs(point[0]) < far * (world.sideLimit ?? Infinity) + size + 6
}

// Sample the travel vector in the same curved, banked coordinates as
// the deck. A ship can keep a level keel while a train follows the grade.
function heading(from, to, pitch) {
  const dx = to[0] - from[0], dz = to[2] - from[2]
  return {
    yaw: Math.atan2(dz, dx),
    pitch: pitch ?? Math.atan2(to[1] - from[1], Math.hypot(dx, dz)),
  }
}
const compact = (world, point, size) => world.compact || point[2] > size * 14

export function travel(quad, world, kind, point, ahead, size, t, pitch, roll = 0, alpha = 1) {
  if (!visible(world, point, size)) return
  const frame = heading(point, ahead, pitch)
  pageant(quad, kind, point, size, frame.yaw, frame.pitch, roll, t, alpha, compact(world, point, size))
}

// Fly an oval over the course, with the driver at its centre.
// A changing radius brings the nose into view. Time, seed and the driver's
// heading fix the trajectory before the spectator rotates or zooms.
export function skyParade(quad, world, w, turn, t, alpha) {
  const { id } = w.track
  if (id > 2 || alpha <= .008) return
  const seed = w.seed % 1573
  const view = world.yaw + turn * .72 / 634
  const frequency = id === 0 ? .015 : id === 1 ? .033 : .05
  const height = id === 0 ? 33 : id === 1 ? 36 : 41
  const amplitude = id === 0 ? 2.8 : id === 1 ? 4.5 : 3.86
  for (let i = 0; i < (id === 2 ? 3 : 1); i++) {
    const speed = id === 0 ? .19 : id === 1 ? -2.1 : (i % 2 ? -1 : 1) * (2.6 + i * 1.25)
    const phase = (seed * (i + 1) - 820 + t * speed) / 634
    const angle = phase - view
    const bend = 2 * phase + .72 * i
    const radius = 136 + 25 * Math.sin(bend)
    const drift = 50 * Math.cos(bend)
    const beat = t * frequency + i
    const y = height - 14.6 * i - amplitude * Math.sin(beat)
    const pos = [radius * Math.sin(angle), y - world.eye, world.radius + radius * Math.cos(angle)]
    const size = id === 0 ? 23 : id === 1 ? 20 : 10 + 3.65 * i
    if (!visible(world, pos, size)) continue
    const yaw = id ? Math.atan2(drift, radius) - angle + (speed < 0 ? Math.PI : 0) : view + .26 * Math.sin(t * .009)
    const pitch = id ? Math.atan2(-amplitude * frequency * Math.cos(beat),
      Math.abs(speed) * Math.hypot(radius, drift) / 634) : .03 * Math.sin(beat)
    pageant(quad, id ? id + 3 : 0, pos, size, yaw, pitch, (id ? .17 : .034) * Math.cos(beat), t, alpha, compact(world, pos, size))
  }
}

export const engineLength = 10.5
export const halfGauge = railOffset * engineLength

// Run the crank by distance, and release smoke from the actual stack
// even on the rising desert shelf or while crossing the wooden bridge.
export function locomotive(draw, world, position, ahead, distance, t, behind = position) {
  if (!visible(world, position, engineLength)) return
  const { yaw, pitch } = heading(behind, ahead)
  pageant(draw.quad, 3, position, engineLength, yaw, pitch, 0, distance / (engineLength * wheelRadius), 1,
    compact(world, position, engineLength))
  const c = Math.cos(pitch), s = Math.sin(pitch)
  const stack = engineLength * (stackTop[0] * c - stackTop[1] * s)
  const height = engineLength * (stackTop[0] * s + stackTop[1] * c)
  const x = Math.cos(yaw), z = Math.sin(yaw)
  for (let j = 0; j < 7; j++) {
    const trail = stack - j * .79
    const lift = height + j * (.61 + .074 * Math.sin(t * .093 + j))
    draw.billboard([position[0] + x * trail, position[1] + lift, position[2] + z * trail],
      1 + j * .36, 1 + j * .38, undefined, 0xffecce, .63 - j * .058, -4)
  }
}

const railway = 63
const railHead = .09
// Project each rail head once. The far wall is hidden by the steel,
// so reuse its two corners for the foot of the visible wall.
function railFoot(top, out) {
  out[0] = top[0]
  out[1] = top[1] - railHead
  out[2] = top[2]
  return out
}
export function desertRails(quad, at, side, z, shelf, corners) {
  for (const s of sides) {
    const x = side * railway + s * halfGauge, y = shelf + railHead
    const a = at(z, x - .13, y, corners[0]), b = at(z, x + .13, y, corners[1])
    const c = at(z + 3, x + .13, y, corners[2]), d = at(z + 3, x - .13, y, corners[3])
    quad(a, b, c, d, 0x67554b)
    if (a[0] * d[2] > d[0] * a[2]) quad(a, d, railFoot(d, c), railFoot(a, b), 0x403237)
    else if (c[0] * b[2] > b[0] * c[2]) quad(c, b, railFoot(b, a), railFoot(c, d), 0x403237)
  }
}

const sailSpeed = .092
export function waysideTraffic(draw, world, w, p, t) {
  const { track, seed } = w
  const { id, length } = track
  if (id > 1 || (track.circuit ?? id) !== id) return
  const { at, start, sea, layout } = world
  const distance = t * (id ? .46 : sailSpeed)
  const origin = world.orbit ? start : p.d
  for (let i = 0; i < 3; i++) {
    const d = origin + mod(seed * 37 + i * length / 3 + distance - origin, length)
    if (!draw.distance(d - p.d) || reserved(track, d, 18, 12)) continue
    const s = i % 2 ? -1 : 1
    if (id) {
      const x = s * railway, y = layout.edge.shelf + railHead
      // Balance the middle axle against the two outer bogies on a crest.
      const position = at(d, x, y), ahead = at(d + 3, x, y), behind = at(d - 3, x, y)
      position[1] += .25 * (ahead[1] + behind[1] - 2 * position[1])
      locomotive(draw, world, position, ahead, distance, t, behind)
    } else {
      const x = s * 59
      const pos = at(d, x)
      const rock = t * .043 + i
      pos[1] = sea + .047 * Math.sin(rock)
      travel(draw.quad, world, 1, pos, at(d + 3, x), 10, t, .015 * Math.cos(rock), .04 * Math.sin(rock * .7))
      const phase = mod(t + seed, 362) / 114
      if (phase >= 1) continue
      const u = s * (54 + phase * 9)
      const leap = at(d + 13, u)
      leap[1] = sea - 2.5 + phase * (1 - phase) * 24
      const run = sailSpeed * 114
      const pitch = Math.atan2((1 - 2 * phase) * 24, Math.hypot(run, 9))
      travel(draw.quad, world, 2, leap, at(d + 13 + run, u + s * 9), 5, t, pitch)
    }
  }
}
