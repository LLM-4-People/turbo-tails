import assert from 'node:assert/strict'
import test from 'node:test'
import { jetHeight, jetRadius, roadHalfWidth, sky, streamGoal } from '../public/branches.js'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { environment } from '../public/environment.js'
import { gate } from '../public/festival.js'
import { createGame } from '../public/game.js'
import { sceneCoverage, surroundings } from '../public/gpu.js'
import { hoop } from '../public/hoop.js'
import { faceAxis } from '../public/mesh.js'
import { skySection, skyView } from '../public/stratosphere.js'

// Every edge of the casing and each separate contact meets exactly two
// faces with opposite orientations. An open back or end cap fails here.
function closed(faces) {
  const ids = new Map(), edges = new Map()
  const id = p => {
    if (!ids.has(p)) ids.set(p, ids.size)
    return ids.get(p)
  }
  for (const { points, normals, material } of faces) {
    const [a,b,c,d] = points
    const [x,y,z] = faceAxis(a,b,c,d,(x,y,z) => [x,y,z])
    assert.ok(Math.hypot(x,y,z) > 1e-6)
    if (material === -5) {
      for (const [u,v,w] of normals) assert.ok(u*x + v*y + w*z > 0)
    }
    for (let i = 0; i < 4; i++) {
      const start = id(points[i]), end = id(points[(i+1)%4])
      assert.notEqual(start, end)
      const key = start + ':' + end
      assert.ok(!edges.has(key))
      edges.set(key, end + ':' + start)
    }
  }
  for (const other of edges.values()) assert.ok(edges.has(other))
}

test('jet, glider and portal collars enclose a clear bore in front, side and rear views', () => {
  for (const kind of ['jet','ring','portal']) for (const yaw of [0,Math.PI/2,Math.PI]) {
    const s = Math.sin(yaw), c = Math.cos(yaw)
    for (const [z,compact] of [[18,false],[18,true],[140,false]]) {
      const flight = kind === 'jet'
      const height = flight ? jetHeight : kind === 'portal' ? 1.95 : 2.31
      const center = [0,kind === 'portal' ? 1.76 : 4.6,z]
      const width = flight ? roadHalfWidth * jetRadius : height
      const bank = flight ? .29 : 0
      const faces = []
      const draw = {
        billboard() {},
        quad(a,b,c,d,color,material,uv,alpha,...normals) {
          if (material === -5 || (material === -1 && (flight || alpha === 1)))
            faces.push({ points: [a,b,c,d], normals, material })
        },
      }
      if (flight) {
        hoop(draw, center, [c*width,bank,-s*width], height,
          { compact, jet: true, paint: 0xffa325, light: 0xffa325, angle: .36 })
      } else {
        const world = { compact, frame: () => ({ c,s }), at: (d,x,y) => [c*x+s*d,y,z-s*x+c*d] }
        gate(draw, world, { type: kind, d: 0, x: 0, y: center[1], index: 1 }, 0)
      }
      assert.ok(faces.length >= 72 && faces.length <= 300)
      closed(faces)
      let near = 0, far = 0
      for (const { points } of faces) for (const [x,y,d] of points) {
        const u = (c*x - s*(d-z)) / width, v = (y-center[1]-bank*u) / height
        const r = Math.hypot(u,v)
        assert.ok(r > .89 && r < 1.24)
        const axial = s*x + c*(d-z)
        near = Math.min(near, axial)
        far = Math.max(far, axial)
      }
      assert.ok(near < -.15 && far > .15)
    }
  }
})

