export const mod = (x, n) => ((x % n) + n) % n
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
export const mix = (a, b, t) => a + (b - a) * t
export const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
export const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]]
export const sides = Object.freeze([-1, 1])
export const tau = 2 * Math.PI
export const fromSeed = (seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]

// Permute all 32 bits before a short seeded draw. The MurmurHash3 finalizer
// keeps adjacent keys from entering the generator in a tight cluster.
export function mixSeed(seed) {
  seed = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b)
  seed = Math.imul(seed ^ (seed >>> 13), 0xc2b2ae35)
  return (seed ^ (seed >>> 16)) >>> 0
}

export function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

// A short race can draw any of the original three styles. Longer grids
// unlock a fourth and fifth design before shuffling, one per lap.
export const lapVariants = (laps, rand) =>
  shuffle(Array.from({ length: Math.max(3, laps) }, (_, i) => i), rand)

// Return the first row that has not passed the boundary. Callers choose
// which endpoint counts and whether an exact tie remains visible.
export function partitionPoint(rows, point, passed, offset = 0) {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (passed(rows[mid], point, offset)) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Keep feature arrays in race order for placement, previews and replays.
// A bucket is no wider than the closest two exits, so a distance lookup
// needs at most one correction, even across the finish or an empty lap.
const index = Symbol('sections')
export function indexSections(list, length) {
  const sections = list.includes(null) || list.includes(undefined) ? list.filter(Boolean) : list
  if (!sections.length) return list
  const laps = []
  let width = length
  for (let i = 0; i < sections.length; i++) {
    const lap = Math.floor(sections[i].start / length)
    const range = laps[lap] ??= [i, i]
    range[1]++
    if (i) width = Math.min(width, sections[i].end - sections[i - 1].end)
  }
  if (width < 1) return list
  const slots = new Uint16Array(1 + Math.floor(sections.at(-1).end / width))
  for (let i = 0, j = 0; i < slots.length; i++) {
    if (j < sections.length && sections[j].end <= i * width) j++
    slots[i] = j
  }
  Object.defineProperty(list, index, { value: { width, slots, laps, sections }, configurable: true })
  return list
}

export function sectionsOnLap(list, length, lap) {
  if (!list) return []
  const table = list[index]
  if (!table) return list.filter(f => f && Math.floor(f.start / length) === lap)
  const range = table.laps[lap]
  return range ? table.sections.slice(range[0], range[1]) : []
}

export function sectionAt(list, length, d, lead = 0, tail = 0) {
  if (!list) return null
  const table = list[index]
  if (table) {
    const sections = table.sections
    let i = d < 0 ? 0 : table.slots[Math.floor(d / table.width)] ?? sections.length
    if (i < sections.length && d >= sections[i].end) i++
    const next = sections[i]
    if (next && next.start <= d + lead) return next
    if (tail && i && d < sections[i - 1].end + tail) return sections[i - 1]
    return null
  }
  // Story lessons and cloned worlds can supply plain or sparse arrays.
  let previous = null
  for (const f of list) {
    if (!f) continue
    if (d < f.end) return f.start <= d + lead ? f : previous
    if (d < f.end + tail) previous = f
  }
  return previous
}

// Browser frame timestamps wobble around a fixed step even on a 60 Hz
// display. Carry every fraction forward, but avoid a zero/two-step pair
// when a single step keeps us within one frame of wall time.
export function frameSteps(elapsed, due) {
  return Math.abs(elapsed-1)<.25 && Math.abs(due-1)<.78 ? 1 : Math.max(0,Math.round(due))
}

export function smooth(t){
  t=clamp(t,0,1)
  return t*t*(3-2*t)
}

export function colorMix(base, paint, k) {
  if (k === 1) return paint
  if (!k) return base
  return mix(base >> 16, paint >> 16, k) << 16 |
    mix(base >> 8 & 255, paint >> 8 & 255, k) << 8 | mix(base & 255, paint & 255, k)
}
