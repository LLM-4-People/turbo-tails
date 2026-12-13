import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  countback,
  createCup,
  cupActive,
  cupLimit,
  cupRules,
  cupStandings,
  playlist,
  pointsFor,
  prepareCup,
  scoreCup,
  stageGrid,
} from '../public/cup.js'
import { createGame, rules, standings, step, idle } from '../public/game.js'
import { circuits, gridSize, hz, maxRacers, minRacers } from '../public/track.js'
import { pointsTable } from '../public/playlist.js'
import { snapshot, restore } from '../public/protocol.js'

const transport = (state) => JSON.parse(JSON.stringify(state))
const drivers = [
  { name: 'Alex', skin: 1, car: 7 },
  { name: 'Alex', skin: 1, car: 2 },
]
function stage(cup, seed, seats = 2, racers = cup.grid.length || gridSize) {
  const options = { circuit: cup.courses[cup.played], laps: 1, racers }
  const world = createGame(seed, options, stageGrid(cup, drivers.slice(0, seats)))
  prepareCup(cup, world)
  return world
}
function finish(cup, order) {
  const world = stage(cup, 123 + cup.played, 2, order.length)
  order.forEach((id, i) => (world.players[id].finish = 1000 + i / 10000))
  world.done = true
  assert.ok(scoreCup(cup, world))
  return world
}

test('single race rules survive absent or invalid playlists and ignore injected series results', () => {
  const base = { circuit: 1, laps: 2, level: 0, power: 1 }
  for (const list of [
    null,
    '12',
    [],
    [1],
    [0, -2],
    [0, circuits.length],
    [0, 0.5],
    [1, '2'],
    [0, , 1],
    Array(cupLimit + 1).fill(-1),
  ]) {
    const setup = { ...base, playlist: list }
    assert.equal(playlist(list), undefined)
    assert.deepEqual(cupRules(setup), rules(base))
    assert.equal(createCup(setup, 1), null)
  }
  const choices = [3, 3, 4]
  const saved = cupRules({ ...base, playlist: choices, grid: drivers, played: 1, results: [[4, 1]] })
  assert.deepEqual(saved, { ...base, circuit: 3, playlist: choices, racers: gridSize })
  choices.reverse()
  const cup = createCup(saved, 54)
  saved.playlist.pop()
  assert.deepEqual(cup, { courses: [3, 3, 4], played: 0, grid: [], results: [] })
})

test('every grid shows the same per-place points as it awards, including the last CPU', () => {
  assert.deepEqual(pointsFor(), [10, 7, 5, 3, 2, 1])
  assert.deepEqual(pointsFor(4), [8, 5, 3, 1])
  assert.deepEqual(pointsFor(12), [16, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1])
  for (const size of [null, undefined, 3, '8', 8.5, 13, Infinity]) {
    assert.equal(pointsFor(size), pointsFor())
  }
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    const scale = pointsFor(racers)
    assert.ok(Object.isFrozen(scale))
    assert.equal(scale.length, racers)
    assert.ok(scale.every((n, i) => n > 0 && (!i || n < scale[i - 1])))
    const shown = [...pointsTable(racers).matchAll(/<td>(\d+)<\/td>/g)].map((match) => Number(match[1]))
    assert.deepEqual(shown, scale)
    const config = cupRules({ playlist: [1, 2], racers })
    assert.equal(config.racers, racers)
    let cup = createCup(config, 57)
    const ids = [...scale.keys()]
    finish(cup, ids)
    assert.equal(cup.grid.length, racers)
    assert.equal(cup.grid.filter((p) => p.bot).length, racers - drivers.length)
    cup = transport(cup)
    cup.grid[1].bot = true
    const second = finish(cup, ids)
    assert.equal(second.players[1].bot, true)
    assert.equal(cupActive(cup), false)
    const table = cupStandings(transport(cup), second)
    assert.deepEqual(table.map((p) => p.id), ids)
    for (const [i, p] of table.entries()) {
      assert.equal(p.places.length, racers)
      assert.equal(p.places[i], 2)
      assert.equal(p.points, 2 * scale[i])
      assert.equal(p.award, scale[i])
    }
  }
})

test('large-grid ties count back through the final rows and then use the latest result', () => {
  const cup = createCup({ playlist: [0, 1] }, 200)
  const ids = Array.from({ length: maxRacers }, (_, i) => i)
  const tail = ids.slice(-3)
  finish(cup, ids)
  const last = finish(cup, ids.slice(0, -3).concat(tail.toReversed()))
  const [a, b, c] = cupStandings(cup, last).slice(-3)
  assert.equal(a.points, b.points)
  assert.equal(b.points, c.points)
  assert.equal(countback(a, b), -1)
  assert.equal(countback(b, c), ids.length - 3)
  assert.deepEqual([a.id, b.id, c.id], [tail[2], tail[0], tail[1]])
})

test('a partial grid cannot replace a cup stage on the original field', () => {
  const cup = createCup({ playlist: [0, 1] }, 201)
  const world = stage(cup, 201, 1, maxRacers)
  world.players.pop()
  world.done = true
  assert.equal(scoreCup(cup, world), false)
  assert.equal(cup.played, 0)
  assert.equal(cup.results.length, 0)
})

