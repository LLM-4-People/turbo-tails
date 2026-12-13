import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildBody, designs, specialBody } from '../public/bodywork.js'
import { materials, meshIndices, sculpt, surfaceOf, vertexStride } from '../public/sculpt.js'
import { createGame } from '../public/game.js'
import { sky, water } from '../public/branches.js'
import { paint, trim, createVehicle } from '../public/vehicle.js'

const custom = Object.keys(designs).map(Number)
const stock = paint.map((_, i) => i).filter((car) => !designs[car])
const base = createGame(571, { circuit: 0 }, [{ skin: 0 }]).players[0]

function sampler() {
  return sample.bind(null, createVehicle(), [])
}

function sample(vehicle, vectors, car, self, distance = 17, route = 0, deploy = 0, power = 1, widths) {
  let faces = 0, span = 0, lamps = 0
  const space = {
    power,
    frame: () => ({ z: distance, s: 0, c: 1, slope: 0, grade: 0 }),
    at: (d, x, y = 0) => [x, y, d],
  }
  const driver = { ...base, car, x: 0, d: distance, v: 65, route, deploy, climb: 0, altitude: 0 }
  if (power === 2) Object.assign(driver, { brake: 0.58, boost: 18 })
  function finite(point) {
    if (!Number.isFinite(point[0] + point[1] + point[2])) assert.fail('Invalid coordinates for ' + car)
  }
  const draw = {
    vectors,
    quad(a, b, c, d, color, m, uv, alpha, na, nb = na, nc = na, nd = na) {
      faces++
      if (designs[car] && m === -7) assert.fail('A custom body addressed the original kart atlas')
      if (m !== undefined && !Number.isInteger(color)) assert.fail('Missing panel colour for ' + car)
      finite(a)
      finite(b)
      finite(c)
      finite(d)
      if (!na) return
      if (widths) for (const [x, y] of [a, b, c, d]) {
        const row = Math.floor(y * 10)
        widths[row] = Math.max(widths[row] || 0, Math.round(Math.abs(x) * 100))
      }
      finite(na)
      finite(nb)
      finite(nc)
      finite(nd)
      span = Math.max(span, Math.abs(a[0]), Math.abs(b[0]), Math.abs(c[0]), Math.abs(d[0]))
    },
    billboard(p, w, h, uv, color, alpha) {
      finite(p)
      if (!Number.isFinite(w + h + alpha + color)) assert.fail('Invalid light for ' + car)
      lamps++
    },
  }
  vehicle(draw, space, driver, self, 211.25, null, 0)
  return { faces, span, lamps }
}

test('custom bodies fit the existing race geometry budget at both levels of detail', () => {
  const sample = sampler()
  for (const self of [true, false]) {
    const budget = Math.max(...stock.map((id) => sample(id, self).faces))
    for (const id of custom) {
      const frame = sample(id, self)
      assert.ok(frame.faces <= budget, id + ' submitted ' + frame.faces + ' faces, budget ' + budget)
      assert.ok(frame.span > 1.54 && frame.lamps > 0)
    }
  }
})

test('each body keeps its own geometry and finite lights through both transformations', () => {
  const sample = sampler()
  const silhouettes = new Set()
  for (const car of custom) {
    assert.equal(paint[car], designs[car].paint)
    assert.equal(trim[car], designs[car].trim)
    // Ignore pigments and topology. Compare the body width in decimetre
    // bands as viewed from behind, including the upper aerodynamic surfaces.
    const widths = []
    assert.ok(sample(car, false, 11, 0, 0, 1, widths).faces > 0)
    assert.ok(widths.length > 0)
    silhouettes.add(widths.join(','))
    for (const route of [sky, water]) {
      assert.ok(sample(car, false, 74, route, 1, 2).faces < 32)
      for (const self of [false, true]) {
        const folding = sample(car, self, 11, route, 0.51, 2)
        const deployed = sample(car, self, 11, route, 1, 2)
        assert.ok(deployed.span > folding.span && deployed.span > 3)
      }
    }
  }
  assert.equal(silhouettes.size, custom.length)
})

test('rigid panels keep each triangle, light and colour while sharing coincident points across seams', () => {
  const cache = [], vector = (x, y, z) => [x, y, z], idle = () => {}
  for (const car of custom) for (const detail of [0, 1]) {
    const mesh = sculpt(car, detail, [buildBody])
    const indices = meshIndices(mesh), v = mesh.vertices
    const points = new Set(), normals = new Set()
    let cursor = 0
    function quad(a, b, c, d, color, material, uv, alpha, na, nb, nc, nd) {
      if (cursor === indices.length) return // The moving attachments follow the rigid panels.
      const first = indices[cursor] * vertexStride
      const light = materials[surfaceOf(v[first + 3])] === 'light'
      assert.equal(material, light ? -1 : -5)
      for (let i = 0; i < 3; i++)
        assert.equal(color >> (16 - 8 * i) & 255, Math.round(255 * v[first + 7 + i]))
      const vertices = [a, b, c, d], axes = [na, nb, nc, nd]
      for (const corner of [0, 1, 2, 0, 2, 3]) {
        const point = vertices[corner], normal = axes[corner], start = indices[cursor++] * vertexStride
        points.add(point)
        normals.add(normal)
        for (let i = 0; i < 3; i++) {
          assert.equal(point[i], v[start + i])
          assert.equal(normal[i], v[start + i + 4])
        }
      }
    }
    specialBody(cache, quad, idle, vector, vector, { ...base, car }, detail, 19, 1, false, idle)
    assert.equal(cursor, indices.length)
    assert.ok(points.size < v.length / vertexStride)
    assert.ok(normals.size < v.length / vertexStride)
  }
})
