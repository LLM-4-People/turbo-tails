import {
  fromSeed,
  hz,
  trapTicks,
  clamp,
  roadHalfWidth,
  hoverHeight,
  forwardSpeed,
  terrainAt,
  bendPull,
  curve,
} from './track.js'
import { perilAt } from './perils.js'
import { junction } from './branches.js'
import { gapAt, rampLength } from './gaps.js'
import { gateAhead, guardRail, archFloor } from './environment.js'
import { roadConditions, frost } from './weather.js'

// Reserve a playable straight for the prize. Shifting past one obstruction
// can move a drop into the approach to another, especially on short laps.
function blocked(track, d, lead) {
  const here = perilAt(track,d,lead) || junction(track, d, lead) || gapAt(track, d, Math.max(rampLength, lead))
  const seam = (Math.floor(d / track.length) + 1) * track.length
  if (here || d + lead < seam) return here
  const remaining = d + lead - seam
  return perilAt(track,seam,remaining) || junction(track, seam, remaining) || gapAt(track, seam, remaining)
}
export function nextDrop(track, d) {
  const space = 150 + rampLength
  let section = blocked(track, d, space)
  if (!section) return d
  const earlier = section.start - space - 1
  if (d < section.start && earlier > 60 && !blocked(track, earlier, space)) return earlier
  do {
    d = section.end + 18
    section = blocked(track, d, space)
  } while (section)
  return d
}

// A shared, bouncing prize. A glancing hit changes its path for whoever
// reaches it next. Its motion, including rebounds, is part of the simulation.
export function targets(w, p, range, visit) {
  if (p.route || p.rescue) return
  const ball = w.ball
  if (!ball || ball.burst || ball.d < p.d - 3 || ball.d > p.d + range) return
  visit(ball)
}

// Every circuit keeps its own hang time and rolling pace. A softer
// surface absorbs more of both the vertical and tangential impulses.
const gravity = [20, 30, 17, 13, 34, 12]
const cruise = [27, 24, 32, 36, 22, 26]
const initialRadius = 1.58
export const prizeRadius = (b) => initialRadius + 0.09 * b.hits
const clearance = (r) => archFloor - 2 * r - 0.25

function drop(w) {
  let pace = 10
  for (const p of w.players) {
    if (!p.finish && !p.rescue && !p.route && p.d >= w.nextBall) pace = Math.max(pace, forwardSpeed(p))
  }
  if (pace <= 10) return
  const rand = fromSeed(w.seed ^ Math.floor(w.nextBall * 203))
  const side = rand() > 0.5 ? 1 : -1
  const start = w.nextBall
  w.nextBall = nextDrop(w.track, start + 740 + Math.floor(rand() * 540))

  // A Hyper kart could drive underneath the old fixed drop before it
  // reached head height. Set one launch for the whole pack, then let go.
  const v = Math.min(21 + rand() * 8, pace * 0.4)
  const gap = clamp((pace - v) * 1.04, 26, 62)
  const d = start + gap
  if (d > w.end - 130 || blocked(w.track, d, 0)) return
  const time = gap / (pace - v)
  const y = gateAhead(w.track, d - 5) < 40 ? clearance(initialRadius) : 10
  w.ball = {
    type: 'party',
    d,
    x: side * 0.8,
    y,
    v,
    // Vary the crossing lane independently of engine class.
    vx: (-side * (0.12 + rand() * 1.36)) / Math.min(time, 1.18),
    vy: Math.min(-3, gravity[w.track.id] * time * 0.5 - (y - 0.5) / time),
    hits: 0,
    spin: 0,
    born: w.tick,
    burst: 0,
    lock: 0,
  }
}

function bounce(b, track, tick, g, air) {
  if (!b.y && !b.vy) return
  b.y += (b.vy - g / (2 * hz)) / hz
  b.vy -= g / hz
  if (b.y > 0) return

  // Resolve the exact instant of contact and integrate the remainder of
  // this frame with the outgoing velocity. Weak bounces settle into a roll.
  const speed = Math.sqrt(Math.max(0, b.vy * b.vy + 2 * g * b.y))
  const remaining = (-2 * b.y) / (speed - b.vy)
  const surface = air.type === frost && air.lane ? 2 : terrainAt(track, b.d, b.x, tick)
  const rebound = Math.min(11.1, speed) * ([0.55, 0.39, 0.81][surface] ?? 0.72)
  b.vx *= [0.76, 0.58, 0.99][surface] ?? 0.91
  b.y = rebound < 1.6 ? 0 : remaining * (rebound - g * remaining * 0.5)
  b.vy = rebound < 1.6 ? 0 : rebound - g * remaining
}

