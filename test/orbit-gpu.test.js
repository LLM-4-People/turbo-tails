import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraFor, chaseFrame, projector, rigs } from '../public/camera.js'
import { flash, weatherScene, weatherLayers, stormBackdrop } from '../public/atmosphere.js'
import { reactions } from '../public/festival.js'
import { glacierBackdrop } from '../public/blizzard.js'
import { family, materials, panoramaOverlap } from '../public/shaders.js'
import { diveBackdrop, diveFog } from '../public/submerge.js'
import { tunnelMaterial } from '../public/tunnels.js'
import { forkSurvey } from '../public/divide.js'
import { tunnelAt } from '../public/exposure.js'
import { vistaMaterial, outcropMaterial } from '../public/vista.js'
import { createGame } from '../public/game.js'
import { vertexStride, jointOf, meshIndices } from '../public/sculpt.js'
import { createStudio } from '../public/studio.js'
import { players } from '../public/driver3d.js'
import { createRenderer, panoramaPanels, sceneCoverage, skyFrame, sunView } from '../public/gpu.js'
import { visibility } from '../public/environment.js'
import { bodyFrame, seatFrame, transform } from '../public/joints.js'
import { cars, sight } from '../public/track.js'
import { createVehicle, rescueVisibility, trim } from '../public/vehicle.js'
import { reformTick, rescueTicks } from '../public/branches.js'
import { fallScale, ink, stride } from '../public/stream.js'
import { frontAt, rain } from '../public/weather.js'

const same = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)

test('panorama, weather and underwater effects compile only in the programs that draw them', () => {
  const using = helper => materials.reduce(
    (mask, [, fragment], i) => fragment.includes(helper) ? mask | (1 << i) : mask, 0)
  const sky = family(-3)
  assert.ok(sky && !(sky & (sky - 1)))
  for (const helper of [vistaMaterial, stormBackdrop, glacierBackdrop, diveBackdrop]) {
    assert.equal(using(helper), sky)
  }
  assert.equal(using(diveFog), ((1 << materials.length) - 1) ^ sky)
  assert.equal(using(weatherLayers), family(-21))
  assert.equal(using(outcropMaterial), family(-47))
  assert.equal(using(tunnelMaterial), family(-26))
  assert.ok(family(-26) & family(-27) & family(-34))
  assert.equal(sky & (family(-47) | family(-26) | family(0)), 0)
})

test('a tunnel ahead of a merge never lights the end of the longer deck', () => {
  const { seed, track } = createGame(12345, { circuit: 5, laps: 3 }, [{}])
  const [fork] = track.forks
  const tunnel = tunnelAt(track, fork.end - 6, sight)
  const [, detour] = forkSurvey(track, seed, fork, fork.end).arms
  // The camera already sees the portal. The paint has travelled 66 m
  // farther and would put the open pavement under the roof.
  assert.ok(tunnel)
  assert.equal(tunnelAt(track, detour.mark), tunnel)
  assert.equal(tunnelAt(track, detour.insideWeather[1]), null)
  const [, fragment] = materials[Math.log2(family(detour.material))]
  assert.ok(fragment.includes('vec2 coursePos=uv;'))
  assert.ok(fragment.includes('if(normal.z<0.)coursePos=normal.xy;'))
  assert.ok(fragment.includes('float at=road?coursePos.y:'))
  assert.ok(fragment.includes('portalLight(c.rgb,coursePos,m==-11)'))
})

test('both sides of a full turn join the same sky, including at split-screen widths', () => {
  for (const width of [310, 640, 1280, 2560]) {
    for (const turn of [-6000, 0, 6000]) {
      const crop = skyFrame(width, 249, 0, 0, turn)
      const panels = (yaw) => {
        const strips = []
        panoramaPanels(crop, yaw, (...args) => strips.push(args))
        return strips
      }
      const [neutral] = panels(0)
      assert.equal(neutral[4], false)
      same((neutral[2] + neutral[3]) / 2, .5 + crop.offset)
      for (let n = -24; n <= 24; n++) {
        const strips = panels(n * Math.PI / 24)
        same(strips[0][0], -crop.edge)
        same(strips.at(-1)[1], crop.edge)
        let edge = -crop.edge
        for (const [left, right, u, v, blend] of strips) {
          assert.ok(left < right && left <= edge + 1e-6)
          assert.ok(u < v, 'an edge must not reflect the next landmark')
          assert.ok(u >= 0 && v <= 1 + 1e-6)
          assert.equal(blend, u < panoramaOverlap)
          edge = right
        }
      }
      const left = panels(-Math.PI), right = panels(Math.PI)
      assert.equal(left.length, right.length)
      for (let i = 0; i < left.length; i++)
        for (let j = 0; j < 4; j++) same(left[i][j], right[i][j])
    }
  }
})

