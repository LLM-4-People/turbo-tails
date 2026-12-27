import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { createGame, step } from '../public/game.js'
import { restore, snapshot } from '../public/protocol.js'
import { predictRace } from '../public/prediction.js'
import { routes } from '../public/catalog.js'
import { decodeState } from '../public/wire.js'
import { hostGrid, raceClock } from './grid.js'

test('equal-size rooms reuse scratch rows without sharing delivered seats or clocks', async t => {
  const { advance } = raceClock(t)
  let seed = 149
  const { add } = await hostGrid(t, { seedSource: () => ++seed })
  const rooms = []
  for (const [format, track] of [['classic'], ['echo', 'paint'], ['heist', 'tiny']]) {
    const circuit = routes.findIndex(route => route.world === track)
    const host = await add({ type: 'host', options: { circuit, format } })
    await host.next('lobby')
    host.send({ type: 'start' })
    const start = await host.next('start')
    const mirror = createGame(start.seed, start.options, start.drivers, true)
    rooms.push({ host, mirror })
  }
  for (let i = 0; i < 76; i++) {
    advance(i % 2 ? 100 : 250)
    for (const { host, mirror } of rooms) {
      const state = await host.next('state')
      while (mirror.tick < state.tick) step(mirror, [])
      assert.deepEqual(state, snapshot(mirror))
    }
  }
  assert.ok(rooms.every(r => r.mirror.tick > 0))
})

test('transferring a live controller cannot acknowledge a new item press before it arrives', { timeout: 8000 }, async t => {
  const { advance } = raceClock(t)
  const { add } = await hostGrid(t, { seedSource: () => 23 })
  const options = { racers: 4, laps: 1, circuit: 0, power: 2, gear: 'turbo' }
  const host = await add({ type: 'host', options })
  const { code } = await host.next('lobby')
  const guest = await add({ type: 'join', code })
  const { ticket } = await guest.next('identity')
  await host.next('lobby', m => m.members.length === 2)
  host.send({ type: 'start' })
  const start = await guest.next('start')
  const world = createGame(start.seed, start.options, start.drivers, true)
  const { slot } = start
  const driver = world.players[slot]
  let before, seq = 0
  do {
    guest.send({ type: 'input', seq: ++seq, input: { gas: 1 } })
    advance()
    before = await guest.next('state')
    restore(world, before)
  } while (!driver.item && !world.done)
  assert.equal(driver.item, 1)
  assert.ok(before.ack[slot] > 1)

  // The prior transport can still be open when a fresh controller
  // receives its launch and starts a new input sequence at one.
  const replacement = await add({ type: 'resume', code, ticket, racing: false })
  assert.deepEqual(await replacement.next('start'), start)
  const race = predictRace(world, slot, { capture() {} })
  const first = await replacement.next('state')
  race.sync(first, true)
  const input = { gas: 1, use: true }
  const press = race.sent(input)
  race.advance(input)
  assert.equal(driver.item, 0)

  // Delay the first press until an intervening snapshot has arrived.
  advance(100)
  const pending = await replacement.next('state')
  race.sync(pending)
  assert.equal(driver.item, 0)
  assert.equal(first.ack[slot], 0)
  assert.equal(pending.ack[slot], 0)
  replacement.send({ type: 'input', seq: press, input })
  let accepted
  do {
    advance(100)
    accepted = await replacement.next('state')
    race.sync(accepted)
  } while (accepted.ack?.[slot] !== press && !accepted.done)
  assert.equal(accepted.ack[slot], press)
  assert.ok(!driver.item && driver.boost)
})

for (const format of ['classic', 'heist'])
test(`skipped, transferred and older peers recover on complete ${format} frames`, async t => {
  const { advance } = raceClock(t)
  const skipUpdateBytes = 4096
  const { add } = await hostGrid(t, { skipUpdateBytes })
  const host = await add({ type: 'host', options: { format } })
  const { code } = await host.next('lobby')
  let peer = await add({ type: 'join', code })
  const { id, ticket } = await peer.next('identity')
  await host.next('lobby', m => m.members.length === 2)
  let raw
  host.ws.on('message', (data, binary) => { if (binary) raw = data })
  host.send({ type: 'start' })
  await host.next('start')

  async function broadcast() {
    advance()
    const current = await host.next('state')
    assert.deepEqual(await peer.next('state'), current)
    return current
  }
  let base
  do base = await broadcast()
  while (base.tick <= 0)
  const update = await broadcast()
  assert.throws(() => decodeState(raw), /Missing prior/)
  assert.throws(() => decodeState(raw, update), /Out-of-order/)
  assert.deepEqual(decodeState(raw, base), update)
  if (format === 'heist')
    assert.throws(() => decodeState(raw, { ...base, mode: undefined }), /Invalid vector base/)

  // Apply pressure only to the server endpoint that owns the guest's ID.
  const proto = WebSocket.prototype
  const original = Object.getOwnPropertyDescriptor(proto, 'bufferedAmount')
  Object.defineProperty(proto, 'bufferedAmount', {
    get() { return this.id === id ? skipUpdateBytes : original.get.call(this) },
  })
  try {
    advance()
    const skipped = await host.next('state')
    assert.deepEqual(decodeState(raw, update), skipped)
  } finally {
    Object.defineProperty(proto, 'bufferedAmount', original)
  }
  const key = await broadcast()
  assert.deepEqual(decodeState(raw), key)
  const latest = await broadcast()
  assert.deepEqual(decodeState(raw, key), latest)

  peer = await add({ type: 'resume', code, ticket, racing: true })
  const newSeat = await peer.next('identity')
  assert.deepEqual(await peer.next('state'), latest)
  const resumed = await broadcast()
  assert.deepEqual(decodeState(raw), resumed)
  const linked = await broadcast()
  assert.deepEqual(decodeState(raw, resumed), linked)

  peer = await add({ type: 'resume', code, ticket: newSeat.ticket, racing: true, linked: false })
  assert.deepEqual(await peer.next('state'), linked)
  for (let i = 0; i < 3; i++) {
    const current = await broadcast()
    assert.deepEqual(decodeState(raw), current)
  }
})
