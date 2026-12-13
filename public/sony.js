import { buttonDown, defaultDeadzone, pressure, steeringInput, padGapMs, padGraceMs } from './bindings.js'
import { instance } from './instance.js'
import { sonyFilters, sonyInput, sonyOutput } from './sony-output.js'
import { sonyMotor } from './sony-motor.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

// Browser Gamepad indices are not HID identifiers. Bind the device selected
// by the user to just one seat. Do not persist indices or device identifiers.
function matches(id, productId) {
  const pid = /product:\s*([0-9a-f]{4})/i.exec(id)
  if (pid) return /vendor:\s*054c/i.test(id) && +('0x' + pid[1]) === productId
  if (/dualsense/i.test(id)) return /edge/i.test(id) ? productId===0x0df2 : productId===0x0ce6
  if (/dualshock/i.test(id))return productId===0x05c4 || productId===0x09cc
  return /wireless controller/i.test(id) && !/xbox|xinput|switch|nintendo|8bitdo/i.test(id)
}

class PadError extends Error {}

const title = () => tr(words.padSonyPermissionHint)
const releaseNotice = ok => ok
  ? tr(words.padSonyReleased)
  : tr(words.padSonyReleaseFailed)
const retryMs = [100, 300, 600]
const maxRadioWaitMs = 16 * padGraceMs
const claimKey = Symbol('Sony handle')
const newClaim = () => ({ held: false })

function neutral(pad) {
  return {
    ...pad, sony: true, awaitingInput: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({length: 18}, () => ({pressed: false, touched: false, value: 0})),
  }
}

