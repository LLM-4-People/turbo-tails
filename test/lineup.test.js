import assert from 'node:assert/strict'
import { test } from 'node:test'
import { meshKey } from '../public/driver-model.js'
import { joints, signatures } from '../public/joints.js'
import { createStudio, lineupView } from '../public/studio.js'
import { jointOf, vertexStride } from '../public/sculpt.js'
import { cars, pilots } from '../public/track.js'

test('every seated pilot fits the moving lineup camera through a raised hand and a return to the rim', () => {
  const { cast } = createStudio()
  for (const skin of pilots.keys()) {
    const { vertices } = cast.model(skin, 0)
    for (const car of cars.keys()) {
      const before = lineupView(car, skin, 0)
      let extent = 0
      for (const t of [.54, 1.45, 4.32]) {
        const { bones, seat, zoom, yaw } = lineupView(car, skin, t)
        assert.notDeepEqual(bones, before.bones)
        const wave = t < 1
        const rig = joints(seat, { skin }, t * 60, {
          focus: -yaw, tilt: .14, duck: wave ? -.23 : .07,
          sign: 1, lift: Number(wave), hand: signatures[skin],
        })
        for (let i = 0; i < vertices.length; i += vertexStride) {
          const b = jointOf(vertices[i + 3]) * 16
          const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2]
          const axis = j => rig[b+j] * x + rig[b+j+4] * y + rig[b+j+8] * z + rig[b+j+12]
          extent = Math.max(extent, zoom * Math.max(Math.abs(axis(0)), Math.abs(axis(1))) / axis(2))
        }
      }
      assert.ok(extent > .5 && extent < .97, pilots[skin] + ' / ' + cars[car] + ' filled ' + extent)
    }
  }
  cast.dispose()
})

test('a visible warming canvas requests only the current kart and paints both models in one frame', () => {
  let worker, plate, active = true, paints = 0, seated = false
  const jobs = []
  const gradient = () => ({ addColorStop() {} })
  const context = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData() { paints++ },
    drawImage(image, ...rect) { plate = rect },
    save() {}, restore() {}, clearRect() {}, fillRect() {}, beginPath() {}, ellipse() {},
    fill() {}, stroke() {}, createRadialGradient: gradient, createLinearGradient: gradient,
  }
  const canvas = {
    dataset: { driver: '3', lineup: '0' }, clientWidth: 96, width: 1, height: 1,
    getContext: () => context,
    classList: { add() {}, toggle(name, value) { if (name === 'assembled') seated = value } },
    closest: selector => active && selector === '.warming',
    hasAttribute: name => name === 'data-lineup',
  }
  const window = {
    document: { querySelectorAll: () => [canvas], createElement: () => ({ getContext: canvas.getContext }) },
    setTimeout, clearTimeout, devicePixelRatio: 1,
    Worker: class {
      constructor() { worker = this }
      postMessage(job) { jobs.push(job) }
      terminate() {}
    },
  }
  const { stageActors, cast } = createStudio({ window })
  try {
    cast.prepareModels(3)
    const mesh = { vertices: [], topology: [], indexCount: 0, gridEnd: 0 }
    stageActors(0)
    assert.equal(paints, 0)
    worker.onmessage({ data: { key: meshKey(3, 1), mesh } })
    worker.onmessage({ data: { key: meshKey(5, 1), mesh } })
    worker.onmessage({ data: null })
    stageActors(50)
    stageActors(111)
    assert.deepEqual(jobs, [3])
    canvas.dataset.lineup = '7'
    stageActors(230)
    stageActors(329)
    assert.deepEqual(jobs, [3, { car: 7 }])
    assert.ok(paints && !seated)
    worker.onmessage({ data: { car: 7, mesh } })
    const before = paints
    stageActors(404)
    assert.equal(seated, true)
    assert.equal(paints, before + 1)
    assert.ok(plate)
    const projection = plate
    canvas.dataset.driver = '5'
    stageActors(404)
    assert.deepEqual(plate, projection, 'changing the driver must not reset the camera')
    assert.equal(paints, before + 2)
    active = false
    canvas.dataset.lineup = '9'
    stageActors(900)
    assert.equal(paints, before + 2)
    assert.equal(jobs.length, 2)

    // Losing the worker must not leave the old kart under the new pilot.
    worker.onerror()
    active = true
    stageActors(1000)
    assert.equal(seated, true)
    assert.ok(cast.requestKart(9)?.vertices.length)
    assert.equal(jobs.length, 2)
  } finally {
    cast.dispose()
  }
})
