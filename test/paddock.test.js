import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { hostGrid, raceClock } from './grid.js'
import { makeServer } from '../server.js'
import { gridSize, hz } from '../public/track.js'
import { ballot, canStart, roomCode, roomHost } from '../public/paddock.js'
import { closeCode, reconnectMs } from '../public/network.js'
import { createGame } from '../public/game.js'
import { restore } from '../public/protocol.js'
import { runtimeLimits } from '../scripts/runtime.js'

const timeout = 7000

test('public viewers receive each changed directory once, including mid-refresh joins', { timeout }, async (t) => {
  const { advance } = raceClock(t)
  const { directoryRefreshMs } = runtimeLimits()
  const { add } = await hostGrid(t)
  const host = await add({ type: 'host', public: true, options: { circuit: 0 } })
  const { code, options } = await host.next('lobby')
  const first = await add({ type: 'watch' })
  assert.deepEqual((await first.next('rooms')).list, [{ code, options, skins: [0] }])
  host.send({ type: 'ready', value: false })
  await host.next('lobby', (m) => !m.members[0].ready)
  advance(directoryRefreshMs)
  host.send({ type: 'setup', profile: { name: 'Lou', car: 2 } })
  await host.next('lobby', (m) => m.members[0].name === 'Lou')
  advance(directoryRefreshMs)
  host.send({ type: 'vote', circuit: 1 })
  await host.next('lobby', (m) => m.members[0].vote === 1)
  const second = await add({ type: 'watch' })
  const updated = await second.next('rooms')
  assert.equal(updated.list[0].options.circuit, 1)
  advance(directoryRefreshMs)
  assert.deepEqual(await first.next('rooms'), updated)
  host.send({ type: 'setup', profile: { skin: 3 } })
  await host.next('lobby', (m) => m.members[0].skin === 3)
  advance(directoryRefreshMs)
  for (const viewer of [first, second])
    assert.deepEqual((await viewer.next('rooms')).list[0].skins, [3])
})

test(
  'only advertised public grids appear while joinable, without names or seat credentials',
  { timeout },
  async (t) => {
    const { add } = await hostGrid(t)
    const hidden = await add({ type: 'host' })
    const privateLobby = await hidden.next('lobby')
    assert.equal(privateLobby.public, false)
    assert.equal(roomCode(privateLobby.code.toLowerCase()), privateLobby.code)
    const watcher = await add({ type: 'watch' })
    assert.deepEqual((await watcher.next('rooms')).list, [])
    const captain = await add({
      type: 'host',
      public: true,
      options: { circuit: 3 },
      profile: { name: 'PrivateName', skin: 5 },
    })
    const { code, options } = await captain.next('lobby')
    assert.equal(options.racers, gridSize)
    assert.deepEqual((await watcher.next('rooms')).list, [{ code, options, skins: [5] }])
    const seats = []
    for (let i = 1; i < gridSize; i++) {
      const seat = await add({ type: 'join', code: code.toLowerCase() })
      await seat.next('lobby')
      seats.push(seat)
    }
    // A slow join can span several directory refreshes. Consume them
    // in order so an old vacancy cannot be mistaken for a new one.
    while ((await watcher.next('rooms')).list.length) {}
    seats.pop().ws.close()
    const free = await watcher.next('rooms')
    assert.equal(free.list[0].skins.length, gridSize - 1)
    captain.send({ type: 'start' })
    await captain.next('start')
    assert.deepEqual((await watcher.next('rooms')).list, [])
    const late = await add({ type: 'join', code })
    assert.equal((await late.next('error')).error, 'Course en cours')
  }
)

