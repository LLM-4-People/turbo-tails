import assert from 'node:assert/strict'
import test from 'node:test'
import { sky, water } from '../public/branches.js'
import { diveState } from '../public/submerge.js'
import { hz } from '../public/track.js'
import { waterVisor } from '../public/visor.js'
import { airVisor } from '../public/slipstream.js'

// Trace the submitted sprites, their transforms and the opacity seen by
// the following HUD. Raster appearance is tested separately in Chromium.
function context() {
  const stack = [],
    calls = []
  const gradient = () => ({ addColorStop() {} })
  const c = {
    calls,
    globalAlpha: 1,
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    save() {
      stack.push(this.globalAlpha)
    },
    restore() {
      this.globalAlpha = stack.pop()
    },
  }
  for (const op of [
    'translate',
    'rotate',
    'drawImage',
    'fillRect',
    'moveTo',
    'bezierCurveTo',
    'quadraticCurveTo',
    'beginPath',
    'ellipse',
    'fill',
  ]) {
    c[op] = (...args) => {
      if (op === 'drawImage') args.shift()
      assert.ok(args.every(Number.isFinite) && c.globalAlpha >= 0 && c.globalAlpha <= 1)
      calls.push([op, c.globalAlpha, ...args])
    }
  }
  return c
}

function lens(t) {
  globalThis.document = { createElement: () => ({ getContext: context }) }
  t.after(() => {
    delete globalThis.document
  })
  const f = { start: 620, end: 920, kind: water, peak: 7, side: 1, shape: 1, phase: 0.39 }
  const w = { seed: 3258, tick: 539, track: { length: 1000, voyages: [f] } }
  const p = { id: 0, v: 60, d: f.end, lateral: 0.73 }
  function draw(r = p, visor = true, width = 1280, replay = false) {
    const c = context()
    const immersion = diveState(w.track, r.d, 9)[0]
    waterVisor(c, w, r, width, { immersion, replay, visor })
    assert.equal(c.globalAlpha, 1)
    return c.calls
  }
  return { w, p, f, draw }
}

test('the camera crosses two waterlines and carries beads onto the road', (t) => {
  const { p, f, draw } = lens(t)
  for (const d of [f.start - 1, f.start, f.start + 75, f.end - 50, f.end + 119]) {
    assert.equal(draw({ ...p, d }).length, 0)
  }
  for (const d of [f.start + 24, f.end - 24, f.end, f.end + 21]) {
    for (const width of [335, 640, 1280, 1920]) {
      assert.ok(draw({ ...p, d }, true, width).some(([op]) => op === 'drawImage'))
    }
  }
  assert.equal(draw(p, false).length, 0)
  assert.equal(draw({ ...p, rescue: 20 }).length, 0)
  assert.equal(draw({ ...p, finish: 230 }).length, 0)
  f.kind = sky
  assert.equal(draw().length, 0)
})

test('split seats, replays, repeated frames and a stopped kart have independent runoff', (t) => {
  const { p, f, w, draw } = lens(t)
  const first = draw()
  assert.notDeepEqual(first, draw({ ...p, id: 1 }))
  assert.deepEqual(first, draw())
  assert.deepEqual(first, draw({ ...p }, true, 1280, true))
  p.v = 0
  w.tick += hz
  const still = draw()
  assert.ok(still.length && still.some(([op]) => op === 'drawImage'))
  assert.deepEqual(still, draw())
  w.tick += 5 * hz
  assert.equal(draw().length, 0)
  assert.ok(draw({ ...p, id: 1, d: f.end + 1 }).length)
  assert.ok(draw({ ...p }, true, 1280, true).length)
  w.tick = 539
  p.v = 60
  assert.deepEqual(first, draw())
})

test('a new seed resets the spray and runoff without copying either into a replay', (t) => {
  const { w, p, draw } = lens(t)
  const clean = structuredClone({ track: w.track, p })
  const first = draw()
  w.tick += 6 * hz
  assert.equal(draw().length, 0)
  w.seed++
  const next = draw()
  assert.ok(next.length)
  assert.notDeepEqual(next, first)
  assert.deepEqual(next, draw({ ...p }, true, 1280, true))
  assert.deepEqual(structuredClone({ track: w.track, p }), clean)
})

test('each canvas reuses its own water and cloud sprites', (t) => {
  const { w, p, f } = lens(t)
  const crossing = { ...f, kind: sky }
  const flight = { ...w, track: { ...w.track, id: 2, voyages: [crossing] } }
  const pilot = { ...p, route: sky, d: f.start + 26, altitude: -1, climb: 0 }
  const camera = { line: { yaw: 0 }, pitch: 0, speedEffects: 0 }
  function sprites(c) {
    const images = new Set()
    c.drawImage = image => images.add(image)
    waterVisor(c, w, { ...p, d: f.start + 24 }, 1280, { immersion: .45 })
    airVisor(c, flight, pilot, 1280, camera)
    return [...images]
  }
  const c = context(), first = sprites(c)
  assert.equal(first.length, 3)
  assert.ok(sprites(c).every((image, i) => image === first[i]))
  assert.ok(sprites(context()).every(image => !first.includes(image)))
})
