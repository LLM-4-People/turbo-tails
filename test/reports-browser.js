import assert from 'node:assert/strict'
import { formatName } from '../public/race-rules.js'
import { frameGroups, reportHistory, reportPath, reportSchema, validBuild, validReport } from '../public/race-report.js'

export async function reportsBrowser({ page, go, wait }) {
  const p = await page(false, true)
  const posts = []
  const stallMs = 200, hiddenSeconds = 60
  const click = key => go(p, key)
  const selected = async mode => assert.equal(
    await p.locator('.report-modes [aria-pressed=true]').getAttribute('data-go'), 'reports-' + mode)
  const count = async n => {
    const label = await p.locator('.report-count').innerText()
    assert.deepEqual(label.match(/\d+/g).map(Number), [n, reportHistory])
    assert.equal(await p.locator('.report-empty').isVisible(), !n)
    for (const key of ['download', 'clear'])
      assert.equal(await p.locator('[data-go=reports-' + key + ']').isDisabled(), !n)
  }
  async function settings(mode, n) {
    await click('settings')
    await click('reports')
    await wait(p, 'reports')
    await selected(mode)
    await count(n)
  }
  async function back(screen) {
    await click('back')
    await wait(p, 'settings')
    await click('back')
    await wait(p, screen)
  }
  async function race(action) {
    if (action === 'quick') {
      await click('quick')
      await p.fill('#name', 'TestPilot')
      await click('launch')
    } else await click('again')
    await wait(p, 'guide')
    await click('race')
    await wait(p, 'race')
    // Skip the flyover and countdown. Collect samples from actual paints.
    await p.evaluate(() => { game().world.tick = 0 })
    await p.waitForFunction(() => game().world.tick > 0)
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  try {
    await p.route('**' + reportPath, route => {
      posts.push(route.request())
      return route.fulfill({ status: 204 })
    })
    await race('quick')
    const tick = await p.evaluate(async ({ stallMs, hiddenSeconds }) => {
      // The active frame must register as a stall. The longer gap while
      // hidden must be excluded, even on a slow software renderer.
      const now = performance.now.bind(performance)
      performance.now = () => now() + stallMs
      await new Promise(requestAnimationFrame)
      const image = new Image()
      document.body.append(image)
      await new Promise(resolve => {
        image.onerror = resolve
        image.src = 'data:image/png;base64,AA=='
      })
      image.remove()
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      performance.now = () => now() + stallMs + hiddenSeconds * 1000
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
      return game().world.tick
    }, { stallMs, hiddenSeconds })
    await wait(p, 'pause')
    await settings('local', 0)
    await click('reports-share')
    assert.equal(await p.evaluate(() => document.activeElement.dataset.go), 'reports-cancel')
    await click('reports-cancel')
    await selected('local')
    await click('reports-share')
    await click('reports-confirm')
    await selected('share')
    await back('pause')
    assert.equal(await p.evaluate(() => game().world.tick), tick)
    await click('resume')
    await p.waitForFunction(before => game().world.tick > before, tick)
    await click('pause')
    await p.evaluate(() => { delete performance.now })

    // Opting in during a race covers only future attempts. Restarting
    // closes the local attempt and starts the first shareable one.
    await race('again')
    assert.equal(posts.length, 0)
    await click('pause')
    const [response] = await Promise.all([p.waitForResponse('**' + reportPath), click('quit')])
    assert.equal(response.status(), 204)
    await wait(p, 'home')
    await settings('share', 2)
    const [download] = await Promise.all([p.waitForEvent('download'), click('reports-download')])
    let data = ''
    for await (const chunk of await download.createReadStream()) data += chunk
    assert.doesNotMatch(data, /TestPilot/)
    const rows = data.trim().split('\n').map(line => JSON.parse(line))
    assert.equal(rows.length, 2)
    for (const { build, turboTails: report } of rows) {
      assert.ok(validBuild(build) && validReport(report))
      assert.equal(report.mode, 'solo')
      assert.equal(report.format, 'classic')
      assert.equal(report.renderer, 'canvas')
      assert.equal(report.locale, 'fr')
      assert.ok(report.frames > 0 && report.frameMs95 > 0)
      assert.equal(report.measuredFrames, report.frames)
      assert.equal(report.canvasFrames, report.frames)
      for (const [prefix, count] of [['slow', report.slowFrames], ['stall', report.stalls]])
        assert.equal(frameGroups.reduce((n, group) => n + report[prefix + group], 0), count)
      assert.ok(report.frameMs50 <= report.frameMs95 && report.frameMs95 <= report.frameMs99)
    }
    const [local, shared] = rows.map(row => row.turboTails)
    assert.equal(local.outcome, 'restart')
    assert.equal(local.pauses, 2)
    assert.equal(local.hidden, 1)
    assert.equal(local.assetErrors, 1)
    assert.equal(local.scriptErrors, 0)
    assert.ok(local.stalls > 0 && local.worstMs >= stallMs)
    assert.ok(local.seconds < hiddenSeconds && local.worstMs < reportSchema.worstMs, 'A hidden minute must not count as a slow frame')
    assert.equal(shared.outcome, 'left')
    assert.equal(shared.pauses, 1)
    assert.equal(shared.hidden + shared.assetErrors, 0)
    assert.ok((await p.locator('.report-latest small').textContent()).includes(formatName(shared)))
    assert.equal(await p.locator('.report-latest dd').last().innerText(), shared.frameMs95 + ' ms')
    assert.equal(posts.length, 1)
    assert.equal(posts[0].method(), 'POST')
    assert.equal(posts[0].url(), new URL(reportPath, p.url()).href)
    assert.equal(posts[0].headers().referer, undefined)
    assert.deepEqual(posts[0].postDataJSON(), shared)

    await click('reports-off')
    await selected('off')
    await count(2)
    // Remount from the same module graph. The replacement session must
    // recover the opt-out and history without sharing the old journal.
    await p.evaluate(async () => {
      game().dispose()
      const { createSession } = await import('/session.js')
      const { prepareLanguage } = await import('/languages.js')
      const restored = createSession(window, await prepareLanguage(window))
      window.game = () => restored
    })
    await race('quick')
    await click('pause')
    await click('quit')
    await wait(p, 'home')
    await settings('off', 2)
    await click('reports-clear')
    await click('reports-cancel')
    await count(2)
    await click('reports-clear')
    await click('reports-confirm')
    await count(0)
    await selected('off')
    await back('home')
    assert.equal(posts.length, 1)
    console.log('Race reports, pause timing, prospective sharing, private downloads and clearing passed')
  } finally {
    await p.close()
  }
}
