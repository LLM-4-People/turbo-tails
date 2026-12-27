import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChaseView } from '../public/orbit.js'
import { cameraFor, cameraNames, chaseFrame, raceHorizon } from '../public/camera.js'
import { chaseMotion, stabilizeChase } from '../public/channels.js'
import { archFloor, labelVisibility } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { createHudLayout, cueWidth, eventWidth, hudLayout, inventoryHeight, inventoryScale, inventoryWidth } from '../public/hud-layout.js'
import { hz } from '../public/track.js'
import { visualDefaults } from '../public/visual-options.js'

test('each seat keeps its field of view through preset changes and the starting flyover', () => {
  const chaseView = createChaseView()
  const w = { track: {}, tick: -3 * hz }
  const settings = {
    cameras: [0, 0],
    view: [{ fov: 120, cameraMotion: 100 }, { fov: 90, cameraMotion: 0 }],
  }
  const frame = seat => chaseFrame(chaseView(w, seat, settings), 1280, 600, 9.2, 249, 324)
  assert.equal(frame(0).lens, 600)
  const right = frame(1)
  assert.ok(right.lens > 600)
  w.tick += 9
  const between = frame(0)
  assert.ok(between.lens > 500 && between.lens < 600)
  assert.deepEqual(frame(0), between)
  w.tick += hz
  assert.equal(frame(0).lens, 500)
  settings.cameras[0] = 2
  assert.equal(frame(0).lens, 500)
  w.tick += hz
  assert.equal(frame(0).lens, 360)
  assert.deepEqual(frame(1), right)
  settings.cameras[0] = 0
  settings.view[0] = visualDefaults
  assert.equal(frame(0).lens, 360)
  w.tick += hz
  assert.equal(chaseView(w, 0, settings), undefined)
})

test('camera stabilization leaves steering, manual look and the speed effect source independent', () => {
  const chaseView = createChaseView()
  const p = { v: 72, lateral: -1, boost: 30 }
  const live = Object.freeze(chaseMotion(p))
  assert.equal(stabilizeChase(live, 1), live)
  assert.deepEqual(stabilizeChase(live, 0), { pace: .62, zoom: 0, pan: 0, roll: 0 })
  const half = stabilizeChase(live, 0.5)
  for (const key of ['pan', 'zoom', 'roll']) assert.equal(half[key], live[key] / 2)
  assert.ok(half.pace > 0.62 && half.pace < live.pace)
  const rig = chaseView({ track: {}, tick: hz }, 0, { view: [{ cameraMotion: 0 }] },
    { axes: [0, 0, 1, -1] })
  assert.ok(chaseFrame(rig, 1280, 600, 9.2, 249, 324).yaw > 0)
  assert.equal(raceHorizon({ pitch: 0.22, chase: rig }, 0), 249)
  assert.ok(raceHorizon({ pitch: 0.22 }, 0) > 249)
})

test('both chase lenses preserve wheel and arch clearance at the extreme fields of view', () => {
  const w = { track: {}, tick: hz }
  for (const [width, lens, boom, ground] of [
    [260, 330, 6.4, 324], [320, 318, 6.5, 330], [720, 525, 8.7, 324],
    [1280, 600, 9.2, 330], [2560, 634, 9.9, 324],
  ]) for (const preset of cameraNames.keys()) for (const fov of [90, 120]) {
    const settings = { cameras: [preset], view: [{ fov }] }
    const base = createChaseView()(w, 0, settings)
    for (const y of [-1, 0, 1]) {
      const view = { ...base, y }
      const rig = chaseFrame(view, width, lens, boom, 249, ground)
      assert.ok(rig.eye > 1.8 && rig.eye < archFloor && rig.rear < 12)
      const tyre = 1.7 * rig.lens / (rig.rear - 1)
      assert.ok(tyre < width / 2)
      const contact = rig.horizon + rig.eye * rig.lens / rig.rear
      assert.ok(contact > (y ? 320 : 460) && contact < (y ? 640 : 610))
    }
  }
})

test('cosmetic preferences never extend sight through a front or a tunnel', () => {
  const { track, players: [p] } = createGame(512, { circuit: 0 }, [{}])
  const quiet = { flashes: false, visor: false, speedEffects: 0, nameplates: 2 }
  for (const section of [track.weather[0], track.tunnels[0]]) {
    p.d = (section.start + section.end) / 2
    const full = cameraFor(track, p)
    const reduced = cameraFor(track, p, quiet)
    assert.ok(full.range < 80)
    assert.equal(reduced.range, full.range)
    assert.equal(reduced.flashes, false)
    assert.equal(reduced.visor, false)
    assert.equal(reduced.speedEffects, 0)
    const rival = { ...p, d: p.d + 4 }
    const alpha = (mode) => labelVisibility(rival, p, reduced.range, mode)
    assert.equal(alpha(0), 0)
    assert.equal(alpha(1), 1)
    assert.equal(alpha(2), 1)
    rival.bot = true
    assert.equal(alpha(2), 0)
    assert.equal(alpha(3), 1)
    rival.d = p.d + full.range + 1
    for (const mode of [0, 1, 2, 3]) assert.equal(alpha(mode), 0)
  }
})

