import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'
import { clamp, fromSeed, shuffle, smooth, tau, sectionsOnLap, partitionPoint } from './math.js'
import { withPerils, perilAt } from './perils.js'
import { routes as planRoutes, skyRoutesPerLap, junction, routeRows, firstEventRow, eventSpacing } from './branches.js'
import { hz } from './chassis.js'
import { gapAt, rampLength } from './gaps.js'
import { passages } from './exposure.js'
import { fronts } from './weather.js'
import { raceEvents, raceWeather } from './race-rules.js'
import { buildWorld } from './worlds.js'
import { buildCrests } from './vault.js'
import { shortcutVisitors } from './shortcut.js'
import { routes, biomeFor, circuits, circuitLength, circuitDifficulty, bendGain, bendVariation } from './catalog.js'
import { kartSpecs, pilotSpecs, powerScale } from './roster.js'
export { mod, clamp, fromSeed, newSeed } from './math.js'
export { cars, pilots, topSpeed, cruiseSpeed, powerNames } from './roster.js'
export { kartSpecs, pilotSpecs, powerScale }
export { biomeFor, circuits, circuitLength }
export { driftThreshold, hz, roadHalfWidth, curbHeight, forwardSpeed, glideLanding, rampTicks, jumpTicks, hoverHeight, roadIndex, curve } from './chassis.js'

const equipment = [
  ['', ''],
  [words.turbo, words.accelerate],
  [words.shield, words.kartActionGuard],
  [words.shockwave, words.kartActionStrike],
  [words.gum, words.kartActionDrop],
  [words.kartSuperJump, words.kartActionJump],
  [words.shootingStar, words.kartActionDash],
  [words.kartMagnet, words.kartActionAttract],
  [words.kartStorm, words.kartActionSlow],
  [words.kartFeather, words.kartActionGlide],
  [words.kartFrost, words.kartActionDrop],
  [words.kartSpring, words.kartActionLeap],
  [words.kartSlipstream, words.accelerate],
  [words.dizzy, words.kartActionThrow],
]
export const items = labels(equipment.map(([name]) => name))
export const itemVerbs = labels(equipment.map(([, verb]) => verb))
export const tournis = 13
export const friendlyItem = id => id !== 3 && id !== 4 && id !== 8 && id !== 10 && id !== tournis
export const bonusReady = p =>
  !!p.item && !p.finish && !p.rescue && !p.stun && !(p.item === tournis && p.target)
