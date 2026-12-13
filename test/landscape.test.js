import assert from 'node:assert/strict'
import test from 'node:test'
import { edgeProfile, environment, footprints, gateAt, viewBounds, visibility, visibleSites } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { sky } from '../public/branches.js'
import { encounters } from '../public/encounters.js'
import { roadFork } from '../public/divide.js'
import { circuits } from '../public/track.js'
import { landscape, rooted, terrace } from '../public/landscape.js'
import { daylight, vista } from '../public/vista.js'

const at = (d, x, y) => [x, y, d]
const bank = { height: (d, s, x) => s * (x - 9) * 0.05 + d * 0.1 }
const leaf = [0.26, 0.52, 0.345, 0.605]
const tiles = Array(9).fill(leaf)
const atlas = { foliage: tiles, props: tiles, places: tiles }

test('a late view seeks directly to the first site and keeps ties at both edges of the seam', () => {
  const length = 512
  let probes = 0
  const sites = Array.from({ length: 2 * length }, (_, id) => ({
    id,
    get d() {
      probes++
      return Math.floor(id / 2)
    },
  }))
  for (const end of [-length, 0, length, length * 3]) {
    const seen = []
    probes = 0
    visibleSites({ sites }, length, end - 2, end, (site, z) => seen.push([site.id, z - end]))
    assert.deepEqual(seen, [[1020, -2], [1021, -2], [1022, -1], [1023, -1], [0, 0], [1, 0]])
    assert.ok(probes <= Math.log2(sites.length) + seen.length + 2)
  }
})

test('planting checks every nearby foundation once, including late additions across the lap seam', () => {
  const length = 1700
  const sites = Array.from({ length: 100 }, (_, i) => ({
    d: i * 17, side: i % 2 ? 1 : -1, radius: 1 + i % 11,
  }))
  const index = footprints(length, sites)
  const tower = { d: length - 2, side: -1, radius: 43 }
  index.add(tower)
  sites.push(tower)
  for (const side of [-1, 1]) {
    for (let d = 0; d < length; d += 11) {
      const reach = d % 19
      const expected = sites.filter(site =>
        site.side === side && [-length, 0, length].some(offset =>
          Math.abs(site.d + offset - d) < reach + site.radius))
      const found = []
      index.some(d, side, reach, site => {
        found.push(site)
        return false
      })
      assert.deepEqual(found.sort((a, b) => a.d - b.d), expected)
    }
  }
})

test('the two cameras see the same relief across a lap seam on every course', () => {
  const colours = new Set()
  for (const circuit of circuits.keys()) {
    const w = createGame(2873, { circuit }, [{}])
    const { length } = w.track
    const layout = environment(w.track, w.seed)
    assert.equal(layout.edge, edgeProfile(circuit))
    const gates = []
    for (let d = 0; d < 2 * length; d += 3)
      if (gateAt(w.track, d)) gates.push(d)
    assert.deepEqual(gates, [0, length].flatMap(offset =>
      layout.gates.map(d => Math.ceil((d + offset) / 3) * 3)))
    colours.add(daylight[circuit].haze)
    const view = (origin, interrupt) => {
      const samples = []
      const world = {
        ...viewBounds(origin), layout, sea: -2, sideLimit: 2,
        offset(q, x, arm, out) {
          out[0] = x
          out[2] = q.z
        },
        frame: d => ({ x: 0, y: .13 * (d - origin), z: d - origin, c: 1, s: 0, slope: .017 }),
      }
      vista({ quad(a, b, c, e, colour, material, uv, alpha, na, nb, nc, ne) {
        if (!samples.length) interrupt?.()
        assert.ok(alpha > 0 && alpha <= 1)
        for (const p of [a, b, c, e]) {
          assert.ok(p.every(Number.isFinite))
          assert.ok(Math.abs(p[0]) > 50)
        }
        // Each sector spans its actual angle, including the wrap.
        const arc = (uv[2] - uv[0]) * 2 * Math.PI
        assert.ok(arc > 0 && arc < Math.PI)
        assert.ok(Math.abs(Math.cos(arc) - na[0] * nb[0] - na[2] * nb[2]) < 1e-10)
        // Uneven rings share one height datum and scale, even on a slope.
        assert.equal(uv[1], uv[3])
        assert.ok(na[1] > 0 && [nb, nc, ne].every(n => n[1] === na[1]))
        if (c[0] === e[0] && c[2] === e[2]) {
          const summit = (c[1] - uv[3]) * nc[1]
          assert.ok(summit > .9 && summit <= 1 + 1e-10)
        }
        samples.push([colour, ...a, ...c, ...uv, ...na, ...nb])
      } }, world, w, { d: origin })
      return samples
    }
    const seam = view(length - 90)
    assert.ok(seam.length > 0, circuits[circuit])
    assert.deepEqual(view(length - 90, () => view(length - 95)), seam)
    assert.deepEqual(view(2 * length - 90), seam)
  }
  assert.equal(colours.size, circuits.length)
})

