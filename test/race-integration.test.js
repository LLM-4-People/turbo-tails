import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { createGame, racePlace, standings, step } from '../public/game.js'
import { snapshot } from '../public/protocol.js'
import { roadProfile } from '../public/track.js'
import { gas } from './race-fixture.js'

test('the preview and simulation agree on world identity without extending classic packets', () => {
  for (const [circuit, route] of routes.entries()) {
    const options = { circuit, direction: 'mirror', route: 'fixed' }
    const w = createGame(31, options, [{}])
    assert.equal(roadProfile(47, circuit, 1, options).world, route.world)
    assert.equal(w.track.world, route.world)
    assert.equal(!!w.living, !!route.world)
    if (!route.world) {
      const frame = snapshot(w)
      assert.ok(!('living' in frame) && !('mode' in frame))
    }
  }
  const chaos = createGame(31, { circuit: 0, format: 'chaos' }, [{}])
  assert.ok(chaos.living && chaos.contest)
})

test('retirement does not start the finish countdown for the remaining player', () => {
  const w = createGame(391, { circuit: 0, format: 'elimination' }, [{}, {}])
  const [last, other] = w.players
  for (const p of w.players) p.d = 8 * p.id
  w.tick = w.contest.next - 1
  step(w, [gas, gas])
  assert.equal(last.finish, w.tick)
  assert.equal(w.deadline, 0)
  assert.equal(w.done, false)
  assert.equal(standings(w).at(-1), last)
  assert.equal(racePlace(w, last.id), w.players.length)
  Object.assign(other, { d: w.end - .25, v: 40 })
  step(w, [gas, gas])
  assert.equal(w.done, true)
})

test('eliminating the only human leaves the final result open until a rival wins', () => {
  const w = createGame(364, { circuit: 0, format: 'elimination' }, [{}])
  for (const p of w.players) p.d = 8 * p.id
  w.tick = w.contest.next - 1
  step(w, [gas])
  assert.equal(w.players[0].finish, w.tick)
  assert.equal(w.done, false)
  const rival = w.players[1]
  Object.assign(rival, { d: w.end - .25, v: 40 })
  step(w, [gas])
  assert.equal(w.done, true)
  assert.equal(standings(w)[0], rival)
})

test('a lone driver gets the usual finish countdown when a computer won on distance', () => {
  const w = createGame(364, { circuit: 0, format: 'elimination' }, [{}])
  w.tick = 1000
  for (const r of w.players) if (r.bot) Object.assign(r, { finish: 800 + r.id, d: w.end })
  step(w, [gas])
  assert.ok(w.deadline > w.tick && w.deadline < w.track.limit)
  assert.equal(w.done, false)
})

test('team and cargo points remain live after the last human crosses the line', () => {
  for (const format of ['classic', 'leapfrog', 'heist']) {
    const w = createGame(937, { circuit: 0, format }, [{}])
    w.tick = 1000
    Object.assign(w.players[0], { d: w.end - .25, v: 40 })
    step(w, [gas])
    assert.ok(w.players[0].finish)
    assert.equal(w.done, format === 'classic')
    if (w.done) continue
    assert.ok(w.deadline > w.tick)
    w.tick = w.deadline - 1
    step(w, [gas])
    assert.ok(w.done)
  }
})
