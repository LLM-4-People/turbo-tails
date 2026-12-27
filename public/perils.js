import { clamp, mix, tau, fromSeed, sectionAt, lapVariants, smooth, sectionsOnLap, indexSections } from './math.js'
import { reformTick, wreck } from './branches.js'
import { fire } from './weather.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

const types = [
  { kind: 'surge', title: words.weatherTidalWave, hue: '#65ebff', drag: 0.009 },
  { kind: 'slide', title: words.weatherRockslide, hue: '#ffba70', drag: 0.012 },
  { kind: 'arc', title: words.weatherElectricArc, hue: '#f3a0ff', drag: 0.007 },
  { kind: 'floe', title: words.weatherBrokenIce, hue: '#b5f5ff', drag: 0.004 },
  { kind: 'lava', title: words.weatherLavaFlow, hue: '#ff9059', drag: 0.008 },
  { kind: 'roots', title: words.weatherGiantThorns, hue: '#ceff8a', drag: 0.016 },
]

// Work with the spaces left by the course designer. Never move a pickup,
// hide a gate, or require a steering correction on a landing deck.
function openings(track, lap, compact = false) {
  const base = lap * track.length
  const end = base + track.length - (compact ? 63 : 72)
  const blocked = [[end, end]]
  const reserve = (list, before, after) => {
    for (const f of sectionsOnLap(list, track.length, lap)) blocked.push([f.start - before, f.end + after])
  }
  for (const roads of [track.forks, track.voyages]) reserve(roads, compact ? 54 : 78, compact ? 69 : 90)
  reserve(track.tunnels, compact ? 33 : 45, compact ? 102 : 123)
  reserve(track.gaps, compact ? 84 : 108, 90)
  for (const ring of track.rings) {
    if (ring.index === 0 && ring.d >= base && ring.d < end) blocked.push([ring.d - 24, ring.d + 165])
  }
  for (const o of track.objects) {
    if (o.d < base || o.d > end + 12) continue
    const obstacle = o.type === 'rock' || o.type === 'cone'
    blocked.push(obstacle ? [o.d - 14, o.d + 27] : [o.d - 6, o.d + 6])
  }
  blocked.sort((a, b) => a[0] - b[0])
  let start = base + (compact ? 165 : 207)
  const free = []
  for (const [a, b] of blocked) {
    const lo = Math.ceil(start / 3) * 3
    const hi = Math.floor(a / 3) * 3
    if (hi - lo >= (compact ? 39 : 42)) free.push([lo, hi])
    start = Math.max(start, b)
  }
  return free
}

// A separate random stream keeps the route, equipment and weather unchanged.
// On Caldeira, prefer the hot side of a fire front so the amber slipstream
// turns into red, erupting lava for a short, clearly marked stretch.
export function withPerils(track, seed, laps) {
  const rand = fromSeed(seed ^ 0x5fe3b20)
  const shapes = lapVariants(laps, rand)
  const perils = []
  for (let lap = 0; lap < laps; lap++) {
    const front = track.weather[lap]
    const base = lap * track.length
    let best = -Infinity
    let choice = null
    const wide = openings(track, lap)
    // On the tightest courses a shorter tongue can still leave generous
    // space after a landing. Keep a clear lap if even that does not fit.
    const slots = wide.length ? wide : openings(track, lap, true)
    for (const [lo, hi] of slots) {
      const span = Math.min(hi - lo, 48 + 3 * Math.floor(rand() * 8))
      const start = lo + 3 * Math.floor(rand() * (1 + (hi - lo - span) / 3))
      const end = start + span
      const turn = track.bend[(start + 15) % track.bend.length]
      const hot = front?.type === fire && start < front.end && end > front.start
      const repeat = perils.some((f) => f && Math.abs((f.start % track.length) - start + base) < 112)
      const score = rand() + span / 85 - 0.47 * Math.abs(turn) - Number(repeat) + (hot ? 3 : 0)
      if (score <= best) continue
      best = score
      // Prefer the inside of a fast turn. The natural drift pushes out
      // towards the escape lane instead of pinning a driver against a wall.
      const side = hot ? front.side : Math.abs(turn) > 0.6 ? Math.sign(turn) : rand() < 0.5 ? 1 : -1
      choice = {
        ...types[track.id],
        start,
        end,
        side,
        shape: shapes[lap],
        phase: rand() * tau,
        rate: (0.024 + rand() * 0.021) * (rand() > 0.5 ? 1 : -1),
      }
    }
    perils.push(choice)
  }
  track.perils = indexSections(perils, track.length)
  return track
}

