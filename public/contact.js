import { clamp, forwardSpeed, hoverHeight, hz, kartSpecs, roadHalfWidth } from './track.js'
import { glacier, samePath, water } from './branches.js'
import { mutationScale } from './impact.js'
import { passCargo } from './contest.js'
import { bermHeight, skiDepth } from './glacier.js'

export const mass = (p) => kartSpecs[p.car].mass

// Reflect the velocity into the rail. Friction along it is limited by
// normal impulse, so grazing at speed preserves most of the momentum.
export function rebound(m, end) {
  const { p, power } = m
  const side = Math.sign(m.x)
  const normal = p.lateral * roadHalfWidth * side
  if (normal <= 0) {
    m.x = side
    return false
  }
  const excess = Math.abs(m.x) - 1
  const remaining = Math.min(1, excess / Math.abs(m.x - p.x))
  const forward = forwardSpeed(p)
  const at = p.d + m.distance - remaining * forward * m.stride
  if (at >= end) {
    m.x = side
    return false
  }
  // A runner sinks into the cushion at the top of a bank. The snow
  // absorbs the sideways blow without snagging the chassis like a rail.
  const cushion = p.route === glacier && !p.jump && m.fork ? skiDepth(m.fork, at) : 0
  const spring = Math.min(p.route === water ? 0.16 : 0.36, 0.07 + normal * 0.024) * (1 - 0.48 * cushion)
  const impulse = normal * (1 + spring)
  const friction = (p.shield ? 0 : kartSpecs[p.car].railFriction) * (1 - 0.63 * cushion)
  // Sustained contact with the rail scrubs far more speed than a single
  // glance. Brief brushes of a few ticks still keep their momentum.
  const rub = (p.rail = (p.rail || 0) + 1)
  const wear = 1 + Math.max(0, Math.min(rub - 23, 120)) * 0.3
  // Avoid pinning a slow starter against the wall while they turn out.
  const drag = Math.min(friction * impulse * wear, Math.max(0, forward - 21 * power))
  m.distance = Math.max(0, m.distance - remaining * drag * m.stride)
  m.x = side * (1 - excess * spring)
  p.lateral *= -spring
  p.v = Math.hypot(forward - drag, normal * spring)
  if (normal < 2.5 || p.shield || p.immune) return false
  p.rollRate -= (side * Math.min(1.75, impulse * 0.15)) / mass(p)
  p.pitchRate -= Math.min(0.62, drag * 0.1)
  return cushion > 0.5 ? 'bank' : 'bump'
}

// Maximum normal change before reaching the resultant speed limit or
// reversing. Both karts see exactly the same opposing impulse.
function capacity(p, forward, nx, nz, limit) {
  const along = p.lateral * roadHalfWidth * nx + forward * nz
  const room = Math.sqrt(Math.max(0, limit ** 2 - p.v ** 2 + along ** 2)) - along
  return nz < 0 ? Math.min(room, -forward / nz) : room
}

const hardContact = 2.9
function deflect(m, forward, nx, nz, delta, remaining, limit, tick, closing) {
  const { p } = m
  p.lateral += (nx * delta) / roadHalfWidth
  p.v = Math.min(limit, Math.hypot(p.lateral * roadHalfWidth, forward + nz * delta))
  m.x += (nx * delta * remaining) / (roadHalfWidth * hz * (m.surfaceScale ?? 1))
  m.distance = Math.max(0, m.distance + nz * delta * remaining * m.stride)
  if (closing > hardContact && (!p.contact || tick - p.contact > 24)) {
    p.contact = tick
    const kick = clamp(delta * 0.18, -1.5, 1.5)
    p.rollRate += nx * kick
    p.pitchRate += nz * kick
  }
}

// The rounded bumper spans the tyres. Its height is that of the kart's
// bodywork, so a jump clears another kart but two side-by-side jumps touch.
const width = 3.18
const height = 1.32

// A correction can use space up to the rail, but a real strike or a fall
// beyond it still has to reach the route's edge handling.
const available = (x, target) => clamp(target, Math.min(x, -1), Math.max(x, 1))

