import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraFor, projector } from '../public/camera.js'
import { routes } from '../public/catalog.js'
import { createGame } from '../public/game.js'
import { lightDirection, skyOffset } from '../public/illumination.js'
import { createRaster } from '../public/raster.js'
import { createSoftware } from '../public/software.js'
import { createVehicle } from '../public/vehicle.js'

const size = 32

function fixture(circuit = 3) {
  const race = createGame(1234, { circuit }, [{}])
  race.players.length = 1
  race.track.objects = []
  const [p] = race.players
  p.d = 30
  const camera = cameraFor(race.track, p)
  // The distant-object test narrows the lens onto the first real switch.
  // A zero-length road interval leaves it and the actor in isolation.
  const site = race.track.sites?.[0]
  // The first 16-pixel atlas cell is green on the left and clear on the right.
  const image = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
  const props = image(48, 32)
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++)
    props.data.set([23, 177, 65, 255], 4 * (y * props.width + x))
  let pixels
  const ctx = {
    createImageData: image,
    drawImage() {},
    getImageData(x, y, width) { return width === props.width ? props : image(0, 0) },
    putImageData(frame) { pixels = frame.data },
  }
  const document = { createElement: () => ({ getContext: () => ctx }) }
  const raster = createRaster()
  const render = createSoftware(document, raster)
  // The actor callback draws directly through the real scene buffer.
  return (vehicle, yaw = 0, turn = 0, haze) => {
    camera.turn = turn
    const rig = yaw ? { yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), orbit: true, rear: 9, weight: 1 } : undefined
    const world = projector(race, p, camera, site ? 1440 : 360, 720, 0, null, rig)
    world.start = world.end = site?.d ?? p.d
    world.immersion = 0
    const art = { document, props, places: props, garden: props, flag() {}, vehicle }
    if (haze != null) art.daylight = { [circuit]: { haze } }
    const { surface } = render(race, p, 720, 360, world, art, 0, 0, camera, site ? 300 : 1, size / 720)
    return { pixels, depth: raster.rasterFrame(surface).depth }
  }
}

test('Canvas panels and two-sided walls follow the current view without carrying light across seats', () => {
  const render = fixture()
  const square = [[-1, 1, 2], [1, 1, 2], [1, -1, 2], [-1, -1, 2]]
  const pixel = 4 * (16 * size + 16)
  function sample(yaw, turn, material, points = square) {
    const { pixels } = render(({ quad }) => {
      quad(...points, 0x646464, material, undefined, 1, [1, 0, 0])
    }, yaw, turn)
    assert.equal(pixels[pixel+3], 255)
    return pixels[pixel]
  }
  const colors = []
  for (const [yaw, turn] of [[0, 0], [-1.2, -328], [2.6, 169], [0, 0]]) {
    const rig = { sin: Math.sin(yaw), cos: Math.cos(yaw) }
    const [x,,z] = lightDirection(rig, 3, skyOffset(turn), [])
    const panel = sample(yaw, turn, -5)
    const wall = sample(yaw, turn, -31)
    assert.equal(panel, Math.round(73 + 40 * Math.max(-.28, x)))
    assert.equal(wall, Math.round(56 + 44 * Math.abs(z)))
    assert.equal(sample(yaw, turn, -31, square.toReversed()), wall)
    assert.equal(sample(yaw, turn, -1), 100)
    colors.push(panel)
  }
  assert.equal(colors[0], colors.at(-1))
  assert.ok(Math.max(...colors) - Math.min(...colors) > 25)
})

test('Canvas haze tints distant scenery without altering its shape or the foreground kart', () => {
  const render = fixture(routes.findIndex(route => route.world === 'vinyl'))
  function sample(haze) {
    const { pixels } = render(({ quad }) => {
      quad([.2,.2,2], [.4,.2,2], [.4,.4,2], [.2,.4,2], 0x808080, -5, undefined, 1, [0,1,0])
    }, 0, 0, haze)
    return pixels.slice()
  }
  const warm = sample(0xff2222), cool = sample(0x2222ff)
  const foreground = 4 * (6 * size + 25)
  assert.equal(warm[foreground + 3], 255)
  assert.deepEqual(warm.slice(foreground, foreground + 4), cool.slice(foreground, foreground + 4))
  let tinted = 0
  for (let i = 0; i < warm.length; i += 4) {
    assert.equal(warm[i+3], cool[i+3])
    if (!warm[i+3]) continue
    if (warm[i] > cool[i] && warm[i+2] < cool[i+2]) tinted++
  }
  assert.ok(tinted)
})

