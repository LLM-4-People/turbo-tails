import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channel, depth, seabedDepth, sky, water } from '../public/branches.js'
import { environment } from '../public/environment.js'
import { makeTrack } from '../public/track.js'
import { diveSection, diveState, surface } from '../public/submerge.js'

function fixture(id) {
  const track = makeTrack(3072 + id, id)
  const shape = id % 3
  const f = { start: 204, end: 438 + 48 * shape, kind: water, peak: 6 + shape,
    side: id % 2 ? 1 : -1, shape, phase: .81 * id }
  track.voyages = [f]
  return { track, f }
}

test('the chase camera crosses both waterlines and stays immersed at full rise', () => {
  for (let id = 0; id < 6; id++) {
    const { f, track } = fixture(id)
    for (const lift of [-1.7, 0, 2.4]) {
      const wet = (d) => diveState(track, d, 10.4, lift)[0]
      assert.equal(wet(f.start), 0)
      assert.equal(wet(f.end), 0)
      for (let s = 1; s <= 60; s++) {
        const amount = wet(f.start + s)
        assert.ok(amount >= wet(f.start + s - 1) && amount <= 1)
        assert.equal(amount, wet(f.end - s))
      }
      assert.equal(wet(f.start + 60), 1)
    }
    const chase = diveState(track, f.start + 26)
    const panorama = diveState(track, f.start + 26, 8, 0, 7)
    assert.ok(chase[0] > panorama[0])
    assert.equal(diveState(track, f.start + 65, 8, 0, 7)[0], 1)
    track.voyages = [{ ...f, kind: sky }]
    assert.equal(diveState(track, f.start + 87, 8)[0], 0)
  }
})

test('spray needs speed at the waterline and works on the first frame', () => {
  const { f, track } = fixture(0)
  const layout = environment(track, 198)
  const d = f.start + 9
  const at = (z, x, y = 0) => [x, y, z]
  function spray(v, immersion) {
    let bubbles = 0
    diveSection({
      quad() {},
      billboard(pos, width, height, uv, color, alpha, material) {
        if (material === -66 && alpha > 0) bubbles++
      },
    }, { at, layout, immersion, sea: -3 }, { track, tick: 0 }, { d, v }, d, f, 0)
    return bubbles
  }
  assert.ok(spray(60, .5) > 0)
  assert.equal(spray(0, .5), 0)
  assert.equal(spray(60, 0), 0)
  assert.equal(spray(60, 1), 0)
})

test('a reused voyage meets the shoreline of its current layout', () => {
  const { f, track } = fixture(0)
  const layout = environment(track, 198)
  const wider = { ...layout, width: (d, s) => layout.width(d, s) + 7 }
  const at = (d, x, y = 0) => [x, y, d]
  function inlet(layout, crossing) {
    const shore = []
    diveSection({
      billboard() {},
      quad(a, b, c, d) { shore.push(...a, ...b, ...c, ...d) },
    }, { at, layout, sea: -3, rear: 9 }, { track, tick: 50 }, { d: f.start - 8 }, f.start, crossing, 50)
    return shore
  }
  const original = inlet(layout, f)
  const changed = inlet(wider, f)
  assert.notDeepEqual(changed, original)
  assert.deepEqual(changed, inlet(wider, structuredClone(f)))
  assert.deepEqual(original, inlet(layout, f))
})

test('a dive streams two private rows and resamples moving crests after a clock jump', () => {
  const { f, track } = fixture(0)
  const world = {
    layout: environment(track, 198), sea: -3, immersion: 0,
    at(d, x, y = 0, point = []) {
      point[0] = x
      point[1] = y
      point[2] = d
      return point
    },
  }
  const view = { ...world }
  function strip(camera, distance, time) {
    let foam
    diveSection({
      billboard() {},
      quad(a, b, c, d, color, material) {
        if (material === -67) foam = [a, d]
      },
    }, camera, { track, tick: time }, { d: f.start - 300 }, f.start + distance, f, time)
    return foam
  }
  strip(world, 0, 87)
  const [first, far] = strip(world, 42, 87)
  const [near, last] = strip(world, 45, 87)
  assert.equal(near, far)
  assert.equal(last, first)
  const frozen = last.slice()
  const [rewound] = strip(world, 48, 12)
  const [other] = strip(view, 48, 12)
  assert.notDeepEqual(rewound, frozen)
  assert.deepEqual(rewound, other)
  assert.notEqual(rewound, other)
  assert.deepEqual({ ...world }, view)
})

test('the seabed is continuous across the full road and clears extended fins', () => {
  for (let id = 0; id < 6; id++) {
    const { f, track } = fixture(id)
    const p = { d: f.start + 67, x: .9, v: 60 }
    const eye = 4
    const at = (d, x, h = 0) => [x, h - eye, d]
    const world = { at, layout: environment(track, 198), sea: -3, rear: 9 }
    let last, strips = 0, banks = 0
    const draw = {
      billboard() {},
      quad(a, b, c, d, color, m, uv) {
        if (m === -63) {
          if (last) assert.deepEqual([a, b], last)
          else assert.deepEqual([a, b], [at(f.start, -8), at(f.start, 8)])
          last = [d, c]
          strips++
        }
        if (m !== -64 || depth(f, a[2]) < 36) return
        if (uv.length === 6 && Math.abs(uv[2]) < 86) {
          const length = Math.hypot(b[0] - a[0], b[1] - a[1])
          assert.ok(Math.abs(Math.abs(uv[2] - uv[0]) - length) < 1e-6)
          banks++
        }
        const q = channel(f, a[2], water)
        if (Math.abs(Math.abs(a[0] - q.center) - 8) > 1e-6) return
        const k = (11.4 - 8) / Math.abs(a[0] - b[0])
        assert.ok(k < 1 && eye + a[1] + k * (b[1] - a[1]) < q.y - 2)
      },
    }
    for (let z = f.start; z < f.end; z += 3) diveSection(draw, world, { track }, p, z, f, 620)
    assert.deepEqual(last, [at(f.end, -8), at(f.end, 8)])
    assert.equal(strips * 3, f.end - f.start)
    assert.ok(banks > strips)
  }
})

