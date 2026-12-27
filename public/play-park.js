import { clamp, mix, mod, smooth, tau } from './math.js'
import { forwardSpeed, hoverHeight, hz, roadHalfWidth } from './chassis.js'
import { powerScale, topSpeed } from './roster.js'
import { armTrick } from './tricks.js'
import { activateSite, boost, convey, nearSite, siteState, siteValue } from './world-state.js'

// Distances in metres. The painter and the contact code use the same
// machinery, including the angle of the cabin nearest the tarmac.
export const rideSpec = Object.freeze({
  cabins: 8, wheelRadius: 12, wheelFloor: 0.05,
  pivot: 10, arm: 8.6, gearRadius: 4.3, platformTop: 0.44,
})
const pitch = tau / rideSpec.cabins
const swing = Math.asin(5 / rideSpec.arm)
const gearSpeed = 2.75
const clockPace = Math.max(...topSpeed)
const cycle = { coaster: 5.6, wheel: 20, relay: 4, pendulum: 4.4, spring: 2.8, piston: 3.2 }
const widths = { coaster: 2.4, wheel: 2.2, relay: 2.4, haunt: 2.25, gear: 1.9, pendulum: 2.1, spring: 2.2, piston: 2.2 }
const feeds = { wheel: 'coaster', relay: 'wheel', haunt: 'relay', pendulum: 'gear', piston: 'spring' }
const windup = Math.round(hz * 0.65)
const blocked = 0.72

function configure(s) {
  s.radius = widths[s.kind] / roadHalfWidth
  s.phase = s.seed * (tau / 2 ** 32)
  if (s.kind === 'wheel') s.run = 48
  if (s.kind === 'relay') s.follow = 26
  if (s.kind === 'gear') s.x = s.side * rideSpec.gearRadius * 0.53 / roadHalfWidth
  if (s.kind === 'wheel' || s.kind === 'coaster' || s.kind === 'pendulum' || s.kind === 'relay') s.x = 0
}

const phase = (s, tick) => s.phase + tick * (tau / (hz * cycle[s.kind]))
const cabinAngle = (s, tick) => mod(s.side * phase(s, tick) + pitch / 2, pitch) - pitch / 2
const relayX = (s, tick) => s.side * 0.25 * Math.sin(phase(s, tick))
const railX = (s, tick) => s.side * 0.42 * Math.sin(phase(s, tick))
const rollAngle = (s, tick) => s.side * 0.15 * Math.cos(phase(s, tick))

// Long links allow for a slow pack. The clock is a race against the
// escapement. Chase the fastest unboosted pace to beat its return swing.
function motor(w, source, target) {
  const at = siteState(w, source)
  if (!at) return 0
  const span = target.d - source.d
  const hold = hz * (source.kind === 'gear'
    ? Math.max(2.2, 1 + span / (clockPace * powerScale[w.power ?? 0]))
    : Math.max(15, span / 33))
  return clamp(Math.min((w.tick - siteValue(w, source)) / windup, (at + hold - w.tick) / hz), 0, 1)
}

function charge(w, s) {
  if (!feeds[s.kind]) return 0
  return smooth(motor(w, w.track.sites[s.id - 1], s))
}

function power(w, s, p) {
  // A second rider can re-energize a fading motor with no jump in angle.
  const next = w.track.sites[s.id + 1]
  const start = feeds[next?.kind] === s.kind ? w.tick - Math.round(motor(w, s, next) * windup) : 0
  activateSite(w, s, p, start)
}

function swingAngle(w, s, charged) {
  const angle = s.side * swing * Math.sin(phase(s, w.tick))
  return mix(angle, s.side * 0.86, w.perils === 'off' ? 1 : charged)
}

function ruin(w, s) {
  const at = siteState(w, s)
  return at ? smooth((w.tick - at - siteValue(w, s)) / (1.25 * hz)) : 0
}

const bobHeight = angle => rideSpec.pivot - rideSpec.arm * Math.cos(angle)

function position(w, s, angle) {
  switch (s.kind) {
    case 'coaster': return railX(s, w.tick)
    case 'wheel': return Math.sin(angle ?? cabinAngle(s, w.tick)) * rideSpec.wheelRadius / roadHalfWidth
    case 'relay': return relayX(s, w.tick)
    case 'pendulum': return Math.sin(angle ?? swingAngle(w, s, charge(w, s))) * rideSpec.arm / roadHalfWidth
    default: return s.x
  }
}

export function ridePose(w, s) {
  const charged = charge(w, s)
  let angle = 0, y = 0, drive = 0, progress = 0
  switch (s.kind) {
    case 'coaster':
      angle = rollAngle(s, w.tick)
      drive = s.side * Math.cos(phase(s, w.tick))
      break
    case 'wheel':
      angle = cabinAngle(s, w.tick)
      y = rideSpec.wheelFloor + rideSpec.wheelRadius * (1 - Math.cos(angle))
      drive = s.side * Math.cos(angle)
      break
    case 'relay':
      angle = phase(s, w.tick)
      y = 0.98 + 0.14 * Math.sin(angle * 2)
      drive = s.side * Math.cos(angle)
      break
    case 'haunt':
      progress = ruin(w, s)
      break
    case 'gear':
      angle = s.phase - w.tick * s.side * gearSpeed / hz
      drive = -s.side
      break
    case 'pendulum':
      angle = swingAngle(w, s, charged)
      y = bobHeight(angle)
      drive = s.side * Math.cos(phase(s, w.tick)) * (1 - charged)
      break
    case 'spring':
    case 'piston':
      angle = phase(s, w.tick)
      drive = Math.cos(angle)
      y = (s.kind === 'spring' ? 0.4 : 0.6) * (1 + Math.sin(angle))
      break
  }
  return { x: position(w, s, angle), angle, y, drive, progress, charged }
}

