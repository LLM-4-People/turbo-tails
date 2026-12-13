import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseModule, walk } from '../scripts/javascript.js'
import { projectFiles } from '../scripts/project-files.js'
import { renderTarget } from './render-target.js'
import { cameraFor, rigs } from '../public/camera.js'
import { express, junction, rescueTicks } from '../public/branches.js'
import { createGame } from '../public/game.js'
import { circuits, maxRacers } from '../public/track.js'
import { fallScale, ink, stride } from '../public/stream.js'
import { family, translucentFamily } from '../public/shaders.js'

test('camera-facing effects cannot replace scenery or racers with flat artwork', () => {
  // Scan every emitter, including rare weather and items that a particular
  // simulated race might miss. Use the same material routing as the GPU.
  function effect(arg) {
    if (arg?.type === 'ConditionalExpression') return effect(arg.consequent) && effect(arg.alternate)
    if (arg?.type !== 'UnaryExpression' || arg.operator !== '-' || arg.argument.type !== 'Literal') return false
    const material = -arg.argument.value
    return material === -4 || family(material) === translucentFamily
  }
  const root = join(import.meta.dirname, '../public')
  let emitters = 0
  for (const file of projectFiles(root)) {
    if (!file.endsWith('.js')) continue
    const source = readFileSync(join(root, file), 'utf8')
    if (!source.includes('billboard')) continue
    walk(parseModule(file, source).ast, node => {
      if (node.type !== 'CallExpression') return
      const call = node.callee
      if (call.name !== 'billboard' && call.property?.name !== 'billboard' && call.property?.value !== 'billboard') return
      assert.ok(effect(node.arguments[6]), file + ' line ' + node.loc.start.line + ' needs a solid model or a particle material')
      emitters++
    })
  }
  assert.ok(emitters > 0)
})

