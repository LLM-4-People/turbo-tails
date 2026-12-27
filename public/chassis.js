// Shared by the simulation, renderer and kart worker.
import { roadHalfWidth } from './branches.js'
import { flightHeight } from './gaps.js'
import { clamp, smooth, mod } from './math.js'
import { pilotSpecs, kartSpecs } from './roster.js'

export const driftThreshold = 0.31
export const hz = 60
// x spans -1 to +1 across the road. Forward distance is in metres.
export { roadHalfWidth }
export const curbHeight = (x) => 0.14 * clamp((Math.abs(x) - 8) / 0.2, 0, 1)
export const forwardComponent = (v, lateral) => Math.sqrt(Math.max(0, v ** 2 - (lateral * roadHalfWidth) ** 2))
export const forwardSpeed = p => forwardComponent(p.v, p.lateral)
export const glideLanding = 34
const glideRise = 22
export const rampTicks = 47
export const jumpTicks = (w, p, duration = rampTicks) =>
  Math.round(duration * (w.event === 2 ? 96 / rampTicks : 1) * pilotSpecs[p.skin].jumpTime)
export function hoverHeight(p, aheadTicks = 0) {
  const { air, glide, takeoff = 0 } = p
  const jump = p.jump - aheadTicks
  if (!air || jump <= 0) return 0
  // A banked wing spends lift turning. The pilot flares near the ground
  // to touch down at about two metres per second.
  if (glide >= 0) {
    const u = Math.min(1, (air - jump) / glideRise)
    const v = Math.min(1, jump / glideLanding)
    const lift = 2.8 - 0.16 * (p.steer || 0) ** 2 - 0.64 * clamp(1 - (p.v ?? 31) / 31, 0, 1) ** 2
    const altitude = glide + (lift - glide) * u * (1.5 - 0.5 * u * u)
    return altitude * (smooth(v) + 0.4 * v * (1 - v) ** 2)
  }
  const t = jump / air
  if (typeof takeoff === 'object') {
    const d = aheadTicks ? p.d + (forwardSpeed(p) * aheadTicks) / hz : p.d
    return flightHeight(takeoff, d, air / hz, t)
  }
  // Ordinary jumps share a launch impulse, with lower gravity for a
  // long glide. An item used in the air carries its exact launch height.
  const impulse = (4 * 1.86 * hz) / (rampTicks * Math.sqrt(Math.max(1, air / rampTicks)))
  return t * (takeoff + (impulse * (air - jump)) / hz)
}

// Height and curvature share the metre grid for the whole race. Only
// the starting rows and sight lines past the finish need to wrap.
export function roadIndex(track, d) {
  const i = Math.floor(d)
  return i >= 0 && i < track.bend.length ? i : mod(i, track.bend.length)
}
export const curve = (track, d) => track.bend[roadIndex(track, d)]

// Wheel centres in metres from the same origin used to draw the kart.
export const contactHeight = (center, x, z, along, across) => curbHeight(center + x * along + z * across)
export const frontTrack = 1.165
export const rearTrack = 1.34
export const frontAxle = (car) => kartSpecs[car].axle
export const rearAxle = -0.78
export const chassisLift = (car) => kartSpecs[car].lift

// The nose leads the direction of travel on turn-in, particularly in a slide.
export function heading(p) {
  const travel = Math.atan2(p.lateral * roadHalfWidth, Math.max(19, p.v))
  const lead = p.steer * (p.jump ? 0.09 : 0.26 + 0.14 * p.slide)
  const limit = 0.43 + 0.13 * p.slide
  return clamp(0.6 * travel + lead, -limit, limit) * Math.min(1, p.v / 12)
}

// Sample the last interval before flight timers clear. The lowest
// corner lands first and supplies a righting moment.
export function touchdown(p, sinkRate = hz * hoverHeight(p)) {
  const impulse = Math.min(4.28, sinkRate * 0.36)
  p.heaveRate -= impulse
  p.pitchRate -= p.pitch * impulse * 4
  p.rollRate -= p.roll * impulse * 4
}

