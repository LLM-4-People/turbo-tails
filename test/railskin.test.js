import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor, chaseFrame, projector, rigs } from '../public/camera.js'
import { environment, visibility } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { sceneCoverage } from '../public/gpu.js'
import { renderRuns, runs } from '../public/monuments.js'
import { landmarks } from '../public/wildways.js'

// Every cut edge needs a matching, oppositely wound edge, including
// the join between consecutive rail sections on a bend.
function closed(faces, count, edge) {
  assert.equal(faces.length, count)
  const edges = new Set()
  for (const face of faces) for (let i = 0; i < face.length; i++) {
    const a = face[i], b = face[(i + 1) % face.length]
    if (edge && !edge(a, b)) continue
    assert.notDeepEqual(a, b)
    if (!edges.delete(b + '/' + a)) {
      assert.ok(!edges.has(a + '/' + b))
      edges.add(a + '/' + b)
    }
  }
  assert.equal(edges.size, 0)
}

test('beam and rail solids enclose both sides and share joints, while paint stays flush', () => {
  const groups = [[], [], [], []]
  const draw = { quad(a, b, c, d, id) { groups[id].push([a, b, c, d]) } }
  let samples = 0
  const world = {
    frame(z, scratch) {
      samples++
      return Object.assign(scratch, { x: z * .2, y: z * .05, z, s: Math.sin(z), c: Math.cos(z) })
    },
  }
  const build = ({ beam, rail }, z) => {
    beam(-2, 4, 3, 6, z, .75, 2, 0)
    rail(9, 4, z, 8, 6, z + 3, -.25, .21, 1)
    rail(-8, 1, z, -9, 2, z + 1, .35, .18, 2, -34, 1)
    rail(-9, 2, z + 1, -8, 3, z + 2, .35, .18, 2, -34, 2)
    beam(-2, 4, 3, 6, z, .25, 0, 3)
    rail(9, 4, z, 8, 6, z + 3, 0, .11, 3)
  }
  renderRuns(draw, world, { track: { length: 900 } }, { d: 0 }, 0, 0, [[7.5, 4, 10, build]])
  closed(groups[0], 6)
  closed(groups[1], 6)
  closed(groups[2], 10)
  assert.equal(groups[3].length, 2)
  assert.ok(samples <= 11)
})

function shot(w, run, yaw, inspect) {
  const [p] = w.players
  const camera = cameraFor(w.track, p)
  const rig = chaseFrame({ mix: rigs[0], x: yaw, y: .1, field: 1 }, 960, 600, 9, 250, 294, camera)
  const world = projector(w, p, camera, rig.lens, 960, 0, undefined, rig)
  world.sideLimit = .54 * 960 / rig.lens
  world.layout = environment(w.track, w.seed)
  const draw = {
    billboard() {},
    distance: (gap, limit) => visibility(gap, limit, world) > 0,
    quad(a, b, c, d, color, m, uv) {
      if (uv) inspect([a, b, c, d], m, uv, world)
    },
  }
  renderRuns(draw, world, w, p, world.start, 0, [run])
}

test('the neon arcade exposes a solid light channel from both sides and behind', () => {
  const w = createGame(145, { circuit: 2, laps: 3 }, [{}])
  const [p] = w.players
  const run = runs[2][4]
  p.d = run[0] + run[1] / 2
  for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    let visible = 0
    const faces = []
    shot(w, run, yaw, (face, m, uv, world) => {
      if (m !== -1) return
      faces.push(face)
      if (sceneCoverage(world, ...face, m) > .6 &&
          face.every(([x, , z]) => z > 1 && Math.abs(x) < world.sideLimit * z)) visible++
    })
    assert.ok(visible >= 4)
    // The long edges form a closed tube. Both ends disappear into the
    // ribs, so no duplicate end caps should cover their neon stripes.
    for (let i = 0; i < faces.length; i += 4) {
      const [near, far, floor, top] = faces.slice(i, i + 4)
      assert.deepEqual(floor, [near[1], near[0], far[1], far[0]])
      assert.deepEqual(top, [near[3], near[2], far[3], far[2]])
      assert.ok(Math.hypot(...near[0].map((x, i) => x - far[1][i])) > .2)
    }
  }
})