function pair(u, v, tick, limit, end, w, size) {
  const a = u.p,
    b = v.p
  const gap = a.d - b.d
  if (!samePath(a, b)) return
  if (w?.track?.world === 'nested') size = (mutationScale(w, a) + mutationScale(w, b)) * 0.5
  const bank = a.route === glacier && u.fork && v.fork
    ? bermHeight(u.fork, a.d, a.x) - bermHeight(v.fork, b.d, b.x) : 0
  const lift = (hoverHeight(a) - hoverHeight(b) + (a.altitude??0) - (b.altitude??0) + bank) / (height * size)
  if (Math.abs(lift) >= 1) return

  // Sweep relative motion through an ellipsoid in the local road frame.
  // Narrowing lanes change the metres per unit of steering travel.
  const fork = u.path && v.path
  const scale = fork ? (u.path.scale + v.path.scale) * 0.5 : ((u.surfaceScale ?? 1) + (v.surfaceScale ?? 1)) * 0.5
  const unit = scale * roadHalfWidth
  const depth = fork ? (u.path.stretch + v.path.stretch) * 0.5 : 1
  const x = (a.x - b.x) * unit
  const z = gap * depth
  const dx = (u.x - v.x) * unit - x
  const dz = (u.distance - v.distance) * depth
  const radiusSquared = (width * size) ** 2 * (1 - lift * lift)
  const outside = x * x + z * z - radiusSquared
  let t = 0
  if (outside > 0) {
    const approaching = -(x * dx + z * dz)
    if (approaching <= 0) return
    const discriminant = approaching ** 2 - (dx * dx + dz * dz) * outside
    if (discriminant < 0) return
    t = outside / (approaching + Math.sqrt(discriminant))
    // A post-line impact cannot change an already decided photo finish.
    if (t > 1 || a.d + u.distance * t >= end || b.d + v.distance * t >= end) return
  }
  const ma = mass(a),
    mb = mass(b)
  const sx = (x + dx * t) * scale
  const sz = (z + dz * t) * depth * (u.stride + v.stride) * hz * 0.5
  const distance = Math.hypot(sx, sz)
  const nx = distance ? sx / distance : Math.sign(a.id - b.id)
  const nz = distance ? sz / distance : 0
  const av = forwardSpeed(a),
    bv = forwardSpeed(b)
  const closing = (b.lateral - a.lateral) * roadHalfWidth * nx + (bv - av) * nz
  // Trading cargo needs an approaching bumper. Parked neighbours and
  // resting contact on a rail cannot swap automatically when a lock expires.
  if (w?.contest?.carrier >= 0 && closing > 0.5)
    passCargo(w, a, b, a.d + t * u.distance, b.d + t * v.distance)
  let changed = false
  if (closing > 1e-5) {
    const impulse = Math.min(
      ((1 + Math.min(0.32, closing * 0.05)) * closing) / (1 / ma + 1 / mb),
      ma * capacity(a, av, nx, nz, limit),
      mb * capacity(b, bv, -nx, -nz, limit)
    )
    if (impulse > 0) {
      changed = true
      // The suspension suppresses kicks on consecutive hits. Still mark
      // both physical participants so neither is a shockwave bystander.
      if (w?.contest?.rule === 'pulse' && closing > hardContact)
        w.contest.bumpers |= (1 << a.id) | (1 << b.id)
      deflect(u, av, nx, nz, impulse / ma, 1 - t, limit, tick, closing)
      deflect(v, bv, nx, nz, -impulse / mb, 1 - t, limit, tick, closing)
    }
  }

  // A landing, merge or squeeze can begin inside another bumper. Shorten
  // the following kart's step, then use any available lateral room. Never
  // teleport either kart forwards across a pickup, ramp or finish line.
  const ex = (u.x - v.x) * unit
  const ez = (gap + u.distance - v.distance) * depth
  const reach = Math.hypot(ex, ez)
  if (reach * reach + 1e-8 < radiusSquared) {
    changed = true
    const behind = ez > 0 ? v : u
    const correction = reach ? ((Math.sqrt(radiusSquared) - reach) * Math.abs(ez)) / reach : 0
    const shift = Math.min(correction, behind.distance * depth)
    behind.distance = Math.max(0, behind.distance - shift / depth)
    const span = Math.sqrt(Math.max(0, radiusSquared - (Math.abs(ez) + shift) ** 2))
    const side = Math.sign(ex || nx || a.id - b.id)
    const separation = (side * span) / unit
    const push = separation - (u.x - v.x)
    const x1 = available(u.x, u.x + (push * mb) / (ma + mb))
    v.x = available(v.x, x1 - separation)
    u.x = v.x + separation
  }
  return changed
}

// Resolve in track order, independent of seat and driver type. A hit in a
// pack can create a new contact with the next kart within the same tick.
export function contacts(moves, tick, limit, end = Infinity, w) {
  if (moves.length < 2) return
  // A stable insertion sort keeps this small grid in place and moves
  // any inactive seats to the end without allocating a sort buffer.
  for (let i = 1; i < moves.length; i++) {
    const move = moves[i]
    if (!move) continue
    let j = i
    while (j) {
      const prev = moves[j - 1]
      if (prev && (prev.p.d > move.p.d || (prev.p.d === move.p.d && prev.p.x <= move.p.x))) break
      moves[j--] = prev
    }
    moves[j] = move
  }
  const size = mutationScale(w)
  const span = width * size
  let n = moves.length
  while (n && !moves[n - 1]) n--
  for (let pass = 0; pass < n; pass++) {
    let changed = false
    for (let i = 1; i < n; i++) {
      const a = moves[i]
      for (let j = i - 1; j >= 0; j--) {
        const b = moves[j]
        if (b.p.d - a.p.d > span + a.distance) break
        if (pair(a, b, tick, limit, end, w, size)) changed = true
      }
    }
    if (!changed || n === 2) break
  }
}
