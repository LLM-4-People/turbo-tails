import { airborne, channel, contactDepth, glacier, skyLift, water } from './branches.js'
import { carving } from './alpine.js'
import { bermHeight, skiDepth } from './glacier.js'
import { rearAxle, rearTrack } from './chassis.js'
import { trailingVisibility, visibility } from './environment.js'
import { heading } from './game.js'
import { clamp, mod, sectionAt, smooth, sides } from './math.js'
import { cloudDeck } from './stratosphere.js'
import { surface } from './submerge.js'
import { roadHalfWidth } from './track.js'
import { chargeColor } from './vehicle.js'

const white = 0xf8ffff
const wetRun = 34
const sideways = (p) => (p.lateral * roadHalfWidth) / Math.max(14, p.v)

// Each crest follows the local water surface even on a banked approach.
// Lay out one set of stations behind the hull and share it on both sides.
// The forward section travels with the hub. Older foam drifts off the line.
function wash({ billboard }, at, p, f, t, detail, speed) {
  const q = channel(f, p.d, water)
  const level = surface(q) - q.y - (p.altitude || 0)
  const exiting = p.d > (f.start + f.end) * 0.5
  const hull = smooth(level / 0.7) * (1 - smooth((level - 1.76) / 2.42))
  const runoff = exiting ? (1 - smooth(level / 0.99)) * (1 - smooth((p.d - f.end) / wetRun)) : 0
  const hit = speed * (hull + 0.55 * runoff)
  if (hit < 0.017) return
  const travel = sideways(p)
  const yaw = heading(p)
  const lean = clamp(travel + 0.65 * yaw, -0.6, 0.6)
  const span = 2.93 + 1.57 * hit
  const rows = []
  const n = detail ? 6 : 3
  for (let j = 0; j < n; j++) {
    const l = (j * span) / n
    const z = p.d + rearAxle + 1.17 * hull - l
    const a = channel(f, z, water)
    rows.push({ z, x: a.center + p.x * roadHalfWidth - l * travel, tide: surface(a) + 0.065 })
  }
  for (const side of sides) {
    const phase = f.phase + p.id * 1.731 + side * 1.37
    const thrust = Math.min(1, hit * (1 - side * lean * 0.48))
    const spread = (0.64 + 1.73 * hull) * thrust
    const root = side * rearTrack + yaw * rearAxle
    for (let j = 1; j < n; j++) {
      const u = j / n
      const { z, x, tide } = rows[j]
      const curl = Math.sin(11 * u + phase - 0.34 * t)
      const arc = 4 * u * (1 - u) * thrust
      const reach = spread * u
      const out = x + root + side * (reach + 0.12 * arc * curl)
      const top = tide + arc * (0.43 + 0.67 * hull + 0.22 * curl)
      const tilt = side * (0.77 + 0.21 * curl)
      const lip = at(z, out + side * (0.09 + 0.16 * reach), top)
      const base = at(z, out, tide + 0.26 * arc)
      billboard(lip, 1.39 + 0.47 * arc, 0.57 + 0.46 * arc, undefined, white, 0.97 * arc, -17, tilt)
      billboard(lip, 1.42, 0.52 + 0.18 * curl, undefined, white, 0.71 * arc, -9, tilt)
      billboard(base, 1.93, 1.23, undefined, 0x126fa4, 0.93 * arc, -17, side * 0.58)
    }
    const { x, z, tide } = rows[0]
    for (let i = 0; i < (detail ? 15 : 4); i++) {
      const a = phase + 2.4 * i
      const r = 0.5 + 0.5 * Math.sin(4.31 * a)
      const u = mod((0.012 * t + 0.023 * p.d) * (1 + 0.55 * r) + 0.382 * i + phase, 1)
      const v = 4 * u * (1 - u)
      const l = u * (span + 0.68 * Math.cos(a))
      const pos = at(
        z - l,
        x + root - l * travel + side * (spread * (0.43 + r) * u + 0.12 * Math.sin(a)),
        tide + v * thrust * (0.41 + hull * 0.61 + r * (0.61 + hull * 1.29)) + 0.07
      )
      const size = 0.036 + 0.088 * r
      if (!(i % 3))
        billboard(
          pos,
          0.51 + v * 0.66,
          0.33 + v * 0.57,
          undefined,
          white,
          thrust * v * 0.84,
          -17,
          -side * (0.61 + u * 0.39)
        )
      billboard(
        pos,
        size,
        size * (1.3 + 1.5 * u),
        undefined,
        i % 4 ? white : 0x61bbfd,
        thrust * v,
        -4,
        -side * (0.61 + u * 0.39)
      )
    }
  }
}

