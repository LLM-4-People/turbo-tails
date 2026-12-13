import assert from 'node:assert/strict'
import test from 'node:test'
import { createGame } from '../public/game.js'
import { environment } from '../public/environment.js'
import { landscape } from '../public/landscape.js'

function bed(w, layout, yaw, tick) {
  const c = Math.cos(yaw), s = Math.sin(yaw), p = w.players[0]
  const world = {
    layout, sideLimit: 3, sea: -1.56, frame: () => ({ c, s }),
    at(d, x, y = 0) { return [c * x + s * (d - p.d), y, 100 + c * (d - p.d) - s * x] },
  }
  const cells = Array.from({ length: 9 }, () => [.02, .08, .09, .17])
  const faces = [], buds = []
  landscape({
    atlas: { foliage: cells, wilds: cells }, distance: gap => Math.abs(gap) < 44,
    quad(a, b, c, d) { faces.push([a, b, c, d]) },
    billboard(pos, width, height, uv, color, alpha, material) {
      if (material === -9 && width === 1.8 && (color === 0xff72df || color === 0x58efff))
        buds.push(faces.slice(-24))
    },
  }, world, w, p, p.d - 10, tick)
  return buds
}

function span(faces, axis) {
  const v = faces.flat().map(p => p[axis])
  return Math.max(...v) - Math.min(...v)
}

test('wind flexes both forest flower beds above fixed roots through side and rear views', () => {
  for (const circuit of [5, 11]) {
    const w = createGame(145, { circuit }, [{}])
    const p = w.players[0], layout = environment(w.track, w.seed)
    Object.assign(p, { d: 50, v: 40 })
    const buds = bed(w, layout, 0, 211)
    assert.ok(buds.length > 1)
    const next = bed(w, layout, 0, 240)
    for (const [i, bud] of buds.entries()) {
      const root = bud[4]
      const x = (root[0][0] + root[2][0]) / 2
      const d = (root[0][2] + root[2][2]) / 2 - 100 + p.d
      assert.ok(Math.abs(root[0][1] + .09 - layout.height(d, Math.sign(x), Math.abs(x))) < 1e-9)
      assert.deepEqual(next[i][4], root)
      assert.notDeepEqual(next[i][5], bud[5])
      for (const axis of [0, 2]) {
        assert.ok(span([root], axis) > .07)
        assert.ok(span(bud.slice(-8), axis) > .13)
      }
    }
    const front = buds.flat(2)
    for (const yaw of [.87, Math.PI / 2, Math.PI]) {
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const view = bed(w, layout, yaw, 211).flat(2)
      assert.equal(view.length, front.length)
      for (const [i, [x, y, z]] of front.entries()) {
        const [u, v, d] = view[i]
        assert.ok(Math.abs(c * u - s * (d - 100) - x) < 1e-8)
        assert.equal(y, v)
        assert.ok(Math.abs(s * u + c * (d - 100) + 100 - z) < 1e-8)
      }
    }
  }
})
