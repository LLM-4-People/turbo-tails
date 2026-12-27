import { indexSections, mix, sectionAt, smooth } from './math.js'

// The same centres that place the moving props also place the scenery,
// chassis and collision transitions. A shuffled cable still fits its socket.
const rooms = {
  spoon: 'kitchen', orange: 'kitchen', jets: 'dishwasher', steps: 'stairs', domino: 'living', cat: 'living',
  leaf: 'leaves', hose: 'hose', pea: 'meadow', butterfly: 'meadow', mower: 'lawn',
  shrink: 'garage', spring: 'bench', circuit: 'circuit', plug: 'usb', aquarium: 'aquarium', drain: 'drain', grow: 'street',
}
const scales = { garage: .73, bench: .62, circuit: .54, usb: .54, aquarium: .65, drain: .73 }
const opening = { tiny: 'kitchen', garden: 'leaves', nested: 'street' }

export function stageHouse(track, seed, laps) {
  const sections = []
  const stride = track.sites.length / laps
  for (let lap = 0; lap < laps; lap++) {
    let start = lap * track.length
    let scale = 1
    for (let j = 0; j < stride; j++) {
      const id = lap * stride + j
      const { d, kind } = track.sites[id]
      const name = rooms[kind]
      if (!j && name !== opening[track.world]) {
        const end = (start + d) / 2
        sections.push({ start, end, name: opening[track.world], scale, from: scale })
        start = end
      }
      const end = j + 1 < stride ? (d + track.sites[id + 1].d) / 2 : (lap + 1) * track.length
      const from = scale
      scale = scales[name] ?? 1
      const reach = Math.min(56, d - start, end - d)
      sections.push({ start, end, name, from, scale, d, reach })
      start = end
    }
  }
  track.house = indexSections(sections, track.length)
}

export function housePhase(track, d) {
  return sectionAt(track.house, track.length, d)?.name ?? opening[track.world]
}

export function houseScale(track, d) {
  if (track?.world !== 'nested') return 1
  const s = sectionAt(track.house, track.length, d)
  if (!s || s.from === s.scale) return s?.scale ?? 1
  return mix(s.from, s.scale, smooth(.5 + (d - s.d) / (2 * s.reach)))
}
