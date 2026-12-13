import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { envelope } from '../public/altitude.js'
import {
  current,
  depth,
  rescueTicks,
  pathPull,
  water,
  waterSample,
  waveLoad,
} from '../public/branches.js'
import { routed } from '../public/channels.js'
import { diveSection, diveState } from '../public/submerge.js'
import { environment } from '../public/environment.js'
import { cars, circuits, clamp, hz, roadHalfWidth } from '../public/track.js'
import { createVehicle } from '../public/vehicle.js'

function dive(circuit) {
  const w = createGame(2459 * (circuit + 1), { circuit, laps: 3 }, [{}])
  const f = w.track.voyages.find((v) => v.kind === water)
  assert.ok(f)
  return { w, f, p: w.players[0] }
}

test('advection follows the current and compression follows the travelled wave', () => {
  const dt = 0.0001
  for (const circuit of circuits.keys()) {
    const { f } = dive(circuit)
    for (const d of [f.start, f.end]) {
      const { rise, offset } = waterSample(f, d, 240, hz)
      assert.equal(Math.abs(rise) + Math.abs(offset) + Math.abs(current(f, d, 240)), 0)
      assert.equal(Math.abs(waveLoad(f, d, 240, 70, hz)), 0)
    }
    for (let d = f.start + 41; d < f.end - 41; d += 1.79) {
      const tick = d * 0.84
      const sample = (s, v) => waterSample(f, d + s * v, tick + s * hz, hz)
      const flow = current(f, d, tick)
      const y = sample(0, 0).rise
      const drift = (sample(dt, 0).offset - sample(-dt, 0).offset) / (2 * dt)
      assert.ok(Math.abs(flow - drift) < 1e-7 && Math.abs(flow) < 0.23)
      assert.equal(-pathPull(f, d, tick, water, 0, 0, 65), flow)
      assert.equal(Math.abs(pathPull(f, d, tick, water, 0, 0, 0)), 0)
      for (const speed of [0, 31, 64, 112]) {
        const a = (sample(dt, speed).rise + sample(-dt, speed).rise - 2 * y) / (dt * dt)
        const load = waveLoad(f, d, tick, speed, hz)
        assert.ok(Math.abs(load) < 14 && Math.abs(load - a / Math.sqrt(1 + (a / 14) ** 2)) < 0.0001)
      }
    }
  }
})

function camera(w, p) {
  return {
    bankLimit: 10,
    layout: environment(w.track, w.seed),
    sideLimit: 1,
    sea: -2,
    frame: (d) => ({ z: d - p.d + 8, s: 0, c: 1, slope: 0.095 }),
    at: (d, x, h = 0) => [
      x + 0.02 * d,
      h - 0.095 * clamp(x, -10, 10) + Math.sin(d * 0.11),
      d - p.d + 8 - 0.05 * x,
    ],
  }
}

test('foam crests follow the current and swell when the replay clock jumps', () => {
  for (const circuit of circuits.keys()) {
    const { w, p, f } = dive(circuit)
    p.d = f.start - 8
    const z = f.start + 72
    let base
    for (const tick of [410.7, 0, 53.25]) {
      const world = camera(w, p)
      world.at = (d, x, h) => [x, h, d]
      const { rise, offset } = waterSample(f, z, tick, hz)
      let banks
      diveSection({
        billboard() {},
        quad(a, b, c, d, color, material, uv) {
          if (material === -67 && uv[0] < 0) banks = [a, b]
        },
      }, world, w, p, z, f, tick)
      const still = banks.flatMap(([x, y]) => [x - offset, y - rise])
      base ??= still
      assert.ok(still.every((value, i) => Math.abs(value - base[i]) < 1e-10))
    }
  }
})

// Intersect a vertical ray with the same two projected triangles as the renderer.
// A long chord through a banked turn can otherwise cut through a diving kart.
function surfaceHeight(face, [x, , z]) {
  const [a, b, c, d] = face
  const cross = ([u, , v], [r, , s]) => (u - x) * (s - z) - (v - z) * (r - x)
  for (const [l, r] of [
    [b, c],
    [c, d],
  ]) {
    const i = cross(l, r),
      j = cross(r, a),
      k = cross(a, l)
    if (Math.min(i, j, k) >= 0) return (i * a[1] + j * l[1] + k * r[1]) / (i + j + k)
  }
  assert.fail('kart escaped the projected water column')
}

