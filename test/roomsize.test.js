import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { hostGrid, raceClock } from './grid.js'
import { minRacers, maxRacers } from '../public/track.js'
import { canStart } from '../public/paddock.js'
import { createGame, standings } from '../public/game.js'
import { pointsFor, prepareCup } from '../public/cup.js'
import { restore } from '../public/protocol.js'

const timeout = 15000

async function startGrid(seats, revision = 0) {
  const [host] = seats
  host.send({ type: 'start', revision })
  const starts = await Promise.all(seats.map((s) => s.next('start')))
  assert.deepEqual(starts.map((s) => s.slot), [...seats.keys()])
  return starts
}

function clientRace(start) {
  const game = createGame(start.seed, start.options, start.drivers, true)
  prepareCup(start.cup, game)
  return game
}

test('a host alone can launch every grid size and race the remaining computers', { timeout }, async (t) => {
  const { add } = await hostGrid(t)
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    const host = await add({ type: 'host', options: { racers } })
    const room = await host.next('lobby')
    assert.equal(room.options.racers, racers)
    assert.equal(canStart(room), true)
    host.send({ type: 'start' })
    const start = await host.next('start')
    assert.equal(start.slot, 0)
    assert.equal(start.drivers.length, 1)
    const game = clientRace(start)
    host.send({ type: 'input', seq: 1, input: { gas: 1 } })
    const state = await host.next('state', (m) => m.ack?.[0] === 1)
    assert.equal(state.ack.length, racers)
    assert.equal(state.cars.length, racers)
    restore(game, state)
    assert.equal(game.players.length, racers)
    assert.ok(game.players.every((p) => p.bot === (p.id !== start.slot)))
    host.ws.close()
  }
})

test('a public room can expand and shrink without ejecting people or accepting stale readiness', { timeout }, async (t) => {
  const { add } = await hostGrid(t)
  const host = await add({ type: 'host', public: true, options: { racers: minRacers } })
  const { code, options } = await host.next('lobby')
  const seats = [host]
  while (seats.length < minRacers) {
    const guest = await add({ type: 'join', code, options: { racers: maxRacers } })
    await guest.next('lobby')
    seats.push(guest)
  }
  const watch = await add({ type: 'watch' })
  assert.deepEqual((await watch.next('rooms')).list, [])
  const denied = await add({ type: 'join', code })
  assert.equal((await denied.next('error')).error, 'Salon complet')

  host.send({ type: 'setup', options: { ...options, racers: maxRacers } })
  const larger = await host.next('lobby', (m) => m.revision === 1)
  assert.equal(canStart(larger), false)
  const open = await watch.next('rooms', (m) => m.list.length)
  assert.equal(open.list[0].options.racers, maxRacers)
  assert.equal(open.list[0].skins.length, minRacers)
  denied.send({ type: 'join', code })
  const joined = await denied.next('lobby')
  seats.push(denied)

  // A join can land while an old rules editor is still open on the host.
  host.send({ type: 'setup', options })
  const smaller = await host.next('lobby', (m) => m.revision === 2)
  assert.equal(smaller.options.racers, seats.length)
  assert.deepEqual(smaller.members.map((p) => p.id), joined.members.map((p) => p.id))
  assert.equal(canStart(smaller), false)
  assert.deepEqual((await watch.next('rooms', (m) => !m.list.length)).list, [])
  for (const guest of seats.slice(1)) guest.send({ type: 'ready', value: true, revision: 1 })
  host.send({ type: 'start', revision: smaller.revision })
  host.send({ type: 'setup', options: { circuit: smaller.options.circuit } })
  const waiting = await host.next('lobby', (m) => m.revision === smaller.revision)
  assert.equal(waiting.options.racers, seats.length)
  assert.equal(canStart(waiting), false)
  for (const guest of seats.slice(1)) guest.send({ type: 'ready', value: true, revision: waiting.revision })
  await host.next('lobby', (m) => m.revision === waiting.revision && canStart(m))
  const starts = await startGrid(seats, waiting.revision)
  assert.ok(starts.every((s) => s.options.racers === seats.length))
})

