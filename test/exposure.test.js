import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, idle, step } from '../public/game.js'
import { circuits, hz, makeTrack, maxLaps, sight, skyRoutesPerLap } from '../public/track.js'
import { adaptTicks, elevation, lightAt, tunnelAt } from '../public/exposure.js'
import { conditions, frontAt, sunlight } from '../public/weather.js'
import { gapAt, rampLength } from '../public/gaps.js'
import { rescueTicks, wreck } from '../public/branches.js'
import { restore, snapshot } from '../public/protocol.js'
import { botInput } from '../public/pilot.js'
import { sectionsOnLap } from '../public/math.js'

const midpoint = ({ start, end }) => (start + end) / 2
const apart = (a, b) => Math.max(a.start - b.end, b.start - a.end)

test('every stretch has a different tunnel and jump clear of routes and flights', () => {
  let sheltered = 0
  for (const circuit of circuits.keys()) {
    for (let laps = 1; laps <= maxLaps; laps++) {
      const seed = laps - 1
      const track = makeTrack(seed, circuit, laps)
      const { tunnels, gaps, rings, length } = track
      const count = skyRoutesPerLap(length)
      assert.equal(tunnels.length, count * laps)
      assert.equal(gaps.length, count * laps)
      assert.equal(new Set(tunnels.map((t) => t.variant)).size, Math.min(maxLaps, tunnels.length))
      if (seed === 0) assert.deepEqual(makeTrack(seed, circuit, laps).tunnels, tunnels)
      for (let lap = 0; lap < laps; lap++) {
        assert.equal(sectionsOnLap(tunnels, length, lap).length, count)
        assert.equal(sectionsOnLap(gaps, length, lap).length, count)
      }
      const roads = [...track.forks, ...track.voyages]
      for (const gap of gaps) {
        assert.ok(roads.every(f => apart(gap, f) >= 74))
        assert.ok(tunnels.every(t => apart(gap, t) >= 64))
        for (let i = 0; i < rings.length; i += 3)
          assert.ok(gap.end <= rings[i].d - 33 || gap.start >= rings[i + 2].d + 59)
        assert.equal(tunnelAt(track, gap.start - rampLength), null)
        assert.equal(gapAt(track, gap.start), gap)
        assert.equal(gapAt(track, gap.end), null)
      }
      for (const tunnel of tunnels) {
        const { start, end } = tunnel
        assert.ok(start % length >= 149 && end < (Math.floor(start / length) + 1) * length - 85)
        assert.equal((start % 3) + (end % 3), 0)
        assert.ok(roads.every(f => apart(tunnel, f) >= 61))
        assert.equal(tunnelAt(track, start - 0.01), null)
        assert.equal(tunnelAt(track, start), tunnel)
        assert.equal(tunnelAt(track, end - 0.01), tunnel)
        assert.equal(tunnelAt(track, end), null)
        const d = midpoint(tunnel)
        const sky = conditions(track, d, hz)
        if (frontAt(track, d)) sheltered++
        assert.deepEqual(lightAt(track, d), { shade: 1, tunnel: 1, exit: 0 })
        assert.equal(sunlight(track, d), 0)
        assert.equal(sky.strength, 0)
        assert.equal(sky.grip, 1)
        assert.equal(Math.abs(sky.wind), 0)
      }
      assert.equal(tunnelAt(track, length * laps), null)
    }
  }
  assert.ok(sheltered > 0, 'at least one test tunnel must intersect a storm')
})

test('approaching the grid or a new lap never hides a tunnel or broken road inside draw distance', () => {
  for (const lookup of [tunnelAt, gapAt]) {
    let seam = false
    for (const circuit of circuits.keys()) {
      const track = makeTrack(0, circuit)
      const sections = lookup === tunnelAt ? track.tunnels : track.gaps
      for (const [index, section] of sections.entries()) {
        const lap = Math.floor(section.start / track.length)
        const last = sections[index - 1]
        const sameLap = last && last.end > lap * track.length
        const d = sameLap ? last.end : lap * track.length - 1
        if (last) {
          const tail = d + 2 - last.end
          assert.equal(lookup(track, d + 2, 0, tail), null)
          assert.equal(lookup(track, d + 2, 0, tail + 0.01), last)
        }
        assert.equal(lookup(track, d, section.start - d), section)
        assert.equal(lookup(track, d, section.start - d - 0.01), null)
        if (section.start - d >= sight) continue
        if (lap && !sameLap) seam = true
        assert.equal(lookup(track, d, sight), section)
        assert.equal(lookup(track, d + 1, sight), section)
      }
    }
    assert.ok(seam, 'exercise a seam beyond the starting grid')
  }
})

