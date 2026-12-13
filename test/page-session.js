// Keep French text assertions independent of the machine running the suite.
export const frenchPage = (browser, options) => browser.newPage({ ...options, locale: 'fr-CA' })
export const waitForLanguage = page => page.locator('html[data-language]').waitFor({ state: 'attached' })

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
