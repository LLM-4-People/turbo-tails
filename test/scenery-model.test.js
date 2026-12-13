import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cross, dot } from '../public/math.js'
import { anchored, registerScenery, sceneryCanopy, sceneryModel } from '../public/scenery-model.js'
import { pageant } from '../public/pageant.js'

function models() {
  const tiles = []
  for (const [name, count] of [['props', 6], ['places', 6], ['foliage', 9], ['wilds', 9]]) {
    const u = name === 'wilds' ? 1.24 : .22
    const cells = Array.from({ length: count }, () => [u, .48, u + .08, .59])
    tiles.push(...registerScenery(name, cells))
  }
  const cell = tiles.at(-1)
  const canopy = sceneryCanopy(cell)
  assert.equal(canopy, sceneryCanopy(cell))
  assert.ok(canopy[3] < cell[3])
  tiles.push(canopy)
  return tiles
}

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)
const diff = (a, b) => a.map((k, i) => k - b[i])

function recordEdges(edges, a, b, c, d) {
  for (const [p, q] of [[a,b], [b,c], [c,d], [d,a]]) {
    if (!edges.has(p)) edges.set(p, new Set())
    const incident = edges.get(p)
    assert.ok(!incident.has(q))
    incident.add(q)
  }
}

test('changing the seat or draw callback reuses projection storage only within one renderer', () => {
  const tile = models()[0]
  const root = [0, 0, 18]
  for (const submit of [
    quad => sceneryModel(quad, root, undefined, 7, 9, tile),
    quad => pageant(quad, 0, root, 10),
  ]) {
    function paint(renderer) {
      let first
      function quad(p) { first ??= p }
      if (renderer) quad.renderer = renderer
      submit(quad)
      assert.ok(first)
      return first
    }
    const renderer = {}
    const a = paint(renderer)
    assert.equal(paint(renderer), a)
    assert.notEqual(paint({}), a)
    assert.notEqual(paint(), paint())
  }
})

test('every atlas model encloses a volume with outward normals and painted sides at all distances', () => {
  const totals = [0, 0, 0]
  const volumes = new Set()
  const tiles = models()
  for (const tile of tiles) for (const [level, z] of [7, 37, 145].entries()) {
    const edges = new Map()
    let volume = 0
    const quad = (a, b, c, d, tint, m, uv, alpha, ...normals) => {
      totals[level]++
      assert.equal(tint, 0xffeedd)
      assert.equal(m, -10)
      assert.equal(alpha, .73)
      for (const u of [uv[0], uv[2], ...uv.slice(4)]) assert.ok(tile[0] <= u && u <= tile[2])
      for (const v of [uv[1], uv[3]]) assert.ok(tile[1] <= v && v <= tile[3])
      const axis = cross(diff(c, a), diff(d, b))
      const mean = [0, 0, 0]
      for (const n of normals) {
        close(dot(n, n), 1)
        for (let k = 0; k < 3; k++) mean[k] += n[k]
      }
      assert.ok(dot(axis, mean) > 0)
      recordEdges(edges, a, b, c, d)
      // Sum the two oriented tetrahedra between the face and the origin.
      volume += dot(a, cross(b, c)) + dot(a, cross(c, d))
    }
    sceneryModel(quad, [0, 0, z], undefined, 4, 4, tile, 0xffeedd, .73)
    for (const [p, neighbors] of edges) for (const q of neighbors) assert.ok(edges.get(q).has(p))
    assert.ok(volume / 6 > .04 * 4**3)
    if (level === 0) volumes.add(volume.toFixed(4))
  }
  assert.equal(volumes.size, tiles.length)
  assert.ok(totals[0] > totals[1] && totals[1] > totals[2])
  // Distant trees still have individual fronds. Keep the average model
  // small even when the view includes the most elaborate landmarks.
  assert.ok(totals[2] < tiles.length * 20)
  assert.ok(2 * totals[2] < totals[0])
})

test('sandstone paint wraps every corner without a seam or a stretched edge pixel', () => {
  const tiles = models()
  for (const tile of [tiles[3], tiles[9], tiles[16]]) for (const z of [7, 37, 145]) {
    const joints = new Map()
    const check = (point, u, v) => {
      const prior = joints.get(point)
      if (!prior) joints.set(point, { u, v, count: 1 })
      else {
        close(prior.u, u)
        close(prior.v, v)
        prior.count++
      }
    }
    sceneryModel((a, b, c, d, tint, m, uv, opacity, normal) => {
      if (Math.abs(normal[1]) > .99999) return
      assert.ok(Math.abs(uv[2] - uv[0]) > 1e-6 && Math.abs(uv[5] - uv[4]) > 1e-6)
      check(a, uv[0], uv[1])
      check(b, uv[2], uv[1])
      check(c, uv[5], uv[3])
      check(d, uv[4], uv[3])
    }, [0, 0, z], undefined, 4, 4, tile)
    assert.ok(joints.size >= 8)
    for (const { count } of joints.values()) assert.ok(count >= 2)
  }
})