test('the rolled sky covers every corner and keeps both blended edges out of the forward view', () => {
  for (const width of [280, 405, 640, 1280, 2560, 3840]) {
    for (const [horizon, ascent] of [[249, 0], [332, 0], [376, 0], [159, 1], [38, .5]]) {
      for (const bank of [-.13, -.065, 0, .065, .13]) {
        for (const turn of [-6000, 0, 6000]) {
          const crop = skyFrame(width, horizon, bank, ascent, turn)
          // Undo the vertex shader's bank before sampling each corner.
          for (const x of [-width / 2, width / 2]) for (const y of [0, 720]) {
            const u = (x + bank * (horizon - y)) / (1 + bank * bank)
            const v = horizon - (horizon - y - bank * x) / (1 + bank * bank)
            assert.ok(Math.abs(u) < crop.edge && v > crop.top && v < crop.bottom)
          }
          assert.ok(crop.v0 >= .013 && crop.v1 > crop.v0)
          const panels = yaw => {
            const strips = []
            panoramaPanels(crop, yaw, (...args) => strips.push(args))
            return strips
          }
          const [first] = panels(0)
          assert.equal(panels(0).length, 1)
          assert.equal(first[4], false)
          assert.ok(first[2] >= panoramaOverlap && first[3] <= 1 - panoramaOverlap)
          for (const yaw of [-1e-7, 1e-7]) {
            const strips = panels(yaw)
            assert.equal(strips.length, 1)
            first.slice(0, 4).forEach((value, i) => same(value, strips[0][i]))
          }
        }
      }
    }
  }
})

test('the sky and the sun never reverse on a sustained bend and glare fades beyond the frame', () => {
  const world = { lens: 600, sin: 0, cos: 1 }
  let offset = -Infinity, x = Infinity
  for (let turn = -4000; turn <= 4000; turn += 20) {
    const crop = skyFrame(1280, 249, 0, 0, turn)
    const [u, v, glare] = sunView(world, 1280, crop, 0, .18, 0, 1)
    assert.ok(crop.offset > offset && u < x && v > .5 && glare === 1)
    offset = crop.offset
    x = u
  }
  const crop = skyFrame(640, 332, 0, 0, 0)
  const sun = (yaw, tilt, light = 1) => sunView(
    { lens: 460, sin: Math.sin(yaw), cos: Math.cos(yaw) }, 640, crop, 0, .1, tilt, light)
  assert.equal(sun(0, 0, 0)[2], 0)
  assert.equal(sun(0, 180)[2], 0)
  assert.equal(sun(0, -660)[2], 0)
  const edge = sun(.69, 0)[2]
  assert.ok(edge > 0 && edge < 1)
  for (const yaw of [-Math.PI, -1, 1, Math.PI]) assert.equal(sun(yaw, 0)[2], 0)
  for (const yaw of [-1e-7, 1e-7]) sun(yaw, -83).forEach((v, i) => same(v, sun(0, -83)[i]))
})

test('an obstructing rail dissolves from the side while the pavement, ice and sea stay solid', () => {
  const world = { sin: 1, sideLimit: 1, radius: 6, eye: 3, plane: [-3, 0, 0] }
  const span = (depth, top, m, bottom = -3) =>
    sceneCoverage(world, [-1, bottom, depth], [1, bottom, depth], [1, top, depth], [-1, top, depth], m)
  assert.equal(span(-1, 2, -11), 0)
  assert.equal(span(3, 2, -11), 0)
  assert.equal(span(3, -2.8, -11), 1)
  assert.equal(span(3, -2, -49), 1)
  assert.equal(span(3, 0, -63), 1)
  assert.equal(span(3, 1, 0), 1)
  assert.ok(span(4.8, .5, -11) > 0 && span(4.8, .5, -11) < 1)
  assert.equal(span(6, 2, -11), 1)
  world.sin = 0
  assert.equal(span(3, 2, -11), 1)
})

test('the bonnet and the driver face the same way on every bearing', () => {
  const vehicle = createVehicle()
  const w = createGame(941, { circuit: 1 }, [{}])
  const p = w.players[0]
  Object.assign(p, { d: 48, x: 0 })
  const camera = cameraFor(w.track, p)
  for (const x of [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI]) {
    const rig = chaseFrame({ mix: rigs[0], x, field: 1 }, 1280, 620, 9, 249, 294, camera)
    const world = projector(w, p, camera, rig.lens, 1280, 0, undefined, rig)
    let body
    vehicle({ quad() {}, billboard() {}, driver(frame) { body = frame } }, world, p, true, 0)
    const shell = bodyFrame(body)
    const seat = seatFrame(body)
    for (const matrix of [shell, seat]) {
      const origin = transform(matrix, [0, 0, 0])
      const tip = transform(matrix, [0, 0, 1])
      const span = Math.hypot(tip[0] - origin[0], tip[2] - origin[2])
      same((tip[0] - origin[0]) / span, -Math.sin(x))
      same((tip[2] - origin[2]) / span, Math.cos(x))
    }
    const front = transform(shell, [1, 1.5, 2])
    const expected = body(1, 1.5, 2)
    for (let i = 0; i < 3; i++) same(front[i], expected[i])
  }
})