test('crowded views on each course submit every surface and racer through the active passes', async t => {
  let now = 0, program = 0
  const { gpu, gl, canvas, dispose } = await renderTarget({
    createProgram: () => 1 << program++,
  }, { now: () => now })
  t.after(dispose)
  let pass, actor, reflected, faces, vertices, slot, runSlot, choices, blended, orbit, depth, clearDepth = 1
  const cleared = []
  const quads = Array(4), triangles = Array(3), parts = Array(3)
  Object.assign(gl, {
    BLEND: 0x0be2, DEPTH_TEST: 0x0b71,
    useProgram(value) { slot = value },
    enable(key) {
      if (key === this.BLEND) blended = true
      if (key === this.DEPTH_TEST) depth = true
    },
    disable(key) {
      if (key === this.BLEND) blended = false
      if (key === this.DEPTH_TEST) depth = false
    },
    clearDepth(value) { clearDepth = Math.fround(value) },
    clear() { cleared.push(clearDepth) },
    bindFramebuffer() { pass = 0 },
    uniform1i(key, value) {
      if (key === 'mirrorView') pass = value + 1
      if (key === 'reflection') reflected = value
    },
    uniformMatrix4fv(key) { actor = key === 'joints[0]' },
    depthMask(write) { pass = write ? 0 : 3 },
    bufferSubData(_, offset, data, start, count) {
      assert.equal(faces, 0, 'upload the scene once per seat')
      assert.equal(offset + start, 0)
      assert.ok(count > 0 && count <= data.length)
      faces = count / (4 * stride)
      vertices = data
      assert.ok(Number.isInteger(faces))
      const v = new Float32Array(data.buffer)
      for (let i = 0; i < count; i += stride) {
        // The fourth word is a packed integer and may represent NaN.
        const sum = v[i] + v[i + 1] + v[i + 2] + v[i + 4] + v[i + 5] + v[i + 6] + v[i + 7] + v[i + 8] + v[i + 9]
        if (!Number.isFinite(sum)) assert.fail('non-finite surface vertex ' + i / stride)
      }
    },
    drawElements(_, count) {
      if (actor) {
        assert.equal(depth, true)
        assert.equal(blended, false)
        triangles[pass] += count / 3
        parts[pass]++
        actor = false
      } else {
        const sky = !pass && !quads[0] && !orbit
        assert.ok(count > 0)
        assert.equal(blended, pass === 3 || pass === 0 && !sky)
        assert.equal(depth, !sky)
        if (sky) assert.equal(count, 6)
        // Lit draws consume the opaque prefix and the reversed tail
        // continuously, even if a range spans multiple index pages.
        if (pass === 0 || pass === 3) {
          if (pass === 3) assert.equal(slot, translucentFamily)
          const first = quads[0] + quads[3]
          for (let i = first; i < first + count / 6; i++) {
            const material = vertices[i * 4 * stride + 3] >> 24
            const allowed = family(material)
            if (!(allowed & slot)) assert.fail('incompatible surface program for ' + material)
            if (pass === 0) {
              // A page break can split a draw, but only an incompatible
              // material can end an opaque run and change its program.
              if (slot !== runSlot) {
                if (runSlot) {
                  assert.equal(runSlot, choices & -choices)
                  assert.equal(choices & allowed, 0, 'ended a compatible run early')
                }
                runSlot = slot
                choices = -1
              }
              choices &= allowed
            }
          }
        }
        quads[pass] += count / 6
      }
    },
  })
  for (let circuit = 0; circuit < circuits.length; circuit++) {
    const w = createGame(145, { circuit, laps: 3, power: 2, racers: maxRacers, intensity: 'strong' }, [{}, {}])
    const { track, players } = w
    for (const split of [false, true]) {
      const sections = split ? [...track.forks, ...track.voyages] : track.weather
      const { start, end } = sections[circuit % sections.length]
      const d = Math.round((start + end) / 2)
      w.tick = 151 + d
      // A tight pack keeps the full-detail opponents, shields, engines
      // and secondary geometry in the same upload.
      for (const p of players) {
        p.d = d + Math.floor(p.id / 3) * 4
        const branch = junction(track, p.d)
        Object.assign(p, {
          v: 86, shield: 120, stun: 10, boost: 14,
          route: branch ? branch.kind || express : 0, deploy: branch?.kind ? 1 : 0,
        })
      }
      const horizontal = split && circuit % 2 === 1
      const width = split ? horizontal ? 1024 : 640 : 1280
      // Trigger compact mode through the actual frame budget.
      for (let i = 0; i < (split ? 3 : 1); i++) {
        now += 500
        gpu.frame(canvas.width, canvas.height, track, split ? 0 : 2)
      }
      for (let seat = 0; seat <= Number(split); seat++) {
        quads.fill(0)
        triangles.fill(0)
        parts.fill(0)
        faces = runSlot = 0
        reflected = false
        const p = players[seat], camera = cameraFor(track, p)
        orbit = Boolean(seat)
        if (seat) camera.chase = { mix: rigs[2], field: 1.2, x: 1.22, y: .1 }
        cleared.length = 0
        gpu.view(seat, split, horizontal, w, p, width, camera)
        // D24 depth matched with EQUAL against the original panorama.
        const scene = cleared.pop()
        assert.equal(Math.round(scene * 0xffffff), orbit ? 0xffffff : 16_776_265)
        assert.deepEqual(cleared, reflected ? [1, 1] : [1])
        assert.equal(clearDepth, 1)
        assert.equal(runSlot, choices & -choices)
        assert.ok(quads[0] > quads[1] && quads[1] > 0 && quads[3] > 0)
        assert.equal(quads[0] + quads[3], faces)
        assert.equal(quads[2], reflected ? quads[1] : 0)
        if (!split) assert.equal(parts[0], maxRacers * 2)
        assert.ok(parts[0] >= 2 && triangles[0] >= triangles[1] && triangles[1] > 0)
        assert.equal(parts[1], parts[0])
        assert.equal(parts[2], reflected ? parts[1] : 0)
        assert.equal(triangles[2], reflected ? triangles[1] : 0)
      }
    }
  }
})

test('surfaces keep their packed bytes and alpha order through repeated growth and reuse', async t => {
  let size = 0
  const point = [0, 0, 1]
  const marker = [1234567, 0, 1, 1]
  const vehicle = ({ quad }) => {
    for (let i = 0; i < size; i++) quad(point, point, point, point, i, i % 2 ? -9 : -5, marker)
  }
  const { gl, gpu, canvas, dispose } = await renderTarget({}, performance, vehicle)
  t.after(dispose)
  const w = createGame(145, { circuit: 2 }, [{}])
  w.players.length = 1
  const [p] = w.players
  let capacity, previous
  gl.bufferSubData = (_, offset, data, start, count) => {
    capacity = data.length / (4 * stride)
    assert.ok(count <= data.length)
    if (!size) return
    const vertices = new Float32Array(data.buffer)
    let seen = 0
    for (let i = start; i < start + count; i += 4 * stride) {
      if (vertices[i + 4] !== marker[0]) continue
      const alpha = seen >= size / 2
      const id = alpha ? 2 * (size - seen) - 1 : 2 * seen
      assert.equal(data[i + 3], ink(alpha ? -9 : -5, id))
      seen++
    }
    assert.equal(seen, size)
    if (previous) assert.equal(data, previous, 'reuse the larger stream for the next view')
    previous = data
  }
  function render() {
    gpu.frame(canvas.width, canvas.height, w.track, 2)
    gpu.view(0, false, false, w, p, 1280, cameraFor(w.track, p))
  }
  render()
  size = 2 * capacity
  render()
  assert.ok(capacity > size)
  size = 64
  render()
})

