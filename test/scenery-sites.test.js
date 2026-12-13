import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sky, water } from '../public/branches.js'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { archFloor, bankPoint, edgeProfile, environment, guardRail, vergeStart } from '../public/environment.js'
import { sections } from '../public/expansion.js'
import { createGame } from '../public/game.js'
import { renderRuns, runs } from '../public/monuments.js'
import { ravine } from '../public/ravine.js'
import { registerScenery, sceneryCanopy } from '../public/scenery-model.js'
import { skySection } from '../public/stratosphere.js'
import { diveSection } from '../public/submerge.js'
import { tunnels } from '../public/tunnels.js'

test('large foundations follow both slopes down to the shelf or the sea', () => {
  const at = (d, x, y) => [x, y + 3, d]
  for (const id of [0, 1, 2, 3, 4, 5]) for (const side of [-1, 1]) {
    const edge = edgeProfile(id)
    const layout = { edge, width: () => 16, height: (d, s, x) => s * x / 8 }
    const world = { layout, at, sea: -2 }
    const toe = edge.seaLevel ? world.sea : edge.shelf + 3
    const sample = x => bankPoint(world, 21, x * side)[1]
    assert.equal(sample(12), 3 + 1.5 * side)
    assert.equal(sample(16), 3 + 2 * side)
    for (const k of [.25, .75, 1, 2]) {
      const y = toe + (3 + 2 * side - toe) * Math.max(0, 1 - k)
      assert.ok(Math.abs(sample(16 + k * edge.taper) - y) < 1e-9)
    }
  }
})

test('roadside roots follow the entire bank face across the bend cutoff', () => {
  const w = createGame(389, { circuit: 8, laps: 3, power: 2 }, [{}])
  const p = Object.assign(w.players[0], { d: 251, v: 62, x: 0 })
  const layout = environment(w.track, w.seed)
  for (const x of [0, 1.2, Math.PI]) {
    const camera = cameraFor(w.track, p)
    if (x) camera.chase = { mix: rigs[0], field: 1, x }
    const world = raceView(w, p, camera, 1280, 0)
    world.layout = layout
    const d = 258
    assert.ok(Math.abs(world.frame(d).slope) > .08)
    for (const s of [-1, 1]) {
      const width = layout.width(d, s)
      const edge = r => world.at(d, s * r, layout.height(d, s, r))
      const a = edge(vergeStart), b = edge(width)
      const out = []
      for (const r of [vergeStart, 9.5, world.bankLimit, 13.2, width - .1, width]) {
        const point = bankPoint(world, d, s * r, out)
        assert.equal(point, out)
        for (let k = 0; k < 3; k++) {
          const target = a[k] + (b[k] - a[k]) * (r - vergeStart) / (width - vergeStart)
          assert.ok(Math.abs(point[k] - target) < 1e-8, 'root left the rendered bank at ' + s * r)
        }
      }
    }
  }
})

test('terracotta planter rims surround the roots on both banks, including in compact views', () => {
  const site = runs[0][0]
  const atlas = { foliage: registerScenery('foliage', Array.from({ length: 3 }, () => [.1, .2, .3, .4])) }
  const w = { seed: 7, track: { id: 0, length: 2200 } }
  for (const compact of [false, true]) for (const side of [-1, 1]) {
    const world = { compact, frame: d => ({ x: 0, y: 0, z: d - site[0], c: 1, s: 0 }) }
    const roots = [], rim = []
    const quad = (a, b, c, d, color, m) => {
      if (side * a[0] < 0 || Math.abs(a[2]) > 3) return
      if (m === -34 && b[1] < 4 && c[1] === 4) rim.push([c, d])
      if (m === -10) for (const p of [a, b, c, d]) if (p[1] === 4) roots.push([...p])
    }
    renderRuns({ atlas, distance: () => true, quad }, world, w, { d: 0 }, 0, 97, [site])
    assert.ok(rim.length >= 6 && roots.length > 0)
    for (const [a, b] of rim) {
      assert.ok(a[0] * side > guardRail)
      for (const p of roots) {
        const area = (b[0]-a[0])*(p[2]-a[2]) - (b[2]-a[2])*(p[0]-a[0])
        assert.ok(area > 0)
      }
    }
  }
})

test('scenery on structures and along air, sea and jump routes stays fixed during an orbit', () => {
  const tiles = (name, x, length) => registerScenery(name,
    Array.from({ length }, (_, i) => [x, i / 10, x + .1, i / 10 + .08]))
  const atlas = {
    wilds: tiles('wilds', .1, 9), foliage: tiles('foliage', .3, 9),
    places: tiles('places', .5, 6), props: tiles('props', .7, 6),
  }
  const cells = Object.values(atlas).flat()
  const canopy = sceneryCanopy(atlas.wilds[8])
  const track = { id: 0, length: 2200 }
  const w = { seed: 77, track, tick: 23 }, p = { d: 0 }
  const section = { start: 24, end: 324, phase: 0, shape: 1, side: 1, peak: 14 }
  const grove = { track: { id: 5, tunnels: [{ start: 120, end: 204 }] } }
  function render(yaw, compact) {
    const s = Math.sin(yaw), c = Math.cos(yaw)
    const world = {
      frame: d => ({ x: s * d, y: 0, z: c * d, s, c }),
      at: (d, x, h = 0) => [s * d + c * x, h, c * d - s * x],
      layout: { edge: edgeProfile(0), width: () => 18, height: () => .23 },
      sideLimit: 10, sea: -1.56, immersion: .25, compact,
    }
    const vertices = []
    let depth, cropped, source
    const draw = {
      atlas, distance: () => true,
      billboard(pos, width, height, uv) {
        assert.ok(!cells.includes(uv) && uv !== canopy)
      },
      quad(a, b, e, f, color, m, uv, alpha) {
        if (m !== -10) return
        if (source === 'water') assert.equal(alpha, 1 - world.immersion)
        if (source === 'tunnel' && color !== 0xffffff) {
          cropped = true
          assert.ok(uv[1] >= canopy[1] && uv[3] <= canopy[3])
        }
        let prev
        for (const [x, y, z] of [a, b, e, f]) {
          const across = c * x - s * z, along = c * z + s * x
          if (source === 'flowers') assert.ok(Math.abs(across) > guardRail || y >= archFloor)
          if (prev !== undefined && Math.abs(along - prev) > .01) depth = true
          vertices.push(across, y, along)
          prev = along
        }
      },
    }
    const sites = {
      flowers: () => renderRuns(draw, world, w, p, 0, 97, [runs[0][0]]),
      grove: () => renderRuns(draw, world, w, p, 0, 97, [sections[2][1]]),
      ravine: () => ravine(draw, world, track, 123, 97, { start: 120, end: 156 }),
      sky: () => skySection(draw, world, w, p, 99, { ...section, kind: sky }, 97),
      water: () => diveSection(draw, world, w, p, 78, { ...section, kind: water }, 97),
      tunnel: () => tunnels(draw, world, grove, p, 0, 97),
    }
    for (source of Object.keys(sites)) {
      depth = false
      sites[source]()
      assert.ok(depth, source)
    }
    assert.ok(cropped)
    return vertices
  }
  for (const compact of [false, true]) {
    const front = render(0, compact), side = render(.54, compact)
    assert.equal(side.length, front.length)
    assert.ok(front.every((v, i) => Math.abs(v - side[i]) < 1e-8))
  }
})