const readTip = entry => entry.tip
export const traits = {
  skin: labels(pilotSpecs, readTip),
  car: labels(kartSpecs, readTip),
  circuit: labels([...routes, { get tip() { return tr(words.kartRandomTrackTip) } }], readTip),
  level: labels([
    words.kartCautiousRivals,
    words.kartTacticalRivals,
    words.kartAggressiveRivals,
  ]),
}
export const events = [
  [words.kartTurboShower, words.kartTurboShowerHint],
  [words.slalom, words.kartSlalomHint],
  [words.kartMoonGravity, words.kartMoonGravityHint],
  [words.kartExpressDelivery, words.kartExpressDeliveryHint],
  [words.kartFullThrottle, words.kartFullThrottleHint],
  [words.kartStarRush, words.kartStarRushHint],
  [words.kartSuperDraft, words.kartSuperDraftHint],
  [words.kartBounce, words.kartBounceHint],
  [words.kartDriftingBubbles, words.kartDriftingBubblesHint],
  [words.kartMovingChicane, words.kartMovingChicaneHint],
  [words.kartTurboGates, words.kartTurboGatesHint],
  [words.kartDancingRamps, words.kartDancingRampsHint],
  [words.iceFloes, words.kartIceFloesHint],
  [words.kartHighTide, words.kartHighTideHint],
].map(card => labels(card))
export const minRacers = 4
export const gridSize = 6
export const maxRacers = 12
export function racersFor(options) {
  const size = options?.racers
  return Number.isInteger(size) && size >= minRacers && size <= maxRacers ? size : gridSize
}
export const magnetReach = 8
export const trapTicks = type => (type === 'star' ? 6 : 12) * hz
// The simulation can compact in place. A decoder must leave its previous
// frame intact. Both keep the original crossing order of surviving traps.
export function activeTraps(traps, tick, out = []) {
  let kept = 0
  for (let i = 0; i < traps.length; i++) {
    const trap = traps[i]
    if (trap.expires > tick) {
      if (out !== traps || kept !== i) out[kept] = trap
      kept++
    }
  }
  if (out.length !== kept) out.length = kept
  return out
}
export const maxLaps = 5
// Keep the four-minute minimum and the original sprint allowance. On
// longer tracks budget for the average speed of a kart scraping a rail.
const sprintMetres = 2100
const sprintSeconds = 80
const recoverySpeed = 19
export function raceTicks(laps, length = 0) {
  const seconds = length > sprintMetres ? Math.ceil(laps * length / recoverySpeed) : laps * sprintSeconds
  return hz * Math.max(3 * sprintSeconds, seconds)
}
export const flyoverTicks = hz * 5.5
export const bendPull = (bend, speed) => Math.min(1.43, (speed / 51) ** 2) * bend * 0.84
export const draftReach = (w, p) => (w.event === 6 ? 45 : 19) + pilotSpecs[p.skin].draftBonus
export function turnRate(car, slide, brake = 0, wet = 0) {
  const kart = kartSpecs[car]
  const ratio = kart.steer + kart.wetSteer * wet
  return (1.54 + 0.3 * slide) * ratio * (1 - kart.brakeLoss * brake * brake)
}
export const terrainKind = [0, 1, 2, 2, 1, 0]
// Glider flights and terrain patches have a distance budget. The longest
// laps need several flights, each with its own approach and landing.
export { skyRoutesPerLap }
export const zonesPerLap = length => Math.max(4, Math.round(length / 500))

function skyRoutes(length, objects, rand, roadsByLap) {
  const count = skyRoutesPerLap(length)
  const starts = Array.from({ length: length / eventSpacing - 5 }, (_, i) => 333 + eventSpacing * i)
  // Both 33/78/33 and 78/23/78 miss equipment at 52–68 m and the live
  // event row at 89 m. A second line makes room for distinct launches.
  if (roadsByLap.length > 3 || count > 1) starts.push(...starts.map(z => z + 45))
  shuffle(starts, rand)
  const choices = roadsByLap.map((roads, lap) => {
    const last = roads.at(-1).start
    const slots = starts.filter(z => {
      const d = lap * length + z
      if (z + 250 >= length || (count === 1 && d >= last)) return false
      return roads.every(f => d + 181 < f.start || d > f.end + 32)
    })
    return { lap, slots }
  })
  const used = new Set()
  const launches = []
  const ramps = objects.filter(o => o.type === 'ramp')
  // The most constrained lap gets the first draw. Work backwards to
  // reserve space for later flights, then choose a location in each
  // sector with a clear run-up. Break ties in seeded shuffle order.
  for (const { lap, slots } of choices.sort((a, b) => a.slots.length - b.slots.length)) {
    const base = lap * length
    const clean = z => ramps.every(o => o.d <= base + z - 23 || o.d >= base + z)
    const free = slots.filter(z => !used.has(z))
    const latest = []
    let stop = Infinity
    for (let i = 0; i < count; i++) {
      let last = -1
      for (const z of free) if (z <= stop && z > last) last = z
      if (last < 0) break
      latest.unshift(last)
      stop = last - 225
    }
    let low = 0
    for (const [i, high] of latest.entries()) {
      const center = count === 1 ? 0 : length * (i + 0.33 + 0.34 * rand()) / count
      let best = Infinity, spot
      for (const z of free) {
        if (z < low || z > high) continue
        const score = (center ? Math.abs(z - center) : 0) + (clean(z) ? 0 : 90)
        if (score < best) {
          best = score
          spot = z
          if (!best) break
        }
      }
      used.add(spot)
      launches.push(base + spot)
      low = spot + 225
    }
  }
  const rings = []
  for (const d of launches.sort((a, b) => a - b)) {
    for (let i = objects.length - 1; i >= 0; i--) {
      const o = objects[i]
      if (o.d < d - 10) break
      if (o.type === 'ramp' && (Math.abs(o.d - d) < 10 || Math.abs(o.d - d - 45) < 10 || Math.abs(o.d - d - 100) < 10))
        objects.splice(i, 1)
    }
    const side = rand() < 0.5 ? -1 : 1
    const entry = side * (0.36 + rand() * 0.16)
    const turn = 0.29 + rand() * 0.1
    const mid = entry - side * turn
    const exit = mid + side * (rand() < 0.5 ? turn : -turn)
    for (const [index, x] of [entry, mid, exit].entries()) {
      rings.push({ type: 'ring', index, d: d + [0, 45, 100][index], x, y: index ? 4.6 : 2.25 })
    }
  }
  return rings
}
// Move adjacent turns and hills together. Each pair shares a displacement,
// preserving its approach straight and enough length for a smooth turn-in.
function reshape(parts, minimum, rand, trace) {
  const room = ([a, b]) => clamp((b - a - minimum) / 2, 0, Math.min(38, (b - a) * 0.14))
  let shift = 0
  for (const [i, part] of parts.entries()) {
    const [a, b, amount] = part
    const start = a + shift
    const next = parts[i + 1]
    shift = next && rand ? Math.trunc((rand() * 2 - 1) * Math.min(room(part), room(next))) : 0
    // The opening bend always has room to charge a complete drift.
    if (!i) shift = Math.abs(shift)
    trace(i, start, b + shift, amount)
  }
}

