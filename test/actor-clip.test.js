import assert from 'node:assert/strict'
import test from 'node:test'
import { players } from '../public/driver3d.js'
import { joints, studioFrame } from '../public/joints.js'
import { driverCount, jointOf, vertexStride } from '../public/sculpt.js'
import { createStudio } from '../public/studio.js'

// Independent reference: project every original vertex as the shader
// does. A single common clip edge must separate the complete mesh.
function clipped({ vertices }, bones, lens, mirror) {
  let common = 15
  for (let i = 0; i < vertices.length; i += vertexStride) {
    const a = vertices[i], b = vertices[i + 1], c = vertices[i + 2]
    const k = jointOf(vertices[i + 3]) * 16
    let x = bones[k] * a + bones[k + 4] * b + bones[k + 8] * c + bones[k + 12]
    let y = bones[k + 1] * a + bones[k + 5] * b + bones[k + 9] * c + bones[k + 13]
    let z = bones[k + 2] * a + bones[k + 6] * b + bones[k + 10] * c + bones[k + 14]
    if (mirror) {
      const nx = -mirror[1], nz = -mirror[2]
      const h = (nx * x + y + nz * z - mirror[0]) * 2 / (nx * nx + 1 + nz * nz)
      x -= nx * h
      y -= h
      z -= nz * h
    }
    const u = (x - lens[3] * y) * lens[0], v = (y + lens[3] * x) * lens[1] + z * lens[2]
    const margin = z + .01
    common &= (u > margin ? 1 : 0) | (u < -margin ? 2 : 0) |
      (v > margin ? 4 : 0) | (v < -margin ? 8 : 0)
    if (!common) return false
  }
  return true
}

test('only whole offscreen meshes can disappear, independently in each lens', t => {
  const { cast, raceShell } = createStudio()
  t.after(() => cast.dispose())
  const noop = () => {}
  let drawn
  const gl = new Proxy({ drawElements() { drawn = true } }, { get: (obj, key) => obj[key] ?? noop })
  const draw = players(gl, Object.assign(k => k, { use: noop }), cast, raceShell)
  const pairs = new Set()
  for (let skin = 0; skin < driverCount; skin++) for (let i = 0; i < 14; i++) {
    const detail = (skin + i) % 3
    const pose = studioFrame(i, 4 * Math.cos(.91 * i), 2 + i % 6, .57 * Math.sin(skin))
    pose[12] = 8 * Math.sin(i * .72)
    const lens = [.56 + .42 * (i % 3), 1.73, .42 * Math.cos(i), .16 * Math.sin(skin + i)]
    const plane = [-1.2, Math.sin(skin) * .45, Math.cos(i) * .34]
    const pilot = { skin, detail, alpha: 1, bones: joints(pose, { skin }, i * 24, { lift: .75 }) }
    const shell = { asset: raceShell(skin, detail), alpha: 1, bones: Float32Array.from(pose) }
    for (const part of [pilot, shell]) {
      let pair = 0
      for (const pass of [0, 1, 2]) {
        drawn = false
        draw([part], pass, lens, [.1, 1, .1], plane)
        if (drawn) continue
        assert.notEqual(pass, 1, 'offscreen objects still cast onto the road')
        const mesh = part.asset ?? cast.model(skin, pass ? 0 : detail)
        assert.ok(clipped(mesh, part.bones, lens, pass === 2 && plane))
        pair |= pass === 0 ? 1 : 2
        draw([{ ...part, falling: true }], pass, lens, [.1, 1, .1], plane)
        assert.ok(drawn, 'the recovery sequence retains its own clipping')
      }
      pairs.add(pair)
    }
  }
  assert.deepEqual(pairs, new Set([0, 1, 2, 3]))
})
