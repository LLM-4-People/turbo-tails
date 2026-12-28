import assert from 'node:assert/strict'
import { pickupVisibility } from './pickup-visibility-browser.js'
import { orbitCanvasBrowser } from './orbit-canvas-browser.js'
import { reportsBrowser } from './reports-browser.js'
import { replayBrowser } from './replay-browser.js'
import { tiltBrowser } from './tilt-browser.js'
import { padBrowser } from './pad-browser.js'
import { bindingBrowser } from './bindings-browser.js'
import { preferencesBrowser } from './preferences-browser.js'
import { accelerateClock, checkSplitStep, frenchPage, observeSession, parseShard, pressTouchControl } from './page-session.js'
import { glyphs, observeGlyphs } from './glyphs.js'
import { sessionBrowser } from './session-browser.js'
import { loadingBrowser } from './loading-browser.js'
import { selectionBrowser } from './selection-browser.js'
import { briefingBrowser } from './briefing-browser.js'
import { raceRulesBrowser } from './race-rules-browser.js'
import { expansionBrowser } from './expansion-browser.js'
import { nativeDefinition } from '../public/visual-options.js'
import { uhdBrowser, uhdOptions } from './uhd-browser.js'
import { uhdView } from '../scripts/frame-meter.js'
import { browserSession, prepareProfile } from '../scripts/browser-session.js'
import { scaledClock } from '../scripts/local-server.js'
import { cars, circuits, hz, pilots } from '../public/track.js'
import { bankThreshold } from './bank-threshold.js'
import { checkStyles } from './styles-browser.js'

const suiteNames = [
  'graphics', 'orbit', 'pad', 'preferences', 'reports', 'bindings', 'tilt', 'director',
  'session', 'loading', 'selection', 'briefing', 'rules', 'expansion', 'split', 'solo', 'network',
]
const legacySuites = {
  '--graphics': ['graphics', 'orbit'],
  '--setup': ['session', 'loading', 'selection', 'briefing', 'rules', 'expansion'],
  '--preferences': ['preferences', 'reports', 'bindings'],
  '--pad': ['pad'],
  '--tilt': ['tilt'],
  '--director': ['director'],
  '--reports': ['reports'],
}
function parseBrowserArgs(args) {
  const chosen = new Set()
  let explicit = false, list = false, webgl = false, shard, graphicsShard
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--list') list = true
    else if (arg === '--webgl') webgl = true
    else if (arg === '--suite' || arg.startsWith('--suite=')) {
      const value = arg === '--suite' ? args[++i] : arg.slice(8)
      if (!value) throw Error('--suite requires comma-separated names')
      for (const name of value.split(',')) {
        if (!suiteNames.includes(name)) throw Error('Unknown suite: ' + name)
        chosen.add(name)
      }
      explicit = true
    } else if (arg === '--shard' || arg.startsWith('--shard=')) {
      if (shard) throw Error('Only one --shard is allowed')
      const value = arg === '--shard' ? args[++i] : arg.slice(8)
      if (!value) throw Error('--shard requires <index>/<total>')
      shard = parseShard(value)
    } else if (arg === '--graphics-shard' || arg.startsWith('--graphics-shard=')) {
      if (graphicsShard) throw Error('Only one --graphics-shard is allowed')
      const value = arg === '--graphics-shard' ? args[++i] : arg.slice(17)
      if (!value) throw Error('--graphics-shard requires <index>/<total>')
      graphicsShard = parseShard(value, '--graphics-shard')
    } else if (Object.hasOwn(legacySuites, arg)) {
      for (const name of legacySuites[arg]) chosen.add(name)
      explicit = true
    } else throw Error('Unknown browser test argument: ' + arg)
  }
  const selected = explicit ? suiteNames.filter(name => chosen.has(name)) : [...suiteNames]
  if (graphicsShard && !selected.includes('graphics'))
    throw Error('--graphics-shard requires the graphics suite')
  const suites = shard ? selected.filter((_, i) => i % shard.total === shard.index - 1) : selected
  return { list, webgl, suites, graphicsShard }
}
const argv = process.argv.slice(2)
const uhd = uhdOptions(argv)
const cli = uhd ? null : parseBrowserArgs(argv)
const errors = []
let stylesChecked = false
let browser, server, url, close
// Keep the real CSS viewport, pointer targets and WebGL renderer. Menu and
// Canvas-only journeys cost a quarter of the native pixels, graphics half and
// long race journeys an eighth on software WebGL. UHD checks keep their own view.
const baseScale = 0.5
const menuScale = 0.25
const raceScale = 0.125
// Authoritative room races wait on the server clock; offline simulations
// already accelerate their own frame clock.
const serverClockScale = 3
const page = (mobile, canvasOnly) => openPage({
  mobile,
  canvasOnly,
  deviceScaleFactor: canvasOnly ? menuScale : baseScale,
})
// Orbit reads fixed pixel coordinates, so its WebGL and Canvas runs stay at 0.5.
const orbitPage = (mobile, canvasOnly) => openPage({ mobile, canvasOnly, deviceScaleFactor: baseScale })
const racePage = options => openPage({ ...options, deviceScaleFactor: raceScale })
async function openPage({ mobile = false, canvasOnly = false, deviceScaleFactor = baseScale, meter = false, clock = 0 }) {
  const p = await frenchPage(browser, {
    isMobile: mobile,
    hasTouch: mobile,
    ...(uhd ? uhdView : {
      viewport: mobile ? { width: 844, height: 390 } : { width: 960, height: 600 },
      deviceScaleFactor,
    }),
  })
  p.on('pageerror', (err) => {
    console.error(err)
    errors.push(String(err))
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await observeSession(p, uhd?.seed)
  // Remove CSS/WAAPI motion waits so clicks land on settled controls, while
  // keeping finish callbacks (stage reveal, route wipe, confetti cleanup).
  await p.addInitScript(() => {
    const style = document.createElement('style')
    style.textContent =
      '*,*::before,*::after{animation-duration:0s !important;animation-delay:0s !important;' +
      'transition-duration:0s !important;transition-delay:0s !important}' +
      '#retry:not([data-failed]){animation-duration:0s !important;animation-delay:20s !important}'
    const attach = () => (document.head || document.documentElement)?.append(style)
    if (document.documentElement) attach()
    else document.addEventListener('DOMContentLoaded', attach, { once: true })
    const animate = Element.prototype.animate
    Element.prototype.animate = function (keyframes, options) {
      if (typeof options === 'number') options = 0
      else if (options) options = { ...options, duration: 0, delay: 0 }
      return animate.call(this, keyframes, options)
    }
  })
  if (uhd) await prepareProfile(p, { options: { racers: uhd.racers }, settings: { definition: nativeDefinition() } })
  else await p.addInitScript(observeGlyphs, glyphs)
  if (meter) await p.addInitScript((bankThreshold) => {
    const connect = AudioNode.prototype.connect
    window.levels = []
    const start = AudioBufferSourceNode.prototype.start
    window.bankHits = []
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration > bankThreshold) bankHits.push([args[1], this.playbackRate.value])
      return start.apply(this, args)
    }
    AudioNode.prototype.connect = function (...args) {
      if (args[0] instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser()
        connect.call(this, analyser)
        const buffer = new Float32Array(analyser.fftSize)
        setInterval(() => {
          analyser.getFloatTimeDomainData(buffer)
          levels.push(buffer.reduce((max, value) => Math.max(max, Math.abs(value)), 0))
        }, 40)
      }
      return connect.apply(this, args)
    }
  }, bankThreshold)
  await p.addInitScript(() => {
    window.devices = []
    window.pad = (index) => ({
      index,
      connected: true,
      id: 'DualSense (simulated)',
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
    })
    navigator.getGamepads = () => window.devices
  })
  p.setDefaultTimeout(10000)
  if (canvasOnly) await p.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(key,...args){
      return key==='webgl2'?null:get.call(this,key,...args)
    }
  })
  if (clock) await accelerateClock(p, clock)
  await p.goto(url)
  await p.waitForFunction(() => !!window.game)
  if (!stylesChecked) {
    stylesChecked = true
    await checkStyles(p)
  }
  return p
}
async function go(p, act) {
  const button = p.locator('[data-go="' + act + '"]:visible').first()
  await button.click()
  if (/^pick-(level|laps|power)-/.test(act))
    assert.equal(await button.getAttribute('aria-pressed'), 'true', act)
}
async function checkRaceSurface(p) {
  const { width, height } = p.viewportSize()
  const state = await p.locator('#world:not([hidden])').evaluate(canvas => {
    const gl = canvas.getContext('webgl2')
    return [innerWidth, innerHeight, devicePixelRatio, gl.isContextLost(), gl.getError()]
  })
  assert.deepEqual(state, [width, height, raceScale, false, 0])
}
// The race countdown follows simulation time. Software WebGL can take
// several wall-clock seconds to render the first few frames on a CI runner.
const launchWindow = { timeout: 25000 }
const wait = (p, screen) => p.waitForFunction((s) => game().screen === s, screen,
  ['room','race'].includes(screen) ? launchWindow : undefined)