test('surprise stages vary by seed, avoid neighbours and visit every circuit per shuffle', () => {
  const setup = { playlist: Array(cupLimit).fill(-1) }
  const tours = new Set()
  for (let seed = 0; seed < 128; seed++) {
    const { courses } = createCup(setup, seed * 931241)
    assert.deepEqual(createCup(setup, seed * 931241).courses, courses)
    tours.add(courses.join(','))
    for (let i = 0; i < courses.length; i += circuits.length) {
      const draw = courses.slice(i, i + circuits.length)
      assert.equal(new Set(draw).size, draw.length)
    }
    for (const [i, id] of courses.entries()) {
      assert.ok(circuits[id])
      assert.notEqual(id, courses[i - 1])
    }
    const planned = createCup({ playlist: [0, -1, 1, -1, 0] }, seed).courses
    assert.ok(planned[1] > 1 && planned[3] > 1)
  }
  assert.ok(tours.size > 120)
  assert.ok(setup.playlist.every((id) => id === -1))
})

test('each course scores once, including two successive visits to the same circuit', () => {
  const cup = createCup({ playlist: [2, 2] }, 29)
  const first = stage(cup, 29)
  assert.equal(scoreCup(cup, first), false)
  first.done = true
  first.track.circuit = 8
  assert.equal(scoreCup(cup, first), false)
  first.track.circuit = 2
  assert.ok(scoreCup(cup, first))
  assert.equal(scoreCup(cup, first), false)
  assert.equal(cup.played, 1)
  const last = finish(cup, [1, 3, 0, 5, 2, 4])
  assert.equal(scoreCup(cup, last), false)
  assert.equal(cup.played, 2)
  assert.ok(!cupActive(cup))
})

test('solo and split cups match the room prize draw on restarts and later grids', () => {
  for (const seats of [1, 2]) {
    const cup = createCup({ playlist: [0, 10] }, 100)
    const first = stage(cup, 100, seats)
    assert.deepEqual(snapshot(stage(cup, first.seed, seats)), snapshot(first))
    first.done = true
    assert.ok(scoreCup(cup, first))
    const local = stage(cup, 2995897090, seats)
    const room = createGame(local.seed, { circuit: 10, laps: 1 }, transport(cup.grid))
    prepareCup(cup, room)
    assert.deepEqual(local.players, room.players)
    assert.equal(local.players.filter(p => !p.bot).length, seats)
    assert.equal(local.nextBall, room.nextBall)
    assert.deepEqual(snapshot(stage(cup, local.seed, seats)), snapshot(local))
  }
})

test('one roster survives twelve grids, a remote seat handover and duplicate names, with fresh vehicles each time', () => {
  let cup = createCup({ playlist: Array(cupLimit).fill(-1) }, 59)
  assert.equal(pointsFor().length, gridSize)
  let grid
  for (let i = 0; i < cupLimit; i++) {
    assert.ok(cupActive(cup))
    if (i === 3 || i === 7) cup.grid[1].bot = grid[1].bot = i === 3
    const w = stage(cup, 100 + i)
    grid ??= transport(cup.grid)
    assert.equal(w.cupRound, i)
    assert.equal(w.cupLength, cupLimit)
    assert.equal(grid.length, gridSize)
    for (const p of w.players) {
      for (const [field, value] of Object.entries(grid[p.id])) assert.equal(p[field], value)
      for (const field of ['finish', 'item', 'rescue', 'boost']) assert.equal(p[field], 0)
      Object.assign(p, { item: 1, rescue: 80, boost: 10, finish: 100 + p.id })
    }
    w.done = true
    assert.ok(scoreCup(cup, w))
    cup = transport(cup)
  }
  const ranks = cupStandings(cup)
  assert.deepEqual(
    ranks.map((p) => p.points),
    pointsFor().map((n) => n * cupLimit)
  )
  assert.deepEqual(
    ranks.map((p) => p.award),
    pointsFor()
  )
  assert.equal(ranks[0].wins, cupLimit)
  assert.equal(ranks[0].name, ranks[1].name)
  assert.notEqual(ranks[0].car, ranks[1].car)
  assert.ok(!cupActive(cup))
})

test('the cup champion wins on total, then countback by place, then latest race', () => {
  for (const countback of [true, false]) {
    const cup = createCup({ playlist: [0, 1] }, 123)
    finish(cup, [0, 1, 2, 3, 4, 5])
    const last = finish(cup, countback ? [5, 4, 1, 3, 0, 2] : [1, 0, 3, 2, 5, 4])
    const result = cupStandings(cup, last)
    assert.equal(result[0].points, result[1].points)
    assert.equal(result[0].id, countback ? 0 : 1)
    assert.equal(result[0].finish, last.players[result[0].id].finish)
    if (countback) {
      assert.equal(result[0].last, 5)
      assert.equal(result[4].points, result[5].points)
      assert.equal(result[4].id, 2)
    }
  }
})

test('solo and split finish lines classify unfinished racers by distance before packet rounding', () => {
  for (const seats of [1, 2]) {
    const cup = createCup({ playlist: [0, 4] }, 71)
    while (cupActive(cup)) {
      const w = stage(cup, 71 + cup.played, seats)
      const client = stage(transport(cup), w.seed, seats)
      w.tick = 30 * hz
      for (const p of w.players.slice(0, seats)) Object.assign(p, { d: w.end - 0.01, v: 45 })
      step(
        w,
        drivers.map(() => ({ ...idle, gas: 1 }))
      )
      assert.ok(w.done)
      assert.ok(w.players[0].finish > 0)
      w.players[4].d = 30.10001
      w.players[5].d = 30.10002
      const order = standings(w).map((p) => p.id)
      assert.ok(scoreCup(cup, w))
      restore(client, transport(snapshot(w)))
      assert.equal(client.players[4].d, client.players[5].d)
      assert.deepEqual(transport(cup).results.at(-1), order)
      assert.deepEqual(cupStandings(transport(cup), client), cupStandings(cup, w))
    }
  }
})
