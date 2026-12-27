import { hz } from './chassis.js'
import { studioFrame } from './joints.js'
import { resizeCanvas } from './programs.js'
import { materials, vertex, vertexStride } from './sculpt.js'
import { worldLandmarks } from './world-art.js'
import { worldModel } from './world-model.js'

// Centre height, field width, turn, elevation, cue in ticks. Compose at a
// fixed scale so jumping toast and orbiting moons never pump the camera.
const shots = {
  tiny: [10.5, 31.5, .67, .24, 45],
  orbit: [6.5, 27, -.31, .1, 48],
  atlas: [6.4, 37, .23, .26, 30],
  paint: [13, 32, .41, .26, 22],
  vinyl: [10, 28, .29, .36, 15],
  time: [10, 26, .29, .17, 40],
  magnetic: [7, 25, -.36, .14, 19],
  park: [7, 27, .32, .17, 25],
  clock: [7, 26, -.28, .19, 12],
  garden: [13, 31, .32, .17, 17],
  nested: [7, 27, .39, .24, 12],
}
const gloss = materials.indexOf('gloss'), light = materials.indexOf('light')
const matte = materials.indexOf('velvet')

// The studio looks along the opposite Z axis to the road. Centre
// the subject at the origin and scale the full-size scenery to fit the
// light tent, well inside the distance fog of the race shader.
const modelScale = .1
const origin = [0, 0, 0], forward = { c: 1, s: 0 }
const platform = { frame: () => forward, at: () => origin }
const observer = { d: 0 }

export function createLandmarkFrame(window, size, lamp, raster, rasterTile) {
  const w = { track: { sites: [] }, players: [] }
  const draw = { quad }
  const lens = [5, 5, 0, 0]
  const states = new WeakMap()
  let asset, used, center, finish, lastBadge

  // A single growing strip serves all cards and the live stage, regardless
  // of how often the player cycles through the catalog. The world modeller
  // lends its scratch points for this call only.
  function grow() {
    const capacity = asset ? 2 * asset.topology.length : 1024
    const topology = Uint16Array.from({ length: capacity }, (_, i) => i)
    const vertices = new Float32Array(capacity * vertexStride)
    if (asset) vertices.set(asset.vertices)
    asset = { topology, vertices, gridEnd: 0, indexCount: capacity * 1.5 }
  }
  function write(p, n, mat, color) {
    vertex(asset.vertices, used++ * vertexStride,
      p[0] * modelScale, (p[1] - center) * modelScale, -p[2] * modelScale,
      mat, n[0], n[1], -n[2], color)
  }
  function quad(a, b, c, d, color, material, uv, alpha, na, nb = na, nc = na, nd = na) {
    if (alpha < .33) return
    if (!asset || used === asset.topology.length) grow()
    const mat = material === -1 ? light : finish
    write(a, na, mat, color)
    write(b, nb, mat, color)
    write(c, nc, mat, color)
    write(d, nd, mat, color)
  }
  return function landmarkFrame(canvas, now, painter) {
    const name = canvas.dataset.landmark
    let state = states.get(canvas)
    if (state?.name !== name) {
      state = { name, start: now, badge: !!canvas.closest('.model') }
      states.set(canvas, state)
    }
    if (state.badge) {
      // Spread first opens across frames. Keep the finished badges while
      // the full-size model and the setup carousel continue to move.
      if (state.last !== undefined || lastBadge === now) return
      lastBadge = now
    } else if (now - state.last < (painter ? 10 : 38)) return
    state.last = now
    const width = state.badge ? 176 : Math.ceil(canvas.clientWidth * Math.max(1.55, window.devicePixelRatio))
    const n = Math.min(size, painter ? width : Math.min(340, width))
    if (!n) return
    resizeCanvas(canvas, n)
    const [y, span, turn, elevation, cue] = shots[name]
    const elapsed = state.badge ? 0 : (now - state.start) * .001
    w.tick = cue + elapsed * hz
    w.track.world = name
    used = 0
    center = y
    finish = name === 'garden' || name === 'atlas' ? matte : gloss
    const m = worldModel(draw, platform, w, observer, w.tick).place(0, 24)
    m.side = 1
    m.i = name === 'orbit' ? 1 : 0
    m.seed = 145
    m.preview = true
    worldLandmarks[name](m)
    // Software raster uses the complete index strip. Collapse any tail
    // from the previous, larger model into degenerate triangles.
    if (used < asset.streamVertices) asset.vertices.fill(0, used * vertexStride, asset.streamVertices * vertexStride)
    asset.streamVertices = used
    const yaw = turn + .24 * Math.sin(.79 * elapsed)
    const pitch = elevation + .065 * Math.sin(.93 * elapsed)
    const bones = studioFrame(yaw, 0, span * 2.5 * modelScale, pitch)
    if (!painter?.(canvas, { asset, bones, alpha: 1 }, lens)) {
      const paint = state.badge ? rasterTile : raster
      paint(canvas, asset, bones, lens, lamp)
    }
  }
}
