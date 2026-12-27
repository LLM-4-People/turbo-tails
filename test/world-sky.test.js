import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { panoramaPanels, skyFrame } from '../public/gpu.js'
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
