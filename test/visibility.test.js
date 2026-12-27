import assert from 'node:assert/strict'
import test from 'node:test'
import { paths } from '../public/branches.js'
import { riderLine, routed } from '../public/channels.js'
import { labelVisibility, objectVisibility, racerVisibility, visibility, visibleRacer } from '../public/environment.js'
import { drawActors } from '../public/gpu.js'
import { createVehicle } from '../public/vehicle.js'
import { gas } from './race-fixture.js'
import { createGame, step } from '../public/game.js'
import { cameraFor, projector, raceView, rigs } from '../public/camera.js'
import { hz, roadHalfWidth, sight } from '../public/track.js'

test('the chase camera keeps overtaken karts until they pass the lens', () => {
  const driver = { d: 220.5 }
  for (const rear of [5.3, 6.5, 8.2, 9.3, 11.95, 12.6]) {
    const focus = [.2, -4.5, rear]
    for (const side of [-1, 1]) {
      let last = 1
      for (let gap = 0; gap <= rear; gap += .05) {
        const rival = { d: driver.d - gap }
        const z = rear - gap
        const submitted = visibleRacer(rival, driver, rear, 0)
        const opacity = racerVisibility(focus, [3.1 * side, -4.5, z])
        if (z >= 2.6) assert.equal(opacity, 1)
        if (opacity > .004) assert.equal(submitted, rival)
        if (z < 1) assert.equal(submitted, undefined)
        assert.ok(opacity <= last && last - opacity < .06)
        last = opacity
      }
      assert.equal(last, 0)
    }
    assert.equal(visibleRacer({ d: driver.d + sight + 1 }, driver, rear, 0), undefined)
  }
})

test('a pursuer can pass over or beside the driver without fading', () => {
  const focus = [2, -4.5, 10]
  assert.equal(racerVisibility(focus, [2, -4.5, 10]), 1)
  const aligned = racerVisibility(focus, [1, -3.2, 5])
  assert.ok(aligned > 0 && aligned < .3)
  assert.equal(racerVisibility(focus, [1, 2, 5]), 1)
  assert.equal(racerVisibility(focus, [-1.5, -3.2, 5]), 1)
  for (const type of ['portal', 'ring']) {
    assert.equal(objectVisibility({ type, d: 8.5 }, { d: 10 }), .5)
    assert.equal(objectVisibility({ type, d: 7 }, { d: 10 }), 0)
  }
})

test('a close pursuer clears the player silhouette without losing unobstructed side passes', () => {
  // Contact centres from the Tiny Trouble opening at tick 79, in metres.
  const driver = [-.3574, -6.25, 11.5046]
  const rival = [1.9729, -6.25, 9.1508]
  const overlap = racerVisibility(driver, rival)
  assert.ok(overlap > 0 && overlap < .2)
  assert.equal(racerVisibility(driver, rival, .72, .72), 1)
  assert.ok(racerVisibility(driver, rival, 1.32, 1.32) < overlap)
  for (const side of [-1, 1]) {
    const clear = [driver[0] + side * 3.1, rival[1], rival[2]]
    assert.equal(racerVisibility(driver, clear), 1)
  }
})

test('nameplates remain above side-by-side rivals and respect visibility and route changes', () => {
  const p = { d: 45, route: 1 }
  const r = { ...p }
  assert.equal(labelVisibility(p, p, 80), 0)
  assert.equal(labelVisibility(r, p, 80), 1)
  assert.equal(labelVisibility({ ...r, d: 43.75 }, p, 80), .5)
  assert.equal(labelVisibility({ ...r, d: 43 }, p, 80), 0)
  assert.equal(labelVisibility({ ...r, route: 2 }, p, 80), 0)
  assert.equal(labelVisibility({ ...r, d: 53 }, p, 8), 0)
  assert.equal(labelVisibility({ ...r, d: 53 }, p, 80), 1)
})

test('boost and banking preserve independent visibility on separate roads', () => {
  const w = createGame(3, { circuit: 4, laps: 3 }, [{}, {}])
  const [p, r] = w.players
  for (const fork of w.track.forks) {
    const [a, b] = paths(fork)
    Object.assign(p, { d: (fork.start + fork.end) / 2, route: a, x: .2, v: 77, lateral: 1.9, boost: 50 })
    Object.assign(r, { d: p.d - 3.1, route: b, x: .2 })
    const camera = { heightAt: () => 0, pitch: .09, line: riderLine(w.track, p) }
    for (const lens of [318, 600]) {
      const world = projector(w, p, camera, lens, lens * 2, 0)
      const axle = (driver) => {
        const { space, actor } = routed(world, w.track, driver)
        return space.at(actor.d, actor.x * roadHalfWidth)
      }
      for (const gap of [3.1, 1]) {
        r.d = p.d - gap
        assert.equal(visibleRacer(r, p, world.rear, 0), r)
        const focus = axle(p), rival = axle(r)
        // On the outside arm, a turn can carry the older row through
        // the near plane. Only the usual depth fade should apply.
        const clear = [focus[0] + 10, focus[1], rival[2]]
        assert.equal(racerVisibility(focus, rival), racerVisibility(focus, clear))
        if (gap === 1) assert.equal(racerVisibility(focus, rival), 1)
      }
    }
  }
})

