import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { decodeState } from '../public/wire.js'
import { hostGrid, raceClock } from './grid.js'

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