test('the map, lap panel and inventory share available space across aspect ratios and touch insets', () => {
  for (const [width, height, right, touch] of [
    [320, 568, 102, 67], [568, 320, 102, 60], [844, 390, 104, 62], [160, 320, 42, 0],
    [390, 422, 0, 0], [615, 360, 102, 61], [480, 600, 48, 0], [1280, 720, 56, 0], [3440, 1440, 96, 0],
  ]) for (const hudScale of [80, 100, 125]) {
    const layout = extra => hudLayout(width * 720 / height, height, right, touch, { hudScale, ...extra })
    const small = layout({ mapScale: 60 })
    const large = layout({ mapScale: 140 })
    const hidden = layout({ minimap: false })
    assert.ok(small.mapWidth < large.mapWidth)
    assert.equal(hidden.mapWidth, 0)
    assert.equal(hidden.belt, hidden.bottom)
    for (const q of [small, large, hidden]) {
      assert.ok(q.W >= 599.99 && q.edge >= 399.99)
      assert.ok(q.mapX >= 0 && q.mapX + q.mapWidth <= q.W)
      assert.ok(q.mapTop >= 114 && q.mapTop + q.mapWidth / 2 <= q.bottom + 1e-6)
      assert.ok(q.belt - 148 > 106)
      const unit = q.scale * height / 720
      assert.ok(q.edge * unit < width - right && q.bottom * unit < height - touch)
    }
  }
})

test('split names clear the event description and clock across the wide layout boundary', () => {
  for (const width of [480, 960, 1280, 1920]) for (const right of [0, 70]) {
    for (const hudScale of [80, 85, 100, 125]) {
      const q = hudLayout(width * 720 / 1080, 1080, right, 0, { hudScale })
      assert.ok(q.nameEnd > 200 && q.nameEnd <= q.edge - 182)
      if (q.narrow || q.overhead) assert.equal(q.nameEnd, q.edge - 182)
      else {
        assert.ok(q.nameEnd + 10 <= (q.W - eventWidth) / 2)
        assert.ok(q.nameEnd + 6 <= q.W / 2 - 18 - 220 * 1.05)
        assert.ok((q.W + eventWidth) / 2 + 10 < q.edge - 170)
      }
    }
  }
})

test('the entire item tray clears the clock, signs and urgent cues on small seats', () => {
  for (const [width, height, right, touch] of [
    [320, 280, 102, 59], [420, 360, 102, 61], [568, 320, 102, 60], [800, 600, 56, 0], [600, 480, 96, 65], [512, 440, 52, 0],
    [390, 342, 0, 0], [390, 844, 100, 70], [960, 1080, 70, 0], [1280, 720, 56, 0], [915 / 2, 412, 0, 0],
    [480, 540, 0, 0], [480, 720, 0, 0], [720, 1024, 0, 0], [240, 320, 70, 0],
  ]) for (const hudScale of [80, 100, 125]) for (const mapScale of [60, 100, 140]) {
    const q = hudLayout(width * 720 / height, height, right, touch, { hudScale, mapScale })
    const header = q.overhead ? q.mapTop + q.mapWidth / 2 + 42 : q.narrow ? 150 : 49
    const k = inventoryScale(q.W, q.belt, header, q.narrow)
    const y = header + 91
    assert.equal(cueWidth(q, 0, y), undefined)
    const max = cueWidth(q, k, y)
    const left = q.W / 2 - 16 - k * inventoryWidth(q.narrow)
    const top = q.belt - k * inventoryHeight(q.narrow)
    if (y + 26 > top) {
      assert.ok(max > 150)
      assert.ok(max / 2 + 8 <= left + 1e-6)
    } else assert.equal(max, undefined)
    assert.ok(k > .6 && k <= 1)
    assert.ok(top >= 116 - 1e-6)
    assert.ok(left > .14 * q.W, 'no pickup covers the center of the course')
    assert.ok(left >= 143.99 || top >= header + 151.99)
    if (!q.narrow) {
      assert.ok(q.edge - q.W / 2 >= 415)
      continue
    }
    assert.ok(left >= 219.99 || top >= header + 77.99)
  }
})

