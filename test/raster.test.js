import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildShell } from '../public/garage.js'
import { studioFrame } from '../public/joints.js'
import { createRaster } from '../public/raster.js'
import { meshFaces, sculpt } from '../public/sculpt.js'

function target(width, height) {
  const canvas = {
    width, height,
    getContext: () => ({
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    }),
  }
  const { raster, rasterFrame } = createRaster()
  const { frame, depth } = rasterFrame(canvas)
  return { frame, depth, draw: (mesh, pose, lens, coverage) =>
    raster(canvas, mesh, pose, lens, [.53, .77, -.39], 3, coverage) }
}

// Independent faces bypass strip bounds, shared rows and grid indices.
function explicitMesh(mesh) {
  const faces = []
  meshFaces(mesh, (a, b, c, d) => faces.push(a, b, c, d))
  return { ...mesh, gridEnd: 0, topology: Uint16Array.from(faces) }
}

test('shared patches match explicit triangles through camera rolls, clipping, occlusion and fading', () => {
  const optimized = target(115, 79), explicit = target(115, 79)
  const shells = [buildShell(0, 0), buildShell(4, 1)]
  const quads = shells.map(explicitMesh)
  for (const [id, yaw, z, roll, coverage] of [
    [0, .23, 6, .15, 1], [1, -1.89, 4, -.27, .53], [0, 2.63, .93, .34, .31], [1, 0, -5, 0, 1],
  ]) {
    const pose = studioFrame(yaw, -.79, z, .29), lens = [1.8, 2.7, -.08, roll]
    optimized.draw(shells[id], pose, lens, coverage)
    explicit.draw(quads[id], pose, lens, coverage)
    assert.deepEqual(optimized.depth, explicit.depth)
    assert.deepEqual(optimized.frame.data, explicit.frame.data)
  }
  assert.ok(optimized.depth.some(z => z > 0))
})

test('an occluded patch can emerge on its own joint after the depth buffer is reused', () => {
  const screen = target(61, 41)
  const mesh = sculpt(0, 2, [({ patch }) => {
    const panel = (u, v) => [u - .5, v - .5, 0]
    patch('body', 'light', 0xff0000, 2, 2, panel)
    patch('head', 'light', 0x00ff00, 2, 5, panel)
  }])
  const body = studioFrame(0, 0, 2), head = studioFrame(0, 0, 3)
  const lens = [1, 1, 0, 0]
  screen.draw(mesh, [...body, ...head], lens)
  const center = 4 * (20 * 61 + 30)
  assert.equal(screen.frame.data[center], 255)
  assert.equal(screen.frame.data[center + 1], 0)
  head[14] = 1
  screen.draw(mesh, [...body, ...head], lens)
  assert.equal(screen.frame.data[center], 0)
  assert.equal(screen.frame.data[center + 1], 255)
})

test('a visible strip after a fully hidden band starts with its own boundary', () => {
  const width = 93, height = 89
  const optimized = target(width, height), explicit = target(width, height)
  const mesh = sculpt(0, 2, [({ patch }) => {
    patch('body', 'fur', 0xc45429, 9, 21, (u, v) => [u - .5, v - .5, v * v * .4])
  }])
  const faces = explicitMesh(mesh)
  const pose = studioFrame(0, 0, 2), lens = [3, 3, 0, 0]
  for (const view of [optimized, explicit]) view.depth.fill(1, 38 * width, 54 * width)
  optimized.draw(mesh, pose, lens)
  explicit.draw(faces, pose, lens)
  assert.deepEqual(optimized.depth, explicit.depth)
  assert.deepEqual(optimized.frame.data, explicit.frame.data)
  for (const row of [17, 72]) assert.ok(optimized.depth[row * width + 46] > 0)
})

