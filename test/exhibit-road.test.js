import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraFor, raceView } from '../public/camera.js'
import { routes } from '../public/catalog.js'
import { previewKart } from '../public/exhibit.js'
import { raceFormats } from '../public/race-rules.js'
import { createRaster } from '../public/raster.js'
import { createSoftware } from '../public/software.js'
import { daylight } from '../public/vista.js'

const select = (w, circuit) =>
  previewKart(w, { skin: 0, car: 0 }, { circuit }, (w?.last ?? 0) + 16, 1, { skin: 1, car: 1 })

test('switching to Classic keeps the driver moving without a bomb or other contest state', () => {
  const driver = { skin: 0, car: 0 }
  for (const format of Object.keys(raceFormats)) {
    const garage = previewKart(null, driver, { format, racers: 5, circuit: 12 }, 0, 1)
    const [p] = garage.players
    const start = p.d
    const classic = previewKart(garage, driver, { racers: 5, circuit: 1 }, 16, 1)
    assert.equal(classic.players[0], p)
    assert.ok(p.d > start)
    assert.equal(classic.format, undefined)
    assert.equal(classic.contest, undefined)
    assert.equal(classic.laps, 1)
  }
})

test('every paired garage switch keeps both drivers and only the selected road', () => {
  for (const origin of routes.keys()) {
    let w = select(null, origin)
    const [first, second] = w.players
    for (const circuit of routes.keys()) {
      for (const destination of [circuit, origin]) {
        w = select(w, destination)
        assert.equal(w.players[0], first)
        assert.equal(w.players[1], second)
        assert.equal(w.track.circuit, destination)
        assert.equal(w.track.world, routes[destination].world)
        assert.equal(w.end, routes[destination].length)
        assert.equal(w.track.sites, undefined)
        assert.equal(w.track.siteCount, undefined)
        assert.equal(w.living, undefined)
      }
    }
  }
})

test('one Canvas renderer repaints the paired garage pavement after themed to classic switches', () => {
  let stripes = 0
  const ctx = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: () => ({ data: new Uint8ClampedArray() }),
    drawImage() {}, putImageData() {}, setTransform() {}, resetTransform() {},
    fillRect() { if (this.fillStyle === '#e6efff') stripes++ },
  }
  const document = { createElement: () => ({ getContext: () => ctx }) }
  const sheet = { width: 48, height: 48 }
  const art = {
    document, daylight, garden: sheet, surfaces: sheet, props: sheet, places: sheet,
    flag() {}, vehicle() {}, material: () => 0,
  }
  const render = createSoftware(document, createRaster())
  let w
  for (const [index, route] of routes.entries()) {
    if (!route.world) continue
    for (const circuit of [index, 1]) {
      w = select(w, circuit)
      const [p] = w.players
      const camera = { ...cameraFor(w.track, p), exhibit: w.exhibit }
      const world = raceView(w, p, camera, 720, 0)
      world.start = Math.ceil((p.d + 6) / 3) * 3
      world.end = world.start + 6
      world.immersion = 0
      stripes = 0
      render(w, p, 720, world.horizon, world, art, w.tick, 0, camera, 30, 0.08)
      assert.ok(stripes > 0)
    }
  }
})
