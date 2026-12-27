import assert from 'node:assert/strict'
import { test } from 'node:test'
import { channel, paths, scenic, travel } from '../public/branches.js'
import { cameraFor, projector, raceHorizon } from '../public/camera.js'
import { createGame } from '../public/game.js'

test('a distant road marker keeps its screen velocity as either end of a fork passes the driver', () => {
  const w = createGame(53, { circuit: 11, laps: 3 }, [{}])
  const p = w.players[0]
  p.v = 60
  for (const f of [...w.track.forks, ...w.track.voyages]) for (const route of paths(f)) {
    for (const d of [f.start, f.end]) {
      // Keep one fixed point on the selected deck or on the road after
      // the merge. Sample the lane centre a metre apart at 60 Hz.
      const marker = d + 90
      const { center, y } = marker < f.end ? channel(f, marker, route) : { center: 0, y: 0 }
      const project = offset => {
        p.d = d + offset
        p.route = p.d >= f.start && p.d < f.end ? route : 0
        p.x = p.route || f.kind ? 0 : Math.sign(route) * f.side / 2
        const camera = cameraFor(w.track, p)
        const world = projector(w, p, camera, 600, 1280, 0)
        const [x, h, z] = world.at(marker, center, y)
        return [x * world.lens / z, raceHorizon(camera, 0) - h * world.lens / z]
      }
      const a = project(-1), b = project(0), c = project(1)
      const kick = Math.hypot(...b.map((v, i) => a[i] + c[i] - 2 * v))
      assert.ok(kick < 1, 'route ' + route + ' at ' + d + ' changed by ' + kick + ' pixels')
      project(d === f.start ? 30 : -30)
      const road = travel(f, p.d, route)
      const { line } = cameraFor(w.track, p)
      assert.equal(line.yaw, road.yaw)
      assert.equal(line.slope, road.slope)
    }
  }
})

// Translating along a straight must preserve the world coordinates of
// the coming bend. The marker gets larger, but the road cannot slide.
test('a bend ahead stays fixed in world space from the straight through the approach', () => {
  const w = createGame(12345, { circuit: 5, laps: 1 }, [{}])
  const p = Object.assign(w.players[0], { v: 60, x: 0 })
  const road = (d, movement) => {
    p.d = d
    const camera = cameraFor(w.track, p)
    camera.chase = { movement }
    const view = projector(w, p, camera, 600, 1280, 0)
    // The chase camera turns towards the bend before the kart reaches
    // it. Undo that rotation about the axle to compare surveyed metres.
    const c = Math.cos(view.yaw), s = Math.sin(view.yaw)
    return (z, x) => {
      const [u, , v] = view.at(z, x)
      const depth = v - view.radius
      return [u * c + depth * s, d + depth * c - u * s]
    }
  }
  const base = road(60, 0)
  assert.ok(Math.abs(base(162, 0)[0]) > 10)
  for (const movement of [0, 1]) for (const d of [60, 60.01, 60.9, 61, 64.5, 68]) {
    const view = road(d, movement)
    for (let z = 80; z < 270; z += 3) for (const x of [-9, 0, 9]) {
      const a = base(z, x), b = view(z, x)
      assert.ok(Math.abs(a[0] - b[0]) < 1e-8)
      assert.ok(Math.abs(a[1] - b[1]) < 1e-8)
    }
  }
})

test('a sweeping detour stays in sight without squeezing its lanes or steering a manual camera', () => {
  const w = createGame(53, { circuit: 4, laps: 3 }, [{}])
  // Isolate the bend of the wide road from the main course.
  w.track.bend.fill(0)
  const fork = w.track.forks[0]
  const p = Object.assign(w.players[0], { x: 0, v: 60, route: scenic, d: fork.start + 105 })
  const camera = cameraFor(w.track, p)
  const auto = projector(w, p, camera, 600, 1280, 0)
  const manual = projector(w, p, camera, 600, 1280, 0, undefined,
    { orbit: true, weight: 1, yaw: 0, cos: 1, sin: 0, rear: auto.radius })
  let depth = 0
  for (let gap = 0; gap <= 90; gap += 3) {
    const d = p.d + gap, { center, y } = channel(fork, d, p.route)
    const a = auto.at(d, center, y), b = manual.at(d, center, y)
    assert.ok(a[2] > depth && Math.abs(a[2] - b[2]) < 1e-8)
    depth = a[2]
    if (gap <= 6) assert.ok(Math.abs(a[0] - b[0]) < 1e-8)
    if (gap === 30) {
      assert.ok(Math.abs(a[0]) < 2)
      assert.ok(Math.abs(b[0]) > 5)
    }
    for (const side of [-8, 8]) {
      const x = center + side
      assert.ok(Math.abs(auto.at(d, x)[0] - a[0] - manual.at(d, x)[0] + b[0]) < 1e-8)
    }
  }
})
