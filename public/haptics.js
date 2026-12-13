import { clamp, driftThreshold, hz } from './track.js'
import { inTransit } from './altitude.js'
import { water } from './branches.js'
import { driving } from './bindings.js'
import { fizzTick, lobTick } from './fizz.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

// A low-frequency thump communicates load. The high-frequency motor marks
// traction changes and short, precise cues like a drift ready for release.
const level = (label, gain) => Object.defineProperty([label, gain], 0, { get: () => tr(label) })
export const rumbleLevels = [
  level(words.vibrationOff, 0),
  level(words.padRumbleLight, 0.38),
  level(words.padRumbleMedium, 0.68),
  level(words.padRumbleStrong, 1),
]
const effect = 'dual-rumble'

// Older implementations may omit effects or return an empty list. Try
// the advertised actuator, but never infer motor support from the pad ID.
function dual(a) {
  if (typeof a?.playEffect !== 'function') return false
  const effects = a.effects
  return effects?.length ? effects.includes(effect) : a.type !== 'trigger-rumble'
}

function usable(a) {
  try {
    return dual(a) || typeof a?.pulse === 'function'
  } catch {
    return false
  }
}

// Space incidental surface cues further apart than actionable ones.
// Impacts can interrupt a lighter pulse immediately.
const spacing = [0, 465, 255, 110, 0]
// [strong motor, weak motor, milliseconds, interrupt priority]
const pulses = {
  fall: [1, 0.28, 194, 4],
  hit: [0.96, 0.89, 155, 4],
  bump: [0.78, 0.53, 106, 3],
  contact: [0.58, 0.67, 71, 3],
  guard: [0.26, 0.97, 93, 3],
  landing: [0.85, 0.33, 98, 3],
  return: [0.7, 0.68, 122, 3],
  reform: [0.1, 0.6, 68],
  trick: [0.12, 0.63, 77, 2],
  stunt: [0.74, 0.52, 104, 3],
  perfect: [0.84, 0.92, 147, 3],
  go: [0.57, 0.32, 122, 2],
  ready: [0.09, 0.83, 64, 3],
  drift: [0.54, 0.67, 113, 2],
  turbo: [0.61, 0.34, 108, 2],
  draft: [0.18, 0.44, 73],
  jump: [0.42, 0.49, 74, 2],
  stream: [0.59, 0.71, 139, 3],
  soar: [0.13, 0.6, 131, 3],
  ring: [0, 0.69, 56, 2],
  float: [0.53, 0.68, 129, 3],
  surface: [0.42, 0.19, 94, 2],
  danger: [0.41, 0.88, 87, 2],
  splash: [0.32, 0.54, 94],
  sand: [0.39, 0.24, 114],
  ice: [0.03, 0.51, 58],
  slip: [0.12, 0.36, 43],
  brake: [0.46, 0.23, 82],
  jolt: [0.25, 0.58, 65],
  pick: [0, 0.49, 48],
  volley: [0.53, 0.41, 78],
  lob: [0.06, 0.27, 51, 2],
  fizz: [0.04, 0.38, 116, 2],
  shock: [0.64, 0.61, 98, 2],
  shield: [0.15, 0.68, 92, 2],
  magnet: [0.29, 0.53, 124, 2],
  gum: [0.36, 0.32, 55, 2],
}
const aliases = {
  reserve: 'pick',
  overflow: 'turbo',
  star: 'turbo',
  pass: 'draft',
  trail: 'turbo',
  spring: 'jump',
  feather: 'soar',
  launch: 'soar',
  sky: 'stream',
  burst: 'shock',
  storm: 'shock',
  slow: 'sand',
  frost: 'ice',
}

