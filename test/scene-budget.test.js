import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseModule, walk } from '../scripts/javascript.js'
import { projectFiles } from '../scripts/project-files.js'
import { renderTarget } from './render-target.js'
import { panelMap } from './panel-map.js'
import { cameraFor, rigs } from '../public/camera.js'
import { express, junction, rescueTicks } from '../public/branches.js'
import { createGame } from '../public/game.js'
import { circuits, maxRacers } from '../public/track.js'
import { skyCover } from '../public/gpu.js'
import { fallScale, ink, stride, surfaceStream } from '../public/stream.js'
import { family, materials, shoreFade, translucentFamily } from '../public/shaders.js'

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

test('sky cover stops before any cutout, fade, uncertain shoreline or earlier backdrop', () => {
  const count = 128, stream = surfaceStream(count * 4)
  const lens = [1, 2, .2, .125]
  const end = () => skyCover(stream, 12, 6 * count, lens) / 6
  // Both shores fade outside the view. Test the affine bound where the
  // rolled frame clips the face, including a single unsafe far corner.
  function face(index, material, z = 12, alpha = 1, offset = 0) {
    for (let i = 0; i < 4; i++) {
      const u = i === 0 || i === 3 ? -86 : 86, y = -4
      const x = u + lens[3] * y + (i === 3 ? offset : 0)
      stream.point((index * 4 + i) * stride, [x, y, z], ink(material, 0xffffff), u, 0, alpha, [0, 0, 1])
    }
  }
  face(0, -3, 494)
  face(1, -47, 90, .5)
  for (let i = 2; i < count; i++) face(i, i % 12)
  assert.equal(end(), count)
  for (let m = -128; m < 128; m++) {
    face(100, m)
    const solid = m === -1 || m === -11 || (m >= 0 && m < 12)
    assert.equal(end(), solid ? count : 100, 'material ' + m)
  }
  for (const alpha of [.999, .03, -.71, fallScale, fallScale * .5]) {
    face(100, 0, 12, alpha)
    assert.equal(end(), 100)
  }
  for (const side of [-1, 1]) {
    face(100, 3, 12, 1, side * (shoreFade - 13))
    assert.equal(end(), count)
    face(100, 3, 12, 1, side * (shoreFade - 12.99))
    assert.equal(end(), 100)
  }
  face(100, 0, 47)
  assert.equal(end(), 100)
  face(100, 0, 46)
  assert.equal(end(), count)
  face(1, -47, 13)
  assert.equal(end(), 0)
  face(1, -47, 90)
  face(66, 12)
  assert.equal(end(), 0)
  face(66, 0)
  face(67, 12)
  assert.equal(end(), 67)
  assert.equal(skyCover(stream, 12, 12, lens), 0)
})

