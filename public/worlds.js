import { mix, mixSeed, sectionAt, sectionsOnLap } from './math.js'
import { firstSite, worldBase } from './world-state.js'
import { atlas, paint, vinyl } from './play-craft.js'
import { tiny, garden, nested } from './play-house.js'
import { park, clock } from './play-park.js'
import { orbit, time, magnetic } from './play-space.js'

const worlds = Object.freeze({ atlas, paint, vinyl, tiny, garden, nested, park, clock, orbit, time, magnetic })

// Work in absolute race metres so even an approach across a lap boundary
// uses the next lap's road. Keep actual landings and pull-outs unobstructed.
function openRoad(track, lap) {
  const base = lap * track.length, end = base + track.length
  const reserved = [[end - 36, end]]
  const block = (list, approach, exit) => {
    for (const f of sectionsOnLap(list, track.length, lap))
      reserved.push([f.start - approach, f.end + exit])
  }
  block(track.forks, 36, 30)
  block(track.voyages, 30, 27)
  block(track.tunnels, 18, 30)
  block(track.gaps, 57, 27)
  block(track.perils, 18, 18)
  // The first ring starts a glide. Leave the whole flight path open,
  // including a fast kart's descent from the final ring.
  for (const gate of track.rings) {
    if (gate.d >= end) break
    if (gate.d >= base) reserved.push([gate.d - 24, gate.d + 54])
  }
  reserved.sort((a, b) => a[0] - b[0])
  const slots = []
  const items = track.objects
  let row = 0, lastRamp = -Infinity
  let begin = base + 96
  for (const [a, b] of reserved) {
    for (let d = Math.ceil(begin / 3) * 3; d <= a; d += 3) {
      while (row < items.length && items[row].d < d) {
        if (items[row].type === 'ramp') lastRamp = items[row].d
        row++
      }
      const room = Math.min(d - (items[row - 1]?.d ?? -Infinity), (items[row]?.d ?? Infinity) - d)
      if (room < 9) continue
      const crowded = d - lastRamp < 46 || room < 14
      const cost = (crowded ? 6400 : 0) + 500 * Math.abs(track.bend[d])
      slots.push({ d, approach: d - begin, clear: a - d, cost })
    }
    begin = Math.max(begin, b)
  }
  return slots
}

// Each row considers every safe position for one prop, retaining the least
// expensive valid prefix. This avoids greedy placement that can strand a
// late jump inside a fork or separate linked platforms by a whole tunnel.
function arrange(sites, slots, spacing, margin = 0, separationLimit = Infinity) {
  const n = slots.length
  // Only the previous row's costs matter. Keep the predecessor indices
  // for the final walk back through the selected positions.
  const runLimit = margin ? 75 : Infinity
  const path = new Uint16Array(n * sites.length)
  const costs = [new Float64Array(n), new Float64Array(n)]
  for (const s of sites) {
    const row = n * s.slot
    const price = costs[s.slot % 2], previous = costs[1 - s.slot % 2]
    const prior = sites[s.slot - 1]
    const separation = Math.max(spacing, Math.min(prior?.run ?? 0, separationLimit))
    const span = Math.max(0, s.span - margin)
    const clearRun = s.run ?? s.span
    const needed = s.run ? Math.min(s.run, runLimit) : span
    let best = 0, next = 0, bestCost = Infinity
    for (let i = 0; i < n; i++) {
      const { d, approach, clear, cost } = slots[i]
      if (approach < span || clear < needed) {
        price[i] = Infinity
        continue
      }
      if (!prior) bestCost = 0
      else if (s.follow) {
        // Paired cabins must move along one continuous stretch of road.
        bestCost = Infinity
        for (let j = i - 1; j >= 0; j--) {
          const gap = d - slots[j].d
          if (gap > s.follow + 12) break
          if (gap < s.follow - 5 || gap > slots[j].clear) continue
          const score = previous[j] + 2000 * (gap - s.follow) ** 2
          if (score < bestCost) {
            bestCost = score
            best = j
          }
        }
      } else {
        while (next < i && d - slots[next].d >= separation) {
          if (previous[next] < bestCost) {
            bestCost = previous[next]
            best = next
          }
          next++
        }
      }
      const shortfall = Math.max(0, clearRun - clear)
      price[i] = bestCost + (d - s.d) ** 2 + cost + 400 * shortfall ** 2
      path[row + i] = best
    }
  }
  const last = costs[(sites.length - 1) % 2]
  let index = -1
  for (let i = 0; i < n; i++)
    if (last[i] < (last[index] ?? Infinity)) index = i
  if (index < 0) return false
  for (let i = sites.length - 1; i >= 0; i--) {
    const position = slots[index]
    sites[i].d = position.d
    const next = sites[i + 1]
    sites[i].clear = next && !next.follow ? Math.min(position.clear, next.d - position.d) : position.clear
    index = path[n * i + index]
  }
  return true
}

