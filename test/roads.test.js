import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sectionsOnLap } from '../public/math.js'
import { createGame, idle, step } from '../public/game.js'
import { botInput } from '../public/pilot.js'
import {
  circuits, circuitLength, forwardSpeed, hz, makeTrack, maxLaps, powerScale, roadHalfWidth,
  skyRoutesPerLap, zonesPerLap,
} from '../public/track.js'
import {
  channel, crossings, cutBridge, express, glacier, jetHeight, jetLift, paths, routeLength, scenic, sky, skyLift,
  travel, voyages, water,
} from '../public/branches.js'
import { spansFor } from '../public/gaps.js'

const seedFor = (n) => Math.imul(n, 0x9e3779b9) >>> 0
const clearance = (a, b) => Math.max(a.start - b.end, b.start - a.end)

test('short races draw every ordering and longer ones move returning passages to new locations', () => {
  const orders = [new Set(), new Set(), new Set()]
  const visits = new Map([sky, water, glacier].map((kind) => [kind, []]))
  for (const length of new Set(circuits.map((_, i) => circuitLength(i)))) {
    for (let laps = 1; laps <= maxLaps; laps++) {
      for (let seed = 0; seed < 64; seed++) {
        const forks = crossings(length, seed, laps)
        const legs = voyages(length, seed, forks)
        const kinds = legs.map((v) => v.kind)
        assert.equal(legs.length, laps)
        assert.equal(new Set(legs.map((v) => v.end - v.start)).size, laps)
        assert.equal(new Set(kinds.slice(0, 3)).size, Math.min(laps, 3))
        if (laps <= 3) orders[laps - 1].add(kinds.join(','))
        for (const kind of visits.keys()) {
          const count = kinds.filter((k) => k === kind).length
          assert.ok(count >= Math.floor(laps / 3) && count <= Math.ceil(laps / 3))
        }
        for (const [lap, leg] of legs.entries()) {
          assert.notEqual(leg.kind, kinds[lap - 1])
          const earlier = legs[kinds.indexOf(leg.kind)]
          if (earlier !== leg) assert.ok(Math.abs(earlier.start % length - leg.start % length) >= 180)
          visits.get(leg.kind).push({ offset: (leg.start % length) / length, span: leg.end - leg.start })
        }
      }
    }
  }
  assert.deepEqual(orders.map((s) => s.size), [3, 6, 6])
  for (const group of visits.values()) {
    assert.ok(group.some((v) => v.offset < 0.25) && group.some((v) => v.offset > 0.7))
    assert.ok(group.some((v) => v.span <= 249) && group.some((v) => v.span >= 720))
    assert.ok(new Set(group.map((v) => v.span)).size > 100)
  }
})

test('every fork, voyage, glider, storm, tunnel and jump fits every engine class', () => {
  const orders = new Set()
  for (const circuit of circuits.keys())
    for (const power of powerScale.keys())
      for (let laps = 1; laps <= maxLaps; laps++)
        for (const i of [0, 1, 2]) {
          const seed = seedFor(i + 3 * (power + powerScale.length * (laps - 1 + maxLaps * circuit)))
          const t = makeTrack(seed, circuit, laps, power)
          const { length } = t
          const spans = t.gaps.map((g) => g.end - g.start)
          const allowed = spansFor(powerScale[power], spans.length)
          assert.ok(spans.length >= laps)
          if (spans.length <= maxLaps) assert.equal(new Set(spans).size, spans.length)
          assert.ok(spans.every((span) => allowed.includes(span)))
          assert.equal(t.zones.length, zonesPerLap(length) * laps)
          for (let lap = 0; lap < laps; lap++) {
            const onLap = (list) => sectionsOnLap(list, length, lap)
            const forks = onLap(t.forks), legs = onLap(t.voyages)
            const storm = t.weather[lap], tunnels = onLap(t.tunnels), gaps = onLap(t.gaps)
            const rings = t.rings.filter((r) => Math.floor(r.d / length) === lap)
            assert.ok(forks.length && legs.length && gaps.length && tunnels.length)
            assert.equal(rings.length, 3 * skyRoutesPerLap(length))
            assert.ok(storm.end - storm.start >= 176)
            for (const fork of forks) for (const leg of legs) {
              orders.add(leg.start < fork.start)
              assert.ok(clearance(fork, leg) >= 120)
            }
            for (const tunnel of tunnels) for (const gap of gaps) assert.ok(clearance(tunnel, gap) >= 60)
            const sections = [...forks, ...legs]
            for (const section of sections) {
              for (const gap of gaps) assert.ok(clearance(section, gap) >= 70)
              for (const tunnel of tunnels) assert.ok(clearance(section, tunnel) >= 60)
              assert.ok(clearance(section, storm) > 0)
            }
            for (let j = 0; j < rings.length; j += 3) {
              const flight = { start: rings[j].d, end: rings[j + 2].d }
              for (const gap of gaps) assert.ok(clearance(flight, gap) >= 33)
              for (const section of sections)
                assert.ok(flight.start > section.end + 32 || flight.end + 81 < section.start)
            }
          }
        }
  assert.equal(orders.size, 2)
})

