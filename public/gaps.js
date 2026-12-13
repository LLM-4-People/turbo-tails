import { reformTick } from './branches.js'
import { clamp, smooth, sectionAt } from './math.js'

export const rampLength = 12
export const rampRise = 1.25
export const takeoffRoom = rampLength + 6
export const landingRoom = 8

export function gapAt(track, d, lead = 0, tail = 0) {
  return sectionAt(track.gaps,track.length,d,lead,tail)
}

const lipSlope = (2 * rampRise) / rampLength
const climb = (gap, d) => clamp(1 + (d - gap.start) / rampLength, 0, 1)
export const rampHeight = (gap, d) => rampRise * climb(gap, d) ** 2
export const rampSlope = (gap, d) => lipSlope * climb(gap, d)

// The takeoff deck curves into the lip. Beyond it the camera and kart
// share a virtual reference plane that sinks to the landing deck.
export function deckLift(track, d) {
  const gap = gapAt(track, d, rampLength)
  if (!gap) return 0
  if (d < gap.start) return rampHeight(gap, d)
  return crossingDeck(gap, d)
}
const crossingDeck = (gap, d) => rampRise * (1 - smooth((d - gap.start) / (gap.end - gap.start)))

// On long races rotate through all five distances before repeating a
// speed target. Every kart can clear the longest at full throttle.
export const spansFor = (scale, count = 3) =>
  (count > 3 ? [30, 33, 36, 39, 42] : [30, 36, 42]).map((span) => 3 * Math.round(scale * span / 3))

const gravity = 24
const kick = 3.5
const fallTime = (vy, h) => (vy + Math.sqrt(vy * vy + 2 * gravity * h)) / gravity

// Compress the suspension at the curved lip. Limit upwards speed so a
// boosted Hyper kart still touches down within a readable landing zone.
export const flightTime = (speed) => fallTime(Math.min(11.35, kick + lipSlope * speed), rampRise)

// The camera already follows the virtual deck. Remove its height from
// the ballistic trajectory so the kart keeps a constant vertical
// acceleration across both edges. Longer flights trade gravity for hang
// time, keeping the road visible even on a lunar jump.
const maxFlight = flightTime(Infinity)
export function flightHeight(gap, d, seconds, remaining) {
  const duration = Math.min(seconds, maxFlight)
  const arc = 0.5 * gravity * duration * duration * Math.sqrt(seconds / duration)
  const elapsed = 1 - remaining
  const altitude = remaining * (rampRise + arc * elapsed)
  if (d >= gap.end) return altitude
  // A short hop hands off to the fall animation above the void. Aim for
  // the deck under that point to avoid hovering before the fall starts.
  const handoff = elapsed ? crossingDeck(gap, gap.start + (d - gap.start) / elapsed) : 0
  return Math.max(0, altitude + elapsed * handoff - crossingDeck(gap, d))
}

// Solve h + (kick + slope * speed) * t - gravity * t² / 2 = 0 with
// speed * t = span. Allow a little headroom for drag and line changes.
export function requiredSpeed(gap) {
  const span = gap.end - gap.start
  return Math.ceil((1.075 * span) / Math.min(maxFlight,fallTime(kick, rampRise + lipSlope * span)))
}

// Bring a stranded kart to the receiving shoulder during the recovery
// animation, reaching the road exactly when the kart rematerialises.
export function retrieve(track, p) {
  const remaining = p.rescue - reformTick + 1
  if (p.route || remaining < 1) return
  const landing = 3
  const gap = gapAt(track, p.d, 0, landing)
  if (gap) p.d += (gap.end + landing - p.d) / remaining
}

// Clear every landing deck in one sweep over the ordered rows. On long
// circuits replace the last ordinary row with a choice. The inside lane
// builds speed into the jump, the middle keeps a box in reach. Easier
// courses offer the same acceleration on the outside of the bend.
export function approachRows(objects, gaps, bend, difficulty, choices) {
  const placed = []
  let i = 0
  for (const gap of gaps) {
    while (i < objects.length && objects[i].d < gap.start - takeoffRoom) placed.push(objects[i++])
    const row = placed.at(-1)
    if (choices && row && row.d >= gap.start - 65 &&
        (row.type === 'boost' || row.type === 'box' || row.type === 'cone' || row.type === 'ramp')) {
      const { d } = row
      const side = Math.sign(bend[gap.start + 12]) || Math.sign(bend[gap.end]) || Math.sign(row.x) || 1
      while (placed.at(-1)?.d === d) placed.pop()
      placed.push({ d, x: 0, type: 'box' }, { d, x: side * .73, type: 'boost' })
      if (difficulty <= 2) placed.push({ d, x: -side * .73, type: 'boost' })
    }
    while (i < objects.length && objects[i].d <= gap.end + landingRoom) i++
  }
  while (i < objects.length) placed.push(objects[i++])
  return placed
}