test('separate leaves and blossoms surround the stems in every direction', () => {
  const tiles = models()
  function parts(index, z) {
    const edges = new Map()
    sceneryModel((a, b, c, d) => {
      recordEdges(edges, a, b, c, d)
    }, [0, 0, z], undefined, 4, 4, tiles[index])
    const components = []
    for (const start of edges.keys()) {
      const points = new Set([start])
      for (const p of points) {
        for (const q of edges.get(p)) points.add(q)
        edges.delete(p)
      }
      components.push([...points])
    }
    return components
  }
  for (const z of [7, 145]) {
    const fronds = parts(0, z).filter(points => points.every(p => p[1] > 1))
    assert.ok(fronds.length >= (z < 10 ? 8 : 5))
    for (const [axis, center] of [[0, 0], [2, z]]) for (const side of [-1, 1]) {
      assert.ok(fronds.some(points => points.some(p => (p[axis] - center) * side > 1.1)))
    }
  }
  for (const index of [12, 14, 15, 17, 18, 19, 28]) {
    const clusters = parts(index, 7)
    assert.ok(clusters.length >= 7)
    for (const points of clusters) {
      const depth = points.map(p => p[2])
      assert.ok(Math.max(...depth) - Math.min(...depth) > .2)
    }
  }
})

test('paint, highlights and relief stay fixed to the model as the camera passes its side and back', () => {
  for (const tile of models()) {
    function view(c, s) {
      const surface = []
      sceneryModel((a, b, d, e, tint, m, uv, opacity, n) => {
        surface.push({ point: [a[0], a[1], a[2] - 12], n, uv })
      }, [0, 0, 12], { c, s }, -5, 6, tile, undefined, 1, .036)
      return surface
    }
    const front = view(1, 0)
    for (const [c, s] of [[0, 1], [-1, 0], [.6, -.8]]) {
      const rotated = view(c, s)
      assert.equal(rotated.length, front.length)
      for (const [i, side] of rotated.entries()) {
        assert.equal(side.uv, front[i].uv)
        for (const key of ['point', 'n']) {
          const [x, y, z] = front[i][key]
          close(side[key][0], c*x + s*z)
          close(side[key][1], y)
          close(side[key][2], c*z - s*x)
        }
      }
    }
  }
})

test('a second camera cannot overwrite the previous terrain samples through a model foot', () => {
  const tile = models()[12]
  const quad = () => {}
  const samples = []
  const floor = (dx, dz) => {
    const p = [dx, 1, dz + 5]
    samples.push(p)
    return p
  }
  sceneryModel(quad, [0, 1, 5], null, 4, 4, tile, 0xffffff, 1, 0, .3, undefined, floor)
  assert.ok(samples.length >= 3)
  // Fork sills use the contact offset. The camera can reclaim these
  // coordinates after the section, before the next draw on the same mesh.
  for (const p of samples) {
    close(p[1], 1 - .016)
    p[1] = 17
  }
  const expected = structuredClone(samples)
  sceneryModel(quad, [2, 0, 7], null, 4, 4, tile)
  assert.deepEqual(samples, expected)
})

test('roots straddling the shoreline follow the slope while the canopy sways', () => {
  const tile = models()[12]
  const world = {
    at: (d, x, h) => [x, h, d], sea: -2,
    layout: { height: () => 1, width: () => 15, edge: { seaLevel: true, taper: 6 } },
  }
  const plant = sway => {
    const roots = [], tips = []
    anchored((a, b, c, d, color, mat, uv, opacity, normal) => {
      if (normal[1] < -.999) for (const p of [a, b, c, d]) {
        close(p[1], 1 - Math.max(0, p[0] - 15) * .5 - .016)
        roots.push(...p)
      }
      if (normal[1] > .999) tips.push(...a)
    }, world, 12, 15, 6, 6, tile, .3, sway)
    return { roots, tips }
  }
  const still = plant(0), wind = plant(.035)
  assert.ok(still.roots.length >= 12)
  assert.deepEqual(wind.roots, still.roots)
  assert.notDeepEqual(wind.tips, still.tips)
})

test('the outline stays continuous as the camera passes a detail boundary', () => {
  let changes = 0
  for (const tile of models()) {
    function outline(z) {
      let faces = 0, left = Infinity, right = -Infinity, near = Infinity, far = -Infinity
      sceneryModel((a, b, c, d) => {
        faces++
        for (const p of [a, b, c, d]) {
          left = Math.min(left, p[0])
          right = Math.max(right, p[0])
          near = Math.min(near, p[2] - z)
          far = Math.max(far, p[2] - z)
        }
      }, [0, 0, z], { c: .6, s: .8 }, 4, 4, tile)
      return { z, faces, bounds: [left, right, near, far] }
    }
    let prev = outline(5)
    for (let z = 10; z <= 100; z += 5) {
      const next = outline(z)
      if (next.faces !== prev.faces) {
        changes++
        let a = prev, b = next
        while (b.z - a.z > .0001) {
          const mid = outline((a.z + b.z) / 2)
          if (mid.faces === a.faces) a = mid
          else b = mid
        }
        a.bounds.forEach((p, i) => close(p, b.bounds[i]))
      }
      prev = next
    }
  }
  assert.ok(changes > 0)
})