export function sonySupport({ window, signal, settings, save, controls, changed }) {
  const { navigator, document: doc, performance } = window
  const { hid } = navigator
  const { browserPads: getPads, getBindings, haptics } = controls
  const { rumbleAdapter, setRumbleAdapter } = haptics
  // Compare each control to its own previous reading, or to rest. A held
  // pedal cannot turn noise on another stick into proof of a live stream.
  function moving(pad, previous) {
    const { axes, buttons } = pad
    const profiles = getBindings()
    for (let i = 0; i < axes.length; i++) {
      if (axes[i] === (previous?.axes[i] ?? 0)) continue
      // Either driver can take the solo seat. Unbound sticks navigate menus.
      let zone = Infinity
      for (const profile of profiles)
        if (profile.axis === i) zone = Math.min(zone, profile.deadzone)
      if (zone === Infinity) zone = defaultDeadzone
      if (steeringInput(pad, i, zone) !== steeringInput(previous, i, zone)) return true
    }
    for (let i = 0; i < buttons.length; i++) {
      const button = buttons[i], before = previous?.buttons[i]
      if (button.value === (before?.value ?? 0) && button.pressed === !!before?.pressed) continue
      if (buttonDown(button) !== buttonDown(before)) return true
      for (const { buttons: { gas, brake }, triggerZone } of profiles)
        if ((gas.includes(i) || brake.includes(i)) && pressure(button, triggerZone) !== pressure(before, triggerZone))
          return true
    }
    return false
  }
  const supported = typeof hid?.requestDevice === 'function'
  const handles = new Map()
  const seats = new Map()
  const paused = new Map()
  const frozen = new Map()
  const disconnected = new WeakSet()
  const optedOut = new WeakSet()
  let pending, releasing, generation = 0, virtualIndex = 1000
  const focused = () => !signal.aborted && !doc.hidden && doc.hasFocus?.() !== false
  let foreground = focused()
  const preferences = () => Array.isArray(settings.sony) ? settings.sony : []
  const link = pad => pad && seats.get(pad.index)
  const busy = () => !!pending || !!releasing
  const active = () => handles.size > 0
  function notify() {
    if (changed && !signal.aborted) queueMicrotask(() => { if (!signal.aborted) changed() })
  }
  function label(pad) {
    // Both the tester and a delayed press must refer to the current input.
    const seat = link(pad)
    if (!supported || pad?.awaitingInput || (pad?.sony && (seat?.view !== pad || seat.recoverUntil))) return ''
    if (pad && !seat && !sonyFilters.some(f => matches(pad.id, f.productId))) return ''
    if (releasing) return tr(words.padClosing)
    if (pending) return tr(words.padConnecting)
    if (!pad) return tr(words.padConnectSony)
    return rumbleAdapter(pad) ? tr(words.padSonyActive) : tr(words.padEnableSony)
  }
  function remember(device, enabled) {
    const options = new Set(preferences())
    if (enabled) {
      optedOut.delete(device)
      options.add(device.productId)
    } else {
      // A model preference can belong to two drivers. Keep the other
      // driver's grant without restoring the device just released.
      optedOut.add(device)
      const sibling = [...seats.values(), ...paused.values()].some(s =>
        s.device !== device && s.device.productId === device.productId && (!s.virtual || s.view || s.radioWait))
      if (!sibling) options.delete(device.productId)
    }
    settings.sony = [...options]
    save()
  }

  // An open in flight belongs to this page too. Keep the handle reserved
  // until both the final zero report and HID close have settled.
  async function close(s, immediate) {
    if (s.opening) await s.opening.catch(() => {})
    if (s.stop) await s.stop(immediate).catch(() => {})
    const d = s.device
    for (let i = 0; d.opened && i < 2; i++) {
      try { await d.close() } catch {}
    }
    return !d.opened
  }
  function retire(s, immediate = false) {
    if (s.closing) {
      if (immediate) s.stop?.(true).catch(() => {})
      return s.closing
    }
    if (s.view && !s.virtual && s.device.opened && foreground && focused() && alive(s.pad) && !s.recoverUntil) {
      const raw = getPads().find(p => p.index === s.pad.index && p.id === s.pad.id)
      if (raw) guard(s, raw, !disconnected.has(s.device))
    }
    s.retired = true
    clearTimeout(s.timer)
    s.retry?.()
    if (s.input) s.device.removeEventListener('inputreport', s.input)
    if (link(s.pad) === s) seats.delete(s.pad.index)
    s.closing = s.claim.closing = close(s, immediate).then(ok => {
      s.claim.closing = undefined
      if (ok) {
        s.claim.held = false
        handles.delete(s.device)
      }
      else s.closing = null // Leave failed closes visible for a deliberate retry.
      notify()
      return ok
    })
    if (s.motor && rumbleAdapter(s.pad) === s.motor) setRumbleAdapter(s.pad, null)
    notify()
    return s.closing
  }
  function cancel() {
    generation++
    pending?.resume?.()
    pending = null
  }
  // Trust a centred snapshot even while hidden. A held control stays
  // guarded until apply() observes a change from that exact snapshot.
  function releaseNeutral(pad) {
    for (const [index, old] of frozen)
      if ((!pad || (pad.index === index && pad.id === old.id)) && !moving(old)) frozen.delete(index)
  }
  function endPause(prior, fallback = true) {
    paused.delete(prior.device)
    // A missing grant must not hide an otherwise available native pad.
    if (fallback && !link(prior.pad)) releaseNeutral(prior.pad)
  }
  // Storage has already replaced settings.sony. Retire only models removed
  // by the other tab, including a matching chooser result still in flight.
  function sync(before) {
    if (signal.aborted || !Array.isArray(before)) return
    const current = preferences()
    for (const { productId } of sonyFilters) {
      if (!before.includes(productId) || current.includes(productId)) continue
      if (pending) (pending.revoked ??= new Set()).add(productId)
      for (const prior of paused.values()) if (prior.device.productId === productId) endPause(prior)
      for (const s of handles.values()) if (s.device.productId === productId) {
        if (s.pad) releaseNeutral(s.pad)
        retire(s)
      }
    }
  }
  async function release() {
    if (releasing || signal.aborted) return releasing
    cancel()
    releaseNeutral()
    paused.clear()
    settings.sony = []
    save()
    releasing = Promise.all([...handles.values()].map(s => retire(s)))
      .then(results => releaseNotice(results.every(Boolean)))
      .finally(() => { releasing = null; notify() })
    notify()
    return releasing
  }

  function enable(s) {
    const motor = sonyMotor(s.device, s.output, undefined, () => {
      // Chrome can retire the native slot before the first enhanced packet.
      if (s.input && !s.view && !s.placeholder) s.until = performance.now() + padGraceMs
    })
    s.stop = motor.close
    // A targeted stop from the Gamepad layer must retire this same handle.
    motor.close = () => retire(s, signal.aborted)
    if (!setRumbleAdapter(s.pad, motor)) return false
    s.motor = motor
    return true
  }
  function available(device) {
    const s = handles.get(device)
    return !s || s.closing || (!s.retired && (s.opening || (s.virtual && !s.view)))
  }
  // Another tab may still be sending its final stop when focus moves.
  // Retry only previously granted devices and only while still requested.
  async function open(s, current, restoring) {
    for (let i = 0; current() && !s.retired; i++) {
      try {
        return await s.device.open()
      } catch (error) {
        if (!restoring || i === retryMs.length || !['NetworkError', 'NotAllowedError'].includes(error?.name)) throw error
        if (!current() || s.retired) return
        await new Promise(resolve => {
          s.retry = resolve
          s.timer = setTimeout(resolve, retryMs[i])
        })
        s.retry = null
      }
    }
  }
  async function attach(device, requested, current, restoring = false) {
    const output = sonyOutput(device)
    if (!output) throw new PadError(tr(words.padSonyUnsupported))
    if (requested && !matches(requested.id, device.productId)) throw new PadError(tr(words.padSelectForPlayer))
    const previous = handles.get(device)
    // A new game can mount in the same window before the previous session
    // finishes its final motor stop. Wait only for this particular handle.
    const claim = instance(device, claimKey, newClaim)
    if (!restoring) previous?.retry?.()
    if (previous?.opening) await previous.opening.catch(() => {})
    const closing = previous?.closing ?? claim.closing
    if (closing) await closing
    if (!current() || disconnected.has(device)) return
    const prior = restoring && paused.get(device)
    let s = handles.get(device)
    if (s?.opening || s?.closing || !available(device) || (!s && (claim.held || device.opened)))
      throw new PadError(tr(words.padAlreadyInUse))
    if (s) {
      clearTimeout(s.timer)
      seats.delete(s.pad.index)
      s.waiting = null
      device.removeEventListener('inputreport', s.input)
    } else {
      claim.held = true
      s = {device, output, claim}
      handles.set(device, s)
    }
    let bound = false
    try {
      if (!device.opened) {
        s.opening = open(s, current, restoring)
        notify()
        await s.opening
        s.opening = null
      }
      if (!current() || s.retired || !device.opened) return
      const pad = requested && getPads().find(p => p.index === requested.index && p.id === requested.id)
      if (requested && (!pad || link(pad))) throw new PadError(tr(words.padSelectFromPanel))
      if (!pad && output.reportId !== 0x31) throw new PadError(tr(words.padPressAndRetry))
      s.pad = prior?.pad ?? {
        connected: true, index: pad ? pad.index : virtualIndex++,
        id: pad ? pad.id : device.productName || words.nameDualSense,
      }
      s.virtual = prior?.virtual ?? !pad
      s.independent = prior?.independent
      if (link(s.pad)) throw new PadError(tr(words.padBusy))
      if (output.reportId === 0x31) {
        s.input = ev => {
          const next = sonyInput(ev.reportId, ev.data, s.last)
          if (!next) return
          if (!s.view) {
            clearTimeout(s.timer)
            if (s.waiting && !s.waiting()) return retire(s)
            if (s.virtual && !enable(s)) return retire(s)
            if (s.waiting) remember(device, true)
            s.waiting = null
            s.view = {...s.pad, ...next, sony: true, mapping: 'standard'}
            s.radioWait = undefined
            notify()
          }
          s.last = next
          s.time = performance.now()
          s.recoverUntil = undefined
        }
        device.addEventListener('inputreport', s.input)
        if (prior?.view) {
          if (!pad || prior.enhanced || prior.radioWait) s.placeholder = prior.view
          s.radioWait = prior.radioWait
          s.until = performance.now() + (s.radioWait ?? padGraceMs)
        }
        if (!s.radioWait && (s.virtual || (!pad && prior))) s.timer = setTimeout(() => retire(s), padGraceMs)
      }
      seats.set(s.pad.index, s)
      if (!s.virtual && !enable(s)) throw new PadError(tr(words.padBusy))
      bound = true
      notify()
      return s
    } finally {
      if (!bound) await retire(s)
    }
  }

  // Remember exact device-to-seat choices only for the current page.
  // A persisted model preference alone never identifies a Gamepad slot.
  async function restore(retry) {
    if (!supported || !foreground || !focused() || busy() || !hid.getDevices) return
    const mark = generation
    const current = () => mark === generation && foreground && focused() &&
      (!retry || paused.get(retry.device) === retry)
    const waiting = retry ? [retry] : [...paused.values()]
    try {
      if (retry && !await handles.get(retry.device)?.closing) return
      if (!current() || !preferences().length) return
      const granted = (await hid.getDevices()).filter(d => preferences().includes(d.productId) && sonyOutput(d))
      for (const d of granted) {
        if (!current()) break
        if (optedOut.has(d) || (retry && d !== retry.device)) continue
        if (handles.has(d) && !handles.get(d).closing) continue
        const prior = paused.get(d)
        if (prior && !waiting.includes(prior)) continue
        if (!prior && (sonyOutput(d).reportId !== 0x31 || granted.filter(x => x.productId === d.productId).length !== 1)) continue
        const pad = prior && !prior.virtual && getPads().find(p => p.index === prior.pad.index && p.id === prior.pad.id)
        if (prior && !pad && !prior.view) continue
        await attach(d, pad, () => current() && preferences().includes(d.productId), true).catch(() => {})
      }
    } catch {} finally {
      if (current()) for (const prior of waiting) {
        if (paused.get(prior.device) !== prior) continue
        // A failed radio close still owns its sample until explicit release.
        endPause(prior, !retry || !handles.has(prior.device))
      }
    }
  }

  async function select(pad, current = () => true) {
    if (!label(pad) || busy() || !foreground || !focused()) return
    const request = pending = {}
    generation++
    notify()
    let device
    const valid = () => request === pending && foreground && focused() &&
      !request.revoked?.has(device?.productId) && current()
    try {
      const existing = link(pad)
      if (existing && existing.pad.id === pad.id) {
        releaseNeutral(pad)
        remember(existing.device, false)
        return releaseNotice(await retire(existing))
      }
      const filters = pad ? sonyFilters.filter(f => matches(pad.id, f.productId)) : sonyFilters
      if (navigator.userActivation?.isActive === false) {
        const granted = (await hid.getDevices()).filter(d => available(d) && filters.some(f => d.productId === f.productId && d.vendorId === f.vendorId) && sonyOutput(d))
        if (granted.length !== 1 || (pad && getPads().filter(p => matches(p.id, granted[0].productId)).length > 1)) return title()
        device = granted[0]
      } else {
        request.picking = true
        const picked = await hid.requestDevice({filters})
        if (pending !== request) return
        if (!picked.length) return tr(words.padSelectionCanceled)
        if (picked.length !== 1) return tr(words.padSelectOne)
        device = picked[0]
        // The browser's own chooser may temporarily take window focus.
        if (!foreground && !doc.hidden) await new Promise(resolve => { request.resume = resolve })
        request.picking = false
      }
      if (!valid()) return
      const session = await attach(device, pad, valid)
      if (!session || session.retired) return
      if (!valid()) {
        await retire(session)
        return
      }
      if (session.virtual && !session.view) {
        session.waiting = current
        return tr(words.padSonyActivationHint)
      }
      remember(device, true)
      return tr(words.padSonyTestHint)
    } catch (e) {
      if (!valid()) return
      if (e?.name === 'SecurityError') return title()
      if (e?.name === 'NotFoundError') return tr(words.padSelectionCanceled)
      if (e instanceof PadError) return e.message
      return tr(words.padSonyAccessFailed)
    } finally {
      if (pending === request) {
        pending = null
        notify()
        if (paused.size) restore()
      }
    }
  }

  // A quiet radio can stay paired without sending a new HID connect event.
  // Only retry a previously working stream on its exact, still granted device.
  function retryable(s) {
    return !!((s.view || s.radioWait) && !s.retired && foreground && focused() &&
      !busy() && hid.getDevices && !disconnected.has(s.device) && preferences().includes(s.device.productId))
  }
  function rememberSeat(s, enhanced) {
    const prior = {
      device: s.device, pad: s.pad, virtual: s.virtual, independent: s.independent,
      view: s.input ? neutral(s.pad) : undefined, enhanced, radioWait: s.radioWait,
    }
    paused.set(s.device, prior)
    return prior
  }
  function alive(pad) {
    const s = link(pad)
    if (s && s.pad.id === pad.id) {
      if (!s.device.opened) return retryable(s)
      const now = performance.now()
      if (!s.view) return now < s.until || retryable(s)
      if (now - s.time <= padGapMs) return true
      // A delayed callback does not prove a Bluetooth disconnect. Start a
      // bounded wait when we first observe the gap, even after a long frame.
      return now < (s.recoverUntil ??= now + padGraceMs) || retryable(s)
    }
    for (const prior of paused.values())
      if (prior.view && prior.pad.index === pad.index && prior.pad.id === pad.id) return true
    return false
  }

  // Windows can latch even a centred native sample when switching to
  // extended reports. A stale centre must not manufacture a button release.
  function guard(s, p, released = false) {
    if (p.awaitingInput) {
      if (s.view) s.view.nativeButtons ??= frozen.get(p.index)?.buttons
      return
    }
    if (released && !moving(p)) {
      frozen.delete(p.index)
      return
    }
    const axes = [...p.axes], buttons = p.buttons.map(({ pressed, value }) => ({ pressed, value }))
    if (s.view) s.view.nativeButtons = buttons
    const handoffUntil = released ? performance.now() + padGraceMs : 0
    const view = s.placeholder ??= neutral(s.pad)
    frozen.set(p.index, {id: p.id, axes, buttons, handoffUntil, view})
  }
  // An ambiguous poll cannot identify a mirror, but it can still prove
  // which native pads are independent before their sticks return to centre.
  function mirrorIndex(s, pads) {
    if (!s.virtual) return -1
    const independent = s.independent ??= new Map()
    let candidate = -1, count = 0, retained = 0, arriving
    for (let j = 0; j < pads.length; j++) {
      const p = pads[j]
      if (link(p) || !/dualsense|product:/i.test(p.id) || !matches(p.id, s.device.productId)) continue
      count++
      if (independent.get(p.index) === p.id) retained++
      else if (moving(p)) {
        independent.set(p.index, p.id)
        arriving = p.index
        retained++
      } else candidate = j
    }
    // A disconnected or reassigned slot can later hold a real mirror.
    if (retained < independent.size)
      for (const [index, id] of independent)
        if (!pads.some(p => p.index === index && p.id === id && !link(p))) independent.delete(index)
    // The restored WebHID name may differ from the browser's longer ID.
    // Only a new, unambiguous match can offer the waiting seat a fallback.
    s.nativeMatch = count === 1 ? arriving : undefined
    return count === 1 ? candidate : -1
  }
  // Identify only the native sample actually replaced in this poll.
  // Controls can then retain the seat across the handoff to Bluetooth.
  function present(s, pads, pos, view) {
    if (s.virtual) {
      view.mirror = pos < 0 ? undefined : pads[pos]
      if (view.awaitingInput) view.nativeMatch = s.nativeMatch
    }
    if (pos < 0) pads.push(view)
    else if (s.virtual || pads[pos].id === s.pad.id) pads[pos] = view
  }
  function apply(pads, unplugged) {
    if (!foreground) return []
    for (const [index, old] of frozen) {
      const pos = pads.findIndex(p => p.index === index)
      const p = pads[pos]
      // A browser slot can be reused by an identical pad between polls.
      if (!p || p.id !== old.id || unplugged?.has(index) || moving(p, old)) frozen.delete(index)
      // A frozen sample stays neutral through recovery and the brief
      // handoff after manual release. Fresh native motion always wins.
      else if (alive(p) || (old.handoffUntil && performance.now() < old.handoffUntil)) pads[pos] = old.view
      else pads.splice(pos, 1)
    }
    for (const prior of paused.values()) {
      if (!prior.view || link(prior.pad)) continue
      const pos = prior.virtual ? mirrorIndex(prior, pads) : pads.findIndex(p => p.index === prior.pad.index)
      if (prior.radioWait && !prior.virtual && pos >= 0 && !pads[pos].awaitingInput) continue
      present(prior, pads, pos, prior.view)
    }
    for (const s of seats.values()) {
      const pos = pads.findIndex(p => p.index === s.pad.index)
      const deadline = s.view ? s.recoverUntil : s.until
      const due = deadline !== undefined && deadline <= performance.now()
      if ((pos < 0 || pads[pos].awaitingInput) && (!s.device.opened || due) && retryable(s)) {
        // A browser may close the replacement handle immediately. Keep the
        // same backoff even then, without probing the controller each frame.
        if (s.radioWait && !due) {
          present(s, pads, s.virtual ? mirrorIndex(s, pads) : pos, s.placeholder)
          continue
        }
        const prior = rememberSeat(s, true)
        prior.radioWait = s.radioWait ? Math.min(maxRadioWaitMs, s.radioWait * 2) : padGraceMs
        present(prior, pads, s.virtual ? mirrorIndex(prior, pads) : pos, prior.view)
        retire(s)
        restore(prior)
        continue
      }
      if (!s.device.opened || (s.waiting && !s.waiting()) || (pos >= 0 && pads[pos].id !== s.pad.id)) {
        retire(s)
        continue
      }
      const mirror = mirrorIndex(s, pads)
      if (!alive(s.pad)) {
        if (s.radioWait || ((s.view || !s.virtual) && pos < 0)) retire(s)
        continue
      }
      // A live native pad stays usable. Otherwise hold only the seat,
      // never the previous trigger, stick or button values.
      const current = s.recoverUntil ? null : s.view
      if (!current && pos >= 0 && (s.view || s.radioWait || !s.placeholder)) continue
      const view = current ?? (s.placeholder ??= neutral(s.pad))
      if (s.view && !s.virtual) {
        if (pos >= 0) guard(s, pads[pos])
        else s.view.nativeButtons = undefined
      }
      present(s, pads, s.virtual ? mirror : pos, view)
    }
    return pads
  }

  function suspend(reason) {
    const immediate = reason === 'pagehide' || reason === 'freeze'
    foreground = false
    if (!pending?.picking || reason !== 'blur') cancel()
    for (const s of seats.values()) {
      // The radio can change modes while hidden, before its first packet.
      if (s.view) s.view.nativeButtons = undefined
      if (s.view || s.placeholder || !s.virtual) rememberSeat(s, !!s.view && alive(s.pad))
    }
    for (const s of handles.values()) retire(s, immediate)
  }
  function resume() {
    if (foreground || !focused()) return
    foreground = true
    pending?.resume?.()
    restore()
  }
  if (supported) {
    signal.addEventListener('abort', () => {
      foreground = false
      cancel()
      paused.clear()
      frozen.clear()
      for (const s of handles.values()) retire(s, true)
    }, { once: true })
    hid.addEventListener('disconnect', e => {
      disconnected.add(e.device)
      const prior = paused.get(e.device)
      if (prior) endPause(prior)
      const s = handles.get(e.device)
      if (s) retire(s)
    }, { signal })
    hid.addEventListener('connect', e => {
      disconnected.delete(e.device)
      restore()
    }, { signal })
    restore()
  }
  return {label, select, apply, busy, active, alive, release, suspend, resume, sync}
}
