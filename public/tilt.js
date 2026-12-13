import { clamp, mod, smooth } from './math.js'

const firstSampleMs = 1000
const staleMs = 250
const filterMs = 24
const deadDegrees = 2
const travelDegrees = 23

function steering(degrees, sensitivity) {
  const turn = Math.abs(degrees) - deadDegrees
  if (turn <= 0) return 0
  const gain = Number.isFinite(sensitivity) ? clamp(sensitivity, 50, 150) / 100 : 1
  return Math.sign(degrees) * smooth(turn * gain / travelDegrees)
}

export function createTilt(window) {
  const motion = window.isSecureContext && window.DeviceMotionEvent
  const { document, performance } = window
  let access = !motion ? 'unsupported' : typeof motion.requestPermission === 'function' ? 'permission' : 'idle'
  let pending, armed = false, listening = false
  let orientation, last, polarity, neutral, angle, turn

  // Check on both sampling and reading. A rotation can precede the
  // orientation change event, and the previous turn must stop immediately.
  function syncOrientation(reset = false) {
    const time = performance.now()
    const next = mod(window.screen?.orientation?.angle ?? window.orientation ?? 0, 360)
    if (reset || next !== orientation) {
      orientation = next
      last = time
      polarity = neutral = angle = turn = 0
    }
    return time
  }

  function sample({ accelerationIncludingGravity: vector, timeStamp }) {
    if (!listening || !vector) return
    const { x, y, z } = vector
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    // Reject free fall and jolts. A still device measures about 9.8 m/s².
    const squared = x * x + y * y + z * z
    if (squared < 7 * 7 || squared > 13 * 13) return
    const now = syncOrientation()
    // Older engines may timestamp events against a different clock.
    const time = timeStamp > 0 && timeStamp <= now ? timeStamp : now
    // Reject events queued before rotation or a fresh subscription too.
    if (now - time >= staleMs || time < last) return
    const right = orientation === 0 ? x : orientation === 90 ? -y : orientation === 180 ? -x : y
    const up = orientation === 0 ? y : orientation === 90 ? x : orientation === 180 ? -y : -x
    const roll = Math.atan2(right, Math.sqrt(up * up + z * z)) * 180 / Math.PI
    const elapsed = time - last
    if (!polarity || elapsed >= staleMs) {
      // Infer the sensor sign from the stronger reference at rest, screen
      // top when upright or face normal when flat. Ignore edge-on starts.
      if (Math.abs(roll) > 70) return
      polarity = Math.sign(Math.abs(up) > Math.abs(z) ? up : z)
      neutral = roll
      turn = 0
    } else {
      // Filter in sensor time so polling more often never changes a turn.
      const target = polarity * (neutral - roll)
      turn += (target - turn) * (1 - Math.exp(-Math.max(1, elapsed) / filterMs))
    }
    angle = roll
    last = time
  }

  function status() {
    if (!listening) return access
    if (syncOrientation() - last >= (polarity ? staleMs : firstSampleMs)) return 'stale'
    return polarity ? 'active' : 'waiting'
  }

  function center() {
    if (status() === 'active') {
      neutral = angle
      turn = 0
    }
  }

  function visibility() {
    const visible = armed && !document.hidden
    if (visible === listening) return
    listening = visible
    syncOrientation(true)
    if (visible) window.addEventListener('devicemotion', sample)
    else window.removeEventListener('devicemotion', sample)
  }

  function connect() {
    if (!armed || access !== 'idle') return
    document.addEventListener('visibilitychange', visibility)
    visibility()
  }

  function start() {
    if (armed || !motion) return
    armed = true
    connect()
  }

  function stop() {
    if (!armed) return
    armed = false
    document.removeEventListener('visibilitychange', visibility)
    visibility()
  }

  // Call from the gesture itself. An activation error leaves the prompt
  // available. A grant can outlive the race that requested it.
  async function ask() {
    try {
      return await motion.requestPermission() === 'granted' ? 'idle' : 'denied'
    } catch (error) {
      return error?.name === 'NotAllowedError' ? 'permission' : 'denied'
    }
  }

  function request() {
    if (!motion || access === 'idle') return Promise.resolve(!!motion)
    return pending ??= ask().then(result => {
      pending = undefined
      access = result
      connect()
      return access === 'idle'
    })
  }

  return {
    request, start, stop, center,
    read(sensitivity = 100) { return status() === 'active' ? steering(turn, sensitivity) : 0 },
    get status() { return status() },
  }
}
