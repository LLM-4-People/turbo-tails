import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, step } from '../public/game.js'
import { sectionsOnLap } from '../public/math.js'
import { botInput } from '../public/pilot.js'
import { snapshot, restore } from '../public/protocol.js'
import { circuits, hz, makeTrack, maxLaps, powerScale, topSpeed } from '../public/track.js'
import {
  amount,
  blizzard,
  conditions,
  roadConditions,
  weatherPatch,
  weatherDepth,
  fire,
  fog,
  frontAt,
  frost,
  rain,
  sandstorm,
  sunlight,
  weatherTypes,
} from '../public/weather.js'
import { mirrorPilot } from './race-fixture.js'

const types = weatherTypes.flatMap((spec, i) => (spec ? [i] : []))
const midpoint = (f) => (f.start + f.end) / 2

test('fronts vary between laps and clear the grid, route splits and finish', () => {
  const observed = new Set()
  for (const circuit of circuits.keys()) {
    const openings = new Set()
    for (let i = 0; i < 8; i++) {
      const seed = Math.imul(i, 0x9e3779b9) >>> 0
      for (let laps = 1; laps <= maxLaps; laps++) {
        const track = makeTrack(seed, circuit, laps)
        const { weather, length } = track
        openings.add(weather[0].type)
        const sequence = weather.map((f) => f.type)
        assert.equal(weather.length, laps)
        assert.equal(new Set(sequence).size, Math.min(laps, 3))
        if (laps === 5) assert.notDeepEqual(sequence.slice(0, 2), sequence.slice(3))

        for (let lap = 0; lap < laps; lap++) {
          const f = weather[lap]
          observed.add(f.type)
          assert.notEqual(f.type, weather[lap - 1]?.type)
          const earlier = weather.find((front) => front.type === f.type)
          if (earlier !== f) {
            assert.equal(f.side, -earlier.side)
            assert.notEqual(f.phase, earlier.phase)
            assert.ok(Math.abs(f.power - earlier.power) > 0.03)
          }
          assert.ok(f.start > lap * length + 168 && f.end < (lap + 1) * length - 65)
          for (const roads of [track.forks, track.voyages])
            for (const split of sectionsOnLap(roads, length, lap))
              assert.ok(f.end <= split.start - 80 || f.start >= split.end + 35)
          assert.equal(frontAt(track, f.start - 100), undefined)
          assert.equal(frontAt(track, f.start - 100, 100), f)
          assert.equal(frontAt(track, midpoint(f)), f)
          assert.equal(frontAt(track, f.end), undefined)
          assert.equal(amount(f, f.start), 0)
          assert.equal(amount(f, f.end), 0)
          assert.ok(f.power > 0 && f.power <= 1)
          assert.equal(amount(f, midpoint(f)), f.power)
          assert.ok(amount(f, f.start + 10) < amount(f, f.start + 30))
          assert.ok(amount(f, f.end - 10) < amount(f, f.end - 30))
        }
      }
    }
    assert.ok(openings.size > 1)
  }
  assert.deepEqual(observed, new Set(types))
})

// Isolate one set of tires at cruising speed on a level, empty road.
function straight(type, side = 1, car = 0) {
  const w = createGame(17, { circuit: 2, laps: 1 }, [{ car }])
  w.tick = hz - 1
  w.players.length = 1
  Object.assign(w.players[0], { d: 240.5, x: 0, v: topSpeed[car] })
  const t = w.track
  t.bend.fill(0)
  t.height.fill(0)
  t.objects = t.perils = t.voyages = t.forks = t.zones = t.tunnels = t.gaps = []
  t.weather = type ? [{ type, side, start: 120, end: 440, power: 1, phase: 4 }] : []
  return w
}

function drive(type, { steer = 0, side, car, ...values } = {}) {
  const w = straight(type, side, car)
  const p = Object.assign(w.players[0], values)
  step(w, [{ gas: 1, steer }])
  return p
}

test('gusts push actual karts, sand slows exposed engines, rain and snow reduce turn-in', () => {
  const dry = drive(0, { steer: 1 })
  for (const type of types) {
    const left = drive(type, { side: -1 })
    const right = drive(type, { side: 1 })
    assert.ok(left.x < 0 && right.x > 0)
    assert.equal(left.x, -right.x)
  }
  for (const type of [rain, blizzard]) {
    const response = (drive(type, { steer: 1 }).lateral - drive(type, { steer: -1 }).lateral) / 2
    assert.ok(response > 0 && response < dry.lateral)
  }
  assert.ok(drive(sandstorm).v < topSpeed[0])
  assert.equal(drive(sandstorm, { car: 2 }).v, topSpeed[2])
})

test('only the active lane preserves turbo on frost or supplies it on fire', () => {
  for (const side of [-1, 1]) {
    const x = side * 0.79
    const on = { side, x, boost: 8, steer: 1 }
    const ice = drive(frost, on)
    const off = drive(frost, { ...on, x: -x })
    assert.equal(ice.terrain, 2)
    assert.equal(off.terrain, -1)
    assert.ok(ice.boost > off.boost)
    assert.ok(ice.lateral < drive(frost, { ...on, car: 5 }).lateral)
    const hot = drive(fire, { side, x })
    assert.ok(hot.boost > 0 && hot.v > topSpeed[0])
    assert.equal(drive(fire, { side, x: -x }).boost, 0)
    assert.equal(drive(fire, { side, x, jump: 5, air: 30 }).boost, 0)
    assert.equal(drive(fire, { side, x, stun: 5 }).boost, 0)
  }
})