export function perilAt(track, d, lead = 0, tail = 0) {
  return sectionAt(track.perils, track.length, d, lead, tail)
}

export const warningLead = speed => clamp(speed * 2, 95, 218)

// Bots read only the unsafe side. Resolve both lines on the driver's screen.
export class Warning {
  constructor(f, d) {
    this.caption = f.title
    this.hue = f.hue
    this.side = f.side
    this.kind = f.kind
    this.distance = Math.max(0, f.start - d)
  }
  get title() { return typeof this.caption === 'string' ? this.caption : tr(this.caption) }
  get hint() { return this.side < 0 ? tr(words.weatherKeepRight) : tr(words.weatherKeepLeft) }
}

export function warningAt(w, p) {
  if (p.rescue || p.finish || p.route) return null
  const f = perilAt(w.track, p.d, warningLead(p.v))
  return f ? new Warning(f, p.d) : null
}

// Direction is fixed for the whole approach. Two moving fronts wash over
// the line, but even at their widest the opposite 40% of the road is open.
// Interpolate the actual three-metre mesh to avoid phantom hits at a crest.
function edge(f, z, tick) {
  const q = z - f.start
  const depth = Math.min(q, f.end - z)
  const beat = f.phase + tick * f.rate
  // The late laps can also draw a crossing tide or two converging fronts.
  const wave = f.shape === 0
    ? Math.sin(q * 0.147 - beat)
    : f.shape === 1
      ? Math.sin(beat + 0.6 * Math.cos(q * 0.26))
      : f.shape === 2
        ? Math.cos(q * 0.22) * Math.sin(beat * 1.4)
        : f.shape === 3
          ? Math.sin(beat * .83 - q * .15) * Math.cos(q * .074 + beat * .46)
          : Math.cos(depth * .19 - beat * 1.21)
  const ripple = Math.sin(q * 0.32 + beat * 1.31)
  return 1 - (0.89 + 0.19 * wave + 0.1 * ripple) * smooth(depth / 9)
}

export function perilEdge(f, d, tick) {
  const z = 3 * Math.floor(d / 3)
  const left = edge(f, z, tick)
  if (z === d) return left
  return mix(left, edge(f, z + 3, tick), (d - z) / 3)
}

// Rail impacts have their own negative cooldown. They can suppress
// a second bump but can never protect against lava or an open drop.
export const protectedDriver = p => p.immune > 0 || p.jump > 0

// Measured in whole percent so a network correction never changes the
// remaining dose. Distance matters at racing speed, time at a standstill.
// Brushing the fringe allows a correction before the chassis is lost.
export function touchPeril(w, p, previousX, distance) {
  const d = p.d - distance * 0.5
  const protectedKart = p.route || p.rescue || p.finish || protectedDriver(p)
  const f = !protectedKart && perilAt(w.track, d)
  const depth = f ? (previousX + p.x) * 0.5 * f.side - perilEdge(f, d, w.tick) : 0
  if (depth <= 0) {
    if (p.exposure) p.exposure = Math.max(0, p.exposure - 6)
    return false
  }
  if (p.shield) {
    p.shield = 0
    p.immune = 75
    p.exposure = 0
    p.fx = 'guard'
    p.stamp = w.tick
    return false
  }
  const load = smooth(depth / 0.32)
  p.exposure += Math.max(1, Math.round(Math.max(4, distance * 4.5) * load))
  p.v *= 1 - f.drag * load
  if (f.kind === 'surge') p.lateral += f.side * load * 0.021
  if (f.kind === 'slide') p.lateral -= f.side * load * 0.024
  if (f.kind === 'floe') p.frost = Math.max(p.frost, 24)
  if (f.kind === 'arc' || f.kind === 'lava') p.boost = 0
  if (f.kind === 'arc') p.charge = 0
  if (p.exposure < 100) return false
  p.exposure = 0
  wreck(p, w.tick)
  return true
}

// Keep the lost distance and the same rescue clock as a missed jump.
// Reform on dry pavement even if the wave is now across the centreline.
export function rescueLane(track, p) {
  if (p.rescue !== reformTick) return
  const f = perilAt(track, p.d)
  if (f) p.x = p.line = -0.52 * f.side
}