test('live finishers coast without changing the result or replaying the same motion twice', () => {
  const driver = { d: 998 }
  const rival = Object.freeze({ d: 1000, finish: 120, v: 48, lateral: 0 })
  const early = visibleRacer(rival, driver, 9, rival.finish + hz / 2)
  const late = visibleRacer(rival, driver, 9, rival.finish + hz * 1.75)
  assert.ok(early.d > rival.d && late.d > early.d)
  assert.equal(early.coastAlpha, 1)
  assert.ok(late.coastAlpha > 0 && late.coastAlpha < 1)
  assert.equal(visibleRacer(rival, driver, 9, rival.finish + 2 * hz), undefined)
  assert.equal(visibleRacer(rival, driver, 9, rival.finish + hz, true), undefined)
  assert.equal(visibleRacer(rival, rival, 9, rival.finish + 4 * hz), rival)
})

// Inspect the real actor pass, including its depth sort, per-object opacity,
// emitted shell and light passes. No rasterization or colour matching needed.
function pickupFrame(w, p, width = 1280, yaw = 0) {
  const camera = cameraFor(w.track, p)
  if (yaw) camera.chase = { mix: rigs[0], x: yaw, field: 1 }
  const view = raceView(w, p, camera, width, 0)
  view.compact = width < 800
  view.sideLimit = width * .54 / view.lens
  const row = []
  let actor, gap, opacity
  const draw = {
    distance(d, limit) {
      gap = d
      actor = null
      opacity = visibility(gap, limit, view)
      return opacity > 0
    },
    coverage() {},
    vehicle: () => 2,
    fade(k) { opacity *= k },
    quad(a, b, c, d, color, material, uv, alpha) {
      if (material === -8) {
        actor = { d: Math.round(gap + p.d), opacity, glow: alpha, faces: 0, glints: 0 }
        row.push(actor)
      }
      if (actor && material === -5) actor.faces++
    },
    billboard(point, width, height, image, color, alpha, material) {
      if (actor && material === -4) actor.glints++
    },
  }
  drawActors(draw, view, w, p, w.tick, camera, width, view.horizon, view.bank)
  return row
}

test('a claimed row keeps its other bubbles solid through the pass, independently for both seats', () => {
  const w = createGame(847, { circuit: 0, laps: 1 }, [{}, {}])
  const [p, other] = w.players
  w.players.length = 2
  const first = w.track.objects[0].d
  const far = first + 90
  w.track.objects = [first, far].flatMap(d => [-.63, 0, .63].map(x => ({ type: 'box', d, x })))
  w.tick = 120
  Object.assign(p, { d: first - 2.5, x: 0, v: 62 })
  Object.assign(other, { d: first - 11, x: 0, v: 48 })
  const before = pickupFrame(w, p)
  const live = before.filter(o => o.d === first)
  assert.equal(live.length, 3)
  assert.ok(live.every(o => o.glints && o.faces))
  step(w, [gas, gas])
  assert.equal(p.boxX, 0)
  assert.equal(p.boxD, first)
  for (const gap of [first - p.d, 0, -1, -3.15]) {
    p.d = first - gap
    for (const width of [1280, 640]) {
      const frame = pickupFrame(w, p, width)
      const passed = frame.filter(o => o.d === first)
      assert.equal(passed.length, 2)
      for (const o of passed) {
        assert.equal(o.opacity, 1)
        assert.equal(o.faces, live[0].faces)
        assert.ok(o.glow > 0 && o.glow < live[0].glow && !o.glints)
      }
      assert.deepEqual(frame.filter(o => o.d === far), before.filter(o => o.d === far))
    }
  }
  const others = pickupFrame(w, other).filter(o => o.d === first)
  assert.deepEqual(others, live)
  p.d = first + 16
  assert.ok(!pickupFrame(w, p).some(o => o.d === first))
  const rear = pickupFrame(w, p, 1280, Math.PI).filter(o => o.d === first)
  assert.equal(rear.length, 2)
  assert.ok(rear.every(o => o.opacity === 1 && o.faces))
})

test('off-centre pickup sparks travel to the kart without jumping across the road', () => {
  const [p] = createGame(1, { circuit: 0 }, [{}]).players
  const vehicle = createVehicle()
  const space = {
    frame: () => ({ s: 0, c: 1, slope: 0, grade: 0, z: 12 }),
    at: (d, x, y = 0) => [x, y, 12 + d - p.d],
  }
  Object.assign(p, { v: 48, item: 1, pickup: 156, boxD: 66, boxX: 0 })
  // Hold the burst age fixed to isolate its attachment from particle flight.
  function center(metres) {
    p.d = p.boxD + metres
    const sparks = []
    vehicle({
      vectors: [], quad() {},
      billboard(position, width, height, uv, color, alpha, material) {
        if (material === -4 && Math.abs(height / width - 1.92) < 1e-6) sparks.push(position[0])
      },
    }, space, p, true, p.pickup + 12)
    assert.ok(sparks.length)
    return sparks.reduce((a, x) => a + x) / sparks.length
  }
  for (const x of [.3, -.82]) {
    p.x = x
    const positions = Array.from({ length: 12 }, (_, d) => center(d))
    const travel = positions.at(-1) - positions[0]
    assert.ok(Math.abs(travel) > 1)
    for (let i = 1; i < positions.length; i++) {
      const delta = (positions[i] - positions[i - 1]) / travel
      assert.ok(delta >= 0 && delta < .2)
    }
  }
})