test('only a completed, stable opacity test enables cover on that context', async t => {
  const w = createGame(12345, { circuit: 5, racers: 1 }, [{}])
  const [p] = w.players
  Object.assign(p, { d: 90, v: 73 })
  // The final alpha cutoff in the ground program also applies to plain
  // surfaces. Earlier cutoffs are specific to textured cutouts.
  const [, alpha] = [...materials[0][1].matchAll(/if\s*\(c\.a\s*<\s*([.\d]+)\)\s*discard;/g)].at(-1)
  const cutoff = new Int32Array(Float32Array.of(Number(alpha)).buffer)[0]
  let first, draws
  for (const mode of ['stable', 'missing', 'late', 'rounded', 'stale', 'lost', 'failed', 'interrupted']) {
    const query = {}, calls = []
    let fences = 0, active = false, upload, range, submitted = 0
    const hooks = {
      ANY_SAMPLES_PASSED: 7, QUERY_RESULT_AVAILABLE: 8, QUERY_RESULT: 9, WAIT_FAILED: 10,
      readPixels: () => assert.fail('no pixel readback'),
      finish: () => assert.fail('no blocking wait'),
      createQuery: () => mode === 'missing' ? null : query,
      beginQuery(target, handle) {
        assert.equal(target, this.ANY_SAMPLES_PASSED)
        assert.equal(handle, query)
        assert.equal(fences, 0)
        active = true
        calls.push('begin')
      },
      bufferSubData(_, offset, data, start, count) {
        upload = data
        range = [offset, start, count]
      },
      drawElements(_, count, type, offset) {
        submitted++
        if (!active) return
        assert.equal(count, 6)
        assert.equal(offset, 6 * Uint16Array.BYTES_PER_ELEMENT)
        assert.deepEqual(range, [0, 0, 8 * stride])
        for (let i = 4 * stride; i < 8 * stride; i += stride) {
          assert.equal(upload[i + 3] >> 24, -11)
          assert.equal(upload[i + 6], cutoff - 1)
        }
        assert.notEqual(upload[4 * stride + 2], upload[6 * stride + 2])
        calls.push('draw')
        if (mode === 'interrupted') throw Error('draw interrupted')
      },
      endQuery(target) {
        assert.equal(target, this.ANY_SAMPLES_PASSED)
        active = false
        calls.push('end')
      },
      clientWaitSync(_, flags, timeout) {
        assert.equal(flags, 0)
        assert.equal(timeout, 0)
        assert.ok(!active)
        return mode === 'failed' ? this.WAIT_FAILED : 1
      },
      deleteSync() { fences++ },
      isContextLost: () => mode === 'lost' && fences === materials.length,
      getQueryParameter(handle, name) {
        assert.equal(handle, query)
        assert.equal(fences, materials.length)
        if (name === this.QUERY_RESULT_AVAILABLE) {
          calls.push('ready')
          return mode !== 'late'
        }
        assert.equal(name, this.QUERY_RESULT)
        calls.push('result')
        return mode === 'stale' ? null : Number(mode === 'rounded')
      },
      deleteQuery(handle) {
        assert.equal(handle, query)
        assert.ok(!active)
        calls.push('delete')
      },
    }
    const start = () => renderTarget(hooks, performance, () => {})
    const measured = ['begin', 'draw', 'end']
    if (mode === 'interrupted' || mode === 'failed') {
      await assert.rejects(start(), mode === 'failed' ? /Lost graphics context/ : /draw interrupted/)
      assert.equal(fences, Number(mode === 'failed'))
      assert.deepEqual(calls, [...measured, 'delete'])
      continue
    }
    const { gpu, gl, canvas, dispose } = await start()
    try {
      draws ??= submitted
      assert.equal(submitted, draws, 'the probe uses an existing draw')
      assert.equal(fences, materials.length)
      if (mode !== 'lost') measured.push('ready')
      if (mode !== 'lost' && mode !== 'late') measured.push('result')
      assert.deepEqual(calls, mode === 'missing' ? [] : [...measured, 'delete'])
      gl.getQueryParameter = gl.createQuery = () => assert.fail('no race query')
      function render(width, chase) {
        canvas.width = width
        canvas.height = 300
        let covered = false
        gl.depthRange = (_, high) => { if (high < 1) covered = true }
        if (!gpu.frame(width, 300, w.track, 2)) return false
        gpu.view(0, false, false, w, p, width * 720 / 300, { ...cameraFor(w.track, p), chase })
        return covered
      }
      assert.equal(render(650), mode === 'stable', mode)
      if (mode === 'stable') {
        assert.equal(render(648), false)
        assert.equal(render(650, { mix: rigs[0], field: 1, x: .000001 }), false)
        assert.equal(render(650, { mix: rigs[0], field: 1, y: .25 }), false)
        first = render
        t.after(dispose)
      }
    } finally {
      if (mode !== 'stable' || !first) dispose()
    }
  }
  assert.equal(first(650), true, 'another context cannot change this decision')
})

