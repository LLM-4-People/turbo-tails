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
// Bluetooth reports and Chrome's gamepad snapshot can straddle a frame.
const mirrorLagMs = 40
const analogTolerance = 4 / 255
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
  // Samples from separate clocks may land between two analog reports.
  // At rest the interval has zero width. Digital controls stay exact.
  const outside = (value, a, b, tolerance) =>
    value < Math.min(a, b) - tolerance || value > Math.max(a, b) + tolerance
  // Compare each control to its own previous reading, or to rest. A held
  // pedal cannot turn noise on another stick into proof of a live stream.
  function moving(pad, previous, tolerance = 0, start = previous) {
    const { axes, buttons } = pad
    const profiles = getBindings()
    for (let i = 0; i < axes.length; i++) {
      if (!outside(axes[i], previous?.axes[i] ?? 0, start?.axes[i] ?? 0, tolerance)) continue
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
      // Chrome and the enhanced report use different digital thresholds
      // for L2/R2. Compare their physical travel when checking a mirror.
      if (tolerance && (i === 6 || i === 7)) {
        const zone = Math.min(profiles[0].triggerZone, profiles[1].triggerZone)
        if (outside(pressure(button, 0), pressure(before, 0), pressure(start?.buttons[i], 0), tolerance) &&
            (pressure(button, zone) || pressure(before, zone))) return true
        continue
      }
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
    if (!supported || pad?.awaitingInput || (pad?.mirror && !pad.sony) ||
        (pad?.sony && (seat?.view !== pad || seat.recoverUntil))) return ''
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
      s.peers = prior?.peers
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
      device: s.device, pad: s.pad, virtual: s.virtual, peers: s.peers,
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

  // Chrome can mutate a Gamepad between polls. A comparison needs the
  // values at the time of the previous match, not another live reference.
  function snapshot(p, out = { axes: [], buttons: [] }) {
    for (let i = 0; i < p.axes.length; i++) out.axes[i] = p.axes[i]
    for (let i = 0; i < p.buttons.length; i++) {
      const button = out.buttons[i] ??= {}
      button.pressed = p.buttons[i].pressed
      button.value = p.buttons[i].value
    }
    return out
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
    const { axes, buttons } = snapshot(p)
    if (s.view) s.view.nativeButtons = buttons
    const handoffUntil = released ? performance.now() + padGraceMs : 0
    const view = s.placeholder ??= neutral(s.pad)
    frozen.set(p.index, {id: p.id, axes, buttons, handoffUntil, view})
  }
  // A continuous pedal or steering change may stay a frame ahead on
  // either interface. Keep the last mismatched pair only, reusing it.
  function echo(peer, p, radio, active) {
    if (!radio) return
    if (active && !moving(p, radio, analogTolerance)) {
      peer.observed = undefined
      return p
    }
    if (peer.ambiguous && !peer.bound) return
    const awake = moving(radio)
    if (!active && !awake) return
    const now = performance.now()
    let same
    if (now - peer.observed <= mirrorLagMs) {
      if (active && peer.radio && !moving(p, peer.radio, analogTolerance, radio)) same = p
      else if (awake && !moving(radio, peer.raw, analogTolerance, p)) same = radio
    }
    peer.raw = snapshot(p, peer.raw)
    peer.radio = snapshot(radio, peer.radio)
    peer.observed = now
    return same
  }
  // A frozen native sample does not become a second player when the
  // radio moves. Give a known mirror a short lead on the next packet.
  function independent(peer, p, s, radio) {
    // The very first press can lead an idle radio by a frame too.
    if (!peer.sample) {
      if (!radio || peer.ambiguous || (moving(radio) &&
          moving(p, radio, analogTolerance, null) && moving(radio, p, analogTolerance, null))) return true
    } else {
      if (!peer.bound) return true
      if (!peer.rest && !moving(p, peer.sample)) return false
    }
    const now = performance.now()
    return now >= (peer.deadline ??= now + mirrorLagMs) && (!peer.sample || now - s.time < mirrorLagMs)
  }
  // Reindexed native samples may belong to either of two explicitly
  // paired radios. Require distinct matches unique to one live source.
  function disputed(s, peer, p, sessions) {
    for (const other of sessions.values()) {
      if (other.device === s.device || other.device.productId !== s.device.productId) continue
      peer.ambiguous = true
      if (!p || !other.view || other.view.awaitingInput || other.recoverUntil ||
          !moving(p, other.view, analogTolerance)) return true
    }
    return false
  }
  // Retain an unambiguous mirror through another pad joining. A second
  // controller that ever moves independently keeps its seat, even if
  // both drivers later hold the same throttle or steering angle.
  function mirrorIndex(s, pads, unplugged, pos) {
    s.mirrorGap = undefined
    s.nativeMatch = undefined
    // If the selected native slot is still present it is authoritative.
    // Any siblings seen beside it are distinct even after it disappears.
    if (pos >= 0 && pads.length === 1) {
      s.peers?.clear()
      return pos
    }
    const peers = s.peers ??= new Map()
    let candidate = -1, mirror = -1, count = 0, arriving
    let match = -1, matchesFound = 0
    const radio = !s.recoverUntil && !s.view?.awaitingInput && s.view
    for (let j = 0; j < pads.length; j++) {
      const p = pads[j]
      if (p.sony || link(p) || !/dualsense|product:/i.test(p.id) || !matches(p.id, s.device.productId)) continue
      count++
      let peer = peers.get(p.index)
      if (peer?.id !== p.id || unplugged?.has(p.index) || (peer.gap && peer.gap.until <= performance.now())) {
        peer = { id: p.id, ambiguous: unplugged?.has(p.index) }
        peers.set(p.index, peer)
      }
      peer.gap = undefined
      if (pos >= 0) {
        peer.bound = false
        peer.independent = true
      }
      if (peer.independent) continue
      const active = moving(p)
      if (!peer.bound && (seats.size > 1 || paused.size) &&
          (disputed(s, peer, active && p, seats) || disputed(s, peer, active && p, paused))) {
        peer.sample = undefined
        continue
      }
      // A live native control can predate the first Bluetooth report.
      // Leave it usable without inferring two pads from a missing packet.
      if (!s.view && !s.placeholder) {
        if (active) {
          peer.pending = true
          peer.raw = snapshot(p, peer.raw)
          peer.observed = performance.now()
        }
        continue
      }
      if (radio) peer.native = undefined
      const same = echo(peer, p, radio, active)
      // After a proven match, a live native fallback still belongs to
      // this seat. Keep a latched sample quiet until the first change.
      // Changing source invokes the normal held-input and camera guards.
      if (!radio && peer.bound && peer.sample &&
          (peer.native || (active && (peer.rest || moving(p, peer.sample))))) {
        peer.native ??= { ...s.pad, mapping: 'standard' }
        peer.native.axes = p.axes
        peer.native.buttons = p.buttons
        snapshot(p, peer.sample)
        peer.rest = !active
        peer.deadline = undefined
      } else if (same) {
        // The only matching pad can already be held on first sight.
        // Twins and replacements need another distinct matching position.
        if (!peer.ambiguous) candidate = j
        if (peer.sample && moving(same, peer.sample, analogTolerance)) match = j
        matchesFound++
        peer.sample = snapshot(same, peer.sample)
        peer.deadline = undefined
        peer.rest = !active
      } else if (!active && !peer.pending && (!peer.deadline || peer.sample)) {
        if (!peer.sample) candidate = j
        peer.deadline = undefined
        peer.rest = true
      } else if ((!active && peer.pending) || independent(peer, p, s, radio)) {
        peer.independent = true
        peer.bound = false
        if (!peer.deadline) arriving = p.index
      } else candidate = j
      peer.pending = false
      if (peer.bound) mirror = j
    }
    // A disconnected or reassigned slot can later hold a real mirror.
    if (count < peers.size) for (const [index, peer] of peers) {
      const pad = pads.find(p => p.index === index)
      if (pad && !pad.sony && !link(pad) && pad.id === peer.id) continue
      if (!pad && !count && peer.bound && peer.sample && !unplugged?.has(index)) {
        const now = performance.now()
        peer.gap ??= { pad: peer.pad, until: now + padGapMs }
        if (now < peer.gap.until) {
          s.mirrorGap = peer.gap
          continue
        }
      }
      peers.delete(index)
    }
    // The restored WebHID name may differ from the browser's longer ID.
    // Only a new, unambiguous match can offer the waiting seat a fallback.
    if (pos >= 0) return pos
    s.nativeMatch = count === 1 ? arriving : undefined
    if (mirror < 0 && matchesFound === 1) mirror = match
    if (mirror < 0 && count === 1) mirror = candidate
    if (mirror >= 0 && s.view) {
      const owner = peers.get(pads[mirror].index)
      owner.bound = true
      owner.pad = pads[mirror]
      // Even an idle twin already has its own slot. When the mirror
      // disappears, the survivor must never become its replacement.
      if (count > 1) for (const peer of peers.values()) if (peer !== owner) peer.independent = true
    } else if (count > 1) {
      for (const peer of peers.values()) peer.ambiguous = true
    }
    return mirror
  }
  // Identify only the native sample actually replaced in this poll.
  // Controls can then retain the seat across the handoff to Bluetooth.
  function present(s, pads, pos, view) {
    const mirror = pos >= 0 && pads[pos].index !== s.pad.index ? pads[pos] : undefined
    const peer = mirror && s.peers.get(mirror.index)
    if (peer && view.awaitingInput) view = peer.native ?? view
    view.mirror = mirror
    view.confirmedMirror = peer?.sample ? mirror : undefined
    view.mirrorGap = s.mirrorGap
    if (view.awaitingInput) view.nativeMatch = s.nativeMatch
    if (pos < 0) pads.push(view)
    else if (mirror || pads[pos].id === s.pad.id) pads[pos] = view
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
      const pos = pads.findIndex(p => p.index === prior.pad.index)
      if (prior.radioWait && !prior.virtual && pos >= 0 && !pads[pos].awaitingInput) continue
      present(prior, pads, mirrorIndex(prior, pads, unplugged, pos), prior.view)
    }
    for (const s of seats.values()) {
      const pos = pads.findIndex(p => p.index === s.pad.index)
      const deadline = s.view ? s.recoverUntil : s.until
      const due = deadline !== undefined && deadline <= performance.now()
      if ((pos < 0 || pads[pos].awaitingInput) && (!s.device.opened || due) && retryable(s)) {
        // A browser may close the replacement handle immediately. Keep the
        // same backoff even then, without probing the controller each frame.
        if (s.radioWait && !due) {
          present(s, pads, mirrorIndex(s, pads, unplugged, pos), s.placeholder)
          continue
        }
        const prior = rememberSeat(s, true)
        prior.radioWait = s.radioWait ? Math.min(maxRadioWaitMs, s.radioWait * 2) : padGraceMs
        present(prior, pads, mirrorIndex(prior, pads, unplugged, pos), prior.view)
        retire(s)
        restore(prior)
        continue
      }
      if (!s.device.opened || (s.waiting && !s.waiting()) || (pos >= 0 && pads[pos].id !== s.pad.id)) {
        retire(s)
        continue
      }
      const live = alive(s.pad)
      const mirror = mirrorIndex(s, pads, unplugged, pos)
      if (!live) {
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
      present(s, pads, mirror, view)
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