// Each chassis fixes its wheelbase, load distribution and spring rate.
const suspensionSpecs = kartSpecs.map((kart) => {
  const k = kart.spring / kart.mass
  const front = kart.axle
  const span = front - rearAxle
  const rearLoad = front / span
  const frontLoad = 1 - rearLoad
  const lateral = rearLoad * rearTrack ** 2 + frontLoad * frontTrack ** 2
  return { k, omega: Math.sqrt(k), front, span, rearLoad, frontLoad, lateral }
})

export function suspension(p, ax, ay, vertical, rearKerb, frontKerb, incidence = 0, freeTravel = 0) {
  const spec = suspensionSpecs[p.car]
  const { k, omega } = spec
  const height = chassisLift(p.car)
  let lift, tilt, lean
  if (p.jump) {
    // Pitch follows the trajectory, levelling the tyres before contact.
    const vy = hz * (hoverHeight(p, 1) - hoverHeight(p))
    const flare = Math.min(1, p.jump / (hz * 0.28))
    lift = 0.037 * flare
    tilt = clamp(vy / Math.max(30, p.v), -0.172, 0.184) * flare
    lean = p.glide >= 0 ? -p.steer * 0.13 * flare : 0
  } else {
    // Support the centre of mass between axles. A rear tyre on a
    // kerb tips the nose down. A front tyre pitches the nose up.
    const { front, span, rearLoad, frontLoad, lateral } = spec
    const bank =
      (Math.sign(p.x) * ((rearKerb * rearLoad) / rearTrack + (frontKerb * frontLoad) / frontTrack)) / 2
    const pressure = Math.min(7, p.v * p.v * 0.00029)
    lift = (rearKerb * rearLoad + frontKerb * frontLoad) / 2 - (vertical + pressure) / k
    // Progressive springs resist the final part of their travel.
    const pitch = (ax * 0.65) / (-front * rearAxle * k)
    tilt = incidence + (frontKerb - rearKerb) / (2 * span) + pitch / Math.sqrt(1 + (pitch / (0.088 + height)) ** 2)
    lean = bank + (ay * 0.77) / (lateral * k)
  }

  // Semi-implicit integration, with slower rebound than compression.
  p.pitchRate += (k * 0.86 * (tilt - p.pitch) - omega * 1.14 * p.pitchRate) / hz
  p.rollRate += (k * 0.74 * (lean - p.roll) - omega * 0.98 * p.rollRate) / hz
  const damping = omega * (p.heaveRate > 0 ? 1.22 : 0.88)
  p.heaveRate += (k * (lift - p.heave) - damping * p.heaveRate) / hz
  p.pitch = clamp(p.pitch + p.pitchRate / hz, -0.2, 0.2)
  p.roll = clamp(p.roll + p.rollRate / hz, -0.15, 0.15)
  p.heave = clamp(p.heave + p.heaveRate / hz, -0.14, 0.15)
  if (p.jump) return

  // Compression and both rotations share the travel left at the low
  // corner. Bump stops absorb motion into the splitter and diffuser.
  const side = Math.abs(p.roll)
  const floor = height + freeTravel
  const clearance = floor + Math.min(0.116 - 0.61 * side, 0.13 - 1.102 * side)
  if (p.heave < -clearance) {
    p.heave = -clearance
    p.heaveRate = Math.max(0, p.heaveRate)
  }
  const low = -(floor + p.heave + 0.139 - 0.61 * side) / kartSpecs[p.car].nose
  const high = (clearance + p.heave) / 1.49
  if (p.pitch < low || p.pitch > high) {
    p.pitchRate = p.pitch < low ? Math.max(0, p.pitchRate) : Math.min(0, p.pitchRate)
    p.pitch = clamp(p.pitch, low, high)
  }
}
