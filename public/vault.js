import { junction } from './branches.js'
import { forwardComponent, hz } from './chassis.js'
import { gapAt, rampLength } from './gaps.js'
import { snap } from './kart.js'
import { clamp, partitionPoint, sectionAt, smooth } from './math.js'
import { armTrick, jumpArc } from './tricks.js'

// Seconds to the summit. The gauges, the tyre model and computer drivers
// all use the same release window, independent of the display frame rate.
export const vaultTiming = Object.freeze({ lead: .85, start: .24, end: -.18 })
export const vaultWindow = t => t <= vaultTiming.start && t >= vaultTiming.end
// A full slide decays to .84 on release. Require the previous frame to
// have been held so ordinary drift boosts cannot also launch on exit.
const loaded = .85
export const vaultPressure = p => Math.min(1, snap(p.slide) / loaded)
export const vaultReady = p => snap(p.slide) >= loaded
const physical = (w, p) => w.physicsPlayers?.[p.id] ?? p
export const vaultDistance = (w, p) => snap(physical(w, p).d, true)
// Two 300 ms reactions plus the 11-tick spring load before the window closes.
const notice = .6 + 12 / hz + vaultTiming.end
const launchSpeed = 25

// Find peaks on the final metre grid, including reshaped and mirrored
// laps. Reserve the landing before a road split, forced run or chasm.
// Optional ground pads can be vaulted and a glide ring can catch a hop.
export function buildCrests(track) {
  const hills = track.crests = []
  const h = track.height
  for (let d = 24; d < h.length - 24; d++) {
    if (!(h[d] > 1 && h[d] >= h[d - 1] && h[d] > h[d + 1])) continue
    const fork = junction(track, d, 170)
    const gap = gapAt(track, d, 180)
    // At the tunnel mouth the driver already sees the daylight markers.
    let start = Math.max(junction(track, d, 0, 130)?.end ?? 0,
      gapAt(track, d, 0, 130)?.end ?? 0, (sectionAt(track.tunnels, track.length, d, 0, 130)?.end ?? 0) - 8)
    let end = Math.min(fork?.start ?? h.length, gap ? gap.start - rampLength : h.length)
    if (track.sites) for (const s of track.sites) {
      if (s.d > end) break
      if (!s.run) continue
      if (s.d < d) start = Math.max(start, s.d + s.run)
      else end = s.d
    }
    if (d - start > notice * launchSpeed && end > d + 24) hills.push({ d, start, end: end - 5 })
  }
}

const before = (s, d) => s.d < d
const peak = (hills, d, speed) => hills[partitionPoint(hills, d + speed * vaultTiming.end, before)]
const minimum = 36
// Read controls and velocity at the exact precision received on reconnect.
const forward = p => forwardComponent(snap(p.v), snap(p.lateral))
// Allow for an inside line, and for the kart straightening in the air.
const room = p => 1.04 * snap(p.v) / hz
export function vaultCue(w, p, neutral = false) {
  p = physical(w, p)
  const t = w.track
  if (!t?.crests?.length || w.lesson || p.route || p.jump || p.stun ||
      p.finish || p.rescue || snap(p.v) <= launchSpeed || snap(p.charge) ||
      (!neutral && Math.abs(snap(p.steer)) > .45)) return Infinity
  const speed = forward(p)
  if (!(speed > 0)) return Infinity
  const d = vaultDistance(w, p)
  const hill = peak(t.crests, d, speed)
  if (!hill || d < hill.start || t.height[hill.d] <= 1) return Infinity
  const phase = (hill.d - d) / speed
  // Let a neutral steering assist settle before the first visible prompt,
  // even when the controller is sampled once every few simulation steps.
  if (phase > vaultTiming.lead + (neutral ? .18 : 0) ||
      hill.d - speed * vaultTiming.end + minimum * room(p) > hill.end)
    return Infinity
  if (!vaultReady(p) && (hill.d - hill.start < notice * speed ||
      (p.landing && phase + ((w.physicsTick ?? w.tick) - p.landing) / hz < notice))) return Infinity
  return phase
}

export function vault(w, p, input, signal) {
  if (!input.drift && !vaultReady(p)) return 0
  const phase = vaultCue(w, p)
  if (!Number.isFinite(phase)) return 0
  if (input.drift) return vaultPressure(p) * smooth((phase - vaultTiming.end) / -vaultTiming.end)
  if (!vaultWindow(phase)) return 0
  // The upward component of velocity at release carries the kart farther.
  // A late hop is lower but still clears a bumper at the top of its arc.
  const h = w.track.height, d = vaultDistance(w, p), i = Math.floor(d)
  const speed = forward(p)
  const lift = speed * (h[i + 5] - h[Math.max(0, i - 5)]) / 10
  const ticks = Math.round(clamp(43 + .85 * lift + 12 * phase, minimum, 49))
  const end = peak(w.track.crests, d, speed).end
  jumpArc(p, Math.min(ticks, Math.floor((end - d) / room(p))))
  armTrick(p, false)
  signal(w, p, 'jump')
  return 0
}
