import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { packClient } from '../scripts/delivery.js'
import { exportSite } from '../scripts/export-site.js'
import { lessonSplitHint, splitScreen } from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { checkPreviewText, checkSplitStep, waitForLanguage } from './page-session.js'

// Serve only exported files. A root-relative request must never be rescued
// by the online game running at the same loopback address.
export async function demoBrowser(browser, url, client) {
  const site = url + '/turbo-tails/'
  const page = await browser.newPage({
    locale: 'en-US', viewport: { width: 844, height: 390 }, deviceScaleFactor: 0.25,
  })
  const directory = mkdtempSync(join(tmpdir(), 'turbo-tails-demo-'))
  const errors = []
  try {
    await page.addInitScript(() => {
      // This page verifies static delivery and local layouts, not WebGL.
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (key, ...args) {
        return key === 'webgl2' ? null : get.call(this, key, ...args)
      }
    })
    exportSite(site, directory, packClient(client))
    const files = new Map([[site, join(directory, 'index.html')]])
    for (const file of readdirSync(directory, { recursive: true }))
      files.set(new URL(file, site).href, join(directory, file))
    page.on('pageerror', error => errors.push(error.message))
    await page.context().route(/^https?:/, route => {
      const request = route.request().url().split(/[?#]/, 1)[0]
      const path = files.get(request)
      if (path) return route.fulfill({ path })
      errors.push(request)
      return route.fulfill({ status: 404 })
    })
    await page.context().routeWebSocket('**/*', socket => {
      errors.push(socket.url())
      return socket.close()
    })
    const columns = Object.keys(languages)
    const es = columns.indexOf('es')
    const modal = page.locator('#modal')
    const split = page.locator('#home [data-go=multi]')
    const label = () => split.locator('b').textContent()
    const back = () => modal.locator('header [data-go=back]').click()
    await page.goto(site + '?salon=ABCDE')
    await waitForLanguage(page)
    checkPreviewText(await page.locator('head').innerHTML(), 'en', true)
    assert.equal(await modal.isVisible(), false)
    assert.equal(await label(), splitScreen[columns.indexOf('en')])
    await page.locator('#language').click()
    await modal.locator('[data-go=language-es]').click()
    await modal.waitFor({ state: 'hidden' })
    checkPreviewText(await page.locator('head').innerHTML(), 'es', true)
    assert.equal(await label(), splitScreen[es])
    await split.click()
    for (const step of [0, 1, 2]) {
      await checkSplitStep(page, step)
      await modal.locator('[data-go=launch]').click()
    }
    assert.equal(await modal.getAttribute('data-screen'), 'guide')
    assert.ok(await modal.locator('.commands').isVisible())
    for (const step of [2, 1, 0]) {
      await back()
      await checkSplitStep(page, step)
    }
    await back()
    await modal.waitFor({ state: 'hidden' })

    await page.locator('#home [data-go=tutorial]').click()
    assert.equal(await modal.locator('.stack > p:last-child').textContent(),
      lessonSplitHint[es].replace('{0}', splitScreen[es]))
    await modal.locator('[data-go=pair]').click()
    assert.equal(await modal.locator('.pair-content ol li:last-child p b').textContent(), splitScreen[es])
    await back()
    await modal.locator('[data-go=learn]').click()
    await page.locator('body.playing #race:not([hidden])').waitFor()
    assert.deepEqual(errors, [])
    console.log('Static subpath, local split screen, translated pairing and tutorial launch passed')
  } finally {
    await page.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
