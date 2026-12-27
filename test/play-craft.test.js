import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { hz } from '../public/chassis.js'
import { createGame, idle, step } from '../public/game.js'
import { restore, snapshot } from '../public/protocol.js'
import { siteCount, siteOwner } from '../public/world-state.js'
import { siteRole, siteX, tickWorld, worldGrip } from '../public/worlds.js'
import {
  pageLift, pageOpen, paintCoverage, paintJoint, paintRibbon, paintStride,
  pigmentGrip, platterAngle, platterBaseRPM, platterRPM,
} from '../public/play-craft.js'
import { gas, mirrorPilot } from './race-fixture.js'

function race(world, direction) {
  const circuit = routes.findIndex(r => r.world === world)
  const w = createGame(105, { circuit, direction, racers: 4 }, [{}, {}, {}, {}])
  w.tick = hz
  return w
}

// Start a fraction of a metre before the sensor. Steering, swept contacts,
// shields, trick arming and paint deposition run through the actual game.
function cross(w, s, id = 0, input = gas, x = siteX({ ...w, tick: w.tick + 1 }, s)) {
  const p = Object.assign(w.players[id], { d: s.d - .2, x, v: 42 })
  step(w, { [id]: input })
  assert.ok(p.d > s.d)
  return p
}

test('one atlas tab opens two distant folds for rivals and passing again extends the wave', () => {
  const w = race('atlas')
  const [tab, page, bridge] = w.track.sites
  cross(w, tab).d += 15
  assert.equal(siteRole(w, tab), null)
  assert.equal(siteCount(w, tab), 1)
  assert.equal(siteX(w, bridge), bridge.x)
  let previous = bridge.x
  for (let i = 0; i < 14 * hz; i++) {
    const x = siteX({ ...w, tick: w.tick + i }, bridge)
    assert.ok(Math.abs(x - previous) < .01, 'a swinging bridge cannot jump across the track')
    previous = x
  }
  assert.equal(previous, -bridge.x)
  w.tick += 10 * hz
  assert.equal(pageLift(w, page), 1)
  assert.equal(pageLift(w, bridge), 1)
  assert.equal(siteRole(w, page), 'jump')
  assert.equal(siteRole(w, bridge), 'shortcut')
  cross(w, tab, 1)
  assert.equal(siteOwner(w, tab), 1)
  assert.equal(pageLift(w, page), 1)
  assert.equal(pageLift(w, bridge), 1)
  const jumper = cross(w, page, 2)
  assert.ok(jumper.jump > hz && jumper.trick)
  w.tick += 13 * hz
  const folded = cross(w, bridge, 3)
  assert.ok(folded.jump && folded.trick)
  assert.ok(folded.d - bridge.d > .85, 'the folded deck shortens actual driving time')
  assert.equal(siteCount(w, bridge), 1)
  w.tick += 40 * hz
  const phases = new Set()
  for (let t = w.tick; t < w.tick + 8 * hz; t++) phases.add(pageLift(w, page, t) > pageOpen)
  assert.equal(phases.size, 2, 'a released page rises and falls on its own')
})

test('the closed page and the lane outside the bridge stay driveable', () => {
  const w = race('atlas')
  const [tab, page, bridge] = w.track.sites
  for (let i = 0; i < hz * 8 && pageLift(w, page, w.tick + 1) > pageOpen; i++) w.tick++
  assert.equal(cross(w, page).jump, 0)
  cross(w, tab, 1)
  w.tick += 14 * hz
  const bypass = cross(w, bridge, 2, gas, -siteX(w, bridge))
  assert.equal(bypass.jump, 0)
  assert.ok(bypass.d - bridge.d < .65)
  assert.equal(siteCount(w, bridge), 0)
})

test('a rival cannot snap the bridge to its starting bank during its return swing', () => {
  const w = race('atlas')
  const [tab, , bridge] = w.track.sites
  cross(w, tab).d += 15
  w.tick += tab.hold
  for (let i = 0; i < 18 * hz && Math.abs(siteX(w, bridge)) > .1; i++) w.tick++
  const lane = siteX(w, bridge)
  assert.ok(Math.abs(lane) <= .1)
  assert.equal(siteRole(w, tab), null)
  cross(w, tab, 1)
  assert.ok(Math.abs(siteX(w, bridge) - lane) < .01)
  assert.equal(siteCount(w, tab), 1)
  w.tick += 20 * hz
  assert.equal(siteRole(w, tab), 'switch')
  assert.equal(siteX(w, bridge), bridge.x)
})

