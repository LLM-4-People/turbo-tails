import assert from 'node:assert/strict'
import test from 'node:test'
import { glacier, sky, junction, water } from '../public/branches.js'
import { glacierSection } from '../public/blizzard.js'
import { laneMark, roadFork } from '../public/divide.js'
import { gantry } from '../public/gantry.js'
import { cameraFor, chaseFrame, createRaceView, projector, raceView, rigs } from '../public/camera.js'
import { environment, labelVisibility, objectVisibility, viewBounds, visibility } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { rampLength } from '../public/gaps.js'
import { createVehicle } from '../public/vehicle.js'
import { drawActors, sceneCoverage, surroundings } from '../public/gpu.js'
import { sight, visibleObjects } from '../public/track.js'

const rear = Math.PI, side = rear / 2
const orientation = yaw => ({ orbit: true, rear: 9, cos: Math.cos(yaw), sin: Math.sin(yaw) })

test('each renderer can reuse a finished seat without changing a single projected coordinate', () => {
  const w = createGame(333, { circuit: 8, laps: 3 }, [{}, {}])
  const render = createRaceView(), independent = createRaceView(), history = new WeakMap()
  let first, point, held, saved
  for (const [i, x] of [0, side, rear, 0].entries()) {
    const p = w.players[i % 2]
    Object.assign(p, { d: 251.125 + i * 17, v: 33 + i * 9, lateral: i - 1 })
    w.tick++
    const camera = cameraFor(w.track, p)
    if (x) camera.chase = { mix: rigs[0], x, y: .1, field: 1 }
    const expected = raceView(w, p, camera, 640, 0, history)
    const view = render(w, p, camera, 640, 0)
    const origin = view.frame(-Infinity)
    const v = view.at(p.d, 2, 1)
    if (!i) {
      first = origin
      point = v
      const other = independent(w, p, camera, 640, 0)
      held = [other.frame(-Infinity), other.at(p.d, 2, 1)]
      saved = structuredClone(held)
    }
    assert.equal(origin, first)
    assert.equal(v, point)
    assert.deepEqual(v, expected.at(p.d, 2, 1))
    assert.notEqual(view.at(p.d, 2, 1), v)
    for (const d of [-Infinity, p.d, p.d + .25, Infinity]) {
      assert.deepEqual(view.frame(d), expected.frame(d))
      const out = []
      assert.equal(view.vergeAt(d, 14, .3, out, 22), out)
      assert.deepEqual(out, expected.vergeAt(d, 14, .3, undefined, 22))
    }
    assert.deepEqual(held, saved)
  }
})

test('turning the camera transfers sight between directions without drawing two full tracks', () => {
  const d = -7.9
  const neutral = viewBounds(d)
  assert.equal(neutral.start, Math.floor((d - 12) / 3) * 3)
  assert.equal(neutral.end, Math.ceil((d + sight) / 3) * 3)
  const front = viewBounds(d, orientation(0))
  const back = viewBounds(d, orientation(rear))
  assert.equal(back.behind, sight)
  assert.equal(back.ahead, front.behind)
  for (let i = 0; i <= 90; i++) {
    const yaw = rear * i / 90
    const view = { ...viewBounds(d, orientation(yaw)), orbit: true }
    assert.equal(view.start, viewBounds(d, orientation(-yaw)).start)
    assert.equal(view.end, viewBounds(d, orientation(-yaw)).end)
    assert.ok(view.end - view.start < sight * 1.4)
    assert.ok(view.start <= d - view.behind && view.end >= d + view.ahead)
    assert.equal(visibility(view.end - d, sight, view), 0)
    assert.equal(visibility(view.start - d, sight, view), 0)
    assert.equal(visibility(-9, sight, view), 1)
    assert.equal(visibility(9, sight, view), 1)
    if (i === 45) assert.ok(Math.min(view.ahead, view.behind) > sight / 2)
  }
})

