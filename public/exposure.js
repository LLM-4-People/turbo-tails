import { mix, smooth, fromSeed, shuffle, mod, sectionAt, indexSections, lapVariants } from './math.js'
import { junction } from './branches.js'
import { gapAt, rampLength, spansFor, approachRows, takeoffRoom, landingRoom } from './gaps.js'

export const adaptTicks = 141
const overlaps = (a, b, section, clearance) => section.start < b + clearance && section.end > a - clearance
const toRoad = d => Math.ceil(d / 3) * 3
const byStart = (a, b) => a.start - b.start

// Reserve the widest open stretches between routes. This keeps an early
// tunnel from consuming the only launch site in a later stretch. A single
// very long straight can also host two pairs on opposite sides of its centre.
function stretches(roads, low, high, count) {
  if (count <= 1) return [{ start: low, end: high }]
  const runs = []
  let start = low
  for (const road of roads) {
    runs.push({ start, end: road.start })
    start = road.end
  }
  runs.push({ start, end: high })
  const width = r => r.end - r.start
  runs.sort((a, b) => width(b) - width(a))
  if (width(runs[count - 1]) < 480) {
    const first = runs[0]
    const mid = (first.start + first.end) / 2
    runs[1] = { start: mid, end: first.end }
    first.end = mid
  }
  return runs.slice(0, count).sort(byStart)
}

function pair(layout, run, span, variant, size) {
  const { roads, flights, storm, gaps, tunnels, objects, bend, height, difficulty, rand, length, zero } = layout
  const repeated = (s, list) => list.some(g => Math.abs(g.start % length - (s - zero)) < 117)
  const extended = flights.length > 1
  const low = toRoad(run.start), high = run.end
  const candidates = []
  let next = layout.row
  for (let a = low; a + span < high; a += 6) {
    const b = a + span
    if (roads.some(f => overlaps(a, b, f, 74)) ||
        flights.some(f => a < f.end + 59 && b > f.start - 33) ||
        extended && (gaps.some(g => overlaps(a, b, g, 330)) ||
          tunnels.some(t => overlaps(a, b, t, 64)))) continue
    let score = rand() * 1.2 - Math.abs(bend[a + 12]) * .68
    if (repeated(a, gaps)) score -= 1.3
    if (overlaps(a, b, storm, 37)) score -= 1.42
    // Favour a visible downhill landing. Easier courses give a
    // straighter run-out, expert courses can lead into the next turn.
    if (extended || difficulty === 1)
      score += (height[a] - height[b]) * .14 - Math.abs(bend[b]) * (6 - difficulty) * .28
    // Both lists advance in road order, skipping rows on earlier laps.
    while (next < objects.length && objects[next].d < a - takeoffRoom) next++
    for (let j = next; j < objects.length && objects[j].d <= b + landingRoom; j++) {
      const type = objects[j].type
      score -= type === 'ramp' ? .23 : type === 'box' ? 2 : 10
    }
    candidates.push({ start: a, end: b, score })
  }
  candidates.sort((a, b) => b.score - a.score)
  size ??= 99 + 15 * Math.floor(rand() * 5)
  let best = -Infinity, gap, pass
  for (let a = low; a + size < high; a += 9) {
    const b = a + size
    if (roads.some(f => overlaps(a, b, f, 61)) ||
        extended && (tunnels.some(t => overlaps(a, b, t, 330)) ||
          gaps.some(g => overlaps(a, b, g, 64)))) continue
    let score = rand() * .97 + .65 * Math.abs(bend[a + 60]) - .5 * Math.abs(bend[b])
    if (repeated(a, tunnels)) score -= .98
    if (overlaps(a, b, storm, 20)) score -= 5
    if (flights.some(f => a < f.end + 20 && b > f.start - 40)) score -= 3
    if (roads.some(f => a < f.start && b > f.start - 125)) score -= 2
    if (overlaps(b, b + 55, storm, 10)) score -= 1
    // Choose the pair jointly. On short circuits the best standalone
    // jump can occupy the only viable location for a tunnel.
    for (const g of candidates) {
      if (score + g.score <= best) break
      if (overlaps(a, b, g, 64)) continue
      const joint = score + g.score - (a < g.start && b > g.start - 145 ? 2 : 0)
      if (joint > best) {
        best = joint
        gap = { start: g.start, end: g.end }
        pass = { start: a, end: b, variant }
      }
    }
  }
  if (!gap) return false
  gaps.push(gap)
  tunnels.push(pass)
  return true
}

