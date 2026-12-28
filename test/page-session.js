import assert from 'node:assert/strict'
import { demoPageDescription, homePageDescription, homeSocialImageAlt } from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { metaFields } from '../scripts/preview.js'

// Check the response seen by a crawler and the live head after language changes.
export function checkPreviewText(html, code, localPlay = false) {
  const meta = metaFields(html)
  const column = Object.keys(languages).indexOf(code)
  const description = localPlay ? demoPageDescription : homePageDescription
  assert.equal(html.match(/property="og:locale"/g)?.length, 1)
  assert.equal(meta['og:locale'], { fr: 'fr_CA', en: 'en_CA', es: 'es_ES' }[code])
  for (const key of ['description', 'og:description', 'twitter:description'])
    assert.equal(meta[key], description[column], key)
  for (const key of ['og:image:alt', 'twitter:image:alt'])
    assert.equal(meta[key], homeSocialImageAlt[column], key)
  return meta
}

// Keep French text assertions independent of the machine running the suite.
export const frenchPage = (browser, options) => browser.newPage({ ...options, locale: 'fr-CA' })
export const waitForLanguage = page => page.locator('html[data-language]').waitFor({ state: 'attached' })

export async function pressTouchControl(p, key) {
  const control = p.locator('#touch [data-action=' + key + ']')
  await control.waitFor({ state: 'visible' })
  const box = await control.boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.locator('#touch [data-action=' + key + '].down').waitFor({ state: 'visible' })
}

export function parseShard(value, flag = '--shard') {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value)
  const index = Number(match?.[1]), total = Number(match?.[2])
  if (!match || !Number.isSafeInteger(index) || !Number.isSafeInteger(total) || index > total)
    throw Error('Invalid ' + flag + ' value: ' + value)
  return { index, total }
}

// Skip profile edits when a test needs the shared circuit and rules.
export async function advanceToRaceSetup(page, go) {
  await go(page, 'launch')
  await go(page, 'launch')
}

export async function checkSplitStep(page, step) {
  const driver = ['#name', '.skin', '.car']
  const shared = ['.map', '.raceOptions', '[data-go=rules]', '[data-go=playlist]']
  const common = ['[data-go=random]', '[data-go=launch]']
  const modal = page.locator('#modal[open][data-screen=setup]')
  const state = await modal.evaluate((el, selectors) => ({
    current: Array.from(el.querySelectorAll('ol.slots .on[aria-current=step]'), node => node.dataset.step),
    controls: selectors.flatMap(selector => Array.from(el.querySelectorAll(selector), () => selector)),
  }), [...driver, ...shared, ...common, '.slots button'])
  assert.deepEqual(state, { current: [String(step)], controls: [...(step === 2 ? shared : driver), ...common] })
}

// Advance the page clock by one step on each game frame. Offline races derive
// simulation catch-up from the frame timestamp; other animation callbacks keep
// real timestamps so menus and loading still wait for actual paints.
export async function accelerateClock(page, step = 250) {
  await page.addInitScript((step) => {
    const nativeNow = performance.now.bind(performance)
    const request = window.requestAnimationFrame.bind(window)
    let offset = 0
    performance.now = () => nativeNow() + offset
    window.requestAnimationFrame = (callback) => request((time) => {
      const game = callback.name === 'frame'
      if (game) offset += step
      callback(game ? time + offset : time)
    })
  }, step)
}

// Replace only the entry point on a test page. Exercise the same factory as
// a normal launch without rewriting application code or bundling test hooks.
export async function observeSession(page, seed) {
  if (seed !== undefined) await page.addInitScript(value => {
    window.testSeedSource = () => value
  }, seed)
  return page.route('**/main.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `import { createSession } from './session.js'
      import { prepareLanguage } from './languages.js'
      const locale = await prepareLanguage(window)
      const session = createSession(window, locale, window.testSeedSource)
      window.game = () => session`,
  }))
}