// Draw a surprise circuit with the actual race seed before locking its
// layout. The driver's item draws and the roster still use the race seed.
function layoutFor(seed, circuit, options) {
  const rand = fromSeed(seed)
  if (circuit < 0) circuit = Math.floor(rand() * circuits.length)
  if (options.route !== 'fixed') return { circuit, seed, rand }
  seed = Math.imul(circuit + 1, 0x9e3779b9) >>> 0
  return { circuit, seed, rand: fromSeed(seed) }
}

export function roadProfile(seed, circuit, laps = 1, options = {}) {
  const road = traceRoad(layoutFor(seed, circuit, options), laps, options.direction)
  if (options.direction === 'mirror') reverseBends(road)
  return road
}

function reverseBends(road) {
  road.direction = -1
  for (let i = 0; i < road.bend.length; i++) road.bend[i] *= -1
}

// Store one metre per sample across the whole race. A chase camera can
// already see the next climb while another driver is still on the old lap.
// Only the opening turn sequence shares the equipment generator.
function traceRoad({ seed, circuit: selected, rand }, laps, orientation) {
  const { turns, hills, world } = routes[selected]
  const length = circuitLength(selected)
  const bend = new Float32Array(length * laps)
  const height = new Float32Array(bend.length)
  const drawn = rand() < 0.5 ? 1 : -1
  const direction = orientation ? 1 : drawn
  const first = 2 + Math.floor(rand() * (turns.length - 4))
  const pairs = Array.from({ length: turns.length - 4 }, (_, i) => i + 2).filter(i => i !== first)
  const layout = fromSeed(seed ^ 0x80ab5671)
  shuffle(pairs, layout)
  const sweeps = turns.flatMap(([a, b], i) => i && b - a >= 164 ? [i] : [])
  for (let lap = 0; lap < laps; lap++) {
    const base = lap * length
    const random = lap ? layout : rand
    const pair = lap ? pairs[lap - 1] : first
    const facing = lap && layout() < 0.44 && !orientation ? -direction : direction
    // A long sweeper occasionally becomes a linked pair. Ease through
    // zero curvature between apexes, leaving time to switch the drift.
    const esses = lap && layout() < 0.67 ? sweeps[Math.floor(layout() * sweeps.length)] : -1
    reshape(turns, 78, lap && layout, (index, start, end, amount) => {
      const signed = amount * facing * (index === pair || index === pair + 1 ? -1 : 1)
      const peak = lap ? clamp(signed * (0.82 + layout() * 0.36), -1.33, 1.33) : signed
      const width = end - start
      const entry = 26 + random() * 19
      const exit = 24 + random() * 16
      const overlap = Math.max(1, (entry + exit) / width)
      const skew = lap ? layout() - 0.5 : 0
      for (let z = start; z < end; z++) {
        const k = (z - start) / width
        const radius = 1 - bendVariation * Math.cos((k + skew * k * (1 - k)) * tau)
        const turn = index === esses ? 1 - 2 * smooth((k - 0.29) / 0.42) : 1
        const ease = smooth(overlap * Math.min((z - start) / entry, (end - z) / exit))
        bend[base + z] = peak * ease * radius * bendGain * turn
      }
    })
    reshape(hills, 180, lap && layout, (_, start, end, rise) => {
      // A summit can arrive early or late without moving its level toes.
      // Cap the steepest grade after compressing a hill between two turns.
      const width = end - start
      const skew = lap ? layout() * 0.64 - 0.32 : 0
      const limit = (0.225 * width) / (Math.PI * (1 + Math.abs(skew)))
      const peak = Math.min(limit, rise * (1 + (layout() - 0.5) * (lap ? 0.72 : 0.14)))
      for (let z = start; z < end; z++) {
        const k = (z - start) / width
        height[base + z] = peak * Math.sin(Math.PI * (k + skew * k * (1 - k))) ** 2
      }
    })
  }
  const road = { id: biomeFor(selected), circuit: selected, length, bend, height, direction }
  if (world) road.world = world
  return road
}

