import assert from 'node:assert/strict'
import {rearTrack} from '../public/chassis.js'
import test from 'node:test'
import { channel, paths, routeLength, sky } from '../public/branches.js'
import { dashLength, dashSpacing, forkSurvey, laneMark, roadFork } from '../public/divide.js'
import { lanePaint, ribbonView } from '../public/graphics.js'
import { pavementIndex } from '../public/software.js'
import { riderLine, routed } from '../public/channels.js'
import { projectedBend, projector } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { edgeProfile, environment, shorelinePoint } from '../public/environment.js'
import { circuits, makeTrack, roadHalfWidth } from '../public/track.js'

const at = (d, x, y) => [x, y, d]
const tile = [0, 0, 0.09, 0.12]
const atlas = {
  foliage: Array(9).fill(tile),
  places: Array(6).fill(tile),
  props: Array(6).fill(tile),
  wilds: Array(9).fill([1.01, 0, 1.3, 0.31]),
  icons: { cone: tile, box: tile },
}
const close = (a, b) => Math.abs(a - b) < 1e-6

test('fork decks follow both driving lines, leave room for cars and close on the main shoreline', () => {
  for (const id of circuits.keys()) {
    const seed = 13421 + id
    const track = makeTrack(seed, id)
    const layout = environment(track, seed)
    const profile = edgeProfile(id)
    for (const f of track.forks) {
      let reused = 0
      const world = {
        layout, sea: -5, bankLimit: 10, sideLimit: 2, compact: f.shape === 1,
        at(d, x, y, out) {
          if (!out) return at(d, x, y)
          reused++
          out[0] = x
          out[1] = y
          out[2] = d
          return out
        },
      }
      const mouths = []
      const decks = []
      const draw = {
        atlas,
        billboard(pos) {
          assert.ok(pos.every(Number.isFinite))
        },
        quad(a, b, c, d, col, m, uv, alpha, na, nb, nc, nd) {
          // Ordinary road UVs span eight metres on either side.
          if (m >= 0 && Math.abs(uv[0]) <= 8 && Math.abs(uv[2]) <= 8) {
            // A quad crossing the bank limit would cut through a kart.
            for (const [u, v] of [
              [a, b],
              [d, c],
            ]) {
              assert.ok(Math.abs(u[0]) >= world.bankLimit || Math.abs(v[0]) <= world.bankLimit)
            }
            const last = decks.at(-1)
            if (last && last[1] === a && last[2] === d) {
              last[1] = b
              last[2] = c
            } else decks.push([a, b, c, d, uv])
            const route = paths(f)[decks.length - 1]
            for (const [point, weather] of [[a, na], [b, nb], [c, nc], [d, nd]]) {
              const [x,, z] = point
              const q = channel(f, z, route)
              assert.ok(close(weather[0] * q.scale + q.center, x))
              assert.equal(weather[1], z)
              assert.equal(weather[2], -1)
            }
          }
          for (const point of [a, b, c, d]) {
            assert.ok(point.every(Number.isFinite))
            const [x, y, z] = point
            if (z === f.start || z === f.end) mouths.push(point.slice())
            if (m !== -10 && !(m <= -31)) continue
            for (const path of paths(f)) {
              const q = channel(f, z, path)
              if (y - q.y > 0.12 && y - q.y < 4) {
                const clearance = Math.abs(x - q.center) - q.scale * roadHalfWidth
                assert.ok(clearance >= (m === -10 ? 1 : 0), 'Scenery crosses the racing surface')
              }
            }
          }
        },
      }
      let previous
      for (let z = f.start; z < f.end; z += 3) {
        decks.length = 0
        roadFork(draw, world, { track, seed }, { d: f.start }, z, f, 117)
        assert.equal(decks.length, 2)
        for (const [i, path] of paths(f).entries()) {
          const [a, b, c, d, uv] = decks[i]
          const metres = routeLength(f, path, z, z + 3)
          assert.ok(Math.abs((uv[3] - uv[1]) / metres - 1) <= dashSpacing / (2 * routeLength(f, path)))
          if (z === f.start) assert.equal(uv[1], z)
          if (z + 3 === f.end) {
            const extra = (uv[3] - f.end) / dashSpacing
            assert.ok(close(extra, Math.round(extra)))
          }
          const width = Math.abs(b[0] - a[0])
          const next = Math.abs(c[0] - d[0])
          const density = (8 + Math.abs(uv[0])) / width
          const nextDensity = (8 + Math.abs(uv[4])) / next
          assert.ok(Math.abs(density / nextDensity - 1) < .03)
          const line = channel(f, z, path)
          assert.ok(close(line.y, a[1]) && close(line.y, b[1]))
          assert.ok(Math.abs(b[0] - a[0]) >= line.scale * 2 * roadHalfWidth)
          assert.ok(Math.abs((a[0] + b[0]) / 2 - line.center) < 0.25)
          if (previous) assert.deepEqual([a, b], previous[i])
          if (z === f.start) assert.ok(close(a[0], 0) && close(Math.abs(b[0]), 8))
          if (z + 3 === f.end) assert.ok(close(d[0], 0) && close(Math.abs(c[0]), 8))
        }
        previous = decks.map(([, , c, d]) => [d.slice(), c.slice()])
      }
      assert.ok(reused > f.end - f.start)
      for (const z of [f.start, f.end])
        for (const s of [-1, 1]) {
          const edge = s * (layout.width(z, s) + profile.taper)
          const foot = shorelinePoint(at, world.sea, profile, z, edge)
          assert.ok(mouths.some((p) => p.every((v, i) => close(v, foot[i]))))
        }
    }
  }
})

