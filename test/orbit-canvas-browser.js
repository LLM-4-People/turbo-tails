import assert from 'node:assert/strict'

// Compare the same simulation tick through actual drag, wheel and
// double-click events. Use the centre of each view to exclude the HUD.
export async function orbitCanvasBrowser({ page }) {
  const results = await Promise.allSettled([checkOrbit(page, true), checkOrbit(page, false)])
  const failed = results.find(result => result.status === 'rejected')
  if (failed) throw failed.reason
}

async function checkOrbit(page, canvasOnly) {
  const p = await page(false, canvasOnly)
  try {
    await p.evaluate(async (canvasOnly) => {
      const { createGraphics } = await import('/graphics.js')
      const { createGame } = await import('/game.js')
      const { rigs } = await import('/camera.js')
      const { hz, flyoverTicks } = await import('/track.js')
      const { atlasLayout } = await import('/gpu.js')
      const { createChaseView } = await import('/orbit.js')
      const { createOrbitInput } = await import('/orbit-input.js')
      const { studio, controls, graphics } = game()
      // Isolate the second renderer's reads from the application's warmup.
      await graphics.ready
      const lifetime = new AbortController()
      const { signal } = lifetime
      window.closeOrbit = () => lifetime.abort()
      const { bindOrbit, readOrbit } = createOrbitInput(controls.getBindings, signal)
      const sample = createChaseView(readOrbit)
      let cameraTick = 0
      const pose = []
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 360
      canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:auto'
      document.body.append(canvas)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      // Account for real pixel buffers. Keep the canvas reference only
      // to verify the backing store was dropped before the next region.
      const pages = new Map()
      const proto = CanvasRenderingContext2D.prototype
      const read = proto.getImageData
      let terrainBytes = 0
      proto.getImageData = function (...args) {
        const image = read.apply(this, args)
        const bytes = image.data.byteLength
        if (this.canvas.height === atlasLayout.size)
          pages.set(this.canvas, (pages.get(this.canvas) || 0) + bytes)
        if (canvasOnly && this.canvas.height === 512) terrainBytes = Math.max(terrainBytes, bytes)
        return image
      }
      signal.addEventListener('abort', () => { proto.getImageData = read }, { once: true })
      // Keep the application's controller listeners and race target intact.
      const shells = [], meshes = [], targets = new Set()
      let frame, nudge = false
      const { loadScene, render, interruptScene } = createGraphics({
        window,
        signal,
        canvas,
        studio: {
          ...studio,
          raceShell(car, detail) {
            shells.push(car)
            const shell = studio.raceShell(car, detail)
            meshes.push(shell)
            return shell
          },
          rasterFrame(target) {
            frame = studio.rasterFrame(target)
            targets.add(target)
            return frame
          },
          raster(target, mesh, ...args) {
            targets.add(target)
            return studio.raster(target, mesh, ...args)
          },
        },
        controls,
        chaseView(world, seat, ...args) {
          if (world.track.circuit === 3) return { x: Math.PI / 2, mix: rigs[0], field: 1 }
          if (nudge) return { x: .0001, mix: rigs[0], field: 1 }
          // Let the camera ease to the requested angle while keeping
          // the race, weather and driver animation at the reference tick.
          cameraTick += 2 * hz
          const view = sample({ track: world.track, tick: cameraTick }, seat, ...args)
          pose[seat] = view ? [view.x, view.y, view.zoom] : [0, 0, 0]
          return view
        },
      })
      const settings = { minimap: false, nameplates: 0 }
      if (canvasOnly) {
        await loadScene(3)
        const cold = createGame(1234, { circuit: 3, racers: 2 }, [{}])
        cold.tick = 580
        render(cold, [0], settings, false)
        if (!pages.size || [...pages.keys()].some(page => page.width))
          throw Error('Canvas retained a second copy of the common atlas')
      }
      await loadScene(0)
      const gpu = canvasOnly ? null : canvas.previousElementSibling?.getContext?.('webgl2')
      if (!canvasOnly && !gpu) throw Error('Missing WebGL orbit surface')
      const race = createGame(1234, { circuit: 0, racers: 2 }, [{}, {}])
      race.tick = 580
      race.players.length = 2
      const [driver, rival] = race.players
      Object.assign(driver, { d: 96, x: 0, v: 52, car: 0, skin: 0 })
      Object.assign(rival, { d: 84, x: 0.61, v: 51, car: 1, skin: 1 })
      window.textureBudget = () => {
        const { size, roadsideX, iconRow } = atlasLayout
        const expected = (size ** 2 - (size - roadsideX) * iconRow) * 4
        return { atlas: [...pages.values()], terrainBytes, expected }
      }
      let split = false
      bindOrbit(canvas, () => split, { active: () => true, down: () => false })
      const grid = createGame(1234, { circuit: 0, racers: 6 }, [driver])
      shells.length = meshes.length = 0
      render(grid, [0], settings, false)
      if (shells.length !== grid.players.length || grid.players.some(p => !shells.includes(p.car)))
        throw Error('A chassis was missing before the first camera input')
      if (gpu) {
        // The rival is still in range, but the road has faded almost
        // completely. Its seat must disappear with the driver and wheels.
        const { sight } = await import('/environment.js')
        grid.players.length = 2
        grid.players[1].d = grid.players[0].d + sight - 1
        shells.length = 0
        render(grid, [0], settings, false)
        if (shells.length !== 1 || shells[0] !== driver.car) throw Error('A distant chassis stayed opaque')
      } else {
        // A stationary camera still resolves moving drivers against the
        // road, using one persistent colour and depth target for every kart.
        const before = frame
        const first = meshes.splice(0)
        // Fill the omitted band with the same pattern on the second draw.
        // Keeping the first rectangle identical isolates coverage from
        // platform-specific rounding of a resized repeating pattern.
        const cropped = context.getImageData(0, 0, canvas.width, canvas.height).data
        let shortened = false
        context.fillRect = function (x, y, w, h) {
          proto.fillRect.call(this, x, y, w, h)
          if (this.fillStyle instanceof CanvasPattern && h < 1440) {
            shortened = true
            proto.fillRect.call(this, x, y + h, w, 1440 - h)
          }
        }
        render(grid, [0], settings, false)
        delete context.fillRect
        const full = context.getImageData(0, 0, canvas.width, canvas.height).data
        if (!shortened || !full.every((v, i) => v === cropped[i]))
          throw Error('Ground texture coverage changed visible pixels')
        if (!before || before.frame !== frame.frame || before.depth !== frame.depth || targets.size !== 1)
          throw Error('Canvas replaced the race buffers at a fixed resolution')
        if (meshes.length !== first.length || first.some((mesh, i) => mesh !== meshes[i]))
          throw Error('Canvas rebuilt an unchanged chassis')
        // The panorama must meet opaque ground even when the crane
        // first appears high over the starting line.
        grid.tick -= Math.floor(flyoverTicks / 3) - 1
        context.clearRect(0, 0, canvas.width, canvas.height)
        render(grid, [0], settings, false)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        for (let i = 3; i < data.length; i += 4)
          if (data[i] !== 255) throw Error('Previous frame visible through the skyline')
      }
      // Match the same level of detail before and after a full turn.
      // The real worker can finish between two pointer events.
      const detail = gpu ? 2 : 1
      for (let i = 0; !studio.cast.requestShell(driver.car, detail); i++) {
        if (i === 120) throw Error('Waiting for the local chassis')
        studio.raceShell(driver.car, detail)
        await new Promise(requestAnimationFrame)
      }
      const home = [0, 0, 0], side = [Math.PI / 2, 0, 0]
      const expected = {
        neutral: [home], side: [side], held: [side], rear: [[Math.PI, 0, 0]], full: [home],
        raised: [[0, .625, 0]], reset: [home], split: [home, home], moved: [home, side],
      }
      const frames = new Map()
      window.orbitFrame = (key, previous, options) => {
        split = !!options.split
        rival.x = options.other ? -0.61 : 0.61
        driver.car = options.car ?? 0
        driver.skin = options.skin ?? 0
        pose.length = 0
        // The cost of readback must not change the renderer's resolution.
        interruptScene()
        shells.length = 0
        nudge = key === 'nudge'
        render(race, split ? [0, 1] : [0], settings, false)
        if (!shells.includes(driver.car)) throw Error('Missing chassis in ' + key)
        const samples = split ? [80, 400] : [160]
        return samples.map((x, i) => {
          const target = expected[key]?.[i]
          if (target && !target.every((n, j) => Math.abs(n - pose[i]?.[j]) < 1e-6))
            throw Error(key + ' camera ' + i + ' pose ' + pose[i] + ', expected ' + target)
          if (key === 'zoom' && !(pose[i][2] > 0)) throw Error('Zoom did not advance')
          const width = split ? 160 : 320, height = 213, top = 94
          const image = gpu ? new Uint8Array(width * height * 4) : context.getImageData(x, top, width, height).data
          if (gpu) {
            gpu.readPixels(x, canvas.height - top - height, width, height, gpu.RGBA, gpu.UNSIGNED_BYTE, image)
            if (!gpu.canvas.isConnected || gpu.isContextLost() || gpu.getError()) throw Error('WebGL orbit failed')
          }
          frames.set(key + i, image)
          if (!previous) return 0
          const before = frames.get(previous + i)
          let changed = 0
          for (let k = 0; k < image.length; k += 4) {
            if (!image[k + 3]) throw Error('Hole in the race view')
            const delta =
              Math.abs(before[k] - image[k]) +
              Math.abs(before[k + 1] - image[k + 1]) +
              Math.abs(before[k + 2] - image[k + 2])
            if (delta > 30) changed++
          }
          return (4 * changed) / image.length
        })
      }
    }, canvasOnly)
    const capture = (key, previous, options = {}) =>
      p.evaluate((args) => orbitFrame(...args), [key, previous, options])
    const drag = async (x, dx, dy = 0) => {
      await p.mouse.move(x, 180)
      await p.mouse.down()
      await p.mouse.move(x + dx, 180 + dy)
      await p.mouse.up()
    }
    await capture('neutral')
    if (canvasOnly) assert.ok((await capture('nudge', 'neutral'))[0] < .03, 'Camera motion switched the scene')
    await drag(90, 160)
    // Keep both frames in the same task. A worker can replace a temporary
    // kart shell between tasks even while the released view stays still.
    const [side, held] = await p.evaluate(() => [
      orbitFrame('side', 'neutral', {})[0],
      orbitFrame('held', 'side', {})[0],
    ])
    assert.ok(side > 0.3, 'No side view')
    assert.ok(held < 0.001, 'Released orbit drifted')
    const { atlas, terrainBytes, expected } = await p.evaluate(() => textureBudget())
    assert.ok(expected < 12 * 1024 ** 2)
    assert.deepEqual(atlas, [expected], 'Read each occupied atlas pixel once')
    if (canvasOnly) assert.ok(terrainBytes > 0 && terrainBytes <= 512 * 1024, 'Terrain tile: ' + terrainBytes)
    assert.ok((await capture('car', 'side', { car: 2 }))[0] > 0.015, 'Missing kart')
    assert.ok((await capture('pilot', 'side', { skin: 3 }))[0] > 0.005, 'Missing driver')
    await drag(90, 160)
    assert.ok((await capture('rear', 'side'))[0] > 0.3, 'No rear view')
    assert.ok((await capture('rival', 'rear', { other: true }))[0] > 0.005, 'Missing rear rival')
    await drag(90, 320)
    assert.ok((await capture('full', 'neutral'))[0] < 0.001, 'Full orbit did not return home')
    await drag(90, 0, -90)
    assert.ok((await capture('raised', 'neutral'))[0] > 0.12, 'Tilt did not move the camera')
    await p.mouse.wheel(0, -420)
    await p.evaluate(() => new Promise(requestAnimationFrame))
    assert.ok((await capture('zoom', 'raised'))[0] > 0.08, 'Wheel did not zoom')
    await p.mouse.dblclick(260, 115)
    assert.ok((await capture('reset', 'neutral'))[0] < 0.001, 'Recenter changed neutral view')
    await capture('split', null, { split: true })
    await drag(410, 80)
    const [first, second] = await capture('moved', 'split', { split: true })
    assert.ok(first < 0.001 && second > 0.3, 'Split camera changed the wrong seat')
  } finally {
    await p.evaluate(() => window.closeOrbit?.())
    await p.close()
  }
}