test('leaves bend in the wind while the roots hug the bank and stay off the road', () => {
  const patch = (side, sway) => {
    const tips = [],
      feet = []
    rooted(
      (a, b, c, d, col, m, uv, alpha, ...normals) => {
        for (const [i, p] of [a, b, c, d].entries()) {
          assert.ok(Math.abs(p[0]) > 9.58)
          if (normals[i][1] === -1) {
            const depth = bank.height(p[2], side, Math.abs(p[0])) - p[1]
            assert.ok(depth >= 0 && depth < 0.03)
            feet.push(p)
          }
          if (normals[i][1] === 1) tips.push(p)
        }
      },
      at,
      bank,
      14,
      side * 11,
      side * 3.31,
      3.4,
      leaf,
      0.3,
      sway
    )
    return { feet, tips }
  }
  for (const side of [-1, 1]) {
    const calm = patch(side, 0),
      wind = patch(side, 0.035 * side)
    assert.ok(calm.feet.length >= 2)
    assert.deepEqual(wind.feet, calm.feet)
    assert.deepEqual(patch(side, -0.035 * side).feet, calm.feet)
    assert.notDeepEqual(wind.tips, calm.tips)
  }
})

test('manta meshes retain their markings only within one renderer and detail level', () => {
  const w = createGame(1257, { circuit: 0 }, [{}])
  const f = w.track.voyages.find(section => section.kind === sky)
  const p = { d: f.start }
  function view(renderer, compact) {
    const world = { at, compact, frame: () => ({ c: 1, s: 0 }) }
    const faces = []
    encounters({
      renderer, vectors: [], distance: visibility,
      billboard() {},
      quad(a, b, c, d, color, material, uv) {
        if (material === -28) faces.push({ corners: [...a, ...b, ...c, ...d], uv })
      },
    }, world, w, p, 612)
    assert.ok(faces.length)
    return faces
  }
  const renderer = {}
  const full = view(renderer, false)
  assert.ok(view(renderer, true).length < full.length)
  assert.equal(view(renderer, false)[0].uv, full[0].uv)
  const second = view({}, false)
  assert.notEqual(second[0].uv, full[0].uv)
  assert.deepEqual(second, full)
})

test('every edge of the grandstand floor meets a closed wall down to the bank', () => {
  for (const z of [9, 18, 117, 126]) {
    const world = { track: { id: 2 }, players: [] }
    const faces = []
    const side = terrace((...face) => faces.push(face.slice(0, 4)), undefined, at, bank, world, z, 0, 4)
    const [floor] = faces
    for (const [i, a] of floor.entries()) {
      const b = floor[(i + 1) % floor.length]
      const walls = faces.slice(1).filter(face => face.includes(a) && face.includes(b))
      assert.equal(walls.length, 1)
      for (const [x, , d] of [a, b])
        assert.ok(walls[0].some(([u, y, v]) => x === u && d === v && y < bank.height(d, side, Math.abs(x))))
    }
  }
})

test('the grandstand follows both banks and cheers for passing drivers on this road', () => {
  const gallery = (z, speed, tick, route = 0) => {
    const w = { track: { id: 1 }, players: [{ d: z, v: speed, x: 0, route }] }
    const fans = []
    const side = terrace(
      (a, b, c, d, col, m) => {
        if (m === -16) fans.push([a, b, c, d])
      },
      undefined,
      at,
      bank,
      w,
      z,
      tick,
      4
    )
    assert.ok(fans.length > 1)
    for (const [a, b, c, d] of fans) for (const p of [a, b, c, d]) assert.ok(p[0] * side > 10)
    return fans
  }
  for (const z of [9, 18]) {
    for (const tick of [0, 100]) {
      const idle = gallery(z, 0, tick)
      assert.notDeepEqual(gallery(z, 60, tick), idle)
      assert.deepEqual(gallery(z, 60, tick, 1), idle)
    }
  }
})

test('foliage and drifting pollen stay continuous across launch on the main road and forks', () => {
  const w = createGame(2873, { circuit: 0 }, [{}])
  const f = w.track.forks[0]
  const world = { at, layout: environment(w.track, w.seed), sideLimit: 2, bankLimit: 10, sea: -1.56 }
  function sample(tick) {
    const plants = [], pollen = []
    const draw = {
      atlas,
      distance: visibility,
      quad(a, b, c, d, color, material) { if (material === -10) plants.push(...a) },
      billboard(pos, width, height, uv, color, alpha, material) {
        if (material === -4 && alpha > 0) pollen.push(...pos)
      },
    }
    landscape(draw, world, w, w.players[0], 0, tick)
    const roadside = plants.splice(0)
    for (let d = f.start + 30; d <= f.start + 60; d += 3)
      roadFork(draw, world, w, { d }, d, f, tick)
    return [roadside, pollen, plants]
  }
  const launch = sample(0)
  for (const tick of [-.001, .001]) {
    sample(tick).forEach((positions, i) => {
      assert.ok(positions.length > 0)
      assert.equal(positions.length, launch[i].length)
      assert.notDeepEqual(positions, launch[i])
      assert.ok(positions.every((x, j) => Math.abs(x - launch[i][j]) < .001))
    })
  }
})

test('no scenery from the main road invades a split route', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(2873, { circuit }, [{ car: 0, skin: 0 }])
    const p = w.players[0],
      fork = w.track.forks[0]
    p.d = fork.start + 20
    const reject = () => assert.fail('geometry planted inside the split')
    const world = { at, layout: environment(w.track, w.seed), sideLimit: 2 }
    landscape(
      { quad: reject, billboard: reject, atlas, distance: visibility },
      world,
      w,
      p,
      p.d - 10,
      150
    )
  }
})
