import { airborne, contactDepth, seabedDepth, sky, skyLift, water } from './branches.js'
import { forwardSpeed, hz, frontAxle, rearAxle, touchdown } from './chassis.js'
import { clamp, smooth } from './math.js'

export const inTransit = route => route === sky || route === water

const limits = {
  [sky]: {low:-4, high:4, limit:13},
  [water]: {low:-1.7, high:2.4, limit:7.5},
}
export const envelope = route => limits[route]

// A trim input moves the control surfaces, never the camera directly.
// Thrust provides pitch authority. The return spring is gentler than
// the one used to dive or climb, so a tap carries through the next hoop.
export function trimHeight(p, f, input) {
  const air = p.route === sky
  const freedom = airborne(f, p.d)
  const {low,high,limit} = envelope(p.route)
  // Include held pitch in ordinary snapshots so remote human poses can
  // continue moving between updates just like a local driver's.
  p.trim = Number(input.drift) - Number(input.brake)
  const command = p.stun ? 0 : p.trim
  // Give the fins enough time to level out before the envelope closes.
  // At high speed the full trim range takes more metres to unwind.
  const cap = air ? 76 : 42
  const recovery = high / limit + limit / (2 * cap)
  const ahead = p.d > (f.start + f.end) / 2 ? airborne(f, p.d + p.v * recovery) : 1
  const aim = Math.min(freedom, ahead) * command * (command > 0 ? high : -low)
  const rate = (air ? 10.8 : 8.7) * (command ? 1 : 1 - .52 * ahead) * (.66 + .34 * clamp(p.v / 38, 0, 1))
  const acceleration = rate * ((aim - p.altitude) * rate - 1.78 * p.climb)
  p.climb = clamp(p.climb + clamp(acceleration, -cap, cap) / hz, -limit, limit)
  return freedom
}

// The wing rises above the channel, whose own pitch is already in the
// road frame. Only that extra incidence reaches the body springs.
export function wingPitch(p, f) {
  // Lead the descent by the pitch response time. The nose flares back
  // to the apron angle as the rear wheels reach the landing strip.
  const d = p.d > (f.start + f.end) / 2 ? p.d + p.v * .1 : p.d
  return (skyLift(f, d + 2) - skyLift(f, d - 2)) * .125 * clamp(p.v / 32, 0, 1)
}

export function advanceHeight(p, f, from, maxSpeed) {
  // Constrain trim against the new road position after contact and
  // steering have altered the distance travelled. An incoming leap
  // can still settle gradually as the wing or fins deploy.
  const {low, high, limit} = envelope(p.route)
  // Even a last-second jet impulse must leave enough distance to
  // recover. Smoothstep peaks at 1.5 times its mean slope. The extra
  // margin covers the shorter line on the inside of a bend.
  const remaining = f.end - p.d - contactDepth(sky)
  const release = smooth(remaining * limit / (1.6 * maxSpeed * high))
  const freedom = Math.min(airborne(f, p.d), release)
  const old = p.altitude
  const next = old + p.climb / hz
  const capHigh = p.d < (f.start + f.end) / 2 ? Math.max(high * freedom, old) : high * freedom
  p.altitude = clamp(next, low * freedom, capHigh) || 0
  if (p.altitude !== next) p.climb = clamp((p.altitude - old) * hz, -limit, limit)

  // Wheel contact is a swept crossing, like a pickup. Average the sink
  // over two wheelbases so a fast pass between ticks cannot skip the
  // compression. Buoyancy still supports part of the load at the beach.
  const at = f.end - contactDepth(p.route)
  if (from >= at || p.d < at) return false
  const run = 2 * (frontAxle(p.car) - rearAxle)
  const drop = p.route === sky
    ? skyLift(f, at - run)
    : .5 * (seabedDepth(f, at - run) - seabedDepth(f, at))
  touchdown(p, forwardSpeed(p) * drop / run)
  p.air = p.climb = 0
  return true
}
