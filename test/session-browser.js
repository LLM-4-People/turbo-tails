import assert from 'node:assert/strict'
import { waitForLanguage } from './page-session.js'

// Use one module graph to mount two independent pages. Importing a second
// copy in an iframe would hide accidental module-level state.
export async function sessionBrowser({ page, go }) {
  const p = await page(false, true)
  try {
    await p.route('**/main.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }), { times: 1 })
    const state = await p.evaluate(async () => {
      const { createSession } = await import('/session.js')
      const { prepareLanguage } = await import('/languages.js')
      const host = game()
      const frame = document.createElement('iframe')
      frame.src = '/'
      const loaded = new Promise(resolve => { frame.onload = resolve })
      document.body.append(frame)
      await loaded
      const view = frame.contentWindow
      const locale = await prepareLanguage(view)
      const find = selector => view.document.querySelector(selector)
      const modal = find('#modal')
      const quick = () => find('[data-go=quick]').click()
      const pagehide = persisted => view.dispatchEvent(new view.PageTransitionEvent('pagehide', { persisted }))
      // No frame can run until this task yields. Every outstanding request
      // from startup or a transition must be cancelled on disposal.
      const frames = new Set()
      const request = view.requestAnimationFrame.bind(view)
      const cancel = view.cancelAnimationFrame.bind(view)
      view.requestAnimationFrame = callback => {
        const id = request(callback)
        frames.add(id)
        return id
      }
      view.cancelAnimationFrame = id => {
        frames.delete(id)
        cancel(id)
      }
      const guest = createSession(view, locale)
      const french = [document, view.document].every(doc =>
        doc.querySelector('html:lang(fr) #home [data-go=quick] b')?.textContent === 'Course rapide')
      const independent = ['controls', 'graphics', 'audio', 'settings', 'studio'].every(key =>
        guest[key] && guest[key] !== host[key])
      const minimap = host.settings.minimap
      guest.settings.minimap = !minimap
      pagehide(true)
      quick()
      const active = [guest.screen, host.screen, modal.open, document.querySelector('#modal').open]
      const isolated = host.settings.minimap === minimap && frames.size > 0
      // Alternate saves in the same task, before storage events can run.
      // Each page keeps its own live settings while the next mount sees both.
      find('[data-go=cycle-skin-next]').click()
      document.querySelector('[data-go=settings]').click()
      document.querySelector('[data-go=tab-camera]').click()
      document.querySelector('[data-go=set-invertLook]').click()
      document.querySelector('#modal [data-go=back]').click()
      document.querySelector('[data-go=garage]').click()
      const name = document.querySelector('#name')
      name.value = 'Ada'
      name.dispatchEvent(new Event('input', { bubbles: true }))
      document.querySelector('#modal [data-go=back]').click()
      find('[data-go=cycle-skin-next]').click()
      const driver = find('#name').value
      const merged = !guest.settings.view[0].invertLook && host.settings.view[0].invertLook
      guest.dispose()
      guest.dispose()
      quick()
      const released = !frames.size && !modal.open && !modal.childElementCount && find('#race').hidden
      const remount = createSession(view, locale)
      quick()
      const persisted = merged && remount.settings.view[0].invertLook &&
        remount.settings.minimap === !minimap && find('#name').value === 'Ada' &&
        find('.skin .lane-name b').textContent === driver
      find('#modal [data-go=back]').click()
      const hints = view.document.querySelectorAll('#home [data-key=test]').length
      find('[data-go=settings]').click()
      const reopened = [remount.screen, guest.screen, modal.open]
      pagehide(false)
      quick()
      const stopped = !frames.size && !modal.open && !modal.childElementCount
      const sessions = [guest, remount]
      const loads = await Promise.allSettled(sessions.map(s => s.graphics.ready))
      const cancelled = loads.every(job => job.reason?.name === 'AbortError')
      frame.remove()
      return { french, independent, active, isolated, persisted, released, hints, reopened, stopped, cancelled }
    })
    assert.deepEqual(state, {
      french: true,
      independent: true,
      active: ['setup', 'home', true, false],
      isolated: true,
      persisted: true,
      released: true,
      hints: 1,
      reopened: ['settings', 'home', true],
      stopped: true,
      cancelled: true,
    })
    // Smoke-test the unchanged shipping entry point without the observer.
    await p.unroute('**/main.js')
    await p.reload()
    await waitForLanguage(p)
    await go(p, 'quick')
    await p.locator('#modal[data-screen=setup]').waitFor()
    assert.equal(await p.evaluate(() => 'game' in window), false)
  } finally {
    await p.close()
  }
  console.log('Independent sessions, page cache restore, disposal, remount and production launch passed')
}
