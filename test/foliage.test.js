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
