import { test } from 'node:test'
import assert from 'node:assert/strict'
import { circuitDifficulty, circuitLength } from '../public/catalog.js'
import { express, junction, pathCurve, paths, scenic } from '../public/branches.js'
import { circuits, curve, makeTrack, maxLaps, powerScale, topSpeed } from '../public/track.js'
import { createGame, step } from '../public/game.js'

test('difficulty tiers increase average steering demand on both fork choices', () => {
  // Give each circuit equal weight. Long courses should also challenge
  // drivers through the bends, regardless of which forks they take.
  const routes = [express, scenic]
  const groups = routes.map(() => Array.from({ length: 5 }, () => []))
  for (const circuit of circuits.keys()) {
    const grade = circuitDifficulty(circuit) - 1
    for (const seed of [0, 137, 317]) {
      const track = makeTrack(seed, circuit, maxLaps)
      const total = [0, 0]
      let samples = 0
      for (let d = 0; d < track.bend.length; d += 8) {
        const road = junction(track, d)
        for (const [i, route] of routes.entries()) {
          const lane = road ? road.kind || route : 0
          total[i] += Math.abs(pathCurve(track, d, lane, curve(track, d)))
        }
        samples++
      }
      for (const [i, sum] of total.entries()) groups[i][grade].push(sum / samples)
    }
  }
  for (const [i, tiers] of groups.entries()) {
    const load = tiers.map(group => group.reduce((a, b) => a + b, 0) / group.length)
    for (let j = 1; j < load.length; j++) {
      assert.ok(load[j] > load[j - 1], `Lane ${routes[i]} steering by tier ${load.join(', ')}`)
    }
    assert.ok(load.at(-1) > 2 * load[0])
  }
})

test('Hyper drivers can enter and exit every lane on the longest course', () => {
  const circuit = [...circuits.keys()].reduce((a, b) => circuitLength(a) > circuitLength(b) ? a : b)
  const power = powerScale.length - 1
  const w = createGame(113, { circuit, laps: maxLaps, power }, [{}])
  const { track } = w
  assert.ok(track.forks.length > maxLaps && track.voyages.length > maxLaps)
  w.tick = 1
  w.players.length = 1
  w.nextBall = Infinity
  const [driver] = w.players
  const v = topSpeed[driver.car] * powerScale[power]
  const input = [{ gas: 1 }]
  for (const road of [...track.forks, ...track.voyages]) {
    for (const route of paths(road)) {
      const x = road.kind ? 0 : Math.sign(route) * road.side * 0.5
      const p = { ...driver, d: road.start - 0.1, v, x }
      w.players[0] = p
      step(w, input)
      assert.equal(p.route, route)
      assert.equal(junction(track, p.d), road)
      p.d = road.end - 0.1
      step(w, input)
      assert.equal(p.route, 0)
      assert.equal(junction(track, p.d), null)
      assert.ok(!p.rescue && Math.abs(p.x) <= 1 && p.v > 0)
    }
  }
})