test('the moving shell uses one indexed rigid mesh per kart and detail level', () => {
  const { raceShell } = createStudio()
  for (const car of cars.keys()) {
    for (const detail of [0, 1, 2]) {
      const mesh = raceShell(car, detail)
      assert.equal(raceShell(car, detail), mesh)
      const vertices = mesh.vertices, indices = meshIndices(mesh)
      const count = vertices.length / vertexStride
      assert.ok(count > 0 && Number.isInteger(count) && vertices.every(Number.isFinite))
      assert.ok(indices.length > 0 && indices.length % 3 === 0 && indices.every((i) => i < count))
      for (let i = 3; i < vertices.length; i += vertexStride) assert.equal(jointOf(vertices[i]), 0)
    }
  }
})

test('the grid warms one mesh per frame and keeps the pilot and chassis equally visible', () => {
  const { raceShell } = createStudio()
  const pilot = raceShell(8, 0), coarse = raceShell(0, 0), fine = raceShell(0, 2)
  let uploads = 0, ready = false, opacity
  const faces = [], changes = []
  const noop = () => {}
  const gl = new Proxy({
    createVertexArray() { uploads++ },
    uniform1f(key, value) {
      assert.equal(key, 'opacity')
      changes.push(value)
      opacity = value
    },
    drawElements(_, count) { faces.push([count, opacity]) },
  }, { get: (target, key) => target[key] ?? noop })
  const loc = Object.assign(key => key, { use: noop })
  const draw = players(gl, loc, { model: () => pilot }, (_, detail) => ready && detail ? fine : coarse)
  const list = [{ skin: 0, car: 0 }]
  for (const expected of [1, 2, 2, 3, 3]) {
    if (expected === 3) ready = true
    draw.prepare(list, [0])
    assert.equal(uploads, expected)
  }
  const crew = [{ alpha: 1 }, { asset: fine, alpha: 1 }, { alpha: .4 }, { asset: coarse, alpha: .4 }]
  for (const pass of [1, 2, 0]) {
    faces.length = changes.length = 0
    draw(crew, pass)
    assert.deepEqual(changes, [1, .4])
    assert.deepEqual(faces, [[pilot.indexCount, 1], [fine.indexCount, 1], [pilot.indexCount, .4], [coarse.indexCount, .4]])
    assert.equal(uploads, 3)
  }
})

