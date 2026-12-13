import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { hz, pilots } from '../public/track.js'
import { sky, water } from '../public/branches.js'
import { adaptTicks } from '../public/exposure.js'
import { previewKart } from '../public/exhibit.js'
import { createReaction } from '../public/vehicle.js'
import { joints, studioFrame } from '../public/joints.js'
import { bones } from '../public/sculpt.js'

const { players, track } = createGame(1, { circuit: 4 }, [{}])
const driver = { ...players[0], d: 240, x: 0, v: 49 }

test('each greeting uses the shoulders, keeps the neck in range and returns to driving', () => {
  const reaction = createReaction()
  const base = studioFrame(0)
  const styles = new Set()
  for (const skin of pilots.keys()) {
    let world, lift = 0, turn = 0
    for (let tick = 0; tick <= 2.25 * hz; tick++) {
      world = previewKart(world, { skin, car: skin }, { circuit: 0 }, 1000 * tick / hz, 16 / 9)
      const p = world.players[0]
      const pose = reaction(p, world.tick, -0.33, world.players, world.track)
      assert.ok(Math.abs(pose.focus - pose.shoulder) <= 1.19)
      lift = Math.max(lift, pose.lift)
      turn = Math.min(turn, pose.focus)
      if (pose.lift > 0.95) styles.add(pose.hand)
      if (tick % 10 === 0) assert.ok(joints(base, p, tick, pose).every(Number.isFinite))
      if (tick > 2 * hz) assert.ok(Math.abs(pose.focus) < 0.4 && pose.lift === 0)
    }
    assert.ok(turn < -1.6 && lift > 0.9)
  }
  assert.ok(styles.size >= 4)
})

test('drivers follow a passing rival on their own road without staring at a queue', () => {
  const reaction = createReaction()
  function sample(x, v, route = 0, extra = {}) {
    const p = Object.freeze({ ...driver, ...extra })
    const rival = Object.freeze({ ...driver, id: 1, x, route, v })
    const racers = [p, rival]
    const pose = reaction(p, 222, -0.4, racers)
    assert.equal(pose, reaction(p, 222, 0.7, racers))
    return pose
  }
  const pass = sample(0.55, 63)
  assert.ok(pass.focus > 0.7 && pass.gazeX > 0)
  assert.ok(sample(-0.55, 35).focus < -0.7)
  assert.ok(Math.abs(sample(0.55, driver.v).focus) < 0.25)
  assert.ok(Math.abs(sample(0.55, 63, sky).focus) < 0.1)
  assert.ok(sample(0.55, 63, 0, { steer: -1, brake: 1 }).focus < -0.2)
  assert.ok(Math.abs(sample(0.55, 63, 0, { photo: 0.001, place: 1 }).focus - pass.focus) < 0.01)
})

test('the driver braces on the exposed side of a moving hazard and holds the wheel', () => {
  const reaction = createReaction()
  const f = track.perils.find(Boolean)
  const p = { ...driver, d: f.start + 9, fx: 'star', stamp: 205 }
  const risk = reaction({ ...p, x: f.side * 0.88 }, 222, 0, null, track)
  const clear = reaction({ ...p, x: -f.side * 0.88 }, 222, 0, null, track)
  assert.ok((clear.tilt - risk.tilt) * f.side > 0.13)
  assert.ok(risk.duck > clear.duck + 0.1 && risk.squint > clear.squint)
  assert.ok(risk.lift < 0.1 && clear.lift > 0.9)
})

test('eyes look into the coming bend and narrow on a sunlit climb', () => {
  const reaction = createReaction()
  const road = {
    id: 0,
    length: 512,
    height: Float32Array.from({ length: 512 }, (_, d) => d * 0.2),
    bend: new Float32Array(512).fill(1, driver.d + 12),
  }
  const climbing = reaction(driver, 222, 0, null, road)
  const level = reaction(driver, 222, 0)
  assert.ok(climbing.focus > level.focus + 0.15 && climbing.gazeX > level.gazeX)
  assert.ok(climbing.squint > 0.4 && climbing.gazeY < level.gazeY)
  assert.equal(reaction({ ...driver, route: water }, 222, 0, null, road).squint, 0)
})

test('light, steering, climb and suspension move the head and eyes independently', () => {
  const reaction = createReaction()
  const pose = extra => reaction({ ...driver, ...extra }, 222, 0)
  const level = pose({})
  const glare = pose({ dazzle: adaptTicks })
  assert.ok(glare.squint > 0.4 && glare.gazeY < level.gazeY && glare.duck > level.duck)
  assert.ok(pose({ steer: 1 }).tilt > 0.2 && pose({ steer: -1 }).gazeX < -0.1)
  assert.ok(pose({ route: sky, climb: 11 }).gazeY > level.gazeY)
  assert.ok(pose({ route: water, climb: -7 }).gazeY < level.gazeY)
  assert.ok(pose({ heaveRate: -3 }).duck > level.duck)
  assert.ok(pose({ rollRate: 1.5 }).tilt < level.tilt)
  const launch = reaction({ ...driver, steer: 1, dazzle: adaptTicks }, 0, 0)
  assert.ok(launch.tilt > 0.2 && launch.squint > 0.4)
})

test('a blink continues across the launch tick while the studio portrait keeps its eyes open', () => {
  const base = studioFrame(0)
  const p = { ...driver, skin: 8 }
  const scaleY = bones.indexOf('eyeR') * 16 + 5
  const height = (t, stage) => joints(base, p, t, {}, stage)[scaleY]
  const launch = height(0, false)
  assert.ok(launch < 0.95 && Math.abs(launch - height(0.001, false)) < 0.001)
  assert.equal(height(0, true), 1)
})

test('a sudden reversal cannot snap the head, shoulders or hand between fractional ticks', () => {
  const reaction = createReaction()
  const p = { ...driver, intro: 0.76, salute: 1 }
  const racers = [p]
  let last = reaction(p, 45, -0.3, racers)
  delete p.intro
  Object.assign(p, { salute: 0, steer: 1, brake: 1, rollRate: 2, contact: 44 })
  for (let t = 45.5; t <= 76; t += 0.5) {
    const next = reaction(p, t, 0, racers)
    assert.ok(Math.abs(next.focus - last.focus) < 0.08)
    assert.ok(Math.abs(next.shoulder - last.shoulder) < 0.03)
    assert.ok(Math.abs(next.lift - last.lift) < 0.05)
    assert.ok(Math.abs(next.duck - last.duck) < 0.04)
    assert.ok(Math.abs(next.gazeX - last.gazeX) < 0.05)
    assert.ok(Math.abs(next.squint - last.squint) < 0.1)
    assert.ok(Math.abs(next.focus - next.shoulder) < 1.19)
    last = next
  }
  assert.ok(last.focus > 0 && last.lift === 0)
})

test('a second renderer can sample the same driver independently without changing the first pose', () => {
  const live = createReaction(), preview = createReaction()
  const p = { ...driver, steer: -1, v: 65 }
  const racers = [p]
  const first = live(p, 51, 0, racers)
  p.steer = 1
  const second = preview(p, 51, 0, racers)
  assert.ok(first.tilt < 0 && second.tilt > 0)
  assert.equal(live(p, 51, 0, racers), first)
  assert.equal(preview(p, 51, 0, racers), second)
})
