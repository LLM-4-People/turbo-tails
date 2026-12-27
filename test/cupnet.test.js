import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hostGrid, raceClock } from './grid.js'
import { canStart } from '../public/paddock.js'
import { reconnectMs } from '../public/network.js'
import { cupActive, cupStandings, pointsFor, prepareCup } from '../public/cup.js'
import { createGame } from '../public/game.js'
import { circuits, gridSize } from '../public/track.js'
import { roomScreens } from '../public/rooms.js'

test(
  'a public cup carries all six drivers through a lost finish, host transfer and rematch',
  {
    timeout: 24000,
  },
  async (t) => {
    const { finish, advance } = raceClock(t)
    const { add } = await hostGrid(t)
    const options = { playlist: [1, -1], circuit: 3, laps: 1, power: 2 }
    const a = await add({ type: 'host', public: true, options, profile: { name: 'Lia' } })
    const { code } = await a.next('lobby')
    const b = await add({ type: 'join', code, profile: { name: 'Lou', skin: 1, car: 2 } })
    const { ticket } = await b.next('identity')
    const c = await add({ type: 'join', code, profile: { name: 'Liv', skin: 3 } })
    const third = await c.next('identity')
    const watcher = await add({ type: 'watch' })
    const advertised = (await watcher.next('rooms')).list
    assert.deepEqual(advertised[0].options.playlist, [1, -1])
    assert.equal(advertised[0].options.circuit, 1)
    await a.next('lobby', (m) => m.members.length === 3)
    b.send({ type: 'vote', circuit: 5 })
    b.send({ type: 'ready', value: false })
    const idle = await a.next('lobby', (m) => !m.members[1]?.ready && m.members.length === 3)
    assert.equal(idle.members[1].vote, -1)
    b.send({ type: 'ready', value: true })
    await a.next('lobby', (m) => m.members.length === 3 && canStart(m))
    a.send({ type: 'start' })
    const first = await a.next('start')
    assert.equal(first.cup.played, 0)
    assert.equal(first.options.circuit, 1)
    assert.notEqual(first.cup.courses[1], 1)
    assert.deepEqual((await c.next('start')).cup, first.cup)
    const result = await finish(a, b)
    const waiting = await a.next('lobby', (m) => m.cup && m.recovering === 1)
    assert.deepEqual(waiting.heldSlots, [1])
    assert.deepEqual(waiting.cup, result.cup)
    assert.equal(result.cup.played, 1)
    assert.equal(result.cup.results[0].length, gridSize)
    assert.equal(canStart(waiting), false)
    const late = await add({ type: 'join', code })
    assert.equal((await late.next('error')).error, 'Coupe en cours')
    assert.deepEqual((await (await add({ type: 'watch' })).next('rooms')).list, [])

    const guest = await add({ type: 'resume', code, ticket, racing: true })
    assert.deepEqual(await guest.next('state'), result)
    const lobby = await guest.next('lobby')
    assert.equal(lobby.members[1].slot, 1)
    assert.equal(lobby.members[1].points, pointsFor()[result.cup.results[0].indexOf(1)])
    assert.equal(lobby.members[1].ready, false)
    assert.equal(lobby.recovering, undefined)
    assert.equal(lobby.heldSlots, undefined)
    a.ws.close()
    await guest.next('lobby', (m) => m.members.length === 2 && m.members[0].slot === 1)
    guest.send({ type: 'setup', options: { circuit: 5 }, profile: { name: 'Changed' } })
    guest.send({ type: 'start' })
    guest.send({ type: 'react', index: 0 })
    await guest.next('react')
    assert.equal(
      guest.queue.some((m) => m.type === 'start'),
      false
    )
    c.send({ type: 'ready', value: true })
    const ready = await guest.next('lobby', canStart)
    assert.equal(ready.members[0].name, 'Lou')
    assert.deepEqual(ready.options.playlist, [1, -1])

    c.ws.terminate()
    const held = await guest.next('lobby', (m) => !!m.recovering)
    assert.deepEqual(held.heldSlots, [2])
    assert.equal(canStart(held), false)
    const back = await add({ type: 'resume', code, ticket: third.ticket, racing: false })
    const renewed = await back.next('identity')
    assert.equal(canStart(await back.next('lobby')), true)
    assert.equal(
      back.queue.some((m) => m.type === 'state'),
      false
    )
    guest.send({ type: 'start' })
    const second = await guest.next('start')
    assert.equal(second.slot, 1)
    assert.equal(second.options.circuit, first.cup.courses[1])
    assert.deepEqual(second.cup.results, result.cup.results)
    const world = createGame(second.seed, second.options, second.drivers, true)
    prepareCup(second.cup, world)
    assert.equal(world.players[0].bot, true)
    assert.equal(world.players[1].bot, false)
    assert.deepEqual(second.cup.grid.slice(1), first.cup.grid.slice(1))
    const replacement = await add({ type: 'resume', code, ticket: renewed.ticket, racing: false })
    const lastSeat = await replacement.next('identity')
    const takeover = await replacement.next('start')
    assert.equal(takeover.slot, 2)
    assert.deepEqual(takeover.cup, second.cup)
    assert.equal((await replacement.next('state')).done, false)
    const final = await finish(guest)
    const complete = await guest.next('lobby', (m) => m.cup?.played === 2)
    assert.equal(cupActive(complete.cup), false)
    assert.deepEqual(complete.cup, final.cup)
    assert.deepEqual(complete.cup.results[0], result.cup.results[0])
    const table = cupStandings(complete.cup)
    assert.equal(
      table.reduce((n, p) => n + p.points, 0),
      2 * pointsFor().reduce((n, p) => n + p)
    )
    for (const seat of complete.members)
      assert.equal(seat.points, table.find((p) => p.id === seat.slot).points)
    assert.equal((await (await add({ type: 'watch' })).next('rooms')).list[0].code, code)
    replacement.send({ type: 'ready', value: true })
    await guest.next('lobby', (m) => m.cup.played === 2 && canStart(m))
    // Changing the performance settings preserves this trophy and its
    // scores, but the rematch needs fresh consent.
    guest.send({ type: 'setup', options: { ...options, level: 2 } })
    const updated = await guest.next('lobby', (m) => m.options.level === 2)
    assert.deepEqual(updated.cup, complete.cup)
    assert.deepEqual(updated.members.map((p) => p.points), complete.members.map((p) => p.points))
    assert.equal(canStart(updated), false)
    replacement.send({ type: 'ready', value: true, revision: updated.revision })
    await guest.next('lobby', (m) => m.revision === updated.revision && canStart(m))
    guest.send({ type: 'start', revision: updated.revision })
    const rematch = await guest.next('start')
    assert.equal(rematch.slot, 0)
    assert.deepEqual(rematch.cup.results, [])
    assert.equal(rematch.cup.played, 0)
    assert.equal(rematch.cup.grid[0].name, 'Lou')
    assert.equal(rematch.options.circuit, 1)
    assert.equal(rematch.options.level, 2)
    await finish(guest, replacement)
    await guest.next('lobby', (m) => m.recovering)
    advance(reconnectMs + 1)
    const alone = await guest.next('lobby', (m) => m.members.length === 1 && !m.recovering)
    assert.equal(alone.heldSlots, undefined)
    assert.equal(canStart(alone), true)
    const expired = await add({ type: 'resume', code, ticket: lastSeat.ticket })
    assert.equal((await expired.next('error')).error, 'Place indisponible')
    guest.send({ type: 'start', revision: alone.revision })
    const last = await guest.next('start')
    assert.equal(last.cup.grid[1].bot, true)
    assert.equal(last.cup.played, 1)
  }
)

