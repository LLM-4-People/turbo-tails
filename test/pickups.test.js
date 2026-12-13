import test from 'node:test'
import assert from 'node:assert/strict'
import { roadHalfWidth } from '../public/branches.js'
import { reactions } from '../public/festival.js'
import { beacon } from '../public/hazard-art.js'
import { faceAxis } from '../public/mesh.js'
import { bonus, boulder, emblem } from '../public/pickups.js'

const at = (d, x, h = 0) => [x, h, d]
const extent = values => Math.max(...values) - Math.min(...values)

// Copy immediate vertices just as the renderer would. A retained drawing
// target can also omit vectors and keep its own independent references.
function collect(render, vectors) {
  const faces = [], lights = []
  render({
    vectors,
    billboard(p, w, h, image, color, alpha, m) {
      assert.equal(image, undefined)
      assert.ok(m === -4 || m === -9)
      lights.push([m, ...p, w, h, color, alpha])
    },
    quad(a, b, c, d, color, m = -1, uv, alpha = 1, ...normals) {
      assert.notEqual(m, -2)
      const points = [a, b, c, d]
      for (const p of points) assert.ok(p.every(Number.isFinite))
      const grain = m === -32 || m === -42 || m === -46
      for (const n of normals)
        assert.ok(grain ? n.every(Number.isFinite) : Math.abs(Math.hypot(...n) - 1) < 1e-6)
      const texture = grain ? normals.map(n => n.slice()) : undefined
      faces.push({ points: vectors ? points.map(p => p.slice()) : points, color, m, alpha, texture })
    },
  })
  const solid = faces.filter(f => f.m !== -4 && f.m !== -8)
  return { faces, lights, solid }
}

test('both renderers get grounded 3D pickups and traps at either detail level', () => {
  const vectors = []
  const types = ['box', 'star', 'rock', 'cone', 'moving', 'gum', 'geyser', 'boost', 'ramp', 'gold', 'frost']
  for (const type of types) for (const depth of [14, 29, 86]) for (const compact of [false, true]) {
    const grade = (x, z) => .092 * x - .08 * z
    const road = { compact, at: (z, x, h = 0) => [x, h + grade(x, z), z] }
    const item = Object.freeze({ type, x: .41, d: depth })
    const draw = target => bonus(target, road, item, 47)
    const { faces, lights, solid } = collect(draw, vectors)
    assert.deepEqual(solid, collect(draw).solid)
    if (type === 'frost') {
      const spans = solid.filter((face, i) => !i || face.m !== solid[i - 1].m)
      assert.deepEqual(spans.map(face => face.m), [8, -5], 'one sheet pass, then one rim pass')
    }
    const points = solid.flatMap(f => f.points)
    const heights = points.map(([x, y, z]) => y - grade(x, z))
    const hover = type === 'box' || type === 'star'
    assert.equal(Math.min(...heights) > 0, hover)
    if (type === 'rock') assert.ok(Math.min(...heights) > -.04)
    assert.ok(extent(heights) > .09)
    assert.ok(extent(points.map(p => p[2])) > .58)
    assert.ok(points.every(p => Math.abs(p[0] - item.x * roadHalfWidth) < 1.85))
    if (hover) {
      assert.ok(faces.some(f => f.m === -4))
      assert.ok(faces.some(f => f.m === -8))
      assert.ok(lights.some(([m]) => m === -9))
    }
    const distant = depth > 37 || (compact && depth > 19)
    assert.ok(faces.length + lights.length < (distant ? 100 : 300))
  }
})

test('the turning pearl retains a broad, upright question and separate dot across camera bearings', () => {
  const vectors = []
  for (const depth of [9, 77]) for (const side of [-1, 0, 1]) {
    const space = { at: (d, x, h) => [x + side * depth * .74, h - depth * .31, d] }
    const render = t => collect(draw => bonus(draw, space, { type: 'box', x: 0, d: depth }, t), vectors)
    for (const t of [12, 71, 118]) {
      const { solid, lights } = render(t)
      const [, x, y, z] = lights.find(([m]) => m === -9)
      const letters = solid.filter(f => f.m === -1 && f.color > 0xf0f0f0).flatMap(f => f.points)
      const width = letters.map(([u,, d]) => (u / d - x / z) * depth)
      const height = letters.map(([, v, d]) => (v / d - y / z) * depth)
      assert.ok(extent(width) > 1.1 && extent(height) > 1.5)
      const dot = height.filter(h => h < -.39)
      assert.ok(dot.length && Math.max(...dot) < Math.min(...height.filter(h => h >= -.39)) - .07)
      for (const p of letters) assert.ok(p[0] * x + p[1] * y + p[2] * z < x * x + y * y + z * z)
    }
    const first = render(21)
    assert.notDeepEqual(render(37).solid, first.solid)
    assert.deepEqual(render(21), first)
  }
})

