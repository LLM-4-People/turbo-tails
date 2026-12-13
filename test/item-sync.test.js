import { test } from 'node:test'
import { effects, itemRoad, stack } from './item-fixture.js'
import assert from 'node:assert/strict'
import { step } from '../public/game.js'
import { hz, items, minRacers } from '../public/track.js'
import { createInputEncoder, decodeInput } from '../public/command.js'
import { createStateEncoder, createPacketReader } from '../public/wire.js'
import { restore, snapshot } from '../public/protocol.js'
import { inputPeriodMs } from '../public/network.js'
import { runtimeLimits } from '../scripts/runtime.js'
import { predictRace } from '../public/prediction.js'
import { cameraRoll, replayAt, showLength } from '../public/replay.js'
import { gas, use } from './race-fixture.js'

// One nearby human in the wake, the other humans outside the blast and trap lanes.
const slot = 1
const { snapshotTicks } = runtimeLimits()
const inputTicks = Math.round(inputPeriodMs * hz / 1000)
const { track, ...grid } = itemRoad(736, minRacers)
grid.tick = 3 * hz
for (const p of grid.players) {
  p.d = grid.end - 68 - (p.id === slot ? 0 : p.id === 0 ? 9 : 38 + 10 * p.id)
  p.x = p.id < 2 ? 0 : p.id % 2 ? .75 : -.75
  p.v = 57
}
const fresh = () => ({ ...structuredClone(grid), track })

for (const [item, name] of items.entries()) {
  if (!item) continue
  test(name + ' survives online rollback, reconnect and finish replay', () => {
    const host = fresh(), local = fresh(), reference = fresh()
    Object.assign(host.players[slot], { item, reserve: 1, spare: 2, activeSince: host.tick })
    restore(local, snapshot(host))
    const film = cameraRoll(local, [slot]), expected = cameraRoll(reference, [slot])
    const race = predictRace(local, slot, film)
    const input = createInputEncoder(), encode = createStateEncoder(), read = createPacketReader()
    const send = keys => decodeInput(input(race.sent(keys), keys))
    const controls = grid.players.map(() => gas)
    let since
    function packet(seq, reconnect = false) {
      const state = snapshot(host)
      state.ack = grid.players.map((_, i) => i === slot ? seq : 0)
      const data = host.done ? JSON.stringify(state) : encode(state, reconnect ? 0 : since)
      since = reconnect ? 0 : state.tick
      const decoded = read(data)
      const direct = host.done ? JSON.parse(data) : state
      assert.deepEqual(decoded, direct)
      restore(reference, direct)
      expected.capture()
      return decoded
    }

    // Release before the local step. An older acknowledgement must still
    // replay this press exactly once, even for a trap or a delayed hit.
    const first = send(gas)
    race.advance(gas)
    step(host, controls)
    const before = packet(first.seq)
    race.advance(gas)
    const shot = send(use)
    race.advance(gas)
    assert.deepEqual(stack(local.players[slot]), [1, 2, 0])
    race.sync(before)
    step(reference, controls)
    controls[slot] = shot.input
    step(reference, controls)
    assert.deepEqual(snapshot(local), snapshot(reference))
    assert.deepEqual(stack(local.players[slot]), [1, 2, 0])
    step(host, controls)
    // The server applied it one step earlier. Replaying the same local
    // step after the acknowledgement must not consume the new first item.
    race.sync(packet(shot.seq))
    controls[slot] = gas
    step(reference, controls)
    // Remote pedals are estimated after a hit. Compare those cars on
    // confirmed packets and the local seat even between packets.
    assert.equal(local.tick, reference.tick)
    assert.deepEqual(local.players[slot], reference.players[slot])
    assert.deepEqual(local.traps, reference.traps)

    // The server never saw this second tap. Reclaim the same seat and
    // tick with a full frame, discarding the speculative reserve use.
    send(use)
    race.advance(gas)
    assert.deepEqual(stack(local.players[slot]), [2, 0, 0])
    race.sync(packet(shot.seq, true), true)
    assert.deepEqual(snapshot(local), snapshot(reference))
    assert.deepEqual(stack(local.players[slot]), [1, 2, 0])

    let seq
    for (let n = 0; !host.done && n < 4 * hz; n++) {
      const command = n % inputTicks ? null : send(n === 12 || n === 24 ? use : gas)
      if (command) seq = command.seq
      controls[slot] = command?.input ?? gas
      step(host, controls)
      race.advance(gas)
      assert.deepEqual(stack(local.players[slot]), stack(host.players[slot]))
      if (host.tick % snapshotTicks && !host.done) continue
      assert.equal(race.receive(packet(seq)), host.done)
      assert.deepEqual(snapshot(local), snapshot(reference))
      race.flush()
    }
    assert.ok(host.done)
    const [clip] = film.cut()
    assert.ok(clip)
    assert.deepEqual(clip, expected.cut()[0])
    const actor = clip.frames.map(frame => frame.players[slot])
    assert.ok(actor.some(p => p.stamp === before.tick + 1 && p.fx))
    assert.ok(actor.some(p => p.item === 1 && p.reserve === 2))
    assert.ok(actor.some(p => p.item === 2 && !p.reserve))
    assert.deepEqual(stack(replayAt(local, clip, showLength).world.players[slot]), [0, 0, 0])
    const field = effects[item].rival
    if (field) {
      assert.ok(clip.frames.some(f => f.players[0][field] > 0), field)
      assert.ok(clip.frames.every(f => f.players.slice(2).every(p => !p[field])), field)
    }
  })
}
