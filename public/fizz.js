import { samePath } from './branches.js'
import { clamp, smooth, fromSeed } from './math.js'
import { pilotSpecs } from './roster.js'
import { hz } from './chassis.js'
import { conditions } from './weather.js'

export const swayRoll = .058
export const tossTicks = Math.round(.6 * hz)
export const dizzyTicks = p => Math.ceil(3 * hz * pilotSpecs[p.skin].effectTime)
export const fizzStrength = p => smooth(Math.min((dizzyTicks(p) - p.dizzy) / 11, p.dizzy / 24))

// Another pickup or hit can replace the last signal between frames.
// Both bottle clocks still identify the original tick after a correction.
export const lobTick = (p, tick) => p.lob && tick + p.lob - tossTicks
export const fizzTick = (p, tick) => p.dizzy && tick + p.dizzy - dizzyTicks(p)

// A shared race clock keeps the steering and camera in phase on every client.
// The second oscillation breaks the rhythm even on the same driver.
export function sway(p, tick) {
  const t = tick / hz
  return fizzStrength(p) * (.76 * Math.sin(t * 7.2) + .24 * Math.sin(t * 13.4))
}

const relief = .6
const offset = (p, tick) => .54 * sway(p, tick)
export function wobbleSteer(p, tick, steer) {
  return clamp(steer + offset(p, tick) * (1 - relief * Math.abs(steer)), -1, 1)
}

// The wheels follow input with a short lag. Undo the observed sway before
// prediction applies it again, keeping the current fade at either end.
const wheelLag = 2
export function heldSteer(p, tick) {
  if (!p.dizzy) return p.steer
  const shift = offset(p, tick - wheelLag)
  const turn = p.steer - shift
  return clamp(turn / (1 - relief * shift * Math.sign(turn)), -1, 1)
}

export function incomingBottle(w, p) {
  for (const a of w.players) if (a.target === p.id + 1) return a.lob
  return 0
}

// The race and a driver's estimate of friendly fire use the same reach.
export const shockRange = (p,r) => r !== p && samePath(r,p) && r.d - p.d < 80 && r.d - p.d > -18
export const stormRange = (p,r) => r !== p && samePath(r,p) && Math.abs(r.d - p.d) < 48
export function bottleRange(p,r,range) {
  const d = r.d - p.d
  return r !== p && samePath(r,p) && d >= -32 && d <= 55 && Math.abs(d) <= range
}

// One draw from all reachable rivals, in stable grid order. Never send two
// bottles at a single kart. A shield or a well-timed jump can still save it.
export function bottleTarget(w, p, range = conditions(w.track, p.d, w.tick, p.x, p.dazzle).range) {
  const rand = fromSeed(w.seed ^ Math.imul(w.tick, 796405) ^ Math.imul(7919, p.id + 1))
  let target, count = 0
  for (const r of w.players) {
    if (r.finish || r.immune || r.dizzy || !bottleRange(p,r,range) || incomingBottle(w,r)) continue
    if (rand() * ++count < 1) target = r
  }
  return target
}