test('a rear look includes live rows behind the kart while forward planning and pickups stay unchanged', () => {
  const w = createGame(299, { circuit: 1 }, [{}])
  const [p] = w.players
  Object.assign(p, { d: 120, boxD: 102, boxX: .4 })
  w.track.objects = [{ type: 'cone', d: 84, x: .2 }, { type: 'box', d: 102, x: .4 }, { type: 'box', d: 193, x: .1 }]
  w.track.rings = [{ type: 'ring', d: 96, x: .17 }]
  w.traps = [{ type: 'gum', d: 78, x: .31 }]
  w.event = -1
  const view = { ...orientation(rear), ...viewBounds(p.d, orientation(rear)) }
  const rows = world => {
    const seen = []
    visibleObjects(w, p, obj => seen.push(obj.d), sight, world)
    return seen.sort((a, b) => a - b)
  }
  assert.deepEqual(rows(), [193])
  assert.deepEqual(rows(view), [78, 84, 96])
  assert.deepEqual(rows(), [193])
  assert.equal(objectVisibility(w.track.rings[0], p, view), 1)
  assert.equal(labelVisibility({ ...p, d: 102 }, p, 60, 1, 18), 1)
  assert.equal(labelVisibility({ ...p, d: 102 }, p, 60, 0, 18), 0)
})

// Use the actual renderer entry points with a small in-memory drawing
// target. Both a split view and a second lap reuse the same course caches.
const tiles = Array(9).fill([0, 0, .09, .12])
const atlas = { foliage: tiles, props: tiles, places: tiles, wilds: tiles }
test('reusable scenery meshes never retain the seat’s borrowed camera points', () => {
  const w = createGame(333, { circuit: 8, laps: 3 }, [{}])
  const [p] = w.players
  const fork = w.track.forks[0]
  const ice = w.track.voyages.find(f => f.kind === glacier)
  const render = createRaceView()
  for (const feature of [null, fork, ice]) {
    p.d = feature?.start ?? 0
    const world = render(w, p, cameraFor(w.track, p), 640, 0)
    world.layout = environment(w.track, w.seed)
    world.sideLimit = 1
    const { at } = world, borrowed = new Set()
    world.at = (d, x, y, out) => {
      const point = at(d, x, y, out)
      if (!out) borrowed.add(point)
      return point
    }
    const draw = { atlas, quad() {}, billboard() {}, vectors: [] }
    if (!feature) gantry(draw.quad, world.at, w, 0, 0, 0, false, draw.vectors)
    else if (feature === fork) roadFork(draw, world, w, p, fork.start, fork, 0)
    else for (let d = ice.start; d < ice.start + 60; d += 3) glacierSection(draw, world, w, p, d, ice, 0)
    assert.ok(draw.vectors.length)
    assert.ok(draw.vectors.every(v => !borrowed.has(v)))
  }
})

function scene(w, yaw, simple = false) {
  const [p] = w.players
  const camera = cameraFor(w.track, p)
  const width = 960
  const rig = chaseFrame({ mix: rigs[0], x: yaw, y: .1, field: 1 }, width, 600, 9, 250, 294, camera)
  const world = projector(w, p, camera, rig.lens, width, 0, undefined, rig)
  world.layout = environment(w.track, w.seed)
  world.sideLimit = width * .54 / rig.lens
  world.compact = simple
  const sections = [], racers = [], lamps = [], cliffs = [], bridges = [], ice = []
  const road = Symbol('road')
  let faces = 0, skyline
  const draw = {
    atlas, simple, vehicle: createVehicle(),
    backdrop() {
      skyline = faces
      return skyline
    },
    corners: Array.from({ length: 4 }, () => [0, 0, 0]),
    material(track, z) { sections.push(z); return road },
    distance(gap, limit) { return visibility(gap, limit, world) > 0 },
    coverage() {},
    fade() {},
    driver(body, actor) { racers.push(actor.id) },
    billboard() {},
    quad(a, b, c, d, tint, material, uv, alpha, local) {
      // Only the distant outcrops can precede the light passes.
      if (skyline === undefined) assert.equal(material, -47)
      faces++
      if (material === road && !junction(w.track, uv[1])) {
        const [left, z, right, end] = uv
        assert.deepEqual([a, b, c, d],
          [world.at(z, left), world.at(z, right), world.at(end, right), world.at(end, left)])
      }
      if (material === -27) lamps.push(a[2])
      if (material === 12) ice.push(uv[1])
      if (material === -61 && uv?.[0] === -2) bridges.push(a[2])
      if (material === -61 && uv?.[0] === -1 && local?.every(v => v === 0)) cliffs.push(a[2])
      if (!Number.isFinite(a[0] + b[1] + c[2] + d[0])) assert.fail('non-finite geometry')
    },
  }
  const castStart = surroundings(draw, world, w, p, 151)
  assert.equal(castStart, skyline)
  assert.ok(castStart >= 0 && castStart < faces)
  const labels = drawActors(draw, world, w, p, 151, camera, width, rig.horizon, 0)
  return { sections, racers, lamps, labels, bridges, cliffs, ice }
}

