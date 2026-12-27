import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { createGame, idle, racePlace, standings, step } from '../public/game.js'
import { botInput } from '../public/pilot.js'
import { snapshot, restore } from '../public/protocol.js'
import { raceFormats } from '../public/race-rules.js'
import { cameraRoll, replayAt, showLength } from '../public/replay.js'
import { cars, hz, maxRacers, minRacers, pilots } from '../public/track.js'
import { createStateEncoder, decodeState } from '../public/wire.js'

const formats = Object.keys(raceFormats)
const worlds = [...routes.keys()].filter(i => routes[i].world)
const orderOf = w => standings(w).map(p => p.id)

test('the race matrix includes every distinct interactive world and format', () => {
  assert.equal(new Set(worlds.map(i => routes[i].world)).size, 11)
  assert.equal(formats.length, 7)
})

function checkField(w) {
  const ranking = standings(w)
  assert.equal(new Set(ranking).size, w.racers)
  const teams = new Set()
  for (const [i, p] of ranking.entries()) {
    assert.ok([p.d, p.v, p.x, p.lateral, p.altitude, p.roll, p.pitch].every(Number.isFinite),
      'Invalid pose at tick ' + w.tick + ' for kart ' + p.id)
    if (w.format === 'leapfrog') teams.add(w.contest.team[p.id])
    assert.equal(racePlace(w, p.id), teams.size || i + 1)
  }
}

// Leave gaps in the update stream so a single delta can contain multiple
// interactions. A new receiver must also agree with the authority at the line.
function receiver(client) {
  const encode = createStateEncoder()
  let previous
  return w => {
    checkField(w)
    assert.ok(w.living.length > 0 && w.living.length <= 1024)
    assert.ok(w.living.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff))
    const state = snapshot(w)
    const packet = decodeState(encode(state, previous?.tick, previous), previous)
    assert.deepEqual(packet, state)
    if (w.done) packet.order = orderOf(w)
    restore(client, packet)
    assert.deepEqual(snapshot(client), state)
    assert.deepEqual(client.living, w.living)
    assert.notEqual(client.living, w.living)
    if (w.contest) {
      assert.ok(state.mode?.length)
      assert.deepEqual(client.contest.score, w.contest.score)
      assert.deepEqual(client.contest.out, w.contest.out)
    }
    if (w.done) {
      assert.deepEqual(orderOf(client), packet.order)
      checkField(client)
    }
    previous = packet
  }
}

function checkObjective(w, echo) {
  const c = w.contest
  switch (w.format) {
    case 'elimination': return assert.ok(c.out.some(Boolean))
    case 'potato': return assert.ok(c.earned.some(Boolean))
    case 'heist': return assert.ok(c.score.some(Boolean))
    case 'leapfrog':
      for (const [i, team] of c.team.entries()) {
        assert.ok(c.score[i] > 0)
        assert.equal(c.score[i], c.score[c.team.indexOf(team)])
      }
      return
    case 'echo': return assert.ok(echo)
    case 'chaos': return assert.ok(c.rule)
  }
}

function checkFinish(w, film, driver) {
  const clips = film.cut()
  if (driver.d < w.end) {
    assert.equal(w.format, 'elimination')
    assert.equal(clips.length, 0)
    return
  }
  assert.equal(clips.length, 1)
  const [clip] = clips
  assert.equal(clip.place, racePlace(w, driver.id))
  const final = snapshot(w)
  const replay = replayAt(w, clip, showLength)
  assert.equal(replay.world.players[driver.id].d, w.end)
  assert.notEqual(replay.world.living, w.living)
  assert.deepEqual(snapshot(w), final)
}

for (const circuit of worlds) {
  const { world } = routes[circuit]
  for (const [index, format] of formats.entries()) {
    test(world + ' · ' + format + ' runs from countdown to confirmed result', () => {
      const variant = (circuit + index) % 3
      const racers = [minRacers, minRacers + 1, maxRacers][variant]
      const options = { circuit, racers, format, level: variant, laps: 1, power: 2 }
      if (variant === 1) Object.assign(options, { direction: 'mirror', events: 'rapid', intensity: 'strong' })
      const seed = 0xc0ffee + circuit * formats.length + index
      const make = () => createGame(seed, options, [{ skin: seed % pilots.length, car: seed % cars.length }])
      const w = make()
      assert.equal(w.track.world, world)
      assert.ok(w.track.siteCount > 0)
      assert.equal(w.track.sites.length, w.track.siteCount * w.laps)
      assert.equal(w.format ?? 'classic', format)
      assert.equal(w.laps, format === 'echo' ? 2 : 1)
      assert.equal(!!w.contest, format !== 'classic')
      assert.ok(Number.isSafeInteger(w.track.limit) && w.track.limit > 0)
      const receive = receiver(make())
      receive(w)
      const driver = w.players[0]
      const film = cameraRoll(w, [driver.id])
      // A pilot drives a human seat through normal controls. No timing
      // shortcuts, position edits, synthetic gates or skipped physics steps.
      const inputs = [idle]
      const controls = {}
      let echo = false
      for (let tick = w.tick; !w.done && tick < w.track.limit; tick++) {
        inputs[0] = tick < 0 || driver.rescue || driver.finish ? idle : botInput(w, driver, undefined, controls)
        step(w, inputs)
        if (w.contest?.echoes[driver.id]) echo = true
        film.capture()
        if (w.tick % (7 * hz) === 0 || w.done) receive(w)
      }
      assert.ok(w.done && w.tick < w.track.limit, 'Race timed out at ' + driver.d + ' / ' + w.end)
      checkObjective(w, echo)
      checkFinish(w, film, driver)
    })
  }
}