test(
  'guest hold, vote, quick chat and host transfer keep server ownership of each seat',
  { timeout },
  async (t) => {
    const { add } = await hostGrid(t)
    const a = await add({ type: 'host', options: { circuit: 1, power: 2 } })
    const host = await a.next('identity')
    const { code } = await a.next('lobby')
    const b = await add({ type: 'join', code })
    const guest = await b.next('identity')
    const c = await add({ type: 'join', code })
    const lobby = await c.next('lobby')
    const third = lobby.members[2].id
    b.send({ type: 'remove', id: host.id })
    b.send({ type: 'start' })
    b.send({
      type: 'setup',
      options: { circuit: 0, power: 0 },
      profile: { name: '<Paris>', points: 5000 },
    })
    b.send({ type: 'ready', value: false, id: host.id })
    const pending = await a.next('lobby', (m) => m.members.length === 3 && !m.members[1].ready)
    assert.equal(canStart(pending), false)
    b.send({ type: 'setup', profile: { name: 'Paris II' }, ready: false })
    const edited = await a.next('lobby', (m) => m.members[1]?.name === 'Paris II')
    assert.equal(canStart(edited), false)
    assert.equal(pending.options.circuit, 1)
    assert.equal(pending.options.power, 2)
    assert.equal(pending.members[1].name, 'Paris')
    assert.equal(pending.members[1].points, 0)
    a.send({ type: 'start' })
    a.send({ type: 'react', index: 9 })
    a.send({ type: 'react', index: 1, id: third })
    a.send({ type: 'react', index: 3 })
    a.send({ type: 'vote', circuit: 2 })
    const response = await b.next('react')
    assert.deepEqual(response, { type: 'react', id: host.id, index: 1 })
    await b.next('lobby', (m) => m.members[0].vote === 2)
    assert.equal(
      b.queue.some((m) => m.type === 'start' || m.type === 'react'),
      false
    )
    c.send({ type: 'vote', circuit: 5 })
    c.send({ type: 'vote', circuit: 99 })
    b.send({ type: 'vote', circuit: 5 })
    const vote = await a.next('lobby', (m) => m.members[2]?.vote === 5 && m.members[1].vote === 5)
    assert.deepEqual(ballot(vote).leaders, [5])
    b.send({ type: 'vote', circuit: -1 })
    assert.deepEqual(
      ballot(await a.next('lobby', (m) => m.members[1]?.vote === -1 && m.members[2]?.vote === 5))
        .leaders,
      [2, 5]
    )
    a.ws.close()
    const migrated = await b.next('lobby', (m) => m.members[0].id === guest.id)
    assert.equal(canStart(migrated), true)
    b.send({ type: 'start' })
    const [one, two] = await Promise.all([b.next('start'), c.next('start')])
    assert.equal(one.options.circuit, 5)
    assert.deepEqual(one.options, two.options)
    assert.equal(one.seed, two.seed)
    assert.deepEqual([one.slot, two.slot], [0, 1])
  }
)

