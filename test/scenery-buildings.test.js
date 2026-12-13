import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildings } from '../public/scenery-buildings.js'
import { registerScenery, sceneryModel } from '../public/scenery-model.js'

const shape = (...rings) => ({ rings })
const models = buildings((...rings) => ({ rings, curved: true }), shape)
const cells = (name, count) => registerScenery(name, Array.from({ length: count }, () => [0, 0, 100, 100]))
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)

// Check the footprint at a particular height. Comparing only the bounding
// boxes of whole parts would miss a gap under a pitched roof or a spoke.
function footprint({ rings }, y) {
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1], b = rings[i]
    if (y < a[0] || y > b[0]) continue
    const t = (y - a[0]) / (b[0] - a[0])
    const at = k => (a[k] ?? 0) * (1 - t) + (b[k] ?? 0) * t
    return [at(1), at(2), at(4) - at(3), at(4) + at(3)]
  }
}

test('each roof, marquee and spoke connects to a foundation at every detail level', () => {
  for (const [name, model] of Object.entries(models)) {
    const bottom = part => part.rings.at(-1)[0]
    const ground = Math.max(...model.map(bottom))
    for (const level of [0, 1, 2]) {
      const parts = model.filter(part => (part.detail ?? 0) <= level)
      const rooted = new Set(parts.filter(p => bottom(p) === ground))
      for (const p of rooted) for (const q of parts) {
        if (rooted.has(q)) continue
        const lo = Math.max(p.rings[0][0], q.rings[0][0])
        const hi = Math.min(bottom(p), bottom(q))
        for (let y = lo; y <= hi; y++) {
          const a = footprint(p, y), b = footprint(q, y)
          if (a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3]) {
            rooted.add(q)
            break
          }
        }
      }
      assert.equal(rooted.size, parts.length, name + ' at level ' + level)
    }
  }
})

test('trim folds into the lower-detail building and each facade has independent side paint', () => {
  for (const [name, model] of Object.entries(models)) {
    assert.ok(model.some(p => !p.detail && p.front && p.side && p.side.some((v, i) => v !== p.front[i])), name)
    for (const part of model) {
      for (const [x, y, u, v] of [part.front, part.side, part.roof].filter(Boolean))
        assert.ok(0 < x && x < u && u < 100 && 0 < y && y < v && v < 100, name)
      if (!part.detail) continue
      const [x, y, z] = part.anchor
      assert.ok(model.some(p => {
        const a = footprint(p, y)
        return (p.detail ?? 0) < part.detail && a && a[0] <= x && x <= a[1] && a[2] <= z && z <= a[3]
      }), name + ' anchor ' + part.anchor)
    }
  }
})

test('rectangular roofs sample square texels and every tapered wall keeps a constant scale', () => {
  const [villa, , saloon, , wheel, city] = cells('places', 6)
  const cabin = cells('wilds', 3)[2]
  for (const [name, tile] of Object.entries({ villa, saloon, wheel, city, cabin })) {
    const faces = []
    sceneryModel((a, b, c, d, tint, m, uv) => faces.push({ a, b, c, d, uv }),
      [0, 0, 0], undefined, 100, 100, tile)
    for (const part of models[name]) {
      const n = part.curved ? 6 : 4
      const panel = faces.splice(0, n * (part.rings.length - 1) + n - 2)
      if (part.curved) continue
      const top = panel.shift(), bottom = panel.pop()
      for (const { a, b, d, uv } of [top, bottom]) {
        close(a[2], b[2])
        close(a[0], d[0])
        const density = (uv[2] - uv[0]) / (b[0] - a[0])
        assert.ok(density > 0)
        close(density, Math.abs((uv[3] - uv[1]) / (d[2] - a[2])))
      }
      for (const { a, b, c, d, uv } of panel) {
        const axis = a[0] === b[0] ? 2 : 0
        close((uv[2] - uv[0]) / (b[axis] - a[axis]), (uv[5] - uv[4]) / (c[axis] - d[axis]))
      }
      // A pitched terracotta ridge must meet its front slope on the
      // same painted edge, even at the two-unit tip of the bell tower.
      if (name === 'villa' && part.rings[0][0] < 40 && part.rings[0][3] < part.rings.at(-1)[3]) {
        const front = panel[0].uv
        close(top.uv[0], front[0])
        close(top.uv[2], front[2])
        close(top.uv[3], front[1])
        assert.ok(Math.abs(top.uv[3] - top.uv[1]) >= part.rings[0][3])
      }
    }
    assert.equal(faces.length, 0)
  }
})

test('the two halves of each oval deck share one undistorted projection', () => {
  const [, lighthouse, , , tower, saucer] = cells('props', 6)
  const [, , , , wheel, city] = cells('places', 6)
  for (const tile of [lighthouse, tower, saucer, wheel, city]) for (const z of [10, 560, 1000]) {
    const seams = new Map()
    let panels = 0
    sceneryModel((a, b, c, d, tint, m, uv, alpha, normal) => {
      if (Math.abs(normal[1]) < .99999 || !a[1] || a[0] !== b[0]) return
      const scale = (uv[2] - uv[0]) / (b[2] - a[2])
      assert.ok(scale > 0)
      close(scale, (uv[5] - uv[4]) / (c[2] - d[2]))
      close(scale, (uv[3] - uv[1]) / (c[0] - a[0]))
      for (const [p, u] of [[a, uv[0]], [b, uv[2]]]) {
        if (seams.has(p)) assert.deepEqual(seams.get(p), [u, uv[1]])
        else seams.set(p, [u, uv[1]])
      }
      panels++
    }, [0, 0, z], undefined, 100, 100, tile)
    assert.ok(panels > 0)
    assert.equal(seams.size, panels * (z === 10 ? 1 : 2))
  }
})

test('the villa and observation wheel have real through-passages below their bridges', () => {
  for (const [parts, center, ceiling] of [[models.villa, 59, 60], [models.wheel, 51, 68]]) {
    const blocked = y => parts.some(part => {
      const a = footprint(part, y)
      return a && a[0] < center + 6 && center - 6 < a[1]
    })
    assert.ok(blocked(ceiling))
    for (let y = ceiling + 6; y <= 90; y++) assert.ok(!blocked(y))
    // Both sides of the passage continue down to the sampled terrain.
    const ground = Math.max(...parts.map(part => part.rings.at(-1)[0]))
    for (const part of parts) {
      const base = footprint(part, ground - 4)
      if (base) assert.deepEqual(footprint(part, ground), base)
    }
  }
})
