import { test } from 'node:test'
import assert from 'node:assert/strict'
import { raceRate, resizeCanvas } from '../public/programs.js'
import { drawingSize, frameBudget, raceSurface } from '../public/gpu.js'

test('pause reports the actual submission rate and excludes time spent outside the race', () => {
  const rate = raceRate()
  for (const hz of [30, 59.94, 60, 120, 144]) {
    rate.reset()
    assert.equal(rate.read(), undefined)
    for (let i = 0; i < hz * 3; i++) {
      rate.draw(10000 + i * 1000 / hz)
      if (i < hz) assert.equal(rate.read(), undefined)
      if (i > hz) assert(Math.abs(rate.read() - hz) < 1e-8)
    }
  }
  rate.draw(0)
  assert.equal(rate.read(), undefined)
  for (const t of [16, 32, 400, 1000, 1250]) rate.draw(t)
  assert.equal(rate.read(), 4)
})

const uhd = [3840, 2160]
const pixels = uhd[0] * uhd[1]

test('rotation and resize use the smaller intermediate canvas and preserve stable frames', () => {
  const sizes = [uhd, [2160, 3840], [2160, 2160], [3840, 1080], [320, 568], [768, 768]]
  for (const [w, h] of sizes) for (const [width, height] of sizes) {
    const areas = []
    const canvas = new Proxy({ width: w, height: h }, {
      set(surface, key, value) {
        surface[key] = value
        areas.push(surface.width * surface.height)
        return true
      },
    })
    if (width === height) resizeCanvas(canvas, width)
    else resizeCanvas(canvas, width, height)
    assert.deepEqual(canvas, { width, height })
    assert.equal(areas.length, Number(w !== width) + Number(h !== height))
    if (areas.length === 2) assert.equal(areas[0], Math.min(w * height, width * h))
    if (areas.length) assert.equal(areas.at(-1), width * height)
  }
})

function driver({ texture = 8192, viewport = [8192, 8192], backing = viewport } = {}) {
  const canvas = { width: 300, height: 150 }
  let reads = 0
  const resize = raceSurface({
    canvas, MAX_TEXTURE_SIZE: 1, MAX_VIEWPORT_DIMS: 2,
    getParameter(token) {
      reads++
      return token === this.MAX_TEXTURE_SIZE ? texture : viewport
    },
    get drawingBufferWidth() { reads++; return Math.min(backing[0], canvas.width) },
    get drawingBufferHeight() { reads++; return Math.min(backing[1], canvas.height) },
  })
  return {
    draw(w, h, across = 1, down = 1, budget = pixels) {
      const reduced = resize(w, h, budget, across, down)
      assert.equal(reduced, canvas.width < w || canvas.height < h)
      return [canvas.width, canvas.height]
    },
    reads: () => reads,
  }
}

test('texture caps apply per seat and preserve native split and smaller single views', () => {
  const { draw } = driver({ texture: 2048 })
  assert.deepEqual(draw(3840, 1920), [2048, 1024])
  assert.deepEqual(draw(3840, 1920, 2), [3840, 1920])
  assert.deepEqual(draw(1920, 3840, 1, 2), [1920, 3840])
  assert.deepEqual(draw(1920, 3840), [1024, 2048])
  assert.deepEqual(draw(1920, 1080), [1920, 1080])
  assert.deepEqual(draw(3840, 2160), [2048, 1152])
  assert.deepEqual(draw(3840, 2160, 1, 1, pixels / 4), [1920, 1080])
  assert.deepEqual(driver().draw(...uhd), uhd)
})

test('drawing buffers negotiate each shape once and remain even on browser clamps', () => {
  const { draw, reads } = driver({ viewport: [4097, 2049], backing: [3025, 2051] })
  const size = draw(3840, 2160)
  assert.deepEqual(size, [3024, 1702])
  const initial = reads()
  for (let i = 0; i < 64; i++) assert.deepEqual(draw(3840, 2160), size)
  assert.equal(reads(), initial)
  assert.deepEqual(draw(1080, 2160), [1024, 2048])
  assert.deepEqual(draw(1280, 720), [1280, 720])
  assert.deepEqual(driver().draw(8312, 128), [8192, 126])
})

test('unsupported atlases, shadows and unallocated surfaces signal Canvas fallback', () => {
  assert.throws(() => driver({ texture: 1024 }), /WebGL limits/)
  assert.throws(() => driver({ viewport: [4096, 512] }), /WebGL limits/)
  const { draw } = driver({ backing: [0, 0] })
  assert.throws(() => draw(...uhd), /Drawing buffer/)
})

