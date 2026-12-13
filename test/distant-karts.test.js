import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, heading } from '../public/game.js'
import { frontAxle, rearAxle, frontTrack, rearTrack, contactHeight, roadHalfWidth } from '../public/chassis.js'
import { sky, water, glacier } from '../public/branches.js'
import { designs, distantBody } from '../public/bodywork.js'
import { createVehicle, paint, trim, wheelRadius, wheelWidth } from '../public/vehicle.js'

const base = createGame(309, { circuit: 2 }, [{}]).players[0]
const seams = paint.map(() => .43)
const span = values => Math.max(...values) - Math.min(...values)

function sample(vehicle, vectors, car, depth, compact, yaw, options) {
  const p = { ...base, d: 27, x: 0, v: 67, car, ...options }
  const angle = heading(p) + yaw
  const s = Math.sin(angle), c = Math.cos(angle)
  const road = {
    compact,
    frame: () => ({ s: Math.sin(yaw), c: Math.cos(yaw), slope: 0, grade: 0, z: depth }),
    at: (d, x, y = 0) => [x - p.x * roadHalfWidth, y, depth + d - p.d],
  }
  const faces = [], lights = []
  let driver
  const local = ([x, y, z]) => [x * c - (z - depth) * s, y, x * s + (z - depth) * c]
  vehicle({
    vectors,
    quad(a, b, c, d, color, material, uv, alpha, normal) {
      if (!normal) return
      // The stream reuses the same rolling storage for each new wheel.
      const points = [a, b, c, d].map(local)
      assert.ok(points.every(p => p.every(Number.isFinite)))
      assert.ok(normal.every(Number.isFinite))
      faces.push({ material, color, points, vertical: normal[1] })
    },
    billboard(at, w, h, uv, color, alpha, material) { lights.push(material) },
    driver(body, actor, t, pose, detail) {
      assert.equal(actor, p)
      driver = { seat: local(body(0, .52, 0)), pose, detail }
    },
  }, road, p, false, 134.5, seams, 0)
  const vertices = m => faces.filter(face => face.material === m).flatMap(face => face.points)
  return { faces, lights, driver, p, wheels: vertices(-6), paintwork: vertices(-5), fascia: vertices(-7) }
}

test('all distant race karts have a solid tub and four steering wheels at both resolutions', () => {
  const draw = sample.bind(null, createVehicle(), [])
  for (const car of paint.keys()) for (const compact of [false, true]) {
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const { faces, wheels, paintwork, fascia, p, driver } = draw(car, 83, compact, yaw,
        { steer: .93, slide: .61, x: .92 })
      assert.ok(faces.length < 200, 'Distant road geometry should stay below 200 lit quads')
      assert.equal(driver.detail, 0)
      assert.ok(driver.pose.ride > 0)
      assert.ok(span(paintwork.map(point => point[2])) > 2.5)
      if (designs[car]) assert.equal(fascia.length, 0)
      else {
        assert.ok(span(fascia.map(point => point[2])) > .45, 'The rear livery must curve over the deck')
        assert.ok(fascia.every(([x, , z]) => Math.abs(x) < 1.11 && z < -.6))
      }
      for (const side of [-1, 1]) for (const front of [false, true]) {
        const x = side * (front ? frontTrack : rearTrack)
        const z = front ? frontAxle(car) : rearAxle
        const radius = wheelRadius(car, front), width = wheelWidth(car, front)
        const angle = front ? p.steer * (.414 + side * p.steer * .064) : 0
        const s = Math.sin(angle), c = Math.cos(angle)
        const tyre = wheels.filter(([u, , w]) => u * side > 0 && (w > 0) === front)
        const heights = tyre.map(v => v[1])
        const floor = contactHeight(p.x * roadHalfWidth, x, z, Math.cos(heading(p)), Math.sin(heading(p)))
        assert.ok(Math.abs(Math.min(...heights) - floor) < 1e-7)
        assert.ok(span(heights) > 1.94 * radius)
        const along = tyre.map(([u, , w]) => (u - x) * s + (w - z) * c)
        const across = tyre.map(([u, , w]) => (u - x) * c - (w - z) * s)
        assert.ok(Math.abs(span(along) - 2 * radius) < .001)
        assert.ok(span(across) > 1.9 * width && span(across) < 2.1 * width)
      }
    }
  }
})

