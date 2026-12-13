import { test } from 'node:test'
import assert from 'node:assert/strict'
import { channel, glacier, roadHalfWidth, sky, water } from '../public/branches.js'
import { glacierBoard, glacierSection, glacierSky } from '../public/blizzard.js'
import { environment, sight } from '../public/environment.js'
import { frozenLane, skiDepth, bermHeight, bermStart } from '../public/glacier.js'
import { family } from '../public/shaders.js'
import { circuits, makeTrack } from '../public/track.js'

function fixture(circuit) {
  const seed = 4417 + circuit
  const track = makeTrack(seed, circuit)
  const f = { kind: glacier, start: 204, end: circuit % 2 ? 438 : 984, peak: 13,
    rise: 70, fall: 72, relief: 2.7, phase: .89 * circuit, shape: circuit % 5,
    side: circuit % 2 ? -1 : 1, sway: 9 }
  track.voyages = [f]
  const at = (d, x, h) => [x, h, d]
  const world = { at, layout: environment(track, seed), bankLimit: 10, sea: -2, sideLimit: 1 }
  return { world, f, w: { track, seed, tick: 711 } }
}

test('glacier bed follows the moving ice, raised banks and projector bank limit at every joint', () => {
  let crossings = 0
  for (const course of circuits.keys()) {
    const { world, f, w } = fixture(course)
    const p = { d: f.start }
    const next = []
    let section = 0, strips = 0, previous
    const draw = {
      billboard() {},
      quad(a, b, c, d, color, m, uv, alpha, lane, right, far) {
        if (m !== 12) return
        if (next[section]) assert.deepEqual([a, b], next[section])
        if (section) assert.deepEqual(a, previous)
        else assert.equal(uv[0], -8)
        next[section++] = [d, c]
        previous = b
        const q = channel(f, a[2], glacier)
        for (const [u, pt] of [[uv[0], a], [uv[2], b]]) {
          assert.equal(pt[0], q.center + u)
          assert.equal(pt[1], q.y + bermHeight(f, pt[2], u / roadHalfWidth))
        }
        for (const [z, params] of [[a[2], lane], [c[2], far]]) {
          const { center, radius } = frozenLane(f, z)
          assert.deepEqual(params, [center * roadHalfWidth, radius * roadHalfWidth, skiDepth(f, z)])
        }
        if (Math.max(Math.abs(uv[0]), Math.abs(uv[2])) <= bermStart * roadHalfWidth) {
          for (const edge of [-world.bankLimit, world.bankLimit]) {
            assert.ok(a[0] >= edge || b[0] <= edge, 'a flat chord must not bury a runner on a turn')
            if (a[0] === edge) crossings++
          }
        }
        if (uv[2] === 8) {
          section = 0
          strips++
        }
      },
    }
    for (let z = f.start; z < f.end; z += 3) glacierSection(draw, world, w, p, z, f, 0)
    assert.equal(strips * 3, f.end - f.start)
    assert.deepEqual(next[0][0], [-8, 0, f.end])
    assert.deepEqual(next.at(-1)[1], [8, 0, f.end])
  }
  assert.ok(crossings > 0)
})

test('each glacier view has a clear span, bounded mesh and falling snow even at tick zero', () => {
  const palettes = new Set()
  for (const course of circuits.keys()) {
    const { world, f, w } = fixture(course)
    const p = { d: f.start + 31 }
    const state = d => glacierSky(w.track, f, d)[0]
    assert.equal(state(f.start), 0)
    assert.equal(state(f.end), 0)
    assert.equal(state(f.start + 50), 1)
    for (const kind of [sky, water]) assert.equal(glacierSky(w.track, { ...f, kind }, p.d)[0], 0)
    for (const t of [0, w.tick]) {
      let faces = 0, mist = 0, flakes = 0, arches = 0
      const draw = {
        billboard(v, width, height, uv, color, alpha, m) {
          assert.ok([...v, width, height, alpha].every(Number.isFinite))
          assert.ok(family(m))
          if (m === -17) mist++
          if (m === -4 && height > width && alpha > 0) flakes++
          faces++
        },
        quad(a, b, c, d, color, m = -1) {
          assert.ok(family(m))
          faces++
          if (m === 12) palettes.add(color)
          if (m !== -49 && m !== -50) return
          for (const pt of [a, b, c, d]) {
            assert.ok(pt.every(Number.isFinite))
            const q = channel(f, pt[2], glacier)
            if (Math.abs(pt[0] - q.center) >= 7.9) continue
            assert.ok(pt[1] - q.y > 7, 'clear the camera and jumping karts')
            arches++
          }
        },
      }
      // A replay or a second viewport can start halfway into the pass.
      for (let z = f.start + 18; z < Math.min(p.d + sight, f.end); z += 3)
        glacierSection(draw, world, w, p, z, f, t)
      assert.ok(arches > 0)
      assert.ok(faces < 5000, 'reserve the rest of the shared mesh for a full grid')
      assert.ok(mist > 0 && flakes > 0)
    }
  }
  assert.equal(palettes.size, circuits.length)
})

