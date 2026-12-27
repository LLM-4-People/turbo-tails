import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraFor, raceView } from '../public/camera.js'
import { environment } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { vista } from '../public/vista.js'

function city(circuit, seed, d) {
  const w = createGame(seed, { circuit, laps: 3, racers: 8, level: 2, power: 2 }, [{}])
  const p = Object.assign(w.players[0], { d, x: 0, v: 80 })
  const world = raceView(w, p, cameraFor(w.track, p), 1280, 0)
  world.layout = environment(w.track, w.seed)
  world.sideLimit = 1280 * .54 / world.lens
  const buildings = new Map()
  let faces = 0
  // Each building has its own continuous height encoded in the normal.
  vista({ quad(a, b, c, e, color, material, uv, fade, axis) {
    const h = 1 / axis[1]
    if (!buildings.has(h)) buildings.set(h, { walls: [], roofs: [], h, ground: uv[1] })
    const block = buildings.get(h)
    const ring = [a, b, c, e]
    const level = ring.every(point => point[1] === a[1])
    const face = ring.map(point => [...point])
    if (level) block.roofs.push(face)
    else block.walls.push(face)
    faces++
  } }, world, w, p)
  return { faces, buildings: [...buildings.values()] }
}

test('short buildings frame both sides of the Metro gate and Neon viaduct, below the distant skyline', () => {
  for (const view of [city(8, 79, 1722), city(2, 105, 62)]) {
    const blocks = view.buildings.filter(b => b.h < 27 && b.walls.length === 4)
    assert.ok(view.buildings.some(b => b.h > 40))
    assert.ok(blocks.length >= 3)
    for (const side of [-1, 1])
      assert.ok(blocks.some(b => b.walls.every(([p]) => side * p[0] > 20)))
    assert.ok(view.faces < 250)
    for (const { walls, roofs, h, ground } of blocks) {
      const y = ground + h
      const corners = []
      for (const [a, b, c, e] of walls) {
        assert.ok(a[1] < y && b[1] < y)
        assert.ok(Math.abs(c[1] - y) < 1e-8)
        assert.equal(c[1], e[1])
        corners.push(e)
      }
      // Four walls, at most one matching cap, no hidden roof faces.
      assert.deepEqual(roofs, y < 0 ? [corners] : [])
    }
  }
})
