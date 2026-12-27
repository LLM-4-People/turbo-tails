import { createTilt } from './tilt.js'
import { touchKeys } from './controls.js'
import { touchBonus } from './bonus.js'
import { tr } from './i18n.js'
import * as words from './dictionary.js'

// Touch controls remain available as a fallback when a controller drops.
// Motion and automatic acceleration belong to the touch driver alone.
export function createMobile(window, session, button, icon, notice) {
  const { document } = window
  const { controls, settings } = session
  const panel = document.querySelector('#touch')
  const camera = document.querySelector('#tools [data-go=camera]')
  const tilt = createTilt(window)
  const arrows = name => '<button data-action="' + name + '">' + icon('caret-' + name) + '</button>'
  panel.innerHTML = '<div>' + arrows('left') +
    button('tilt', '', 'steering-wheel', 'tilt-wheel', 'hidden') + arrows('right') +
    '</div><div>' + Object.keys(touchKeys).map(key =>
      '<button data-action="' + key + '"></button>').join('') + '</div>'
  const key = name => panel.querySelector('[data-action="' + name + '"]')
  const wheel = panel.querySelector('[data-go=tilt]')
  const needle = wheel.querySelector('svg')
  const gas = key('gas'), use = key('use')
  const updateBonus = touchBonus(use)
  let status, automatic, turn = 0, steering = 0, missing = false
  function visible(split) {
    return !split && (settings.touchMode === 1 ||
      (settings.touchMode === 0 && controls.hasTouch && (!session.controllers || controls.driverWaiting())))
  }
  function driving(show) {
    return show && (!session.controllers || controls.driverWaiting()) && controls.touchDriving
  }
  function apply() {
    panel.style.flexDirection = settings.touchSwap ? 'row-reverse' : ''
    panel.style.opacity = settings.touchOpacity / 100
  }
  function translate() {
    key('left').setAttribute('aria-label', tr(words.menuLeft))
    key('right').setAttribute('aria-label', tr(words.menuRight))
    for (const [name, label] of Object.entries(touchKeys))
      if (name !== 'use' || !session.world) key(name).textContent = label
    status = automatic = undefined
  }
  function canTilt() {
    return settings.touchTilt && !missing && tilt.status !== 'unsupported' && tilt.status !== 'denied'
  }
  function throttle(practice = !!session.world?.lesson) {
    return settings.touchGas || !practice && settings.aids[0].autoGas
  }
  function guide(practice) {
    if (!driving(visible(false))) return ''
    const prompt = settings.touchTilt && tilt.status === 'permission'
    const lines = []
    if (throttle(practice)) lines.push(tr(words.touchMobileHelp))
    if (canTilt() && !prompt) lines.push(tr(words.touchSteerHelp))
    return (prompt ? button('tilt', tr(words.touchEnable), 'steering-wheel', 'soft tilt-request') : '') +
      (lines.length ? '<p class="reserve">' + lines.join(' ') + '</p>' : '')
  }
  function show(on, spectating = false, waiting = false) {
    const showCamera = on && !session.world.lesson
    if (spectating) on = false
    const mobile = driving(on)
    const auto = mobile && !waiting && throttle()
    const moving = mobile && settings.touchTilt && document.hasFocus()
    if (moving) tilt.start()
    else tilt.stop()
    const state = moving ? tilt.status : 'off'
    if (status !== state) {
      if (state === 'active') missing = false
      else if (state === 'stale' && !missing) {
        missing = true
        notice(tr(words.touchFallback))
      }
      status = state
      wheel.hidden = state !== 'active' && state !== 'permission'
      wheel.setAttribute('aria-label', state === 'permission' ? tr(words.touchEnable) : tr(words.touchLevel))
      wheel.classList.toggle('request', state === 'permission')
    }
    turn = state === 'active' ? tilt.read(settings.touchGain) : 0
    const angle = Math.round(turn * 65)
    if (steering !== angle) {
      steering = angle
      needle.style.transform = 'rotate(' + angle + 'deg)'
    }
    if (automatic !== auto) {
      automatic = auto
      gas.classList.toggle('automatic', auto)
      gas.setAttribute('aria-label', auto ? tr(words.touchAutoGas) : touchKeys.gas)
      if (auto) gas.dataset.auto = tr(words.prefsAutomatic)
      else delete gas.dataset.auto
    }
    if (panel.hidden === on) {
      // A newly connected controller can hide a held pedal mid-race.
      if (!on && controls.releaseTouch()) session.world?.lesson?.interrupt()
      panel.hidden = !on
    }
    if (camera.hidden === showCamera) camera.hidden = !showCamera
  }
  function bonus(player) {
    if (!panel.hidden && !use.hidden) updateBonus(player)
  }
  return {
    visible, driving, apply, translate, guide, throttle, canTilt, show, bonus, tilt,
    start() { use.hidden = session.world.boxes === 'off' },
    get status() { return status || 'off' },
    get steer() { return turn },
    get automatic() { return automatic },
  }
}
