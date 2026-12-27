import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getEventListeners } from 'node:events'
import { reportJournal } from '../public/report-journal.js'
import { newReport, reportHistory, reportPath } from '../public/race-report.js'

const version = 'Ab-_12345678'
const race = seconds => ({ ...newReport(), seconds })
const unavailable = () => { throw Error('unavailable') }

function tab(data = new Map(), localPlay = false, revision = version, restrict) {
  const lifetime = new AbortController()
  const timers = new Map(), requests = [], downloads = [], files = new Map()
  const window = Object.assign(new EventTarget(), {
    AbortController, Blob,
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    },
    document: {
      querySelector: () => revision && { src: 'https://game.test/main.js?v=' + revision },
      createElement: () => ({ click() { downloads.push(this) } }),
    },
    URL: {
      createObjectURL(file) { files.set('blob:test', file); return 'blob:test' },
      revokeObjectURL(url) { files.delete(url) },
    },
    setTimeout(run, ms) { timers.set(run, ms); return run },
    clearTimeout(run) { timers.delete(run) },
    fetch(url, options) {
      const job = Promise.withResolvers()
      requests.push({ ...job, url, options })
      options.signal.addEventListener('abort', () => job.reject(Error('cancelled')))
      return job.promise
    },
  })
  function runTimer() {
    const [run] = timers.keys()
    timers.delete(run)
    run()
  }
  const journal = reportJournal(window, localPlay, lifetime.signal, restrict)
  return { window, journal, lifetime, requests, timers, downloads, files, runTimer }
}

test('local by default, bounded across tabs and reloads, independently clearable', () => {
  const data = new Map()
  const a = tab(data), b = tab(data)
  assert.equal(a.journal.mode, 1)
  assert.equal(a.journal.status, 'none')
  assert.equal(a.journal.download(), false)
  for (let i = 0; i < reportHistory + 3; i++) (i % 2 ? a : b).journal.append(race(i))
  assert.deepEqual(tab(data).journal.records, Array.from({ length: reportHistory },
    (_, i) => ({ turboTails: race(i + 3), build: version })))
  assert.equal(a.requests.length + b.requests.length, 0)
  assert.ok(b.journal.setMode(0))
  a.journal.append(race(32))
  assert.equal(b.journal.records.at(-1).turboTails.seconds, reportHistory + 2)
  assert.ok(a.journal.clear())
  assert.deepEqual(b.journal.records, [])
  assert.equal(tab(data).journal.mode, 0)
})

test('sharing sends only the new validated report and survives page teardown', async () => {
  const data = new Map()
  const { journal, requests, timers, lifetime, window } = tab(data)
  const old = { ...newReport(1), seconds: 1 }
  journal.append(old)
  assert.ok(journal.shared && journal.setMode(2))
  assert.equal(requests.length, 0)
  journal.append({ ...race(2), name: 'private' })
  journal.append({ ...race(2), input: 'device name' })
  const report = race(3)
  journal.append(report)
  report.seconds = 50
  assert.equal(journal.status, 'sending')
  assert.equal(requests.length, 1)
  const [{ url, options, resolve }] = requests
  assert.equal(url, reportPath)
  assert.deepEqual(options, {
    method: 'POST', mode: 'same-origin', credentials: 'omit', keepalive: true,
    redirect: 'error', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(race(3)), signal: options.signal,
  })
  lifetime.abort()
  assert.equal(getEventListeners(window, 'storage').length, 0)
  assert.equal(options.signal.aborted, false)
  resolve({ status: 204 })
  await Promise.resolve()
  assert.equal(journal.status, 'sent')
  assert.equal(timers.size, 0)
  const next = tab(data)
  assert.equal(next.journal.mode, 2)
  assert.equal(next.requests.length, 0)
  assert.deepEqual(next.journal.records.map(r => r.turboTails), [old, race(3)])
})

test('static play cannot share even with a saved preference on the same origin', () => {
  const data = new Map()
  tab(data).journal.setMode(2)
  const { journal, requests } = tab(data, true)
  assert.equal(journal.shared, false)
  assert.equal(journal.mode, 1)
  for (const value of [2, '2', 3, null, -1]) assert.equal(journal.setMode(value), false)
  journal.append(race(1))
  assert.equal(requests.length, 0)
  assert.equal(journal.records.length, 1)
})

