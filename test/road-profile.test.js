import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bendRadians, biomes, circuitDifficulty, circuitRadius, turnStyle } from '../public/catalog.js'
import { regionFor } from '../public/artwork.js'
import { biomeFor, circuitLength, circuits, curve, roadProfile, makeTrack, terrainKind, traits } from '../public/track.js'
import { elevation } from '../public/exposure.js'
import { createGame, step } from '../public/game.js'

test('all twelve courses have their own turns, relief and driving tip with shared scenery packs', () => {
  assert.equal(new Set(circuits).size, 12)
  assert.equal(terrainKind.length, biomes.length)
  assert.equal(traits.circuit.length, circuits.length + 1)
  assert.equal(new Set(traits.circuit).size, traits.circuit.length)
  assert.equal(biomeFor(-1), -1)
  assert.equal(biomeFor(circuits.length), -1)
  const roads = [], draws = new Set()
  const levels = new Set(), styles = new Set()
  for (const circuit of circuits.keys()) {
    const road = roadProfile(137, circuit)
    assert.equal(road.length, circuitLength(circuit))
    assert.ok(road.length >= 1600 && road.length % 100 === 0)
    const peak = Math.max(...road.bend.map(Math.abs))
    assert.equal(circuitRadius(circuit), Math.round(1 / (peak * bendRadians)))
    levels.add(circuitDifficulty(circuit))
    assert.ok(turnStyle(circuit))
    styles.add(turnStyle(circuit))
    assert.equal(road.id, circuit % biomes.length)
    assert.equal(regionFor(circuit), regionFor(road.id))
    for (const other of roads) {
      // Compare the full lap at equal progress to rule out scaled
      // copies, including a reversed steering sign on the same bends.
      let steering = 0, relief = 0
      for (let d = 0; d < road.length; d++) {
        const z = Math.floor(d * other.length / road.length)
        steering += Math.abs(Math.abs(road.bend[d]) - Math.abs(other.bend[z]))
        relief += Math.abs(road.height[d] - other.height[z])
      }
      assert.ok(steering > road.length * 0.15)
      assert.ok(relief > road.length)
    }
    roads.push(road)
  }
  assert.deepEqual(levels, new Set([1, 2, 3, 4, 5]))
  assert.ok(styles.size >= 5)
  const lengths = roads.map(r => r.length)
  assert.ok(Math.max(...lengths) > 3 * Math.min(...lengths))
  const radii = roads.map(r => circuitRadius(r.circuit))
  assert.equal(new Set(radii).size, circuits.length)
  assert.ok(Math.max(...radii) > 4 * Math.min(...radii))
  for (let i = 0; i < 128 && draws.size < circuits.length; i++) {
    const seed = Math.imul(i, 0x9e3779b9) >>> 0
    draws.add(roadProfile(seed, -1).circuit)
  }
  assert.deepEqual(draws, new Set(circuits.keys()))
})

test('seeded lap profiles agree with the preview and change the racing line on every lap', () => {
  for (const circuit of [-1, ...circuits.keys()]) {
    const seed = Math.imul(circuit + 2, 0x9e3779b9) >>> 0
    const preview = roadProfile(seed, circuit)
    const track = roadProfile(seed, circuit, 5)
    const { id, length, height, bend } = track
    const race = makeTrack(seed, circuit, 3)
    const otherRace = roadProfile(seed + 1, track.circuit)
    assert.equal(id, biomeFor(track.circuit))
    assert.equal(preview.circuit, track.circuit)
    assert.equal(race.circuit, track.circuit)
    if (circuit >= 0) assert.equal(track.circuit, circuit)
    assert.equal(id, preview.id)
    assert.equal(height.length, 5 * length)
    assert.equal(bend.length, height.length)
    for (const key of ['bend', 'height']) {
      assert.deepEqual(track[key].subarray(0, length), preview[key])
      assert.notDeepEqual(otherRace[key], preview[key])
      assert.deepEqual(track[key].subarray(0, 3 * length), race[key])
    }
    // A broad sweep can never reach the same steering demand as a
    // hairpin. Require opposing bends at half peak or the original
    // threshold, whichever comes first.
    const peak = Math.max(...preview.bend.map(Math.abs))
    const threshold = Math.min(0.08, (peak / 2) ** 2)
    for (let start = 0; start < height.length; start += length) {
      for (let other = 0; other < start; other += length) {
        let changed = 0, relief = 0
        for (let d = 0; d < length; d += 2) {
          if (curve(track, start + d) * curve(track, other + d) < -threshold) changed += 2
          relief += Math.abs(elevation(track, start + d) - elevation(track, other + d)) * 2
        }
        assert.ok(changed > 70, 'at least a whole corner needs a different steering input')
        assert.ok(relief > length * 0.3, 'crests must move or change height')
      }
    }
  }
})

test('road pitch and bank stay bounded with level straightaways through every lap seam', () => {
  for (const circuit of circuits.keys()) {
    for (const seed of [0, 343, 0x93a7201, 0xffffffff]) {
      const track = roadProfile(seed, circuit, 5)
      const { length, height, bend } = track
      for (let z = 0; z <= height.length; z += length) {
        // Leave the rear of a twelve-driver grid on a level starting line.
        for (let d = z - 34; d < z + 20; d += 0.5) {
          assert.equal(curve(track, d), 0)
          assert.equal(elevation(track, d), 0)
        }
      }
      for (let d = 1; d < height.length; d++) {
        assert.ok(Math.abs(height[d] - height[d - 1]) < 0.226)
        assert.ok(Math.abs(bend[d]) < 1.41)
        assert.ok(Math.abs(bend[d] - bend[d - 1]) < 0.09)
      }
    }
  }
})

test('tyres and gravity follow the current lap even when the previous lap has the opposite slope', () => {
  const sample = (lap, slope) => {
    const w = createGame(1, { circuit: 0, laps: 3 }, [{}])
    const t = w.track
    w.tick = 90
    w.players.length = 1
    t.bend.fill(0)
    t.height.fill(0)
    for (let d = 0; d < t.height.length; d++)
      t.height[d] = (d % t.length) * (d < t.length ? -slope : slope)
    Object.assign(w.players[0], { d: lap * t.length + 30, x: 0, v: 19 })
    step(w, [{ gas: 1 }])
    return w.players[0].v
  }
  const speed = sample(0, 0.1)
  assert.ok(sample(1, 0.1) < speed)
  assert.equal(sample(2, -0.1), speed)
})
