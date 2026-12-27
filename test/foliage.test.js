import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerScenery, sceneryCanopy, sceneryModel } from '../public/scenery-model.js'

test('foliage wraps the same paint across every side seam at all distances', () => {
  const cells = (name, length = 9) => registerScenery(name, Array.from({ length }, () => [.2, .3, .4, .5]))
  const foliage = cells('foliage'), wild = cells('wilds')
  const plants = [cells('props', 1)[0], ...[0, 2, 3, 5, 6, 7].map(i => foliage[i]),
    wild[0], wild[7], wild[8], sceneryCanopy(wild[8])]
  for (const tile of plants) for (const z of [7, 37, 145]) {
    const paint = new Map()
    function corner(p, u, v) {
      if (paint.has(p)) assert.deepEqual([u, v], paint.get(p))
      else paint.set(p, [u, v])
    }
    sceneryModel((a, b, c, d, color, material, uv) => {
      // Only the end caps use independent four-coordinate crops.
      if (uv.length === 4) return
      const [left, top, right, bottom, foot, toe] = uv
      assert.notEqual(left, right)
      assert.notEqual(foot, toe)
      corner(a, left, top)
      corner(b, right, top)
      corner(c, toe, bottom)
      corner(d, foot, bottom)
    }, [0, 0, z], undefined, 4, 4, tile)
    assert.ok(paint.size >= 8)
  }
})

test('bay shrubs hold their pointed fronds across distance changes within the old face budget', () => {
  const cells = registerScenery('foliage', Array.from({ length: 3 }, () => [0, 0, 1, 1]))
  for (const i of [0, 2]) {
    function shrub(height, depth, limit) {
      let count = 0
      const uses = new Map()
      sceneryModel((a, b, c, d) => {
        count++
        for (const p of [a, b, c, d]) uses.set(p, (uses.get(p) ?? 0) + 1)
      }, [0, 0, depth], undefined, 4, height, cells[i])
      assert.ok(count <= limit)
      // The upper and lower surfaces meet at a single tip. Exclude
      // their opposite ends where the stems converge near the ground.
      return Array.from(uses).filter(([p, n]) => n === 2 && p[1] > height * .13)
        .map(([[x, y, z]]) => [x, y / height, z - depth].map(v => +v.toFixed(6)))
    }
    const close = shrub(4, 7, i ? 90 : 154)
    const middle = shrub(4, 37, 60)
    assert.ok(close.length >= 7 && middle.length >= 3)
    for (const tip of middle) assert.ok(close.some(p => p.every((v, k) => v === tip[k])))
    assert.notDeepEqual(shrub(4.5, 7, i ? 90 : 154), close)
    shrub(4, 145, i ? 14 : 10)
  }
})