export function buildWorld(track, seed, laps, options) {
  const world = worlds[track.world]
  const slots = track.siteCount = world.kinds.length
  const pitch = track.length / slots
  track.sites = []
  for (let lap = 0; lap < laps; lap++) {
    const sites = world.kinds.map((kind, slot) => {
      const id = lap * slots + slot
      const key = mixSeed(seed ^ Math.imul(slot + 1, 0x6216ace5) ^ track.circuit)
      const shift = mixSeed(key ^ lap) / 2 ** 32
      const d = lap * track.length + pitch * (slot + .33 + .34 * shift)
      const side = (key & 1 ? 1 : -1) * (options.direction === 'mirror' ? -1 : 1)
      const s = { id, kind, lap, slot, d, side, seed: key, x: .55 * side, radius: .29, span: 12 }
      world.configure?.(s, track, seed)
      return s
    })
    const available = openRoad(track, lap)
    // Tight laps can borrow the road buffer and shorten long rides.
    // The last pass also allows the next machine closer to the exit.
    if (!arrange(sites, available, 108) &&
        !arrange(sites, available, 69, 12) &&
        !arrange(sites, available, 36, 15, 75))
      throw Error('No space for ' + track.world + ' interactions on lap ' + lap)
    track.sites.push(...sites)
  }
  world.setup?.(track, seed, laps)
  for (const site of track.sites) Object.freeze(site)
  Object.freeze(track.sites)
}

function stateSize(w) {
  if (!w.track.world && w.format !== 'chaos') return 0
  return worldBase(w) + (worlds[w.track.world]?.size?.(w.track, w.racers) ?? 0)
}

export function startWorld(w) {
  const size = stateSize(w)
  if (size) {
    if (w.living?.length === size) w.living.fill(0)
    else w.living = Array(size).fill(0)
  }
  return w
}

export function packLiving(w) {
  return w.living?.some(Boolean) ? w.living.slice() : undefined
}

export function restoreLiving(w, values) {
  if (values === undefined) return startWorld(w)
  if (!Array.isArray(values) || !values.length || values.length !== stateSize(w)) throw new RangeError('Unexpected world state length')
  w.living = values.slice()
}

export function siteX(w, s) {
  return worlds[w.track.world]?.position?.(w, s) ?? s.x
}

export function siteRole(w, s) {
  const role = worlds[w.track.world].role(w, s)
  return role === 'danger' && w.perils === 'off' ? null : role
}

export function worldGrip(w, p) {
  return p.route ? 1 : worlds[w.track.world]?.grip?.(w, p) ?? 1
}

export function integrateWorld(w, move, signal) {
  worlds[w.track.world]?.drive?.(w, move, signal)
}

// Resolve a crossing exactly once, using the kart's swept path and the same
// animated target centre seen by the renderer and pilots on this tick.
export function crossWorld(w, move, from, signal, jump, hit) {
  const { p, previousX } = move
  const { sites, world } = w.track
  if (!sites || p.route || p.d <= from) return
  for (let i = firstSite(sites, from); i < sites.length; i++) {
    const s = sites[i]
    if (s.d > p.d) break
    if (s.d <= from || !siteRole(w, s)) continue
    const x = mix(previousX, p.x, (s.d - from) / (p.d - from))
    if (Math.abs(x - siteX(w, s)) <= s.radius)
      worlds[world].cross(w, move, s, x, signal, jump, hit)
  }
}

export function openView({ tunnels, forks, voyages, length }, d, lead) {
  return !sectionAt(tunnels, length, d, lead) && !sectionAt(forks, length, d, lead) && !sectionAt(voyages, length, d, lead)
}

// The pilot supplies its current weather-limited horizon. No lookahead at
// future positions or inaccessible targets behind a junction or tunnel.
export function visibleWorldTargets(w, p, range, visit) {
  const { sites } = w.track
  if (!sites || p.route || p.rescue || p.finish) return
  const end = p.d + range
  for (let i = firstSite(sites, p.d); i < sites.length; i++) {
    const s = sites[i]
    if (s.d > end) break
    if (s.d <= p.d) continue
    if (!openView(w.track, p.d, s.d - p.d)) break
    const role = siteRole(w, s)
    if (role) visit({ type: 'site', kind: s.kind, d: s.d, x: siteX(w, s), radius: s.radius, route: 0, role })
  }
}

export function tickWorld(w) {
  worlds[w.track.world]?.tick?.(w)
}