test('ski markers grip both projected banks and wave only beyond the stitched edge', () => {
  const { w, world, f } = fixture(0)
  const pennant = [.125, .32, .375, .77]
  for (const compact of [true, false]) for (const z of [f.start + 6, f.start + 42, f.end - 6]) {
    for (const yaw of [0, Math.PI / 2, Math.PI]) {
      const s = Math.sin(yaw), c = Math.cos(yaw)
      const view = { ...world, compact, orbit: true, sin: s, eye: 2, radius: 10, ahead: 150, behind: 150,
        at: (d, x, y) => [c * x - s * (d - z), y - .08 * x, 8 + s * x + c * (d - z)] }
      const shot = (t, vectors) => {
        const banks = [], cloth = [], tips = [], feet = []
        glacierSection({
          vectors, atlas: { pennant },
          quad(a, b, c, d, color, m, uv, alpha, n) {
            if (m === -49 && uv[0] === 9.7 && uv[2] === 12) banks.push([a, b])
            if (m === -16 && color === 0x21345c && n[1] === -1) feet.push([...a])
            if (m === -2) cloth.push([a, b, c, d, uv])
          },
          billboard(p, width, height, uv, color) {
            if (color === 0xff8bca) tips.push(p)
          },
        }, view, w, { d: z }, z, f, t)
        assert.equal(tips.length, 2)
        for (let i = 0; i < 2; i++) {
          const [a, b] = banks[i], [x, y, depth] = tips[i]
          const u = Math.hypot(x - a[0], depth - a[2]) / Math.hypot(b[0] - a[0], b[2] - a[2])
          assert.ok(u > 0 && u < 1)
          const ground = a[1] + u * (b[1] - a[1])
          assert.ok(feet.some(p => p[1] < ground && Math.hypot(p[0] - x, p[2] - depth) < .15))
          assert.ok(y > ground + 3)
          const panels = cloth.slice(i * cloth.length / 2, (i + 1) * cloth.length / 2)
          const [knot] = panels[0]
          assert.ok(Math.hypot(knot[0] - x, knot[2] - depth) < .09)
          assert.equal(panels[0][4][0], pennant[0])
          assert.equal(panels.at(-1)[4][2], pennant[2])
          for (let j = 1; j < panels.length; j++) {
            const prev = panels[j - 1], next = panels[j]
            assert.deepEqual([prev[1], prev[2], prev[4][2]], [next[0], next[3], next[4][0]])
          }
        }
        return { tips, cloth }
      }
      const still = shot(0), wind = shot(37, [])
      assert.deepEqual(shot(0, []), still)
      assert.deepEqual(wind.tips, still.tips)
      assert.deepEqual(wind.cloth[0][0], still.cloth[0][0])
      assert.notDeepEqual(wind.cloth[0][1], still.cloth[0][1])
    }
  }
})

test('paint clears the sloping jump deck and the flat pad stays below the runners', () => {
  const { f } = fixture(0)
  const d = f.start + 92
  const at = (z, x) => [x, .11 * x + .075 * (z - d) + bermHeight(f, z, x / roadHalfWidth), z]
  for (const side of [-1, 1]) {
    const pt = glacierBoard(at, d, side * .66 * roadHalfWidth, 1.1)
    for (const z of [-1.2, 0, 1.3]) {
      const deck = (pt(-1.61, z, .068)[1] + pt(1.61, z, .068)[1]) / 2
      assert.ok(pt(0, z, .097)[1] > deck)
    }
  }
  const pad = glacierBoard(at, d, 0, .07)
  for (const z of [-1.86, 0, 1.88]) {
    const paint = pad(0, z, .097)[1] - at(d + z, 0)[1]
    assert.ok(paint > 0 && paint < .05)
  }
})

test('interleaved cameras keep separate glacier rows and leave the voyage portable', () => {
  const { f, w, world } = fixture(0)
  const clean = structuredClone(f)
  const p = { d: f.start }
  const other = { ...world, at: (d, x, y) => [x + 18, y - 4, d - 2] }
  function strip(view, z) {
    const bed = []
    glacierSection({
      billboard() {},
      quad(a, b, c, d, color, material, uv) {
        if (material === 12) bed.push([...a, ...b, ...c, ...d, ...uv])
      },
    }, view, w, p, z, f, 0)
    return bed
  }
  const start = strip(world, f.start)
  assert.ok(start.length)
  assert.notDeepEqual(strip(other, f.start), start)
  assert.deepEqual(strip(world, f.start + 3), strip({ ...world }, f.start + 3))
  assert.deepEqual(structuredClone(f), clean)
  assert.deepEqual({ ...f }, clean)
})
