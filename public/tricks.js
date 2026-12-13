import { inTransit } from './altitude.js'
import { fromSeed, smooth, tau } from './math.js'
import { kartSpecs } from './roster.js'
import { hoverHeight, hz } from './chassis.js'

// A fresh tap earns a single landing award, even on a double roll.
// Measure the window against the actual arc so Pixel and moon jumps
// leave more time to line up the tap.
const held = -1,
  ready = 1,
  good = 2,
  perfect = 3
const open = 0.31,
  close = 0.56,
  cutoff = 0.63
const phase = (p, ahead = 0) => (p.air - p.jump + ahead) / p.air
const sweet = (k) => k >= open && k <= close
const airborneKart = (p) => p.jump > 0 && !inTransit(p.route) && p.glide < 0
const pending = (p) => Math.abs(p.trick) === ready && airborneKart(p)

export function clearTrick(p) {
  p.trick = p.spinAt = p.twist = 0
}

// A launch may be from the road, a broken bridge or another jump.
// Carry the exact intercept when a second impulse redirects the kart.
export function jumpArc(p, duration, lip = 0) {
  if (duration <= p.jump) return
  p.takeoff = p.jump ? hoverHeight(p) : lip
  if (p.trick && p.trick < good) clearTrick(p)
  p.air = p.jump = duration
}

export function armTrick(p, drift) {
  if (!p.stun && airborneKart(p) && p.jump === p.air) p.trick = drift ? held : ready
}

export function trickCue(p) {
  if (!pending(p)) return null
  // Show the outcome of a tap on the next simulation step.
  const k = phase(p, 1)
  if (k > cutoff) return null
  return {
    progress: k / cutoff,
    start: open / cutoff,
    end: close / cutoff,
    held: p.trick === held,
    perfect: sweet(k),
  }
}

export function advanceTrick(p, input, tick, landed) {
  if (landed) {
    const result = p.trick
    clearTrick(p)
    if (result >= good) {
      p.boost += result === perfect ? hz : hz / 2
      return result === perfect ? 'perfect' : 'stunt'
    }
    return
  }
  // A wing or an item can catch a jumping kart. Let a roll in progress
  // finish on its own clock, but never arm a new one from a power-up.
  if (p.trick >= good && p.jump) return
  if (!pending(p) || p.jump === p.air || phase(p) > cutoff || p.stun) {
    clearTrick(p)
    return
  }
  if (!input.drift) {
    p.trick = ready
    return
  }
  if (p.trick === held) return
  const hand =
    Math.abs(input.steer) > 0.2 ? -Math.sign(input.steer) : (tick + p.car + p.id) & 1 ? 1 : -1
  p.trick = sweet(phase(p)) ? perfect : good
  p.spinAt = tick
  p.twist = hand * p.jump
  return 'trick'
}

// Decide at takeoff. Skill changes the reaction time and the chance of
// trying. The computer sends the same drift press as a human controller.
export function botTrick(w, p) {
  if (p.trick !== ready || !pending(p)) return false
  const takeoff = w.tick - 1 - (p.air - p.jump)
  const random = fromSeed(
    Math.imul(w.seed, 0x85ebca6b) ^ Math.imul(p.id + 1, 73471) ^ Math.imul(takeoff, 0x9e3779b9)
  )
  const skill = 0.28 * w.level + (0.44 * w.pace) / 1000
  if (random() > 0.34 + 0.58 * skill) return false
  const target = (open + close) / 2 + (random() - 0.5) * (0.64 - 0.33 * skill)
  return w.tick - takeoff >= Math.max(10, target * p.air)
}

const still = Object.freeze({ pitch: 0, roll: 0, yaw: 0, rise: 0, side: 0 })
// Light karts snap into the turn. The heavier ones lead with a shoulder
// and unwind late. Keep the axis near the seat, above the chassis pivot.
export function trickPose(p, t) {
  if (!p.jump || !p.twist || p.trick < good) return still
  const elapsed = t - p.spinAt
  const span = Math.abs(p.twist)
  // Set the wheels upright two ticks before touchdown.
  const duration = Math.min(span, elapsed + p.jump, hz * 1.42) - 2
  if (elapsed <= 0 || elapsed >= duration) return still
  const u = elapsed / duration
  const k = kartSpecs[p.car].roll
  const dir = Math.sign(p.twist)
  const turns = p.trick === perfect && span >= hz * 0.86 ? 2 : 1
  const roll = tau * dir * turns * smooth(u + k * u * (1 - u))
  const swing = Math.sin(roll)
  const tilt = 1 - Math.cos(roll)
  return {
    roll,
    yaw: dir * tilt * (0.1 + k * 0.11),
    pitch: 0.12 * dir * swing + k * 0.079 * tilt,
    rise: (1.18 - k * 0.06) * tilt + 0.21 * swing * swing,
    side: 0.98 * swing,
  }
}