test(
  'a lost driver can reclaim only their own slot, once, while a bot keeps racing',
  { timeout },
  async (t) => {
    const { add } = await hostGrid(t)
    const a = await add({ type: 'host' })
    const { code } = await a.next('lobby')
    const b = await add({ type: 'join', code, profile: { skin: 3, name: 'Julie' } })
    const { ticket } = await b.next('identity')
    assert.ok(ticket.length >= 24)
    assert.equal(JSON.stringify(await b.next('lobby')).includes(ticket), false)
    a.send({ type: 'start' })
    const { seed, options, drivers, slot } = await b.next('start')
    const state = createGame(seed, options, drivers, true)
    b.send({ type: 'input', seq: 9, input: { gas: 1, drift: true } })
    b.send({ type: 'input', seq: 10, input: { gas: 1, drift: false } })
    const first = await a.next('state', (m) => m.ack?.[slot] === 10)
    assert.equal(first.ack[0], 0)
    b.ws.terminate()
    const takeover = await a.next('state', (m) => {
      restore(state, m)
      return state.players[slot].bot
    })
    assert.equal(takeover.ack[slot], 0)
    const stranger = await add({ type: 'resume', code, ticket: 'invalid' })
    assert.equal((await stranger.next('error')).error, 'Place indisponible')
    const replacement = await add({ type: 'resume', code, ticket, profile: { name: 'Spoof' } })
    const renewed = await replacement.next('identity')
    assert.notEqual(renewed.ticket, ticket)
    const resumed = await replacement.next('state')
    restore(state, resumed)
    assert.equal(state.players[slot].bot, false)
    assert.equal(state.players[slot].name, 'Julie')
    assert.equal(resumed.ack[slot], 0)
    const duplicate = await add({ type: 'resume', code, ticket })
    assert.equal((await duplicate.next('error')).error, 'Place indisponible')
    replacement.send({ type: 'input', seq: 11, input: { gas: 1 } })
    await a.next('state', (m) => m.ack?.[slot] === 11)
    // Hold the close notification so the old controller can still send
    // one last input after the new one has taken over the same kart.
    replacement.ws.pause()
    const closed = once(replacement.ws, 'close')
    const fresh = await add({ type: 'resume', code, ticket: renewed.ticket })
    const key = await fresh.next('state')
    assert.equal(key.ack[slot], 0)
    restore(state, key)
    assert.equal(state.players[slot].bot, false)
    fresh.send({ type: 'input', seq: 1, input: { gas: 1 } })
    const accepted = await fresh.next('state', (m) => m.ack?.[slot] === 1)
    assert.equal(replacement.ws.readyState, replacement.ws.OPEN)
    replacement.send({ type: 'input', seq: 99, input: { brake: true } })
    replacement.ws.resume()
    assert.equal((await closed)[0], closeCode.replaced)
    const held = await a.next('state', (m) => m.tick > accepted.tick)
    assert.equal(held.ack[slot], 1)
    fresh.send({ type: 'input', seq: 12, input: { gas: 1 } })
    restore(state, await a.next('state', (m) => m.ack?.[slot] === 12))
    assert.equal(state.players[slot].bot, false)
  }
)

async function waitingPair(t, options) {
  const { add } = await hostGrid(t)
  const a = await add({ type: 'host', options })
  const lobby = await a.next('lobby')
  const { code } = lobby
  const b = await add({ type: 'join', code })
  await b.next('lobby')
  return { a, b, add, code, lobby }
}

test('only the owner may remove a driver while a lobby seat is held', { timeout }, async (t) => {
  const { a, b, add, code } = await waitingPair(t, { circuit: 1 })
  const { ticket } = await a.next('identity')
  const c = await add({ type: 'join', code })
  const { id } = await c.next('identity')
  await a.next('lobby', (m) => m.members.length === 3)
  a.ws.terminate()
  const held = await b.next('lobby', (m) => m.recovering === 1)
  assert.equal(roomHost(held), undefined)
  b.send({ type: 'remove', id })
  b.send({ type: 'setup', options: { circuit: 0 } })
  b.send({ type: 'start' })
  b.send({ type: 'vote', circuit: 2 })
  const waiting = await c.next('lobby', (m) => m.members[0].vote === 2)
  assert.equal(waiting.options.circuit, 1)
  assert.equal(canStart(waiting), false)
  const back = await add({ type: 'resume', code, ticket, racing: false })
  const owner = await back.next('identity')
  assert.equal(roomHost(await back.next('lobby')).id, owner.id)
  b.ws.terminate()
  const guestLost = await back.next('lobby', (m) => m.recovering === 1)
  assert.equal(roomHost(guestLost).id, owner.id)
  const closed = once(c.ws, 'close')
  back.send({ type: 'remove', id })
  assert.equal((await closed)[0], closeCode.removed)
})

test('host succession waits for earlier seats only, regardless of disconnect order', { timeout }, async (t) => {
  const { advance } = raceClock(t)
  const { a, b, add, code } = await waitingPair(t)
  const { id } = await b.next('identity')
  const c = await add({ type: 'join', code })
  await a.next('lobby', (m) => m.members.length === 3)
  c.ws.terminate()
  await b.next('lobby', (m) => m.recovering === 1)
  advance(500)
  a.ws.terminate()
  const waiting = await b.next('lobby', (m) => m.recovering === 2)
  assert.equal(roomHost(waiting), undefined)
  advance(reconnectMs - 500)
  assert.equal(roomHost(await b.next('lobby', (m) => m.recovering === 1)), undefined)
  advance(500)
  const promoted = await b.next('lobby', (m) => !m.recovering && m.members.length === 1)
  assert.equal(roomHost(promoted).id, id)
  b.send({ type: 'start' })
  assert.equal((await b.next('start')).slot, 0)
})