function role(w, s) {
  switch (s.kind) {
    case 'haunt': return ruin(w, s) < blocked ? 'shortcut' : 'danger'
    case 'pendulum': return bobHeight(swingAngle(w, s, charge(w, s))) > 3 ? null : 'danger'
    case 'gear': return 'switch'
    case 'coaster':
    case 'piston': return 'boost'
    default: return 'jump'
  }
}

function drive(w, move) {
  const { p } = move
  if (p.route || p.jump || p.stun || p.rescue || p.v < 1) return
  const s = nearSite(w.track, p.d)
  if (!s) return
  const z = p.d + move.distance * 0.5 - s.d
  if (Math.abs(z) > s.span) return
  const x = (p.x + move.x) * 0.5
  if (s.kind === 'gear') {
    // A rotating point (x,z) travels at (omega*z, -omega*x).
    const side = x * roadHalfWidth
    const depth = rideSpec.gearRadius ** 2 - z * z - side * side
    if (depth > 0) convey(move, s.side * gearSpeed * side, -s.side * gearSpeed * z, smooth(depth / 6))
  } else if (s.kind === 'coaster') {
    const heading = rollAngle(s, w.tick)
    const offset = (x - railX(s, w.tick)) * roadHalfWidth - Math.tan(heading) * z
    const grip = smooth((widths.coaster - Math.abs(offset)) / 0.8)
    if (grip) convey(move, 22, p.v * Math.sin(heading) - 2.8 * offset, grip)
  } else if (s.kind === 'piston' || s.kind === 'haunt') {
    const grip = smooth((widths[s.kind] - Math.abs(x - s.x) * roadHalfWidth) / 0.8)
    if (!grip) return
    if (s.kind === 'haunt') {
      // The trapdoor corridor speeds the kart away until the roof falls.
      convey(move, 36, 0, grip * (1 - ruin(w, s)))
    } else {
      const { drive: stroke, charged } = ridePose(w, s)
      convey(move, 12 + 15 * stroke + 16 * charged, 0, grip)
    }
  }
}

function cross(w, move, s, x, signal, jump, hit) {
  const { p } = move
  if (p.stun || p.rescue || p.route || p.finish || p.glide >= 0) return
  const pose = ridePose(w, s)
  if (s.kind === 'pendulum' || pose.progress >= blocked) {
    if (w.perils === 'off' || p.immune || p.jump) return
    const shield = p.shield
    hit(w, p)
    if (s.kind !== 'pendulum') return
    activateSite(w, s, p)
    if (shield) return
    p.lateral = clamp(p.lateral + pose.drive * 0.9, -1.35, 1.35)
    p.rollRate += pose.drive
    return
  }
  // A ramp can drop a kart onto the first cabin as it sweeps past.
  if (p.jump && s.kind !== 'relay' && !(s.kind === 'wheel' && hoverHeight(p) <= pose.y + 1)) return
  let air = 0, turbo = 0
  switch (s.kind) {
    case 'coaster':
      turbo = Math.round(hz * (1 + 0.35 * (1 - Math.abs(x - pose.x) / s.radius)))
      break
    case 'wheel': {
      const relay = w.track.sites[s.id + 1]
      const flight = (relay.d - s.d) * hz / Math.max(forwardSpeed(p), 15)
      air = clamp(Math.round(flight * 1.65 + pose.charged * 8), 42, 80)
      const aim = (relayX(relay, w.tick + flight) - x) * hz / flight
      p.lateral = mix(p.lateral, clamp(aim, -1.15, 1.15), 0.56)
      break
    }
    case 'relay':
      if (hoverHeight(p) < pose.y - 0.4) return
      air = Math.round(52 + 18 * pose.charged)
      break
    case 'haunt':
      // The first escape blows the gate. An upstream cabin relay holds
      // the beams high for the pack before the shortcut fills with debris.
      if (!siteState(w, s)) activateSite(w, s, p, Math.round(hz * (0.35 + pose.charged * 1.65)))
      turbo = 2 * hz
      break
    case 'gear':
      turbo = hz
      break
    case 'spring':
      air = Math.round(48 + 17 * pose.drive)
      break
    case 'piston':
      // The belt accelerates into the plunger. The moving head throws
      // the kart forward on the upstroke and drops away on the return.
      air = Math.round(13 + 12 * Math.max(0, pose.drive) + 9 * pose.charged)
      turbo = Math.round(54 + 32 * pose.drive + 44 * pose.charged)
      break
    default: return
  }
  if (s.kind !== 'haunt') power(w, s, p)
  if (!air) return boost(w, p, signal, turbo)
  const lip = pose.y + (s.kind === 'spring' || s.kind === 'piston' ? rideSpec.platformTop : 0)
  jump(w, p, air, turbo ? 'turbo' : 'jump', lip)
  if (turbo) p.boost = Math.max(p.boost, turbo)
  else armTrick(p, move.input.drift)
}

function circuit(sequence) {
  return { kinds: sequence.concat(sequence), configure, drive, cross, role, position }
}
export const park = circuit(['coaster', 'wheel', 'relay', 'haunt'])
export const clock = circuit(['gear', 'pendulum', 'spring', 'piston'])