test('the driver and shell share coverage in every pass at the sight limit and during recovery', async () => {
  const session = new AbortController()
  const passes = [[], [], []]
  let pass, opacity, part, reflection, clipping = false
  const clipped = []
  const noop = () => {}, handle = () => ({})
  // Record the uniforms consumed by each actor draw, including the shadow
  // and reflected passes. Surface draws have no joint palette.
  const gl = new Proxy({
    MAX_TEXTURE_SIZE: 1, MAX_VIEWPORT_DIMS: 2, FRAMEBUFFER_COMPLETE: 3,
    getParameter: key => key === 1 ? 4096 : [4096, 4096],
    getProgramParameter: () => true, getUniformLocation: (_, key) => key,
    checkFramebufferStatus: () => 3, fenceSync: handle,
    get drawingBufferWidth() { return this.canvas.width },
    get drawingBufferHeight() { return this.canvas.height },
    uniform1i(key, value) {
      if (key === 'pass') pass = value
      if (key === 'falling') clipping = value
      if (key === 'reflection') reflection = value
    },
    uniform1f(key, value) { if (key === 'opacity') opacity = value },
    uniformMatrix4fv(key, _, values) {
      if (key === 'joints[0]') part = values.length === 16 ? 'shell' : 'driver'
    },
    drawElements() {
      if (part && clipping) clipped.push([pass, part])
      if (part) passes[pass].push([part, opacity])
      part = undefined
    },
  }, { get: (target, key) => target[key] ?? (key.startsWith('create') ? handle : noop) })
  const ctx = new Proxy({ getImageData: handle }, { get: (target, key) => target[key] ?? noop })
  const window = { performance, requestAnimationFrame: cb => queueMicrotask(cb) }
  const document = {
    defaultView: window,
    createElement: () => ({
      setAttribute: noop, addEventListener: noop, remove: noop,
      getContext(type) {
        if (type === '2d') return ctx
        gl.canvas = this
        return gl
      },
    }),
  }
  const canvas = { ownerDocument: document, width: 640, height: 360, before: noop }
  const image = { width: 960 }
  const art = {
    document, vehicle: createVehicle(), material: () => 0, pickup: noop, hint: noop, flag: noop,
    traffic: noop, garden: image, life: image, props: image, places: image,
  }
  const studio = createStudio({ window, signal: session.signal })
  const gpu = await createRenderer(canvas, art, Promise.resolve(), noop, studio, session.signal)
  await gpu.install(0)
  const w = createGame(1234, { circuit: 0 }, [{}, {}])
  w.players.length = 2
  const [driver, rival] = w.players
  const pair = alpha => [['driver', alpha], ['shell', alpha]]
  function render(world, expected) {
    const [p] = world.players
    reflection = false
    for (const list of passes) list.length = 0
    gpu.frame(canvas.width, canvas.height, world.track, 2)
    gpu.view(0, false, false, world, p, 1280, cameraFor(world.track, p))
    assert.ok(reflection)
    for (const list of passes) assert.deepEqual(list, expected)
  }
  for (const gap of [10, sight - 66, sight - 12, sight - 1]) {
    rival.d = driver.d + gap
    render(w, gap === sight - 1 ? pair(1) : pair(visibility(gap)).concat(pair(1)))
  }
  // The kart's trim lights the road even before the recovery beam vanishes.
  // Capture the actual soft geometry and the opacity of both mirrored meshes.
  const city = createGame(1234, { circuit: 2 }, [{ car: 1 }])
  city.players.length = 1
  city.track.weather = [{ type: rain, start: 0, end: 300, side: 1, phase: 0, power: 1 }]
  const [p] = city.players
  p.d = 112
  const light = ink(-4, trim[p.car])
  let glow, peak = 0
  gl.bufferSubData = (_, offset, data, start, count) => {
    const vertices = new Float32Array(data.buffer)
    for (let i = start; i < start + count; i += 4 * stride) {
      if (data[i + 3] === light) glow = vertices[i + 6]
      peak = Math.max(peak, Math.abs(vertices[i + 6]))
    }
  }
  render(city, pair(1))
  const full = glow
  assert.ok(full > 0)
  for (const rescue of [rescueTicks, 74, 62, reformTick, reformTick - 10, 20, 1, 0]) {
    p.rescue = rescue
    city.tick = rescueTicks - rescue
    glow = 0
    peak = 0
    clipped.length = 0
    const alpha = rescueVisibility(p)
    render(city, alpha ? pair(alpha) : [])
    const falling = rescue > reformTick
    assert.equal(peak, falling ? Math.fround(-fallScale * alpha) : 1)
    assert.deepEqual(clipped, falling ? [[2, 'driver'], [2, 'shell']] : [])
    assert.equal(clipping, false)
    same(glow, rescue > reformTick ? 0 : full * alpha)
  }
  gpu.dispose()
  session.abort()
})

test('lightning and shock flashes can be suppressed independently of rain and rings at tick zero', () => {
  const front = { start: 200, end: 460, side: 1, type: rain, phase: 8, power: 1 }
  const p = { d: 410, x: 0, fx: 'shock', stamp: 0 }
  const world = { at: (d, x, y) => [x, y, d - p.d + 8], sideLimit: 1 }
  for (const enabled of [true, false]) {
    let drops = 0, bolts = 0, rings = 0, bursts = 0
    const draw = {
      distance: () => true,
      quad(a, b, c, d, color, material) { if (material === -1) bolts++ },
      billboard(pos, width, height, uv, color, alpha, material) {
        if (material === -4 && height > width && alpha > 0) drops++
      },
    }
    weatherScene(draw, world, { players: [] }, p, 0, front, enabled ? flash(front, 0) : 0)
    reactions({ quad() { rings++ }, billboard() { bursts++ } }, world, p, 0, enabled)
    assert.ok(drops > 0 && rings > 0)
    assert.equal(bolts > 0, enabled)
    assert.equal(bursts > 0, enabled)
  }
})

test('a rear-facing camera can still see the rain after driving out of it', () => {
  const front = { start: 200, end: 460, side: 1, type: rain, phase: 2, power: 1 }
  const track = { weather: [front], length: 1800 }
  const p = { d: 472, x: 0 }
  assert.equal(frontAt(track, p.d, 168), undefined)
  assert.equal(frontAt(track, p.d, 168, 168), front)
  const world = {
    at: (d, x, y) => [x, y, 8 + p.d - d],
    orbit: true, ahead: 16, behind: 312, cos: -1, sideLimit: 1,
  }
  let drops = 0
  const draw = {
    distance: () => true, quad() {},
    billboard(position, width, height, uv, hue, alpha, material) {
      if (material === -4 && height > width && alpha > 0 && position[2] > 20) drops++
    },
  }
  weatherScene(draw, world, { players: [p] }, p, 50, front)
  assert.ok(drops > 0)
})
