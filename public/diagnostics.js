import { language } from './i18n.js'
import { raceMeter } from './race-meter.js'
import { increment, newReport } from './race-report.js'
import { reportJournal } from './report-journal.js'

// One report per actual start. Do not retain event objects, identifying
// values, raw controls or traces. Only fixed-size counters survive a frame.
export function raceDiagnostics(window, session, touch, localPlay, signal) {
  const { document, performance } = window
  let record, meter, started, waiting, allowed, error, slot, firstDraw
  function restrict(limit) {
    // Turning on sharing is prospective. Turning it off also covers an
    // attempt in progress, even if the player changes their mind again.
    if (!record) return
    allowed = Math.min(allowed, limit)
    if (!allowed) record = meter = undefined
  }
  const journal = reportJournal(window, localPlay, signal, restrict)
  function count(key, n = 1) {
    if (record) increment(record, key, n)
  }
  function fault(key) {
    if (!record) return
    count(key)
    error = true
  }
  window.addEventListener('error', event => {
    if (event.target === window) fault('scriptErrors')
    else count('assetErrors')
  }, { signal, capture: true })
  window.addEventListener('unhandledrejection', () => fault('promiseErrors'), { signal })
  document.addEventListener('webglcontextlost', () => count('contextLosses'), { signal, capture: true })

  function begin(online, cup, requestedAt) {
    allowed = journal.mode
    if (!allowed) return
    const { world, local } = session
    started = requestedAt
    slot = local[0]
    waiting = undefined
    firstDraw = true
    error = false
    record = newReport()
    record.mode = online ? 'online' : world.lesson ? 'tutorial' : local.length > 1 ? 'split' : 'solo'
    record.cup = Number(!!cup)
    record.locale = language()
    const w = window.innerWidth, h = window.innerHeight
    record.display = w === h ? 'square' : w > h ? 'landscape' : 'portrait'
    meter = raceMeter(record, world, slot)
  }

  function confirm(world, rebase) {
    meter?.confirm(world, rebase)
  }

  function interrupt() {
    meter?.interrupt()
  }
  function network(stalled) {
    if (!record || record.mode !== 'online' || stalled === (waiting !== undefined)) return
    if (stalled) {
      waiting = performance.now()
      count('networkStalls')
      interrupt()
    } else {
      count('networkWaitMs', Math.max(0, Math.round(performance.now() - waiting)))
      waiting = undefined
    }
  }

  // Sample the primary local seat only. Its confirmed finish and race
  // position always come from the simulation, never a replay camera.
  function draw(input, pad, stalled, focused) {
    if (!record) return
    network(stalled)
    if (firstDraw) {
      firstDraw = false
      count('loadMs', Math.max(0, Math.round(performance.now() - started)))
    }
    if (!focused || stalled) return interrupt()
    const status = touch.status
    if (status === 'stale' && record.tilt !== 'stale') count('tiltDrops')
    record.tilt = status
    record.input = pad ? 'pad' : status === 'active' ? 'tilt' : session.controls.touchDriving &&
      touch.visible(session.local.length > 1) ? 'touch' : 'keys'
    record.autoGas = Number(!!(touch.automatic || !session.world.lesson && session.settings.aids[0].autoGas))
    error = false
    meter.sample(performance.now(), session.world, input)
  }

  function end(reason) {
    if (!record) return
    network(false)
    const { world, audio } = session
    const surface = document.getElementById('world')
    record.renderer = surface && !surface.hidden ? 'webgl' : 'canvas'
    if (audio.samplesMissing || audio.audioState() === 'unavailable') count('audioErrors')
    const results = meter.finish(world)
    record.outcome = reason === 'finish' && !world.lesson && record.progress < 100 ? 'timeout'
      : reason === 'close' && error ? 'error' : reason
    record = meter = undefined
    journal.append(results, allowed)
  }

  return { journal, begin, end, interrupt, confirm, count, network, draw }
}
