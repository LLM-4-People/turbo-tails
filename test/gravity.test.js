import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { routes } from '../public/catalog.js'
import { routed } from '../public/channels.js'
import { roadHalfWidth } from '../public/chassis.js'
import { environment } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { surroundings } from '../public/gpu.js'
import { cross, dot, sides } from '../public/math.js'
import { magneticPose, spaceLength, spaceLine } from '../public/play-space.js'
import { flux } from '../public/world-orbit.js'

const race = world => createGame(872, { circuit: routes.findIndex(r => r.world === world) }, [{}])
const same = (x, y, tolerance = 1e-6) => assert.ok(Math.abs(x - y) < tolerance, x + ' vs ' + y)
const delta = (a, b) => a.map((v, i) => v - b[i])
const view = (w, p, width, x = 0, rig = 0) => {
  const camera = cameraFor(w.track, p)
  camera.chase = { mix: rigs[rig], field: 1, x }
  return raceView(w, p, camera, width, 0)
}

test('Pocket Orbit bends the actual road, its scenery and the rival frame around a common centre', () => {
  const w = race('orbit'), [p] = w.players
  p.d = 240
  p.x = 0
  w.track.bend.fill(0)
  w.track.height.fill(0)
  for (const yaw of [0, .64, -1.8]) {
    const world = view(w, p, 960, yaw)
    const base = world.at(p.d, 0)
    const [x, y, z] = delta(world.at(p.d + 60, 0), base)
    const radius = (x*x + y*y + z*z) / (2 * y)
    assert.ok(y > 3)
    for (const distance of [1, 55, 100, 190]) {
      const r = { d: p.d + distance, x: 0 }
      const { space } = routed(world, w.track, r)
      const ground = space.at(r.d, 0)
      const pole = delta(space.at(r.d, 0, 1), ground)
      const center = [base[0], base[1] + radius, base[2]]
      same(Math.hypot(...delta(center, ground)), radius)
      same(dot(pole, delta(center, ground)), radius)
      same(dot(pole, space.frame(r.d).axes[1]), 1)
    }
  }
})

test('magnetic road rotates wheels, pickups and shadows together without stretching a metre', () => {
  const w = race('magnetic'), [p] = w.players
  const site = w.track.sites.find(s => s.kind === 'coil')
  p.d = site.d + spaceLength(site) / 2
  p.x = 0
  const world = view(w, p, 1280)
  for (const x of [-1, -.95, -.53, -.3, 0, .3, .53, .95, 1]) {
    const r = { d: p.d, x }
    const { space } = routed(world, w.track, r)
    const u = x * roadHalfWidth
    const origin = space.at(p.d, u)
    assert.deepEqual(origin, world.at(p.d, u))
    const q = magneticPose(w.track, p.d, x)
    const [right, up, forward] = space.frame(p.d).axes
    same(dot(cross(right, up), forward), 1)
    same(up[1], Math.cos(q.roll), .1)
    same(up[0], -Math.sin(q.roll), .1)
    same(Math.hypot(...delta(space.at(p.d, u, 1), origin)), 1, .1)
    if (Math.abs(x) < .9) same(Math.hypot(...delta(space.at(p.d, u + 1), origin)), 1, .1)
  }
})

test('both renderers follow the same charged road mesh with continuous material coordinates', () => {
  const w = race('magnetic'), [p] = w.players
  const s = w.track.sites.find(site => site.kind === 'coil')
  const road = Symbol('road')
  for (const simple of [true, false]) {
    p.d = s.d + 45
    p.x = spaceLine(w, p.d)
    const world = view(w, p, 960)
    world.layout = environment(w.track, w.seed)
    world.compact = simple
    world.sideLimit = 1
    world.start = p.d
    world.end = p.d + 3
    let left = -8, panels = 0, charged = false
    surroundings({
      simple, billboard() {}, distance: () => true, material: () => road,
      corners: Array.from({ length: 4 }, () => [0, 0, 0]),
      quad(a, b, c, d, color, material, uv) {
        if (material === -5 && color === flux(p.x)) charged = true
        if (material !== road) return
        const [l, z, r, end] = uv
        assert.equal(l, left)
        assert.deepEqual([a, b, c, d], [world.at(z, l), world.at(z, r), world.at(end, r), world.at(end, l)])
        panels++
        left = r
      },
    }, world, w, p, 0, 0, null)
    assert.equal(left, 8)
    assert.ok(panels >= 24 && charged)
  }
})

test('low and manual cameras fit the turning axles and helmet through the wall and roof on phone and desktop', () => {
  const w = race('magnetic'), [p] = w.players
  const s = w.track.sites.find(site => site.kind === 'coil')
  for (const width of [320, 1280]) for (const yaw of [0, Math.PI / 2, Math.PI, -2.1]) {
    for (const x of [-1, -.53, 0, .53, .94, 1]) for (const t of [.07, .2, .26, .5, .77, .92]) {
      p.x = x
      p.d = s.d + t * spaceLength(s)
      const world = view(w, p, width, yaw, 1)
      const { space } = routed(world, w.track, p)
      const [right, up, forward] = space.frame(p.d).axes
      const origin = space.at(p.d, p.x * roadHalfWidth)
      for (const h of [0, 4.1]) for (const side of sides) for (const axle of sides) {
        const [a, b, z] = origin.map((v, i) =>
          v + h * up[i] + (h ? 1.28 : 2.18) * (side * right[i] + axle * forward[i]))
        const u = (a - world.bank * b) * world.lens / z
        const y = world.horizon - (b + world.bank * a) * world.lens / z
        assert.ok(z > 0 && Math.abs(u) < width / 2 && y > 0 && y < 720, [width, yaw, x, t, u, y].join(', '))
      }
    }
  }
})