test('the overhead map clears the camera or pause button only on the affected seat', () => {
  for (const [width, height, right, touch, toolsBottom] of [
    [320, 568, 102, 67, 53], [160, 320, 42, 0, 46],
  ]) for (const hudScale of [80, 100, 125]) for (const mapScale of [60, 140]) {
    const layout = (inset, top) =>
      hudLayout(width * 720 / height, height, inset, touch, { hudScale, mapScale }, false, top)
    const base = layout(right)
    const q = layout(right, toolsBottom)
    const unit = q.scale * height / 720
    assert.ok(q.overhead)
    assert.deepEqual(q, { ...base, mapTop: q.mapTop })
    if ((q.mapX + q.mapWidth) * unit > width - right) assert.ok(q.mapTop * unit > toolsBottom)
    else assert.equal(q.mapTop, base.mapTop)
    assert.deepEqual(layout(0, toolsBottom), layout(0))
  }
})

test('each HUD uses only its own screen edges and avoids the toolbar and pedals', () => {
  const session = new AbortController()
  for (const [w, h, insets, seats] of [
    [390, 844, [59, 0, 34, 0], [[0, 59, 390, 810], [0, 59, 390, 422], [0, 0, 390, 388]]],
    [844, 390, [0, 59, 21, 59], [[59, 0, 785, 369], [59, 0, 422, 369], [0, 0, 363, 369]]],
  ]) {
    const [top, right, bottom, left] = insets
    const pad = Math.max(10, right)
    const bar = Math.max(10, top) + 44
    const panel = { getBoundingClientRect: () => ({ top: h - bottom - 50 }) }
    const window = {
      innerWidth: w, innerHeight: h,
      getComputedStyle: () => ({
        getPropertyValue: key => ({ top, right, bottom, left })[key.slice(8)] + 'px',
      }),
      document: {
        getElementById: () => panel,
        querySelector: selector => ({
          getBoundingClientRect: () => ({
            width: 44, left: w - pad - (selector.includes('camera') ? 95 : 44), bottom: bar,
          }),
        }),
      },
    }
    const layout = createHudLayout(window, session.signal)
    for (const [slot, [x, y, end, floor]] of seats.entries()) {
      const height = slot && h > w ? h / 2 : h
      const width = slot && h < w ? w / 2 : w
      const toolbar = !slot || slot === (h > w ? 1 : 2)
      const unit = height / 720
      for (const hudScale of [80, 100, 125]) {
        const q = layout(width / unit, slot, !slot, { hudScale, mapScale: 140 })
        const scale = q.scale * unit
        assert.ok(Math.abs(q.x * unit - x) < 1e-6 && Math.abs(q.y * unit - y) < 1e-6)
        assert.ok(Math.abs(x + q.W * scale - end) < 1e-6 && Math.abs(y + q.H * scale - floor) < 1e-6)
        const clock = toolbar ? width - pad - (slot ? 44 : 95) : end
        assert.ok(Math.abs(x + (q.edge + 20) * scale - clock) < 1e-6)
        if (q.overhead && x + (q.mapX + q.mapWidth) * scale > clock) assert.ok(y + q.mapTop * scale > bar)
        assert.ok(Math.abs(y + (q.bottom + 18) * scale - floor + (slot ? 0 : 50)) < 1e-6)
      }
    }
  }
  session.abort()
})

test('HUD geometry stays cached through frames and refreshes on a half turn or preference change', () => {
  const session = new AbortController()
  const orientation = new EventTarget(), visualViewport = new EventTarget()
  let edge = '', reads = 0
  const window = {
    innerWidth: 1280, innerHeight: 720,
    screen: { orientation }, visualViewport,
    getComputedStyle() {
      reads++
      return { getPropertyValue: key => key === edge ? '40px' : '0px' }
    },
    document: {
      querySelector: () => ({ getBoundingClientRect: () => ({ width: 44, left: 1224, bottom: 56 }) }),
    },
  }
  const settings = {}
  const layout = createHudLayout(window, session.signal)
  const seat = slot => layout(640, slot, false, settings)
  const one = seat(1), two = seat(2)
  assert.deepEqual(two, { ...hudLayout(640, 720, 56, 0, settings, false, 56), x: 0, y: 0 })
  assert.equal(seat(1), one)
  assert.equal(seat(2), two)
  assert.equal(reads, 1)
  edge = '--inset-left'
  orientation.dispatchEvent(new Event('change'))
  assert.equal(seat(1).x, 40)
  assert.deepEqual(seat(2), two)
  edge = '--inset-right'
  visualViewport.dispatchEvent(new Event('resize'))
  assert.deepEqual(seat(1), one)
  assert.equal(reads, 3)
  settings.minimap = false
  assert.equal(seat(1).mapWidth, 0)
  settings.hudScale = 80
  assert.ok(seat(1).scale < one.scale)
  session.abort()
})
