import { language } from './i18n.js'
import { raceMeter } from './race-meter.js'
import { increment, newReport } from './race-report.js'
import { reportJournal } from './report-journal.js'

// One report per actual start. Do not retain event objects, identifying
// values, raw controls or traces. Only fixed-size counters survive a frame.
export function raceDiagnostics(window, session, touch, localPlay, signal) {
  const { document, performance } = window
  let record, meter, allowed, error, slot
  let requested, started, active, holding, waiting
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

  function visible() {
    return !document.hidden && document.hasFocus()
  }

  // A departure can wait for the circuit before it owns a race meter.
  // Discard this timestamp on any interruption, even during that wait.
  function request() {
    requested = visible() ? performance.now() : undefined
  }

  function begin(online, cup, requestedAt = requested) {
    requested = undefined
    allowed = journal.mode
    if (!allowed) return
    const { world, local } = session
    active = visible()
    started = active ? requestedAt : undefined
    slot = local[0]
    waiting = undefined
    holding = false
    error = false
    record = newReport()
    record.mode = online ? 'online' : world.lesson ? 'tutorial' : local.length > 1 ? 'split' : 'solo'
    record.cup = Number(!!cup)
    record.locale = language()
    const w = window.innerWidth, h = window.innerHeight
    record.display = w === h ? 'square' : w > h ? 'landscape' : 'portrait'
    meter = raceMeter(record, world, slot)
  }

  function mark() {
    if (record) return performance.now()
  }
  function confirm(world, rebase, now) {
    if (holding) network(false, now)
    meter?.confirm(world, rebase, now)
  }

  // An interruption stops the visible clock without splitting one
  // prediction hold into several incidents. Only accepted updates end it.
  function stopWait(now) {
    if (waiting === undefined) return
    if (record) count('networkWaitMs', Math.max(0, Math.round((now ?? performance.now()) - waiting)))
    waiting = undefined
  }
  function interrupt() {
    requested = started = undefined
    active = false
    stopWait()
    meter?.interrupt()
  }
  function resume(recovering) {
    if (record?.mode !== 'online' || session.screen !== 'race' || !visible()) return
    active = true
    // A reconnect freezes paints until rebase. Resume its visible wait
    // immediately while leaving the frame clock for the next live draw.
    if (recovering && session.paused) network(true)
  }
  function network(stalled, now) {
    if (!record || record.mode !== 'online') return
    if (!stalled) {
      stopWait(now)
      holding = false
    } else if (active && waiting === undefined) {
      waiting = now ?? performance.now()
      if (!holding) count('networkStalls')
      holding = true
      started = undefined
      meter.interrupt()
    }
  }

  // Sample the primary local seat only. Its confirmed finish and race
  // position always come from the simulation, never a replay camera.
  function draw(input, pad, stalled, focused, entry, stepped, rendering, steps, surface) {
    if (!record) return
    if (!focused) return interrupt()
    active = true
    const now = performance.now()
    if (stalled) return network(true, now)
    if (started !== undefined) {
      count('loadMs', Math.max(0, Math.round(now - started)))
      started = undefined
    }
    const status = touch.status
    if (status === 'stale' && record.tilt !== 'stale') count('tiltDrops')
    record.tilt = status
    record.input = pad ? 'pad' : status === 'active' ? 'tilt' : session.controls.touchDriving &&
      touch.visible(session.local.length > 1) ? 'touch' : 'keys'
    record.autoGas = Number(!!(touch.automatic || !session.world.lesson && session.settings.aids[0].autoGas))
    error = false
    meter.sample(now, session.world, input, entry, stepped, rendering, steps, surface)
  }

  function end(reason) {
    if (!record) return
    network(false)
    const { world, audio } = session
    const surface = document.getElementById('world')
    record.renderer = surface && !surface.hidden ? 'webgl' : 'canvas'
    if (audio.samplesMissing || audio.audioState() === 'unavailable') count('audioErrors')
    const results = meter.finish(world)
    // An elimination or sole survivor ends a race away from the timing beam.
    // A straggler still chasing a physical finisher can instead time out.
    const out = world.format === 'elimination' && world.contest.out
    const elimination = out && (out[slot] || out.every((tick, id) => tick || id === slot))
    record.outcome = reason === 'finish' && !world.lesson && !elimination && record.progress < 100 ? 'timeout'
      : reason === 'close' && error ? 'error' : reason
    record = meter = undefined
    journal.append(results, allowed)
  }

  return { journal, request, begin, end, interrupt, resume, confirm, count, network, mark, draw }
}