async function startPair(t) {
  const { add } = await hostGrid(t)
  const host = await add({ type: 'host', options: { laps: 1, power: 2 } })
  const { code } = await host.next('lobby')
  const guest = await add({ type: 'join', code })
  const { ticket } = await guest.next('identity')
  await host.next('lobby', canStart)
  host.send({ type: 'start' })
  await guest.next('start')
  return { add, host, guest, code, ticket }
}

test('a single race recovers its finish packet and expires unclaimed lobby places', { timeout: 10000 }, async (t) => {
  const { finish, advance } = raceClock(t)
  const { add, host, guest, code, ticket } = await startPair(t)
  const final = await finish(host, guest)
  const waiting = await host.next('lobby', (m) => m.recovering === 1)
  assert.equal(waiting.heldSlots, undefined)
  const recovered = await add({ type: 'resume', code, ticket, racing: true })
  const replacement = await recovered.next('identity')
  assert.deepEqual(await recovered.next('state'), final)
  const rematch = await recovered.next('lobby')
  assert.equal(rematch.round, 2)
  assert.equal(rematch.members[1].ready, false)
  await host.next('lobby', (m) => m.round === 2 && !m.recovering)
  recovered.ws.terminate()
  await host.next('lobby', (m) => m.recovering === 1)
  advance(reconnectMs + 1)
  await host.next('lobby', (m) => !m.recovering && m.members.length === 1)
  const expired = await add({ type: 'resume', code, ticket: replacement.ticket })
  assert.equal((await expired.next('error')).error, 'Place indisponible')
})

test('a new itinerary and another active room preserve the last finish for a stalled guest', { timeout: 10000 }, async (t) => {
  const { finish, advance } = raceClock(t)
  const { add, host, code, ticket } = await startPair(t)
  const final = await finish(host)
  await host.next('lobby', (m) => m.round === 2)
  host.send({ type: 'setup', options: { playlist: [0, 2] } })
  await host.next('lobby', (m) => m.options.playlist)
  const other = await add({ type: 'host' })
  await other.next('lobby')
  other.send({ type: 'start' })
  await other.next('start')
  advance()
  assert.equal((await other.next('state')).done, false)
  const late = await add({ type: 'resume', code, ticket, racing: true })
  assert.deepEqual(await late.next('state'), final)
  const lobby = await late.next('lobby')
  assert.deepEqual(lobby.options.playlist, [0, 2])
  assert.equal(canStart(lobby), false)
  assert.equal(lobby.members[1].points, 0)
})

