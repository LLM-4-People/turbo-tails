import { cameraIndex, cameraMotion, rigs } from './camera.js'
import { createOrbitInput } from './orbit-input.js'
import { createBindings } from './bindings.js'
import { clamp, mod, smooth, tau } from './math.js'
import { hz } from './track.js'
import { visualDefaults } from './visual-options.js'

const wrap = (angle) => Math.abs(angle) <= Math.PI ? angle : mod(angle + Math.PI, tau) - Math.PI

// Stick and key input describe velocity. Drag and wheel input describe
// displacement, so a slow frame must neither multiply nor discard them.
function orbit(state, input, options, dt, center) {
  const { x, y, zoom, dx, dy, dz } = input
  if (center || input.recenter) {
    state.yaw = state.lift = state.dolly = 0
    state.wait = !!(x || y || zoom)
  } else {
    if (state.wait && !x && !y && !zoom) state.wait = false
    const speed = (options?.orbitSpeed ?? visualDefaults.orbitSpeed) / 100
    const elapsed = state.wait ? 0 : Math.min(dt, 0.1)
    state.yaw = wrap(state.yaw + (dx + x * Math.PI * 1.25 * elapsed) * speed)
    state.lift = clamp(state.lift + (dy + y * 2.25 * elapsed) * speed, -1, 1)
    state.dolly = clamp(state.dolly + dz + zoom * 1.5 * elapsed, -1, 1)
  }
  if (state.x === state.yaw && state.y === state.lift && state.zoom === state.dolly) return
  // Approach the nearest copy of the target across the rear-view seam.
  // Snap the last invisible fraction so recenter restores the fast path.
  const k = state.movement ? 1 - Math.exp(-24 * dt / state.movement) : 1
  const turn = wrap(state.yaw - state.x)
  state.x = k === 1 || Math.abs(turn) < 0.0001 ? state.yaw : wrap(state.x + turn * k)
  state.y = k === 1 || Math.abs(state.lift - state.y) < 0.0001 ? state.lift : state.y + (state.lift - state.y) * k
  state.zoom = k === 1 || Math.abs(state.dolly - state.zoom) < 0.0001 ? state.dolly : state.zoom + (state.dolly - state.zoom) * k
}

// The streaming predictor replaces player poses. A rig belongs to its local
// screen on this course and cannot be replaced by a remote driver's packet.
export function createChaseView(readOrbit = createOrbitInput(createBindings().getBindings).readOrbit) {
  const views = new WeakMap()
  return function chaseView(w, seat, settings, pad, grid) {
    const { track, tick } = w
    const preset = cameraIndex(settings.cameras?.[seat])
    const options = settings.view?.[seat]
    const field = (options?.fov ?? visualDefaults.fov) / 100
    const movement = cameraMotion(options)
    let pair = views.get(track)
    if (!pair) views.set(track, (pair = []))
    let state = pair[seat]
    if (!state) {
      const landing = tick < -2 * hz
      const first = landing ? 0 : preset
      const initial = landing ? 1 : field
      state = pair[seat] = {
        index: first, mix: rigs[first], field: initial, target: initial,
        x: 0, y: 0, zoom: 0, yaw: 0, lift: 0, dolly: 0, wait: false,
      }
    }
    state.movement = movement
    // The crane lands on the first countdown frame. A fixed camera
    // already uses its chosen lens. Other presets ease in from neutral.
    if (grid && movement) return state
    const changed = preset !== state.index
    if (changed || field !== state.target) {
      state.index = preset
      state.target = field
      state.startField = state.field
      state.from = state.mix
      state.start = tick
    }
    if (!grid) {
      const dt = Math.max(0, tick - (state.tick ?? tick - 1)) / hz
      state.tick = tick
      const input = readOrbit(seat, pad, settings.bindings?.[seat], options?.invertLook)
      orbit(state, input, options, dt, changed)
    }
    if (state.from) {
      const k = movement ? smooth((tick - state.start) / (0.43 * hz)) : 1
      state.mix = rigs[preset]
      state.field = field
      if (k === 1) state.from = null
      else {
        state.field = state.startField + (field - state.startField) * k
        state.mix = [null]
        for (let j = 1; j <= 4; j++)
          state.mix.push(state.from[j] + (rigs[preset][j] - state.from[j]) * k)
      }
    }
    if (!state.from && !preset && field === 1 && movement === 1 && !state.x && !state.y && !state.zoom) return
    return state
  }
}