test('twelve human seats can start together and reclaim the last position from a computer', { timeout }, async (t) => {
  const { add } = await hostGrid(t)
  const profiles = Array.from({ length: maxRacers }, (_, skin) => ({
    skin, car: maxRacers - 1 - skin, name: 'Pilot ' + skin,
  }))
  const host = await add({ type: 'host', profile: profiles[0], options: { racers: maxRacers, laps: 5 } })
  const { code } = await host.next('lobby')
  const seats = [host]
  while (seats.length < maxRacers) {
    const guest = await add({ type: 'join', code, profile: profiles[seats.length] })
    await guest.next('lobby')
    seats.push(guest)
  }
  const extra = await add({ type: 'join', code })
  assert.equal((await extra.next('error')).error, 'Salon complet')
  const tail = seats.at(-1)
  const { ticket } = await tail.next('identity')
  const starts = await startGrid(seats)
  const last = starts.at(-1)
  for (const start of starts) assert.deepEqual(start.drivers, profiles)
  const game = clientRace(last)
  assert.equal(game.laps, 5)
  assert.equal(game.players.length, maxRacers)
  host.send({ type: 'input', seq: 12, input: { gas: 1 } })
  tail.send({ type: 'input', seq: 31, input: { gas: 1, steer: -0.5 } })
  restore(game, await host.next('state', (m) => m.ack?.[last.slot] === 31 && m.ack[0] === 12))
  assert.ok(game.players.every((p) => !p.bot))
  tail.ws.terminate()
  const takeover = await host.next('state', (m) => {
    restore(game, m)
    return game.players[last.slot].bot
  })
  assert.equal(takeover.ack[last.slot], 0)
  assert.equal(takeover.ack[0], 12)
  const resumed = await add({ type: 'resume', code, ticket, racing: false })
  assert.deepEqual(await resumed.next('start'), last)
  const key = await resumed.next('state')
  assert.deepEqual(key.ack, takeover.ack)
  restore(game, key)
  assert.ok(game.players.every((p) => !p.bot))
  assert.deepEqual(game.players.map(({ name, skin, car }) => ({ name, skin, car })), profiles)
})

test('twelve-seat cups keep the original grid and points when a single guest becomes host', { timeout }, async (t) => {
  const { finish } = raceClock(t)
  const { add } = await hostGrid(t)
  const options = { racers: maxRacers, laps: 1, power: 2, playlist: [0, 1] }
  const host = await add({ type: 'host', options })
  const { code } = await host.next('lobby')
  const guest = await add({ type: 'join', code, profile: { skin: 9, car: 11 } })
  await host.next('lobby', (m) => m.members.length === 2)
  host.send({ type: 'start' })
  const first = await guest.next('start')
  assert.deepEqual(first.drivers[first.slot], { name: 'Érable', skin: 9, car: 11 })
  assert.equal(first.cup.grid.length, maxRacers)
  assert.equal(first.cup.grid.filter((p) => p.bot).length, maxRacers - 2)
  const closed = once(host.ws, 'close')
  host.ws.close()
  await closed
  const state = await finish(guest)
  const lobby = await guest.next('lobby', (m) => m.cup?.played === 1)
  assert.equal(lobby.members[0].slot, first.slot)
  const order = state.cup.results[0]
  assert.equal(order.length, maxRacers)
  assert.equal(lobby.members[0].points, pointsFor(maxRacers)[order.indexOf(first.slot)])
  assert.equal(canStart(lobby), true)
  guest.send({ type: 'setup', options: { racers: minRacers } })
  guest.send({ type: 'start' })
  const second = await guest.next('start')
  assert.equal(second.slot, first.slot)
  assert.equal(second.options.racers, maxRacers)
  const game = clientRace(second)
  const profile = ({ name, skin, car }) => ({ name, skin, car })
  assert.deepEqual(game.players.map(profile), first.cup.grid.map(profile))
  assert.ok(game.players.every((p) => p.bot === (p.id !== first.slot)))
})

test('single-round points count places on the configured grid', { timeout }, async (t) => {
  const { finish } = raceClock(t)
  const { add } = await hostGrid(t)
  const host = await add({ type: 'host', options: { racers: minRacers, circuit: 0, laps: 1, power: 2 } })
  await host.next('lobby')
  host.send({ type: 'start' })
  const game = clientRace(await host.next('start'))
  restore(game, await finish(host))
  const room = await host.next('lobby')
  assert.ok(game.players[0].finish)
  const place = standings(game).indexOf(game.players[0])
  assert.equal(room.members[0].points, minRacers - place)
})