// Low pressure pulls short-lived condensate over the folding wing.
// The tyre puff follows the axle across the apron as it takes weight.
function vapor({ billboard }, at, p, f, t, detail, speed, k) {
  const wing = cloudDeck(f, p.d) * Math.min(1, 8 * k * (1 - k))
  const land = p.d - f.end + contactDepth(f.kind) + rearAxle
  const load = smooth(land / 3) * (1 - smooth(land / 17))
  if (wing + load < 0.02) return
  const y = skyLift(f, p.d) + (p.altitude || 0)
  const slip = sideways(p)
  const x0 = roadHalfWidth * p.x + rearAxle * heading(p)
  const n = detail ? 5 : 2
  for (const side of sides) {
    const phase = f.phase + p.id * 2.1 + side * 1.16
    const travel = (0.016 * t + 0.027 * p.d) * (1 + 0.17 * Math.cos(phase)) + phase
    for (let i = 0; i < n; i++) {
      const u = mod(travel + i / n, 1)
      const arc = 4 * u * (1 - u)
      const trail = u * (1.9 + speed * 2.31)
      const z = p.d + rearAxle - trail
      const q = channel(f, z, f.kind)
      const x = q.center + x0 - slip * trail
      const drift = Math.sin(phase + 1.862 * i + t * 0.037)
      const r = rearTrack + wing * k * 0.76 + u * (1.18 + 0.38 * drift)
      const rise = y + wing * (1.06 + 0.55 * k - 0.125 * side * p.steer) + u * (0.53 + 0.42 * drift)
      const alpha = speed * arc * (wing * 0.69 + load * 0.85)
      const pos = at(z, x + side * r, q.y + rise + 0.11)
      const angle = -side * (0.61 + 0.17 * drift)
      billboard(
        pos,
        1.86 + 1.08 * u,
        0.52 + 0.77 * u,
        undefined,
        wing ? white : 0xd5e4f5,
        alpha,
        -17,
        angle
      )
      billboard(
        pos,
        2.12 + 0.37 * u,
        0.22 + 0.15 * drift + 0.56 * u,
        undefined,
        wing ? white : 0x8da2ba,
        alpha * 0.81,
        -9,
        angle
      )
    }
  }
}

// Each groove has a blue trough and a narrow ridge of displaced snow.
// Sample the bank under the marks and the falling spray, even if the
// trailing camera is still on the preceding stretch of road.
function tracks({ quad, billboard }, at, p, f, t, detail, speed, k) {
  const charge = chargeColor(p.charge)
  const pos = (x, d, h, line = channel(f, d, glacier)) => {
    return at(d, x + line.center, h + line.y + bermHeight(f, d, x / roadHalfWidth))
  }
  const mark = (side, x, z, slip, powder, force, span) => {
    const n = detail ? 5 : 3
    const width = side * (.06 + .14 * powder)
    let a, b, c
    for (let j = 0; j <= n; j++) {
      const trail = j / n * span * 1.57
      const u = x - slip * trail
      const d = z - trail
      const line = channel(f, d, glacier)
      const left = pos(u - width, d, .047, line)
      const right = pos(u + width, d, .047, line)
      const lip = pos(u + width * 1.53, d, .068, line)
      if (j) {
        const fade = (.2 + .29 * force) * k * speed * (1 - (j - 1) / n)
        quad(a, b, right, left, 0x35639a, -1, undefined, fade)
        quad(b, c, lip, right, white, -1, undefined, fade)
      }
      a = left
      b = right
      c = lip
    }
  }
  const flake = (x, z, h, side, age, r, powder, force, spark) => {
    const center = pos(x, z, h)
    const angle = -side * (.39 + age * .77)
    const size = .05 + .096 * r
    if (spark) {
      billboard(center, .067, .41, undefined, charge, force, -4, angle)
      billboard(center, .47, .52, undefined, charge, .87 * force, -9)
    } else if (powder > .02 && r > .33) {
      const fog = .87 + 1.08 * age
      billboard(center, fog, .69 * fog, undefined, white, powder * force, -17, angle)
    }
    billboard(center, size, size * (1.47 + age), undefined, white, force, -4, angle)
    // The polished ribbon throws hard, spinning chips instead of mist.
    if (powder < .98 && !spark) {
      const [u, v, w] = center
      const dx = size * Math.cos(age * 14 + r * 11), dy = size * Math.sin(age * 14 + r * 11)
      const a = [u - dx, v - dy, w], b = [u + dx, v + dy, w]
      const strength = .64 * (1 - powder) * force
      const ridge = [u, v, w - .078]
      quad(a, [u - dy * .57, v + dx * .57, w + dy], b, ridge, 0x90f6ff, -1, undefined, strength)
      quad(b, [u + dy * .52, v - dx * .52, w - dx], a, ridge, 0x447ad1, -1, undefined, strength)
    }
  }
  carving(p, f, k, speed, t, detail, mark, flake)
}

// The renderer appends transparent primitives in reverse order. Queue
// wakes before the water skin so the crest stays above the surface.
export function transitionWakes(draw, world, w, p, t) {
  if (world.immersion === 1) return
  const { voyages, length } = w.track
  for (const r of w.players) {
    if (r.jump || r.rescue || r.finish || r.v < 3) continue
    const gap = r.d - p.d
    const visible = (world.orbit ? 1 : trailingVisibility(gap)) * visibility(gap, 54, world)
    if (!visible) continue
    const f = sectionAt(voyages, length, r.d, 0, wetRun)
    if (!f) continue
    const ice = f.kind === glacier
    const k = ice ? skiDepth(f, r.d) : airborne(f, r.d)
    if (ice ? r.route !== glacier || k < .02 : k === 1) continue
    const wet = f.kind === water
    const speed = smooth((r.v - 2) / 58) * visible * (1 - world.immersion)
    if (speed < 0.02) continue
    draw.distance(gap)
    const detail = r === p && !world.compact
    if (ice) tracks(draw, world.at, r, f, t, detail, speed, k)
    else if (wet) wash(draw, world.at, r, f, t, detail, speed)
    else vapor(draw, world.at, r, f, t, detail, speed, k)
  }
}