test('a recovering vote stays in a draw until it expires and never counts twice', { timeout }, async (t) => {
  const { advance } = raceClock(t)
  const { a, b, add, code } = await waitingPair(t)
  const { ticket } = await b.next('identity')
  a.send({ type: 'vote', circuit: 1 })
  b.send({ type: 'vote', circuit: 2 })
  const draw = ballot(await a.next('lobby', (m) => ballot(m).leaders.length === 2))
  b.ws.terminate()
  const held = await a.next('lobby', (m) => m.recovering)
  assert.deepEqual(held.heldVotes, [2])
  assert.deepEqual(ballot(held), draw)
  const back = await add({ type: 'resume', code, ticket, racing: false })
  const restored = await back.next('lobby')
  assert.equal(restored.heldVotes, undefined)
  assert.deepEqual(ballot(restored), draw)
  back.ws.terminate()
  await a.next('lobby', (m) => m.recovering)
  advance(reconnectMs)
  const expired = await a.next('lobby', (m) => !m.recovering && m.members.length === 1 && m.members[0].vote === 1)
  assert.equal(expired.heldVotes, undefined)
  assert.equal(ballot(expired).circuit, 1)
  a.send({ type: 'start' })
  assert.equal((await a.next('start')).options.circuit, 1)
})

test('only a new ballot cancels in-flight votes, and old start or ready clicks cannot launch it', { timeout }, async (t) => {
  const { a, b, lobby } = await waitingPair(t, { circuit: 1, power: 0 })
  const { options, revision } = lobby
  a.send({ type: 'setup', options: { ...options, power: 2 } })
  const engine = await a.next('lobby', (m) => m.revision > revision)
  b.send({ type: 'vote', circuit: 2, revision })
  await a.next('lobby', (m) => m.members[1]?.vote === 2)
  a.send({ type: 'setup', options: { ...engine.options, circuit: 3 } })
  const reset = await a.next('lobby', (m) => m.revision > engine.revision)
  b.send({ type: 'vote', circuit: 4, revision: engine.revision })
  b.send({ type: 'ready', value: true, revision: engine.revision })
  b.send({ type: 'setup', profile: { name: 'Ada' } })
  const stale = await a.next('lobby', (m) => m.members[1]?.name === 'Ada')
  assert.equal(ballot(stale).circuit, 3)
  assert.equal(canStart(stale), false)
  b.send({ type: 'ready', value: true, revision: reset.revision })
  await a.next('lobby', (m) => m.revision === reset.revision && canStart(m))
  a.send({ type: 'start', revision: engine.revision })
  a.send({ type: 'vote', circuit: 5, revision: reset.revision })
  a.send({ type: 'start', revision: reset.revision })
  assert.equal((await b.next('start')).options.circuit, 5)
})

test('integer millisecond wakeups keep every fourth tick on time and cap stall recovery', { timeout }, async (t) => {
  const { advance } = raceClock(t)
  const { add } = await hostGrid(t)
  const host = await add({ type: 'host' })
  await host.next('lobby')
  host.send({ type: 'start' })
  const { seed, options, drivers } = await host.next('start')
  const initial = createGame(seed, options, drivers, true).tick
  let ms = 0
  for (let i = 1; i <= hz; i++) {
    while (ms < (i * 1000) / hz) {
      advance(1)
      ms++
    }
    if ((initial + i) % 4 === 0) assert.equal((await host.next('state')).tick, initial + i)
  }
  // A long pause produces one fresh snapshot and no backlog on the next wake.
  advance(1000)
  assert.equal((await host.next('state')).tick, initial + hz + hz / 4)
  advance(250)
  assert.equal((await host.next('state')).tick, initial + hz + hz / 2)
})