function clock(display = uhd, mode) {
  const { sample, interrupt } = frameBudget()
  let track = {}
  let time = 0
  function frame(interval = 0, definition = mode) {
    time += interval
    return sample(...display, track, time, definition)
  }
  assert.equal(frame(), pixels)
  return {
    frame,
    interrupt,
    change(size) {
      if (size) display = size
      else track = {}
      return frame()
    },
  }
}

test('native resolution survives healthy displays, first draw setup and isolated hitches', () => {
  for (const rate of [50, 59.94, 60, 90, 120, 144]) {
    const { frame } = clock()
    for (let i = 0; i < 256; i++) {
      const interval = i === 0 ? 1800 : i % 19 === 5 ? 730 : 1000 / rate + Math.sin(i)
      assert.equal(frame(interval), pixels, rate + ' Hz frame ' + i)
    }
  }
})

test('pause, selector and tab intervals never masquerade as a slow renderer', () => {
  const { frame, interrupt } = clock()
  for (let i = 0; i < 50; i++) {
    assert.equal(frame(1000 / 60), pixels)
    interrupt()
    assert.equal(frame(2000 + 100 * i), pixels)
  }
  assert.equal(frame(1400), pixels)
  interrupt()
  assert.equal(frame(8412), pixels)
  assert.equal(frame(1700), pixels)
  for (let i = 0; i < 45; i++) assert.equal(frame(1000 / 60), pixels)
})

test('consecutive visible GPU stalls reduce work even if no interval is under 350 ms', () => {
  const { frame, interrupt } = clock()
  assert.equal(frame(8959), pixels)
  const lower = frame(5744)
  assert.ok(lower < pixels / 8)
  interrupt()
  assert.equal(frame(12000), lower)
  let budget
  for (const interval of [1510, 2800, 2300, 4100, 1920, 2511]) budget = frame(interval)
  assert.equal(budget, 195000)
  const [width, height] = drawingSize(...uhd, 1, budget)
  assert.ok(width % 2 === 0 && height % 2 === 0)
  assert.ok(Math.abs(width / height - 16 / 9) < 0.01)
})

test('full detail is the default at 30 Hz and native lock survives long GPU stalls', () => {
  const { frame } = clock()
  for (let i = 0; i < 256; i++) assert.equal(frame(1000 / 30 + Math.sin(i)), pixels)
  for (let i = 0; i < 40; i++) frame(50)
  assert.ok(frame(50) < pixels)
  for (let i = 0; i < 250; i++) frame(1000 / 30)
  assert.equal(frame(), pixels)
  for (let i = 0; i < 60; i++) frame(85, 0)
  assert.ok(frame(85, 0) < pixels)
  for (let i = 0; i < 70; i++) assert.equal(frame(1680, 2), pixels)
  assert.equal(frame(4500, 1), pixels)
  assert.equal(frame(4500, 1), pixels)
  assert.ok(frame(4500, 1) < pixels)
})

test('adaptive mode responds progressively to frame pressure and recovers native pixels', () => {
  const { frame } = clock(uhd, 0)
  const budgets = [30, 21, 12, 5].map((rate) => {
    let budget
    for (let i = 0; i < 32; i++) budget = frame(1000 / rate)
    return budget
  })
  assert.ok(budgets[0] < pixels && budgets[0] > pixels / 2)
  assert.ok(budgets[1] < budgets[0] && budgets[2] < budgets[1])
  let previous = budgets.at(-1)
  for (let i = 0; i < 60 * 10; i++) {
    const next = frame(1000 / 60)
    assert.ok(next >= previous && next <= pixels)
    previous = next
  }
  assert.equal(previous, pixels)
})

test('a fresh track and a monitor change each start a clean sample window', () => {
  const { frame, change } = clock()
  assert.equal(frame(1040), pixels)
  assert.equal(change(), pixels)
  assert.equal(frame(780), pixels)
  assert.ok(frame(380) < pixels)
  assert.equal(change([1920, 1080]), pixels)
  assert.equal(frame(500), pixels)
  const lower = frame(820)
  assert.ok(lower < 1920 * 1080)
  assert.equal(change(uhd), pixels)
})

test('a small viewport returns to full effects once it regains native resolution', () => {
  const display = [844, 390]
  const { frame } = clock(display)
  frame(900)
  assert.ok(frame(510) < display[0] * display[1])
  for (let i = 0; i < 96; i++) frame(1000 / 50)
  assert.equal(frame(1000 / 50), pixels)
})
