import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { panoramaPanels, skyFrame, sunView } from '../public/gpu.js'
import { canyonCuts, canyonSample } from '../public/illumination.js'
import { family, materials } from '../public/shaders.js'
import { daylight } from '../public/vista.js'
import { paintHorizon, worldGlass, worldSky } from '../public/world-sky.js'
import { mapContext } from './map-context.js'

test('only the sky carries the animated horizon, with a texture-free reflection path', () => {
  for (const [i, [, fragment]] of materials.entries()) {
    const sky = family(-3) === (1 << i)
    assert.equal(fragment.includes(worldSky), sky)
    assert.equal(fragment.includes(worldGlass), !sky)
    assert.ok(fragment.includes('if(themed)return horizonArt('))
  }
  assert.doesNotMatch(worldGlass, /\btexture\w*\(/)
  for (const [i, route] of routes.entries())
    assert.equal(worldSky.includes('if(course==' + i + ')'), !!route.world)
})

test('Canyon preserves the painted sunset and joins the same panorama at every turn', () => {
  // The original disc spans columns 1105–1137 of the 1254px atlas.
  const width = 1280
  let previous = Infinity
  for (const turn of [-3000,-120,0,120,3000]) {
    const frame = skyFrame(width, 249, 0, 0, turn)
    const [x,y] = sunView({ skyline: 249, lens: 600, sin: 0, cos: 1 }, width, frame, 1, 0, 0, 1)
    assert.ok(x > .5 && x < 1 && x < previous)
    previous = x
    const u = .5 + frame.offset + (x-.5)*width/frame.span
    const v = frame.v0 + ((1-y)*720-frame.top)/frame.height
    assert.ok(Math.abs(canyonSample(u)*1254-1122) < 1)
    assert.ok(Math.abs(v*418-193) < 1)
    for (const radius of [-.013,.013])
      assert.ok(Math.abs(canyonSample(u+radius)-canyonSample(u)-radius) < 1e-7)
  }
  const cuts = [0, ...canyonCuts, 1]
  assert.equal(canyonSample(0), 0)
  assert.equal(canyonSample(1), 1)
  for (let i = 1; i < cuts.length; i++) {
    const left = cuts[i-1], right = cuts[i]
    assert.ok(canyonSample(right) > canyonSample(left))
    const mid = (canyonSample(right) + canyonSample(left)) / 2
    assert.ok(Math.abs(canyonSample((left + right) / 2) - mid) < 1e-7)
  }
})

// Record actual drawing geometry and reject invalid coordinates at a
// panel seam. This also exercises a view narrower than a phone display.
function picture(circuit, tick) {
  const c = mapContext()
  const log = []
  for (const op of ['translate','scale','rect','rotate','arc','ellipse','fillRect','strokeRect','moveTo','lineTo']) {
    c[op] = (...args) => {
      assert.ok(args.every(Number.isFinite), op)
      log.push([op, ...args])
    }
  }
  c.stroke = c.clip = () => {}
  const light = {}
  for (const key of ['haze', 'verge', 'sun', 'trim'])
    light[key] = '#' + daylight[circuit][key].toString(16).padStart(6, '0')
  const panel = skyFrame(390, 245, -.073, 0, -90)
  paintHorizon(c, routes[circuit].world, light, panel, 390, Math.PI, tick, panoramaPanels)
  return log
}

test('each fallback horizon moves on the race clock and reproduces the same replay frame', () => {
  const unique = new Set()
  for (const [i, route] of routes.entries()) if (route.world) {
    const first = picture(i, 185)
    assert.notDeepEqual(picture(i, 758), first)
    assert.deepEqual(picture(i, 185), first)
    unique.add(JSON.stringify(first))
  }
  assert.equal(unique.size, routes.filter(route => route.world).length)
})
