import test from 'node:test'
import assert from 'node:assert/strict'
import { circuits, circuitLength, hz, maxLaps, nextEvent, raceTicks } from '../public/track.js'
import { createGame, idle, rules, step } from '../public/game.js'
import { createCup, cupRules, prepareCup, scoreCup } from '../public/cup.js'
import { restore, snapshot } from '../public/protocol.js'
import { decodeState, createStateEncoder } from '../public/wire.js'
import { assertEventWindow, gas } from './race-fixture.js'

const lengths = circuits.map((_, id) => circuitLength(id))
const longest = lengths.indexOf(Math.max(...lengths))

test('one through five laps survive setup, cup and race validation without accepting malformed counts', () => {
  assert.equal(maxLaps, 5)
  for (const laps of [undefined, null, -1, 0, 1.5, '4', 6, NaN, Infinity])
    assert.equal(rules({ laps }).laps, 3)
  for (let laps = 1; laps <= maxLaps; laps++) {
    const config = cupRules({ laps, playlist: [0, 5] })
    assert.equal(config.laps, laps)
    const cup = createCup(config, 1960)
    for (const circuit of cup.courses) {
      const options = { ...config, circuit }
      const game = createGame(246, options, [{}])
      const peer = createGame(246, options, [{}])
      prepareCup(cup, game)
      assert.equal(game.laps, laps)
      assert.equal(game.end, laps * game.track.length)
      const driver = game.players[0]
      game.tick = 600
      // Crossing any earlier stripe must still leave the player racing.
      for (let n = 1; n <= laps; n++) {
        Object.assign(driver, { d: n * game.track.length - 0.15, v: 49 })
        step(game, [gas])
        assert.equal(!!driver.finish, n === laps)
        assert.equal(game.done, n === laps)
        const packet = snapshot(game)
        restore(peer, packet)
        assert.deepEqual(snapshot(peer), packet)
      }
      assert.ok(scoreCup(cup, game))
    }
    assert.equal(cup.played, cup.courses.length)
  }
})

test('the race clock covers long races but never pushes a stationary learner through a lesson', () => {
  for (let laps = 1; laps <= maxLaps; laps++) {
    const game = createGame(32, { laps, circuit: 5 }, [{}])
    const limit = raceTicks(laps)
    assert.equal(limit / hz, [240, 240, 240, 320, 400][laps - 1])
    for (const length of lengths) {
      const ticks = raceTicks(laps, length)
      if (length <= 2100) assert.equal(ticks, limit)
      else {
        assert.ok(ticks >= limit)
        assert.ok(ticks / hz * 19 >= laps * length)
      }
    }
    game.tick = limit - 2
    step(game, [idle])
    assert.equal(game.done, false)
    step(game, [idle])
    assert.equal(game.done, true)
    assert.equal(game.players[0].finish, 0)
  }
  const practice = createGame(12, { laps: 1 }, [{}])
  practice.lesson = {}
  practice.tick = raceTicks(1)
  step(practice, [idle])
  assert.equal(practice.done, false)
  assert.equal(practice.deadline, 0)
})

test('only the first human finish starts a grace period scaled to elapsed race time', () => {
  const limit = raceTicks(maxLaps, lengths[longest])
  for (const [elapsed, grace] of [
    [120 * hz, 30 * hz],
    [400 * hz + 1, 60 * hz + 1],
    [720 * hz, 90 * hz],
    [limit - 45 * hz, 45 * hz],
  ]) {
    const game = createGame(117, { circuit: longest, laps: maxLaps }, [{}, {}, {}])
    game.tick = elapsed - 2
    Object.assign(game.players.at(-1), { finish: game.tick, d: game.end })
    step(game, [])
    assert.equal(game.deadline, 0)

    Object.assign(game.players[0], { d: game.end - 0.15, v: 49 })
    step(game, [gas])
    assert.equal(game.deadline, elapsed + grace)
    game.tick = game.deadline - 2
    Object.assign(game.players[1], { d: game.end - 0.15, v: 49 })
    step(game, [idle, gas])
    assert.ok(game.players[1].finish)
    assert.equal(game.deadline, elapsed + grace)
    assert.equal(game.done, false)
    step(game, [])
    assert.equal(game.done, true)
    assert.equal(game.players[2].finish, 0)
  }
})

test('events and the finish countdown survive corrections beyond a 16-bit clock', () => {
  const race = () => createGame(203, { circuit: longest, laps: maxLaps }, [{}, {}])
  const game = race()
  const { track } = game
  const { schedule, limit } = track
  assert.equal(limit, raceTicks(maxLaps, track.length))
  assert.ok(limit > 0xffff)
  assert.ok((limit / hz - 1) * 19 < game.end)
  assert.ok(schedule.findLast(e => e.start < limit).end >= limit - 5 * hz)
  for (let i = schedule.length - 1; i >= 0; i--) {
    const { start, end } = schedule[i]
    assert.equal(nextEvent(track, end), schedule[i + 1])
    assertEventWindow(track, schedule[i])
    assert.equal(nextEvent(track, start - 1), schedule[i])
  }
  game.tick = raceTicks(maxLaps) - 1
  step(game, [])
  assert.equal(game.done, false)
  game.tick = limit - 30 * hz - 2
  step(game, [])
  assert.equal(game.deadline, 0)
  step(game, [])
  assert.equal(game.deadline, limit)

  // Even a photo finish in the last second cannot restart the countdown.
  game.tick = limit - 2
  Object.assign(game.players[0], { d: game.end - 0.15, v: 49 })
  step(game, [gas])
  assert.ok(game.players[0].finish > 0xffff)
  assert.equal(game.deadline, limit)
  assert.equal(game.done, false)
  const peer = race()
  const packet = snapshot(game)
  restore(peer, decodeState(createStateEncoder()(packet)))
  assert.deepEqual(snapshot(peer), packet)
  assert.equal(peer.event, game.event)
  step(peer, [])
  assert.equal(peer.done, true)
  assert.equal(peer.players[1].finish, 0)
})
