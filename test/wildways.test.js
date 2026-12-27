import assert from 'node:assert/strict'
import test from 'node:test'
import { archFloor, environment, guardRail, visibility } from '../public/environment.js'
import { renderRuns, surface } from '../public/monuments.js'
import { circuits, makeTrack } from '../public/track.js'
import { landmarks } from '../public/wildways.js'

// Unroll the centreline so the submitted faces are in road coordinates.
// Test both indexed triangles, including a beam spanning the entire road.
function clearance(a, b) {
  if (Math.min(a[1], b[1]) >= archFloor) return
  if (Math.abs(a[0]) <= guardRail) assert.ok(a[1] >= archFloor, a.join())
  for (const x of [-guardRail, guardRail]) {
    const u = (x - a[0]) / (b[0] - a[0])
    if (u > 0 && u < 1)
      assert.ok(a[1] + u * (b[1] - a[1]) >= archFloor, a.join() + ' to ' + b.join())
  }
}

const seed = 4321
const tracks = circuits.map((_, circuit) => makeTrack(seed, circuit))
  .filter(track => track.circuit > track.id && !track.world)

test('new course landmarks span a lap, fit their reserved sites and leave headroom', () => {
  const kinds = new Set()
  for (const track of tracks) {
    const { length } = track
    const layout = environment(track, seed)
    const plan = landmarks(track, layout)
    assert.equal(landmarks(track, layout), plan)
    assert.ok(plan.sites.every(site => site.height < 4 || plan.clear(site)))
    assert.ok(plan.route[0][0] < 100)
    assert.ok(plan.route.at(-1)[0] > length - 300)
    const world = {
      frame: z => ({ x: 0, y: 0, z, c: 1, s: 0 }),
      sea: -1.56,
    }
    const w = { track: { length }, seed }
    const tour = new Set()
    for (const run of plan.route) {
      const [start, len, , build] = run
      tour.add(build)
      assert.ok(layout.gates.every(g => g + 50 < start || start + len < g - 9))
      const faces = []
      let count = 0, insects = 0
      const check = p => {
        assert.ok(p.every(Number.isFinite))
        assert.ok(p[2] >= start && p[2] <= start + len)
      }
      const draw = {
        distance: visibility,
        quad(a, b, c, d) {
          count++
          check(a)
          check(b)
          check(c)
          check(d)
          faces.push([a, b, c, d])
        },
        billboard(p, width, height, uv, color, alpha, material) {
          count++
          check(p)
          if (track.id !== 5 || material !== -4) return
          // The little light must share the tail of a flying insect.
          // Bodies and wings can move under a fixed overhead structure.
          const body = faces.splice(-6)
          assert.equal(body.length, 6)
          assert.equal(body[0][0], p, 'a firefly glow needs its solid body')
          for (const face of body) for (const q of face) {
            assert.ok(q[1] > 2.4)
            assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < .6)
          }
          insects++
        },
      }
      renderRuns(draw, world, w, { d: start - 40 }, start - 53, start, [run])
      for (const [a, b, c, d] of faces) {
        clearance(a, b)
        clearance(b, c)
        clearance(c, d)
        clearance(d, a)
        clearance(a, c)
      }
      if (track.id === 5) assert.ok(insects === 39 || insects === 2 * 39)
      assert.ok(count > 0 && count < 1800 + 6 * insects)
    }
    assert.ok(tour.size >= 3)
    for (const build of tour) {
      assert.ok(!kinds.has(build))
      kinds.add(build)
    }
  }
})

test('moving scenery respects both the motion clock and route exclusions', () => {
  for (const track of tracks) {
    const layout = environment(track, seed)
    const { route } = landmarks(track, layout)
    const world = { frame: z => ({ x: 0, y: 0, z, c: 1, s: 0 }), sea: -1.56, compact: true }
    const w = { track: { length: track.length }, seed }
    const shot = t => {
      const sample = []
      const put = p => sample.push(...p)
      renderRuns({ distance: visibility, quad: put, billboard: put }, world, w, { d: 0 }, -12, t, route)
      return sample
    }
    const still = shot(0)
    assert.notDeepEqual(still, shot(97))
    assert.deepEqual(still, shot(0))
    w.track.tunnels = [{ start: 0, end: 360 }]
    assert.deepEqual(shot(97), [])
  }
})

test('landmark strips project each corner once and preserve the winding of both coordinate sets', () => {
  let samples = 0, faces = 0
  const pt = (x, y, z) => [x + 8, 2 * y, z]
  const shape = (u, v) => [u, v, u * v]
  const quad = (...face) => {
    const i = faces % 4, j = Math.floor(faces / 4)
    const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]
    for (const [k, [x, y]] of corners.entries()) {
      const v = shape(x / 4, y / 3)
      assert.deepEqual(face[k + 8], v)
      assert.deepEqual(face[k], pt(v[0], v[1], 14 + v[2]))
    }
    faces++
  }
  surface({ pt, quad }, 14, 3, 4, (u, v) => {
    samples++
    return shape(u, v)
  })
  assert.equal(samples, 20)
  assert.equal(faces, 12)
})