test('the girder, valley floor and rising bank meet closed abutments on both routes', () => {
  const seed = 9
  const track = makeTrack(seed, 5, 1)
  const f = track.forks[0]
  const world = { layout: environment(track, seed), sea: -5, bankLimit: 10, sideLimit: Infinity, at }
  const sample = z => forkSurvey(track, seed, f, z, world.bankLimit)
  const spans = []
  const draw = {
    atlas, billboard() {},
    quad(a, b, c, d) {
      if (a[2] === b[2] && a[2] === c[2] && a[2] === d[2]) spans.push([a, b, c, d])
    },
  }
  function sealed(z, row, edge) {
    assert.ok(spans.some(face => edge.every(k => face.some(p =>
      p.every((u, n) => close(u, row[k][n]))))), 'unsealed joint at ' + z)
  }
  let joined = 0, tips = 0
  for (let z = f.start; z < f.end; z += 3) {
    const left = sample(z), right = sample(z + 3)
    const a = left.arms, b = right.arms
    if (left.drop !== right.drop) {
      const row = (left.drop ? b : a)[0].v
      for (const gap of [6, 136, 180]) {
        spans.length = 0
        roadFork(draw, world, { track, seed }, { d: z - gap }, z, f, 0)
        if (gap === 6) {
          for (const edge of [[0, 1, 2], [2, 3, 4, 8], [4, 5, 7, 8], [5, 6, 7]]) sealed(z, row, edge)
        } else sealed(z, row, gap === 136 ? [2, 5, 7, 8] : [2, 7, 8])
      }
      tips++
    }
    for (const i of [0, 1]) {
      if ((a[i].fall === 1) === (b[i].fall === 1)) continue
      const row = (a[i].fall === 1 ? a[i] : b[i]).v
      spans.length = 0
      roadFork(draw, world, { track, seed }, { d: z }, z, f, 0)
      sealed(z, row, i ? [22, 23, 28, 29] : [23, 26, 28])
      joined++
    }
  }
  assert.equal(tips, 2)
  assert.equal(joined, 4)
})

function projectRoute(w, pose) {
  const p = Object.assign(w.players[0], pose)
  const camera = { heightAt: () => 0, pitch: 0, line: riderLine(w.track, p) }
  return { camera, world: projector(w, p, camera, 600, 1280, 0) }
}

