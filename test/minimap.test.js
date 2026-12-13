import { test } from 'node:test'
import assert from 'node:assert/strict'
import { radar } from '../public/minimap.js'
import { lapDiagram } from '../public/map-preview.js'
import { circuits, makeTrack, maxLaps, maxRacers, minRacers } from '../public/track.js'
import { express, scenic } from '../public/branches.js'

function grid(size) {
  return Array.from({ length: size }, (_, id) => ({ id, bot: id > 1, d: -31, route: 0, finish: 0 }))
}

test('every seat uses its own lap, heading, arm and current driver ownership', () => {
  const track = makeTrack(442, 0, maxLaps)
  const players = grid(minRacers)
  const w = { players, track, laps: maxLaps }
  const [a, b, c, d] = players
  assert.equal(radar(w, a).plan, lapDiagram(track, 0))
  for (const [lap, fork] of track.forks.entries()) {
    a.d = b.d = (fork.start + fork.end) / 2
    a.route = express
    b.route = scenic
    const first = radar(w, a)
    const second = radar(w, b)
    const plan = lapDiagram(track, lap)
    assert.equal(first.plan, plan)
    assert.equal(second.plan, plan)
    assert.notEqual(first.pins, second.pins)
    const out = []
    for (const r of [a, b]) {
      assert.equal(plan.point(r.d, r.route, out), out)
      assert.deepEqual(out, plan.point(r.d, r.route))
    }
    assert.notDeepEqual([first.here.x, first.here.y], [second.here.x, second.here.y])
    for (const [seat, view] of [
      [a, first],
      [b, second],
    ]) {
      const { here, pins, angle } = view
      assert.equal(here, pins[seat.id])
      assert.deepEqual([here.x, here.y], plan.point(seat.d, seat.route))
      const next = plan.point(seat.d + 8, seat.route)
      assert.ok((next[0] - here.x) * Math.cos(angle) + (next[1] - here.y) * Math.sin(angle) > 0)
      for (const r of players) {
        const pin = pins[r.id]
        assert.deepEqual([pin.u, pin.v], plan.point(r.d, r.route))
        assert.equal(pin.local, r === seat)
        assert.equal(pin.bot, r.bot)
      }
    }
  }
  c.bot = false
  c.d = a.d - track.length
  d.finish = 4000
  d.d = maxLaps * track.length
  const { pins, plan } = radar(w, a)
  assert.equal(pins[c.id].bot, false)
  assert.equal(pins[c.id].lapped, true)
  assert.equal(pins[d.id].finished, true)
  assert.deepEqual([pins[d.id].u, pins[d.id].v], plan.point(0))
  const spectator = radar(w, d)
  assert.equal(spectator.plan, plan)
  assert.deepEqual([spectator.here.x, spectator.here.y], plan.point(0))
})

test('a full bunch stays legible at the grid, through bends and on the finish line', () => {
  for (const circuit of circuits.keys()) {
    const track = makeTrack(93, circuit, 1)
    for (let count = minRacers; count <= maxRacers; count++) {
      const players = grid(count)
      const w = { players, track, laps: 1 }
      const seat = players[circuit % count]
      for (let frame = -1; frame <= 48; frame++) {
        for (const r of players) {
          r.d = frame < 0 ? -31 + 7 * Math.floor(r.id / 3) : (track.length * frame) / 48
          if (frame === 48) r.finish = 4000 + r.id
        }
        const { pins } = radar(w, seat)
        assert.equal(pins.length, count)
        for (let i = 0; i < pins.length; i++) {
          const a = pins[i]
          assert.ok(a.x >= 11 && a.x <= 429 && a.y >= 11 && a.y <= 209)
          for (let j = 0; j < i; j++) {
            const b = pins[j]
            assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= (a.local || b.local ? 29 : 18.5))
          }
        }
      }
    }
  }
})
