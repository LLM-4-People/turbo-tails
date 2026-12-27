import assert from 'node:assert/strict'
import test from 'node:test'
import { paths } from '../public/branches.js'
import { riderLine, routed } from '../public/channels.js'
import { labelVisibility, objectVisibility, racerVisibility, visibleRacer } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { projector } from '../public/camera.js'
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
      assert.equal(visibleRacer(r, p, world.rear, 0), r)
      assert.equal(racerVisibility(axle(p), axle(r)), 1)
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
