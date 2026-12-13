import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chaseFrame, rigs } from '../public/camera.js'
import { skiDepth } from '../public/glacier.js'

test('the horizon moves in one direction as the runners unfold, even at full manual lift', () => {
  const ice = { start: 0, end: 100 }
  for (const [width, focal, boom, ground, view, limit] of [
    [405, 330, 6.72, 294, { mix: rigs[0], field: .9, y: 1 }, 1],
    [320, 318, 6.5, 330, { mix: rigs[3], field: .9, zoom: 1 }, 7],
    [1280, 600, 9.86, 324, undefined, 2.5],
  ]) {
    const row = d => {
      const camera = { line: { ski: skiDepth(ice, d) } }
      return chaseFrame(view, width, focal, boom, 249, ground, camera)?.horizon ?? 249
    }
    const direction = Math.sign(row(ice.end / 2) - row(0))
    let previous = row(0), velocity = 0
    // One metre per frame at 60 m/s. The old framing could reverse by
    // 38 pixels in a single frame on a portrait display.
    for (let d = 1; d <= ice.end / 2; d++) {
      const current = row(d), step = current - previous
      assert.equal(current, row(ice.end - d))
      assert.ok(step * direction >= 0, 'horizon reversed at ' + d)
      assert.ok(Math.abs(step - velocity) < limit, 'sudden pitch at ' + d)
      previous = current
      velocity = step
    }
  }
})