test('a host opts into a locked itinerary explicitly and can return to a single ballot', async (t) => {
  const { add } = await hostGrid(t)
  const captain = await add({ type: 'host', options: { playlist: [0] } })
  const { code, options } = await captain.next('lobby')
  assert.equal(options.playlist, undefined)
  const guest = await add({ type: 'join', code })
  guest.send({ type: 'vote', circuit: 1 })
  await captain.next('lobby', (m) => m.members[1]?.vote === 1)
  captain.send({ type: 'setup', options: { playlist: [4, 0, 3] } })
  const next = await captain.next('lobby', (m) => m.options.playlist)
  assert.equal(next.options.circuit, 4)
  assert.equal(next.members[1].vote, -1)
  assert.equal(canStart(next), false)
  captain.send({ type: 'setup', options: { circuit: 0 } })
  const reset = await captain.next(
    'lobby',
    (m) =>
      m.options.circuit === 0 && !m.options.playlist && !m.members[1]?.ready && m.members.length === 2
  )
  assert.equal(reset.round, 1)
  assert.equal(reset.cup, undefined)
  guest.send({ type: 'vote', circuit: 1, revision: 0 })
  guest.send({ type: 'ready', value: true, revision: reset.revision })
  const resumed = await captain.next('lobby', (m) => m.revision === reset.revision && canStart(m))
  assert.equal(resumed.members[1].vote, -1)
  guest.send({ type: 'vote', circuit: 2, revision: reset.revision })
  await captain.next('lobby', (m) => canStart(m) && m.members[1]?.vote === 2)
  captain.send({ type: 'start', revision: reset.revision })
  const single = await captain.next('start')
  assert.equal(single.options.circuit, 2)
  assert.equal(single.cup, undefined)
})

test('the paddock switches from ballots to a fixed itinerary, standings and cup winner', () => {
  const button = (go, label) => '<button data-go="' + go + '">' + label + '</button>'
  const screens = roomScreens({
    icon: () => '',
    button,
    action: button,
    avatar: () => '',
    course: ({ circuit }) => circuits[circuit],
    details: ({ power }) => 'Moteur ' + power,
  })
  const options = { circuit: 0, playlist: [0, 1] }
  const game = createGame(8, options, [{ name: 'Lea' }, { name: 'Lou' }])
  const cup = { courses: options.playlist, played: 0, results: [], grid: [] }
  prepareCup(cup, game)
  const room = {
    options,
    round: 1,
    code: 'CUP99',
    members: cup.grid.slice(0, 2).map((p, slot) => ({ ...p, slot, ready: true, points: 0 })),
  }
  function render(panel = 'vote', confirmRules = false) {
    return screens.lobby({ room, me: confirmRules ? 1 : 0, panel, controls: '', links: [], confirmRules })
  }
  assert.match(screens.listing([{ ...room, skins: [1] }]), /Coupe · 2 courses/)
  assert.match(render(), /Programme de la coupe/)
  assert.doesNotMatch(render(), /data-go="vote-/)
  assert.match(render(), /data-go="edit"/)
  room.cup = cup
  cup.results.push([...cup.grid.keys()])
  cup.played = 1
  room.round++
  const board = render()
  assert.match(board, /Classement général/)
  assert.match(board, /1 pt<\/strong>/)
  assert.doesNotMatch(board, /1 pts/)
  assert.match(board, /Lou<\/b><small>Pilote · \+7/)
  const guest = room.members.pop()
  assert.match(render(), /Lou<\/b><small>IA · \+7/)
  room.members.push(guest)
  assert.match(render(), /Lou<\/b><small>Pilote · \+7/)
  assert.match(board, /Suivante/)
  assert.match(board, /Coupe · 2 \/ 2/)
  assert.ok(board.includes(circuits[1]))
  assert.doesNotMatch(board, /data-go="(panel-invite|edit|vote-)/)
  assert.match(render('tour'), /aria-current="step"><b>02/)
  cup.results.push([...cup.grid.keys()])
  cup.played = 2
  room.round++
  options.power = 2
  const result = render()
  assert.match(result, /Classement final/)
  assert.match(result, /Programme de la coupe/)
  assert.match(result, /Moteur 2/)
  assert.match(render('vote', true), /Règles modifiées/)
  assert.match(result, /Vainqueur de la coupe<\/small>\s*<b>Lea<\/b>/)
  assert.match(result, /Rejouer/)
  assert.match(result, /data-go="panel-invite"/)
  delete room.cup
  delete options.playlist
  assert.match(render(), /data-go="vote-0"/)
})
