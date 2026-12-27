import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { players } from '../public/driver3d.js'
import { transform } from '../public/joints.js'
import { landmarkCanvas } from '../public/map-preview.js'
import { mapClass } from '../public/playlist.js'
import { createRaster } from '../public/raster.js'
import { vertexStride } from '../public/sculpt.js'
import { artwork } from '../public/showroom.js'
import { worldLandmarks } from '../public/world-art.js'
import { createLandmarkFrame } from '../public/world-preview.js'

const names = routes.flatMap(({ world }) => world ? [world] : [])
const target = (landmark, badge = false) => ({
  dataset: { landmark }, clientWidth: 96, closest: () => badge,
})

test('each world has one matching landmark on the card and in the cup, separate from random', () => {
  assert.deepEqual(new Set(names), new Set(Object.keys(worldLandmarks)))
  for (const [i, route] of routes.entries()) {
    const canvas = landmarkCanvas(i)
    const card = artwork('circuit', i)
    assert.ok(card.includes('miniature map' + i + '"'))
    if (route.world) {
      assert.ok(canvas.includes('data-landmark="' + route.world + '"'))
      assert.ok(card.includes(canvas))
    } else assert.equal(canvas, '')
  }
  for (const id of [-1, routes.length]) {
    assert.equal(landmarkCanvas(id), '')
    assert.equal(mapClass(id), 'map-random')
  }
})

test('landmarks stay in focus through a camera sweep and reuse the studio stream across worlds', () => {
  const frame = createLandmarkFrame({ devicePixelRatio: 2 }, 260)
  const canvas = target()
  const buffers = new Set()
  for (const name of names) {
    canvas.dataset.landmark = name
    let previous, count = 0
    const shot = (canvas, { asset, bones }, lens) => {
      const { vertices, streamVertices: stream, topology } = asset
      buffers.add(vertices.buffer)
      assert.ok(stream > 0 && stream % 4 === 0 && stream <= topology.length, name)
      assert.ok(topology.length < 65535)
      assert.ok(!previous || previous[0] !== bones[0], name)
      previous = bones
      let extent = 0
      for (let i = 0; i < stream * vertexStride; i += vertexStride) {
        const [x, y, z] = transform(bones, vertices.subarray(i, i + 3))
        assert.ok(z > .3 && z < 26, name + ' inside the studio lights')
        extent = Math.max(extent, Math.abs(x * lens[0] / z), Math.abs(y * lens[1] / z))
      }
      assert.ok(extent > .5 && extent < 1, name + ' fills ' + extent)
      count++
      return true
    }
    for (let time = 0; time < 8500; time += 280) frame(canvas, time, shot)
    assert.ok(count > 30)
  }
  // The strip grows on demand, never once per card or camera angle.
  assert.ok(buffers.size < names.length)
})

test('software thumbnails have distinct silhouettes and only one is rendered per frame', () => {
  const { raster, rasterTile } = createRaster()
  const frame = createLandmarkFrame({ devicePixelRatio: 1 }, 96, [-.49, .76, -.47], raster, rasterTile)
  const pictures = new Set()
  const ctx = {
    createImageData(width, height) {
      return { width, height, data: new Uint8ClampedArray(width * height * 4) }
    },
    putImageData({ data, width, height }) {
      const mask = data.filter((_, i) => i % 4 === 3)
      const count = mask.filter(Boolean).length
      assert.ok(count > .09 * width * height && count < .8 * width * height)
      pictures.add(Buffer.from(mask).toString('base64'))
    },
  }
  const cards = names.map(name => ({ ...target(name, true), getContext: () => ctx }))
  for (let i = 0; i <= cards.length; i++) {
    for (const card of cards) frame(card, i * 180)
    assert.equal(pictures.size, Math.min(cards.length, i + 1))
  }
  // The order of the badges and the speed of the first frame must not
  // change the instant photographed within the landmark's animation.
  for (const [i, name] of names.toReversed().entries())
    frame({ ...target(name, true), getContext: () => ctx }, 3000 + i * 1000)
  assert.equal(pictures.size, names.length)
})

test('WebGL uploads only live landmark vertices and draws no stale indices after switching', () => {
  const idle = () => {}
  let allocations = 0, updated, drawn
  const gl = new Proxy({
    bufferData(_, data) {
      if (data instanceof Float32Array) allocations++
    },
    bufferSubData(_, offset, data, start, length) {
      assert.equal(start + offset, 0)
      assert.ok(length <= data.length)
      updated = length
    },
    drawElements(_, length) { drawn = length },
  }, { get: (target, key) => target[key] ?? idle })
  const draw = players(gl, Object.assign(key => key, { use: idle }))
  const frame = createLandmarkFrame({ devicePixelRatio: 1 }, 128)
  const canvas = target()
  const buffers = new Set()
  let now = 0
  for (const name of [...names, ...names.toReversed()]) {
    canvas.dataset.landmark = name
    const paint = (_, actor, lens) => {
      const { asset } = actor
      updated = drawn = 0
      draw([actor], 0, lens)
      assert.equal(drawn, (asset.streamVertices / 4) * 6)
      assert.equal(updated, buffers.has(asset) ? asset.streamVertices * vertexStride : 0)
      buffers.add(asset)
      assert.equal(allocations, buffers.size)
      return true
    }
    frame(canvas, now, paint)
    frame(canvas, now + 110, paint)
    now += 220
  }
})
