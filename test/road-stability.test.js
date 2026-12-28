import assert from 'node:assert/strict'
import test from 'node:test'
import { channel, paths } from '../public/branches.js'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { environment } from '../public/environment.js'
import { roadRow } from '../public/gpu.js'
import { createGame } from '../public/game.js'
import { sight } from '../public/track.js'

function scan(w, d, lateral = 0, yaw = 0) {
  const p = Object.assign(w.players[0], { x: lateral / 3, lateral, d, v: 48 })
  const camera = cameraFor(w.track, p)
  camera.chase = { mix: rigs[0], x: yaw, field: 1 }
  const view = raceView(w, p, camera, 1280, 0)
  if (!yaw) assert.equal(view.ahead, sight)
  return view
}

// Align the two views using one fixed cross section. Every other row
// should agree, even on a curve that has turned through 90 degrees.
function survey(view, origin) {
  const { x, z, c, s } = view.frame(origin)
  return (d, side) => {
    const [u, y, v] = view.at(d, side)
    // Height can change with eye level and pitch. Remove both by
    // measuring the sag between the same two points on either side.
    const sag = view.at(d - 11, side)[1] + view.at(d + 11, side)[1] - 2 * y
    return [(u - x) * c - (v - z) * s, (u - x) * s + (v - z) * c, sag]
  }
}

function compare(a, b, d, side) {
  const before = a(d, side), after = b(d, side)
  for (let i = 0; i < before.length; i++)
    assert.ok(Math.abs(after[i] - before[i]) < 1e-8, 'moving row ' + d + ' at ' + side + ' on axis ' + i)
}

test('distant bends retain their shape through turn-in, steering reversal and a manual orbit', () => {
  for (const [circuit, start] of [[4, 215], [10, 11400], [18, 4480], [20, 2549]]) {
    const w = createGame(53, { circuit, laps: 3, level: 2, power: 2, racers: 4 }, [{}])
    const anchor = start + 48
    const a = survey(scan(w, start), anchor)
    for (const gap of [.125, .8, 1, 7.4, 30, 41.5]) {
      for (const [steer, yaw] of [[0, 0], [-1.9, 0], [1.9, 0], [1.9, .68]]) {
        const view = scan(w, start + gap, steer, yaw)
        const b = survey(view, anchor)
        for (let d = anchor + 29; d <= Math.min(start + 277, view.end - 11); d += 3)
          for (const side of [-8, 0, 8]) compare(a, b, d, side)
      }
    }
  }
})

test('a wide detour and both shoulders turn with the same road on approach', () => {
  const w = createGame(53, { circuit: 4, laps: 1 }, [{}])
  const fork = w.track.forks[0]
  const a = survey(scan(w, fork.start - 95), fork.start)
  const b = survey(scan(w, fork.start - 12.5, 1.8), fork.start)
  for (let d = fork.start; d <= fork.start + 192; d += 3) {
    for (const route of paths(fork)) {
      const { center, scale } = channel(fork, d, route)
      for (const x of [-8, 0, 8]) compare(a, b, d, center + x * scale)
    }
  }
})

test('both detours and the air, water and ice transitions keep distant lanes together', () => {
  const w = createGame(53, { circuit: 5, laps: 3 }, [{}])
  for (const f of [...w.track.forks, ...w.track.voyages]) for (const route of paths(f)) {
    w.players[0].route = route
    for (const direction of [1, -1]) {
      const start = direction > 0 ? f.start + 18 : f.end - 18
      const yaw = direction > 0 ? 0 : Math.PI
      const origin = start + 120 * direction
      const a = survey(scan(w, start, 0, yaw), origin)
      const b = survey(scan(w, start + 44.25 * direction, 1.7, yaw), origin)
      for (let gap = 120; gap <= 260; gap += 3) {
        const d = start + gap * direction
        for (const lane of paths(f)) {
          const { center, scale } = channel(f, d, lane)
          for (const x of [-8, 0, 8]) compare(a, b, d, center + x * scale)
        }
      }
    }
  }
})

test('a row passing the axle retains its turn in the rear view', () => {
  const w = createGame(53, { circuit: 4, laps: 3 }, [{}])
  const a = survey(scan(w, 221), 228)
  for (const yaw of [.1, 1.3, Math.PI]) {
    const b = survey(scan(w, 228.5, 1.8, yaw), 228)
    for (let d = 221; d <= 229; d++)
      for (const x of [-8, 0, 8]) compare(a, b, d, x)
  }
})

test('road detail bands stay anchored to the track through camera yaw', () => {
  const w = createGame(53, { circuit: 4, laps: 1 }, [{}])
  w.tick = 100
  const rows = (yaw) => {
    const p = Object.assign(w.players[0], { x: 0, lateral: 0, d: 215, v: 48 })
    const camera = cameraFor(w.track, p)
    camera.chase = { mix: rigs[0], x: yaw, field: 1 }
    const view = raceView(w, p, camera, 1280, 0)
    view.layout = environment(w.track, w.seed)
    const out = []
    for (let d = 80; d <= 360; d++) {
      const row = roadRow(view, d)
      out.push([row.paint, row.detail, row.profile, row.height])
    }
    return out
  }
  const base = rows(0)
  for (const yaw of [.4, 2.4, Math.PI]) assert.deepEqual(rows(yaw), base)
})
