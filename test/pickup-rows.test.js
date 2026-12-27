import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, idle, step } from '../public/game.js'
import { hz, magnetReach, rearSight, roadHalfWidth, sight, visibleObjects } from '../public/track.js'
import { gas, use } from './race-fixture.js'

// The generated opening straight has two full rows in sight together.
// Keep the real traffic, terrain, objects, hazards and race clock.
function race(humans, boxes = 'normal') {
  return createGame(2, { circuit: 0, laps: 1, racers: 4, boxes }, Array.from({ length: humans }, () => ({})))
}

const lanesAt = (rows, d) => rows.filter(o => o.type === 'box' && o.d === d).map(o => o.x)
function visible(w, p, cursor) {
  const objects = []
  visibleObjects(w, p, o => objects.push(o), sight, undefined, cursor)
  return objects
}

test('solo and split claims leave the other seats and the next seeded row intact', () => {
  for (const count of [1, 2]) {
    const w = race(count)
    const rows = structuredClone(w.track.objects)
    const [first, next] = new Set(rows.filter(o => o.type === 'box').map(o => o.d))
    const opening = lanesAt(rows, first), upcoming = lanesAt(rows, next)
    assert.equal(opening.length, 3)
    assert.equal(upcoming.length, 3)
    const controls = Array(count).fill(gas)
    const cursors = w.players.map(() => ({ row: 0 }))
    const claims = w.players.map(() => [])
    for (let i = 0; i < 12 * hz && w.players[0].d < next + rearSight; i++) {
      step(w, controls)
      if (w.tick <= 0) continue
      for (const seat of w.players) {
        if (seat.pickup !== w.tick) continue
        claims[seat.id].push(seat.boxD)
        if (seat.boxD !== first) continue
        for (const p of w.players) {
          const objects = visible(w, p, cursors[p.id])
          assert.deepEqual(lanesAt(objects, next), upcoming)
          if (p.d < first + rearSight) {
            const expected = p.boxD === first ? opening.filter(x => x !== p.boxX) : opening
            assert.deepEqual(lanesAt(objects, first), expected)
          }
        }
      }
    }
    for (const p of w.players) {
      assert.equal(claims[p.id][0], first)
      if (!p.bot) {
        assert.deepEqual(claims[p.id], [first, next])
        assert.ok(p.item && p.reserve && !p.spare)
      }
    }
    assert.deepEqual(w.track.objects, rows)
  }
})

test('a magnet, a weapon and a bot can claim different bubbles on the same tick', () => {
  for (const attack of [3, 8]) {
    const w = race(2, 'double')
    const [magnet, attacker, bot, trailing] = w.players
    const row = w.track.objects[0].d
    const [left, center, right] = lanesAt(w.track.objects, row)
    w.tick = 150
    Object.assign(magnet, { d: row - magnetReach + .1, x: center, v: 48, item: 7, reserve: 1, spare: 2 })
    Object.assign(attacker, { d: row - 2.1, x: right, v: 48, item: attack })
    Object.assign(bot, { d: row - 2.1, x: left, v: 48 })
    Object.assign(trailing, { d: row - 17, x: right, v: 48 })
    step(w, [use, use])
    const tick = w.tick
    assert.ok(magnet.magnet && (attack === 3 ? magnet.stun : magnet.storm))
    assert.ok(magnet.boost && magnet.spare)
    assert.equal(magnet.fx, 'overflow')
    assert.deepEqual([magnet.item, magnet.reserve], [1, 2])
    for (const [p, lane] of [[magnet, center], [attacker, right], [bot, left]]) {
      assert.deepEqual([p.boxD, p.boxX, p.pickup], [row, lane, tick])
      assert.ok(p.item && p.reserve)
    }
    assert.deepEqual(lanesAt(visible(w, trailing), row), [left, center, right])
    const stack = [magnet.item, magnet.reserve, magnet.spare]
    for (let i = 0; i < hz; i++) step(w, [gas, gas])
    assert.equal(magnet.pickup, tick)
    assert.deepEqual([magnet.item, magnet.reserve, magnet.spare], stack)
    assert.ok(trailing.pickup > tick && trailing.boxD === row)
  }
})

test('a box stays unclaimed until the swept kart or magnet actually reaches it', () => {
  function claim(ahead, offset, magnet = 0) {
    const w = race(1)
    const box = w.track.objects.find(o =>
      o.type === 'box' && !o.route && lanesAt(w.track.objects, o.d).length === 1)
    w.tick = 124
    const p = w.players[0]
    Object.assign(p, { d: box.d - ahead, x: box.x + offset / roadHalfWidth, magnet })
    step(w, [idle])
    return p.boxD === box.d
  }
  for (const delta of [-.001, .001]) {
    assert.equal(claim(2.4 + delta, 0), delta < 0)
    assert.equal(claim(2, 3.34 + delta), delta < 0)
    assert.equal(claim(magnetReach + delta, 0, hz), delta < 0)
  }
})

test('a stationary cone stays in sight and in the collision sweep all the way past a pickup', () => {
  const w = createGame(2, { circuit: 6, laps: 1, racers: 4 }, [{}])
  const p = w.players[0]
  const cone = w.track.objects.find(o => o.type === 'cone')
  const cursor = { row: 0 }
  let claimed = 0
  while (p.d < cone.d && w.tick < 8 * hz) {
    step(w, [gas])
    if (w.tick > 0 && p.pickup === w.tick) {
      assert.ok(cone.d > p.d)
      claimed = w.tick
    }
    assert.ok(visible(w, p, cursor).includes(cone))
  }
  assert.ok(claimed > 0 && claimed < w.tick)
  assert.ok(p.d >= cone.d && p.stun)
  assert.equal(p.stamp, w.tick)
  assert.equal(p.fx, 'hit')
})