test('successive glows retain independent cropped UVs and rotated corners in the blended stream', async t => {
  const center = [1.15, -2.73, 6], color = 0x24c81d
  const lights = [[.12, 0], [.7, -.49], [.36, 1.28, [.1, .2, .8, .9]], [.0079, 0]]
  const vehicle = ({ billboard }) => {
    lights.forEach(([alpha, angle, uv], i) => billboard(center, 3, 5, uv, color + i, alpha, -9, angle))
  }
  const { gl, gpu, dispose } = await renderTarget({}, performance, vehicle)
  t.after(dispose)
  const seen = []
  gl.bufferSubData = (_, offset, data, start, count) => {
    const values = new Float32Array(data.buffer)
    for (let i = start; i < start + count; i += 4 * stride) {
      const index = data[i + 3] - ink(-9, color)
      if (!lights[index]) continue
      seen.push(index)
      const [alpha, angle, crop] = lights[index]
      const radius = crop ? 1 : 1 - Math.sqrt(.0079 / alpha)
      const edge = (1 - radius) / 2
      const uv = crop ?? [edge, edge, 1 - edge, 1 - edge]
      for (const [j, [u, v]] of [[0, 1], [1, 1], [1, 0], [0, 0]].entries()) {
        const k = i + stride * j
        const x = (u - .5) * 3 * radius, y = (v - .5) * 5 * radius
        assert.equal(data[k + 3], ink(-9, color + index))
        assert.deepEqual([...values.subarray(k, k + 3)], [
          center[0] + x * Math.cos(angle) - y * Math.sin(angle),
          center[1] + x * Math.sin(angle) + y * Math.cos(angle), center[2],
        ].map(Math.fround))
        assert.deepEqual([...values.subarray(k + 4, k + stride)],
          [uv[2 * u], uv[3 - 2 * v], alpha, u, v, 0].map(Math.fround))
      }
    }
  }
  const w = createGame(516, { circuit: 0 }, [{}])
  w.players.length = 1
  const [p] = w.players
  gpu.frame(3840, 2160, w.track, 2)
  gpu.view(0, false, false, w, p, 1280, cameraFor(w.track, p))
  assert.deepEqual(seen, [2, 1, 0])
})

test('blended quads retain continuous opacity through a fall and a partial fade', async t => {
  const point = [0, 0, 1], marker = [1234567, 0, 1, 1]
  // A solid panel, two shared materials and a glow near the emission cutoff.
  const samples = [[-1, 1], [-1, .64], [-4, 1], [-9, .00701]]
  const vehicle = ({ quad }) => {
    for (const [material, alpha] of samples)
      quad(point, point, point, point, 0, material, marker, alpha)
  }
  const { gl, gpu, dispose } = await renderTarget({}, performance, vehicle)
  t.after(dispose)
  const w = createGame(516, { circuit: 0, racers: 1 }, [{}])
  w.players.length = 1
  const [p] = w.players
  p.coastAlpha = .00401
  const seen = []
  gl.bufferSubData = (_, offset, data, start, count) => {
    const v = new Float32Array(data.buffer)
    for (let i = start; i < start + count; i += 4 * stride)
      if (v[i + 4] === marker[0]) seen.push([data[i + 3] >> 24, v[i + 6]])
  }
  for (const rescue of [0, rescueTicks]) {
    p.rescue = rescue
    seen.length = 0
    gpu.frame(3840, 2160, w.track, 2)
    gpu.view(0, false, false, w, p, 1280, cameraFor(w.track, p))
    // Only the solid panel can request screen-door coverage. The falling
    // flag lies beyond the vertex shader's threshold even on the faint glow.
    const expected = [samples[0], ...samples.slice(1).reverse()].map(([material, alpha], index) => {
      const scale = (rescue ? fallScale : 1) * (index ? 1 : -1)
      const raw = Math.fround(alpha * p.coastAlpha * scale)
      if (rescue) assert.ok(Math.abs(raw) > 256)
      return [material, raw]
    })
    assert.deepEqual(seen, expected)
  }
})