test('the chassis follows the projected fork tangent even as the camera pans into the bend', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(3, { circuit, laps: 3 }, [{}])
    const p = w.players[0]
    for (const fork of [...w.track.forks, ...w.track.voyages]) {
      for (const route of paths(fork)) {
        for (let d = fork.start + 3; d < fork.end - 2; d += 12.5) {
          const { camera, world } = projectRoute(w, { d, route, x: 0, v: 56 })
          const { space } = routed(world, w.track, p)
          const { s, c, slope, bankLift, grade } = space.frame(d)
          const back = space.at(d - 1, 0)
          const centre = space.at(d, 0)
          const ahead = space.at(d + 1, 0)
          const angle = a => Math.atan2(ahead[0] - a[0], ahead[2] - a[2])
          const yaw = Math.atan2(s, c)
          assert.ok(Math.abs(yaw - angle(back)) < 1e-6)
          assert.ok(Math.abs(yaw - angle(centre)) < 0.02)
          assert.ok(close(grade, (ahead[1] - back[1]) / 2))
          if (Math.abs(camera.line.center) >= world.bankLimit+rearTrack) assert.equal(slope, 0)
          for (const x of [-rearTrack,rearTrack]) {
            assert.ok(close(centre[1]+bankLift-x*slope,space.at(d,x)[1]))
          }
        }
      }
    }
  }
})

test('distant scenery stays continuous across each whole metre of a banked turn', () => {
  const w = createGame(3, { circuit: 4, laps: 3 }, [{}])
  for (const f of w.track.forks) {
    for (const route of paths(f)) {
      function frame(d) {
        const { camera, world } = projectRoute(w, { d, route, x: 0.53, v: 66 })
        return world.at(Math.round(d) + 30, camera.line.center, 3)
      }
      for (let d = f.start + 9; d < f.end - 40; d += 11) {
        const left = frame(d - 0.0001)
        const right = frame(d + 0.0001)
        for (let i = 0; i < 3; i++) assert.ok(Math.abs(right[i] - left[i]) < 0.001)
      }
    }
  }
})

test('both sides of a fork keep their curb and rail profiles as the camera changes bearing', () => {
  const seed = 12345
  const track = makeTrack(seed, 5, 1)
  const f = track.forks[0]
  const z = f.start + 27
  const layout = environment(track, seed)
  function bevels(eye, gap) {
    const visible = []
    const world = {
      layout, sea: -5, bankLimit: 10, sideLimit: Infinity,
      at(d, x, y = 0) { return [x - eye, y, d - z + 16] },
    }
    const draw = {
      atlas, billboard() {},
      quad(a, b, c, d, color, m, uv) {
        if ((m !== -11 && m !== -1) || !uv || uv[1] !== z || uv[3] !== z + 3) return
        if (a[0] !== b[0] || c[0] !== d[0]) visible.push([m, color, uv])
      },
    }
    roadFork(draw, world, { track, seed }, { d: z - gap }, z, f, 0)
    return visible
  }
  for (const gap of [6, 136, 180]) {
    const center = bevels(0, gap)
    assert.ok(center.length >= 8)
    for (const eye of [-60, -8, 8, 60]) assert.deepEqual(bevels(eye, gap), center)
  }
})

test('fork reflectors follow the median down to both sloping decks at the merge', () => {
  const seed = 53, track = makeTrack(seed, 4, 3)
  const f = track.forks[0], z = f.end - 24
  const world = { at, layout: environment(track, seed), sideLimit: Infinity, sea: -5 }
  const heights = new Map()
  for (const d of [z, z + 3]) {
    for (const { v, q } of forkSurvey(track, seed, f, d).arms) {
      for (const [x, y] of v) heights.set([x, y, d].join(), y - q.y)
    }
  }
  for (const gap of [6, 136, 180]) {
    let drops = 0
    const draw = {
      atlas, billboard() {},
      quad(a, b, c, d, color, material, uv) {
        if (material !== -11 || uv[1] !== z || uv[3] !== z + 3) return
        const rear = uv[5] ?? uv[2]
        assert.deepEqual([uv[0], uv[2], rear, uv[4] ?? uv[0]],
          [a, b, c, d].map(point => heights.get(point.join())))
        if (uv[2] - rear > .7) drops++
      },
    }
    roadFork(draw, world, { track, seed }, { d: z - gap }, z, f, 0)
    assert.ok(drops >= 2)
  }
})

test('the software camera changes only paint, keeping the mirrored asphalt at its original scale', () => {
  const seed = 12345, track = makeTrack(seed, 5)
  for (const f of track.forks) for (const arm of forkSurvey(track, seed, f, f.end).arms) {
    for (const sign of [-1, 1]) for (let i = -36; i <= 36; i++) {
      const d = arm.mark + i / 4 + .01
      const u = sign * laneMark * 32, v = d * 32
      const original = pavementIndex(u, v), painted = pavementIndex(u, v, true)
      assert.equal(painted & 255, original & 255)
      assert.ok(painted === original || painted === (original ^ (511 << 8)))
      assert.equal((painted >> 8) < 256, (f.end + i / 4 + .01) % dashSpacing < dashLength)
      assert.equal(pavementIndex(0, v), pavementIndex(0, v, true))
    }
  }
})

