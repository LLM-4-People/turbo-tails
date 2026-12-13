import assert from 'node:assert/strict'
import { waitForLanguage } from './page-session.js'

async function deviceLanguage(page, language) {
  await page.evaluate(language => {
    Object.defineProperty(navigator, 'languages', { value: ['de-DE', language], configurable: true })
    window.dispatchEvent(new Event('languagechange'))
  }, language)
}

async function expectLanguage(page, code, mode = code) {
  const html = page.locator('html[lang="' + code + '"][data-language="' + mode + '"]')
  await html.waitFor({ state: 'attached' })
  assert.equal(await page.locator('#language span').innerText(), code.toUpperCase())
  const prefix = await page.locator('meta[property="og:locale"]').getAttribute('content')
  assert.ok(prefix.startsWith(code + '_'))
}

// Exercise uninstrumented, production-only URLs including failures before
// the first session exists. Each page has a fresh browser profile.
export async function languageBrowser(browser, url) {
  const page = await browser.newPage({ locale: 'es-MX', viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = [], packs = []
  const option = code => page.locator('#modal [data-go=language-' + code + ']')
  const open = () => page.locator('#language').tap()
  const closed = () => page.locator('#modal').waitFor({ state: 'hidden' })
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const code = new URL(request.url()).pathname.match(/^\/words-([a-z]+)-/)
    if (code) packs.push(code[1])
  })
  try {
    await page.goto(url)
    await waitForLanguage(page)
    await expectLanguage(page, 'es', 'auto')
    assert.deepEqual(packs, ['es'])
    assert.equal(await page.locator('#home [data-go=quick] b').textContent(), 'Carrera rápida')
    await page.evaluate(() => {
      window.alive = true
      document.body.dataset.pads = '2'
    })
    for (const [width, height] of [[320, 568], [540, 315], [844, 390]]) {
      await page.setViewportSize({ width, height })
      const reachable = await page.locator('#language').evaluate(button => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      })
      assert.ok(reachable, 'Language control at ' + width)
    }
    await open()
    assert.equal(await option('auto').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await page.locator('#modal .stack button > span').allTextContents(),
      ['Français', 'English', 'Español'])
    await option('en').tap()
    await closed()
    await expectLanguage(page, 'en')
    assert.equal(await page.evaluate(() => window.alive), true)
    assert.equal(await page.locator('#home nav').getAttribute('aria-label'), 'Main menu')
    await deviceLanguage(page, 'fr-CA')
    await open()
    assert.equal(await option('auto').locator('small').textContent(), 'Français')
    await deviceLanguage(page, 'es-AR')
    assert.equal(await option('auto').locator('small').textContent(), 'Español')
    await option('en').tap()
    await closed()
    assert.deepEqual(packs, ['es', 'en'])
    await page.reload()
    await expectLanguage(page, 'en')
    await page.locator('#tools [data-go=settings]').click()
    await page.locator('#modal [data-go=language]').click()
    await option('fr').click()
    await page.locator('#modal[data-screen=settings]').waitFor()
    await expectLanguage(page, 'fr')
    assert.match(await page.locator('#modal [data-go=language]').innerText(), /Français/)
    await page.locator('#modal header [data-go=back]').click()
    await open()
    await option('auto').tap()
    await closed()
    await expectLanguage(page, 'es', 'auto')
    await deviceLanguage(page, 'fr-FR')
    await expectLanguage(page, 'fr', 'auto')
    await page.locator('#language').focus()
    await page.keyboard.press('Enter')
    await page.locator('#modal [data-primary]:focus').waitFor()
    await page.keyboard.press('Escape')
    await closed()
    assert.ok(await page.locator('#language:focus').count())
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }

  const offline = await browser.newPage({ locale: 'en-US' })
  try {
    await offline.route('**/words-*.json', route => route.abort())
    await offline.goto(url)
    await offline.locator('#retry:focus').waitFor()
    assert.equal(await offline.locator('#retry').textContent(), 'Retry')
    await offline.unroute('**/words-*.json')
    await offline.route('**/words-en-*.json', route => route.fulfill({ json: [null] }))
    await offline.locator('#retry').click()
    await expectLanguage(offline, 'fr', 'auto')
    await offline.locator('#notice:visible').waitFor()
    await offline.locator('#language').click()
    await offline.locator('[data-go=language-en]').click()
    await offline.locator('#notice:visible').waitFor()
    await expectLanguage(offline, 'fr', 'auto')
    await offline.unroute('**/words-en-*.json')
    await offline.locator('[data-go=language-en]').click()
    await expectLanguage(offline, 'en')
  } finally {
    await offline.close()
  }
  console.log('Language detection, switching, control layouts, single-column delivery and retry passed')
}