test('crowded views on each course submit every surface and racer through the active passes', async t => {
  let now = 0, program = 0
  const { gpu, gl, canvas, dispose } = await renderTarget({
    createProgram: () => 1 << program++,
    QUERY_RESULT_AVAILABLE: 8, QUERY_RESULT: 9,
    getQueryParameter(_, name) { return name === this.QUERY_RESULT_AVAILABLE },
  }, { now: () => now })
  t.after(dispose)
  let pass, actor, reflected, faces, vertices, slot, runSlot, choices, blended, orbit, depth, clearDepth = 1
  const cleared = [], ranges = []
  let testing = false, writes = true, covered, nearViews = 0
  const quads = Array(4), triangles = Array(3), parts = Array(3)
  const panels = panelMap()
  Object.assign(gl, {
    vertexAttribPointer: panels.vertexAttribPointer,
    bindVertexArray: panels.bindVertexArray,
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
    depthRange(near, far) {
      assert.equal(near, 0)
      assert.equal(far, testing ? 1 : .999)
      testing = !testing
      if (testing) {
        assert.ok(!covered && !orbit)
        covered = true
        nearViews++
      }
    },
    depthMask(write) { writes = write; pass = write || testing ? 0 : 3 },
    bufferSubData(_, offset, data, start, count) {
      assert.ok(count > 0 && count <= data.length)
      if (data instanceof Uint16Array) {
        assert.ok(faces > 0)
        assert.equal(offset, start * 2)
        panels.load(data, start, count)
        return
      }
      assert.equal(offset + start, 0)
      assert.equal(faces, 0, 'upload the scene once per seat')
      panels.reset()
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
    drawElements(_, count, kind, offset) {
      panels.draw(count, offset)
      if (actor) {
        assert.equal(depth, true)
        assert.equal(blended, false)
        triangles[pass] += count / 3
        parts[pass]++
        actor = false
      } else {
        const sky = !pass && slot === family(-3) && !orbit
        assert.ok(count > 0)
        assert.equal(blended, pass === 3 || pass === 0 && !sky)
        assert.equal(depth, !sky || testing)
        assert.equal(writes, pass !== 3 && !testing)
        if (sky) assert.equal(count, 6)
        if (pass === 0 || pass === 3) ranges.push({ pass, slot, count, offset })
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
        cleared.length = ranges.length = 0
        covered = false
        gpu.view(seat, split, horizontal, w, p, width, camera)
        faces += panels.saved
        assert.equal(testing, false)
        assert.equal(writes, true)
        if (split) assert.equal(covered, false, 'retain the simple pass on small seats')
        if (covered) {
          // Reinsert only the near draw at its original stream position.
          // Its first face must also be the first shadow caster index.
          const front = ranges.shift()
          assert.equal(front.slot, family(0))
          const start = quads[0] - quads[1]
          let at = 0, next = 0
          while (next < start) next += ranges[at++].count / 6
          assert.equal(next, start)
          ranges.splice(at, 0, front)
        }
        // Every lit face appears exactly once, including the reversed
        // tail and draws crossing the unsigned-short index page boundary.
        let first = 0
        for (const { pass, slot, count, offset } of ranges) {
          assert.equal(offset, panels.offset(first))
          if (pass === 3) assert.equal(slot, translucentFamily)
          for (let i = first; i < first + count / 6; i++) {
            const material = vertices[panels.vertex(i) * stride + 3] >> 24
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
          first += count / 6
        }
        assert.equal(first, faces)
        // D24 depth matched with EQUAL against the original panorama.
        const scene = cleared.pop()
        assert.equal(Math.round(scene * 0xffffff), orbit ? 0xffffff : 16_776_265)
        assert.deepEqual(cleared, reflected ? [1, 1] : [1])
        assert.equal(clearDepth, 1)
        assert.equal(runSlot, choices & -choices)
        assert.ok(quads[0] > quads[1] && quads[1] > 0 && quads[3] > 0)
        assert.equal(quads[0] + quads[3], faces)
        assert.equal(quads[2], reflected ? quads[1] : 0)
        // The full view fits the entire pack. Narrow seats may clip
        // either lens independently, but the light retains every caster.
        if (!split) {
          assert.equal(parts[0], maxRacers * 2)
          assert.equal(parts[1], parts[0])
          assert.equal(parts[2], reflected ? parts[1] : 0)
        }
        assert.ok(parts[0] >= 2 && parts[0] <= parts[1])
        if (reflected) assert.ok(parts[2] >= 2 && parts[2] <= parts[1])
        else assert.equal(parts[2], 0)
        assert.ok(triangles[0] > 0 && triangles[1] > 0)
        if (parts[0] === parts[1]) assert.ok(triangles[0] >= triangles[1])
        if (parts[2] === parts[1]) assert.equal(triangles[2], triangles[1])
        else assert.ok(triangles[2] < triangles[1])
      }
    }
  }
  assert.ok(nearViews > 0)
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
