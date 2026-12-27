import { hz } from './chassis.js'
import { samePath } from './branches.js'
import { contestTuning, gateAhead } from './contest.js'
import { friendlyItem, tournis } from './track.js'
import { bottleRange, shockRange, stormRange } from './fizz.js'

const teammates = (w,p,r) => w.format === 'leapfrog' && w.contest.team[p.id] === w.contest.team[r.id]

// Push the throttle a little harder when the public clock or a checkpoint
// calls for it. The selected engine and the difficulty still set the pace.
export function sprint(w,p) {
  const c = w.contest
  if (w.format === 'elimination') return c.next - w.tick <= 4 * hz
  if (w.format === 'potato') return c.carrier === p.id
  if (w.format === 'echo') return c.tow[p.id] >= contestTuning.echoTicks
  return (w.format === 'leapfrog' || (w.format === 'heist' && c.carrier === p.id)) &&
    gateAhead(w,p) - p.d < p.v * 2
}

// Called only for rivals actually in sight on this road.
export function intent(w,p,r) {
  const c = w.contest
  if (c.carrier === p.id) return w.format === 'potato' ? 'tag' : 'dodge'
  if (c.carrier === r.id) return w.format === 'potato' ? 'dodge' : 'tag'
  if (teammates(w,p,r) || c.rule === 'draft') return p.boost ? 'pass' : 'tow'
  if (c.rule === 'pass' || (w.format === 'elimination' && sprint(w,p))) return 'pass'
  return ''
}

export function echoToFollow(w,p,range) {
  const c = w.contest
  const e = c.echoes[p.id]
  if (e && e.route === p.route && c.tow[p.id] >= 0 && c.tow[p.id] < contestTuning.echoTicks &&
      e.d > p.d && e.d - p.d <= Math.min(range, contestTuning.echoRange)) return e
}

export function lineWidth(role) {
  if (role === 'tag') return .14
  if (role === 'dodge' || role === 'pass') return .43
  if (role === 'tow') return contestTuning.towLane
  if (role === 'echo') return contestTuning.echoLane
  return .28
}

// Try a bumper pulse only with a bystander close enough to catch it.
// The traffic list has already excluded absent and hidden cars.
export function pulseTarget(w,p,traffic,count) {
  const last = w.contest.earned[p.id]
  if (count < 2 || (last && w.tick - last < contestTuning.pulseTicks)) return
  let target, nearby = 0
  for (let i = 0; i < count; i++) {
    const r = traffic[i]
    if (r.gap >= contestTuning.pulseRange) continue
    nearby++
    if (!target || r.gap < target.gap) target = r
  }
  if (nearby >= 2) {
    target.role = 'tag'
    target.width = lineWidth(target.role)
  }
}

// Signed lane cost at the estimated meeting point. A ghost has no bumper.
// The transfer lock is public, so avoid bouncing off a protected carrier.
export function formation(w,role,gap,t,normal) {
  if (role === 'echo') return -1.35
  if (role === 'tow' && gap >= contestTuning.towMin && gap <= contestTuning.towRange) return -1.28
  if (role === 'pass' && gap > -3 && gap < 8) return 3.2
  if (role === 'dodge' && gap > -4 && gap < 12) return 3.7
  if (role === 'tag' && w.tick + t * hz >= w.contest.lock && gap > -2 && gap < 18)
    return Math.abs(gap) < 4 ? -3.7 : -1.22
  return normal
}

// Hold fire while a partner could be hit. For a random throw consider the
// whole visible field, without predicting who the draw will select.
export function friendlyFire(w,p,range) {
  const id = p.item
  if (friendlyItem(id)) return false
  for (const r of w.players) {
    if (r === p || r.finish || !teammates(w,p,r) || Math.abs(r.d - p.d) > range) continue
    if (id === 3 ? shockRange(p,r) : id === 8 ? stormRange(p,r) : id === tournis ? bottleRange(p,r,range)
        : samePath(p,r) && r.d <= p.d && Math.abs(r.x - p.x) < .4) return true
  }
  return false
}
