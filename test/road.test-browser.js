import assert from 'node:assert/strict'
import { frenchPage, observeSession, parseShard } from './page-session.js'
import { checkLighting } from './lighting-browser.js'
import { checkPavement } from './world-material.js'
import { browserSession } from '../scripts/browser-session.js'

function parseArgs(args) {
  let shard
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--shard' || arg.startsWith('--shard=')) {
      if (shard) throw Error('Only one --shard is allowed')
      const value = arg === '--shard' ? args[++i] : arg.slice(8)
      if (!value) throw Error('--shard requires <index>/<total>')
      shard = parseShard(value)
    } else throw Error('Unknown road test argument: ' + arg)
  }
  return { shard }
}
const { shard } = parseArgs(process.argv.slice(2))
// Fixed GPU checks run once across shards; unsharded runs cover all of them.
const firstShard = !shard || shard.index === 1
const lastShard = !shard || shard.index === shard.total

// Replace just the ground program's reflected radiance. Changing the colour
// must affect actual rain, ice and water, but leave the dry carriageway alone.
const { browser, url, close } = await browserSession()
try {
  const p = await frenchPage(browser, { viewport: { width: 320, height: 180 } })
  await observeSession(p)
  await p.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const locate = gl.getUniformLocation, set = gl.uniform1i
    const mirror = new WeakSet()
    window.probe = { passes: 0 }
    gl.getUniformLocation = function (program, name) {
      const loc = locate.call(this, program, name)
      if (loc && name === 'bounce' && this.canvas.id === 'world') probe.program = program
      if (loc && name === 'joints[0]' && !this.canvas.id) probe.studio = this
      if (loc && name === 'mirrorView') mirror.add(loc)
      return loc
    }
    gl.uniform1i = function (loc, value) {
      if (mirror.has(loc) && value) {
        probe.passes++
        if (probe.capture) {
          probe.buffer = this.getParameter(this.FRAMEBUFFER_BINDING)
          probe.bounds = this.getParameter(this.VIEWPORT)
        }
      }
      return set.call(this, loc, value)
    }
  })
  await p.goto(url)
  await p.waitForFunction(() => !!window.game)
  if (firstShard) {
    // Check every colour byte twice, with normal and falling coverages.
    // The axis and UV carry the expected exact Float32 colour and opacity.
    const mismatch = await p.evaluate(async () => {
      const { bindSurface, ink, stride, surfaceStream, fallScale } = await import('/stream.js')
      const { vertex } = await import('/shaders.js')
      const { link } = await import('/programs.js')
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 1
      const gl = canvas.getContext('webgl2', { antialias: false })
      const [loc] = await link(gl, [[vertex, `#version 300 es
precision highp float;
in vec2 uv;
in vec4 paint;
in vec3 normal;
flat in int material;
out vec4 pixel;
void main(){
  bool ok=all(equal(paint.rgb,normal)) && float(material)==uv.x && paint.a==uv.y;
  pixel=vec4(float(ok),0.,0.,1.);
}`]])
      gl.uniform4fv(loc('lens'), [1, 1, 0, 0])
      const { data, point } = surfaceStream(3 * canvas.width)
      for (let i = 0; i < canvas.width; i++) {
        const r = i & 255, g = 255 - r, b = (113 * i) & 255
        const m = r - 128, alpha = m / 137
        const stamp = ink(m, (r << 16) | (g << 8) | b)
        const x = (2 * i + 1) / canvas.width - 1
        for (let j = -1; j <= 1; j++)
          point((3 * i + j + 1) * stride, [x + j / canvas.width, j ? -1 : 1, 1],
            stamp, m, alpha, i < 256 ? alpha : alpha * fallScale, [r / 255, g / 255, b / 255])
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      bindSurface(gl)
      gl.drawArrays(gl.TRIANGLES, 0, canvas.width * 3)
      const pixels = new Uint8Array(canvas.width * 4)
      gl.readPixels(0, 0, canvas.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      if (gl.getError()) throw Error('WebGL vertex readback failed')
      return pixels.findIndex((channel, i) => i % 4 === 0 && channel !== 255)
    })
    assert.equal(mismatch, -1, 'Surface vertex mismatch at sample ' + mismatch / 4)

    await checkLighting(p)
    await checkPavement(p)
  }
  const samples = await p.evaluate(async (shard) => {
    const { render, loadScene } = game().graphics
    const { createGame } = await import('/game.js')
    const { circuits, biomeFor } = await import('/track.js')
    const { edgeProfile } = await import('/environment.js')
    const { glacier, rescueTicks, reformTick } = await import('/branches.js')
    const { frozenLane, glacierTerrain } = await import('/glacier.js')
    const { rain, sandstorm, fog, blizzard, frost, fire } = await import('/weather.js')
    await loadScene()
    const overlay = document.querySelector('#race')
    overlay.width = innerWidth
    overlay.height = innerHeight
    overlay.hidden = false
    document.querySelector('#home').hidden = true
    const gl = document.querySelector('#world').getContext('webgl2')
    const slot = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) - 1
    gl.useProgram(probe.program)
    for (const name of ['bounce', 'skies', 'vistas'])
      gl.uniform1i(gl.getUniformLocation(probe.program, name), slot)
    gl.activeTexture(gl.TEXTURE0 + slot)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    // Keep the camera and render budget identical across the two exposures.
    let now = 10000
    performance.now = () => now
    const { shadowEdge } = await import('/lighting.js')
    const viewport = gl.viewport
    let compact
    gl.viewport = function (x, y, width, height) {
      if (width === height) compact = width === shadowEdge / 2
      return viewport.call(this, x, y, width, height)
    }
    const samples = []
    let sampleIndex = 0
    function check(circuit, name, wet, mirror, type = 0, { patch, tunnel, frozen, rescue = 0, slow = false } = {}) {
      const index = sampleIndex++
      if (shard && index % shard.total !== shard.index - 1) return
      const w = createGame(345634 + circuit, { circuit, laps: 3 }, [{}])
      w.tick = 541
      Object.assign(w.players[0], { d: 90, x: 0, v: rescue ? 0 : 65, rescue })
      // A distant glacier or canal can request a reflection pass even
      // when the sampled pavement is dry. Isolate the surface under test.
      const voyages = []
      if (frozen) {
        // A three-lap race visits the glacier regardless of route order.
        const f = w.track.voyages.find(v => v.kind === glacier)
        const d = f.start + 86
        const { center: x } = frozenLane(f, d)
        voyages.push(f)
        Object.assign(w.players[0], { d, x, route: glacier, terrain: glacierTerrain(f, d, x) })
      }
      Object.assign(w.track, {
        objects: [], gaps: [], perils: [], rings: [], forks: [], voyages,
        zones: patch ? [{ d: 54, end: 150, side: 1 }] : [],
        tunnels: tunnel ? [{ start: 30, end: 180, variant: 0 }] : [],
        weather: type ? [{ type, start: 0, end: 240, power: 1, side: 1, phase: 2 }] : [],
      })
      // Two slow intervals reach the small adaptive budget after
      // discarding the worst frame. Keep the same course for all samples.
      if (slow) {
        for (let i = 0; i < 2; i++) {
          render(w, [0], {}, false)
          now += 500
        }
      }
      const frame = (r, g) => {
        compact = undefined
        probe.passes = 0
        gl.activeTexture(gl.TEXTURE0 + slot)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
          new Uint8Array([r, g, 35, 255]))
        render(w, [0], {}, false)
        if (compact !== slow) throw Error(name + ' used the wrong scene budget')
        // Fixed road window in front of the camera, excluding the guardrails.
        const pixels = new Uint8Array(192 * 48 * 4)
        gl.readPixels(112, 16, 192, 48, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        if (gl.getError() || !gl.canvas.isConnected || gl.isContextLost())
          throw Error('WebGL road readback failed')
        return pixels
      }
      const a = frame(164, 18), b = frame(18, 164)
      let changed = 0
      for (let i = 0; i < a.length; i += 4)
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 12) changed++
      samples.push({ circuit: circuits[circuit], name, wet, mirror, passes: probe.passes, changed })
    }
    for (const circuit of circuits.keys()) {
      const biome = biomeFor(circuit)
      const sea = edgeProfile(circuit).floor === 3
      const liquid = ![1, 4].includes(biome)
      check(circuit, 'dry', false, sea)
      check(circuit, 'terrain patch', liquid, liquid, 0, { patch: true })
      check(circuit, 'glacier', true, true, 0, { frozen: true })
    }
    check(0, 'rain', true, true, rain)
    check(2, 'rain', true, true, rain)
    // The wet road keeps reflecting the world even while the driver
    // fades completely out. Check the descent, reform and landing.
    for (const rescue of [rescueTicks - 6, reformTick, reformTick - 10, 1])
      check(2, 'recovery ' + rescue, true, true, rain, { rescue })
    check(2, 'compact recovery', true, true, rain, { rescue: reformTick, slow: true })
    check(2, 'compact dry', false, false, 0, { slow: true })
    check(2, 'frost', true, true, frost)
    check(2, 'fog', false, false, fog)
    check(1, 'sandstorm', false, false, sandstorm)
    check(3, 'snow', false, true, blizzard)
    check(4, 'fire', false, false, fire)
    check(0, 'sheltered rain', false, true, rain, { tunnel: true })
    return samples
  }, shard ?? null)
  if (lastShard) {
    // With the camera and race clock fixed, a fully submerged kart must
    // leave exactly the same mirror as a kart that has faded out entirely.
    const submerged = await p.evaluate(async () => {
      const { render } = game().graphics
      const { createGame } = await import('/game.js')
      const { rescueTicks, reformTick } = await import('/branches.js')
      const { rain } = await import('/weather.js')
      const gl = document.querySelector('#world').getContext('webgl2')
      const w = createGame(1234, { circuit: 2, laps: 5 }, [{ skin: 5, car: 2 }])
      w.players.length = 1
      w.tick = 442
      w.track.weather = [{ type: rain, start: 0, end: 360, side: 1, phase: 0, power: 1 }]
      Object.assign(w.players[0], { x: 0, d: 112, v: 0 })
      probe.capture = true
      function mirror(rescue) {
        w.players[0].rescue = rescue
        probe.buffer = null
        render(w, [0], {}, false)
        if (!probe.buffer) throw Error('Missing recovery mirror')
        const [x, y, width, height] = probe.bounds
        const pixels = new Uint8Array(width * height * 4)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, probe.buffer)
        gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
        if (gl.getError()) throw Error('Recovery mirror readback failed')
        return pixels
      }
      const reference = mirror(reformTick)
      const difference = rescue => mirror(rescue).reduce((sum, value, i) => sum + (value !== reference[i]), 0)
      const result = [difference(rescueTicks), difference(reformTick + 13), difference(1)]
      probe.capture = false
      return result
    })
    console.log('Mirror differences in the fall, below ground and on return', submerged)
    assert.ok(submerged[0] > 100 && submerged[2] > 100, 'visible karts must reflect')
    assert.equal(submerged[1], 0, 'submerged kart must clear the mirror')
    await p.evaluate(() => {
      // Limit the studio after badges are ready. A close-up that the GPU
      // cannot fit must still render in full on this same draw.
      const { studio } = game()
      const gl = probe.studio
      const side = studio.headshot(0).width
      if (!gl || gl.drawingBufferWidth !== side || gl.drawingBufferHeight !== side)
        throw Error('Studio allocated a full close-up for badges')
      Object.defineProperty(gl, 'drawingBufferWidth', { value: side })
      const hero = document.createElement('canvas')
      hero.dataset.driver = '0'
      hero.style.width = side * 2 + 'px'
      document.body.append(hero)
      const ctx = hero.getContext('2d')
      const put = ctx.putImageData
      let repainted = false
      ctx.putImageData = function (...args) {
        repainted = true
        return put.apply(this, args)
      }
      studio.stageActors(1000)
      if (!repainted || hero.width <= side || hero.width !== hero.height)
        throw Error('Clamped studio did not switch to raster')
      hero.remove()
    })
  }
  console.table(samples)
  for (const { circuit, name, wet, mirror, passes, changed } of samples) {
    assert.equal(passes, +mirror, circuit + ' ' + name + ' mirror pass')
    assert.ok(wet ? changed > 250 : changed < 10, circuit + ' ' + name + ' reflected pixels ' + changed)
  }
  if (lastShard) {
    // Make both scene allocations fail so the older attachments still
    // form a complete framebuffer. No seat may keep that stale image.
    const fallback = await p.evaluate(async () => {
      const { createGame } = await import('/game.js')
      const { render, interruptScene } = game().graphics
      const gl = document.querySelector('#world').getContext('webgl2')
      const hud = document.querySelector('#race')
      const ctx = hud.getContext('2d')
      const allocate = gl.texImage2D
      const maximum = gl.getParameter(gl.MAX_TEXTURE_SIZE)
      let rejected = 0
      hud.width = 624
      hud.height = 224
      gl.texImage2D = function (...args) {
        if (args[3] === hud.width / 2 && args[4] === hud.height) {
          args[3] = maximum + 1
          rejected++
        }
        return allocate.apply(this, args)
      }
      const world = createGame(147, { circuit: 0 }, [{}, {}])
      world.tick = 125
      interruptScene()
      render(world, [0, 1], {}, false)
      const alpha = [36, 475].map(x => ctx.getImageData(x, 4, 1, 1).data[3])
      return { rejected, removed: !gl.canvas.isConnected, alpha }
    })
    assert.deepEqual(fallback, { rejected: 2, removed: true, alpha: [255, 255] })
  }
} finally {
  await close()
}