export function makeTrack(raceSeed, circuit, laps = 3, power = 0, options = {}) {
  const layout = layoutFor(raceSeed, circuit, options)
  const { seed, rand } = layout
  const road = traceRoad(layout, laps, options.direction)
  const { id, circuit: selected, length, bend, height } = road
  const sectorsPerLap = length / eventSpacing
  const difficulty = circuitDifficulty(selected)
  // A different layout for each lap, fixed for everyone in the room.
  const objects = []
  const lane = () => (Math.floor(rand() * 3) - 1) * 0.62
  const special = ['geyser', 'rock', 'portal'][terrainKind[id]]
  for (let lap = 0; lap < laps; lap++) {
    // Blend tactical choices with blind draws. Spread equipment across the
    // route while still guaranteeing at least one signature obstacle per lap.
    const sectors = ['boxes']
    while (sectors.length < sectorsPerLap) {
      // Keep an item row in every trio. The training lagoon trades
      // half its slaloms for pads, while expert roads mix in extra cones.
      const obstacle = difficulty === 1 && rand() < 0.5 ? 'boost' : 'hazard'
      const other = rand() < 0.67 ? special : difficulty === 5 ? 'hazard' : 'boost'
      const mix = shuffle(['choice', obstacle, other], rand)
      sectors.push(...mix)
    }
    sectors[1 + Math.floor(rand() * (sectorsPerLap - 1))] = special
    for (let i = 0; i < sectorsPerLap; i++) {
      const d = length * lap + i * eventSpacing + 52 + Math.floor(rand() * 17)
      const kind = sectors[i]
      if (kind === 'boxes' || (kind === 'choice' && rand() < 0.55)) {
        for (const x of [-0.63, 0, 0.63]) objects.push({ type: 'box', d, x })
      } else if (kind === 'choice') {
        const side = rand() < 0.5 ? 1 : -1
        objects.push(
          { type: 'box', d, x: 0 },
          { type: 'boost', d, x: 0.73 * side },
          { type: rand() < 0.12 ? 'star' : 'ramp', d, x: -0.73 * side }
        )
      } else if (kind === 'hazard') {
        const x = lane()
        objects.push({ type: 'cone', d, x }, { type: 'boost', d, x: x === 0 ? 0.62 : -x })
      } else objects.push({ type: kind, d, x: lane() })
      // Event pickups use the 89 m mark. Reserve at least 21 m before
      // and after that row, and never put a ramp on a lap boundary.
      if (rand() < 0.25 && i + 1 < sectorsPerLap) {
        objects.push({ type: 'ramp', d: d + 60, x: lane() })
      }
    }
  }
  const signature = routes[selected].signature
  const limit = raceTicks(laps, length)
  const schedule = []
  const duration = () => hz * (5 + Math.floor(rand() * 3))
  let start = duration()
  while (start < limit) {
    const deck = shuffle(
      events.map((_, i) => i),
      rand
    )
    // Introduce the local challenge in the opening pair, without a
    // second shuffle or any extra draws from the equipment stream.
    if (signature && !schedule.length) {
      const index = deck.indexOf(signature.type)
      const slot = index % 2
      deck[index] = deck[slot]
      deck[slot] = signature.type
    }
    if (deck[0] === schedule.at(-1)?.type) deck.push(deck.shift())
    for (const type of deck) {
      const end = start + duration()
      const entry = { start, end, type }
      if (type === signature?.type) entry.card = signature.card
      schedule.push(entry)
      start = end + hz * (3 + Math.floor(rand() * 3))
    }
  }
  // Patches cover just one side. Always leave room to take a dry line.
  const zones = []
  const count = zonesPerLap(length)
  const offsets = count === 4 ? [0.12, 0.36, 0.61, 0.82] : Array.from({ length: count }, (_, i) => (i + 0.5) / count)
  for (let lap = 0; lap < laps; lap++) {
    const start = lap * length
    for (const fraction of offsets) {
      const d = 3 * Math.round((start + length * fraction + rand() * 35) / 3)
      zones.push({ d, end: d + 3 * (27 + Math.floor(rand() * 14)), side: rand() < 0.5 ? -1 : 1 })
    }
  }
  const { forks, voyages } = planRoutes(length, seed, laps)
  // Reserve approaches against one ordered list of roads per lap.
  const roadsByLap = Array.from({ length: laps }, (_, lap) =>
    [...sectionsOnLap(forks, length, lap), ...sectionsOnLap(voyages, length, lap)]
      .sort((a, b) => a.start - b.start)
  )
  const rows = routeRows(forks, voyages, objects, seed)
  const rings = skyRoutes(length, rows, rand, roadsByLap)
  const weather = fronts(id, length, seed, roadsByLap)
  let { tunnels, gaps, placed } = passages({
    seed, length, roadsByLap, weather, rings, objects: rows, bend, scale: powerScale[power], height, difficulty,
  })
  // A road, voyage or chasm can displace every signature row. Restore a
  // dedicated row on normal pavement, away from the opening boxes.
  for(let lap=0;lap<laps;lap++){
    const main=placed.filter(o=>!o.route && Math.floor(o.d/length)===lap && o.d%length>=eventSpacing)
    if(main.some(o=>o.type===special))continue
    const solo=main.find(o=>o.type!=='ramp' && main.every(r=>r===o||r.d!==o.d))
    const spot=solo??main.find(o=>o.type!=='ramp')
    placed=placed.filter(o=>o===spot||o.d!==spot.d)
    spot.type=special
  }
  if (options.boxes === 'off') {
    placed = placed.filter(o => o.type !== 'box')
    for (const section of [...forks, ...voyages]) section.noBoxes = true
  }
  const track = {
    ...road, limit, zones, rings, forks, voyages, tunnels, gaps,
    objects: placed,
    schedule: raceEvents(schedule, options, limit, hz),
    weather: raceWeather(weather, options, length),
  }
  if (options.perils === 'off') track.perils = []
  else withPerils(track, seed, laps)
  // Jump approaches and local hazards choose a side from the bend.
  // Reflect the finished layout once so those rows also change sides.
  if (options.direction === 'mirror') {
    reverseBends(track)
    for (const section of [...forks, ...voyages]) section.exit = section.side = -section.side
    for (const strip of [...zones, ...track.weather, ...track.perils]) if (strip) strip.side *= -1
    for (const item of [...rings, ...placed]) item.x *= -1
  }
  if (signature) placeSignature(track, powerScale[power])
  if (track.world) buildWorld(track, seed, laps, options)
  buildCrests(track)
  return track
}
// Terrain and live events are in exit order. Seeking by exit keeps
// terrain lookups and clock corrections cheap, even on five long laps.
const ended = (section, point) => section.end <= point
const firstEndingAfter = (rows, point) => rows[partitionPoint(rows, point, ended)]
export function zoneAt({ zones }, d) {
  const zone = firstEndingAfter(zones, d)
  if (zone?.d <= d) return zone
}
export function shoreline(track, zone, d, tick) {
  const wave = terrainKind[track.id] === 0 ? 0.12 * Math.sin(0.05 * tick + 0.061 * d) : 0
  const edge = Math.min(1, (d - zone.d) / 13, (zone.end - d) / 13)
  return zone.side * (1 - edge * (0.91 + 0.14 * Math.sin(d * 0.11) + wave))
}
// Signed distance across the boundary in lane coordinates. Both the
// planner and the tyre contact patch sample exactly the same moving edge.
export function terrainDepth(track, zone, d, x, tick, edge) {
  return zone ? (x - (edge ?? shoreline(track, zone, d, tick))) * zone.side : -Infinity
}
// All nine candidate lanes use the same moving boundary. Compute its
// location once for a cross section, regardless of the number of drivers.
export function terrainLine(track, d, tick) {
  const zone = zoneAt(track, d)
  if (!zone || junction(track, d) || gapAt(track, d, rampLength)) return null
  return { zone, edge: shoreline(track, zone, d, tick) }
}
export function terrainAt(track, d, x, tick, line = terrainLine(track, d, tick)) {
  return line && terrainDepth(track, line.zone, d, x, tick, line.edge) >= 0 ? terrainKind[track.id] : -1
}
export const nextEvent = ({ schedule }, tick) => firstEndingAfter(schedule, tick)
export function updateEvent(w) {
  const next = nextEvent(w.track, w.tick)
  const active = next?.start <= w.tick ? next : null
  w.event = active?.type ?? -1
  w.eventStart = active?.start ?? -hz
}