test('both shores carry the road through the same triangles as the submerged bed', () => {
  for (let id = 0; id < 6; id++) {
    const { track, f } = fixture(id)
    const at = (d, x, y = 0) => [x + d * .037, y - x * .095 + Math.sin(d * .04), d - x * .14]
    const p = { d: f.start - 8, x: .4, v: 61 }
    // Include a view starting halfway down either ramp. A player may
    // skip the first strips on a replay, reconnect or second viewport.
    for (const first of [f.start, f.start + 9, f.end - 9]) {
      const world = { at, layout: environment(track, 198), sea: -3, rear: 9 }
      const pavement = new Map()
      const draw = {
        billboard() {},
        material: () => 1,
        quad(a, b, c, d, col, m, uv, alpha, near, right, far) {
          if (m === 1 && uv[0] === -8) pavement.set(uv[1], [a, b, c, d])
          if (m !== -63) return
          const z = uv[1]
          if (depth(f, z + 1.5) < 12) assert.deepEqual(pavement.get(z), [a, b, c, d])
          pavement.delete(z)
          for (const [pos, light] of [[z, near], [z + 3, far]]) {
            const q = channel(f, pos, water)
            assert.equal(light[1], surface(q) - (q.y - seabedDepth(f, pos)))
          }
        },
      }
      for (let z = first; z < f.end; z += 3)
        diveSection(draw, world, { track, tick: 530 }, p, z, f, 530)
      assert.equal(pavement.size, 0)
    }
  }
})

test('reef inhabitants turn with the world, keep real thickness and animate on both detail levels', () => {
  const { f, track } = fixture(0)
  const d = f.start + 90
  const layout = environment(track, 198)
  function reef(t, angle, compact, vectors) {
    const bodies = new Map()
    const s = Math.sin(angle), c = Math.cos(angle)
    const world = {
      layout, compact, yaw: angle, sideLimit: 4, immersion: 1,
      at(z, x, y = 0) {
        return [x * c - (z - d) * s, y, 29 + x * s + (z - d) * c]
      },
    }
    const draw = {
      vectors,
      billboard(p, w, h, uv, color, alpha, material) {
        if (material === -66) assert.equal(uv, undefined, 'only bubbles use the particle pass')
      },
      quad(a, b, c, d, color, m, uv, alpha, ...normals) {
        if (m !== -65) return
        const kind = 2 * Math.floor(uv[0] / 2)
        if (!bodies.has(kind)) bodies.set(kind, [])
        const parts = bodies.get(kind)
        if (uv[0] === kind && uv[1] === 0) parts.push([])
        assert.equal(alpha, 1)
        assert.equal(normals.length, 4)
        for (const n of normals) assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-9)
        parts.at(-1).push([a.slice(), b.slice(), c.slice(), d.slice()])
      },
    }
    for (const z of [d - 3, d, d + 3]) diveSection(draw, world, { track, tick: t }, { d }, z, f, t)
    return bodies
  }

  // Sum tetrahedra relative to a vertex on this body. A flat card at
  // any angle has zero volume, even if its bounding box has depth.
  function volume(faces) {
    const origin = faces[0][0]
    const local = p => p.map((x, i) => x - origin[i])
    const det = ([x, y, z], [a, b, c], [u, v, w]) =>
      x * (b * w - c * v) - y * (a * w - c * u) + z * (a * v - b * u)
    let sum = 0
    for (const face of faces) {
      const [a, b, c, d] = face.map(local)
      sum += det(a, b, c) + det(a, c, d)
    }
    return Math.abs(sum) / 6
  }
  // Point the first fish down the lens, where a flat silhouette vanished.
  const phase = .72 * (d + 3) + f.phase
  const tick = (Math.PI * 2.5 - phase % (Math.PI * 2)) / .0074
  for (const compact of [false, true]) {
    const pool = []
    const first = reef(tick, 0, compact, pool)
    const side = reef(tick, Math.PI / 2, compact, pool)
    const later = reef(tick + 35, 0, compact, pool)
    assert.deepEqual(reef(tick, 0, compact), first)
    for (const kind of [0, 2, 4, 6, 8]) {
      const faces = first.get(kind)[0]
      const rotated = side.get(kind)[0]
      assert.ok(volume(faces) > .00001)
      assert.notDeepEqual(later.get(kind)[0], faces)
      assert.equal(rotated.length, faces.length)
      for (const [i, face] of faces.entries()) for (const [j, [x, y, z]] of face.entries()) {
        const [u, v, w] = rotated[i][j]
        assert.ok(Math.abs(29 - z - u) + Math.abs(y - v) + Math.abs(29 + x - w) < 1e-9)
      }
    }
    for (const kind of [0, 6]) assert.deepEqual(first.get(kind)[0][0][0], later.get(kind)[0][0][0])
  }
})
