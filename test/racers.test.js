import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanPlayer, createGame, driverLabel, rules, standings, step } from '../public/game.js'
import { snapshot, restore } from '../public/protocol.js'
import {
  cars,
  circuits,
  gridSize,
  hz,
  maxRacers,
  minRacers,
  pilots,
  racersFor,
  roadHalfWidth,
} from '../public/track.js'

test('race size accepts integer choices from four to twelve and rejects malformed settings', () => {
  assert.deepEqual([minRacers, gridSize, maxRacers], [4, 6, 12])
  for (const value of [null, undefined, '', '7', true, 0, -3, 3, 7.5, 13, Infinity, NaN, [8], {}]) {
    assert.equal(racersFor({ racers: value }), gridSize)
    assert.equal(rules({ racers: value }).racers, gridSize)
  }
  assert.equal(rules().racers, gridSize)
  assert.equal(racersFor(null), gridSize)
})

test('each field fills just the vacant seats with varied, reproducible drivers and karts', () => {
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    for (const seats of [1, 2, racers - 1, racers]) {
      const seed = (racers * 17 + seats) * 9721
      // Reserve another character's name and deliberately repeat a human profile.
      const drivers = Array.from({ length: seats }, () => ({ name: 'pIXel', skin: 0, car: 3 }))
      const config = { racers, circuit: seed % circuits.length }
      const w = createGame(seed, config, drivers)
      assert.equal(w.racers, racers)
      assert.equal(w.players.length, racers)
      assert.equal(drivers.length, seats)
      assert.deepEqual(w.players, createGame(seed, rules(config), drivers).players)
      const names = new Set()
      const pairs = new Set()
      const counts = pilots.map(() => 0)
      for (const [i, p] of w.players.entries()) {
        assert.equal(p.id, i)
        assert.equal(p.bot, i >= seats)
        assert.ok(pilots[p.skin] && cars[p.car])
        assert.deepEqual(cleanPlayer(p), { name: p.name, skin: p.skin, car: p.car })
        const label = p.name.toLowerCase()
        const pair = p.skin + '/' + p.car
        if (p.bot) {
          assert.equal(names.has(label), false)
          assert.equal(pairs.has(pair), false)
          assert.equal(counts[p.skin], Math.min(...counts))
        } else assert.deepEqual(cleanPlayer(p), drivers[i])
        names.add(label)
        pairs.add(pair)
        counts[p.skin]++
        assert.ok(p.d < 0 && Math.abs(p.x) < 1)
        for (const other of w.players.slice(0, i)) {
          const gap = Math.hypot(p.d - other.d, (p.x - other.x) * roadHalfWidth)
          assert.ok(gap >= 4.5, 'each start leaves both karts room to steer')
        }
      }
      assert.equal(w.players[0].d, w.players[1].d)
    }
  }
})

test('ownership badges follow player seats and live controller handovers', () => {
  const w = createGame(495, { racers: maxRacers }, [{}, {}])
  const [a, b] = w.players
  assert.equal(driverLabel(a, [0]), 'Toi')
  assert.equal(driverLabel(a, [1]), 'J1')
  assert.equal(driverLabel(a, [1, 0]), 'J2')
  assert.equal(driverLabel(b, [1, 0]), 'J1')
  const last = w.players.at(-1)
  assert.equal(driverLabel(last), 'IA')
  last.bot = false
  assert.equal(driverLabel(last), 'J12')
  assert.equal(driverLabel(last, [last.id]), 'Toi')
  last.bot = true
  assert.equal(driverLabel(last, [last.id]), 'IA')
})

test('every grid completes a race and survives the same wire snapshot as a six-seat grid', () => {
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    const config = { racers, circuit: racers % circuits.length, laps: 1, power: 2, level: racers % 3 }
    const drivers = [{ name: 'A' }, { name: 'B', skin: 5 }]
    const seed = racers * 54321
    const w = createGame(seed, config, drivers)
    const replica = createGame(seed, config, drivers)
    const gas = [{ gas: 1 }, { gas: 1 }]
    while (!w.done && w.tick < 130 * hz) {
      step(w, gas)
      if (w.tick % (10 * hz) === 0 || w.done) {
        const frame = JSON.parse(JSON.stringify(snapshot(w)))
        restore(replica, frame)
        assert.deepEqual(snapshot(replica), frame)
      }
    }
    assert.ok(w.done && w.players.slice(0, 2).every((p) => p.finish > 0))
    assert.equal(standings(replica).length, racers)
    assert.ok(w.players.every((p) => p.d > 0 && Number.isFinite(p.v)))
  }
})
