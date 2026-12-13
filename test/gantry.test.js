import assert from 'node:assert/strict'
import test from 'node:test'
import { chaseFrame, rigs } from '../public/camera.js'
import { archFloor, gateSpacing, guardRail } from '../public/environment.js'
import { gantry } from '../public/gantry.js'
import { biomeFor, circuitLength, circuits, hoverHeight, hz } from '../public/track.js'

function course(circuit = 0) {
  return { id: biomeFor(circuit), circuit, length: circuitLength(circuit) }
}
function mesh(track, { row = 0, tick = 0, depth = 15, compact = false, vectors } = {}) {
  const faces = []
  function at(z, x, y, out = []) {
    out[0] = x
    out[1] = y
    out[2] = z - row
    return out
  }
  gantry((a, b, c, d, color, m) => faces.push({ points: [a,b,c,d], color, m }),
    at, { track, tick }, row, tick, depth, compact, vectors)
  return faces
}

function normal(a, b, c) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2]
  return [y*dz-z*dy, z*dx-x*dz, x*dy-y*dx]
}

test('each circuit has distinct solid gantries with intact bevels on both faces and sides', () => {
  const liveries = new Set()
  for (const circuit of circuits.keys()) {
    const track = course(circuit)
    for (const depth of [18, 80, 220]) {
      const faces = mesh(track, { depth })
      const normals = new Set()
      for (const { points: [a,b,c,d], color, m } of faces) {
        assert.ok(m === -34 || m === -1)
        assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff)
        // Both triangles in the quad index buffer must face the same way.
        const n = normal(a,b,c), k = normal(a,c,d)
        assert.ok(n[0]*k[0] + n[1]*k[1] + n[2]*k[2] > 0)
        if (Math.abs(n[2]) > 1e-8) assert.ok(n[2] * a[2] > 0)
        if (Math.abs(a[2] - c[2]) > .5)
          for (const i of [0,1]) if (Math.abs(n[i]) > .3) normals.add(i + ':' + Math.sign(n[i]))
      }
      assert.equal(normals.size, 4)
      if (depth === 18) liveries.add([...new Set(faces.map(f => f.color))].sort().join(','))
    }
  }
  assert.equal(liveries.size, circuits.length)
})

test('uprights stay outside the rails while gliding and jumping cameras clear every lap crossing', () => {
  const eye = Math.max(...rigs.map(mix => chaseFrame({ mix, x: 0, y: 1, field: 1 }, 1280, 600, 9, 249, 324).eye))
  const glide = hoverHeight({ air: 274, jump: 224, glide: 0, v: 60 })
  const jump = hoverHeight({ air: 130, jump: 65 })
  const clearance = eye + Math.max(glide, jump)
  assert.ok(clearance > archFloor)
  const track = course()
  for (const row of [0, gateSpacing, Math.ceil(track.length / 3) * 3]) {
    const floor = row ? clearance : archFloor
    for (const depth of [14, 75, 230]) {
      let left = false, right = false, bridge = false
      for (const { points } of mesh(track, { row, depth })) {
        // Reject a diagonal spanning the road even when its endpoints are safe.
        if (points.some(v => v[1] < floor)) {
          const side = Math.sign(points[0][0])
          assert.ok(points.every(v => side * v[0] > guardRail))
        }
        if (points.some(v => v[1] < 0)) {
          if (points[0][0] < 0) left = true
          else right = true
        }
        if (points.some(v => v[0] < 0) && points.some(v => v[0] > 0)) bridge = true
      }
      assert.ok(left && right && bridge)
    }
  }
})

test('the foremost three lens tips agree front to back on every starting beat', () => {
  const track = course()
  for (const depth of [12, 80, 200]) {
    function lights(tick, row = 0) {
      const faces = mesh(track, { tick, row, depth })
      const tip = Math.max(...faces.map(f => f.points[0][2]))
      const front = new Map(), rear = new Map()
      for (const { points: [[x,,z]], color } of faces)
        if (Math.abs(z) === tip) (z < 0 ? front : rear).set(x, color)
      assert.equal(front.size, 3)
      assert.deepEqual(front, rear)
      return [...front.values()]
    }
    const off = lights(-3 * hz - 1)[0]
    const amber = lights(-hz)[0]
    const green = lights(0)[0]
    assert.equal(new Set([off, amber, green]).size, 3)
    for (let n = 0; n <= 3; n++)
      assert.deepEqual(lights((n - 4) * hz), [0,1,2].map(i => i < n ? amber : off))
    assert.deepEqual(lights(0), [green, green, green])
    assert.deepEqual(lights(-hz, gateSpacing), lights(0, gateSpacing))
  }
})

test('split views reuse vectors and never move the mesh as running lights change', () => {
  const track = course(8), vectors = []
  const reference = mesh(track, { tick: 360 })
  const points = reference.map(face => face.points)
  const a = mesh(track, { tick: 369, vectors })
  assert.deepEqual(a.map(face => face.points), points)
  assert.notDeepEqual(a.map(face => face.color), reference.map(face => face.color))
  const storage = vectors.slice()
  const compact = mesh(track, { compact: true, row: gateSpacing, vectors })
  const far = mesh(track, { depth: 245, vectors })
  assert.ok(far.length < compact.length && compact.length < reference.length)
  assert.ok(far.length <= 150 && compact.length <= 460 && reference.length <= 850)
  assert.deepEqual(mesh(track, { tick: 360, vectors }), reference)
  assert.ok(vectors.every((v, i) => v === storage[i]))
  assert.deepEqual(Object.keys(track), Object.keys(course(8)))
})