// Sweep relative motion over one frame. A fast glancing hit can pass
// through the edge of the sphere between two 60 Hz samples.
function volley(w, b, oldX, oldY, oldD, g) {
  const r = prizeRadius(b)
  const kart = 1.55
  let best = (r + kart) ** 2
  let driver, side
  for (const p of w.players) {
    if (p.finish || p.rescue || p.route || Math.abs(b.d - p.d) > 6) continue
    const x = (b.x - p.x) * roadHalfWidth
    const lift = hoverHeight(p)
    const previousLift = p.jump && p.jump < p.air ? hoverHeight({ ...p, jump: p.jump + 1 }) : lift
    const y = b.y + r - lift - kart
    const z = b.d - p.d
    const dx = (b.x - oldX - p.lateral / hz) * roadHalfWidth
    const dy = b.y - oldY + previousLift - lift
    const dz = b.d - oldD - forwardSpeed(p) / hz
    const speed2 = dx * dx + dy * dy + dz * dz
    const time = speed2 ? clamp((x * dx + y * dy + z * dz) / speed2, 0, 1) : 0
    const distance = (x - time * dx) ** 2 + (y - time * dy) ** 2 + (z - time * dz) ** 2
    const tie =
      distance === best &&
      driver &&
      (p.id + w.seed) % w.players.length < (driver.id + w.seed) % w.players.length
    if (distance < best || tie) {
      driver = p
      side = x - time * dx
      best = distance
    }
  }
  if (!driver) return
  const p = driver
  const forward = forwardSpeed(p)
  const closing = clamp(forward - b.v, 0, 60)
  const carry = b.vx * side < 0 ? -0.2 : 0.52
  b.hits++
  b.lock = w.tick + 22
  // Leave enough separation for a second return even when the kart is
  // travelling at Hyper speeds and aerodynamic drag is strongest.
  b.v = Math.max(b.v, forward + Math.max(6 + closing * 0.23, 0.16 * forward))
  b.vx = clamp(carry * b.vx + p.lateral * 0.76 + side * (0.42 + 0.012 * closing), -2.6, 2.6)
  b.vy = Math.min(
    4.9 + 0.077 * closing + 1.1 * Math.abs(b.vx),
    Math.sqrt(2 * g * Math.max(0, clearance(prizeRadius(b)) - b.y))
  )
  p.pitchRate -= 0.12 + 0.006 * closing
  p.rollRate -= 0.14 * side
  p.boost = Math.max(p.boost, 44 + b.hits * 12)
  p.fx = b.hits === 3 ? 'burst' : 'volley'
  p.stamp = w.tick
}

export function scatter(w) {
  const { tick, track } = w
  if (!w.ball && track.objects.length) drop(w)
  const b = w.ball
  if (!b) return
  if (b.burst) {
    if (tick - b.burst > 48) w.ball = null
    return
  }
  const x = b.x,
    y = b.y,
    d = b.d
  const g = gravity[track.id]
  const radius = prizeRadius(b)
  const air = roadConditions(track, d, tick, x)
  b.v += (cruise[track.id] - b.v) * 0.018
  b.d += b.v / hz
  b.vx = clamp(b.vx + (1.7 * air.wind - 0.8 * bendPull(curve(track, d), b.v)) / hz, -2.6, 2.6)
  b.x += b.vx / hz
  b.spin = (b.spin ?? 0) + b.v / (hz * radius)
  bounce(b, track, tick, g, air)
  if (tick >= b.lock) volley(w, b, x, y, d, g)
  // A volley enlarges the sphere. Resolve the rail using its new radius.
  const edge = (guardRail - prizeRadius(b)) / roadHalfWidth
  if (Math.abs(b.x) > edge) {
    const sign = Math.sign(b.x)
    b.x = sign * (edge - (Math.abs(b.x) - edge) * 0.94)
    if (b.vx * sign > 0) b.vx *= -0.94
  }
  if (b.hits >= 3 || blocked(track, b.d, 63) || b.d > w.end - 65 || tick - b.born >= hz * 11) {
    b.burst = tick
    for (const side of [-1, 0, 1]) {
      const d = b.d + 26 + Math.abs(side) * 9
      if (
        d < w.end &&
        !blocked(track, d, 0) &&
        !track.objects.some((o) => Math.abs(o.d - d) < 5 && Math.abs(o.x - side * 0.62) < 0.32)
      )
        w.traps.push({ type: 'star', d, x: side * 0.62, expires: tick + trapTicks('star') })
    }
  }
}
