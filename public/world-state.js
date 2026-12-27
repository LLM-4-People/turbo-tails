import { forwardSpeed, hz, roadHalfWidth } from './chassis.js'
import { clamp, mix, partitionPoint } from './math.js'

// A site moves with each lap's layout. Its slot and four shared state
// cells survive new laps, replays and reconnects.
const fields = 4
export const siteState = (w, s) => w.living?.[fields * s.slot] ?? 0
export const siteCount = (w, s) => w.living?.[fields * s.slot + 1] ?? 0
export const siteOwner = (w, s) => (w.living?.[fields * s.slot + 2] ?? 0) - 1
export const siteValue = (w, s) => w.living?.[fields * s.slot + 3] ?? 0
export function activateSite(w, s, p, value = 0) {
  const offset = fields * s.slot
  const state = w.living
  state[offset] = w.tick
  state[offset + 2] = p ? p.id + 1 : 0
  state[offset + 3] = value
  return ++state[offset + 1]
}

const start = w => fields * (w.track.siteCount ?? 0)
export const damageBase = (w, p) => start(w) + 2 * p.id
export const bridgeBase = w => start(w) + 2 * w.racers
export const worldBase = w => bridgeBase(w) + (w.track.world ? 2 : 0)

const before = (s, d) => s.d < d
export const firstSite = (sites, d) => partitionPoint(sites, d, before)
export function nearSite(track, d) {
  const sites = track.sites
  if (!sites?.length) return
  const i = firstSite(sites, d)
  const ahead = sites[i]
  const behind = sites[i - 1]
  return !behind || (ahead && ahead.d - d < d - behind.d) ? ahead : behind
}

// Keep swept contacts, pickups and finish timing in the same moving frame.
export function scaleSweep(move, factor) {
  move.stride *= factor
  move.distance *= factor
}

// Change motion in the moving deck's frame before the contact sweep.
// No position warps. The brake lets a driver disengage from a conveyor.
export function convey(move, along, across, grip) {
  const { p } = move
  const influence = grip * (1 - p.brake) * Math.min(1, p.v / 15)
  const ratio = 1 + clamp(along / Math.max(p.v, 18), -0.32, 0.75) * influence
  move.stride *= ratio
  const velocity = clamp(across * influence, -p.v * 0.45, p.v * 0.45) / roadHalfWidth
  move.x += velocity / hz
  p.lateral = mix(p.lateral, velocity, influence * 0.09)
  move.distance = forwardSpeed(p) * move.stride
}

export const lateralLimit = p => .68 * p.v / roadHalfWidth

// Input force is a lateral acceleration in m/s². Preserve total speed and
// account for the longer path across a banked or inverted road.
export function turn(move, force) {
  const { p } = move
  const limit = lateralLimit(p)
  p.lateral = clamp(p.lateral + force / (roadHalfWidth * hz), -limit, limit)
  move.x = p.x + p.lateral / (hz * (move.surfaceScale ?? 1))
  move.distance = forwardSpeed(p) * move.stride
}

export function boost(w, p, signal, ticks, cue = 'turbo') {
  p.boost = Math.max(p.boost, ticks)
  signal(w, p, cue)
}