const snap = (p) => p.evaluate(() => game().world.players)
async function setup(p) {
  await go(p, 'quick')
  // Cold interaction has a separate gated-asset check. Start this sequence
  // on the live preview so the first shader draw isn't queued behind a click.
  const stage = p.locator('.stage:not(.warming)')
  const box = await stage.boundingBox(launchWindow)
  await stage.click({ position: { x: box.width / 4, y: box.height / 2 } })
  await go(p, 'cycle-car-next')
  assert.deepEqual(await p.locator('.picker b').allTextContents(), ['Roxy', 'Mirage'])
  await go(p, 'cycle-car-prev')
  for (const key of ['Right', 'Right', 'Left', 'Down', 'Right', 'Down', 'Right'])
    await p.keyboard.press('Arrow' + key)
  assert.deepEqual(await p.locator('.carousel b').allTextContents(), [
    'Pixel',
    'Mirage',
    'Canyon Solaire',
  ])
  await go(p, 'pick-level-1')
  await go(p, 'pick-laps-0')
  await go(p, 'launch')
  await wait(p, 'guide')
  assert.equal(await p.evaluate(() => game().world), undefined)
  await p.keyboard.press('Escape')
  await wait(p, 'setup')
  await go(p, 'launch')
  await p.keyboard.press('Enter')
  await wait(p,'race')
}
async function savedRacers() {
  // Exercise both profiles across reloads on the Canvas path. The split
  // race below checks WebGL without rebuilding its context for each reload.
  const p = await page(false, true)
  const name = p.locator('#name')
  const selected = async () => [
    await name.inputValue(),
    ...(await p.locator('.picker b').allTextContents()),
  ]
  const reopen = async () => {
    await p.reload()
    await p.waitForFunction(() => !!window.game)
    await go(p, 'multi')
    await go(p, 'split')
    await checkSplitStep(p, 0)
  }

  // A typed name can match the original driver. It must survive a driver change after reload.
  await go(p, 'garage')
  await name.fill('')
  await name.fill(pilots[0])
  await reopen()
  await go(p, 'cycle-skin-next')
  await go(p, 'cycle-car-prev')
  const first = [pilots[0], pilots[1], cars.at(-1)]
  assert.deepEqual(await selected(), first)

  await go(p, 'launch')
  await checkSplitStep(p, 1)
  await name.fill('Max')
  await name.fill('')
  await go(p, 'random')
  const [automatic, pilot, kart] = await selected()
  assert.equal(automatic, pilot)
  assert.notEqual(pilot, pilots[1])
  assert.notEqual(kart, cars[1])
  const second = ['Zoé 42', pilot, kart]
  await name.fill(second[0])
  await go(p, 'launch')
  await checkSplitStep(p, 2)
  // Randomizing a driver leaves the shared course alone and vice versa.
  assert.equal(await p.locator('.map .lane-name b').textContent(), circuits[0])
  await go(p, 'random')
  await go(p, 'browse-circuit')
  await go(p, 'pick-circuit-1')
  assert.equal(await p.locator('.laps .choice').count(), 5)
  await go(p, 'pick-laps-3')
  assert.equal(await p.locator('.laps .picked').getAttribute('aria-label'), '4 tours')
  await go(p, 'pick-laps-4')
  await go(p, 'back')
  await checkSplitStep(p, 1)
  assert.deepEqual(await selected(), second)
  await go(p, 'back')
  await checkSplitStep(p, 0)
  assert.deepEqual(await selected(), first)
  await reopen()
  assert.deepEqual(await selected(), first)
  await go(p, 'launch')
  assert.deepEqual(await selected(), second)
  await go(p, 'launch')
  assert.equal(await p.locator('.laps .picked').getAttribute('aria-label'), '5 tours')
  assert.equal(await p.locator('.map .lane-name b').textContent(), circuits[1])
  await go(p, 'launch')
  await go(p, 'race')
  await wait(p, 'race')
  assert.deepEqual(await p.evaluate(() => [game().world.laps, game().world.track.circuit]), [5, 1])
  const grid = (await snap(p))
    .slice(0, 2)
    .map(({ name, skin, car }) => [name, pilots[skin], cars[car]])
  assert.deepEqual(grid, [first, second])
  await p.close()
  console.log('Both profiles survive reloads before launch and match the starting grid')
}
async function editCup(p) {
  const landscape = p.viewportSize()
  for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }, landscape]) {
    await p.setViewportSize(viewport)
    await p.waitForFunction(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect()
      const picture = box('.map .miniature')
      const route = box('.course-tools .course-chart')
      const copy = box('.map .lane-copy')
      const actions = box('.course-actions')
      return route.width > 0 && route.right <= innerWidth && route.bottom <= copy.top &&
        route.left > picture.left + picture.width / 2 && route.top >= picture.top &&
        (actions.right <= route.left || actions.left >= route.right ||
          actions.bottom <= route.top || actions.top >= route.bottom)
    })
  }
  await go(p, 'playlist')
  assert.ok(await p.locator('.proposal .course-chart').isVisible())
  // Use the same directional and confirm actions as a controller.
  for (const key of ['Enter', 'Enter', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'Enter'])
    await p.keyboard.press(key)
  assert.deepEqual(await p.locator('.stop-name span').allTextContents(), [
    circuits[1],
    circuits[0],
    circuits[2],
  ])
  await go(p, 'playlist-edit-2')
  await go(p, 'playlist-next')
  await go(p, 'playlist-add')
  await go(p, 'playlist-remove-0')
  await go(p, 'playlist-save')
  await go(p, 'playlist')
  await go(p, 'playlist-add')
  await p.keyboard.press('Escape')
  await wait(p, 'setup')
  await go(p, 'launch')
  await wait(p, 'guide')
  assert.deepEqual(await p.locator('.itinerary li').allTextContents(), [
    '01' + circuits[0],
    '02' + circuits[3],
  ])
  await go(p, 'back')
  await go(p, 'playlist')
  await go(p, 'playlist-single')
}
async function split() {
  await Promise.all([savedRacers(), splitRace()])
}
async function splitRace() {
  const p = await racePage({ mobile: true, meter: true, clock: 250 })
  await p.evaluate(() => {
    devices.push(pad(0),null,{...pad(2),id:'Xbox Series'})
    window.gasLabels=new Set()
    const paint=CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      if (String(text).startsWith('ACCÉLÉRER'))gasLabels.add(text)
      return paint.call(this,text,...args)
    }
  })
  await p.waitForFunction(() => game().controllers === 2)
  await go(p, 'help')
  await go(p, 'test')
  assert.ok(await p.locator('[data-go="rumble-0"]').isDisabled())
  await p.evaluate(() => {
    window.pulses = []
    devices[2].vibrationActuator = {
      effects: ['dual-rumble'],
      playEffect: async (type, values) => {
        pulses.push([type, values])
        return 'complete'
      },
    }
  })
  await go(p, 'rumble-1')
  await p.evaluate(() => (devices[2].buttons[10].pressed = true))
  await p.waitForFunction(() => pulses.length === 2)
  assert.ok(
    await p.evaluate(() => pulses.every(([t, v]) => t === 'dual-rumble' && v.strongMagnitude > 0))
  )
  await p.evaluate(() => {
    devices[2].buttons[10].pressed = false
    devices[0].buttons[7].value = 0.7
    devices[2].buttons[5].pressed = true
  })
  await p.waitForFunction(() => document.querySelectorAll('.padcheck .active').length === 2)
  assert.deepEqual(await p.locator('.padcheck .active').allTextContents(), ['Gaz', 'Dérapage'])
  await p.evaluate(() => {
    devices[0].buttons[7].value = 0
    devices[2].buttons[5].pressed = false
  })
  await go(p, 'back')
  await go(p, 'back')
  await go(p, 'multi')
  await go(p, 'split')
  await go(p, 'launch')
  await go(p, 'cycle-car-next')
  await go(p, 'launch')
  await editCup(p)
  await go(p, 'launch')
  await wait(p, 'guide')
  assert.equal(await p.locator('.itinerary').count(), 0)
  assert.match(await p.innerText('.commands'), /Clavier J2/)
  assert.doesNotMatch(await p.innerText('.commands'), /Tactile/)
  await go(p, 'race')
  await wait(p,'race')
  await checkRaceSurface(p)
  assert.ok((await p.evaluate(() => game().world.tick)) < -3 * hz)
  const skipped = await p.evaluate(() => {
    // Keep the rest of the field clear of these steering and braking checks.
    for (const rival of game().world.players) if (rival.bot) rival.d += 100
    devices[0].buttons[7].value = 1
    return new Promise((resolve) => requestAnimationFrame(() => resolve(game().world.tick)))
  })
  assert.ok(skipped >= -3 * hz && skipped < 0, 'Throttle skips the flyover on the next frame')
  await p.waitForFunction(()=>gasLabels.size===2)
  const prompts=await p.evaluate(()=>[...gasLabels])
  assert.match(prompts[0],/↑.*R2/)
  assert.match(prompts[1],/W.*RT/)
  await p.waitForFunction(() => game().world.tick >= 65, null, launchWindow)
  const audio = await p.evaluate(() => ({
    peak: Math.max(...levels),
    voices: new Set(bankHits.map(([o]) => o)).size,
  }))
  assert.ok(audio.peak > 0.02 && audio.peak < 1 && audio.voices >= 6, JSON.stringify(audio))
  const [a, b] = await snap(p)
  assert.ok(a.v > 20 && b.v === 0)
  assert.equal(await p.evaluate(() => pulses.length), 2, 'The idle second pad stays quiet')
  assert.equal(b.car, 2)
  await p.evaluate(() => {
    devices[2].buttons[7].value = 1
    devices[0].axes[0] = 0.75
    devices[2].axes[0] = -0.82
  })
  await p.waitForFunction(() => game().world.players[1].v > 11)
  const [c, d] = await snap(p)
  assert.ok(c.steer > 0.55 && d.steer < -0.55 && c.x > a.x && d.x < b.x)
  await p.evaluate(() => {
    devices[0].buttons[6].pressed = true
    devices[2].axes[0] = 0
    devices[2].buttons[5].pressed = true
    devices[2].buttons[2].pressed = true
    game().world.players[1].item = 2
  })
  await p.waitForFunction(() => game().world.players[1].shield > 0)
  const usedAt = await p.evaluate(() => game().world.tick)
  await p.waitForFunction(tick => game().world.tick >= tick, usedAt + 12)
  const [e, f] = await snap(p)
  assert.ok(e.v < c.v && f.v > d.v && !e.shield && f.shield > 0)
  await p.evaluate(() => (devices[0] = null))
  await wait(p, 'pause')
  const t = await p.evaluate(() => game().world.tick)
  const output = await p.locator('.race-rate').innerText()
  assert.match(output, /^\d+,\d i\/s · \d+ × \d+ · (?:WebGL|Canvas)$/)
  await go(p, 'test')
  await wait(p, 'test')
  await go(p, 'back')
  await wait(p, 'pause')
  assert.equal(await p.locator('.race-rate').innerText(), output)
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await p.evaluate(() => game().world.tick), t)
  await p.evaluate(() => devices.push(pad(3)))
  await p.waitForFunction(() => game().controllers === 2)
  await go(p, 'resume')
  await p.waitForFunction(tick => game().world.tick >= tick, t + 20)
  assert.ok((await snap(p))[1].v > f.v)
  await p.evaluate(() => (devices[3].buttons[9].pressed = true))
  await wait(p, 'pause')
  await go(p, 'settings')
  await go(p, 'set-sound')
  const mutedAt = await p.evaluate(() => levels.length)
  await p.waitForFunction(count => levels.length >= count + 3 && levels.slice(-3).every(value => value < 0.001), mutedAt)
  console.log('Browser audio levels, sampled instruments and master mute passed', audio)
  await go(p, 'back')
  await go(p, 'quit')
  await p.close()
  console.log(
    'Mobile split screen, separate controller axes, triggers, item, reconnect and pause passed'
  )
}
// The local clock caps catch-up per paint. On software WebGL,
// distinguish a slow, advancing lap from a stuck driver or a missing replay.
async function waitForSoloReplay(p) {
  const progress = await p.waitForFunction(() => {
    const start = performance.now()
    const state = { start, moved: start, distance: game().world.players[0].d, replay: false }
    // Latch the automatic replay even if the first paint outlasts the clip.
    const observer = new MutationObserver(() => {
      if (game().screen === 'replay') {
        state.replay = true
        observer.disconnect()
      }
    })
    observer.observe(document.querySelector('#skip'), { attributes: true, attributeFilter: ['hidden'] })
    return state
  })
  try {
    await p.waitForFunction(state => {
      const { screen, paused, world } = game()
      if (state.replay || screen === 'replay') return true
      if (!world) throw Error('Solo lost its race on ' + screen)
      const { seed, tick, done, players } = world
      const { d, v, finish } = players[0]
      const now = performance.now()
      if (d > state.distance + 1) {
        state.distance = d
        state.moved = now
      }
      const stalled = now - state.moved
      const elapsed = now - state.start
      if (screen === 'race' && !paused && !done && stalled < 15000 && elapsed < 160000) return false
      throw Error('Solo failed before replay ' + JSON.stringify({
        screen, paused, seed, tick, done, d, v, finish, stalled, elapsed,
      }))
    }, progress, { timeout: 165000 })
  } finally {
    await progress.dispose()
  }
}
async function solo() {
  const p = await racePage({ clock: 250 })
  await go(p, 'settings')
  await go(p, 'set-music')
  assert.equal(await p.evaluate(() => game().settings.music), false)
  // Center the kart between manual inputs so the short lap finishes faster.
  await p.evaluate(() => { game().settings.aids[0].steeringAssist = 2 })
  await go(p, 'back')
  await setup(p)
  await checkRaceSurface(p)
  await p.keyboard.down('ArrowUp')
  await p.waitForFunction(() => game().world.players[0].v > 20, null, launchWindow)
  const [a] = await snap(p)
  assert.equal(a.skin, 1)
  assert.equal(a.car, 1)
  assert.deepEqual(
    await p.evaluate(() => {
      const w = game().world
      return [w.track.id, w.level, w.laps]
    }),
    [1, 1, 1]
  )
  await p.waitForFunction(() => game().world.players[0].item > 0)
  const [pickup] = await snap(p)
  assert.ok(pickup.boxD >= 52 && pickup.boxD <= 68 && pickup.pickup > 0)
  await p.keyboard.press('Enter')
  await p.waitForFunction(() => game().world.players[0].item === 0)
  await p.keyboard.down('ArrowLeft')
  await p.waitForFunction(() => game().world.players[0].steer < -0.6)
  await p.keyboard.up('ArrowLeft')
  await p.keyboard.press('Escape')
  await wait(p, 'pause')
  await go(p, 'again')
  await wait(p, 'guide')
  await p.keyboard.press('Escape')
  await wait(p, 'pause')
  const frozen = await snap(p)
  await go(p, 'settings')
  await go(p, 'language')
  await go(p, 'language-en')
  await wait(p, 'settings')
  await go(p, 'back')
  await wait(p, 'pause')
  assert.equal(await p.locator('#modal [data-go=resume]').textContent(), 'Resume')
  assert.deepEqual(await snap(p), frozen, 'Switching languages must not advance or restart a paused race')
  await go(p, 'resume')
  await p.keyboard.up('ArrowUp')
  await p.keyboard.down('w')
  await waitForSoloReplay(p)
  await wait(p, 'results')
  const finished = await snap(p)
  assert.equal(await p.locator('#modal [data-go=again]').textContent(), 'Race again')
  assert.ok(finished[0].finish > 0)
  // Dispatch both button clicks in one task so a slow software renderer
  // cannot let the short clip expire while Playwright waits for stability.
  await p.evaluate(() => {
    document.querySelector('[data-go="replay-0"]').click()
    const skip = document.querySelector('#skip')
    if (game().screen !== 'replay' || skip.hidden) throw Error('No replay control')
    skip.click()
  })
  await wait(p, 'results')
  assert.deepEqual(await snap(p), finished)
  assert.equal(await p.locator('.standing').count(), 6)
  assert.equal(await p.locator('.standing.mine').count(), 1)
  // The event handler mounts the result, the next animation frame paints
  // the character. A fast replay skip may return before that first paint.
  await p.locator('.podium .champion.winner canvas[data-driver].shaded').waitFor({ state: 'visible' })
  const seed = await p.evaluate(() => game().world.seed)
  await go(p, 'again')
  await wait(p, 'guide')
  await go(p, 'back')
  await wait(p, 'results')
  await go(p, 'again')
  await go(p, 'race')
  assert.notEqual(await p.evaluate(() => game().world.seed), seed)
  await p.close()
  console.log(
    'Keyboard, opening bubble use, setup, paused language change, solo finish and fresh rematch passed'
  )
}
async function checkRoomLaunch(p, slot) {
  // Predictions advance independently. Both human karts must be moving
  // in a single frame on each page, even when one renderer starts late.
  try {
    await p.waitForFunction(() => {
      const { screen, world } = game()
      if (screen !== 'race' || !world) throw Error('Left the race before launch')
      const [a, b] = world.players
      return world.tick > 80 && a.v > 12 && b.v > 12 && !a.bot && !b.bot
    }, null, { timeout: 16000 })
  } catch (cause) {
    const state = await p.evaluate(() => {
      const { screen, world } = game()
      return { screen, seed: world?.seed, tick: world?.tick, speeds: world?.players.slice(0, 2).map(racer => racer.v) }
    })
    throw Error('Room launch stalled on seat ' + slot + ' ' + JSON.stringify(state), { cause })
  }
  await checkRaceSurface(p)
  const { local, seed, drivers, power, circuit } = await p.evaluate(() => {
    const { local, world } = game()
    const [a, b] = world.players
    return { local, seed: world.seed, drivers: [a.name, b.name, b.car, b.skin], power: world.power, circuit: world.track.id }
  })
  assert.deepEqual(local, [slot])
  assert.deepEqual(drivers, ['Loup', 'Ours', 7, 6])
  assert.deepEqual([power, circuit], [2, 0])
  return seed
}
async function network() {
  const [host, join] = await Promise.all([racePage(), racePage({ mobile: true })])
  const hostSetup = (async () => {
    await go(host, 'multi')
    await go(host, 'host')
    await host.fill('#name', 'Loup')
    await go(host, 'pick-laps-0')
    await go(host, 'browse-circuit')
    await go(host, 'pick-circuit-0')
    await go(host, 'pick-power-2')
    await go(host, 'launch')
    await wait(host, 'room')
    return host.innerText('.code')
  })()
  const joinSetup = (async () => {
    await go(join, 'language')
    await go(join, 'language-es')
    await wait(join, 'home')
    // Require a held pedal. Automatic gas could conceal a missed press.
    await go(join, 'settings')
    await go(join, 'tab-controls')
    await go(join, 'set-touchGas')
    await go(join, 'back')
    assert.equal(await join.evaluate(() => game().settings.touchGas), false)
    await go(join, 'multi')
  })()
  const [, code] = await Promise.all([joinSetup, hostSetup])
  await join.fill('#code', code)
  await go(join, 'join')
  await join.fill('#name', 'Ours')
  await go(join, 'browse-car')
  await go(join, 'pick-car-7')
  await go(join, 'browse-skin')
  await go(join, 'pick-skin-6')
  await go(join, 'launch')
  await wait(join, 'room')
  assert.match(await host.innerText('.commands'), /Manette/)
  assert.match(await join.innerText('.commands'), /Táctil/)
  // Keep the short race on the road without changing the input path under test.
  await Promise.all([host, join].map(p => p.evaluate(() => {
    game().settings.aids[0].steeringAssist = 2
  })))
  await go(host, 'start')
  await Promise.all([
    wait(host, 'race').then(() => host.keyboard.down('ArrowUp')),
    wait(join, 'race').then(() => pressTouchControl(join, 'gas')),
  ])
  const [hostSeed, joinSeed] = await Promise.all([host, join].map(checkRoomLaunch))
  assert.equal(hostSeed, joinSeed)
  await Promise.all(
    [host, join].map((p) =>
      p.waitForFunction(() => game().screen === 'results', null, { timeout: 85000 })
    )
  )
  const [result, joined] = await Promise.all([snap(host), snap(join)])
  assert.ok(result[0].finish > 0 && result[1].finish > 0)
  assert.deepEqual(result, joined)
  await Promise.all([join.mouse.up(), host.keyboard.up('ArrowUp')])
  await Promise.all([go(host, 'return'), go(join, 'return')])
  await Promise.all([wait(join, 'race'), go(host, 'start')])
  await Promise.all([host.close(), join.waitForFunction(() => game().world.players[0].bot)])
  await join.close()
  console.log(
    'Two browser sessions completed one room race, identical results, rematch and bot takeover passed'
  )
}
async function graphics(shard) {
  const shardCircuits = [...circuits.keys()].filter(circuit =>
    !shard || circuit % shard.total === shard.index - 1)
  // Fixed non-circuit checks run once across the shard matrix. Order the
  // groups so round-robin assignment balances the 3-way CI shards while any
  // shard total still covers every check exactly once.
  const fixedChecks = ['fallbackPage', 'replay', 'pickup', 'initial', 'canvas']
  const checks = !shard || shard.total === 1
    ? fixedChecks
    : fixedChecks.filter((_, i) => i % shard.total === shard.index - 1)
  const hasCheck = name => checks.includes(name)
  const p = await page()
  if (hasCheck('pickup')) await p.evaluate(pickupVisibility)
  const results = await p.evaluate(async ({ shardCircuits, checks }) => {
    const { render, loadScene } = game().graphics
    await loadScene()
    const { createGame, step } = await import('/game.js')
    const overlay = document.querySelector('#race')
    overlay.width = 480
    overlay.height = 264
    overlay.hidden = false
    document.querySelector('#home').hidden = true
    const readings = []
    const colors = (pixels, row, from = 0, to = row) => {
      const shades = new Set()
      for (let y = 0; y < pixels.length / (4 * row); y += 8)
        for (let x = from; x < to; x += 8) {
          const i = 4 * (y * row + x)
          shades.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2])
        }
      return shades.size
    }
    const { circuits, items, itemVerbs, tournis } = await import('/track.js')
    for (const circuit of shardCircuits) {
      const w = createGame(102 + circuit, { circuit, power: 2 }, [
        { skin: circuit, car: circuit },
        { skin: 6, car: 7 },
      ])
      w.tick = -420
      render(w, [0], {}, false)
      w.tick = 260
      for (const [i, racer] of w.players.entries()) {
        racer.d = w.track.zones[0].d + 20 + i * 3
        racer.v = 83
        Object.assign(racer, {
          item: i + 7,
          reserve: i + 1,
          spare: 1,
          boost: 32,
          magnet: 40,
          shield: 25,
          trail: 64,
          storm: 30,
        })
      }
      render(w, [0, 1], {}, false)
      const canvas = document.querySelector('#world')
      const gl = canvas.getContext('webgl2')
      const pixels = new Uint8Array(4 * canvas.width * canvas.height)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const half = canvas.width / 2
      for (let slot = 0; slot < 2; slot++)
        readings.push([gl.getError(), colors(pixels, canvas.width, slot * half, (slot + 1) * half)])
    }
    const gl = document.getElementById('world').getContext('webgl2')
    const different = (a, b) => a.reduce((n, x, i) => n + (Math.abs(x - b[i]) > 25), 0)
    const check = name => checks.includes(name)
    // Match pose and seed between comparisons. Read the scene without the HUD.
    const { sky, water, glacier, express, scenic, reformTick } = await import('/branches.js')
    const { rain, sandstorm, frost, blizzard, fire, fog } = await import('/weather.js')
    const c = overlay.getContext('2d')
    const split = [0, 1]
    let air, race, driver, first, photo
    function makeAir() {
      if (air) return
      air = createGame(486, { circuit: 3, power: 2 }, [{ skin: 7, car: 7 }])
      const launch = air.track.rings[0]
      Object.assign(air.players[0], {
        v: 74,
        x: launch.x,
        d: launch.d + 28,
        jump: 226,
        air: 274,
        glide: 0,
        rings: 1,
        magnet: 26,
      })
      air.tick = 417
    }
    async function makeRace() {
      if (race) return
      const { scatter } = await import('/challenges.js')
      race = createGame(812, { circuit: 0 }, [{}])
      driver = race.players[0]
      race.tick = 546
      Object.assign(driver, { v: 48, d: race.nextBall, x: 0 })
      scatter(race)
      Object.assign(race.ball, { d: driver.d + 17, x: 0.28, y: 0.85 })
    }
    async function makeReplay() {
      if (first) return
      const { cameraRoll, replayAt, showLength } = await import('/replay.js')
      // Start the replay on the upper branch and finish it on the common road.
      const last = createGame(541, { circuit: 0, laps: 1 }, [{}])
      const tape = cameraRoll(last, [0])
      last.tick = 310
      Object.assign(last.players[0], { d: last.end - 92, v: 51, route: express, tether: false })
      while (!last.done && last.tick < 510) {
        step(last, [{ gas: 1 }])
        tape.capture()
      }
      const [clip] = tape.cut()
      if (!clip) throw Error('Missing finish clip')
      first = replayAt(last, clip, 0)
      photo = replayAt(last, clip, showLength)
    }
    if (check('initial')) {
      makeAir()
      render(air, [0], {}, false)
      if (!document.querySelector('#world')) throw Error('Gliding lost WebGL')
      // Compare steering at a fixed tick, then advance the same driver
      // through the pickup animation without changing the steering.
      await makeRace()
      const capture = (steer, tick) => {
        race.tick = tick
        Object.assign(driver, { steer, lateral: steer * 1.4 })
        render(race, [0], {}, false)
        const data = new Uint8Array(160 * 180 * 4)
        gl.readPixels(
          Math.floor(gl.canvas.width / 2) - 80,
          Math.floor(gl.canvas.height * 0.12),
          160,
          180,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          data
        )
        return data
      }
      const yaw = different(capture(-1, 546), capture(1, 546))
      Object.assign(driver, { pickup: 546, item: 5 })
      const pickup = different(capture(0, 546), capture(0, 562))
      if (gl.getError() || yaw < 1000 || pickup < 400)
        throw new Error('Unavailable chassis or pickup animation: ' + yaw + ' ' + pickup)
    }
    const draw = (w, { local = [0], reel, fallback = false } = {}) => {
      render(w, local, {}, false, false, reel)
      if (!c.getTransform().isIdentity) throw Error('Unbalanced drawing stack')
      if (!fallback && (!gl.canvas.isConnected || gl.canvas.hidden || gl.isContextLost()))
        throw Error('Unexpected WebGL fallback on circuit ' + w.track.id)
      const { width, height } = fallback ? overlay : gl.canvas
      const stacked = width < height
      const sw = stacked ? width : width / local.length
      const sh = stacked ? height / local.length : height
      return local.map((_, i) => {
        const x = stacked ? 0 : i * sw
        const y = stacked ? i * sh : 0
        const pixels = fallback
          ? c.getImageData(x, y, sw, sh).data
          : new Uint8Array(sw * sh * 4)
        if (!fallback) {
          gl.readPixels(x, height - y - sh, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          if (gl.getError()) throw Error('WebGL readback failed on circuit ' + w.track.id)
        }
        if (colors(pixels, sw) < 50) throw Error('Empty seat ' + i + ' on circuit ' + w.track.id)
        return pixels
      })
    }
    const diverge = (w) => {
      // At the crest both slopes vanish. Pitch alone cannot pass this check.
      const { start, end } = w.track.forks[0]
      for (const r of w.players.slice(0, 2))
        Object.assign(r, { d: (start + end) / 2, v: 69, x: 0, route: r.id ? scenic : express })
    }
    const changed = (label, a, b, fraction) => {
      const delta = different(a, b) / a.length
      if (a.length !== b.length || delta < fraction)
        throw Error(label + ' had insufficient visual change (' + delta + ')')
    }
    const brightness = (a) => a.reduce((n, v, i) => n + (i % 4 === 3 ? 0 : v), 0) / (a.length * 0.75)
    const { tossTicks, dizzyTicks } = await import('/fizz.js')
    function bonuses(fallback) {
      const w = createGame(61, { circuit: 0 }, [{}, {}])
      w.tick = 342
      const [a, b] = w.players
      Object.assign(a, { d: 62, v: 51, x: -.16 })
      Object.assign(b, { d: 76, v: 51, x: .18 })
      const single = () => draw(w, { fallback })[0]
      const quiet = single()
      Object.assign(a, { target: 2, lob: tossTicks / 2 })
      changed('Flying bottle', quiet, single(), .00008)
      const text = c.fillText
      const labels = [new Set(), new Set()]
      c.fillText = function (str, x, y, ...rest) {
        const pixel = this.getTransform().transformPoint({ x, y })
        const seat = overlay.width < overlay.height ? pixel.y >= overlay.height / 2 : pixel.x >= overlay.width / 2
        if (['EN RÉSERVE', 'BONUS', 'DOUBLE BONUS', 'TURBO BONUS !'].includes(str)) {
          const width = overlay.width < overlay.height ? overlay.width : overlay.width / 2
          if (pixel.x % width < width * .64) throw Error('Pickup crossed into the racing line')
        }
        labels[+seat].add(String(str))
        text.call(this, str, x, y, ...rest)
      }
      const both = () => {
        for (const s of labels) s.clear()
        return draw(w, { local: split, fallback })
      }
      const expect = (n, ...required) => {
        for (const str of required)
          if (!labels[n].has(str)) throw Error('Missing bonus label for seat ' + n + ' (' + str + ')')
      }
      try {
        Object.assign(a, { item: 2, reserve: tournis, spare: 3, pickup: 332, activeSince: 310 })
        Object.assign(b, { item: 1, activeSince: 335, pickup: 335 })
        both()
        expect(0, items[2], itemVerbs[2], 'ENTRÉE / F', '2', '3', items[3], 'EN RÉSERVE')
        expect(1, 'ESPACE', itemVerbs[1], 'Tournis en vue !', 'BONUS')
        if (labels[0].has('Tournis en vue !') || labels[1].has('EN RÉSERVE'))
          throw Error('Crossed bonus notifications in split screen')
        Object.assign(a, { item: tournis, reserve: 3, spare: 0, activeSince: 339 })
        both()
        expect(0, items[tournis], 'Patiente…')
        if (labels[0].has(itemVerbs[tournis])) throw Error('Prompt during a throw')
        Object.assign(a, { target: 0, lob: 0 })
        const [, before] = both()
        expect(0, items[tournis], itemVerbs[tournis])
        expect(1, 'BONUS')
        if (labels[0].has('EN RÉSERVE') || labels[1].has('Tournis en vue !'))
          throw Error('Stale pickup or incoming bottle message')
        if (fallback) {
          b.dizzy = dizzyTicks(b) - .01
          const [, start] = both()
          if (different(before, start) > .03 * start.length)
            throw Error('Infinitesimal sway switched the Canvas renderer')
        }
        b.dizzy = dizzyTicks(b) - 24
        const [, after] = both()
        changed('Tournis impact', before, after, .015)
        b.dizzy = 0
        Object.assign(a, { activeSince: 332, item: 6 })
        both()
        expect(0, 'DOUBLE BONUS')
        Object.assign(a, { fx: 'reserve', stamp: a.pickup })
        both()
        expect(0, 'EN RÉSERVE', items[a.reserve])
        if (labels[0].has('DOUBLE BONUS')) throw Error('Promoting an item counted as a second pickup')
        Object.assign(a, { fx: 'overflow', spare: 2 })
        both()
        expect(0, 'TURBO BONUS !', items[a.item], itemVerbs[a.item], '2', '3')
        if (labels[0].has('EN RÉSERVE')) throw Error('Full stack announced an unearned reserve item')
      } finally {
        delete c.fillText
      }
    }
    // Small fixed targets stay below the renderer's adaptive resolution floor.
    for (const circuit of shardCircuits) {
      overlay.width = circuit < 3 ? 320 : 176
      overlay.height = circuit < 3 ? 176 : 320
      const w = createGame(13421 + circuit, { circuit, power: 2, laps: 3 }, [{}, {}])
      const { weather, tunnels } = w.track
      w.tick = 541
      const [a, b] = w.players
      const front = weather[0]
      front.type = [rain, sandstorm, frost, blizzard, fire, fog][circuit] ?? front.type
      w.track.tunnels = []
      Object.assign(a, { d: (front.start + front.end) / 2, v: 69, x: 0 })
      const [storm] = draw(w)
      w.track.weather = []
      changed('Weather ' + front.type, storm, draw(w)[0], 0.06)
      diverge(w)
      const [upper, lower] = draw(w, { local: split })
      changed('Split routes on ' + circuits[circuit], upper, lower, 0.08)
      if (circuit === 0) {
        b.d = -12
        const [normal] = draw(w)
        a.rescue = reformTick + 7
        const [falling] = draw(w)
        a.rescue = Math.floor(reformTick / 2)
        const [reforming] = draw(w)
        changed('Falling kart', normal, falling, 0.004)
        changed('Rebuilding kart', normal, reforming, 0.004)
        changed('Recovery phases', falling, reforming, 0.004)
        a.rescue = 0
      }
      const place = (p, kind, altitude, offset) => {
        const f = w.track.voyages.find((leg) => leg.kind === kind)
        if (!f) throw Error('Missing voyage on ' + circuits[circuit])
        Object.assign(p, {d:offset ? f.start+offset : (f.start+f.end)/2,route:kind,altitude})
      }
      place(a,sky,2.3)
      place(b,water,-1.1)
      const [flight,dive] = draw(w, {local:split})
      changed('Open air and submerged approaches in split screen',flight,dive,.35)
      place(b,water,2.4)
      const [,surfacing] = draw(w, {local:split})
      changed('Vertical steering',dive,surfacing,.08)
      place(a,glacier,0,78)
      place(b,glacier,0)
      const [ice,snow] = draw(w, {local:split})
      changed('Glacier and flight',ice,flight,.25)
      changed('Glacier and dive',snow,dive,.25)
      a.altitude=b.altitude=0
      w.track.tunnels = tunnels
      if (!tunnels?.length) throw Error('Missing tunnel on ' + circuits[circuit])
      const { start, end } = tunnels[0]
      // Cross the portal in simulation. Afterglow follows the driver's clock.
      Object.assign(a, { d: (start + end) / 2 - 10, route: 0 })
      Object.assign(b, { d: end - 0.2, route: 0 })
      for (let i = 0; i < 10; i++) step(w, [{ gas: 1 }, { gas: 1 }])
      if (!b.dazzle || a.dazzle) throw Error('Exit exposure leaked between seats')
      const [inside, outside] = draw(w, { local: split })
      if (brightness(outside) - brightness(inside) < 18)
        throw Error('Missing tunnel contrast on ' + circuits[circuit])
      if (circuit === 0) {
        b.dazzle = 0
        const [, recovered] = draw(w, { local: split })
        if (brightness(outside) - brightness(recovered) < 8)
          throw Error('Missing tunnel exit bloom')
      }
    }
    if (check('replay')) {
      await makeReplay()
      await makeRace()
      const opening = draw(first.world, { reel: first })[0]
      changed('Replay camera', opening, draw(first.world)[0], 0.05)
      changed('Photo finish', opening, draw(photo.world, { reel: photo })[0], 0.08)
      // A WebGL showroom frame has no HUD. It must erase every previous
      // driver marker, panel and separator, then leave the overlay alone.
      const { previewKart } = await import('/exhibit.js')
      const preview = previewKart(null, driver, race, 0, overlay.width / overlay.height)
      let cleared = 0
      const clear = c.clearRect
      c.clearRect = function (x, y, width, height) {
        cleared += width * height
        clear.call(this, x, y, width, height)
      }
      function showroom() {
        cleared = 0
        render(preview, [0], {}, false)
        if (c.getImageData(0, 0, overlay.width, overlay.height).data.some(Boolean))
          throw Error('Stale HUD on the showroom preview')
      }
      try {
        render(race, [0], {}, false)
        showroom()
        if (!cleared || cleared >= overlay.width * overlay.height) throw Error('Expected a bounded HUD clear')
        showroom()
        if (cleared) throw Error('Repeated clear of an empty HUD')
        bonuses(false)
        showroom()
        render(race, split, { hudScale: 125, mapScale: 140 }, false)
        showroom()
      } finally {
        delete c.clearRect
      }
    }
    // Simulate a driver rejecting a new target on resize. Both seats
    // must be repainted immediately and retain a balanced drawing stack.
    gl.checkFramebufferStatus = () => gl.FRAMEBUFFER_INCOMPLETE_ATTACHMENT
    overlay.width = 836
    overlay.height = 440
    if (check('canvas')) {
      await makeRace()
      makeAir()
      await makeReplay()
      render(race, [0, 1], {}, false)
      if (
        document.querySelector('#world') ||
        !c.getTransform().isIdentity ||
        [42, 688].some((x) => c.getImageData(x, 4, 1, 1).data[3] !== 255)
      )
        throw Error('Lost split viewport after GPU failure')
      const branches = createGame(14, { circuit: 0, laps: 1 }, [{}, {}])
      branches.tick = 455
      diverge(branches)
      const [upper, lower] = draw(branches, { local: split, fallback: true })
      changed('Canvas routes', upper, lower, 0.05)
      bonuses(true)
      draw(first.world, { reel: first, fallback: true })
      render(air, [0], {}, false)
    }
    for (const circuit of shardCircuits) {
      const w = createGame(281, { circuit, power: 2 }, [{ skin: 7, car: 7 }])
      for (const tick of [-331, 425]) {
        w.tick = tick
        w.players[0].d = 112
        render(w, [0], {}, false)
        if (c.getImageData(100, 100, 1, 1).data[3] !== 255) throw Error('Missing fallback image')
      }
    }
    return readings
  }, { shardCircuits, checks })
  assert.ok(
    results.length === 2 * shardCircuits.length && results.every(([err, shades]) => !err && shades > 300),
    JSON.stringify(results)
  )
  await p.close()
  if (hasCheck('fallbackPage')) {
    const fallback = await page(false,true)
    await setup(fallback)
    await fallback.keyboard.down('ArrowUp')
    await fallback.waitForFunction(() => game().world.tick > -158)
    await fallback.keyboard.up('ArrowUp')
    assert.equal(
      await fallback.evaluate(
        () =>
          !document.querySelector('#world') &&
          document.querySelector('#race').getContext('2d').getImageData(100, 100, 1, 1).data[3] === 255
      ),
      true
    )
    await fallback.close()
  }
  console.log('Weather, routes, recovery, tunnels, replay, split views and Canvas fallback passed')
}
const suiteRunners = {
  graphics: () => graphics(cli.graphicsShard),
  orbit: () => orbitCanvasBrowser({ page: orbitPage }),
  pad: () => padBrowser({ page, go, wait }),
  preferences: () => preferencesBrowser({ page, go, wait }),
  reports: () => reportsBrowser({ page, go, wait }),
  bindings: () => bindingBrowser({ page, go, wait }),
  tilt: () => tiltBrowser({ page, go, wait }),
  director: () => replayBrowser({ page, go, wait }, cli.webgl),
  session: () => sessionBrowser({ page, go }),
  loading: () => loadingBrowser({ page, go, wait }),
  selection: () => selectionBrowser({ page, go, wait }),
  briefing: () => briefingBrowser({ page, go, wait }),
  rules: () => raceRulesBrowser({ page, go, wait }),
  expansion: () => expansionBrowser({ page: racePage, go, wait }),
  split: () => split(),
  solo: () => solo(),
  network: () => network(),
}
async function runBrowserTests() {
  const serverClock = cli?.suites.some(name => name === 'network' || name === 'expansion')
    ? scaledClock(serverClockScale)
    : undefined
  ;({ browser, server, url, close } = await browserSession({ clock: serverClock }))
  server.on('request', (req) => {
    if (req.url.split('?')[0] === '/art/social.jpg') errors.push('Unexpected preview download')
  })
  try {
    if (uhd) await uhdBrowser({ page, go, wait, errors }, uhd)
    else {
      // Each scenario owns one software GPU. The multiplayer scenario runs both
      // browsers together and verifies that the server and both clients agree.
      for (const name of cli.suites) await suiteRunners[name]()
    }
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
}
if (cli?.list) console.log(suiteNames.join('\n'))
else await runBrowserTests()