test('fork signs and simulated travel agree with both roads down to the deck joints', () => {
  for (let i = 0; i < 12; i++) {
    for (const f of crossings(circuitLength(i % circuits.length), seedFor(i), maxLaps)) {
      const lengths = []
      assert.deepEqual(paths(f), [express, scenic])
      assert.equal(routeLength(f, 0), f.end - f.start)
      for (const route of paths(f)) {
        let mesh = 0, driven = 0
        for (let d = f.start; d < f.end; d += 3) {
          const a = channel(f, d, route), b = channel(f, d + 3, route)
          const q = travel(f, d + 1.5, route)
          assert.ok(Math.abs(q.bend) < 1.3 && Math.abs(q.slope) < 0.23)
          assert.ok(Math.abs(q.yaw) < (route === scenic ? 1.19 : 0.3))
          const chord = Math.hypot(3, b.y - a.y, b.center - a.center)
          assert.ok(Math.abs(routeLength(f, route, d, d + 1.5) - chord / 2) < 1e-9)
          mesh += chord
          driven += 3 * q.stretch
        }
        assert.ok(Math.abs(routeLength(f, route) - mesh) < 1e-9)
        assert.ok(Math.abs(routeLength(f, route, f.start - 15, f.end + 8) - mesh - 23) < 1e-9)
        assert.ok(Math.abs(mesh - driven) < 0.02)
        lengths.push(driven)
      }
      const ratio = lengths[1] / lengths[0]
      assert.ok(ratio > 1.14 && ratio < 1.29 && lengths[1] - lengths[0] > 40)
      for (let d = f.start + 1; d < f.end; d++) {
        const a = channel(f, d, express), b = channel(f, d, scenic)
        const gap = (a.center - b.center) * f.side - (a.scale + b.scale) * roadHalfWidth
        const middle = Math.abs(2 * d - f.start - f.end)
        assert.ok(gap > 0)
        if (middle <= (f.end - f.start) / 2) assert.ok(gap > 29)
        if (middle <= 1) {
          assert.ok(gap > 68 && Math.abs(b.y - a.y) > 18)
          assert.equal(a.y > b.y, cutBridge(f))
          assert.ok(a.scale < 0.8 && b.scale === 1)
        }
      }
    }
  }
})

test('all five shapes produce distinct roads with tangent joins at both gates', () => {
  const forks = crossings(circuitLength(0), 71, maxLaps)
  const [base] = forks
  for (const path of paths(base)) {
    const profiles = new Set()
    for (const { shape } of forks) {
      const f = { ...base, shape }
      const points = []
      for (let d = f.start; d < f.end; d += 15)
        points.push(Math.round(channel(f, d, path).center))
      profiles.add(points.join(','))
      for (const [d, step] of [[f.start, 0.01], [f.end, -0.01]]) {
        const a = channel(f, d, path), b = channel(f, d + step, path)
        assert.ok(Math.abs(a.center - b.center) < 1e-6)
        assert.ok(Math.abs(a.y - b.y) < 1e-6)
        assert.ok(Math.abs(a.scale - b.scale) < 1e-6)
      }
    }
    assert.equal(profiles.size, maxLaps)
  }
})

test('at full throttle the shortcut saves real metres even without rewards or hazards', () => {
  for (let lap = 0; lap < maxLaps; lap++) {
    const distances = [express, scenic].map((route) => {
      const w = createGame(71, { circuit: 2, laps: maxLaps, power: 2 }, [{}])
      w.players.length = 1
      w.track.objects = w.track.schedule = []
      w.nextBall = Infinity
      w.tick = hz
      const f = w.track.forks[lap], p = w.players[0]
      Object.assign(p, { route, d: f.start, x: 0, v: 68 })
      let metres = 0
      while (p.d < f.end && w.tick < 10 * hz) {
        const previous = p.d
        const { steer } = botInput({ ...w, tick: w.tick + 1 }, p)
        step(w, [{ ...idle, steer, gas: 1 }])
        // Count only the part of the final tick before the merge.
        metres += forwardSpeed(p) / hz * Math.min(1, (f.end - previous) / (p.d - previous))
        assert.ok(!p.boost && !p.stun && !p.rescue)
      }
      assert.ok(p.d >= f.end && !p.route)
      assert.ok(Math.abs(metres / routeLength(f, route) - 1) < 0.01)
      return metres
    })
    assert.ok(distances[1] > distances[0] + 40)
  }
})

test('each voyage has a single full-width line with a sustained dive or climb', () => {
  for (let i = 0; i < 20; i++) {
    const length = circuitLength(i % circuits.length), seed = seedFor(i)
    for (const f of voyages(length, seed, crossings(length, seed, maxLaps))) {
      assert.deepEqual(paths(f), [f.kind])
      const ramp = f.kind === water ? 60 : 78
      assert.ok(f.end - f.start - 2 * ramp >= 78)
      assert.ok(f.rise !== f.fall && f.rise <= ramp && f.fall <= ramp)
      for (let d = f.start; d <= f.end; d += 3) {
        const q = travel(f, d, f.kind)
        assert.ok(Math.abs(q.slope) <= (f.kind === water ? 0.2 : 0.27))
        assert.ok(Math.abs(q.yaw) < 0.26 && q.stretch < 1.06)
      }
      for (const [d, step] of [[f.start, 0.01], [f.end, -0.01]]) {
        const seam = channel(f, d + step, f.kind)
        assert.ok(Math.abs(seam.y) < 1e-6 && Math.abs(seam.center) < 1e-6)
      }
      const crest = channel(f, f.start + f.rise, f.kind)
      assert.ok(Math.abs(Math.abs(crest.y) - f.peak) < 1e-8)
      for (let d = f.start + ramp; d <= f.end - ramp; d += 3) {
        const q = channel(f, d, f.kind)
        assert.equal(q.scale, 1)
        assert.equal(q.k, 1)
        if (f.kind === water) assert.ok(q.y <= -6)
        else assert.ok(q.y >= 10)
        if (f.kind === sky) {
          assert.ok(skyLift(f, d) + jetLift(f, d, 513) > 1)
          assert.ok(Math.abs(jetLift(f, d, 513)) < 2 * jetHeight)
        }
      }
    }
  }
})