test('the furnace vents stay mounted on the straight pier through a bend', () => {
  const w = createGame(12345, { circuit: 10, laps: 3 }, [{}])
  const [run] = landmarks(w.track, environment(w.track, w.seed)).route
  w.players[0].d = run[0] + run[1] * .4 + 6
  const walls = [], slats = []
  shot(w, run, Math.PI / 2, (face, m, uv) => {
    if (uv[2] === 27 && uv[3] === 8) walls.push(face)
    if (m === -1 && uv[3] === .53) slats.push(...face)
  })
  assert.ok(slats.length)
  for (const [x, , z] of slats) {
    const gap = Math.min(...walls.map(([a, , , d]) => {
      const u = d[0] - a[0], v = d[2] - a[2]
      return Math.abs((x - a[0]) * v - (z - a[2]) * u) / Math.hypot(u, v)
    }))
    assert.ok(gap > .029 && gap < .031)
  }
})

test('both metro flanks have glass and the sealed cab stays level across a bend', () => {
  const [run] = runs[2]
  function sample(t, yaw, simple) {
    let frame, samples = 0, deck = -Infinity, light
    const world = {
      frame(z) {
        samples++
        const turn = yaw + z * .07
        return frame = { x: 21, y: z * .25, z, s: Math.sin(turn), c: Math.cos(turn) }
      },
    }
    const local = ([x, y, z]) => {
      const f = frame
      return [(x-f.x)*f.c - (z-f.z)*f.s, y-f.y, (x-f.x)*f.s + (z-f.z)*f.c]
    }
    const hull = [], glass = [], gangways = []
    const draw = {
      simple, distance: () => true, billboard(p) { light = local(p) },
      quad(a, b, c, d, color, m, uv) {
        const face = [a, b, c, d].map(local)
        if (!uv) hull.push(face)
        else if (color === 0x232452) gangways.push(face)
        else if (color === 0x18a0fa) glass.push(face)
        else if (m === -34 && uv[2] > 150) deck = Math.max(deck, ...face.map(p => p[1]))
      },
    }
    renderRuns(draw, world, { track: { id: 2, length: 1800 } }, { d: 42 }, 0, t, [run])
    assert.equal(samples, 1)
    const points = hull.flat()
    assert.ok(points.every(([x, y]) => Math.abs(x) <= 79.001 && y >= deck - 1e-7))
    assert.ok(points.some(p => Math.abs(p[1] - deck) < 1e-7))
    return { hull, glass, light, points, gangways }
  }
  const first = sample(97, 0, false)
  closed(first.hull, 7 * 18 + 30)
  closed(first.gangways, 6 * 4, (a, b) => Math.abs(a[0] - b[0]) > .9)
  assert.equal(first.glass.length, 7 * 6 * 2)
  for (let i = 0; i < first.glass.length; i += 2) {
    const [a, b] = first.glass.slice(i, i + 2)
    assert.ok(a.every(p => p[2] < -1.85) && b.every(p => p[2] > 1.85))
  }
  const tip = Math.max(...first.points.map(p => p[0]))
  assert.ok(first.light[0] > tip && first.light[0] - tip < .1)
  assert.ok(first.points.filter(p => p[0] > tip - .1).every(p => Math.abs(p[2]) < 1.1))
  const moved = sample(98, Math.PI * .87, true)
  closed(moved.hull, first.hull.length)
  for (const [i, [x, y, z]] of moved.points.entries()) {
    const [u, v, w] = first.points[i]
    assert.ok(Math.hypot(x-u-.54, y-v, z-w) < 1e-7)
  }
  // Truncation happens within the station, including during a wrap.
  for (const t of [0, 116, 178, 370, 375]) sample(t, Math.PI, false)
})

test('the aqueduct sun has a solid back and the arcade closes both roof margins', () => {
  const world = { frame: z => ({ x: 0, y: 0, z, c: 1, s: 0 }) }
  function visit(run, quad) {
    const draw = { quad, distance: () => true, atlas: { foliage: [] }, billboard() {} }
    renderRuns(draw, world, { track: { length: 1800 } }, { d: 0 }, 0, 0, [run])
  }
  const rays = []
  visit(runs[0][1], (a, b, c, d, color) => {
    if ([0xffc230, 0xf58c25, 0xe77224].includes(color)) rays.push([...new Set([a, b, c, d])])
  })
  closed(rays, 66)
  const roof = []
  const along = (a, b) => Math.abs(a[2] - b[2]) > 8
  visit(runs[2][1], (a, b, c, d, color, m, uv) => {
    if (!uv && along(a, c)) roof.push([a, b, c, d])
  })
  // The hoop at each end seals the transverse seams.
  closed(roof, 9 * (2 * 16 + 2), along)
})