// All drivers see the same live obstacles. Never consult the next event
// or a moving obstacle's future position, even while choosing a racing line.
export const sight = 312
export const rearSight = 3
export function visibleObjects(w, p, visit, range = sight, view, cursor) {
  nearby(
    w,
    p.d,
    Math.min(view?.orbit ? view.ahead : sight, range),
    (o) => {
      if (o.d >= w.end) return
      // A trailing camera still sees the other lanes after the axle
      // crosses a row. Leave the pilot's planning window unchanged.
      if (!view?.orbit && o.d <= p.d - rearSight && o.type !== 'box') return
      if (o.type === 'box' && p.boxD === o.d && (o.mobile || Math.abs(o.x - p.boxX) < 0.001)) return
      visit(o)
    },
    true,
    cursor,
    view?.behind ? Math.min(view.behind, range) : rearSight
  )
}

const reached = (row, start) => row.d <= start
export function nearby(world, d, span, visit, visual = false, hint, behind = rearSight) {
  const { track, tick, traps, event } = world
  const start = visual ? d - behind : d
  if (track.world) visit = shortcutVisitors(world, start, d + span, visit)
  // Reuse the previous sweep only while the same two rows bracket it.
  // Validate both ends after a magnet pickup, a restart or a correction.
  const rows = track.objects
  let firstRow = hint?.row
  if (firstRow === undefined || firstRow > rows.length ||
      (firstRow && rows[firstRow - 1].d > start) ||
      (firstRow < rows.length && rows[firstRow].d <= start)) {
    firstRow = partitionPoint(rows, start, reached)
    if (hint) hint.row = firstRow
  }
  for (let i = firstRow; i < rows.length; i++) {
    const o = rows[i]
    if (o.d > d + span) break
    if (o.type === 'rock') visit({ ...o, x: 0.66 * Math.sin(tick * 0.024 + o.d) })
    else if (o.type === 'cone' && event === 7) visit({ ...o, type: 'ramp', timed: true })
    else visit(o)
  }
  if (rows.length)
    for (let i = 0; i < track.rings.length; i++) {
      const o = track.rings[i]
      if (o.d > d + span) break
      if (o.d > start) visit(o)
    }
  for (let i = 0; i < traps.length; i++) {
    const o = traps[i]
    if (o.d > start && o.d <= d + span) visit(o)
  }
  if (event < 0 || (event > 1 && event < 8 && event !== 5)) return
  const z = firstEventRow(start)
  if (z <= d + span) eventRows(world, z, d + span, visit, visual)
}

