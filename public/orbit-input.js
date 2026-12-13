import { pairDown, lookAxis } from './bindings.js'
import { bindOrbitGestures } from './orbit-gestures.js'

const neutral = Object.freeze({ x: 0, y: 0, zoom: 0, dx: 0, dy: 0, dz: 0, recenter: false })

function axis(value, zone) {
  if (!Number.isFinite(value) || Math.abs(value) <= zone) return 0
  const travel = (Math.min(1, Math.abs(value)) - zone) / (1 - zone)
  return Math.sign(value) * travel * (0.4 + 0.6 * travel)
}
const deadzone = (profile) => Math.max(0.16, profile.deadzone ?? 0)
// After focus returns or a pad changes, wait for a centered stick before
// accepting another look. Menu navigation may be using this same stick.
export function lookHeld(pad, profile) {
  const index = lookAxis(profile)
  const zone = deadzone(profile)
  const { zoomIn, zoomOut, recenter } = profile.buttons
  const physical = pad.buttons
  return !!(axis(pad.axes[index], zone) || axis(pad.axes[index + 1], zone)) ||
    pairDown(physical, zoomIn) || pairDown(physical, zoomOut) || pairDown(physical, recenter)
}

export function createOrbitInput(getBindings, signal) {
  const pending = [{ ...neutral }, { ...neutral }]
  const frames = [{}, {}]
  let source, clearGestures
  signal?.addEventListener('abort', () => {
    resetOrbit()
    source = clearGestures = undefined
  }, { once: true })

  // Keep browser listeners in the input layer. A renderer or course preview
  // can still sample a controller directly without binding a page.
  function bindOrbit(canvas, split, controls) {
    source = controls
    clearGestures = canvas && bindOrbitGestures(canvas, controls.active, split, pending, signal)
  }
  function resetOrbit() {
    clearGestures?.()
    for (const input of pending) Object.assign(input, neutral)
  }

  function readOrbit(slot, pad, profile = getBindings()[slot], invert = false) {
    if (signal?.aborted || (source && !source.active())) return neutral
    const input = frames[slot]
    const drag = pending[slot]
    const seat = pad && source?.seat?.(pad.index)
    const index = lookAxis(profile)
    if (seat?.waitLook) pad = undefined
    const stick = pad?.axes
    const physical = pad?.buttons
    const zone = deadzone(profile)
    const direction = invert ? -1 : 1
    const keys = profile.keys ?? getBindings()[slot].keys
    const buttons = profile.buttons ?? getBindings()[slot].buttons
    const key = (action) => source?.down(keys[action]) ? 1 : 0
    const button = (action) => key(action) || Number(pairDown(physical, buttons[action], seat?.consumed))
    input.x = key('lookRight') - key('lookLeft') || axis(stick?.[index], zone)
    input.y = key('lookUp') - key('lookDown') || direction * axis(-stick?.[index + 1], zone)
    input.zoom = button('zoomIn') - button('zoomOut')
    input.recenter = !!button('recenter') || drag.recenter
    input.dx = drag.dx
    input.dy = direction * drag.dy
    input.dz = drag.dz
    drag.dx = drag.dy = drag.dz = 0
    drag.recenter = false
    return input
  }

  return { bindOrbit, resetOrbit, readOrbit }
}