test('paint stays on the circuit, dries into traction and survives a reconnect and a lap seam', () => {
  const w = race('paint')
  const [driver, rival] = w.players
  const size = w.living.length
  Object.assign(driver, { x: .2, v: 44, d: paintStride - .1 })
  tickWorld(w)
  assert.equal(paintCoverage(w), 0)
  step(w, [gas])
  const stroke = paintRibbon(w, 4, 1)
  assert.equal(stroke.owner, driver.id)
  assert.equal(stroke.wet, 1)
  const coverage = paintCoverage(w)
  assert.ok(coverage > 0)
  assert.equal(paintRibbon(w, driver.d, 1), null)
  Object.assign(rival, { x: stroke.x, d: 4 })
  assert.ok(worldGrip(w, rival) < .6)
  assert.equal(pigmentGrip(w, rival.d, rival.x, driver.id), 1)
  assert.equal(pigmentGrip(w, rival.d, -.6, rival.id), 1)
  rival.route = 1
  assert.equal(worldGrip(w, rival), 1)
  rival.route = 0
  w.tick += hz
  tickWorld(w)
  assert.ok(paintRibbon(w, 4, 1).wet < 1, 'staying in one cell cannot renew the paint')
  const replay = race('paint')
  restore(replay, snapshot(w))
  assert.deepEqual(replay.living, w.living)
  assert.notEqual(replay.living, w.living)
  w.tick += 5 * hz
  rival.d += w.track.length
  assert.ok(worldGrip(w, rival) > 1.2)
  assert.equal(paintRibbon(w, rival.d, 1).wet, 0)
  assert.equal(paintCoverage(w), coverage)
  assert.equal(w.living.length, size)
  assert.ok(w.living.every(n => Number.isSafeInteger(n) && n >= 0))
})

test('paint follows a steering line across band boundaries and skips airborne and detached roads', () => {
  const w = race('paint')
  const p = w.players[0]
  Object.assign(p, { x: .22, v: 50, d: paintStride })
  tickWorld(w)
  p.x = .51
  p.d += paintStride
  tickWorld(w)
  const first = paintRibbon(w, 5, 1), second = paintRibbon(w, 15, 2)
  const joint = paintJoint(w, 15, 1, p.id, first.x)
  assert.equal(joint, (first.x + second.x) / 2)
  assert.equal(paintJoint(w, 15, 1, p.id + 1, first.x), first.x)
  assert.ok(pigmentGrip(w, 10, joint, 1) < .6)
  for (const key of ['jump', 'rescue', 'route', 'finish']) {
    p[key] = 1
    p.d += paintStride
    tickWorld(w)
    p[key] = 0
    assert.equal(paintRibbon(w, p.d - 1, 2), null)
  }
  p.d += paintStride
  tickWorld(w)
  assert.equal(paintRibbon(w, p.d - 1, 2), null, 'landing cannot backfill the last airborne cell')
  p.d += paintStride
  tickWorld(w)
  assert.equal(paintRibbon(w, p.d - 1, 2).owner, p.id)
})

test('the same steering input turns further on cured paint and washes out on fresh paint', () => {
  const steer = age => {
    const w = race('paint')
    const [driver, rival] = w.players
    Object.assign(driver, { x: 0, v: 42, d: paintStride })
    if (age != null) tickWorld(w)
    Object.assign(driver, { d: 60, v: 0 })
    Object.assign(rival, { x: 0, v: 42, d: 3, lateral: .4, steer: 1 })
    w.tick += age ?? 0
    for (let i = 0; i < 7; i++) step(w, { 1: { gas: 1, steer: 1 } })
    return rival.x
  }
  const untreated = steer()
  assert.ok(steer(1) < untreated && steer(5 * hz) > untreated)
})

