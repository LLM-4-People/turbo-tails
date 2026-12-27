import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reportMenu } from '../public/report-menu.js'
import { newReport, reportHistory } from '../public/race-report.js'
import { circuits } from '../public/track.js'
import { tr, useLanguage } from '../public/i18n.js'
import * as words from '../public/dictionary.js'

function panel(t, overrides = {}) {
  const view = { writes: [], downloads: 0, status: {} }
  const journal = {
    shared: true, mode: 1, records: [],
    setMode(mode) { view.writes.push(mode); this.mode = mode; return true },
    clear() { this.records = []; return true },
    download() { view.downloads++; return true },
    ...overrides,
  }
  const document = { body: { dataset: {} }, documentElement: {} }
  const previous = globalThis.document
  globalThis.document = document
  t.after(() => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const modal = {
    ownerDocument: document, open: true, dataset: { screen: 'reports' },
    querySelector(selector) {
      if (selector === '.report-status') return view.status
      assert.equal(selector, '[data-primary]')
      const primary = [...view.html.matchAll(/<button data-go="([^"]+)"[^>]*data-primary/g)]
      assert.equal(primary.length, 1)
      return { focus() {
        view.focus = primary[0][1]
        document.activeElement = { dataset: { go: view.focus } }
      } }
    },
  }
  const menu = reportMenu({
    modal, journal,
    button: (go, name, icon, cls, attrs = '') => `<button data-go="${go}" ${attrs}>${name}</button>`,
    dialog(screen, title, html) {
      assert.equal(screen, 'reports')
      view.title = title
      view.html = html
    },
    notice(message) { view.notice = message },
  })
  return { menu, view, journal, document, modal }
}

test('sharing is unavailable in local play and an empty history has no active file actions', t => {
  const { menu, view } = panel(t, { shared: false })
  menu.open()
  assert.equal(view.focus, 'reports-local')
  assert.doesNotMatch(view.html, /reports-share/)
  assert.match(view.html, /reports-download" disabled/)
  assert.match(view.html, /reports-clear" disabled/)
  menu.press('share')
  menu.press('clear')
  menu.press('confirm')
  assert.deepEqual(view.writes, [])
  assert.equal(menu.cancel(), false)
})

test('only a deliberate confirmation enables sharing and back never changes consent', t => {
  const { menu, view } = panel(t)
  menu.open()
  menu.press('confirm')
  menu.press('share')
  assert.equal(view.focus, 'reports-cancel')
  assert.ok(view.html.includes(tr(words.reportsPrivacy)))
  assert.equal(menu.cancel(), true)
  assert.equal(view.focus, 'reports-share')
  assert.match(view.html, /reports-local" aria-pressed="true"/)
  menu.press('confirm')
  assert.deepEqual(view.writes, [])
  menu.press('share')
  menu.press('confirm')
  assert.match(view.html, /reports-share" aria-pressed="true"/)
  menu.press('local')
  menu.press('off')
  assert.deepEqual(view.writes, [2, 1, 0])
})

test('only the latest attempt is shown and all three languages handle missing frame samples', t => {
  const report = { ...newReport(), format: 'echo', circuit: circuits.length - 1, progress: 67, pickups: 4, rescues: 2, stalls: 3 }
  const { menu, view, document } = panel(t, {
    records: [{ turboTails: newReport() }, { turboTails: report, build: 'development' }],
  })
  for (const code of ['fr', 'en', 'es']) {
    useLanguage(document, code)
    menu.open()
    assert.equal(view.title, tr(words.reportsTitle))
    for (const text of [circuits[report.circuit], tr(words.formatEcho), tr(words.percent, 67), tr(words.reportsStored, 2, reportHistory),
      tr(words.reportsPrivacy), tr(words.reportsLocalHint, reportHistory), tr(words.reportsRescues)])
      assert.ok(view.html.includes(text), text)
    assert.ok(!view.html.includes(circuits[0]))
    assert.doesNotMatch(view.html, /undefined|development|0 ms/)
    assert.match(view.html, /<dd>—<\/dd>/)
  }
  Object.assign(report, { frames: 400, frameMs95: 17 })
  menu.open()
  assert.match(view.html, /<dd>17 ms<\/dd>/)
})

test('earlier attempts and lessons have no format label, even with Classic in the history', t => {
  const { menu, journal, view } = panel(t)
  const lesson = { ...newReport(), mode: 'tutorial', format: null }
  for (const record of [newReport(), lesson, newReport(2), newReport(1)]) {
    journal.records.push({ turboTails: record })
    menu.open()
    assert.ok(view.html.includes(tr(words.reportsLatest)))
    assert.equal(view.html.includes(tr(words.rulesClassicDirection)), !!record.format)
    assert.doesNotMatch(view.html, /undefined/)
  }
})

test('downloading and clearing saved reports work with recording off and keep it off', t => {
  const { menu, journal, view } = panel(t, { mode: 0, records: [{ turboTails: newReport() }] })
  menu.open()
  menu.press('download')
  assert.equal(view.downloads, 1)
  menu.press('clear')
  assert.equal(view.focus, 'reports-cancel')
  assert.ok(view.html.includes(tr(words.reportsSentCopies)))
  menu.press('cancel')
  assert.equal(view.focus, 'reports-clear')
  assert.equal(journal.records.length, 1)
  menu.press('clear')
  menu.press('confirm')
  assert.equal(journal.records.length, 0)
  assert.equal(view.focus, 'reports-off')
  assert.deepEqual(view.writes, [])
})

test('failed uploads and browser actions are surfaced without assuming the changes stuck', t => {
  const blocked = () => false
  const { menu, view } = panel(t, {
    mode: 2, status: 'failed', records: [{ turboTails: newReport() }],
    download: blocked, clear: blocked, setMode: blocked,
  })
  menu.open()
  assert.ok(view.html.includes(tr(words.reportsSendError)))
  menu.press('download')
  assert.equal(view.notice, tr(words.reportsDownloadError))
  menu.press('clear')
  menu.press('confirm')
  assert.equal(view.notice, tr(words.reportsClearError))
  menu.press('off')
  assert.equal(view.notice, tr(words.menuSavingUnavailable))
  assert.equal(view.focus, 'reports-share')
})

test('late results update the live region without moving focus or replacing confirmation prompts', t => {
  const { menu, journal, modal, view, document } = panel(t, { mode: 2, status: 'sending' })
  for (const code of ['en', 'fr', 'es']) {
    useLanguage(document, code)
    journal.status = 'sending'
    menu.open()
    assert.ok(view.html.includes(tr(words.reportsSending)))
    const focused = document.activeElement
    journal.status = 'failed'
    journal.changed('status')
    assert.equal(view.status.textContent, tr(words.reportsSendError))
    journal.status = 'sent'
    journal.changed('status')
    assert.equal(view.status.textContent, tr(words.reportsSent))
    assert.equal(document.activeElement, focused)
  }
  menu.press('local')
  menu.press('share')
  const prompt = view.html
  assert.ok(prompt.includes(tr(words.reportsSentCopies)))
  journal.changed()
  journal.changed('status')
  assert.equal(view.html, prompt)
  menu.cancel()
  const before = view.html
  modal.dataset.screen = 'settings'
  journal.mode = 0
  journal.changed()
  assert.equal(view.html, before)
})

test('an external change updates the selected mode, reports and warnings while keeping valid focus', t => {
  const { menu, journal, view, document } = panel(t)
  menu.open()
  journal.records = [{ turboTails: newReport() }]
  journal.mode = 2
  journal.changed()
  assert.equal(view.focus, 'reports-local')
  assert.match(view.html, /reports-share" aria-pressed="true"/)
  assert.ok(view.html.includes(circuits[0]))
  document.activeElement.dataset.go = 'reports-download'
  journal.changed()
  assert.equal(view.focus, 'reports-download')
  journal.records = []
  journal.changed()
  assert.equal(view.focus, 'reports-share')
  assert.match(view.html, /reports-download" disabled/)
  journal.storageWarning = true
  journal.tabOnly = true
  journal.mode = 0
  journal.changed()
  assert.match(view.html, /reports-off" aria-pressed="true"/)
  assert.ok(view.html.includes(tr(words.reportsStorageWarning)))
  assert.ok(view.html.includes(tr(words.reportsTemporaryHint)))
  assert.ok(!view.html.includes(tr(words.reportsOffHint)))
})
