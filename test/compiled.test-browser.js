import assert from 'node:assert/strict'
import { browserSession } from '../scripts/browser-session.js'
import { buildClient } from '../scripts/client.js'
import { groundPairs } from '../scripts/ground-pairs.js'
import { regionFor, scenery } from '../public/artwork.js'
import { circuitNames } from '../public/playlist.js'
import { demoBrowser } from './demo-browser.js'
import { languageBrowser } from './language-browser.js'
import { frenchPage, waitForLanguage } from './page-session.js'

// Software WebGL may need several frames per shader pass. Only a higher
// percentage of actual work completed earns another watchdog interval.
const stallMs = 30_000
async function waitForPreview(page, atlas, downloads, errors) {
  const stage = '.stage:not(.warming)'
  let last = { percent: 0 }
  try {
    while (last.percent < 100) {
      const step = await page.waitForFunction(({ stage, percent }) => {
        if (document.querySelector(stage)) return { percent: 100, phase: 'display' }
        const gauge = document.querySelector('.priming [role=progressbar]')
        const value = Number(gauge?.getAttribute('aria-valuenow'))
        if (Number.isInteger(value) && value > percent && value <= 100)
          return { percent: value, phase: document.querySelector('.priming [role=status]')?.textContent, ...resources() }
      }, { stage, percent: last.percent }, { timeout: stallMs })
      last = await step.jsonValue()
      await step.dispose()
    }
    await page.locator(stage).waitFor({ timeout: stallMs })
  } catch (cause) {
    const state = { last, atlasReceived: downloads.has(atlas), images: downloads.size, errors: errors.length }
    throw Error('Compiled preview stalled ' + JSON.stringify(state), { cause })
  }
}

// Exercise the exact compiled page and worker. No source imports or game
// references are available in this browser, including on a cold selection.
const [, { baseline: referenceGround }] = (await groundPairs())[0]
const client = await buildClient()
const { browser, url, close } = await browserSession({ client })
const gate = Promise.withResolvers()
async function compiledMain() {
  const page = await frenchPage(browser, {
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 0.25,
  })
  const errors = []
  const downloads = new Set()
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    const { origin, protocol, pathname: path } = new URL(response.url())
    if (response.status() >= 400) errors.push(path)
    if (protocol !== 'blob:' && origin === url && path !== '/' && path !== '/favicon.ico' &&
      !response.headers()['cache-control']?.includes('immutable'))
      errors.push('Missing fingerprint ' + path)
    if (path.endsWith('.avif')) {
      if (downloads.has(path)) errors.push('Repeated image ' + path)
      downloads.add(path)
    }
  })
  await page.addInitScript(reference => {
    // Check what actually reaches the browser in the split ESM bundle.
    // Both stages must match the compiler used by the offline GPU check.
    const missing = new Set(reference)
    const prototype = window.WebGL2RenderingContext?.prototype
    if (prototype) {
      const submit = prototype.shaderSource
      prototype.shaderSource = function (shader, source) {
        if (this.canvas.id === 'world') missing.delete(source)
        return submit.call(this, shader, source)
      }
    }
    window.groundMatches = () => !missing.size
    const contexts = new Set(), urls = new Set(), workers = new Set()
    let hud = 0
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
      const context = get.call(this, kind, ...options)
      if (context && kind === 'webgl2') contexts.add(context)
      if (context && kind === '2d' && this.id === 'race') hud++
      return context
    }
    const make = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = data => {
      const url = make(data)
      urls.add(url)
      return url
    }
    URL.revokeObjectURL = url => {
      urls.delete(url)
      revoke(url)
    }
    let peak = 0
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        workers.add(this)
        peak = Math.max(peak, workers.size)
      }
      terminate() {
        workers.delete(this)
        super.terminate()
      }
    }
    window.resources = () => ({
      contexts: contexts.size,
      hud,
      live: [...contexts].filter(gl => !gl.isContextLost()).length,
      urls: urls.size,
      workers: workers.size,
      peak,
    })
  }, referenceGround)
  const atlas = '/art/' + scenery[regionFor(0)][0] + '.avif'
  const intercepted = Promise.withResolvers()
  await page.route(target => target.origin === url && target.pathname === atlas, async route => {
    intercepted.resolve()
    await gate.promise
    await route.continue()
  })
  await page.goto(url)
  await waitForLanguage(page)
  const cold = await page.evaluate(() => {
    document.querySelector('[data-go=quick]').click()
    const stage = document.querySelector('.stage.warming')
    const kart = () => document.querySelector('.car .lane-name b').textContent
    const before = kart()
    document.querySelector('[data-go=cycle-car-next]').click()
    return !('game' in window) && stage?.isConnected && before !== kart()
  })
  assert.ok(cold, 'The selector must respond while the first region is still pending')
  const timer = setTimeout(() => intercepted.reject(Error('Missing gated request ' + atlas)), stallMs)
  await intercepted.promise
  clearTimeout(timer)
  gate.resolve()
  await waitForPreview(page, atlas, downloads, errors)

  const showroom = await page.evaluate(() => ({
    webgl: !!document.querySelector('#world:not([hidden])'), hud: resources().hud,
    visible: !!document.querySelector('#race').clientWidth,
  }))
  if (showroom.webgl) assert.ok(await page.evaluate(() => groundMatches()), 'Ground shader text differs from GPU proof')
  assert.equal(showroom.hud, showroom.webgl ? 0 : 1)
  assert.equal(showroom.visible, !showroom.webgl)
  const rounds = []
  for (let i = 0; i < 2; i++) {
    const { names, ...counts } = await page.evaluate(async count => {
      const stage = document.querySelector('.stage')
      const next = document.querySelector('[data-go=cycle-circuit-next]')
      const names = []
      for (let n = 0; n < count; n++) {
        names.push(document.querySelector('.circuit .lane-name b').textContent)
        next.click()
        await new Promise(requestAnimationFrame)
      }
      if (!stage.isConnected || !next.isConnected) throw Error('The circuit rail was replaced')
      const { contexts, urls } = resources()
      return { names, contexts, urls, canvases: document.querySelectorAll('canvas').length }
    }, circuitNames.length)
    assert.deepEqual(names, circuitNames)
    rounds.push(counts)
  }
  assert.deepEqual(rounds[1], rounds[0])
  for (const name of scenery.flat()) assert.ok(downloads.has('/art/' + name + '.avif'), name)
  const go = key => page.locator('[data-go="' + key + '"]:visible').first().click()
  await go('launch')
  await go('race')
  await page.locator('body.playing #race:not([hidden])').waitFor()
  await page.waitForFunction(() => resources().hud === 1)
  const released = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))
    return { ...resources(), width: document.querySelector('#race').width }
  })
  assert.deepEqual(released, { contexts: rounds[0].contexts, live: 0, urls: 0, workers: 0, peak: 1, hud: 1, width: 0 })
  assert.deepEqual(errors, [])
  console.log('Bundled cold selection, repeated circuit changes, race launch and teardown passed')
  await page.close()
}
try {
  await Promise.all([
    compiledMain(),
    languageBrowser(browser, url),
    demoBrowser(browser, url, client),
  ])
} finally {
  gate.resolve()
  await close()
}
