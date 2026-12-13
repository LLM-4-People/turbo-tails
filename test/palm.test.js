import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerScenery, sceneryModel } from '../public/scenery-model.js'

test('the palm keeps the bend through the painted bark within the original face budget', () => {
  const [palm] = registerScenery('props', [[0, 0, 1, 1]])
  for (const [z, limit] of [[25, 402], [64, 108], [112, 74]]) {
    let count = 0
    const bend = new Set()
    sceneryModel((a, b, c, d, tint, material, uv) => {
      count++
      // Only the trunk spans the middle of the tree. At this height
      // the bark curves right of the line joining the crown and foot.
      if (a[1] > 4 && a[1] < 4.5 && c[1] < 3.6) {
        assert.ok(uv[0] > .53 && uv[0] < .61)
        bend.add(a)
      }
    }, [0, 0, z], undefined, 10, 10, palm)
    assert.ok(count <= limit)
    assert.ok(bend.size >= (z < 100 ? 8 : 4))
  }
})