test('opt-out reaches other tabs before storage events and cancels pending posts', async () => {
  const data = new Map()
  const a = tab(data), b = tab(data)
  b.journal.setMode(2)
  a.journal.append(race(1))
  b.journal.setMode(1)
  a.journal.append(race(2))
  assert.equal(a.requests.length, 1)
  assert.equal(a.requests[0].options.signal.aborted, true)
  b.journal.setMode(2)
  a.journal.append(race(3))
  data.clear()
  a.window.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
  assert.equal(a.requests[1].options.signal.aborted, true)
  await Promise.resolve()
  assert.equal(a.journal.status, 'none')
  assert.deepEqual(a.journal.records, [])
})

test('queued changes cannot reinstate consent for a race already in progress', () => {
  for (const change of ['off', 'local', 'clear']) for (const delivered of [false, true]) {
    const data = new Map()
    let allowed
    const a = tab(data, false, version, limit => { allowed = Math.min(limit, allowed) })
    const b = tab(data)
    b.journal.setMode(2)
    allowed = a.journal.mode
    a.journal.append(race(1), allowed)
    const [key] = data.keys()
    const oldValue = data.get(key)
    if (change === 'clear') b.journal.clear()
    else b.journal.setMode(change === 'off' ? 0 : 1)
    const newValue = data.get(key)
    b.journal.setMode(2)
    if (delivered) a.window.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue }))
    a.journal.append(race(2), allowed)
    assert.equal(a.requests[0].options.signal.aborted, true)
    assert.equal(a.requests.length, 1)
    assert.deepEqual(a.journal.records.map(row => row.turboTails.seconds),
      change === 'clear' ? [] : change === 'off' ? [1] : [1, 2])
    allowed = a.journal.mode
    a.journal.append(race(3), allowed)
    assert.equal(a.requests.length, 2)
    assert.deepEqual(JSON.parse(a.requests.at(-1).options.body), race(3))
  }
})

test('clearing history cannot overwrite a simultaneous opt-out in another tab', () => {
  for (const mode of [0, 1]) {
    const data = new Map()
    const a = tab(data), b = tab(data)
    a.journal.setMode(2)
    a.journal.append(race(1))
    const store = a.window.localStorage
    const save = store.setItem
    store.setItem = (key, value) => {
      store.setItem = save
      b.journal.setMode(mode)
      save(key, value)
    }
    assert.ok(a.journal.clear())
    const reload = tab(data)
    for (const { journal } of [a, b, reload]) assert.equal(journal.mode, mode)
    reload.journal.append(race(2), reload.journal.mode)
    assert.equal(reload.requests.length, 0)
    assert.equal(reload.journal.records.length, mode)
  }
})

test('a concurrent save cannot restore reports that another tab just cleared', () => {
  const data = new Map()
  const a = tab(data), b = tab(data)
  a.journal.setMode(2)
  a.journal.append(race(1))
  const store = a.window.localStorage
  const save = store.setItem
  store.setItem = (key, value) => {
    store.setItem = save
    assert.ok(b.journal.clear())
    assert.deepEqual(b.journal.records, [])
    save(key, value)
  }
  a.journal.append(race(2), a.journal.mode)
  assert.equal(a.requests.length, 1)
  assert.equal(a.requests[0].options.signal.aborted, true)
  assert.deepEqual(a.journal.records, [])
  assert.deepEqual(tab(data).journal.records, [])
})

test('a full store retries the clear marker before a stale save can arrive', () => {
  const data = new Map()
  const a = tab(data), b = tab(data)
  a.journal.setMode(2)
  a.journal.append(race(1))
  const capacity = data.size
  const save = b.window.localStorage.setItem
  let denied = 0
  b.window.localStorage.setItem = (key, value) => {
    if (!data.has(key) && data.size >= capacity) {
      denied++
      throw new Error('Full')
    }
    save(key, value)
  }
  const allowed = a.journal.mode
  assert.ok(b.journal.clear())
  assert.equal(denied, 1)
  a.journal.append(race(2), allowed)
  assert.equal(a.requests.length, 1)
  assert.equal(a.requests[0].options.signal.aborted, true)
  assert.deepEqual(tab(data).journal.records, [])
})

test('a later upload result updates only the live session and cannot override a clear', async () => {
  const data = new Map()
  const { journal, requests, lifetime, window } = tab(data)
  const events = []
  journal.changed = part => events.push([part, journal.status])
  journal.setMode(2)
  journal.append(race(1))
  requests[0].resolve({ status: 503 })
  await Promise.resolve()
  assert.deepEqual(events.at(-1), ['status', 'failed'])
  journal.append(race(2))
  const key = [...data.keys()].at(-1)
  data.delete(key)
  window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: null }))
  assert.equal(requests[1].options.signal.aborted, true)
  await Promise.resolve()
  assert.deepEqual(events.at(-1), [undefined, 'none'])
  journal.append(race(3))
  lifetime.abort()
  const count = events.length
  requests[2].resolve({ status: 204 })
  await Promise.resolve()
  assert.equal(events.length, count)
})