test('the pearl has a luminous rim, paired highlights and raised lettering set into a closed shell', () => {
  for (const d of [10, 70]) for (const t of [0, 8, 19, 76]) {
    const vectors = [], near = d < 37
    const space = { at: (d, x) => [x, 0, d] }
    const { faces, lights, solid } = collect(draw => bonus(draw, space, { type: 'box', d, x: 0 }, t), vectors)
    const shell = [], roots = new Map()
    const radius = Math.max(...solid.flatMap(f => f.points.map(p => p[0])))
    let luminous = 0
    for (const { points, m, color } of solid) {
      const rim = m === -1 && points.every(([x, y]) => Math.hypot(x, y) > radius * .74)
      if (rim) {
        assert.ok((color & 255) >= 240 && ((color >> 8) & 255) >= 210)
        luminous++
      }
      if (rim || m === -5) shell.push(points)
      let from = points.at(-1)
      for (const to of points) {
        const a = from.join(), b = to.join()
        if (a !== b && !roots.delete(b + '/' + a)) {
          assert.ok(!roots.has(a + '/' + b))
          roots.set(a + '/' + b, [from, to])
        }
        from = to
      }
    }
    assert.ok(luminous >= 12 && roots.size > 0)
    const sockets = new Set([...roots.values()].flat())
    // Every exposed edge must be buried behind every facet of the
    // convex lens, including the dot and the two ends of the hook.
    for (const [a, b, c, e] of shell) {
      const check = (x, y, z) => {
        const inside = -x * a[0] - y * a[1] + z * (d - a[2])
        for (const [u, v, w] of sockets)
          assert.ok(inside * (x * (u - a[0]) + y * (v - a[1]) + z * (w - a[2])) > 0)
      }
      faceAxis(a, b, c, c, check)
      faceAxis(a, c, e, e, check)
    }
    const rays = lights.filter(([m,,,, w, h]) => m === -4 && (w > h * 3 || h > w * 3))
    assert.equal(rays.length, near ? 2 : 0)
    assert.ok(faces.length + lights.length <= (near ? 295 : 97))
    assert.ok(vectors.length <= (near ? 300 : 80))
  }
})

test('stun stars and gantry badges use the same solids without an icon atlas', () => {
  const stars = collect(draw => reactions(draw, { at }, { d: 18, x: 0, stun: 1, stamp: 0 }, 100))
  assert.equal(stars.lights.length, 7)
  assert.ok(stars.solid.length > 70 && stars.solid.length < 160)
  for (const fast of [true, false]) {
    const mark = collect(draw => emblem(draw, at, 24, [3, 14, 23], fast, 84))
    assert.ok(mark.solid.length < 100)
    assert.ok(extent(mark.solid.flatMap(f => f.points.map(p => p[2]))) > 1.4)
  }
})

test('flying rocks have varied rounded profiles and local grain fixed to the tumbling stone', () => {
  const vectors = []
  const rock = (r, z, roll, hot) =>
    collect(draw => boulder(draw, [0, 4, z], r, roll, hot, .45), vectors).solid
  const profiles = []
  for (const [r, hot] of [[.95, false], [1, false], [1.08, true]]) {
    const frame = rock(r, 15, .76, hot)
    const next = rock(r, 15, .97, hot)
    assert.ok(frame.every(f => f.m === (hot ? -42 : -32) && f.alpha === .45))
    assert.notDeepEqual(next[0].points, frame[0].points)
    assert.deepEqual(next.map(f => f.texture), frame.map(f => f.texture))
    const radii = frame.flatMap(f => f.points.map(([x, y, z]) => Math.hypot(x, y - 4, z - 15) / r))
    assert.ok(Math.min(...radii) > .74 && Math.max(...radii) < 1.26)
    assert.ok(extent(radii) > .1)
    profiles.push(Math.round(Math.max(...radii) * 1000))
    assert.ok(frame.length < 180 && rock(r, 30, 1, hot).length < 100 && rock(r, 90, 1, hot).length < 20)
  }
  assert.equal(new Set(profiles).size, profiles.length)
})

test('turn markers and hazard beacons have a solid housing and clear inward arrows', () => {
  for (const side of [-1, 1]) for (const time of [undefined, 0]) {
    const { solid } = collect(draw => beacon(draw, at, 0, side, time))
    const points = solid.flatMap(f => f.points)
    const board = points.filter(p => p[1] > 2)
    assert.ok(extent(board.map(p => p[2])) > .3)
    const front = Math.min(...points.map(p => p[2]))
    const arrows = solid.filter(f => f.points.every(p => p[2] === front))
    assert.equal(arrows.length, time === undefined ? 4 : 6)
    for (const { points: [tail,, tip] } of arrows) assert.ok((tail[0] - tip[0]) * side > .7)
    if (time === undefined) assert.ok(points.some(p => p[1] < 0))
  }
})
