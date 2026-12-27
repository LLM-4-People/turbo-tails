import { circuits } from './track.js'
import { lineup } from './persona.js'
import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'

const stages = labels({
  drivers: words.resultDriversAndKarts,
  textures: words.resultScenery,
  shaders: words.resultLighting,
  warmup: words.resultTrackEffects,
  course: words.track,
})

// The garage is usable on the first frame, including while the world
// streams in. Only an explicit departure or join needs the whole stage.
export function sceneLoader({ modal, button, icon, notice, restoreControl, graphics }) {
  const { ready, loadScene, sceneReady, sceneProgress } = graphics
  const document = modal.ownerDocument
  const window = document.defaultView
  let pending, requested = false
  const failure = id => notice(sceneProgress(id).retryable ? tr(words.resultTrackUnavailable) : tr(words.resultImagesUnavailable))
  // Once a screen asks for a scene, only its live job can post errors.
  ready.catch(() => { if (!requested) failure() })

  function clear(restore = false) {
    if (!pending) return
    const { timer, frame, panel, trigger, scroll } = pending
    pending = null
    window.clearTimeout(timer)
    window.cancelAnimationFrame(frame)
    panel?.remove()
    trigger?.removeAttribute('aria-disabled')
    if (modal.hasAttribute('data-boarding')) {
      delete modal.dataset.boarding
      if (restore) {
        modal.scrollTop = scroll
        if (trigger) restoreControl(trigger)
      }
    }
  }

  function show(job, driver) {
    const { id, resume } = job
    const panel = job.panel = document.createElement('div')
    const loading = tr(words.resultLoading)
    const meter = `<div class="heat">
      <span role="status"></span><b aria-hidden="true"></b>
      <div role="progressbar" aria-label="${loading}"><i></i></div>
    </div>`
    if (!resume) {
      panel.className = 'priming'
      panel.innerHTML = meter
    } else {
      const online = id === undefined
      const title = online ? tr(words.multiplayer) : circuits[id] ?? tr(words.mysteryTrack)
      const cover = id >= 0 ? 'map' + id : 'surprise'
      job.scroll = modal.scrollTop
      modal.dataset.boarding = ''
      panel.className = 'departure warming ' + cover
      panel.innerHTML = `<div class="launch-sky"></div>
        <div class="launch-details">
          <span>${icon(online ? 'users' : 'flag-checkered')}${loading}</span>
          <strong>${title}</strong>
          ${meter}
        </div>
        <div aria-hidden="true">${lineup(driver)}</div>
        ${button('leave', tr(words.cancel), 'arrow-left')}`
    }
    modal.append(panel)
    if (resume) panel.querySelector('button').focus({ preventScroll: true })
    const stage = panel.querySelector('[role=status]')
    const value = panel.querySelector('b')
    const progress = panel.querySelector('[role=progressbar]')
    let step, percent
    function advance() {
      const { done, total, stage: phase } = sceneProgress(id)
      if (step !== phase) {
        step = phase
        stage.textContent = stages[phase] ?? tr(words.resultPreparing)
      }
      const n = Math.floor((100 * done) / total)
      if (percent !== n) {
        percent = n
        value.textContent = tr(words.percent, n)
        progress.setAttribute('aria-valuenow', n)
        progress.firstChild.style.transform = 'scaleX(' + n / 100 + ')'
      }
      job.frame = window.requestAnimationFrame(advance)
    }
    advance()
  }

  function wait(id, driver, resume) {
    requested = true
    if (pending && pending.id === id && pending.resume === resume) return true
    clear()
    if (sceneReady(id)) return false
    const job = pending = { id, resume }
    if (resume) {
      job.trigger = modal.querySelector('[data-primary]')
      job.trigger?.setAttribute('aria-disabled', 'true')
    }
    // No minimum display time, and no flash of UI for a quick decode.
    job.timer = window.setTimeout(() => show(job, driver), 140)
    loadScene(id, !!resume).then(
      () => {
        if (pending !== job) return
        clear()
        resume?.()
      },
      () => {
        if (pending !== job) return
        clear(true)
        failure(id)
      }
    )
    return true
  }

  function cancel() {
    if (!pending?.resume) return false
    clear(true)
    return true
  }

  return { wait, clear, cancel }
}
