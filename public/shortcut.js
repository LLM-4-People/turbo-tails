import { express, join } from './branches.js'
import { hz } from './chassis.js'
import { sectionAt, smooth } from './math.js'
import { bridgeBase } from './world-state.js'

// Only the first fork on each lap carries the moving gantry. Its supports
// last for the entire race. Extra forks on long courses stay open.
const capacity = w => Math.max(2, Math.ceil(w.players.length * (1 + 2 * w.laps) / 10))
export const shortcutTaper = 36
const sweepTicks = hz

function firstFork({ forks, length }, d) {
  return sectionAt(forks, length, Math.floor(Math.max(0, d) / length) * length, length)
}

export function shortcutClosedAt(w) {
  const trigger = w.track.world && w.living?.[bridgeBase(w) + 1]
  return trigger ? trigger - 1 + sweepTicks : null
}

export function shortcutStatus(w, f) {
  if (!w.track.world || !w.living || !f || f.kind) return null
  if (firstFork(w.track, f.start)?.start !== f.start) return null
  const base = bridgeBase(w)
  const total = capacity(w)
  const closedAt = shortcutClosedAt(w)
  const time = closedAt === null ? 0 : (w.tick - closedAt) / sweepTicks + 1
  return {
    capacity: total,
    remaining: total - w.living[base],
    closedAt,
    closing: closedAt !== null && time < 1,
    closed: time >= 1,
    sweep: smooth(time),
  }
}

// Both wheels and barrier follow this taper. A driver on the wrong side
// can keep driving forward, even if they stop at the line as it closes.
export function shortcutEdge(sweep, ahead) {
  return 1 - sweep * smooth((shortcutTaper - ahead) / (shortcutTaper - 6))
}

// Keep the swept shoulder clear of traps and pickups for every consumer
// of the road rows, including the pilot and both cameras. Only allocate
// a visitor when this query can actually reach the moving barricade.
export function shortcutVisitors(w, start, end, visit) {
  if (shortcutClosedAt(w) === null) return visit
  const { track } = w
  const first = firstFork(track, start)
  const next = (Math.floor(Math.max(0, start) / track.length) + 1) * track.length
  if (!first || (first.start < start && end <= next)) return visit
  const f = first.start < start ? firstFork(track, next) : first
  if (!f || f.start - shortcutTaper > end) return visit
  const { sweep } = shortcutStatus(w, f)
  return o => {
    const gate = o.d < next ? f : firstFork(track, o.d)
    const ahead = gate?.start - o.d
    if (!o.route && ahead >= 0 && ahead <= shortcutTaper && gate.side * o.x > shortcutEdge(sweep, ahead)) return
    visit(o)
  }
}

// Project an approach without spending a crossing or moving the driver.
// Live motion and recorded echoes meet the same moving edge.
export function shortcutX(w, d, x) {
  if (shortcutClosedAt(w) === null) return x
  const f = sectionAt(w.track.forks, w.track.length, d, shortcutTaper)
  const state = shortcutStatus(w, f)
  if (!state) return x
  const edge = shortcutEdge(state.sweep, f.start - d)
  return f.side * x > edge ? f.side * edge : x
}

export function guideShortcut(w, move) {
  const { p, x } = move
  move.x = shortcutX(w, p.d + move.distance, x)
  if (move.x !== x && p.lateral * x > 0) p.lateral = 0
}

export function enterShortcut(w, p, f, x) {
  const state = shortcutStatus(w, f)
  // Drivers on the line together share the last crossing. The sweeping
  // barrier still leaves a shrinking gap for cars already committed.
  join(p, f, state?.closed ? 0 : x)
  if (p.route !== express || !state?.remaining) return
  const base = bridgeBase(w)
  if (++w.living[base] === state.capacity) w.living[base + 1] = w.tick + 1
}
