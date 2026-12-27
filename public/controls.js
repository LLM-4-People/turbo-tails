import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'
import { clamp } from './track.js'
import { createHaptics } from './haptics.js'
import { createOrbitInput, lookHeld } from './orbit-input.js'
import {
  createBindings, padGapMs, padGraceMs, buttonLabel, validButton, validKey, axes, xbox, buttonDown, pairDown, pedal,
  steeringInput, pressure, drivingActions, lookAxis,
} from './bindings.js'
export { xbox } from './bindings.js'

export const touchKeys = labels({ brake: words.brakeKey, drift: words.inputTouchDrift, use: words.item, gas: words.gas })
export const captureHoldMs = 1200

// Short B/Circle binds on release. Holding it remains a safe way to cancel
// even when every driving button, including the menu buttons, is assignable.
function captureButton(pending, selected, seat, now) {
  if (!selected) {
    if (seat.pressed & back) pending.finish(null)
    return
  }
  pending.blocked &= seat.held
  if (pending.since !== undefined) {
    if (now - pending.since >= captureHoldMs) pending.finish(null)
    else if (!(seat.held & back)) pending.finish(1)
    return
  }
  const pressed = seat.pressed & ~pending.blocked
  if (!pressed) return
  if (pressed & back) pending.since = now
  else {
    const index = 31 - Math.clz32(pressed & -pressed)
    if (validButton(index)) pending.finish(index)
    else pending.onInvalid?.(index)
  }
}

// Keep the selected direction through thumb wobble near a diagonal.
// Entry and release thresholds differ to avoid jitter on light pressure.
function direction(x, y, previous) {
  const h = Math.abs(x),
    v = Math.abs(y)
  if (previous) {
    if (h + 0.18 >= v && h > 0.35 && previous === (x > 0 ? 'right' : 'left')) return previous
    if (v + 0.18 >= h && v > 0.35 && previous === (y > 0 ? 'down' : 'up')) return previous
  }
  if (Math.max(h, v) < 0.56) return
  if (h > v) return x > 0 ? 'right' : 'left'
  return y > 0 ? 'down' : 'up'
}

const confirm = 1 << 0,
  back = 1 << 1,
  options = 1 << 9,
  testPad = 1 << 10
const tabs = new Set(['setup', 'browse', 'room', 'settings', 'bindings'])
function menuShortcut(screen, pressed) {
  if (screen === 'rename') {
    if (pressed & options) return 'rename-save'
    if (pressed & (1 << 2)) return 'rename-erase'
    if (pressed & (1 << 3)) return 'rename-shift'
    if (pressed & (1 << 4)) return 'rename-space'
    if (pressed & (1 << 5)) return 'rename-layout'
    return
  }
  if (pressed & options)
    return ['home', 'setup', 'browse', 'guide', 'room', 'playlist', 'race-rules'].includes(screen)
      ? 'proceed' : 'pause'
  if (screen === 'replay' && pressed & (1 << 2)) return 'photo'
  if (screen === 'setup') {
    if (pressed & (1 << 2)) return 'name'
    if (pressed & (1 << 3)) return 'random'
  }
  if (screen === 'bindings' || screen === 'settings') {
    if (pressed & (1 << 6)) return 'seatPrev'
    if (pressed & (1 << 7)) return 'seatNext'
  }
  if (tabs.has(screen)) {
    if (pressed & (1 << 4)) return 'tabPrev'
    if (pressed & (1 << 5)) return 'tabNext'
  }
}
function buttonBit(buttons, index) {
  return index !== null && buttonDown(buttons[index]) ? 1 << index : 0
}
function buttonMask(buttons) {
  let held = 0
  for (let i = 0; i < buttons.length && i < 31; i++) held |= buttonBit(buttons, i)
  return held
}

// The diagnostics panel uses the same input curves as a live race, without
// the race's history of menu confirmations, keyboard taps or touch input.
function matches(mask, pair) {
  return !!(mask & (1 << pair[0]) || (pair[1] !== null && mask & (1 << pair[1])))
}

export function padName(pad) {
  if (!pad) return tr(words.waiting)
  return pad.id?.replace(/\s*\([^)]*standard gamepad[^)]*\)$/i, '').trim() || tr(words.controller)
}

// Fixed physical names are used by the tester diagram and menu shortcuts.
const padNames = (pad) => labels([7, 0, 6, 5, 2, 4, 9, 11], i => buttonLabel(i, pad))
export const sony = padNames()
export const microsoft = padNames({ id: words.nameXbox })

const legendActions = ['gas', 'brake', 'drift', 'use', 'camera', 'pause']