test('real uphill glare reduces sight and interpolation stays finite across every lap seam', () => {
  let glare = 0
  for (const circuit of circuits.keys()) {
    const track = makeTrack(1, circuit, maxLaps)
    const { length } = track
    assert.equal(elevation(track, -0.5), elevation(track, length * maxLaps - 0.5))
    for (let d = -15.5; d < maxLaps * length + 12; d += 11) {
      const slope = elevation(track, d + 16) - elevation(track, d - 10)
      const intensity = sunlight(track, d)
      const { range } = conditions(track, d, hz, 0, 0)
      assert.ok(Number.isFinite(slope) && range > 0 && range <= 80)
      assert.ok(intensity >= 0 && intensity <= 1)
      if (slope <= 0) assert.equal(intensity, 0)
      if (intensity > 0.8) {
        assert.ok(range < 60)
        glare++
      }
    }
  }
  assert.ok(glare > 0)
})

function race(circuit, seed = 1) {
  const world = createGame(seed, { circuit, laps: 3 }, [{}, {}])
  world.players.length = 2
  world.tick = 4 * hz
  return world
}

test('collectible portals and flight rings work under the tunnel roof', () => {
  // Search real seeded layouts. A new route can move either gate off the roofed stretch.
  for (const type of ['ring', 'portal']) {
    let w, gate
    for (let seed = 0; seed < 80 && !gate; seed++) {
      w = race(2, seed)
      const { track } = w
      const gates = type === 'ring' ? track.rings : track.objects
      gate = gates.find((o) => o.type === type && !o.index && lightAt(track, o.d).tunnel === 1)
    }
    assert.ok(gate, 'missing ' + type + ' in the tunnel')
    const [p] = w.players
    Object.assign(p, { d: gate.d - 0.01, x: gate.x, v: 36 })
    step(w, [{ gas: 1 }, idle])
    assert.ok(p.d > gate.d && !p.rescue && !p.route)
    if (type === 'ring') assert.ok(p.rings === 1 && p.jump)
    else assert.ok(p.boost)
  }
})

test('a stopped driver regains sight by time, with the same transition in a network snapshot', () => {
  assert.ok(adaptTicks >= 2 * hz && adaptTicks <= 3 * hz)
  for (const circuit of circuits.keys()) {
    const w = race(circuit)
    const mirror = race(circuit)
    const [p, q] = w.players
    const { end } = w.track.tunnels[0]
    Object.assign(p, { d: end - 0.0001, x: 0, v: 36 })
    const sync = () => restore(mirror, JSON.parse(JSON.stringify(snapshot(w))))
    sync()
    assert.ok(mirror.players[0].d < end, 'wire precision cannot skip the exit')
    for (const sim of [w, mirror]) step(sim, [{ gas: 1 }, idle])
    assert.ok(p.d > end)
    assert.equal(p.dazzle, adaptTicks)
    assert.equal(mirror.players[0].dazzle, p.dazzle)
    assert.equal(q.dazzle, 0)
    p.v = 0
    let last = 1
    for (let i = 1; i <= adaptTicks + 1; i++) {
      step(w, [{ brake: true }, idle])
      assert.equal(p.dazzle, Math.max(0, adaptTicks - i))
      const level = lightAt(w.track, p.d, p.dazzle).exit
      assert.ok(level >= 0 && level <= last)
      if (i === hz) {
        sync()
        assert.equal(mirror.players[0].dazzle, p.dazzle)
        assert.ok(level > 0 && level < 1)
      }
      last = level
    }
    assert.equal(last, 0)
    assert.ok(p.d < end + 2)
  }
})

test('a crash or a finish cannot freeze the daylight response while another seat is racing', () => {
  const w = race(0)
  const [p, q] = w.players
  Object.assign(p, { d: midpoint(w.track.gaps[0]), dazzle: rescueTicks - 1 })
  wreck(p, w.tick)
  Object.assign(q, { d: w.end - 0.01, v: 36, dazzle: 2 })
  for (let i = 1; i <= rescueTicks; i++) {
    step(w, [idle, idle])
    assert.equal(p.dazzle, Math.max(0, rescueTicks - 1 - i))
    assert.equal(q.dazzle, Math.max(0, 2 - i))
  }
  assert.ok(q.finish && !p.rescue && !w.done)
})

test('computer drivers can target only what is visible inside a tunnel and at its bright exit', () => {
  for (const circuit of circuits.keys()) {
    const w = race(circuit)
    const [p, target] = w.players
    const tunnel = w.track.tunnels[0]
    Object.assign(p, { bot: true, item: 3, v: 42 })
    for (const [d, dazzle] of [
      [midpoint(tunnel), 0],
      [tunnel.end + 0.5, adaptTicks],
    ]) {
      Object.assign(p, { d, dazzle })
      const { range } = conditions(w.track, d, w.tick, p.x, dazzle)
      assert.ok(range > 0 && range < 30)
      target.d = d + range + 0.5
      assert.equal(botInput(w, p).use, false)
      target.d -= 1
      assert.equal(botInput(w, p).use, true)
    }
    target.d += 1
    p.dazzle = 0
    assert.equal(botInput(w, p).use, true)
  }
})