test('rivals cannot aim at a driver hidden by fog', () => {
  const w = straight(fog)
  const p = w.players[0]
  Object.assign(p, { item: 3, bot: true })
  w.tick = 4 * hz
  const sight = conditions(w.track, p.d, w.tick).range
  const rival = { ...p, bot: false, id: 1, d: p.d + sight + 1 }
  w.players.push(rival)
  assert.equal(botInput(w, p).use, false)
  rival.d -= 2
  assert.equal(botInput(w, p).use, true)
  w.track.weather = []
  rival.d += 2
  assert.equal(botInput(w, p).use, true)
})

test('a rival can prepare for a gap only when its lip comes into sight', () => {
  const w = straight(fog)
  const p = Object.assign(w.players[0], { bot: true, item: 1, v: 22 })
  w.tick = 4 * hz
  w.track.bend.fill(1)
  const sight = conditions(w.track, p.d, w.tick).range
  const lip = p.d + sight
  w.track.gaps = [{ start: lip, end: lip + 36 }]
  // Hold a turbo on a sharp bend until the visible jump needs it.
  p.d -= 0.01
  assert.equal(botInput(w, p).use, false)
  p.d += 0.01
  assert.equal(botInput(w, p).use, true)
})

test('rivals keep steering when dense fog shortens visibility below the next planning point', () => {
  const w = straight(fog)
  const p = w.players[0]
  w.tick = 6 * hz
  const climate = weatherTypes[fog]
  try {
    weatherTypes[fog] = { ...climate, sight: 10 }
    assert.ok(conditions(w.track, p.d, w.tick).range <= 10)
    const input = botInput(w, p)
    assert.ok(Math.abs(input.steer) <= 1 && Math.abs(p.line) <= 1)
  } finally {
    weatherTypes[fog] = climate
  }
})

test('glare follows the climb and still limits rival sight as a front clears', () => {
  let t
  for (let seed = 0; seed < 60; seed++) {
    t = makeTrack(seed, 1, 2)
    if (sunlight(t, t.weather[0].end - 0.01) > 0.7) break
  }
  const f = t.weather[0]
  const d = f.end - 0.01
  assert.equal(sunlight(t, -1), 0)
  assert.equal(sunlight(t, midpoint(f)), 0)
  assert.ok(sunlight(t, d) > 0.7)
  const outside = conditions(t, d + 0.02, hz).range
  assert.ok(outside < conditions(t, 0, hz).range)
  assert.ok(Math.abs(conditions(t, d, hz).range - outside) < 0.1)
})

test('seeded fronts move human, CPU and network seats under the same rules', () => {
  const seen = new Set()
  for (const circuit of circuits.keys()) {
    const options = { circuit, laps: 1 + (circuit % maxLaps), power: (circuit + 1) % powerScale.length }
    const client = createGame(2222, options, [{}])
    client.players.length = 2
    for (const f of client.track.weather.slice(0, options.laps)) {
      const server = createGame(client.seed, options, [{}])
      server.players.length = 2
      assert.deepEqual(client.track.weather, server.track.weather)
      const p = server.players[1]
      // A roof can shelter the midpoint. Start on an open stretch with
      // room for a full second of driving before the front clears.
      let d = f.start
      for (let z = f.start; z < f.end - 80; z += 4) {
        if (conditions(server.track, z, hz).strength > conditions(server.track, d, hz).strength) d = z
      }
      assert.ok(conditions(server.track, d, hz).strength > 0.1)
      const wind = (tick) => conditions(server.track, d, tick).wind
      assert.notEqual(wind(hz), wind(2 * hz))
      seen.add(f.type)
      server.tick = hz
      Object.assign(p, { d, x: 0.75 * f.side, v: 40 * powerScale[options.power] })
      const { advance } = mirrorPilot(server, p)
      // Feed the computer's next controls through the human input path.
      for (let i = 0; i < hz; i++) {
        advance()
        if (i % 4 !== 3) continue
        const packet = JSON.parse(JSON.stringify(snapshot(server)))
        restore(client, packet)
        const r = client.players[p.id]
        const predicted = conditions(client.track, r.d, client.tick, r.x)
        const live = conditions(server.track, p.d, server.tick, p.x)
        assert.equal(predicted.type, f.type)
        // Network snapshots round numeric fields to three decimal places.
        assert.ok(Math.abs(predicted.wind - live.wind) < 0.0001)
        assert.ok(Math.abs(r.v - p.v) <= 0.00051)
        assert.equal(r.boost, p.boost)
        assert.equal(r.terrain, p.terrain)
      }
    }
  }
  assert.deepEqual(seen, new Set(types))
})

test('sight recovery changes no wind, grip or lane boundary for the pilot and tyres', () => {
  for (const type of types) {
    const { track } = straight(type, type % 2 ? 1 : -1)
    track.tunnels = [{ start: 203, end: 298 }]
    const front = track.weather[0]
    for (const d of [119, 120, 193, 211, 246, 297, 300, 315, 400, 440]) {
      const patch = weatherPatch(track, front, d)
      for (const x of [-0.83, patch.edge * front.side, 0.83]) {
        const physical = roadConditions(track, d, hz, x)
        const view = conditions(track, d, hz, x, 95)
        assert.deepEqual({ ...physical, range: view.range }, view)
        assert.equal(physical.depth, weatherDepth(patch, x))
      }
    }
  }
})