const eventLane = (track, d) =>
  !junction(track, d, 16, 16) && !gapAt(track, d, rampLength + 8, 9) && !perilAt(track, d, 12, 12)

// Select an opening window with open pavement for the whole field.
// Speeds span observed launch paces, allowing 80 m for acceleration.
// Keep the initial shuffle as a tie-break and leave all clocks unchanged.
function placeSignature(track, power) {
  const { schedule } = track
  const initial = schedule.findIndex(e => e.card)
  if (initial < 0) return
  const finish = track.bend.length
  let best = -1, slot = initial
  for (let i = 0; i < 3; i++) {
    const e = schedule[i]
    let score = i === initial ? 0.5 : 0
    for (let speed = 34; speed <= 50; speed += 4) {
      const start = speed * power * e.start / hz - 80
      const end = Math.min(finish, speed * power * e.end / hz - 80)
      let count = 0
      for (let d = firstEventRow(start); d <= end; d += eventSpacing) {
        if (eventLane(track, d)) count++
      }
      if (count) score += 6 + Math.min(count, 2)
    }
    if (score > best) {
      best = score
      slot = i
    }
  }
  if (slot === initial) return
  const a = schedule[initial], b = schedule[slot]
  const type = a.type
  a.type = b.type
  b.type = type
  b.card = a.card
  delete a.card
}