test('a tunnel behind the driver and a following rival appear in both rendering paths', () => {
  const w = createGame(38, { circuit: 0, laps: 2 }, [{}, {}])
  const [p, follower] = w.players
  w.players.length = 2
  const exit = w.track.tunnels[0].end
  Object.assign(p, { d: exit + 50, x: 0 })
  Object.assign(follower, { d: p.d - 17, x: .28 })
  const front = scene(w, 0)
  assert.deepEqual(front.racers, [p.id])
  for (const simple of [true, false]) {
    const back = scene(w, rear, simple)
    assert.ok(back.lamps.some(z => z > 45))
    assert.ok(back.sections.includes(exit - 9))
    assert.deepEqual(back.racers, [follower.id, p.id])
    assert.ok(back.labels.some(label => label.driver === follower && Number.isFinite(label.x + label.y)))
    const across = scene(w, side, simple)
    assert.ok(across.sections.some(z => z < p.d - 30))
    assert.ok(across.sections.some(z => z > p.d + 30))
  }
  assert.deepEqual(scene(w, 0), front)
})

test('a rear view sees the takeoff cliff, the valley turns with the lens and snow extends back across the lane', () => {
  const w = createGame(333, { circuit: 8, laps: 3 }, [{}])
  const [p] = w.players
  w.players.length = 1
  const lift = w.track.voyages.find(f => f.kind === sky)
  const slope = w.track.voyages.find(f => f.kind === glacier)
  for (const simple of [true, false]) {
    Object.assign(p, { d: lift.start + 82, route: sky })
    const front = scene(w, 0, simple)
    const back = scene(w, rear, simple)
    assert.ok(back.cliffs.some(z => z > 55))
    assert.ok(front.bridges.length > 0 && back.bridges.length > 0)
    assert.ok(front.bridges.every(z => z > 0))
    assert.ok(back.bridges.every(z => z < 0))
    Object.assign(p, { d: slope.end + 35, route: 0 })
    assert.ok(scene(w, rear, simple).ice.includes(slope.end - 72))
    assert.equal(scene(w, 0, simple).ice.length, 0)
  }
})

test('terrain grain follows sloping banks across both mouths of every terrain change', () => {
  const w = createGame(3, { circuit: 9, laps: 3 }, [{}])
  const { track } = w, p = w.players[0], layout = environment(track, w.seed)
  const sections = [track.forks[1], ...[water, glacier].map(kind => track.voyages.find(f => f.kind === kind))]
  const joints = [track.gaps[0].start - rampLength, ...sections.flatMap(f => [f.start, f.end])]
  for (const z of joints) for (const compact of [false, true]) {
    const world = {
      start: z - 3, end: z + 3, layout, sea: compact ? -9 : -3, sideLimit: Infinity, compact,
      frame: d => ({ z: d - z + 8, x: 0, y: 0, c: 1, s: 0 }),
      distance: d => d - z + 8,
      at: (d, x, y = 0) => [x, y, d],
    }
    const edge = []
    const draw = {
      simple: true, atlas, billboard() {}, material() { return 0 },
      corners: Array.from({ length: 4 }, () => [0, 0, 0]),
      distance(gap, limit) { return limit === undefined },
      quad(a, b, c, d, color, m, uv) {
        if (m !== layout.edge.verge && m !== layout.edge.beach) return
        if (uv[1] === z) edge.push([a[0], uv[0]], [b[0], uv[2]])
        if (uv[3] === z) edge.push([d[0], uv[4]], [c[0], uv[5]])
      },
    }
    p.d = z
    surroundings(draw, world, w, p, 0, 0, null)
    for (const side of [-1, 1]) {
      const width = layout.width(z, side), span = layout.edge.taper
      const drop = layout.height(z, side, width) - layout.edge.shelf + track.height[z]
      const lip = edge.filter(([x]) => Math.abs(x - side * width) < 1e-6)
      assert.ok(lip.length >= 4)
      for (const [, u] of lip) {
        const verge = (side * u - 9) / (width - 9)
        const beach = (width + span - side * u) / Math.hypot(span, drop)
        assert.ok(Math.abs(verge - Math.max(beach, Math.SQRT1_2)) < 1e-6)
      }
    }
  }
})

