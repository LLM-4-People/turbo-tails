import assert from 'node:assert/strict'
import test from 'node:test'
import { bottle, flight } from '../public/toss.js'
import { tossTicks } from '../public/fizz.js'
import { drawActors } from '../public/gpu.js'
import { createGame } from '../public/game.js'
import { paths } from '../public/branches.js'
import { routed } from '../public/channels.js'
import { roadHalfWidth } from '../public/track.js'

const world = {
  at(d, x, h = 0, out = []) {
    out[0] = x
    out[1] = h
    out[2] = d
    return out
  },
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
function capture(vectors) {
  const faces = [], beads = []
  return {
    faces, beads, vectors,
    quad(a, b, c, d, color, material, uv, alpha, ...normals) {
      assert.equal(material, -5)
      for (const n of normals) close(Math.hypot(...n), 1)
      faces.push([color, ...a, ...b, ...c, ...d])
    },
    billboard(point, width, height, uv, color, alpha, m) {
      beads.push([m, ...point, width, height, color, alpha])
    },
  }
}

test('a toss follows both drivers, with the same pose on every camera and replay seek', () => {
  const a = { id: 0, d: 90, x: 0, target: 2, lob: tossTicks }
  const b = { id: 1, d: 126, x: .5 }
  const w = { track: {}, players: [a, b] }
  const vectors = [], scratch = {}
  function view(phase) {
    a.lob = tossTicks * (1 - phase)
    const value = flight(w, a, scratch)
    assert.equal(value, scratch)
    const out = capture(vectors)
    bottle(out, world, value)
    return out
  }
  const start = view(0), slots = vectors.slice()
  assert.equal(start.beads[0][3], a.d)
  const middle = view(.5)
  const center = middle.beads.find(b => b[0] === -9)
  assert.equal(center[3], 108)
  assert.ok(center[2] > start.beads[0][2] + 2)
  assert.ok(middle.faces.length > 60 && middle.faces.length < 200)
  assert.ok(new Set(middle.faces.map(q => q[0])).size >= 6)
  assert.ok(middle.beads.length > start.beads.length)
  assert.ok(middle.faces.flat().every(Number.isFinite))
  close(view(.5 + .5 / tossTicks).beads.find(b => b[0] === -9)[3], 108 + 18 / tossTicks)
  assert.ok(view(.9999).beads.find(b => b[0] === -9)[3] > b.d - .01)
  b.d = 58
  assert.equal(view(.5).beads.find(b => b[0] === -9)[3], 74)
  b.d = 126
  assert.deepEqual(view(.5).faces, middle.faces)
  assert.ok(vectors.length === slots.length && slots.every((v, i) => vectors[i] === v))
  a.lob = 0
  assert.equal(flight(w, a), undefined)
  a.lob = tossTicks
  a.target = 0
  assert.equal(flight(w, a), undefined)
})

test('bottle anchors share actual kart coordinates on both roads, in water and in the air', () => {
  const w = createGame(12345, { circuit: 5, laps: 3 }, [{}, {}])
  const [a, b] = w.players
  Object.assign(a, { target: 2, lob: tossTicks / 2 })
  for (const f of [...w.track.forks, ...w.track.voyages]) for (const route of paths(f)) {
    for (const p of [a, b]) Object.assign(p, { route, d: f.start + 84 + p.id * 28, altitude: .4 })
    const arc = flight(w, a)
    const { space, actor } = routed(world, w.track, b)
    const pos = space.at(b.d, actor.x * roadHalfWidth)
    close(arc.to, pos[0])
    close(arc.hit, pos[1] + 2.14)
  }
})

test('a hidden thrower still sends a visible bottle towards the camera and a quiet frame allocates no mesh', () => {
  const w = createGame(113, { circuit: 1 }, [{}, {}])
  w.track.objects = []
  w.players.length = 2
  const [source, p] = w.players
  Object.assign(p, { d: 100, x: 0 })
  Object.assign(source, { d: 70, x: .1, target: 2 })
  const draw = Object.assign(capture([]), {
    distance: () => true, coverage() {}, vehicle: () => 0,
  })
  const frame = () => drawActors(draw, { ...world, start: 88, rear: 9 }, w, p, 10, { nameplates: 0 }, 720, 0, 0)
  frame()
  assert.equal(draw.vectors.length, 0)
  source.lob = tossTicks * .2
  frame()
  assert.ok(draw.faces.length)
})