test('opaque Canvas scenery retains its painted texels and transparent cutouts', () => {
  const render = fixture()
  function sample(opacity) {
    const { pixels } = render(({ quad, atlas }) => {
      quad([-1, 1, 2], [1, 1, 2], [1, -1, 2], [-1, -1, 2], 0xffffff, -10, atlas.props[0], opacity, [0, 1, 0])
    })
    function pixel(x) {
      const offset = 4 * (16 * size + x)
      return pixels.slice(offset, offset + 4)
    }
    assert.equal(pixel(20)[3], 0)
    return pixel(12)
  }
  const faded = sample(.98), solid = sample(1)
  assert.ok(faded[3] > 0 && faded[3] < 255)
  assert.ok(faded[1] > 2 * faded[2] && faded[2] > faded[0])
  assert.deepEqual(solid.slice(0, 3), faded.slice(0, 3))
  assert.equal(solid[3], 255)
})

test('shared kart rows match individual panels and tyre faces through rolls, clipping and fading', () => {
  const race = createGame(731, { circuit: 3 }, [{}])
  race.players.length = 1
  const [p] = race.players
  Object.assign(p, { d: 30, steer: .7, roll: -.07, pitch: .08 })
  const camera = cameraFor(race.track, p)
  const blank = { width: 16, height: 16 }
  const ctx = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: () => ({ data: new Uint8ClampedArray() }),
    drawImage() {}, putImageData() {},
  }
  const document = { createElement: () => ({ getContext: () => ctx }) }
  const studio = createRaster(), vehicle = createVehicle()
  const render = createSoftware(document, studio)
  for (const [car, rear, roll, alpha] of [[0, 9, .19, 1], [6, 1.37, -.11, 1], [10, 7, .08, .47]]) {
    p.car = car
    const world = projector(race, p, camera, 360, 720, 0, null,
      { rear, eye: rear > 2 ? 2.1 : .84, yaw: 0, sin: 0, cos: 1, orbit: true, weight: 1 })
    world.start = world.end = p.d
    world.bank = roll
    world.immersion = 0
    const sample = batch => {
      const art = {
        document, grid: blank, grid2: blank, garden: blank, flag() {},
        vehicle(draw, ...args) {
          draw.coverage(alpha)
          const emit = draw.quad
          assert.equal(!!emit.band, alpha === 1)
          const quad = batch ? emit : (...face) => emit(...face)
          return vehicle({ ...draw, quad, driver: null }, ...args)
        },
      }
      const { surface } = render(race, p, 720, 360, world, art, 0, 0, camera, 1, 173 / 720)
      const { frame, depth } = studio.rasterFrame(surface)
      assert.ok(depth.some(z => z > 0))
      return { color: frame.data.slice(), depth: depth.slice() }
    }
    assert.deepEqual(sample(true), sample(false))
  }
})

test('glows and cloud discs preserve faint edges, reversed UVs and depth', () => {
  const render = fixture()
  const edge = .015 / (1 - Math.sqrt(10) / size) ** 2
  const panel = [[-2, 2, 2], [2, 2, 2], [2, -2, 2], [-2, -2, 2]]
  for (const m of [-4, -9, -60, -17, -66, -8]) {
    const uv = m === -8 ? [-1, -1, 1, -1] : [1, 0, 0, 1]
    const levels = m === -9 ? [edge - Number.EPSILON, edge + Number.EPSILON, .83] : [.17, 1]
    for (const alpha of levels) {
      const { pixels, depth } = render(({ quad }) => {
        quad(...panel, 0x1de35a, m, uv, alpha)
      })
      // Independently evaluate the light at each pixel centre. The
      // longitudinal rim uses the signed cross-section of its strip.
      const rgba = new Uint8ClampedArray(pixels.length), z = new Float32Array(depth.length)
      for (let i = 0; i < depth.length; i++) {
        const x = (2 * (i % size) + 1) / size - 1
        const y = (2 * Math.floor(i / size) + 1) / size - 1
        const r = m === -8 ? 1 - x * x : x * x + y * y
        if (r > 1) continue
        const gain = m === -9 ? (1 - Math.sqrt(r)) ** 2
          : m === -8 || m === -66 ? .08 + .79 * r ** 3 : 1 - r
        const f = gain * alpha
        if (f > .015) rgba.set([29, 227, 90, f >= .99 ? 255 : 255 * f], i * 4)
        if (f > .62) z[i] = .5
      }
      assert.deepEqual(pixels, rgba)
      assert.deepEqual(depth, z)
    }
  }
})
