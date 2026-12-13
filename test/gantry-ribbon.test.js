import assert from 'node:assert/strict'
import test from 'node:test'
import { ribbonProps } from '../public/graphics.js'
import { archFloor, gateSpacing, guardRail } from '../public/environment.js'

test('Canvas sorts gate faces by road position even when a fork stretches the view', () => {
  const track = { id: 0, length: 1200 }
  const layout = { edge: { shelf: -3 } }
  const vertices = []
  function paint(tick, depth, pan = 0) {
    const world = {
      sideLimit: 1, top: .46, bottom: -.74,
      at: d => [pan + d * .15, -5, depth + d * 1.35],
    }
    const faces = []
    const queue = []
    let row
    const draw = {
      quad(a, b, u, v, color) {
        assert.equal(row, (a[3] + b[3] + u[3] + v[3]) / 4)
        for (const point of [a, b, u, v]) {
          assert.ok(point[2] > 1)
          if (Math.abs(point[0] - world.at(point[3])[0]) <= guardRail) assert.ok(point[1] + 5 >= archFloor)
        }
        faces.push([row, color])
      },
    }
    const put = (d, paint) => queue.push({ d, paint })
    const props = ribbonProps({ draw, world }, put, -depth, 5, layout)
    props.gate({ track, tick }, 0, tick, vertices)
    assert.equal(faces.length, 0)
    for (const entry of queue) {
      row = entry.d
      entry.paint()
    }
    return faces
  }
  const ready = paint(-90, 35)
  assert.ok(ready.some(([d]) => d < 0) && ready.some(([d]) => d > 0))
  const points = vertices.slice()
  const go = paint(0, 35)
  assert.notDeepEqual(go, ready)
  assert.deepEqual(go, paint(0, 35))
  assert.ok(points.every((p, i) => vertices[i] === p))
  assert.equal(paint(0, 1).length, 0)
  assert.equal(paint(0, 35, 100).length, 0)
})

test('a high glider camera passes underneath the checkpoint without the console crossing its lens', () => {
  // High chase preset over a glider on a gentle rise, just after the
  // kart passes the checkpoint and before the camera follows it through.
  const eye = gateSpacing - 2.7, height = 8.61
  const world = {
    sideLimit: 1, top: .46, bottom: -.74,
    at: d => [0, -height, d - eye],
  }
  const queue = []
  const draw = {
    quad(a, b, u, v) {
      assert.ok(Math.min(a[1], b[1], u[1], v[1]) > 0)
    },
  }
  const props = ribbonProps({ draw, world }, (d, paint) => queue.push(paint), eye, height, { edge: { shelf: -3 } })
  props.gate({ track: { id: 0, length: 1200 }, tick: 300 }, gateSpacing, 300, [])
  assert.ok(queue.length)
  for (const paint of queue) paint()
})
