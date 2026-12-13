import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, step, speedLimit } from '../public/game.js'
import {
  circuits,
  clamp,
  hoverHeight,
  makeTrack,
  maxLaps,
  skyRoutesPerLap,
  zonesPerLap,
  visibleObjects,
  powerScale,
  glideLanding,
} from '../public/track.js'
import { snapshot, restore } from '../public/protocol.js'
import { gas, mirrorPilot } from './race-fixture.js'

test('each lap offers a different flight line clear of normal and moving rows', () => {
  for (const circuit of circuits.keys()) {
    for (let seed = 0; seed < 30; seed++) {
      const laps = 1 + seed % maxLaps
      const track = makeTrack(seed, circuit, laps)
      const { rings, objects, length } = track
      assert.deepEqual(rings, makeTrack(seed, circuit, laps).rings)
      const count = skyRoutesPerLap(length)
      const launches = rings.filter(r => !r.index)
      assert.equal(rings.length, 3 * count * laps)
      assert.equal(new Set(launches.map(r => r.d % length)).size, count * laps)
      for (let lap = 0; lap < laps; lap++) {
        const inLap = r => Math.floor(r.d / length) === lap
        const flights = launches.filter(inLap)
        assert.equal(flights.length, count)
        assert.equal(track.zones.filter(inLap).length, zonesPerLap(length))
        for (const [i, r] of flights.entries()) {
          if (i) assert.ok(r.d - flights[i - 1].d >= 225)
          for (const f of [...track.forks, ...track.voyages])
            assert.ok(r.d + 181 < f.start || r.d > f.end + 32)
        }
      }
      for (const [i, r] of rings.entries()) {
        assert.equal(r.index, i % 3)
        assert.ok(r.d % length > 320 && r.d % length < length - 150)
        assert.ok(Math.abs(r.x) <= 0.6)
        assert.ok(objects.every((o) => Math.abs(o.d - r.d) >= 10))
        assert.ok(Math.abs((r.d % 100) - 89) >= 10)
        if (r.index) {
          assert.ok(Math.abs(r.x - rings[i - 1].x) < 0.4)
          assert.ok(r.d - rings[i - 1].d >= 45 && r.d - rings[i - 1].d <= 60)
        }
      }
    }
  }
})

function approach(circuit = 0, power = 1) {
  const w = createGame(11 + circuit, { circuit, power, level: 2, laps: 1 }, [{}])
  w.tick = 0
  w.players.length = 1
  const gate = w.track.rings[0]
  Object.assign(w.players[0], { d: gate.d - 0.01, x: gate.x, v: 55 * powerScale[power] })
  return w
}
function steer(p, r) {
  return { ...gas, steer: clamp((r.x - p.x) * 6 - p.lateral, -1, 1) }
}

test('steering through the chain earns a timed rainbow boost and lands continuously', () => {
  for (const circuit of circuits.keys())
    for (const power of powerScale.keys()) {
      const w = approach(circuit, power)
      const p = w.players[0],
        gates = w.track.rings
      step(w, [gas])
      assert.equal(p.rings, 1)
      assert.equal(p.fx, 'launch')
      assert.equal(hoverHeight(p), 0)
      let third = false
      for (let i = 0; i < 300 && p.jump; i++) {
        const before = hoverHeight(p)
        step(w, [steer(p, gates[Math.min(p.rings, 2)])])
        const h = hoverHeight(p)
        assert.ok(Math.abs(before - h) < 0.26 && h >= 0 && h <= 2.8)
        assert.ok(p.v <= speedLimit * powerScale[power])
        if (p.rings === 3) {
          third = true
          assert.ok(p.trail > 0 && p.boost > 0)
        }
      }
      assert.ok(third && p.landing > 0 && p.glide === -1 && p.rings === 0)
      assert.ok(p.boost >= 119 && p.trail >= 119)
    }
})

test('missing a gate releases the wing for a short descent and a ground route remains open', () => {
  for (const miss of [0, 1, 2]) {
    const w = approach()
    const p = w.players[0]
    w.track.schedule = []
    w.track.objects = [{ type: 'boost', x: -0.8, d: 80 }]
    if (miss === 0) p.x = -Math.sign(p.x) * 0.64
    const gate = w.track.rings[miss]
    while (p.d < gate.d) {
      const r = w.track.rings[p.rings]
      // Stay wide on the launch side to miss the middle gate on either layout.
      const target = p.rings === miss
        ? { x: miss === 1 ? Math.sign(w.track.rings[0].x) * 0.8 : -Math.sign(r.x) * 0.9 }
        : r
      step(w, [steer(p, target)])
    }
    assert.equal(p.rings, 0, JSON.stringify([miss, p.x, gate]))
    assert.equal(p.jump, miss ? glideLanding : 0)
    for (let t = 0; t < glideLanding; t++) step(w, [gas])
    assert.equal(p.trail + p.jump, 0)
    assert.equal(hoverHeight(p), 0)
  }
})

test('launches catch existing jumps and flight state survives synchronization', () => {
  const w = approach()
  const p = w.players[0]
  p.jump = 25
  p.air = 47
  step(w, [gas])
  assert.equal(hoverHeight(p), hoverHeight({ jump: 24, air: 47 }))
  for (let i = 0; i < 12; i++) step(w, [gas])
  const mirror = approach()
  restore(mirror, snapshot(w))
  assert.deepEqual(snapshot(w), snapshot(mirror))
  assert.ok(Math.abs(hoverHeight(p) - hoverHeight(mirror.players[0])) < 0.001)
  const look = (range) => {
    const out = []
    visibleObjects(
      w,
      p,
      (r) => {
        if (r.type === 'ring') out.push(r.index)
      },
      range
    )
    return out
  }
  assert.deepEqual(look(50), [1])
  assert.deepEqual(look(15), [])
  assert.deepEqual(look(110), [1, 2])
})

test('bots can complete the chain with exactly the same controls as a human seat', () => {
  const w = approach()
  const p = w.players[0]
  p.bot = true
  w.players.push({ ...p, id: 1, d: -30, bot: false, v: 0 })
  const { advance } = mirrorPilot(w, p)
  let completed = false
  for (let i = 0; i < 180; i++) {
    advance()
    if (p.rings === 3) completed = true
    if (p.landing) break
  }
  assert.ok(completed && p.landing)
})