test('a bucket spills ahead of its driver while the fan cures a rival’s fresh line', () => {
  const w = race('paint')
  const [bucket, fan] = w.track.sites
  const driver = cross(w, bucket)
  const spill = paintRibbon(w, bucket.d, bucket.side + 1)
  assert.equal(spill.owner, driver.id)
  assert.equal(spill.wet, 1)
  assert.equal(worldGrip(w, driver), 1)
  assert.ok(pigmentGrip(w, bucket.d, spill.x, 1) < .6)
  assert.equal(siteRole(w, bucket), null)
  const d = Math.ceil(fan.d / paintStride) * paintStride
  Object.assign(driver, { x: .55, lateral: 0, d: d + paintStride })
  tickWorld(w)
  assert.ok(pigmentGrip(w, d, driver.x, 1) < .6)
  cross(w, fan, 1)
  assert.equal(paintRibbon(w, d, 2).wet, 0)
  assert.ok(pigmentGrip(w, d, .55, 1) > 1.2)
})

test('a speed change and a second tap preserve record phase for both the grooves and the needle', () => {
  const w = race('vinyl')
  const [button, disc, needle, , other] = w.track.sites
  assert.equal(platterRPM(w, disc), platterBaseRPM)
  for (const id of [0, 1]) {
    const before = platterAngle(w, disc, w.tick + 1)
    const x = siteX({ ...w, tick: w.tick + 1 }, needle)
    cross(w, button, id).d += 15
    assert.equal(platterAngle(w, disc), before)
    assert.equal(siteX(w, needle), x)
    assert.equal(platterRPM(w, disc), 45)
    assert.equal(platterRPM(w, other), platterBaseRPM)
    w.tick += hz * 3
  }
  const replay = race('vinyl')
  restore(replay, snapshot(w))
  assert.equal(platterAngle(w, disc), platterAngle(replay, disc))
  assert.equal(siteX(w, needle), siteX(replay, needle))
  const fast = Math.abs(platterAngle(w, disc, w.tick + 1) - platterAngle(w, disc))
  w.tick += 30 * hz
  const slow = Math.abs(platterAngle(w, disc, w.tick + 1) - platterAngle(w, disc))
  assert.ok(Math.abs(fast / slow - 45 / platterBaseRPM) < 1e-9)
})

test('coasting extends the platter jump, braking bypasses it and the opposite groove slows a kart', () => {
  const drive = (input, side = 1, fast = false) => {
    const w = race('vinyl')
    const [button, disc] = w.track.sites
    if (fast) cross(w, button)
    const p = cross(w, disc, 1, input, disc.x * side)
    return { air: p.jump, distance: p.d - disc.d, trick: p.trick }
  }
  const power = drive(gas)
  const coast = drive(idle)
  const quick = drive(idle, 1, true)
  const against = drive(gas, -1)
  assert.ok(quick.air > coast.air && coast.air > power.air && power.air > 0)
  assert.ok(quick.trick && coast.trick && power.trick)
  assert.equal(drive({ brake: true }).air, 0)
  assert.equal(against.air, 0)
  assert.ok(against.distance < power.distance && quick.distance > coast.distance)
})

for (const world of ['paint', 'vinyl']) {
  test(world + ' hazards match the visible moving target, mirror, respect shields and affect bots equally', () => {
    const w = race(world)
    const target = w.track.sites[2]
    const reverse = race(world, 'mirror')
    assert.equal(siteX(w, target), -siteX(reverse, reverse.track.sites[2]))
    assert.notEqual(siteX(w, target), siteX({ ...w, tick: w.tick + hz }, target))
    const p = Object.assign(w.players[0], {
      d: target.d - .2, x: siteX({ ...w, tick: w.tick + 1 }, target), bot: true, v: 43,
    })
    const { advance } = mirrorPilot(w, p)
    advance()
    assert.ok(world === 'paint' ? p.frost : p.stun)
    const shield = race(world)
    shield.players[0].shield = 60
    const protectedDriver = cross(shield, target)
    assert.equal(protectedDriver.shield, 0)
    assert.equal(protectedDriver.stun + protectedDriver.frost, 0)
    const safe = race(world)
    safe.perils = 'off'
    cross(safe, target)
    assert.equal(siteCount(safe, target), 0)
  })
}
