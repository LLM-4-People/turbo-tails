import assert from 'node:assert/strict'
import { test } from 'node:test'
import { edgeProfile } from '../public/environment.js'
import { channel, sky, skyLift, jetLift, jet } from '../public/branches.js'
import { skySection, skyView } from '../public/stratosphere.js'
import { roadHalfWidth } from '../public/track.js'

test('airborne hoops match the moving jet through a bank even with effects paused', () => {
  const flight = { kind: sky, start: 120, end: 390, peak: 14, side: 1, shape: 1, phase: .3 }
  const pilot = { d: 186, x: -.25, route: sky }
  const w = { track: { id: 3 }, tick: 943 }
  const world = {
    sideLimit: 1, sea: -2,
    layout: { edge: edgeProfile(w.track.id), width: () => 18, height: () => .14 },
    frame: () => ({ x: 0, y: -8, s: 0, c: 1 }),
    at: (d, x, y = 0) => [x, y - .095 * Math.min(10, Math.max(-10, x)), d - pilot.d + 8],
  }
  let station, hoops = 0, backdrop = 0
  const draw = {
    atlas: { life: [], foliage: [], places: [], wilds: [] },
    billboard() {},
    quad(a, b, c, d, color, material, uv, alpha, normal) {
      assert.ok([a, b, c, d].every(v => v.every(Number.isFinite)))
      assert.notEqual(material, -24)
      if (material === -61 && !uv) backdrop++
      if (material !== -62 || normal?.[2] !== 1) return
      const line = channel(flight, station, sky)
      const x = line.center + jet(flight, station, w.tick) * line.scale * roadHalfWidth
      const y = line.y + skyLift(flight, station) + jetLift(flight, station, w.tick) + 1.55
      const expected = world.at(station, x, y)
      for (let j = 0; j < 3; j++) {
        const centre = (a[j] + b[j] + c[j] + d[j]) / 4
        assert.ok(Math.abs(centre - expected[j]) < 1e-9)
      }
      hoops++
    },
  }
  assert.equal(skyView(flight, flight.start), 0)
  assert.equal(skyView(flight, pilot.d), 1)
  assert.equal(skyView(flight, flight.end), 0)
  for (station = pilot.d - 12; station < flight.end; station += 3)
    skySection(draw, world, w, pilot, station, flight, 0)
  assert.equal(backdrop, 1)
  assert.ok(hoops >= 4)
})

test('sky chevrons fade continuously in either viewing direction at both detail levels', () => {
  const f = { kind: sky, start: 120, end: 390, peak: 14, side: 1, shape: 1, phase: .3 }
  const station = f.start + 45
  const world = { at: (d, x, y) => [x, y, d], flightBackdrop: f, sideLimit: 1 }
  const w = { track: { id: 3 }, tick: 0 }
  let opacity
  const draw = {
    billboard() {},
    quad(a, b, c, d, color, material, uv, alpha, normal) {
      if (material === -62 && normal?.[2] === -1) opacity.push(alpha)
    },
  }
  for (const compact of [true, false]) for (const side of [-1, 1]) {
    world.compact = compact
    let last = 0
    const limit = compact ? 110 : 172
    for (let gap = limit; gap >= limit - 25; gap--) {
      opacity = []
      skySection(draw, world, w, { d: station + side * gap }, station, f, 0)
      assert.equal(opacity.length, gap === limit ? 0 : 2)
      const current = opacity[0] ?? 0
      assert.equal(opacity[0], opacity[1])
      assert.ok(current >= last && current - last < .065)
      last = current
    }
    assert.equal(last, .94)
  }
})