test('pixel-centre bounds and wide scanlines match oriented edges through clipping and winding changes', () => {
  const width = 65, height = 47
  const lens = [2 / width, 2 / height, 0, 0]
  const edge = ([x0, y0], [x1, y1], x, y) => (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)
  for (const corners of [
    [[0, 0], [64, 0], [0, 46]],
    [[-17, 13], [72, -6], [28, 58]],
    [[5.25, 4.5], [17.75, 17.25], [9.5, 39]],
    [[12.25, 12], [23.75, 14], [18, 39.75]],
  ]) {
    for (const [a, b, c] of [corners, corners.toReversed()]) {
      const screen = target(width, height)
      const mesh = sculpt(0, 2, [({ patch }) => {
        patch('body', 'light', 0xff0000, 1, 1, (u, v) => {
          const [x, y] = v ? c : u ? b : a
          return [x - 32, 23 - y, 0]
        })
      }])
      screen.draw(mesh, studioFrame(0, 0, 1), lens)
      const sign = Math.sign(edge(a, b, ...c))
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const inside = edge(a, b, x, y) * sign >= 0 && edge(b, c, x, y) * sign >= 0 && edge(c, a, x, y) * sign >= 0
        const k = y * width + x
        assert.equal(screen.depth[k], +inside)
        assert.equal(screen.frame.data[k * 4], inside ? 255 : 0)
      }
    }
  }
})

test('a patch with four depths keeps perspective-correct colors across its diagonal', () => {
  const span = 32, size = span + 1
  const screen = target(size, size)
  const mesh = sculpt(0, 2, [({ patch }) => {
    // Project a square whose red, green, white and blue corners sit at depths 1, 2, 4 and 8.
    const colors = [0xff0000, 0x00ff00, 0xffffff, 0x0000ff]
    patch('body', 'light', (u, v) => colors[u + 2 * v], 1, 1, (u, v) => {
      const d = 2 ** (u + 2 * v)
      return [(u - .5) * span * d, (.5 - v) * span * d, 1 - d]
    })
  }])
  screen.draw(mesh, studioFrame(0, 0, 1), [2 / size, 2 / size, 0, 0])
  const expected = new Uint8ClampedArray(screen.frame.data.length)
  for (let y = 0; y <= span; y++) for (let x = 0; x <= span; x++) {
    const red = span - Math.max(x, y), blue = Math.min(x, y) / 8
    const green = Math.max(0, x - y) / 2, white = Math.max(0, y - x) / 4
    const weight = red + green + white + blue
    const k = y * size + x
    assert.equal(screen.depth[k], weight / span)
    expected.set([
      (red + white) * 255 / weight, (green + white) * 255 / weight, (blue + white) * 255 / weight, 255,
    ], k * 4)
  }
  assert.deepEqual(screen.frame.data, expected)
})

test('a hidden row end preserves gaps and depth ties at the tolerance edge', () => {
  const size = 33, screen = target(size, size)
  const mesh = sculpt(0, 2, [({ patch }) => {
    // The near edge ends one Float32 step below pixel (32, 31).
    // Its tiny negative weight on the far corner is inside the edge tolerance.
    patch('body', 'light', 0x5cabf0, 1, 1, (u, v) =>
      v ? [-32, -32, -1] : u ? [16, -15 - 2 ** -19, 0] : [-16, 16, 0])
  }])
  const edge = 31 * size + 32
  const holes = [11 * size + 8, 30 * size + 29, 31 * size + 16]
  screen.depth.fill(2)
  screen.depth[edge] = 1
  for (const k of holes) screen.depth[k] = 0
  screen.draw(mesh, studioFrame(0, 0, 1), [2 / size, 2 / size, 0, 0])
  const expected = new Uint8ClampedArray(screen.frame.data.length)
  for (const k of [edge, ...holes]) expected.set([92, 171, 240, 255], k * 4)
  assert.deepEqual(screen.frame.data, expected)
  // The winning unrounded depth at the edge writes color but rounds back to one.
  assert.equal(screen.depth[edge], 1)
})

test('a covered prefix retains the original interpolation rounding at a lone visible pixel', () => {
  const size = 21, screen = target(size, size)
  const mesh = sculpt(0, 2, [({ patch }) => {
    patch('body', 'light', u => u ? 0xff0000 : 0, 1, 1, (u, v) => [20 * u - 10, 10 - 20 * v, 0])
  }])
  screen.depth.fill(2)
  screen.depth[10] = 0
  screen.draw(mesh, studioFrame(0, 0, 1), [2 / size, 2 / size, 0, 0])
  // Adding 1/20 ten times leaves red just below 127.5. Restarting here would give 128.
  assert.equal(screen.frame.data[4 * 10], 127)
  assert.equal(screen.depth[10], 1)
})