export function createControls({ window, signal, settings }) {
  const { navigator, document, HTMLInputElement } = window
  const bindings = createBindings(settings, signal)
  const { getBindings, keyLabel, actionLabel, loadKeyLabels, observeKey } = bindings
  const haptics = createHaptics({ getBindings, signal })
  const { stopRumble } = haptics
  const { bindOrbit, resetOrbit, readOrbit } = createOrbitInput(getBindings, signal)
  const keys = new Set()
  const consumedKeys = new Set()
  // A short tap can begin and end between two animation frames.
  const bonusPress = new Set()
  const heldUse = [false, false]
  const queuedUse = [false, false]
  let touchUse = false, touchSampled = false, touchDrift = false
  const driftPress = new Set()
  const orbitPress = new Set()
  const mapping = new Map()
  const issues = []
  let unavailable = false
  function driverWaiting() {
    for (const seat of mapping.values()) if (seat.slot === primarySlot) return !!seat.stalled
    return false
  }
  // A tester can open after the pad has gone. Keep only the last reason
  // for each physical seat, independent of profile or device identity.
  function lastPadIssue(slot) {
    if (!signal.aborted && (slot === 0 || slot === 1)) return issues[slot]
  }
  const announced = new Map()
  const unplugged = new Set()
  const fingers = new Map()
  const replacements = new Map()
  let transformPads, nextReplacement = -1
  let lastCount = 0, primarySlot = 0, suspended = 0
  let hasTouch = !!navigator.maxTouchPoints
  let padDriving = false
  let touchDriving = hasTouch && !!window.matchMedia?.('(pointer: coarse)').matches
  let pedalTap = false
  let capture, localPlayers

  signal.addEventListener('abort', () => {
    suspended = 1
    reset()
    consumedKeys.clear()
    mapping.clear()
    announced.clear()
    unplugged.clear()
    replacements.clear()
    transformPads = localPlayers = undefined
  }, { once: true })

  // Keep physical seats for diagnostics. In a solo race the controller
  // that confirmed the start uses J1, including while a menu is open.
  function profileSlot(slot, players = localPlayers?.()) {
    return players === 1 ? 0 : slot
  }
  function capturePad(slot, devices = pads()) {
    if (devices.length < 2) return devices[0]
    if (localPlayers?.() !== 1) return connected(slot, devices)
    const driver = connected(0, devices, false)
    return slot ? devices.find(p => p !== driver && mapping.has(p.index)) : driver
  }
  function startCapture(slot, type, callback, onInvalid) {
    capture?.finish(null)
    if (suspended) {
      callback(null)
      return () => {}
    }
    const pad = type === 'buttons' && capturePad(slot)
    const pending = {
      slot, type, onInvalid,
      seat: pad && mapping.get(pad.index),
      blocked: pad ? buttonMask(pad.buttons) : 0,
      finish(value) {
        if (capture !== pending) return
        capture = undefined
        callback(value)
      },
    }
    capture = pending
    return () => pending.finish(null)
  }

  // A browser may reuse a released input index while the original controller
  // is still reporting through its radio. A replacement needs its own identity
  // for the lifetime of its connection, even after the first pad leaves.
  function identify(p) {
    const replacement = replacements.get(p.index)
    if (!replacement) return p
    if (replacement.raw !== p) {
      replacement.raw = p
      replacement.pad = {
        index: replacement.index,
        get id() {return p.id},
        get connected() {return p.connected},
        get axes() {return p.axes},
        get buttons() {return p.buttons},
        get mapping() {return p.mapping},
        get vibrationActuator() {return p.vibrationActuator},
        get hapticActuators() {return p.hapticActuators},
      }
    }
    return replacement.pad
  }
  function browserPads() {
    unavailable = false
    try {
      const list = []
      if (!signal.aborted) for (const pad of navigator.getGamepads?.() ?? [])
        if (pad?.connected) list.push(replacements.size ? identify(pad) : pad)
      return list
    } catch {
      unavailable = true
      return []
    }
  }
  let pollDevices
  function pads() {
    if (suspended) return []
    if (pollDevices) return pollDevices
    const list = browserPads()
    return transformPads ? transformPads(list, unplugged) : list
  }
  function consumeHeld(seat) {
    seat.consumed |= seat.held & ~seat.carry
  }

  function clearPadTaps(seat, interrupt) {
    // A short radio gap neutralizes the pad before the pause threshold.
    // It cannot count as the learner letting go of a charged drift.
    if (seat.drifting || seat.deferredDrift) interrupt?.()
    seat.itemButtons = seat.usedButtons = 0
    seat.drifting = seat.deferredDrift = false
    for (let i = 0; i < queuedUse.length; i++) if (queuedUse[i] === seat) queuedUse[i] = false
  }

  // A fresh pedal can itself wake native input. Require proof that the
  // pedal was at rest on both streams before accepting it on that frame.
  function restorePedals(seat, previous, slot) {
    const { buttons, triggerZone } = getBindings()[slot]
    for (const pair of [buttons.gas, buttons.brake]) for (const i of pair)
      if (i !== null && previous.nativeButtons[i] && !pressure(previous.nativeButtons[i], triggerZone) &&
          !pressure(previous.buttons[i], triggerZone)) seat.consumed &= ~(1 << i)
  }

  function takeTouch() {
    touchDriving = true
  }

  function releaseTouch() {
    let drifting = !!touchDrift
    touchDrift = touchUse = pedalTap = false
    for (const [id, button] of fingers) {
      drifting ||= button.dataset.action === 'drift'
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
      button.classList.remove('down')
    }
    fingers.clear()
    return drifting
  }

  function reset(keepPedals = false) {
    capture?.finish(null)
    if (!signal.aborted) {
      stopRumble()
      resetOrbit()
    }
    // Match a held controller pedal when the other split seat drops.
    // Keyup still runs in the pause menu, and blur always does a full reset.
    if (keepPedals && localPlayers?.() === 2) {
      const profiles = getBindings()
      for (const key of keys)
        if (!profiles.some(p => p.keys.gas.includes(key) || p.keys.brake.includes(key))) keys.delete(key)
    } else keys.clear()
    bonusPress.clear()
    releaseTouch()
    consumeItems(true)
    driftPress.clear()
    orbitPress.clear()
    for (const seat of mapping.values()) {
      // A disconnect pauses both drivers. Keep the other player's held
      // pedals live, but never carry a button press to a replacement.
      seat.carry = 0
      if (keepPedals && !seat.fresh) {
        const { gas, brake } = getBindings()[profileSlot(seat.slot)].buttons
        for (const button of [...gas, ...brake]) if (button !== null) seat.carry |= 1 << button
        seat.carry &= seat.held & ~seat.consumed
      }
      consumeHeld(seat)
      clearPadTaps(seat)
      seat.waitLook = true
    }
  }

  function sample(seat, pad, test, refocused, slot, inactive) {
    const { buttons, axes } = pad
    const held = buttonMask(buttons)
    seat.pressed = held & ~seat.held
    seat.held = held
    if (inactive || refocused || seat.fresh) {
      // Even light pressure can hold a remapped pedal below a digital press.
      const { triggerZone } = getBindings()[slot]
      seat.consumed = held
      for (let i = 0; i < buttons.length && i < 31; i++)
        if (pressure(buttons[i], triggerZone)) seat.consumed |= 1 << i
    } else if (seat.consumed) {
      // A trigger can drop its digital press before returning to rest.
      for (let released = seat.consumed & ~held; released; released &= released - 1) {
        const index = 31 - Math.clz32(released & -released)
        if (!trigger(pad, index, slot)) seat.consumed &= ~(1 << index)
      }
    }
    if (inactive || refocused || seat.waitForCenter) {
      const { axis, deadzone } = getBindings()[slot]
      seat.waitForCenter = !!steeringInput(pad, axis, deadzone)
    }
    const stick = direction(axes[0] || 0, axes[1] || 0, seat.stick)
    const right = direction(axes[2] || 0, axes[3] || 0, seat.right)
    // The next owner must release each control held while waiting. Mask
    // individual buttons before resolving opposing D-pad directions.
    if (inactive) {
      seat.muted = seat.consumed
      seat.waitStick = stick
      seat.waitRight = right
    } else if (seat.muted || seat.waitStick || seat.waitRight) {
      seat.muted &= seat.consumed
      seat.waitStick &&= stick
      seat.waitRight &&= right
    }
    const live = held & ~seat.muted
    seat.pressed &= live
    const dpad = direction(
      ((live >> 15) & 1) - ((live >> 14) & 1),
      ((live >> 13) & 1) - ((live >> 12) & 1),
      seat.dpad
    )
    const motion = !seat.waitStick && stick
    seat.active = seat.pressed || (motion && motion !== seat.stick) || (!seat.waitRight && right && right !== seat.right)
    // Track both sources while testing, so releasing the D-pad or leaving
    // diagnostics cannot replay a stick movement in the next menu.
    seat.direction = dpad || (!test && motion)
    seat.moved = seat.direction && (dpad ? dpad !== seat.dpad : stick !== seat.stick)
    seat.dpad = dpad
    seat.stick = stick
    seat.right = right
  }

  function keyDown(pair) {
    return keys.has(pair[0]) || (pair[1] !== null && keys.has(pair[1]))
  }

  function bind({
    menu, menuOwner, nav, pause, changed, unlock, device, testing, view, transform, alive, camera,
    suspend, resume, interrupt, canvas, players = () => menu() ? 0 : 1,
  }) {
    localPlayers = players
    transformPads = transform
    loadKeyLabels(navigator.keyboard)
    bindOrbit(canvas, () => players() === 2, {
      active: () => !suspended && !menu?.(),
      seat: (index) => mapping.get(index),
      down(pair) {
        if (!orbitPress.size) return keyDown(pair)
        const tap = orbitPress.delete(pair[0])
        const alternate = pair[1] !== null && orbitPress.delete(pair[1])
        return tap || alternate || keyDown(pair)
      },
    })
    const assigned = []
    function assign(pad, slot) {
      // The first driver on a new seat can steer immediately. A returning
      // controller must center the stick before driving again.
      const seat = { slot, index: pad.index, id: pad.id, fresh: true, waitForCenter: !!assigned[slot] }
      assigned[slot] = seat
      mapping.set(pad.index, seat)
    }
    function sameSource(a, b) {
      return a && b && a.index === b.index && a.id === b.id
    }
    // Both APIs may reconnect in either order. Prefer a direct identity,
    // then exact identities previously proven to be the same controller,
    // before falling back to the original model or admitting a spare.
    function restoreSeats(devices) {
      for (const match of ['direct', 'alias', 'model']) for (const prior of assigned) {
        if (!prior || mapping.get(prior.index) === prior) continue
        const pad = devices.find(p => {
          if (mapping.has(p.index)) return false
          if (match === 'direct') return sameSource(p, prior)
          if (match === 'model') return p.id === prior.id
          return sameSource(p, prior.confirmedMirror) || sameSource(p.confirmedMirror, prior) ||
            sameSource(p.confirmedMirror, prior.confirmedMirror)
        })
        if (pad) assign(pad, prior.slot)
      }
    }
    let repeat, fallback, recovering = false, refocused = false
    const cancel = () => {
      repeat = null
    }
    window.addEventListener('pointerdown', cancel, { capture: true, signal })
    // A blurred window can still receive animation frames. Stop polling
    // until the page is available again, preserving both seat assignments.
    // A device chooser can blur the window. Hiding, leaving and freezing
    // the page each require stronger cleanup, even after a previous blur.
    const reasons = ['', 'blur', 'hidden', 'pagehide', 'freeze']
    let blurred = false, away = false, frozen = false
    function focusLevel(blurEvent) {
      if (frozen) return 4
      if (away) return 3
      if (document.hidden) return 2
      // Suspend immediately even if blur precedes the document change.
      // A chooser can then cover the entire gap between two polls.
      if (blurEvent) return 1
      return (document.hasFocus?.() ?? !blurred) ? 0 : 1
    }
    // A hidden page may receive no animation frames before returning.
    suspended = focusLevel()
    function updateFocus(event) {
      if (event) {
        if (event.type === 'blur') blurred = true
        if (event.type === 'focus' || (event.type === 'visibilitychange' && !document.hidden)) blurred = false
        if (event.type === 'pagehide') away = true
        if (event.type === 'pageshow') away = blurred = frozen = false
        if (event.type === 'freeze') frozen = true
        if (event.type === 'resume') frozen = false
      }
      const level = focusLevel(event?.type === 'blur')
      if (level > suspended) {
        const first = !suspended
        suspended = level
        if (first) {
          cancel()
          reset()
        }
        suspend?.(reasons[level], first)
      } else if (!level && suspended) {
        suspended = 0
        refocused = true
        loadKeyLabels(navigator.keyboard)
        resume?.()
      }
    }
    for (const name of ['blur', 'focus', 'pagehide', 'pageshow'])
      window.addEventListener(name, updateFocus, { signal })
    for (const name of ['visibilitychange', 'freeze', 'resume'])
      document.addEventListener(name, updateFocus, { signal })
    window.addEventListener('keydown', (e) => {
      if (suspended) return
      // The key that completed a capture or opened pause can auto-repeat
      // after the overlay changes. Wait for a separate press in the new view.
      if (!e.repeat) consumedKeys.delete(e.code)
      if (!capture && !consumedKeys.has(e.code)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      cancel()
      if (e.repeat) return
      consumedKeys.add(e.code)
      if (e.code === 'Escape') return capture.finish(null)
      if (capture.type !== 'keys') return
      if (!validKey(e.code) || e.metaKey || e.altKey || e.ctrlKey) return capture.onInvalid?.(e.code)
      observeKey(e)
      capture.finish(e.code)
    }, { capture: true, signal })
    window.addEventListener('keydown', (e) => {
      if (suspended) return
      cancel()
      if (!e.repeat && !(['Space', 'Enter'].includes(e.code) && e.target.closest?.('[data-go=sound]')))
        unlock()
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') {
        if (e.code === 'Enter') e.target.blur()
        return
      }
      if (e.metaKey || e.altKey || e.ctrlKey) return
      if (e.code === 'Escape') {
        if (document.querySelector('dialog[open]')) return
        e.preventDefault()
        if (!e.repeat) pause()
        return
      }
      const profiles = getBindings()
      if (menu()) {
        if (tabs.has(view?.()) && (e.code === 'PageUp' || e.code === 'PageDown')) {
          e.preventDefault()
          if (!e.repeat) nav(e.code === 'PageUp' ? 'tabPrev' : 'tabNext')
          return
        }
        const d = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space'].indexOf(e.code)
        if (d === -1 && view?.() === 'pause' && profiles.some((p) => p.keys.pause.includes(e.code))) {
          e.preventDefault()
          if (!e.repeat) pause()
          return
        }
        if (d === -1 || (d >= 4 && e.target.closest?.('header button'))) return
        if (d >= 4 && e.target.closest?.('#director button:focus-visible')) {
          if (e.repeat) e.preventDefault()
          return
        }
        e.preventDefault()
        if (!e.repeat || d < 4) nav(['up', 'down', 'left', 'right', 'ok', 'ok'][d])
        return
      }
      for (const [slot, profile] of profiles.entries()) {
        for (const action in profile.keys) {
          if (!profile.keys[action].includes(e.code)) continue
          e.preventDefault()
          if (e.repeat) return
          consumedKeys.add(e.code)
          if (action === 'camera' || action === 'pause') {
            if (!slot || players() === 2) {
              if (action === 'camera') camera?.(slot)
              else pause()
            }
          } else {
            if (drivingActions.includes(action)) touchDriving = false
            keys.add(e.code)
            if (action === 'use') bonusPress.add(e.code)
            if (action === 'drift') driftPress.add(e.code)
            if (!drivingActions.includes(action)) orbitPress.add(e.code)
          }
          return
        }
      }
    }, { signal })
    window.addEventListener('keyup', (e) => {
      keys.delete(e.code)
      consumedKeys.delete(e.code)
    }, { signal })
    // Touch activation arrives on release. Some controls suppress the click.
    for (const name of ['pointerdown', 'pointerup', 'touchend', 'click'])
      window.addEventListener(
        name,
        (e) => {
          if (!e.isTrusted) return
          // A touch-capable browser can report zero points at startup.
          if (e.pointerType === 'touch' || e.type === 'touchend') {
            hasTouch = true
            // A camera tap or a delayed touch release must not take
            // acceleration away from a keyboard driver mid-race.
            if (!players()) takeTouch()
          }
          if (!e.target.closest?.('[data-go=sound],[data-go=listen],[data-go=preview]')) unlock()
        },
        { capture: true, passive: true, signal }
      )
    const nativeIndex = pad => replacements.get(pad.index)?.index ?? pad.index
    window.addEventListener('gamepadconnected', ({ gamepad }) => {
      announced.set(nativeIndex(gamepad), gamepad)
    }, { signal })
    window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
      const index = nativeIndex(gamepad)
      if (announced.get(index)?.id === gamepad.id) announced.delete(index)
      // A deferred event may follow a poll that already saw another
      // controller at this index. It no longer owns the seat or its motor.
      const current = mapping.get(index)
      if (current && current.id !== gamepad.id) return
      if (alive?.({ index, id: gamepad.id })) {
        // A replacement native slot can arrive while the last enhanced
        // packet is still fresh, just before the radio goes quiet.
        if (current) current.nativeUntil = window.performance.now() + padGapMs
        replacements.set(gamepad.index, { index: nextReplacement-- })
        return
      }
      // More than one native pad may reuse the same index before its
      // original controller stops reporting over Bluetooth.
      const original = mapping.get(gamepad.index)
      if (index !== gamepad.index && original && alive?.({ index: gamepad.index, id: original.id }))
        replacements.set(gamepad.index, { index })
      else replacements.delete(gamepad.index)
      stopRumble(index, gamepad.id)
      // A radio loss may have retired its seat one poll earlier.
      unplugged.add(index)
    }, { signal })
    const touch = document.querySelector('#touch')
    touch.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    touch.addEventListener('pointerdown', (e) => {
      if (suspended) return
      const b = e.target.closest('button')
      if (!b?.dataset.action) return
      e.preventDefault()
      if (b.getAttribute('aria-disabled') === 'true') return
      if (e.pointerType === 'touch') takeTouch()
      b.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId, b)
      if (b.classList.contains('down')) return
      // A completed tap survives a later cancellation before the next tick.
      if (b.dataset.action === 'use') {
        touchUse ||= b
        touchSampled = false
      }
      if (b.dataset.action === 'gas') pedalTap = true
      if (b.dataset.action === 'drift') touchDrift ||= b
      b.classList.add('down')
    }, { signal })
    const end = (e) => {
      const b = fingers.get(e.pointerId)
      if (!b) return
      fingers.delete(e.pointerId)
      if (touchUse === b && e.type === 'pointerup') touchUse = true
      for (const other of fingers.values()) if (other === b) return
      // Only lifting the last finger deliberately releases the drift.
      // Preserve an earlier complete tap if a later contact is canceled.
      if (b.dataset.action === 'drift') {
        if (touchDrift === b) touchDrift = e.type === 'pointerup'
        if (e.type !== 'pointerup' && !touchDrift) interrupt?.()
      }
      if (touchUse === b) touchUse = false
      if (b.dataset.action === 'gas' && e.type !== 'pointerup') pedalTap = false
      b.classList.remove('down')
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      touch.addEventListener(name, end, { signal })

    // A virtual Sony controller can replace its browser mirror, then
    // hand back to that exact live input when enhanced mode ends.
    function handoffMirror(seat, devices, now) {
      const { index, mirrorGap } = seat
      let mirror = seat.mirror
      // A proven mirror may miss one browser poll. Its radio owns the
      // deadline and revokes this allowance on an unplug or ambiguity.
      if (!mirror && mirrorGap?.until > now &&
          !devices.some(p => p.id === mirrorGap.pad.id && p.index !== mirrorGap.pad.index))
        mirror = mirrorGap.pad
      const next = devices.find(p => p.connected && !unplugged.has(p.index) && (
        (p.mirror?.connected && sameSource(p.mirror, seat)) ||
        (mirror?.connected && sameSource(mirror, p) &&
          !p.sony && !p.mirror && !p.awaitingInput && !mapping.has(p.index))
      ))
      if (!next) return false
      const alias = mapping.get(next.index)
      if (alias) {
        // A delayed positive match can reveal that the two seats came
        // from one controller. Keep the earlier seat, including its profile.
        if (alias.id !== next.id) return false
        const first = mapping.values().next().value
        const extra = first === seat ? alias : seat
        if (primarySlot === extra.slot) primarySlot = first.slot
        if (repeat?.seat === extra) cancel()
        clearPadTaps(extra, interrupt)
        assigned[extra.slot] = undefined
        mapping.delete(extra.index)
        if (extra === seat) return true
      }
      if (repeat?.seat === seat) cancel()
      mapping.delete(index)
      seat.index = next.index
      seat.id = next.id
      seat.awaitingInput = true
      clearPadTaps(seat, interrupt)
      mapping.set(next.index, seat)
      return true
    }

    function poll(now) {
      if (signal.aborted) return []
      updateFocus()
      if (suspended) return []
      // Menu callbacks may open another driver's setup before this poll
      // returns. Keep their prompts on the same neutralized seat snapshot.
      pollDevices = pads()
      try {
        return dispatch(now, pollDevices)
      } finally {
        pollDevices = undefined
      }
    }

    function dispatch(now, devices) {
      // A spare can replace a disconnected pad in the same poll. Preserve
      // the other seat and report the loss even when the count stays equal.
      const count = devices.length || mapping.size || recovering ? players() : 0
      let lost = false, driverLost = false, silent = 0, interrupted = false
      for (const [index, seat] of mapping) {
        const { id, slot } = seat
        const driver = count === 2 || (count === 1 && slot === primarySlot)
        const stopped = unplugged.has(index)
        const live = !stopped && devices.find(p => p.index === index && p.id === id)
        if (live) {
          // Keep the slot through radio retries. Allow one attempt and a
          // native handoff before pausing a driver who had live input.
          if (live.awaitingInput) {
            seat.silentAt ??= now + padGraceMs + padGapMs
            if (now >= seat.silentAt) {
              silent++
              if (driver && seat.sony && !seat.stalled) interrupted = true
              seat.stalled = true
            }
          } else if (seat.silentAt !== undefined) {
            seat.silentAt = undefined
            seat.stalled = false
          }
        } else {
          // Only an explicit browser connection still marked live can
          // bridge a missing poll. Never reuse its last controls or delay
          // an unplug, a radio handoff or a replacement.
          const native = announced.get(index)
          if (!stopped && !seat.sony && (!seat.awaitingInput || seat.gap) && native?.connected && native.id === id &&
              !devices.some(p => p.index === index || !mapping.has(p.index))) {
            const gap = seat.gap ??= {
              index, id, connected: true, awaitingInput: true, axes: [], buttons: [], until: now + padGapMs,
            }
            if (now < gap.until) {
              devices.push(gap)
              continue
            }
          }
          if (native?.id === id) announced.delete(index)
          // A disconnect event already stopped the old motor. The same
          // index can have a new adapter by the time this frame runs.
          if (!stopped) stopRumble(index, id)
          if (!stopped && handoffMirror(seat, devices, now)) continue
          issues[slot] = stopped ? 'disconnected' : unavailable ? 'unavailable'
            : devices.some(p => p.index === index) ? 'replaced'
            : seat.sony && seat.awaitingInput ? 'sony-gap' : 'missing'
          if (driver || (count === 1 && !recovering && mapping.size === 1)) {
            // An unplug can confirm an interruption already handled by
            // the pause menu. Free its seat without pausing again.
            if (!seat.stalled) interrupted = true
            driverLost = true
          }
          if (count !== 1 && slot === primarySlot) primarySlot = 0
          mapping.delete(index)
          lost = true
        }
      }
      unplugged.clear()
      if (replacements.size) for (const [native, { index }] of replacements)
        if (!devices.some((p) => p.index === native || p.index === index)) replacements.delete(native)
      if (count !== 1) recovering = false
      else if (driverLost) recovering = true
      const owner = menuOwner?.()
      const split = count === 2 || (count === 0 && owner !== undefined)
      if (split && assigned.length && mapping.size < 2 && devices.length > mapping.size)
        restoreSeats(devices)
      for (const p of devices) {
        if (mapping.size === 2) break
        if (mapping.has(p.index)) continue
        let slot = 0
        const other = mapping.size && mapping.values().next().value
        if (other) slot = 1 - other.slot
        // A second controller can join in the same poll the first drops.
        else if (split && lost && assigned[0] && !assigned[1]) slot = 1
        else if (recovering) {
          // If both pads dropped, reconnect order cannot identify the driver.
          // Prefer the model, using the last index to distinguish twins.
          const driver = assigned[primarySlot], spare = assigned[1 - primarySlot]
          slot = spare && spare.id === p.id && (driver?.id !== p.id || spare.index === p.index)
            ? spare.slot : primarySlot
        }
        assign(p, slot)
        // A returning native stream may now have a new browser index.
        // Only a newly seen match can take over for an unavailable solo
        // driver, after held controls return to neutral.
        if (other && devices.length === 2 && count === 1 && other.slot === primarySlot &&
            !p.sony && devices.some(d => d.index === other.index && d.sony &&
              ((d.awaitingInput && d.nativeMatch === p.index) ||
                (other.id === p.id && (d.awaitingInput || now <= other.nativeUntil))))) {
          fallback = { driver: other, native: assigned[slot], until: now + padGapMs }
          assigned[slot].waitForCenter = true
        }
      }
      let handoff, substitute
      if (fallback) {
        const { driver, native } = fallback
        const radio = devices.find(p => p.index === driver.index)
        if (count !== 1 || devices.length !== 2 || !radio?.sony ||
            mapping.get(driver.index) !== driver || mapping.get(native.index) !== native) fallback = undefined
        else if (radio.awaitingInput) {
          if (!fallback.waiting) handoff = native
          fallback.waiting = true
          if (primarySlot === driver.slot) substitute = native
        } else if (fallback.waiting && (primarySlot === native.slot || fallback.until === Infinity)) {
          // Windows can leave the temporary native stream latched when
          // enhanced reports resume. Once proven, the same pair also
          // survives quiet gaps where no native input was needed.
          primarySlot = driver.slot
          fallback.waiting = false
          fallback.until = Infinity
        } else if (fallback.waiting || now > fallback.until) fallback = undefined
      }
      const available = mapping.size - silent
      if (lost || interrupted || available !== lastCount) {
        changed(available, lost, devices, interrupted)
        lastCount = available
      }
      const pending = capture
      if (pending) {
        cancel()
        if ((view && view() !== 'bindings') ||
            (pending.seat && mapping.get(pending.seat.index) !== pending.seat)) pending.finish(null)
      }
      if (!mapping.size) {
        cancel()
        return devices
      }
      const inMenu = menu()
      const screen = inMenu && view?.()
      const solo = count === 1 && connected(0, devices, false)
      if (solo && !inMenu && !driverLost) {
        const { slot } = mapping.get(solo.index)
        if (!recovering || slot === primarySlot) {
          primarySlot = slot
          recovering = false
        }
      }
      const target = pending?.type === 'buttons' && capturePad(pending.slot, devices)
      const test = inMenu && testing?.()
      const blocked = (count === 1 ? driverLost : lost) || refocused
      if (lost || refocused || !inMenu || (repeat && (repeat.view !== screen || repeat.owner !== owner))) cancel()
      let command, cameras = 0
      for (const p of devices) {
        const seat = mapping.get(p.index)
        if (!seat) continue
        // A neutral placeholder can preserve the seat for several frames
        // before its first live Bluetooth report arrives.
        if (seat.gap && seat.gap !== p) seat.gap = undefined
        const previous = seat.sony
        const switched = !seat.fresh && !p.awaitingInput && !!previous !== !!p.sony
        const restored = switched || (seat.awaitingInput && !p.awaitingInput)
        if (seat === handoff || switched) clearPadTaps(seat, interrupt)
        if (p.awaitingInput && !seat.awaitingInput && seat.sony && !refocused)
          issues[seat.slot] = 'sony-gap'
        // A live native fallback also uses the virtual seat's index.
        seat.mirror = p.mirror
        seat.mirrorGap = p.mirrorGap
        seat.confirmedMirror = p.confirmedMirror ?? p.mirrorGap?.pad
        if (!p.awaitingInput) seat.sony = p.sony ? p : undefined
        seat.awaitingInput = p.awaitingInput
        const profile = profileSlot(seat.slot, count)
        // A spare taking over solo may already have deflected sticks or a
        // partially held pedal. Require release before it can drive.
        const inactive = inMenu && owner !== undefined && owner !== seat.slot
        sample(seat, p, test, refocused || restored || seat === handoff || (driverLost && count === 1), profile, inactive)
        if (switched && previous?.nativeButtons && !blocked && !inMenu && !pending)
          restorePedals(seat, previous, profile)
        // A menu may close between polls. Check the first live sample
        // against this driver's race bindings, including a solo pad on J2.
        if (inMenu || blocked || restored || seat === handoff || seat.fresh || seat.waitLook)
          seat.waitLook = inMenu || lookHeld(p, getBindings()[profile])
        if (repeat?.seat === seat && (switched || seat.direction !== repeat.action || seat.dpad !== repeat.dpad))
          cancel()
        // Keep menu confirmations and captures out of the race, including
        // when the same physical button was reassigned to another action.
        if (seat.carry) seat.carry &= inMenu && !pending && !refocused && !restored ? seat.held : 0
        if (pending || (inMenu && seat.pressed & (confirm | back | options | testPad)))
          consumeHeld(seat)
        if (seat.fresh) {
          seat.fresh = false
          if (!inactive) device?.(seat.slot, p)
          continue
        }
        // A neutral placeholder is neither a live sample nor a release.
        if (p.awaitingInput) {
          clearPadTaps(seat, interrupt)
          if (p === target) pending.finish(null)
          continue
        }
        if (inactive || blocked || restored || seat === handoff) continue
        if (pending) {
          captureButton(pending, p === target, seat, now)
          continue
        }

        // Online races keep running during a disconnect. An idle spare
        // must not claim the driver's seat just because it polled first.
        if (!inMenu && ((recovering && p === solo) || seat === substitute)) {
          const input = padActions(p, profile, seat)
          if (input.steer || input.gas || input.brake || input.drift || input.use) {
            primarySlot = seat.slot
            recovering = false
          }
        }
        // A button takes priority over motion. Two pads pressing together
        // can never confirm a second screen in the same animation frame.
        const pressed = seat.pressed
        // Two drivers can change their views together. In solo the pad
        // that confirmed the race may be the second connected controller.
        let button
        if (!inMenu && pressed) {
          if (solo && p !== solo) continue
          const { buttons } = getBindings()[profile]
          if (matches(pressed, buttons.camera)) cameras |= 1 << profile
          if (matches(pressed, buttons.pause)) button = 'pause'
        } else if (inMenu) {
          if (pressed & back) button = 'back'
          else if (pressed & testPad) button = 'testPad'
          else if (pressed & confirm) button = 'ok'
          else if (!test && pressed) {
            button = menuShortcut(screen, pressed)
            if (!button && screen === 'pause' && !seat.dpad &&
                matches(pressed, getBindings()[profile].buttons.pause)) button = 'pause'
          }
          if (button || seat.moved) consumeHeld(seat)
        }
        if (button && !command?.button) command = { seat, p, action: button, button: true }
        else if (!command && inMenu && seat.moved)
          command = { seat, p, action: seat.direction, dpad: seat.dpad }
        else if (!button && inMenu && seat.active) device?.(seat.slot, p)
      }
      refocused = false
      if (!command && repeat && now >= repeat.next) {
        // A slow frame may consume at most one repeat. Never replay a backlog.
        command = repeat
        command.p = connected(command.seat.slot, devices)
      }
      if (command) {
        const { seat, p, action, button } = command
        if (button) cancel()
        else {
          command.next = now + (command === repeat ? 120 : 365)
          command.view = screen
          command.owner = owner
          repeat = command
        }
        if ((!solo && (action === 'ok' || action === 'proceed')) ||
            (screen === 'pause' && (recovering || (solo && driverWaiting())) &&
              (action === 'ok' || action === 'back' || action === 'pause')))
          primarySlot = seat.slot
        device?.(seat.slot, p)
        if (action === 'pause') pause()
        else {
          unlock()
          nav(action, seat.slot)
        }
      } else if (cameras) {
        if (cameras & 1) camera?.(0)
        if (cameras & 2) camera?.(1)
      }
      return devices
    }
    return poll
  }

  function trigger(pad, i, slot = mapping.get(pad?.index)?.slot ?? 0) {
    return pressure(pad?.buttons[i], getBindings()[slot].triggerZone)
  }
  function padActions(pad, slot = mapping.get(pad?.index)?.slot ?? 0, seat, left = false, right = false) {
    const { buttons, axis, deadzone, triggerZone, invert, sensitivity } = getBindings()[slot]
    // The browser may update buttons between simulation steps. Sample
    // only bound actions here instead of rescanning every physical button.
    const physical = pad?.buttons
    const consumed = seat?.consumed ?? 0
    const stick = seat?.waitForCenter ? 0 : steeringInput(pad, axis, deadzone)
    const travel = clamp((Math.abs(stick) - deadzone) / (1 - deadzone), 0, 1)
    // Shape the response without sacrificing full lock at low sensitivity.
    let steer = travel ? Math.sign(stick) * (invert ? -1 : 1) *
      (travel * sensitivity) / (1 + travel * (sensitivity - 1)) : 0
    left ||= pairDown(physical, buttons.left, consumed)
    right ||= pairDown(physical, buttons.right, consumed)
    if (left || right) steer = Number(right) - Number(left)
    // Sample both bindings from this read, even when the first is held.
    const use = physical
      ? (buttonBit(physical, buttons.use[0]) | buttonBit(physical, buttons.use[1])) & ~consumed
      : 0
    if (seat) seat.itemButtons = use
    return {
      steer,
      gas: pedal(physical, buttons.gas, triggerZone, consumed),
      brake: pedal(physical, buttons.brake, triggerZone, consumed) || false,
      drift: pairDown(physical, buttons.drift, consumed),
      use: !!use,
    }
  }

  function read(slot, split, devices, defer = false) {
    if (suspended) return padActions()
    const profiles = getBindings()
    const primary = profiles[slot].keys
    const alternate = !split && profiles[1].keys
    function held(action) {
      if (keyDown(primary[action]) || (alternate && keyDown(alternate[action]))) return true
      if (!slot && fingers.size) for (const button of fingers.values()) if (button.dataset.action === action) return true
      return false
    }
    function pressed(set, action) {
      if (!set.size) return false
      let tapped = false
      for (const code of primary[action]) if (set.delete(code)) tapped = true
      if (alternate) for (const code of alternate[action]) if (set.delete(code)) tapped = true
      return tapped
    }
    const p = connected(slot, devices, split)
    const seat = mapping.get(p?.index)
    const left = held('left'), right = held('right')
    const input = padActions(p, slot, seat, left, right)
    // A connected but idle controller should not mask keyboard driving.
    const padAction = p && (input.gas || input.brake || input.drift || input.use || (input.steer && !left && !right))
    // Keep a deferred drift tap with the pad that supplied it. A replacement
    // can occupy the same seat before the next simulation step.
    const tap = pressed(driftPress, 'drift') || driftPress.has(slot)
    if (seat) {
      const drift = input.drift
      input.drift ||= !!seat.deferredDrift
      seat.deferredDrift = defer && (seat.deferredDrift || (drift && !seat.drifting))
      seat.drifting = drift
    }
    if (defer && tap) driftPress.add(slot)
    else driftPress.delete(slot)
    if (held('gas') || (!slot && pedalTap)) input.gas = 1
    if (tap || (!slot && touchDrift) || held('drift')) input.drift = true
    if (!slot && !defer) pedalTap = touchDrift = false
    if (held('brake')) input.brake = true
    // A release and a second tap can both happen before another poll.
    // Track the pad separately so a held key or finger cannot hide a press.
    const key = pressed(bonusPress, 'use')
    if (key) queuedUse[slot] = true
    if (seat) {
      if ((seat.itemButtons & ~seat.usedButtons) && queuedUse[slot] !== true) queuedUse[slot] = seat
      seat.usedButtons = seat.itemButtons
    }
    if (key || (!slot && touchUse) || held('use')) input.use = true
    // Only a new input added after this read can be an assisted press.
    if (input.use) heldUse[slot] = true
    if (!slot && (!p || input.gas || input.brake || input.steer || input.drift || input.use))
      padDriving = !!padAction
    return input
  }

  // An item tap can arrive between physics steps. Keep pad taps with the
  // same live connection and let keyboard, touch and assists survive a gap.
  function queueItem(slot, input, seat) {
    const touch = !slot && touchUse
    if (touch) touchSampled = true
    const pending = queuedUse[slot]
    if (pending && pending !== true && pending !== seat) queuedUse[slot] = false
    if (input.use && !heldUse[slot]) queuedUse[slot] = true
    heldUse[slot] = input.use
    input.use = !!(queuedUse[slot] || touch)
  }

  function consumeItems(release = false) {
    // Online seat changes can send a neutral command before the next read.
    if (touchSampled) touchUse = false
    queuedUse.fill(false)
    if (release) heldUse.fill(false)
  }

  function directions(profile, type, pad) {
    const { left, right } = profile[type]
    const label = (value) => type === 'keys' ? keyLabel(value) : buttonLabel(value, pad)
    const pair = (i) => label(left[i] ?? left[0]) + ' ' + label(right[i] ?? right[0])
    let keys = pair(0)
    if (left[1] !== null || right[1] !== null) keys += '|' + pair(1)
    if (type === 'buttons' && profile.axis !== -1) {
      const axis = axes[profile.axis]
      keys = (profile.invert ? tr(words.inputInvertedAxis, axis) : axis) + '|' + keys
    }
    return keys
  }
  function keyboardLegend(slot, split) {
    const profiles = getBindings()
    const merged = (action) => {
      const combined = !split && action !== 'pause' && action !== 'camera'
      const label = (seat) => action === 'steer'
        ? directions(profiles[seat], 'keys')
        : actionLabel(seat, 'keys', action, null, '|', combined)
      if (action === 'pause') return tr(words.inputEscapeKey) + '|' + label(slot)
      if (!combined) return label(slot)
      const result = label(0) + '|' + label(1)
      return [...new Set(result.split('|'))].join('|')
    }
    return ['steer', ...legendActions].map(merged)
  }
  function keyboardOrbit(slot) {
    const { keys } = getBindings()[slot]
    const primary = (name) => keyLabel(keys[name][0])
    return [
      ['lookUp', 'lookLeft', 'lookDown', 'lookRight'].map(primary).join(' '),
      primary('zoomIn') + '|' + primary('zoomOut'),
      actionLabel(slot, 'keys', 'recenter', null, '|'),
    ]
  }
  function padLegend(split) {
    const devices = pads()
    const first = connected(0, devices, split)
    const second = split && connected(1, devices)
    const mixed = first && second && xbox(first) !== xbox(second)
    const heading = mixed ? words.namePS + ' · ' + words.nameXbox
      : xbox(first || second) ? words.nameXbox : tr(words.controller)
    const profiles = getBindings()
    const label = (action, slot, pad) => {
      if (action === 'steer') return directions(profiles[slot], 'buttons', pad)
      if (action === 'look') return axes[lookAxis(profiles[slot])]
      if (action === 'zoom') {
        const { zoomIn, zoomOut } = profiles[slot].buttons
        return buttonLabel(zoomIn[0], pad) + ' / ' + buttonLabel(zoomOut[0], pad)
      }
      return actionLabel(slot, 'buttons', action, pad, '|')
    }
    function combined(action) {
      const brand = mixed ? 'mixed' : first || second
      const one = label(action, 0, brand)
      if (!split || one === label(action, 1, brand)) return one
      return tr(words.playerTag, 1) + ' · ' + label(action, 0, first || second) + '|' +
        tr(words.playerTag, 2) + ' · ' + label(action, 1, second || first)
    }
    return {
      heading, steer: combined('steer'), keys: legendActions.map(combined),
      orbit: ['look', 'zoom', 'recenter'].map(combined),
    }
  }

  function connected(slot, devices = pads(), split = true) {
    if (suspended) return
    if (!split) slot = primarySlot
    for (const pad of devices) if (mapping.get(pad.index)?.slot === slot) return pad
    if (!split) return devices[0]
  }

  // A browser can reconnect an identical model at the same index between
  // two polls. The seat record survives native snapshots but not a disconnect.
  function connection(slot, devices, split) {
    const pad = connected(slot, devices, split)
    if (pad && !pad.awaitingInput) return mapping.get(pad.index)
  }

  return {
    ...bindings, haptics, bind, read, reset, takeTouch, releaseTouch, queueItem, consumeItems, browserPads, connected, connection, lastPadIssue,
    setBindings(value) {
      // Never reinterpret a held pedal as a new action after editing controls.
      keys.clear()
      return bindings.setBindings(value)
    },
    get hasTouch() { return hasTouch },
    get touchDriving() { return touchDriving },
    get padDriving() { return padDriving },
    get unavailable() { return unavailable },
    driverWaiting,
    trigger, padActions, profileSlot, capturePad, startCapture, keyboardLegend, keyboardOrbit, padLegend, readOrbit,
  }
}