test('both shoulders share their profile, lighting and fixed anchors through detail changes', () => {
  const w = createGame(12345, { circuit: 5, laps: 3 }, [{}])
  const [p] = w.players, start = 156
  const layout = environment(w.track, w.seed)
  function section(compact, direction, depth) {
    const z = d => depth + direction * (d - start)
    const world = {
      compact, start, end: start + 6, layout, sea: -2, sideLimit: Infinity,
      frame: d => ({ z: z(d) }),
      distance: d => z(d),
      at: (d, x, y = 0) => [x, y, z(d)],
    }
    const near = new Set(), far = new Set()
    const road = Symbol('pavement'), lines = []
    let strips = 0, post = 0
    const draw = {
      simple: true, atlas, billboard() {}, material() { return road },
      corners: Array.from({ length: 4 }, () => [0, 0, 0]),
      distance(gap, limit) { return limit === undefined },
      quad(a, b, c, d, color, material, uv) {
        if (material === road) {
          const [l, from, r, to] = uv
          assert.deepEqual([a, b, c, d], [
            world.at(from, l), world.at(from, r), world.at(to, r), world.at(to, l),
          ])
          if (from === start) lines.push([l, r])
        }
        if (color === 0xffbf45) post = Math.abs(a[0] - b[0])
        if (material !== -11 || uv[3] - uv[1] !== 3) return
        const front = uv[1] === start
        const side = front ? near : far
        for (const pt of front ? [d, c] : [a, b]) side.add(pt.slice(0, 2).join())
        assert.deepEqual([a[1], b[1], c[1], d[1]], [uv[0], uv[2], uv[5] ?? uv[2], uv[4] ?? uv[0]])
        if (front) strips++
      },
    }
    surroundings(draw, world, w, p, 0, 0, null)
    assert.deepEqual(near, far)
    assert.deepEqual(lines, [[-8, -laneMark], [-laneMark, laneMark], [laneMark, 8]])
    const profile = [...near].map(pt => pt.split(',').map(Number))
    return { near, strips, post, profile }
  }
  // At most five centimetres per metre of camera travel, in either
  // direction, even on the very last row of an accent or bevel.
  const close = (a, b) => a.every(([x, y]) => b.some(([u, v]) => Math.hypot(u - x, v - y) < .05))
  for (const compact of [false, true]) for (const direction of [-1, 1]) {
    const { near: anchors, strips } = section(compact, direction, 170)
    assert.equal(strips, 10)
    for (const s of [-1, 1]) {
      for (const [x, h] of [[8, 0], [8.74, .155], [9.58, .1], [9.11, -1.85],
        [9.24, .86], [9.35, .97], [9.69, .97]]) assert.ok(anchors.has([s * x, h].join()))
    }
    let previous = section(compact, direction, 55)
    assert.equal(previous.strips, 18)
    assert.ok(previous.post > .3)
    for (let d = 56; d <= 170; d++) {
      const current = section(compact, direction, d)
      for (const anchor of anchors) assert.ok(current.near.has(anchor))
      assert.ok(close(current.profile, previous.profile) && close(previous.profile, current.profile))
      assert.ok(Math.abs(current.post - previous.post) < .02)
      previous = current
    }
    assert.equal(previous.post, 0)
  }
})

test('a broadside strip skips work without losing a face inside the shadow margin', () => {
  const w = createGame(145, { circuit: 3 }, [{}])
  const [p] = w.players
  const layout = environment(w.track, w.seed)
  // Both calls use the same sideways projection. Switching the orbit
  // flag off leaves the reference clip to the individual faces.
  function view(orbit) {
    const world = {
      orbit, compact: false, start: -120, end: 81, layout, sea: -2,
      radius: 10, eye: 3, plane: [-3, 0, 0], sin: 1, sideLimit: .42,
      frame: d => ({ x: 58 - d, z: 10 }),
      distance: () => 10,
      at: (d, x, y = 0) => [58 - d, y, 10 + x],
    }
    const visible = []
    let faces = 0
    const draw = {
      simple: true, atlas, billboard() {}, material() { return 0 },
      corners: Array.from({ length: 4 }, () => [0, 0, 0]),
      distance(gap, limit) { return limit === undefined },
      quad(a, b, c, d, color, material, uv) {
        faces++
        if (sceneCoverage(world, a, b, c, d, material))
          visible.push([a.slice(), b.slice(), c.slice(), d.slice(), color, material, uv?.slice()])
      },
    }
    surroundings(draw, world, w, p, 0, 0, null)
    return { faces, visible }
  }
  const full = view(false), clipped = view(true)
  assert.ok(clipped.visible.length)
  assert.equal(clipped.visible.length, full.visible.length)
  assert.deepEqual(clipped.visible, full.visible)
  assert.ok(clipped.faces < full.faces / 2)
})
