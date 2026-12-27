import { hz, nextEvent, roadHalfWidth, sight, updateEvent, visibleObjects } from './track.js'
import { smooth, tau } from './math.js'

const warning = .6 * hz
const tail = .35 * hz

// A replay can seek across the final tick in either direction. Rebuild
// the departing marks at their last live positions without retaining a
// previous frame, a wire field or anything in the collision list.
export function queueObjects(w, p, view, queue, replay) {
  // The nearest captured pose can be on the wrong side of the boundary.
  if (replay && w.track.schedule?.length) {
    w = { ...w }
    updateEvent(w)
  }
  visibleObjects(w, p, queue, sight, view)
  if (!w.track.schedule?.length) return
  // Physics decides which side of expiry the prop occupies. The camera's
  // fractional clock can straddle that boundary in either direction.
  const tick = replay ? w.tick : w.physicsTick ?? w.tick
  const cue = nextEvent(w.track, tick - tail)
  if (!cue || tick < cue.start || tick <= cue.end - warning) return
  const age = w.tick - cue.end
  if (tick < cue.end) return w.event === cue.type ? Math.min(0, age) : undefined
  if (w.event >= 0) return
  const last = { ...w, tick: cue.end - 1, eventStart: cue.start, event: cue.type }
  visibleObjects(last, p, o => {
    if (o.timed) queue({ ...o, departed: true })
  }, sight, view)
  return Math.max(0, age)
}

// White streaks draw in towards a live prop, then scatter upwards from
// its silhouette. No marker, halo or solid footprint survives the timer.
export function exitParticles({ billboard }, { at }, o, age) {
  const live = age < 0
  const u = live ? -age / warning : age / tail
  const opacity = 1 - smooth(u)
  const x = o.x * roadHalfWidth
  const flat = o.type === 'gold' || o.type === 'frost' || o.type === 'ramp'
  const height = flat ? .4 : o.type === 'portal' ? 3.7 : 2.25
  const radius = flat || o.type === 'portal' ? 1.87 : 1.28
  for (let i = 0; i < 10; i++) {
    const angle = i * (tau / 10) + .34 * o.d + age * .036
    const spread = radius + (live ? u : 1.9 * u)
    const lift = .22 + height * ((i * 7) % 10) / 10 +
      (live ? .7 * u : u * (3.8 + i % 3 - 1.65 * u))
    const pos = at(o.d + Math.sin(angle) * spread, x + Math.cos(angle) * spread, lift)
    billboard(pos, .085, .19 + .48 * opacity, undefined, i % 3 ? 0xfffcea : 0x9fdfff,
      opacity * .94, -4, Math.cos(angle) * (live ? -.8 : .55))
  }
}
