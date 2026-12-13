import assert from 'node:assert/strict'
import { idle, step } from '../public/game.js'
import { botInput } from '../public/pilot.js'
import { hz, updateEvent } from '../public/track.js'

export const gas = Object.freeze({ ...idle, gas: 1 })
export const use = Object.freeze({ ...gas, use: true })

export function run(world, ticks = 1, input = gas) {
  const controls = [input]
  for (let i = 0; i < ticks; i++) step(world, controls)
  return world.players[0]
}

export function assertEventWindow(track, { start, end, type }) {
  const race = { track }
  // Move backwards through both boundaries, as a corrected snapshot can.
  for (const [tick, active] of [[end, false], [end - 1, true], [start, true], [start - 1, false]]) {
    race.tick = tick
    updateEvent(race)
    assert.equal(race.event, active ? type : -1)
    assert.equal(race.eventStart, active ? start : -hz)
  }
}

// Replay the pilot's next decision through an ordinary human seat. Compare
// after every tick, before a later correction can conceal divergence.
export function mirrorPilot(world, pilot, inputs = world.players.map(() => idle)) {
  const replay = structuredClone(world)
  const driver = replay.players[pilot.id]
  driver.bot = false
  const controls = inputs.slice()
  function advance(event = replay.event) {
    const input = driver.rescue ? idle : botInput({ ...replay, tick: replay.tick + 1, event }, driver)
    controls[pilot.id] = input
    step(world, inputs)
    step(replay, controls)
    assert.deepEqual({ ...pilot, bot: false }, driver)
    return input
  }
  return { replay, advance }
}