test('the last disconnected seat freezes its race and eventually frees the room', { timeout }, async (t) => {
  const { advance } = raceClock(t)
  const { add } = await hostGrid(t, { maxRooms: 1 })
  const host = await add({ type: 'host' })
  const { ticket } = await host.next('identity')
  const { code } = await host.next('lobby')
  host.send({ type: 'start' })
  await host.next('start')
  advance(100)
  const before = await host.next('state')
  async function disconnect(driver) {
    const closed = once(driver.ws, 'close')
    driver.ws.terminate()
    await closed
    const waiting = await add({ type: 'host' })
    assert.equal((await waiting.next('error')).error, 'Serveur complet')
    return waiting
  }
  await disconnect(host)
  advance(reconnectMs / 2)
  const resumed = await add({ type: 'resume', code, ticket })
  assert.equal((await resumed.next('state')).tick, before.tick)
  advance(100)
  assert.equal((await resumed.next('state')).tick, before.tick + hz / 10)
  const waiting = await disconnect(resumed)
  advance(reconnectMs + 1)
  waiting.send({ type: 'host' })
  assert.equal((await waiting.next('lobby')).members.length, 1)
})

test('a shared outage holds the live race until a ticket is redeemed', { timeout }, async (t) => {
  const { add } = await hostGrid(t)
  const a = await add({ type: 'host' })
  const { code } = await a.next('lobby')
  const b = await add({ type: 'join', code })
  const first = await a.next('identity')
  const second = await b.next('identity')
  a.send({ type: 'start' })
  const { seed, options, drivers } = await b.next('start')
  const game = createGame(seed, options, drivers, true)
  await b.next('state')
  const lost = Promise.all([once(a.ws, 'close'), once(b.ws, 'close')])
  a.ws.terminate()
  b.ws.terminate()
  await lost
  // Let the simulation ticker run several times with no active peers.
  await new Promise((resolve) => setTimeout(resolve, 180))
  const denied = await add({ type: 'join', code })
  assert.equal((await denied.next('error')).error, 'Course en cours')
  const guest = await add({ type: 'resume', code, ticket: second.ticket })
  restore(game, await guest.next('state'))
  assert.equal(game.players[0].bot, true)
  assert.equal(game.players[1].bot, false)
  const captain = await add({ type: 'resume', code, ticket: first.ticket })
  restore(game, await captain.next('state'))
  assert.equal(game.players[0].bot, false)
  assert.equal(game.players[1].bot, false)
  assert.equal(game.done, false)
})

test('only a direct local browser can receive invitation address hints', { timeout }, async (t) => {
  const inviteOrigin = 'http://192.168.1.9:3000'
  const { host, add } = await hostGrid(t, { inviteOrigin })
  const origin = 'http://' + host
  const local = await add({ type: 'host' }, { origin })
  assert.deepEqual((await local.next('identity')).links, [inviteOrigin])
  const { code } = await local.next('lobby')
  const join = { type: 'join', code }
  for (const options of [
    {},
    { origin, headers: { 'X-Forwarded-For': '127.0.0.1' } },
    { origin, headers: { Forwarded: 'host=localhost' } },
    { origin: 'https://play.example', headers: { Host: 'play.example' } },
  ]) {
    const remote = await add(join, options)
    assert.equal((await remote.next('identity')).links, undefined)
    assert.equal(JSON.stringify(await remote.next('lobby')).includes(inviteOrigin), false)
  }
  await assert.rejects(add(join, { origin: 'https://play.example' }), /401/)
  await assert.rejects(add(join, { origin: 'ftp://' + host }), /401/)
  assert.throws(() => makeServer({ inviteOrigin: 'file:///no' }), /INVITE_ORIGIN/)
})