test('the jet charge repaints the same rims and moving contacts in both seats', () => {
  const f = { kind: sky, start: 120, end: 390, peak: 14, side: 1, shape: 1, phase: .3 }
  const world = { flightBackdrop: f, sideLimit: 1, at: (d,x,y) => [x,y,d-190] }
  const w = { track: { id: 3 }, tick: 97 }
  const vectors = []
  function render(stream, t) {
    const paint = new Set(), shell = [], clips = []
    const draw = {
      vectors, billboard() {},
      quad(a,b,c,d,color,m) {
        if (m === -5) {
          paint.add(color)
          shell.push(...a,...b,...c,...d)
        } else if (m === -1) clips.push(...a,...b,...c,...d)
      },
    }
    skySection(draw, world, w, { d: 194, route: sky, stream }, 210, f, t)
    return { paint, shell, clips }
  }
  const gold = render(streamGoal-1, 0), storage = vectors.slice()
  const mint = render(streamGoal, 0), later = render(streamGoal, 19)
  assert.deepEqual(gold.paint, new Set([0xffa325]))
  assert.deepEqual(mint.paint, new Set([0x22fada]))
  assert.deepEqual(mint.shell, gold.shell)
  assert.deepEqual(mint.clips, gold.clips)
  assert.deepEqual(later.shell, gold.shell)
  assert.notDeepEqual(later.clips, gold.clips)
  assert.deepEqual(render(streamGoal-1, 0), gold)
  assert.ok(storage.length && storage.every((v,i) => v === vectors[i]))
})

test('the halo and its housing fade together without losing a side facing the camera', () => {
  function fade(z, side = false) {
    const opacity = new Set()
    const axis = side ? [0,0,-3] : [3,0,0]
    hoop({ quad(a,b,c,d,color,m,uv,alpha) { opacity.add(alpha) } },
      [0,0,z], axis, jetHeight, { angle: .2, jet: true, paint: 0, light: 0 })
    assert.ok(opacity.size <= 1)
    return [...opacity][0] ?? 0
  }
  assert.equal(fade(1), 0)
  assert.equal(fade(4), 1)
  assert.equal(fade(30), 1)
  assert.ok(fade(2) > 0 && fade(2) < 1)
  assert.ok(fade(90) > fade(150) && fade(150) > 0)
  assert.equal(fade(197), 0)
  assert.ok(fade(0, true) > 0)
})

test('an orbit past a jet dissolves the whole band only when it masks the pilot', () => {
  const w = createGame(9, { circuit: 0 }, [{}])
  const [p] = w.players
  const f = w.track.voyages.find(f => f.kind === sky)
  const z = f.start + 180
  w.tick = 440
  Object.assign(p, { x: -.29, route: sky })
  function sample(offset, compact) {
    p.d = z + offset
    const camera = cameraFor(w.track, p)
    camera.chase = { mix: rigs[1], field: 1, x: -119 * Math.PI / 180, y: -.07, zoom: .42, movement: 1 }
    const world = raceView(w, p, camera, 1280, skyView(f, p.d))
    Object.assign(world, {
      compact, start: z, end: z + 3, flightBackdrop: f,
      layout: environment(w.track, w.seed), sideLimit: 1280 * .54 / world.lens,
    })
    const cover = new Set(), materials = new Set()
    surroundings({
      simple: true, billboard() {}, distance: (gap, limit) => gap === -offset && limit === undefined,
      quad(a,b,c,d,tint,m,uv) {
        if (m !== -5 && m !== -1 && !(m === -62 && uv[0] === 0)) return
        materials.add(m)
        cover.add(sceneCoverage(world, a,b,c,d,m))
      },
    }, world, w, p, w.tick)
    assert.deepEqual(materials, new Set([-5, -1, -62]))
    assert.equal(cover.size, 1)
    // A separate foreground barrier keeps its own occlusion test.
    assert.equal(sceneCoverage(world, [-1,-3,2],[1,-3,2],[1,0,2],[-1,0,2],-11), 0)
    return [...cover][0]
  }
  for (const offset of [-5, -1, 3]) {
    const coverage = sample(offset, false)
    assert.equal(sample(offset, true), coverage)
    if (offset === -1) assert.ok(coverage > 0 && coverage < .5)
    else assert.equal(coverage, 1)
  }
})