export function passages(track) {
  const { seed, length, roadsByLap, weather, rings, objects, bend, scale, difficulty } = track
  const laps = roadsByLap.length, count = rings.length / 3
  const spans = shuffle(spansFor(scale, count), fromSeed(seed ^ 0x796bbc3e))
  const rand = fromSeed(seed ^ 0x9af6fa30)
  const designs = lapVariants(Math.min(count, spans.length), rand)
  const gaps = [], tunnels = []
  let row = 0, ring = 0
  for (let lap = 0; lap < laps; lap++) {
    const zero = lap * length
    const start = zero + 149, end = zero + length - 85
    const roads = roadsByLap[lap]
    const flights = []
    while (ring < rings.length && rings[ring].d < zero + length) {
      flights.push({ start: rings[ring].d, end: rings[ring + 2].d })
      ring += 3
    }
    while (row < objects.length && objects[row].d < start - takeoffRoom) row++
    const layout = { ...track, roads, flights, gaps, tunnels, zero, row, rand, storm: weather[lap] }
    const runs = stretches(roads, start, end, flights.length)
    const target = gaps.length + runs.length
    const place = (run, size) => pair(layout, run, spans[gaps.length % spans.length],
      designs[tunnels.length % designs.length], size)
    for (const run of runs) place(run)
    // Two flights can compete for a stretch. Try the shortest tunnel
    // anywhere on the lap, still respecting every approach clearance.
    while (gaps.length < target) {
      if (!place({ start, end }, 99)) break
    }
  }
  indexSections(gaps.sort(byStart), length)
  indexSections(tunnels.sort(byStart), length)
  const placed = approachRows(objects, gaps, bend, difficulty, count > laps || difficulty === 1)
  return { tunnels, gaps, placed }
}

export function tunnelAt(track,d,lead=0,tail=0) {
  return sectionAt(track.tunnels,track.length,d,lead,tail)
}
export function reserved(track,d,a=0,b=a){
  return junction(track,d,a,b)||tunnelAt(track,d,a+5,b+5)||gapAt(track,d,a+8+rampLength,b+8)
}
export function elevation(track,d){
  const { height } = track
  // Projected rows already fall on the surveyed metre grid.
  if (Number.isInteger(d) && d >= 0 && d < height.length) return height[d]
  const j = Math.floor(d), i = mod(j, height.length)
  return mix(height[i], height[(i + 1) % height.length], d - j)
}

// Entrance shadow, the deep interior, and the moving pool of daylight at
// the far portal are local to a camera. Adaptation after crossing runs on
// the driver's simulation clock so stopping never holds a white screen.
const open={shade:0,tunnel:0,exit:0}
export function lightAt(track,d,remaining){
  const t=tunnelAt(track,d,18,154)
  if(!t&& !remaining)return open
  const start=t?d-t.start:200, end=t?t.end-d:-200
  const tunnel=smooth(start/11)*smooth(end/17)
  const shade=smooth((start+18)/32)*smooth((end+7)/19)
  const recovery=remaining===undefined?smooth(1+end/128):smooth(remaining/adaptTicks)
  const exit=end>0?smooth((23-end)/23):recovery
  return {shade,tunnel,exit}
}
export function afterglow(track,p,previous){
  const t=tunnelAt(track,previous)
  if(t && p.d>=t.end)p.dazzle=adaptTicks
}