test('recheck consent at dispatch if it changed while the record was saved', () => {
  const data = new Map()
  const a = tab(data), b = tab(data)
  b.journal.setMode(2)
  const save = a.window.localStorage.setItem
  a.window.localStorage.setItem = (key, value) => {
    save(key, value)
    b.journal.setMode(1)
  }
  a.journal.append(race(1))
  assert.equal(a.requests.length, 0)
  assert.equal(b.journal.records.length, 1)
})

test('latest delivery wins, only 204 succeeds, and failures never retry', async () => {
  const { journal, requests, timers, runTimer } = tab()
  journal.setMode(2)
  journal.append(race(1))
  journal.append(race(2))
  requests[1].resolve({ status: 200 })
  requests[0].resolve({ status: 204 })
  await Promise.resolve()
  assert.equal(journal.status, 'failed')
  journal.append(race(3))
  runTimer()
  await Promise.resolve()
  assert.equal(journal.status, 'failed')
  assert.equal(requests[2].options.signal.aborted, true)
  assert.equal(requests.length, 3)
  assert.equal(timers.size, 0)
  assert.equal(journal.records.length, 3)
})

test('malformed preferences cannot enable sharing and offline attempts stay local', () => {
  const data = new Map()
  const { journal, window } = tab(data)
  journal.setMode(1)
  const [key] = data.keys()
  for (const value of ['02', '2 ', 'true', '3', '2/-1/0', '2/a/0', '2/0', '2/0/0/0']) {
    data.set(key, value)
    assert.equal(journal.mode, 1)
  }
  window.fetch = unavailable
  journal.setMode(2)
  journal.append(race(1))
  assert.equal(journal.status, 'failed')
  assert.equal(journal.records.length, 1)
})

test('blocked storage keeps local history in memory and fails closed on consent changes', () => {
  const { journal, window, requests } = tab()
  journal.setMode(2)
  window.localStorage.setItem = window.localStorage.removeItem = unavailable
  assert.equal(journal.setMode(1), false)
  assert.ok(journal.tabOnly)
  journal.append(race(1))
  assert.equal(journal.mode, 1)
  Object.defineProperty(window, 'localStorage', { get: unavailable })
  assert.equal(journal.setMode(2), false)
  journal.append(race(2))
  assert.equal(journal.records.length, 2)
  assert.equal(journal.setMode(0), false)
  journal.append(race(3))
  assert.equal(journal.records.length, 2)
  assert.equal(requests.length, 0)
  assert.equal(journal.clear(), false)
  assert.deepEqual(journal.records, [])
})

test('failed removal keeps persisted history visible and retryable, including after reload', () => {
  const data = new Map()
  const { journal, window } = tab(data)
  journal.append(race(1))
  const persisted = journal.records
  const { removeItem, setItem } = window.localStorage
  window.localStorage.removeItem = unavailable
  assert.equal(journal.clear(), false)
  assert.deepEqual(journal.records, persisted)
  assert.deepEqual(tab(data).journal.records, persisted)
  window.localStorage.setItem = unavailable
  journal.append(race(2))
  assert.equal(journal.records.length, 2)
  assert.ok(journal.storageWarning)
  Object.assign(window.localStorage, { removeItem, setItem })
  assert.ok(journal.clear())
  assert.equal(journal.storageWarning, false)
  assert.deepEqual(tab(data).journal.records, [])
})

test('NDJSON exports checked snapshots without storage metadata or arbitrary build strings', async () => {
  const data = new Map()
  const { journal, files, downloads, runTimer } = tab(data, false, 'private')
  journal.append(newReport(1))
  journal.append(newReport(2))
  const [key] = data.keys()
  const [first, timed] = journal.records
  assert.equal(first.build, 'development')
  data.set(key, '{')
  assert.deepEqual(journal.records, [])
  data.set(key, JSON.stringify([
    null, { ...first, build: 'private' }, { ...first, turboTails: { ...race(2), log: 'private' } },
    { ...first, name: 'private' }, timed, { turboTails: race(3), build: version },
  ]))
  journal.records.push({ name: 'private' })
  assert.ok(journal.download())
  const [link] = downloads
  assert.equal(link.download, 'Turbo-Tails-races.ndjson')
  const file = files.get(link.href)
  assert.equal(file.type, 'application/x-ndjson')
  assert.equal(await file.text(), JSON.stringify(first) + '\n' + JSON.stringify(timed) + '\n' +
    JSON.stringify({ turboTails: race(3), build: version }) + '\n')
  runTimer()
  assert.equal(files.size, 0)
})
