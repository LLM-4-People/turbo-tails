import assert from 'node:assert/strict'
import test from 'node:test'
import { cutEdge, express } from '../public/branches.js'
import { rearTrack } from '../public/chassis.js'
import { forkSurvey, roadFork } from '../public/divide.js'
import { archFloor, environment, guardRail } from '../public/environment.js'
import { circuits, makeTrack, maxLaps } from '../public/track.js'

test('the two roads share a crest and only the unprotected side loses its guardrail', () => {
  for (const id of circuits.keys()) {
    const seed = 1206 + id
    const track = makeTrack(seed, id, maxLaps)
    for (const f of track.forks) {
      let masts = 0
      for (let d = f.start; d <= f.end; d += 3) {
        const row = forkSurvey(track, seed, f, d)
        const [cut, bridge] = row.arms
        assert.equal(row.drop, !!cutEdge(f, d))
        if (row.mast) {
          assert.equal(row.bridge, 1)
          assert.ok(row.cable > 10)
          masts++
        }
        if (row.rise) assert.deepEqual(cut.v[21], bridge.v[21])
        // A kart hard against the inside can reach the opposite deck
        // until the two roads are a half axle apart.
        if (Math.abs(cut.v[9][0] - bridge.v[9][0]) < rearTrack)
          assert.ok(Math.abs(cut.q.y - bridge.q.y) < 0.35)
        if (!row.station) {
          assert.ok(row.peak > Math.max(cut.q.y, bridge.q.y) + 3)
          assert.ok(Math.abs(bridge.v[18][0] - bridge.v[17][0]) > 20)
        }
        if (row.drop) {
          assert.equal(cut.s, cutEdge(f, d))
          assert.ok(cut.v[7][1] < cut.q.y)
          assert.ok(cut.v[16][1] > cut.q.y + 0.9)
        } else assert.ok(cut.v[7][1] > cut.q.y + 0.9)
        assert.ok(bridge.v[7][1] > bridge.q.y + 0.9)
      }
      assert.equal(masts, 2)
    }
  }
})

test('the narrowest asymmetric fork keeps the basin clear at midspan', () => {
  const track = makeTrack(1208, 2)
  const fork = { kind: 0, start: 3993, end: 4269, side: 1, shape: 4, phase: 6, peak: 14 }
  const { v } = forkSurvey(track, 1208, fork, 4131).arms[1]
  assert.ok(Math.abs(v[18][0] - v[17][0]) > 20)
})

test('a changed seed or bank limit invalidates just the affected terrain', () => {
  const seed = 3137, track = makeTrack(seed, 6)
  const f = track.forks[0], clean = structuredClone(track)
  const original = environment(track, seed)
  const row = forkSurvey(track, seed, f, f.start)
  assert.equal(environment(track, seed), original)
  assert.equal(forkSurvey(track, seed, f, f.start), row)
  const folded = forkSurvey(track, seed, f, f.start, 4)
  assert.notDeepEqual(folded.arms, row.arms)
  assert.deepEqual(forkSurvey(track, seed, f, f.start), row)
  const changed = environment(track, seed + 1)
  assert.notDeepEqual(changed.sites, original.sites)
  assert.deepEqual(changed.sites, environment(clean, seed + 1).sites)
  assert.deepEqual(forkSurvey(track, seed + 1, f, f.start),
    forkSurvey(clean, seed + 1, clean.forks[0], f.start))
  assert.deepEqual(structuredClone(track), clean)
  assert.equal(JSON.stringify(track), JSON.stringify(clean))
})

test('bridge floors survive the horizon fade and a recovery changes the open edge lamps', () => {
  const cells = Array(9).fill([0, 0, 0.09, 0.12])
  const atlas = { foliage: cells, wilds: cells, props: cells, places: cells, icons: {} }
  const at = (d, x, y) => [x, y, d]

  for (const id of circuits.keys()) {
    const seed = 1206 + id
    const track = makeTrack(seed, id, maxLaps)
    const layout = environment(track, seed)
    const world = { at, layout, sideLimit: 2, bankLimit: 10, sea: -1.56 }
    const { floor } = layout.edge
    let beyond = 0
    for (const f of track.forks) {
      const d = 6 * Math.round((f.start + f.end) / 12)
      const open = !!cutEdge(f, d)
      for (const tether of [false, true]) {
        let lamp, overhead = 0
        const draw = {
          atlas,
          billboard([x,,z], width, height, tile, color) {
            if (z === d && x * f.side > 0 && (color === 0xff314d || color === 0x36ffdd)) lamp = color
          },
          quad(a, b, c, e, color, m, uv) {
            if (m === floor && Math.abs(a[0]) > 86) {
              assert.ok(Math.abs(uv[0]) < 86)
              beyond++
            }
            for (const [x, y, z] of [a, b, c, e]) {
              if (z >= f.start || Math.abs(x) > 8) continue
              assert.ok(y > archFloor + 4)
              overhead++
            }
          },
        }
        const driver = { d, route: express, tether }
        roadFork(draw, world, { track, seed }, driver, f.start, f, 0)
        roadFork(draw, world, { track, seed }, driver, d, f, 0)
        assert.ok(overhead > 0)
        assert.equal(lamp, open ? (tether ? 0x36ffdd : 0xff314d) : undefined)
      }
    }
    assert.ok(beyond > 0, circuits[id])
  }
})

test('fork entry panels and grounded braces close around both routes, including the centre seam', () => {
  const seed = 53, track = makeTrack(seed, 4, 1), layout = environment(track, seed)
  for (const side of [-1, 1]) {
    const f = { ...track.forks[0], side }
    function at(d, x, y, out = []) {
      out[0] = x
      out[1] = y
      out[2] = d - f.start
      return out
    }
    function frame(vectors) {
      const faces = []
      function quad(a, b, c, d, color, m) {
        if (m !== -34 && !(m === -1 && (color === 0xffc02c || color === 0x36ffdd))) return
        const points = [a, b, c, d]
        if (points.some(p => Math.abs(p[2]) > 1)) return
        if (m === -1) assert.equal(color, side * (a[0] + c[0]) > 0 ? 0xffc02c : 0x36ffdd)
        faces.push(vectors ? points.map(p => p.slice()) : points)
      }
      const world = { at, layout, compact: !!vectors, sideLimit: Infinity, sea: -5 }
      roadFork({ quad, billboard() {}, vectors }, world, { track, seed }, { d: f.start - 40 }, f.start, f, 0)
      return faces
    }
    const faces = frame(), vectors = []
    assert.deepEqual(frame(vectors), faces)
    const pool = vectors.slice()
    assert.deepEqual(frame(vectors), faces)
    assert.ok(pool.length && vectors.every((v, i) => v === pool[i]))

    const edges = new Map(), roots = new Set(), panels = new Set()
    for (const points of faces) {
      const s = Math.sign(points[0][0])
      if (points.some(p => p[1] < archFloor + 4)) assert.ok(points.every(p => s * p[0] > guardRail))
      if (points.some(p => p[1] < 0)) roots.add(s)
      if (points.some(p => p[2] < -.1) && points.some(p => p[2] > .1)) panels.add(s)
      for (let i = 0; i < 4; i++) {
        const a = points[i].join(), b = points[(i + 1) % 4].join()
        assert.notEqual(a, b)
        const directed = a + '/' + b
        assert.ok(!edges.has(directed))
        edges.set(directed, b + '/' + a)
      }
    }
    assert.equal(roots.size, 2)
    assert.equal(panels.size, 2)
    for (const reverse of edges.values()) assert.ok(edges.has(reverse), reverse)
  }
})
