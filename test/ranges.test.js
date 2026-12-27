import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeTrack, nearby, shoreline, terrainAt, terrainLine, visibleObjects } from '../public/track.js'

test('nearby includes complete rows at the far edge and revisits a crossed row after a correction', () => {
  const objects = [80, 100, 103, 117, 130].flatMap((d) =>
    [-0.63, 0, 0.63].map((x) => ({ d, type: 'box', x }))
  )
  const rings = [80, 120, 130].map((d, index) => ({ d, index, type: 'ring' }))
  const world = { track: { objects, rings }, traps: [], event: -1, tick: 0, end: 200 }
  const rows = [...objects, ...rings]
  for (const cursor of [undefined, {}]) {
    for (const visual of [false, true]) {
      for (const d of [20, 100, 101, 103, 106, 118, 133, 100, 95, 102, 103, 12]) {
        const seen = []
        nearby(world, d, 17, (o) => seen.push(o), visual, cursor)
        const start = visual ? d - 3 : d
        assert.deepEqual(seen, rows.filter((o) => start < o.d && o.d <= d + 17))
        // Planning shares the collision cursor but sees three metres
        // behind and skips boxes the driver has already collected.
        const driver = { d, boxD: 100, boxX: 0 }
        seen.length = 0
        visibleObjects(world, driver, (o) => seen.push(o), 17, undefined, cursor)
        assert.deepEqual(seen, rows.filter((o) =>
          d - 3 < o.d && o.d <= d + 17 && !(o.d === driver.boxD && o.x === driver.boxX)
        ))
      }
    }
  }
})

test('the planner sees the same moving edge as a kart on either side of a wave', () => {
  const track = makeTrack(47, 0)
  const zone = { d: 400, end: 490, side: 1 }
  track.zones = [zone]
  track.forks = track.voyages = track.gaps = []
  const d = 433
  const edges = new Set()
  for (const tick of [0, 11, 47]) {
    const edge = shoreline(track, zone, d, tick)
    const line = terrainLine(track, d, tick)
    edges.add(edge)
    for (const x of [edge - 0.001, edge, edge + 0.001]) {
      const expected = terrainAt(track, d, x, tick)
      assert.equal(expected >= 0, x >= edge)
      assert.equal(terrainAt(track, d, x, tick, line), expected)
      assert.equal(terrainAt(track, d, x, tick, null), -1)
    }
  }
  assert.equal(edges.size, 3)
})