export function createHaptics({ getBindings, signal }) {
  const motors = new Map()
  const adapters = new Map()

  signal?.addEventListener('abort', () => {
    for (const index of adapters.keys()) stopRumble(index)
    stopRumble()
  }, { once: true })

  // A live browser mirror can keep the same logical seat while Sony
  // reports are silent. Use only its own physical motor in that interval.
  const motorPad = pad => pad?.sony ? pad : pad?.mirror ?? pad

  function rumbleAdapter(pad) {
    pad = motorPad(pad)
    const entry = pad?.connected && adapters.get(pad.index)
    if (entry && entry.id === pad.id) return entry.motor
  }

  // A user-selected alternative output follows the physical pad across race
  // resets, but must never transfer to a replacement in the same browser slot.
  function setRumbleAdapter(pad, motor) {
    if (!pad || (motor && (signal?.aborted || !pad.connected || !usable(motor)))) return false
    if (motor && rumbleAdapter(pad) === motor) return true
    for (const entry of adapters.values()) if (entry.motor === motor) return false
    if (!motor && adapters.get(pad.index)?.id !== pad.id) return false
    stopRumble(pad.index)
    if (motor) adapters.set(pad.index, { id: pad.id, motor })
    return true
  }

  function actuator(pad) {
    if (!pad?.connected || pad.awaitingInput || signal?.aborted) return
    const chosen = rumbleAdapter(pad)
    if (chosen) return chosen
    pad = motorPad(pad)
    if (!pad.connected) return
    try {
      const a = pad.vibrationActuator
      if (usable(a)) return a
    } catch {}
    try {
      return pad.hapticActuators?.find(usable)
    } catch {}
  }

  function rumbleStatus(pad) {
    if (!pad?.connected) return 'missing'
    const motor = actuator(pad)
    if (!motor) return 'unavailable'
    const state = motors.get(pad.index)
    return state?.motor === motor && state.id === pad.id && state.status ? state.status : 'ready'
  }

  function canRumble(pad) {
    const status = rumbleStatus(pad)
    return status !== 'missing' && status !== 'unavailable' && status !== 'unsupported'
  }

  function reset(a) {
    try {
      const result = a.reset
        ? a.reset()
        : dual(a)
          ? a.playEffect(effect, { duration: 0 })
          : a.pulse(0, 0)
      result?.catch(() => {})
    } catch {}
  }

  function cancel(index, closing) {
    const state = motors.get(index)
    if (!state) return
    motors.delete(index)
    state.active?.cancel?.()
    const a = state.active?.motor
    state.active = null
    if (a && a !== closing) reset(a)
  }

  // Invalidate the request first. A late resolution from one effect must
  // never cancel the next one or mark a reconnected controller as faulty.
  function stopRumble(index, expectedId) {
    // A targeted stop is a disconnect. A global stop is a pause or menu.
    if (index === undefined) {
      for (const key of motors.keys()) cancel(key)
    } else {
      const adapter = adapters.get(index)
      // A newly installed adapter can precede the old pad's disconnect.
      if (expectedId !== undefined && (adapter ?? motors.get(index))?.id !== expectedId) return
      const a = adapter?.motor
      // Closing a dedicated output already stops it before release.
      cancel(index, a?.close ? a : null)
      adapters.delete(index)
      try {
        a?.close?.()?.catch(() => {})
      } catch {}
    }
  }

  function output(pad) {
    let state = motors.get(pad.index)
    const adapter = adapters.get(pad.index)
    if ((state && state.id !== pad.id) || (adapter && adapter.id !== pad.id)) {
      stopRumble(pad.index)
      state = null
    }
    if (!state) {
      state = { id: pad.id, until: -1, last: -Infinity }
      motors.set(pad.index, state)
    }
    return state
  }

  async function play(state, motor, gain, [strong, weak, duration], test = false) {
    state.active?.cancel?.()
    const request = { motor }
    state.active = request
    if (state.motor !== motor) {
      state.motor = motor
      state.status = undefined
    }
    if (test) state.status = 'testing'
    let timer
    try {
      const result = dual(motor)
        ? motor.playEffect(effect, {
            startDelay: 0,
            duration,
            strongMagnitude: gain * strong,
            weakMagnitude: gain * weak,
          })
        : motor.pulse(gain * Math.max(strong, weak), duration)
      const status = test
        ? await Promise.race([
            result,
            new Promise((resolve) => {
              request.cancel = resolve
              timer = setTimeout(resolve, duration + 1000, 'timeout')
            }),
          ])
        : await result
      if (state.active !== request) return
      if (status === 'preempted') {
        state.status = 'interrupted'
        return
      }
      // A resolved request is the browser's response. Only the player
      // can confirm that the controller actually vibrated.
      if (status === 'complete' || status === true || status === undefined) {
        state.status = 'accepted'
        return true
      }
      if (status === 'timeout') reset(motor)
      state.status = 'retry'
    } catch (error) {
      if (state.active !== request) return
      if (error?.name === 'NotSupportedError') state.status = 'unsupported'
      else if (['InvalidStateError', 'NotAllowedError', 'SecurityError'].includes(error?.name))
        state.status = 'blocked'
      else state.status = 'retry'
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      if (state.active === request) state.active = null
    }
    return false
  }

  async function testRumble(pad, level) {
    const gain = rumbleLevels[level]?.[1]
    const motor = actuator(pad)
    if (!gain || !motor) return false
    return play(output(pad), motor, gain, [1, 0.94, 440], true)
  }

  // Consume each edge once. A network correction can move the simulation
  // backwards or replay a past effect. Only the newest live interval counts.
  function driveRumble(pad, p, tick, level, now, slot = 0) {
    if (!pad || signal?.aborted) return
    const gain = rumbleLevels[level]?.[1]
    if (!pad.connected) return stopRumble(pad.index)
    if (p.finish || p.bot || !gain) return cancel(pad.index)
    const state = output(pad)
    if (tick <= state.tick) return
    const last = state.tick
    state.tick = tick
    const charged = p.charge >= driftThreshold
    const ready = charged && !state.charged
    state.charged = charged
    const hit = p.stun > 0 && !state.stun
    const transit = inTransit(p.route)
    const entering = transit && p.route !== state.route
    const surfacing = !p.route && state.route === water && tick - p.landing > hz / 2
    const danger = p.exposure >= 24 && state.exposure < 24
    // Use the suspension's actual motion over kerbs, troughs and rough
    // surfaces. Hysteresis avoids buzzing through an entire corner.
    const grounded = !p.jump && !transit && !p.rescue && p.v > 18
    const shock = Math.abs(p.heaveRate)
    const jolt = grounded && shock > 0.26 && !state.loaded && tick - p.landing > 20
    const braking = grounded && p.brake > 0.65 && !state.braking
    const launching = p.v > 0 && (state.stopped || (last <= 0 && tick <= hz / 4))
    state.loaded = shock > 0.26 || (state.loaded && shock > 0.1)
    state.braking = p.brake > 0.65 || (state.braking && p.brake > 0.25)
    state.stopped = p.v <= 0
    state.exposure = p.exposure
    state.stun = p.stun
    state.route = p.route
    state.driving ||= driving(pad, getBindings()[slot])
    if (pad.awaitingInput || !state.driving || tick <= 0 || last === undefined) return
    const after = Math.max(0, last, tick - hz / 4)
    const fx = p.stamp > after ? p.fx : ''
    let name = hit ? 'hit' : aliases[fx] || fx
    if (name !== 'hit' && name !== 'fall' && name !== 'return') {
      if (p.contact > after) name = name === 'bump' ? 'bump' : 'contact'
      else if (p.landing > after && name !== 'stunt' && name !== 'perfect') name = 'landing'
      else if (ready) name = 'ready'
      else if (entering) name = p.route === water ? 'float' : 'soar'
      else if (danger) name = 'danger'
      else if (surfacing && !name) name = 'surface'
      else if (launching) name = 'go'
      else if (!name && p.slip > after) name = 'slip'
      else if (!name && braking) name = 'brake'
      else if (!name && jolt) name = 'jolt'
    }
    // One motor pattern per sample. A hit takes precedence over a throw,
    // while collisions and other higher-priority signals still interrupt.
    if ((p.lob || p.dizzy) && (pulses[name]?.[3] ?? 1) <= 2) {
      if (fizzTick(p, tick) > after) name = 'fizz'
      else if (lobTick(p, tick) > after) name = 'lob'
    }
    const cue = pulses[name]
    if (!cue) return
    // Prediction history follows the seat, but a failed native pulse
    // must never silence a different motor when Bluetooth resumes.
    const motor = actuator(pad)
    if (!motor) return
    const priority = cue[3] || 1
    if (state.motor === motor) {
      if (state.status === 'unsupported' || (now < state.until && priority <= state.priority)) return
      if (now - state.last < spacing[priority]) return
      if (name === state.name && now - state.last < (priority === 1 ? 850 : 280)) return
    }
    state.priority = priority
    state.last = now
    state.name = name
    state.until = now + cue[2] + (priority === 1 ? 150 : 80)
    let force = 1
    if (name === 'landing') force = 0.55 + 0.45 * clamp(Math.max(p.air / hz, shock / 2), 0, 1)
    else if (name === 'jolt') force = clamp(shock * 1.7, 0.55, 1)
    else if (name !== 'ready' && name !== 'go' && !p.rescue) force = 0.69 + 0.31 * clamp(p.v / 68, 0, 1)
    play(state, motor, gain * force, cue)
  }

  return { canRumble, driveRumble, rumbleAdapter, rumbleStatus, setRumbleAdapter, stopRumble, testRumble }
}