test('the bed meets each lip and the entire kart stays between bed and surface while submerged', () => {
  const { low, high } = envelope(water)
  for (const circuit of circuits.keys()) {
    const { w, p, f } = dive(circuit)
    // Keep the camera outside the entrance so the renderer emits the waterline.
    p.d = f.start - 8
    assert.equal(diveState(w.track, f.start)[0], 0)
    assert.equal(diveState(w.track, f.end)[0], 0)
    for (const tick of [0, 671.35]) {
      const world = camera(w, p)
      let bed, top, edge, crest
      const draw = {
        billboard() {},
        quad(a, b, c, d, col, m, uv) {
          if (m === -63) bed = [a, b, c, d]
          if (m === -67 && uv[0] < 0) top = [a, b, c, d]
        },
      }
      for (let z = f.start; z < f.end; z += 3) {
        bed = top = null
        diveSection(draw, world, w, p, z, f, tick)
        assert.ok(bed && top)
        if (edge) {
          assert.deepEqual(bed.slice(0, 2), edge)
          assert.deepEqual(top.slice(0, 2), crest)
        } else
          assert.deepEqual(
            bed.slice(0, 2),
            [-8, 8].map((x) => world.at(z, x))
          )
        edge = [bed[3], bed[2]]
        crest = [top[3], top[2]]
        if (depth(f, z) < 60) continue
        for (const [u, x] of [
          [0.27, 0.86],
          [0.81, -0.86],
        ]) {
          const d = z + 3 * u
          let lower
          for (const altitude of [low, high]) {
            const [wet, , clearance] = diveState(w.track, d, 8, altitude)
            assert.equal(wet, 1)
            assert.ok(clearance > 4)
            const { space, actor } = routed(world, w.track, { ...p, d, x, route: water, altitude })
            const pos = space.at(d, actor.x * roadHalfWidth)
            assert.ok(pos[1] > surfaceHeight(bed, pos) + 1)
            assert.ok(pos[1] < surfaceHeight(top, pos) - 4)
            if (lower) assert.ok(Math.abs(pos[1] - lower[1] - (high - low)) < 1e-9)
            lower = pos
          }
        }
      }
      assert.deepEqual(
        edge,
        [-8, 8].map((x) => world.at(f.end, x))
      )
    }
  }
})

test('both jet plumes start at their nozzles, with bubbles only under active propulsion', () => {
  const vehicle = createVehicle()
  const { w, f, p } = dive(4)
  const seams = cars.map(() => 0.53)
  Object.assign(p, {
    route: water,
    d: f.start + 85,
    altitude: -0.84,
    climb: 3,
    x: 0.36,
    steer: -0.67,
    roll: 0.13,
    lateral: 0.32,
  })
  for (const car of cars.keys())
    for (const [tick, v, jump, compact = false, rescue = 0] of [
      [712, 54, 0],
      [612, 57, 0, true],
      [775, 52, 0, false, rescueTicks],
      [0, 56, 0],
      [930, 61, 19],
      [1122, 0, 0],
    ]) {
      const world = camera(w, p)
      world.compact = compact
      Object.assign(p, { car, v, jump, rescue, air: jump ? 42 : 0 })
      const { space, actor } = routed(world, w.track, p)
      let bubbles = 0
      const roots = [],
        lights = []
      const draw = {
        billboard(pos, w, h, uv, col, alpha, m) {
          if (m === -9) lights.push(pos)
          if (m === -66) {
            assert.ok(w > 0 && h > 0 && alpha >= 0 && alpha <= 1 && pos.every(Number.isFinite))
            bubbles++
          }
        },
        quad(a, b, c, d, col, m, uv, alpha) {
          if (m !== -19) return
          assert.ok(Number.isFinite(alpha) && [a, b, c, d].every((r) => r.every(Number.isFinite)))
          if (uv[1] === 0) roots.push(a.map((v, i) => (v + b[i]) / 2))
        },
      }
      vehicle(draw, space, actor, true, tick, seams, w.track.id)
      const jets = roots.filter((r) =>
        lights.some((q) => r.every((x, i) => Math.abs(q[i] - x) < 1e-9))
      )
      if (v && !jump && !rescue) {
        assert.equal(jets.length, 2)
        assert.ok(bubbles >= (compact ? 2 : 12))
      } else {
        assert.equal(jets.length, 0)
        assert.equal(bubbles, 0)
        if (!rescue) assert.equal(roots.length, 0)
      }
    }
})