test('only a substantive rules edit resets the whole grid, including late ready clicks', { timeout }, async (t) => {
  const { add } = await hostGrid(t)
  const a = await add({ type: 'host', options: { circuit: 0 } })
  let room = await a.next('lobby')
  const { code } = room
  const b = await add({ type: 'join', code })
  const c = await add({ type: 'join', code })
  await a.next('lobby', (m) => m.members.length === 3)
  b.send({ type: 'vote', circuit: 3 })
  await a.next('lobby', (m) => m.members[1]?.vote === 3)
  a.send({ type: 'setup', options: { circuit: 0, laps: 9, playlist: [0] }, profile: { name: 'Romy' } })
  const same = await a.next('lobby', (m) => m.members[0].name === 'Romy')
  assert.equal(same.revision, room.revision)
  assert.equal(canStart(same), true)
  for (const change of [{ laps: 1 }, { power: 2 }, { level: 2 }, { circuit: 3 }]) {
    a.send({ type: 'setup', options: { ...room.options, ...change } })
    const modified = await a.next('lobby', (m) => m.revision > room.revision)
    assert.equal(modified.members[0].name, 'Romy')
    assert.deepEqual(modified.members.slice(1).map((p) => p.ready), [false, false])
    assert.equal(modified.members[1].vote, change.circuit === 3 ? -1 : 3)
    // Both the explicit click and a profile edit from a stale screen
    // must leave these seats paused. A fresh profile choice still applies.
    b.send({ type: 'ready', value: true, revision: room.revision })
    c.send({ type: 'setup', profile: { name: 'Eva' + modified.revision }, ready: true, revision: room.revision })
    const edited = await a.next('lobby', (m) => m.members[2]?.name === 'Eva' + modified.revision)
    assert.equal(edited.members[2].ready, false)
    b.send({ type: 'setup', profile: { name: 'Lou' + modified.revision } })
    const stale = await a.next('lobby', (m) => m.members[1]?.name === 'Lou' + modified.revision)
    assert.equal(stale.members[1].ready, false)
    for (const seat of [b, c]) seat.send({ type: 'ready', value: true, revision: modified.revision })
    room = await a.next('lobby', (m) => m.revision === modified.revision && canStart(m))
  }
})

for (const playlist of [undefined, [2, 4]])
  test(`a ${playlist ? 'cup' : 'race'} survives a pre-grid outage and a lost first start`, { timeout }, async (t) => {
    const { add } = await hostGrid(t)
    // The last guest opens a socket first. The earliest seat stays host.
    const c = await add(null)
    const a = await add({ type: 'host', options: { playlist }, profile: { name: 'Cam' } })
    const host = await a.next('identity')
    const { code } = await a.next('lobby')
    const b = await add({ type: 'join', code, profile: { name: 'Pip' } })
    const guest = await b.next('identity')
    c.send({ type: 'join', code })
    const before = await c.next('lobby')
    assert.equal(canStart(before), true)
    a.ws.terminate()
    const held = await c.next('lobby', (m) => m.recovering === 1)
    assert.equal(canStart(held), false)
    const hostBack = await add({ type: 'resume', code, ticket: host.ticket, racing: false })
    const restored = await hostBack.next('lobby')
    assert.equal(canStart(restored), true)
    assert.deepEqual(restored.members.map((p) => p.name), before.members.map((p) => p.name))
    hostBack.send({ type: 'start' })
    const start = await hostBack.next('start')
    // The authority is running, but Pip's browser has not seen 'start'.
    b.ws.terminate()
    const game = createGame(start.seed, start.options, start.drivers, true)
    await hostBack.next('state', (m) => {
      restore(game, m)
      return game.players[1].bot
    })
    const pilot = await add({ type: 'resume', code, ticket: guest.ticket, racing: false })
    const recovered = await pilot.next('start')
    assert.deepEqual(recovered, { ...start, slot: 1 })
    restore(game, await pilot.next('state'))
    assert.equal(game.players[1].bot, false)
    assert.equal(game.players[1].name, 'Pip')
  })