function eventRows(world, first, end, visit, visual) {
  const { track, tick, event } = world
  // Keep every surprise hazard visible for a full second before contact.
  const signature = routes[track.circuit]?.signature
  const armed = visual || tick - (world.eventStart ?? -hz) >= hz
  for (let z = first; z <= end; z += eventSpacing) {
    if (!eventLane(track, z)) continue
    const place = (type, x) => {
      if (!armed && (type === 'moving' || type === 'frost')) return
      if (type === 'box') visit({ type, d: z, x, mobile: true, timed: true })
      else visit({ type, d: z, x, timed: true })
    }
    if (event === 0) place('gold', 0.57 * Math.sin(z))
    if (event === 1) place('moving', 0.68 * Math.sin(tick * 0.033 + z))
    if (event === 5) place('star', 0.55 * Math.sin(z * 3))
    if (event < 8) continue

    // Alternate sides between rows and vary the rhythm with the race seed.
    const side = (Math.floor(z / eventSpacing) + world.seed) & 1 ? -1 : 1
    const wave = Math.sin(
      tick * (0.023 + (world.seed % 5) * 0.003) + z * 0.017 + (world.seed % 4096) * 2.4
    )
    if (signature?.type === event) {
      // One formation moves across all three lanes. A bubble reaches
      // farther than a pad, so leave enough room to choose just one.
      const space = signature.lanes[1] === 'box' ? 0.7 : 0.58
      const shift = (0.84 - space) * wave
      for (let i = 0; i < 3; i++) place(signature.lanes[i], side * ((i - 1) * space + shift))
    } else if (event === 8 || event === 13) {
      const tide = side * (0.56 + 0.19 * wave)
      place('box', event === 8 ? 0.73 * wave : tide)
      if (event === 13) place('geyser', -tide)
    } else if (event === 9) {
      const edge = side * (0.06 + 0.16 * wave)
      place('moving', edge)
      place('moving', edge + side * 0.56)
    } else if (event === 10) {
      const gate = 0.28 * wave
      place('portal', gate)
      place('moving', gate - 0.56)
      place('moving', gate + 0.56)
    } else if (event === 11) {
      const ramp = side * (0.43 + 0.28 * wave)
      place('ramp', ramp)
      place('gold', ramp - side * 0.86)
    } else if (event === 12) {
      place('star', -side * (0.42 - 0.12 * wave))
      place('frost', side * (0.45 + 0.26 * wave))
    }
  }
}