test('switching distance preserves pilot pose, tyre contact, and the rear fascia anchors', () => {
  const draw = sample.bind(null, createVehicle(), [])
  for (const car of paint.keys()) for (const compact of [true, false]) {
    const threshold = compact ? 38 : 53
    const capture = depth => draw(car, depth, compact, .73, { steer: -.8, slide: .7, roll: .12, pitch: -.04 })
    const near = capture(threshold - .001), far = capture(threshold + .001)
    assert.deepEqual(far.driver.pose, near.driver.pose)
    assert.equal(far.driver.detail, near.driver.detail)
    assert.ok(Math.abs(near.driver.seat[1] - far.driver.seat[1]) < 1e-7)
    assert.ok(far.faces.length < near.faces.length / 3)
    for (const axis of [0, 1, 2]) {
      const extent = frame => span(frame.wheels.map(p => p[axis]))
      assert.ok(Math.abs(extent(near) - extent(far)) < .09)
    }
    for (const a of far.fascia)
      assert.ok(near.fascia.some(b => a.every((n, i) => Math.abs(n - b[i]) < 1e-7)))
    assert.deepEqual(capture(threshold + .001), far)
  }
})

test('distant tyres fold into solid flight or water pods and give way to runners on snow', () => {
  const draw = sample.bind(null, createVehicle(), [])
  for (const car of paint.keys()) for (const route of [sky, water, glacier]) {
    const capture = deploy => draw(car, 91, true, Math.PI / 2, { route, deploy, steer: .6 })
    assert.ok(capture(.35).wheels.length)
    const full = capture(1)
    assert.equal(full.wheels.length, 0)
    assert.ok(!full.lights.includes(-8), 'A glowing sprite cannot replace the turbine housing')
    if (route === glacier) continue
    for (const side of [-1, 1]) {
      const pod = full.paintwork.filter(([x]) => x * side > 1.3 && x * side < 2.15)
      assert.ok(span(pod.map(v => v[2])) > 2.85)
      assert.ok(span(pod.map(v => v[1])) > .7)
      assert.ok(full.paintwork.some(([x]) => x * side > 2.8))
    }
  }
})

test('full steering never folds the top of an air or water foil through its underside', () => {
  const draw = sample.bind(null, createVehicle(), [])
  for (const route of [sky, water]) for (const steer of [-1, 1]) {
    const { faces } = draw(8, 91, false, 0, { route, steer, deploy: 1 })
    for (const side of [-1, 1]) {
      const wing = faces.filter(face => face.points.some(([x]) => side * x > 2.8))
      const diagonal = sign => {
        const { points } = wing.find(face => sign * face.vertical > .9)
        return [points[0][1], points[2][1]]
      }
      // The triangles meet on the first-to-third corner diagonal.
      // Both run root to tip, so the higher one must stay on top.
      const [root, tip] = diagonal(1), [under, edge] = diagonal(-1)
      assert.ok(root > under && tip >= edge)
    }
  }
})

// Check each edge of the submitted triangles. The two sides of a thin
// vane need their own diagonals so they never fight for the same depth.
function closed(faces) {
  const triangles = new Set(), edges = new Map()
  for (const { points } of faces) {
    const [a, b, c, d] = points.map(p => p.map(n => Math.round(n * 1e6)).join(','))
    for (const tri of [[a, b, c], [a, c, d]]) {
      if (new Set(tri).size < 3) continue
      const key = tri.sort().join('/')
      assert.ok(!triangles.has(key), 'Coincident faces at ' + key)
      triangles.add(key)
      for (let i = 0; i < 3; i++) {
        const edge = [tri[i], tri[(i + 1) % 3]].sort().join('/')
        edges.set(edge, (edges.get(edge) ?? 0) + 1)
      }
    }
  }
  assert.ok(triangles.size)
  for (const [edge, count] of edges) assert.equal(count, 2, edge)
}

test('closed kart tubs, tyres and deployed housings have no duplicate faces or open seams', () => {
  const draw = sample.bind(null, createVehicle(), [])
  for (const car of paint.keys()) {
    for (const shift of [0, .45, 1]) {
      const surfaces = []
      const triple = (x, y, z) => [x, y, z]
      distantBody((a, b, c, d) => surfaces.push({ points: [a, b, c, d] }),
        triple, triple, car, paint[car], trim[car], shift)
      closed(surfaces)
    }
    // Unlike the stock models these have no separate rear decal or
    // spoiler mounting plates, so the entire moving shell can be checked.
    if (designs[car]) for (const route of [0, sky, water])
      closed(draw(car, 88, false, .46, { route, deploy: route ? 1 : 0 }).faces)
  }
})
