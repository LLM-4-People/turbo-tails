import assert from 'node:assert/strict'
import { hz } from '../public/track.js'
import { raceProtocol, createPacketReader } from '../public/wire.js'
import { createInputEncoder } from '../public/command.js'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { localServer } from '../scripts/local-server.js'
import { raceUrl } from '../public/network.js'

// Observe actual socket traffic. Consuming each matching packet once catches
// stale memberships and accidental broadcasts across private and open rooms.
export async function hostGrid(t, options) {
  const { server, host } = await localServer(options)
  const sockets = []
  t.after(async () => {
    // Let the authority cancel its timer IDs before a subsequent test can
    // reuse them under another simulated race clock.
    const closed = once(server, 'close')
    for (const ws of sockets) ws.terminate()
    server.close()
    await closed
  })
  async function add(first, handshake = {}) {
    const ws = new WebSocket(raceUrl(host), raceProtocol, handshake)
    sockets.push(ws)
    const encodeInput = createInputEncoder()
    const readPacket = createPacketReader()
    const queue = []
    ws.on('message', (data, binary) => {
      const packet = readPacket(data, binary)
      assert.equal(binary, packet.type === 'state' && !packet.done)
      queue.push(packet)
    })
    const send = (body) =>
      ws.send(body?.type === 'input' && body.seq ? encodeInput(body.seq, body.input) : JSON.stringify(body))
    async function next(type, select = () => true) {
      while (true) {
        const i = queue.findIndex((m) => m.type === type && select(m))
        if (i >= 0) return queue.splice(i, 1)[0]
        await once(ws, 'message')
      }
    }
    await once(ws, 'open')
    send({ linked: true, ...first })
    return { ws, next, send, queue }
  }
  return { host, add }
}

// Advance the real race through its normal ticker and socket protocol.
// Nothing in the room authority lets a client request a result or skip time.
export function raceClock(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  function advance(ms = 250) {
    now += ms
    t.mock.timers.tick(ms)
  }
  async function finish(driver, drop) {
    while (true) {
      driver.send({ type: 'input', input: { gas: 1 } })
      advance()
      const state = await driver.next('state')
      if (state.done) return state
      assert.equal(state.cup, undefined)
      // Interrupt a guest close to the last packet to exercise recovery
      // across the finish and the subsequent return to the lobby.
      if (drop && state.deadline && state.deadline - state.tick < hz * 4) {
        const closed = once(drop.ws, 'close')
        drop.ws.terminate()
        await closed
        drop = null
      }
    }
  }
  return { finish, advance }
}
