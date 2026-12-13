// One real Chrome profile, game binaries and online controls. The process
// meter observes Chrome and descendants only, never the driver or server.
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { circuits, gridSize, minRacers, maxRacers, hz, maxLaps } from '../public/track.js'
import { definitions } from '../public/visual-options.js'
import { profileKey } from '../public/profile-storage.js'
import { shadowEdge } from '../public/lighting.js'
import { buildClient } from './client.js'
import { launchProfile } from './browser-session.js'
import { localServer } from './local-server.js'
import { footprint, graphics, telemetry, transfers } from './client-metrics.js'
import { linuxMeter } from './linux-meter.js'
import { windowsMeter } from './windows-meter.js'
import { countViews, measureFrames, uhdView } from './frame-meter.js'

const clientMeter = { linux: linuxMeter, win32: windowsMeter }[process.platform]
const views = {
  uhd: uhdView,
  // Stay below the game's adaptive resolution floor on software renderers.
  compact: { viewport: { width: 576, height: 324 }, deviceScaleFactor: 1 },
  desktop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  laptop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
}

function configuration() {
  const ranges = {
    circuit: [5, 0, circuits.length - 1], racers: [gridSize, minRacers, maxRacers],
    seed: [12345, 0, 0xffffffff], seconds: [30, 2, 90], idle: [5, 1, 60], warmup: [5, 1, 30],
  }
  const options = Object.fromEntries(Object.keys(ranges).map(key => [key, { type: 'string' }]))
  options.native = { type: 'boolean', default: false }
  options.view = { type: 'string', default: 'uhd' }
  const { values } = parseArgs({ options })
  if (!Object.hasOwn(views, values.view)) throw RangeError('Unknown --view')
  const config = Object.fromEntries(Object.entries(ranges).map(([name, [defaultValue, min, max]]) => {
    const x = +(values[name] ?? defaultValue)
    if (!Number.isInteger(x) || x < min || x > max) throw RangeError('Invalid --' + name)
    return [name, x]
  }))
  return { ...config, view: values.view, native: values.native }
}

async function run(profile, context, server, url, options) {
  const page = context.pages()[0] ?? await context.newPage()
  const browser = context.browser()
  const cdp = await browser.newBrowserCDPSession()
  const probe = await context.newCDPSession(page)
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const pid = processInfo.find(p => p.type === 'browser').id
  const { gpu } = await cdp.send('SystemInfo.getInfo').catch(() => ({}))
  const network = transfers(server)
  const race = telemetry(page)
  const go = act => page.locator('[data-go="' + act + '"]:visible').first().click()
  const settings = {
    settings: { aids: [{ autoGas: true, steeringAssist: 2, autoDrift: true, autoUse: true }, {}] },
    options: { circuit: options.circuit, laps: maxLaps, power: 2, racers: options.racers },
  }
  // Keep all pixels and full shading in fixed-resolution comparisons,
  // including when an overloaded device would normally resize mid-race.
  if (options.native) settings.settings.definition = definitions.findIndex(mode => mode.floor === 0)
  await page.addInitScript(({ key, settings }) => {
    if (location.protocol === 'http:' && !localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify(settings))
  }, { key: profileKey, settings })
  const meter = await clientMeter(pid)
  const result = {
    options, circuit: circuits[options.circuit], browser: browser.version(), node: process.version,
    platform: process.platform, ...graphics(gpu), sampled: new Date().toISOString(),
  }
  async function sample(name, task) {
    await meter.start()
    // Exclude the previous sample's diagnostics from steady-state traffic.
    if (name === 'race') network()
    const start = performance.now()
    const extra = await task()
    const traffic = network()
    const elapsed = (performance.now() - start) / 1000
    const measured = await meter.stop()
    result[name] = {
      ...measured, ...extra, network: { ...traffic, seconds: elapsed },
      js: await probe.send('Runtime.getHeapUsage'), ...footprint(profile),
    }
  }
  const idle = () => delay(options.idle * 1000)
  try {
    await sample('blank', idle)
    let viewCount
    for (const step of ['cold', 'warm']) {
      if (step === 'warm') {
        await page.goto('about:blank')
        await delay(500)
        network()
      }
      await sample(step, async () => {
        const begin = performance.now()
        await page.goto(url)
        await page.locator('html[data-language] [data-go=multi]').waitFor()
        const menuMs = performance.now() - begin
        viewCount = await page.evaluateHandle(countViews)
        return { menuMs }
      })
      if (step === 'cold') await sample('menu', idle)
      await sample(step + 'Launch', async () => {
        const begin = performance.now()
        await go('multi')
        await go('host')
        await go('launch')
        await page.locator('.code').waitFor()
        const lobbyMs = performance.now() - begin
        const prior = race().generation
        await go('start')
        await page.locator('body.playing #race:not([hidden])').waitFor()
        await page.keyboard.down('ArrowUp')
        const playingMs = performance.now() - begin
        const limit = performance.now() + 30000
        let state
        do {
          if (performance.now() > limit) throw Error('Server warmup timed out')
          await delay(15)
          state = race()
        } while (state.generation <= prior || !(state.ack > 0 && state.tick >= options.warmup * hz))
        if (state.generation !== prior + 1 || state.seed !== options.seed ||
            state.racers !== options.racers || state.options.circuit !== options.circuit)
          throw Error('Different race settings')
        const audio = await page.locator('[data-go=sound]').getAttribute('aria-label')
        if (audio !== 'Couper le son') throw Error('Audio did not start')
        return { lobbyMs, playingMs, state, audio }
      })
      if (step === 'warm') break
      await sample('race', async () => {
        const before = race()
        const { viewport, deviceScaleFactor } = views[options.view]
        const frames = await page.evaluate(measureFrames, {
          seats: 1, ms: options.seconds * 1000, viewCount,
          width: viewport.width * deviceScaleFactor, height: viewport.height * deviceScaleFactor,
        })
        if ((options.native || options.view !== 'compact') && frames.shadowViews[shadowEdge] !== frames.frames)
          throw Error('Compact shading in a full quality measurement')
        const after = race()
        if (after.generation !== before.generation || after.done || !(after.ack > before.ack))
          throw Error('Race restarted or inputs stalled')
        return { frames, before, after, ticks: after.tick - before.tick, updates: after.count - before.count }
      })
      const { race: sampleRace } = result
      sampleRace.ticksPerSecond = sampleRace.ticks / sampleRace.network.seconds
      sampleRace.updatesPerSecond = sampleRace.updates / sampleRace.network.seconds
      await page.keyboard.up('ArrowUp')
    }
    race()
    return result
  } finally {
    await meter.close()
  }
}

async function measure(options) {
  if (!clientMeter) throw Error('The client meter requires Linux or Windows')
  const profile = await mkdtemp(join(tmpdir(), 'turbo-tails-perf-'))
  try {
    const { server, url } = await localServer({ client: await buildClient(), seedSource: () => options.seed })
    try {
      const context = await launchProfile(profile, { ...views[options.view], locale: 'fr-CA' })
      try {
        return await run(profile, context, server, url, options)
      } finally {
        await context.close()
      }
    } finally {
      server.close()
    }
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}

console.log(JSON.stringify(await measure(configuration()), null, 2))
