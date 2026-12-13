import assert from 'node:assert/strict'
import test from 'node:test'
import { renderRuns, runs } from '../public/monuments.js'
import { desertRails, halfGauge, skyParade, waysideTraffic } from '../public/procession.js'

test('rotating the camera leaves each airborne formation in its world pose', () => {
  function shot(id, yaw, t) {
    const points = []
    const world = { yaw, radius: 8, eye: 4, sideLimit: 4, compact: true }
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    // Undo the camera transform before comparing the submitted mesh.
    function quad(a, b, c, d) {
      for (const [x, y, z] of [a, b, c, d])
        points.push(x * cos + (z - world.radius) * sin, y, (z - world.radius) * cos - x * sin)
    }
    skyParade(quad, world, { seed: 420, track: { id } }, 0, t, 1)
    return points
  }
  for (const id of [0, 1, 2]) {
    const straight = shot(id, 0, 3), turned = shot(id, .28, 3)
    assert.ok(straight.length && straight.length === turned.length)
    assert.ok(straight.every((x, i) => Math.abs(x - turned[i]) < 1e-8))
    assert.notDeepEqual(straight, shot(id, 0, 4))
    assert.deepEqual(straight, shot(id, 0, 3))
  }
})

test('the crossing train and rails stay level across a steep road in both renderers', () => {
  const w = { seed: 17, track: { id: 1, length: 1500 } }
  for (const simple of [false, true]) {
    const world = { compact: simple, end: 280, frame: z => ({ x: 0, y: .25 * z, z, c: 1, s: 0 }) }
    const rails = []
    let wheels = Infinity
    function quad(a, b, c, d, color, m) {
      if (m === -5) wheels = Math.min(wheels, a[1], b[1], c[1], d[1])
      if (m === -34 && Math.abs(a[0] - b[0]) > 50 && a[1] === c[1]) {
        assert.equal(b[1], d[1])
        rails.push({ height: a[1], z: (a[2] + c[2]) / 2 })
      }
    }
    renderRuns({ quad, simple, billboard() {}, distance: () => true }, world, w, { d: 120 }, 110, 120, runs[1])
    const [a, b] = rails.sort((a, b) => b.height - a.height)
    assert.ok(Math.abs(wheels - a.height) < 1e-5)
    assert.equal(a.height, b.height)
    assert.ok(Math.abs(Math.abs(a.z - b.z) - 2 * halfGauge) < 1e-5)
  }
})

test('each desert rail reaches the shelf from either side with one projection per corner', () => {
  const corners = Array.from({ length: 4 }, () => [])
  for (const side of [-1, 1]) for (const eye of [0, 80 * side]) for (const view of [-1, 1]) {
    const faces = []
    let calls = 0
    function at(d, x, h, out) {
      calls++
      out[0] = view * (x - eye)
      out[1] = h + d * .2
      out[2] = 90 + view * d
      return out
    }
    const quad = (a, b, c, d) => faces.push([a, b, c, d].map(p => p.slice()))
    desertRails(quad, at, side, 12, .16, corners)
    assert.equal(calls, 8)
    assert.equal(faces.length, 4)
    for (const i of [0, 2]) {
      const x = Math.min(...faces[i].map(p => Math.abs(p[0])))
      const wall = faces[i + 1]
      for (const [u, v] of [[0, 3], [1, 2]]) {
        assert.equal(Math.abs(wall[u][0]), x)
        assert.ok(faces[i].some(p => p.every((n, k) => n === wall[u][k])))
        const [a, h, z] = wall[v]
        assert.equal(a, wall[u][0])
        assert.equal(z, wall[u][2])
        assert.ok(Math.abs(h - (.16 + view * (z - 90) * .2)) < 1e-9)
      }
    }
  }
})

test('the hull straddles the waterline and dolphins start and end below it', () => {
  const sea = -1.56
  const w = { seed: 0, track: { id: 0, length: 900 } }
  // The road rises inland. Hull and breach heights must ignore its grade.
  const world = { sea, at: (d, x) => [x, 5 + .18 * d, d + 120] }
  for (const t of [0, 57, 113]) {
    let origin
    const hull = [], leap = []
    function distance(d) {
      origin = d + 120
      return d < 200
    }
    function quad(a, b, c, d) {
      for (const [, y, z] of [a, b, c, d]) (z - origin < 7 ? hull : leap).push(y)
    }
    waysideTraffic({ quad, distance }, world, w, { d: 0 }, t)
    assert.ok(Math.min(...hull) < sea && Math.max(...hull) > sea)
    assert.ok(leap.length && (t === 57 ? Math.min(...leap) > sea : Math.max(...leap) < sea))
  }
})
