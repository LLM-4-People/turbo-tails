import { reportBytes, reportHistory, reportPath, validBuild, validReport } from './race-report.js'

const modeKey = 'turbo-tails-report-mode'
const historyKey = 'turbo-tails-races'
const clearKey = historyKey + '-cleared'

// Keep only the checked fields, even if a different page wrote this entry.
function entry(turboTails, build) {
  if (validBuild(build) && validReport(turboTails))
    return Object.freeze({ turboTails: Object.freeze(turboTails), build })
}

export function reportJournal(window, localPlay, signal, restrict) {
  const shared = localPlay === false && typeof window.fetch === 'function'
  const script = window.document.querySelector('script[src^="main.js?v="]')
  const version = script?.src?.split('?v=')[1]
  const build = validBuild(version) ? version : 'development'
  const pending = new Set()
  let latest, status = 'none', preference = 1, ceiling = 2, setting
  let source = null, records = [], temporary = false, blocked = false

  function changed(part) {
    if (!signal.aborted) journal.changed?.(part)
  }

  function stop() {
    latest = undefined
    status = 'none'
    for (const request of pending) request.abort()
    pending.clear()
  }

  function restrictTo(value) {
    restrict?.(value)
    if (status !== 'none') stop()
  }

  // Keep two local counters alongside the choice. A pause in recording
  // or sharing must still apply to the current race if another tab turns
  // it back on before either storage event arrives. Neither counter leaves
  // the browser. A malformed choice can never opt the player in.
  function readSetting() {
    const text = window.localStorage.getItem(modeKey)
    const [, choice = 1, off = 0, local = 0] = /^([012])(?:\/(\d{1,10})\/(\d{1,10}))?$/.exec(text) ?? []
    const previous = setting
    setting = { choice: +choice, off: +off, local: +local, cleared: window.localStorage.getItem(clearKey) }
    if (!previous) return 2
    if (setting.off !== previous.off || setting.cleared !== previous.cleared) return 0
    return setting.local !== previous.local ? 1 : 2
  }

  function saveSetting(value) {
    const limit = readSetting()
    if (limit !== 2) restrictTo(limit)
    const next = { ...setting }
    if (value === 0) next.off++
    else if (value === 1 && setting.choice === 2) next.local++
    next.choice = value
    window.localStorage.setItem(modeKey, [next.choice, next.off, next.local].join('/'))
    setting = next
  }

  // A failed opt-out must override the old value in this tab. A race
  // already ending has left the meter, so apply its cap here as well.
  function mode(finishing = false) {
    let limit = 2
    try {
      limit = readSetting()
      preference = shared ? setting.choice : Math.min(setting.choice, 1)
    } catch {
      preference = Math.min(preference, 1)
    }
    const current = Math.min(preference, ceiling)
    limit = Math.min(limit, current)
    if (limit !== 2) restrictTo(limit)
    return finishing ? limit : current
  }
  window.addEventListener('storage', event => {
    if (event.key !== modeKey && event.key !== historyKey && event.key !== clearKey && event.key !== null) return
    if (event.key === null || event.newValue === null) {
      restrictTo(0)
      if (event.key !== modeKey) reset()
    }
    mode()
    changed()
  }, { signal })

  function setMode(value) {
    if (![0, 1, 2].includes(value) || (value === 2 && !shared)) return false
    if (value !== 2) restrictTo(value)
    try {
      saveSetting(value)
      ceiling = 2
      preference = value
      return true
    } catch {
      if (value !== 2) {
        ceiling = value
        if (setting?.choice === 2) try { window.localStorage.removeItem(modeKey) } catch {}
      }
      return false
    }
  }

  function reset() {
    source = null
    records = []
    temporary = false
  }

  // Refresh before appending so sequential writes across tabs keep both
  // races. If storage is full the unchanged source leaves our copy intact.
  function history() {
    try {
      const text = window.localStorage.getItem(historyKey)
      blocked = false
      if (text !== source) {
        reset()
        source = text
        if (text && text.length <= reportHistory * reportBytes) {
          const rows = JSON.parse(text)
          if (Array.isArray(rows)) for (const row of rows.slice(-reportHistory)) {
            const checked = entry(row?.turboTails, row?.build)
            if (checked) records.push(checked)
          }
        }
      }
    } catch { blocked = true }
    return records
  }

  // Closing a tab can finish a race. Give that one POST its own lifetime,
  // independent of page teardown. Never replay the local history.
  async function send(record) {
    const request = latest = new window.AbortController()
    status = 'sending'
    pending.add(request)
    function complete(result) {
      pending.delete(request)
      if (request !== latest) return
      latest = undefined
      status = result
      changed('status')
    }
    const timer = window.setTimeout(() => {
      request.abort()
      complete('failed')
    }, 8000)
    let sent = false
    try {
      const response = await window.fetch(reportPath, {
        method: 'POST', mode: 'same-origin', credentials: 'omit',
        redirect: 'error', referrerPolicy: 'no-referrer', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record), signal: request.signal,
      })
      sent = response.status === 204 && !request.signal.aborted
    } catch {} finally {
      window.clearTimeout(timer)
      complete(sent ? 'sent' : 'failed')
    }
  }

  function append(record, allowed) {
    const current = Math.min(mode(allowed !== undefined), allowed ?? 2)
    if (!current) return
    const next = entry({ ...record }, build)
    if (!next) return
    history().push(next)
    if (records.length > reportHistory) records.shift()
    try {
      const text = JSON.stringify(records)
      const storage = window.localStorage
      const cleared = setting?.cleared
      storage.setItem(historyKey, text)
      // A simultaneous clear may have completed during setItem. Retire
      // only our stale write and never delete a later tab's fresh rows.
      if (storage.getItem(clearKey) !== cleared) {
        reset()
        restrictTo(0)
        if (storage.getItem(historyKey) === text) storage.removeItem(historyKey)
        return
      }
      source = text
      temporary = false
    } catch { temporary = true }
    if (current === 2 && mode(true) === 2) send(next.turboTails)
    changed()
  }

  // A separate generation reaches other tabs even if their storage
  // events arrive after a concurrent save. Never rewrite consent here.
  function markClear() {
    try {
      const storage = window.localStorage
      const next = String((Number(storage.getItem(clearKey)) + 1) >>> 0)
      storage.setItem(clearKey, next)
      if (setting) setting.cleared = next
      return true
    } catch { return false }
  }

  function clear() {
    restrictTo(0)
    const marked = markClear()
    try {
      window.localStorage.removeItem(historyKey)
      reset()
      // Removing a full history can free the space for the first marker.
      return marked || markClear()
    } catch {
      // Keep the visible count and retry action for persisted records.
      if (!source) reset()
      return false
    }
  }

  function download() {
    if (!history().length) return false
    let url
    try {
      const file = new window.Blob(records.map(row => JSON.stringify(row) + '\n'), { type: 'application/x-ndjson' })
      const link = window.document.createElement('a')
      link.download = 'Turbo-Tails-races.ndjson'
      link.href = url = window.URL.createObjectURL(file)
      link.click()
      return true
    } catch { return false } finally {
      if (url) window.setTimeout(() => window.URL.revokeObjectURL(url), 0)
    }
  }

  const journal = {
    get mode() { return mode() },
    get shared() { return shared },
    get records() { return history().slice() },
    get status() { return status },
    get tabOnly() { return ceiling !== 2 },
    get storageWarning() { return blocked || temporary },
    setMode, append, clear, download,
  }
  return journal
}
