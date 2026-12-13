import { rules, standings } from './game.js'
import { circuits, fromSeed, minRacers, maxRacers, racersFor } from './track.js'

export const cupLimit = 12

// One point per start, one for each driver beaten and a podium bonus.
// The same immutable scale is used by the host, results and pre-race menus.
const podium = [4, 2, 1]
const scales = Object.freeze(Array.from({ length: maxRacers - minRacers + 1 }, (_, index) => {
  const n = minRacers + index
  return Object.freeze(Array.from({ length: n }, (_, place) => n - place + (podium[place] || 0)))
}))
export function pointsFor(size) {
  return scales[racersFor({ racers: size }) - minRacers]
}

// Only the itinerary is part of a saved setup. The race authority creates
// the actual roster and results from scratch when the first race starts.
export function playlist(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > cupLimit) return
  for (const id of value) if (!Number.isInteger(id) || id < -1 || id >= circuits.length) return
  return value.slice()
}

export function cupRules(options) {
  const config = rules(options)
  const stages = playlist(options?.playlist)
  if (stages) {
    config.circuit = stages[0]
    config.playlist = stages
  }
  return config
}

export function createCup(options, seed) {
  const stages = playlist(options?.playlist)
  if (!stages) return null
  // An explicit repeat is intentional. Surprise slots avoid both neighbours
  // and favour circuits that have not appeared since the last shuffle.
  const random = fromSeed(seed ^ 0xb31de07a)
  const available = [...circuits.keys()]
  const used = new Set()
  for (const [i, id] of stages.entries()) {
    if (id === -1) {
      const pool = available.filter((c) => c !== stages[i - 1] && c !== stages[i + 1])
      const fresh = pool.filter((c) => !used.has(c))
      if (!fresh.length) used.clear()
      const draw = fresh.length ? fresh : pool
      stages[i] = draw[Math.floor(random() * draw.length)]
    }
    used.add(stages[i])
  }
  return { courses: stages, played: 0, grid: [], results: [] }
}

export const cupActive = (cup) => !!cup && cup.played < cup.courses.length

// On the opening grid, including a restart, draw the bots from the seed.
// Later rounds reuse the full roster so the prize draw stays in sync with
// the room. The original driver list still identifies the local controls.
export const stageGrid = (cup, drivers) => cup?.played ? cup.grid : drivers

export function prepareCup(cup, world) {
  if (!cupActive(cup)) return
  if (!cup.grid.length) {
    cup.grid = world.players.map(({ id, skin, car, name, bot, style }) => ({
      id,
      skin,
      car,
      name,
      bot,
      style,
    }))
  } else {
    for (const p of world.players) Object.assign(p, cup.grid[p.id])
  }
  world.cupRound = cup.played
  world.cupLength = cup.courses.length
}

// The simulation stops at the last human finish. As in a single race,
// remaining drivers are classified by actual distance at that instant.
export function scoreCup(cup, world) {
  if (!cupActive(cup) || !world.done || world.cupRound !== cup.played) return false
  if (world.track.circuit !== cup.courses[cup.played] || world.players.length !== cup.grid.length) return false
  cup.played = cup.results.push(standings(world).map((p) => p.id))
  return true
}

// Index of the first place count that separates two tied drivers.
// -1 means an identical record, decided by the most recent finish.
export function countback(a, b) {
  return a.places.findIndex((count, place) => count !== b.places[place])
}

export function cupStandings(cup, world) {
  const scale = pointsFor(cup.grid.length)
  const table = cup.grid.map((entry) => ({
    ...entry,
    points: 0,
    award: 0,
    last: 0,
    wins: 0,
    places: Array(cup.grid.length).fill(0),
    finish: world?.players[entry.id].finish ?? 0,
  }))
  for (const order of cup.results) {
    order.forEach((id, rank) => {
      const p = table[id]
      p.last = rank + 1
      p.award = scale[rank]
      p.points += p.award
      p.places[rank]++
      p.wins = p.places[0]
    })
  }
  return table.sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points
    const place = countback(a, b)
    return place < 0 ? a.last - b.last : b.places[place] - a.places[place]
  })
}