test('Canvas dashes follow arm distance, meet both halves at the merge and clip to perspective', () => {
  function marks(a, b, arm, next) {
    const paths = []
    let points
    lanePaint({
      beginPath() { points = [] },
      moveTo(x, y) { points.push([x, y]) },
      lineTo(x, y) { points.push([x, y]) },
      closePath() {},
      fill() { paths.push(points) },
    }, a, b, 'white', arm, next)
    return paths
  }
  const a = { x: 0, y: 100, s: 2, d: dashLength - 1 }
  const b = { x: 0, y: 0, s: 1, d: a.d + 3 }
  const plain = marks(a, b)
  assert.equal(plain.length, 2)
  assert.ok(close(plain[0][1][1], 50))
  for (const s of [-1, 1]) {
    const half = q => ({ ...q, x: s * 4 * q.s, zoom: q.s, s: q.s / 2 })
    const arm = q => ({ s, u: 0, mark: q.d + 6 * dashSpacing })
    const [stripe, extra] = marks(half(a), half(b), arm(a), arm(b))
    assert.equal(extra, undefined)
    const center = (stripe[0][0] + stripe[3][0]) / 2
    assert.ok(close(center, s * laneMark * a.s))
    assert.ok(close(stripe[1][1], 50))
    const offset = { s, u: -8 * s, mark: dashLength + 1 }
    assert.deepEqual(marks(a, b, offset, { ...offset, mark: offset.mark + 3 }), [])
  }
})

test('Canvas bends belong to the visible road and cross each camera row smoothly', () => {
  const track = {
    length: 360, bend: new Float32Array(360).fill(.5),
    forks: [{ start: 90, end: 180 }], voyages: [{ start: 210, end: 300, kind: sky }],
  }
  function view(d, k) {
    const line = { k, center: 0, scale: 1, yaw: 0 }
    const camera = { line, heightAt: () => 0, pitch: 0 }
    const { project } = ribbonView(track, { x: 0, d }, 1280, camera, 600, 9, 5, 240)
    return row => {
      const { x, s } = project(row)
      return (x - 640) / s
    }
  }
  // Vary only the current lane separation. Only a split in
  // the sampled road should widen the projected radius.
  for (const k of [0, 1]) {
    const x = view(15, k)
    for (const row of [60, 135, 255]) {
      const bend = (x(row - 3) - 2 * x(row) + x(row + 3)) / 9
      assert.ok(close(bend, projectedBend(.5, row === 135 ? 1 : 0)))
    }
  }
  track.bend[33] = -.5
  const delta = .0001
  const offset = d => view(d, 0)(144)
  assert.ok(Math.abs(offset(30 - delta) - 2 * offset(30) + offset(30 + delta)) / delta < .0001)
})

test('a distant marker changes height smoothly through the pitch limit in either direction', () => {
  const track = { length: 480, bend: new Float32Array(480) }
  const camera = { pitch: .2, heightAt: d => d * .2 }
  const marker = 180
  for (const sign of [-1, 1]) {
    const rig = { rear: 9, eye: 5, orbit: sign < 0, sin: 0, cos: sign, yaw: sign < 0 ? Math.PI : 0, weight: 1 }
    function height(gap) {
      const p = { d: marker - sign * gap, x: 0 }
      const world = projector({ track }, p, camera, 600, 1280, 0, { pan: 0 }, rig)
      const y = world.frame(marker).y
      if (sign > 0) {
        const point = ribbonView(track, p, 1280, camera, 600, 9, 5, 240).project(marker)
        assert.ok(close(y, (240 - point.y) / point.s))
      }
      return sign * (y + world.eye)
    }
    assert.ok(close(height(90), 90 * .2 * .24))
    assert.ok(close(height(120), .2 * (120 - .76 * 106)))
    const step = .001
    for (let d = 92; d <= 120; d++) {
      const shift = height(d - step) - 2 * height(d) + height(d + step)
      assert.ok(Math.abs(shift) < 1e-8)
    }
  }
})
