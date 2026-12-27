import assert from 'node:assert/strict'
import {rearTrack} from '../public/chassis.js'
import test from 'node:test'
import { channel, paths, routeLength, scenic, sky } from '../public/branches.js'
import { dashLength, dashSpacing, forkSurvey, laneMark, roadFork } from '../public/divide.js'
import { pavementIndex } from '../public/software.js'
import { riderLine, routed } from '../public/channels.js'
import { cameraFor, projectedBend, projector, raceView } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { registerScenery } from '../public/scenery-model.js'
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

test('both ends of a fork foundation touch their own projected ridge triangles', () => {
  // Solve in the rendered XZ plane, independently of the survey fractions.
  function seated([x, y, z], a, b, c) {
    const u = b[0] - a[0], v = b[2] - a[2], w = c[0] - a[0], t = c[2] - a[2]
    const det = u * t - w * v
    const i = ((x - a[0]) * t - (z - a[2]) * w) / det
    const j = ((z - a[2]) * u - (x - a[0]) * v) / det
    return i >= 0 && j >= 0 && i + j <= 1 &&
      close(y + .016, a[1] * (1 - i - j) + b[1] * i + c[1] * j)
  }
  const models = { ...atlas }
  for (const name of ['places', 'wilds'])
    models[name] = registerScenery(name, atlas[name].map(tile => tile.slice()))
  for (const [circuit, start, z, reach] of [[0, 4440, 4521, 1], [10, 14040, 14265, 2]]) {
    const w = createGame(389, { circuit, laps: 3, power: 2 }, [{}])
    const { track, seed, players: [p] } = w
    const fork = track.forks.find(f => f.start === start)
    Object.assign(p, { d: z - 63, route: scenic, x: 0 })
    const world = raceView(w, p, cameraFor(track, p), 1280, 0)
    world.layout = environment(track, seed)
    world.sideLimit = 1.1
    const roots = [], supports = []
    const draw = {
      atlas: models, billboard() {},
      quad(a, b, c, d, color, m, uv, alpha, normal) {
        if (m === -10 && normal[1] < -.999) for (const point of [a, b, c, d]) roots.push(point.slice())
        if (m === -34 && c === d) supports.push([a.slice(), b.slice(), c.slice()])
      },
    }
    roadFork(draw, world, w, p, z - 3, fork, 299)
    const ridge = d => forkSurvey(track, seed, fork, d).arms[1].v.slice(20, 22)
      .map(([x, y, d]) => world.at(d, x, y))
    const contacts = new Map()
    let [a, b] = ridge(z - reach * 3)
    for (let i = -reach; i < reach; i++) {
      const [d, c] = ridge(z + 3 * (i + 1))
      for (const point of roots)
        if (seated(point, a, b, c) || seated(point, a, c, d)) contacts.set(point, i)
      a = d
      b = c
    }
    assert.ok(roots.length >= 4)
    assert.equal(contacts.size, roots.length)
    assert.equal(Math.min(...contacts.values()), -reach)
    assert.equal(Math.max(...contacts.values()), reach - 1)

    // Both straight edges on circuit 10 bridge a crease. The convex bank
    // on circuit 0 already hides the entire sill and needs no infill.
    assert.equal(supports.length, circuit === 10 ? 2 : 0)
    for (const [u, v, tip] of supports) {
      const contact = point => contacts.get(roots.find(p => p.every((x, i) => x === point[i])))
      const strip = contact(u)
      assert.equal(strip, contact(v))
      const [left] = ridge(z + 3 * strip), [, right] = ridge(z + 3 * (strip + 1))
      const above = (p, q) => {
        const k = (tip[0] - p[0]) / (q[0] - p[0])
        assert.ok(k > 0 && k < 1 && close(tip[2], p[2] + k * (q[2] - p[2])))
        return p[1] + k * (q[1] - p[1]) - tip[1]
      }
      const depth = above(left, right)
      assert.ok(depth > 0 && depth < .03)
      assert.ok(above(u, v) > depth + .03)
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
  let slopes = 0
  const draw = {
    atlas, billboard() {},
    quad(a, b, c, d, color, m, uv) {
      if (a[2] === b[2] && a[2] === c[2] && a[2] === d[2]) spans.push([a, b, c, d])
      if (m !== world.layout.edge.verge || Math.abs(a[1] - b[1]) < 10) return
      for (const [left, right, u, v] of [[a, b, uv[0], uv[2]], [d, c, uv[4], uv[5]]]) {
        const length = Math.hypot(left[0] - right[0], left[1] - right[1])
        assert.ok(close(Math.abs(u - v), length), 'The bridge approach lost its vertical texture scale')
        slopes++
      }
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
  assert.ok(slopes >= 8)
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

test('a distant split keeps both beam shoulders and stitches the same edge through a change of detail', () => {
  const seed = 53, track = makeTrack(seed, 4, 3)
  const f = track.forks[0]
  const world = { at, layout: environment(track, seed), sideLimit: Infinity, sea: -5, bankLimit: 10 }
  for (const d of [f.start + 24, f.end - 24]) {
    // The downward skirt turns edge-on at its own bearing. Inspect
    // the continuous run from each curb to its beam cap.
    const points = forkSurvey(track, seed, f, d).arms.flatMap(arm => [
      ...arm.v.slice(0, 8), ...arm.v.slice(9, 17),
    ])
    const anchors = points.filter((_, i) => [0, 2, 5, 7].includes(i % 8))
    const key = ([x, y]) => [x, y].join()
    function edge(z, gap) {
      const vertices = new Set()
      const draw = {
        atlas, billboard() {},
        quad(a, b, c, e, color, m, uv) {
          if (m === -34 && uv?.[1] === z && uv[3] === z + 3)
            assert.ok([...a, ...b, ...c, ...e, ...uv].every(Number.isFinite))
          if ((m !== -11 && m !== -1) || uv?.[1] !== z || uv[3] !== z + 3) return
          for (const v of z === d ? [a, b] : [c, e])
            if (points.some(p => key(p) === key(v))) vertices.add(key(v))
        },
      }
      roadFork(draw, world, { track, seed }, { d: d - gap }, z, f, 0)
      return vertices
    }
    for (const compact of [false, true]) for (const s of [-1, 1]) {
      world.compact = compact
      for (const gap of [124, 126, 127, 129, 158, 225]) {
        const left = edge(d - 3, gap * s)
        assert.deepEqual(left, edge(d, gap * s))
        for (const p of anchors) assert.ok(left.has(key(p)))
      }
    }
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

test('merge sign shells and sloping bridge stays have open edges only at their mounts', () => {
  const seed = 53, track = makeTrack(seed, 4, 1), f = track.forks[0]
  const layout = environment(track, seed)
  const merge = f.end - 30, stay = 3 * Math.round((f.start + f.end) / 6) + 6
  function panels(z, compact) {
    const faces = []
    function quad(a, b, c, d, color, m) {
      const marker = (m === -34 && color === 0x19355c) ||
        (m === undefined && (color === 0xffc02c || color === 0x36ffdd))
      if (z === merge ? marker : color === 0x21c8bc) faces.push([a, b, c, d])
    }
    const world = { at, layout, compact, sideLimit: Infinity, sea: -5 }
    roadFork({ atlas, billboard() {}, quad }, world, { track, seed }, { d: z - 6 }, z, f, 0)
    return faces
  }
  for (const z of [merge, stay]) {
    const faces = panels(z, false), edges = new Map()
    assert.deepEqual(panels(z, true), faces)
    for (const face of faces) for (let i = 0; i < 4; i++) {
      const p = face[i], q = face[(i + 1) % 4]
      if (p === q) continue
      const key = [p, q].sort().join('/')
      if (!edges.delete(key)) edges.set(key, [p, q])
    }
    // Two triangular post feet, or the two feet and two cable sockets.
    assert.equal(edges.size, z === merge ? 6 : 12)
    for (const [p, q] of edges.values()) assert.ok(Math.abs(p[1] - q[1]) < .2)
    assert.ok(faces.some(face => face.some(p => p[2] > z + .1)))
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

test('the two road meshes carry one stripe each at the split and merge', () => {
  const seed = 12345, track = makeTrack(seed, 5)
  const world = { at, layout: environment(track, seed), sideLimit: Infinity, sea: -5, compact: true }
  for (const fork of track.forks) for (const d of [fork.start, fork.end]) {
    const lines = []
    const draw = {
      atlas, billboard() {},
      quad(a, b, c, e, color, material, uv) {
        if (!(material >= 0) || Math.abs(uv[0]) > 8 || Math.abs(uv[2]) > 8) return
        const [left, right, u, v, mark] = d === fork.start
          ? [a, b, uv[0], uv[2], uv[1]] : [e, c, uv[4], uv[5], uv[3]]
        for (const target of [-laneMark, laneMark]) {
          const k = (target - u) / (v - u)
          if (!(k >= 0 && k <= 1)) continue
          lines.push(left[0] + k * (right[0] - left[0]))
          for (const gap of [-.01, .01, dashLength - .01, dashLength + .01]) {
            const sample = pavementIndex(32 * target, 32 * (mark + gap), true)
            assert.equal((sample >> 8) < 256, (d + gap) % dashSpacing < dashLength)
          }
        }
      },
    }
    roadFork(draw, world, { track, seed }, { d: d - 12 }, d === fork.start ? d : d - 3, fork, 0)
    lines.sort((a, b) => a - b)
    assert.equal(lines.length, 2)
    assert.ok(close(lines[0], -laneMark) && close(lines[1], laneMark))
  }
})

test('Projected bends belong to the visible road and cross each camera row smoothly', () => {
  const track = {
    length: 360, bend: new Float32Array(360).fill(.5),
    forks: [{ start: 90, end: 180 }], voyages: [{ start: 210, end: 300, kind: sky }],
  }
  function view(d, k) {
    const line = { k, center: 0, scale: 1, yaw: 0 }
    const camera = { line, heightAt: () => 0, pitch: 0 }
    return projector({ track }, { x: 0, d }, camera, 600, 1280, 0, { pan: 0 }, { rear: 9, eye: 5 }).frame
  }
  // Vary only the current lane separation. Only a split in
  // the sampled road should widen the projected radius.
  for (const k of [0, 1]) {
    const frame = view(15, k)
    const angle = d => Math.atan2(frame(d).s, frame(d).c)
    for (const row of [60, 135, 255]) {
      const bend = angle(row + 1) - angle(row)
      assert.ok(close(bend, projectedBend(.5, row === 135 ? 1 : 0)))
    }
  }
  track.bend[33] = -.5
  const delta = .0001
  const offset = d => view(d, 0)(144).x
  assert.ok(Math.abs(offset(30 - delta) - 2 * offset(30) + offset(30 + delta)) / delta < .0001)
})

test('a surveyed grade stays straight all the way to the horizon in either direction', () => {
  const track = { length: 480, bend: new Float32Array(480) }
  const camera = { pitch: .2, heightAt: d => d * .2 }
  const marker = 180
  for (const sign of [-1, 1]) {
    const rig = { rear: 9, eye: 5, orbit: sign < 0, sin: 0, cos: sign, yaw: sign < 0 ? Math.PI : 0, weight: 1 }
    function height(gap) {
      const p = { d: marker - sign * gap, x: 0 }
      const world = projector({ track }, p, camera, 600, 1280, 0, { pan: 0 }, rig)
      const y = world.frame(marker).y
      assert.ok(close(world.at(marker, 0)[1], y))
      return sign * (y + world.eye)
    }
    const grade = height(1)
    assert.ok(grade > 0 && grade < camera.pitch)
    for (const distance of [10, 63, 90, 106, 120, 186, 247]) {
      assert.ok(close(height(distance), distance * grade))
    }
    const step = .001
    for (let d = 92; d <= 120; d++) {
      const shift = height(d - step) - 2 * height(d) + height(d + step)
      assert.ok(Math.abs(shift) < 1e-8)
    }
  }
})
