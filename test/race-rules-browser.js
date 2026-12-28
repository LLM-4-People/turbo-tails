import { profileKey } from '../public/profile-storage.js'
import { formatField, formatName, formatTip } from '../public/race-rules.js'
import assert from 'node:assert/strict'
import { advanceToRaceSetup, checkSplitStep } from './page-session.js'

// Use a touch guest whose stored solo rules conflict with the host's rules.
// The local draft, published lobby and starting grid are separate states.
export async function raceRulesBrowser({ page, go, wait }) {
  const guest = await page(true, true)
  const host = await page(false, true)
  const selected = (p, key) => p.locator(`[data-go="rules-${key}"] strong`).innerText()
  const saved = p => p.evaluate(key => JSON.parse(localStorage.getItem(key)).options, profileKey)
  try {
    const hostReady = (async () => {
      await go(host, 'quick')
      await go(host, 'pick-laps-0')
      await go(host, 'format')
      const modes = formatField.choices
      assert.deepEqual(await host.locator('.format-option').allTextContents(),
        modes.map(format => formatName({ format })))
      const original = host.viewportSize()
      for (const viewport of [{ width: 320, height: 480 }, { width: 428, height: 360 }, original]) {
        await host.setViewportSize(viewport)
        const fit = await host.locator('.format-picker').evaluate(panel => {
          for (const choice of panel.querySelectorAll('.format-option')) {
            choice.click()
            if (panel.scrollHeight > panel.clientHeight + 1 || panel.scrollWidth > panel.clientWidth + 1 ||
              choice.scrollWidth > choice.clientWidth + 1) return choice.dataset.go
          }
        })
        assert.equal(fit, undefined, 'All mode choices and descriptions fit at ' + viewport.width)
      }
      await go(host, 'rules-format-classic')
      for (const format of modes) {
        assert.equal(await selected(host, 'format'), formatName({ format }))
        assert.equal(await host.locator('.format-option[aria-pressed=true]').getAttribute('data-go'), 'rules-format-' + format)
        assert.equal(await host.locator('[data-go=rules-format] small').textContent(), formatTip({ format }))
        await go(host, 'rules-format-next')
      }
      assert.equal(await selected(host, 'format'), formatName())
      await go(host, 'rules-format-echo')
      await go(host, 'rules-save')
      // Resetting the advanced settings leaves the selected format intact.
      await go(host, 'rules')
      await go(host, 'rules-reset')
      await go(host, 'rules-save')
      assert.equal((await saved(host)).format, 'echo')
      await host.reload()
      await host.waitForFunction(() => !!window.game)
      await go(host, 'quick')
      const echo = { format: 'echo' }
      assert.equal(await host.locator('[data-go=format] strong').innerText(), formatName(echo))
      assert.ok(await host.locator('[data-go=pick-laps-0]').isDisabled())
      assert.equal(await host.locator('.laps .picked').getAttribute('data-go'), 'pick-laps-1')
      await go(host, 'launch')
      assert.ok((await host.innerText('#modal')).includes(formatTip(echo)))
      await go(host, 'back')
      await go(host, 'format')
      await go(host, 'rules-format-classic')
      await go(host, 'rules-save')
      assert.ok(await host.locator('[data-go=pick-laps-0]').isEnabled())
      assert.equal((await saved(host)).format, undefined)
      await go(host, 'back')

      await go(host, 'multi')
      await go(host, 'host')
      await go(host, 'rules')
      for (const key of ['route', 'direction', 'weather', 'boxes'])
        await go(host, 'rules-' + key + '-prev')
      for (const key of ['gear', 'intensity'])
        assert.ok(await host.locator(`[data-go="rules-${key}"]`).isDisabled())
      await go(host, 'rules-save')
      await go(host, 'browse-circuit')
      assert.match(await host.innerText('.forecast'), /Temps calme/)
      await go(host, 'back')
      await go(host, 'launch')
      await wait(host, 'room')
    })()
    const guestReady = (async () => {
      await go(guest, 'multi')
      await go(guest, 'split')
      await advanceToRaceSetup(guest, go)
      await go(guest, 'rules')
      await guest.keyboard.press('ArrowRight')
      assert.equal(await selected(guest, 'route'), 'Fixe')
      await guest.keyboard.press('Escape')
      await wait(guest, 'setup')
      await go(guest, 'rules')
      assert.equal(await selected(guest, 'route'), 'Aléatoire')
      await go(guest, 'rules-gear-prev')
      await go(guest, 'rules-save')
      assert.equal((await saved(guest)).gear, 'turbo')
      await go(guest, 'rules')
      await go(guest, 'rules-reset')
      assert.equal(await selected(guest, 'gear'), 'Tous')
      await go(guest, 'back')
      for (const step of [2, 1, 0]) {
        await checkSplitStep(guest, step)
        await go(guest, 'back')
      }
      await wait(guest, 'multi')
    })()
    await Promise.all([hostReady, guestReady])
    await guest.fill('#code', await host.innerText('.code'))
    await go(guest, 'join')
    assert.equal(await guest.locator('[data-go=rules]').count(), 0)
    assert.equal(await guest.locator('[data-go=format]').count(), 0)
    await go(guest, 'launch')
    await wait(guest, 'room')
    assert.match(await guest.innerText('.race-summary'), /Miroir/)
    assert.doesNotMatch(await guest.innerText('.race-summary'), /Turbo seul/)
    assert.equal((await saved(guest)).gear, 'turbo')
    await go(host, 'edit')
    await go(host, 'rules')
    await go(host, 'rules-events-prev')
    await go(host, 'rules-save')
    assert.equal(await guest.evaluate(() => game().room.options.events), undefined)
    await go(host, 'launch')
    await guest.waitForFunction(() => game().room.options.events === 'off')
    assert.match(await guest.innerText('.race-summary'), /Aucun/)
    assert.ok(await host.locator('[data-go=start]').isDisabled())
    await go(guest, 'ready')
    await go(host, 'start')
    await Promise.all([wait(host, 'race'), wait(guest, 'race')])
    for (const client of [host, guest]) {
      const snapshot = await client.evaluate(() => {
        const { track, gear } = game().world
        return [track.direction, track.weather.length, track.schedule.length,
          track.objects.some(o => o.type === 'box'), !!gear]
      })
      assert.deepEqual(snapshot, [-1, 0, 0, false, false])
    }
    assert.ok(await guest.locator('[data-action=use]').isHidden())
  } finally {
    await Promise.all([guest.close(), host.close()])
  }
}
