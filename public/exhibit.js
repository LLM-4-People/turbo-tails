import { tau } from './math.js'
import { createGame } from './game.js'
import { temperaments } from './persona.js'
import { clamp, curve, forwardSpeed, hz, roadProfile } from './track.js'

export function greet(preview) {
  if (preview) preview.greeting = true
}

// Swipes work across the whole stage. Taps belong to the driver and the
// wider rear axle, leaving scenery to either side unresponsive.
export function touchesKart(bounds, x, y) {
  const h = bounds.height
  const distance = (x - bounds.left - bounds.width / 2) / h
  const depth = (y - bounds.top) / h
  return (
    (distance / 0.29) ** 2 + ((depth - 0.34) / 0.39) ** 2 <= 1 ||
    (Math.abs(distance - 0.045) < 0.47 && depth > 0.47 && depth < 0.96)
  )
}

const pulse = (t, start, duration) => {
  const beat = (t - start) / duration
  return beat > 0 && beat < 1 ? Math.sin(Math.PI * beat) ** 2 : 0
}

// Film the actual race model on its chosen circuit. No live opponents,
// collisions, pickups or weather can interrupt the driver's introduction.
export function previewKart(w, driver, config, now, aspect) {
  if (!w) {
    w = createGame(145, { ...config, laps: 1 }, [driver])
    w.players.length = 1
    for (const key of [
      'objects',
      'schedule',
      'weather',
      'rings',
      'gaps',
      'forks',
      'voyages',
      'perils',
      'tunnels',
      'zones',
    ])
      w.track[key] = []
    w.last = now
    w.elapsed = 0
    w.phase = 0
    w.players[0].x = 0
    w.players[0].d = 44
  } else if (w.circuit !== config.circuit || w.route !== config.route || w.direction !== config.direction) {
    // The landscape changes under the same moving kart. Keeping the
    // player object also preserves the steering and reaction filters.
    w.circuit = config.circuit
    w.route = config.route
    w.direction = config.direction
    w.track = { ...w.track, ...roadProfile(w.seed, w.circuit, 1, config) }
    w.end = w.track.length
  }
  const p = w.players[0]
  const gap = now - w.last
  const dt = gap > 160 ? 1 / hz : clamp(gap, 0, 80) / 1000
  w.last = now
  w.elapsed += dt
  const t = w.elapsed
  const [cadence, lean, hop] = temperaments[driver.skin]
  if (w.wave === undefined || w.greeting || p.skin !== driver.skin) {
    w.greeting = false
    // A second tap during a wave lets it finish. A replacement driver
    // can take over that gesture without restarting the camera dolly.
    if (w.wave === undefined || t - w.wave >= 2) {
      w.wave = w.cue = t
      w.nextCue = t + cadence + 1.2
      w.gesture = 0
    }
  }
  p.skin = driver.skin
  p.car = driver.car
  p.name = driver.name
  w.power = config.power ?? w.power
  // Ambient nods leave the eyes on the road. Only an intentional tap or
  // a new driver can start another wave.
  if (t >= w.nextCue) {
    w.gesture++
    w.cue = t
    w.nextCue = t + cadence + 2.7 + 1.4 * Math.sin(w.gesture * 2.4 + p.skin)
  }
  const cue = t - w.cue
  const quick = hop > 3
  const nod = pulse(cue, 0, 0.39) + (quick ? 0.65 * pulse(cue, 0.52, 0.36) : 0)
  const wave = quick ? pulse(cue, 0.12, 0.78) + 0.83 * pulse(cue, 0.72, 0.85) : pulse(cue, 0.11, 1.53)
  p.intro = t - w.wave
  p.salute = w.wave === w.cue ? wave : 0
  p.bow = nod
  // A damped steering response lets a driver take over without a
  // sideways cut when the player chooses a different line mid-corner.
  w.tick = Math.round(t * hz)
  w.phase += (tau * dt) / cadence
  const target = 0.037 * lean * Math.sin(w.phase)
  p.v = 23
  p.lateral += (24 * (target - p.x) - 8 * p.lateral) * dt
  p.x += p.lateral * dt
  p.d += forwardSpeed(p) * dt
  const steer = clamp(0.56 * curve(w.track, p.d) + p.lateral - p.x * 0.55, -0.86, 0.86)
  p.steer += clamp(steer - p.steer, -3 * dt, 3 * dt)
  p.roll = -0.08 * p.steer
  p.pitch = 0.013 * Math.sin(t * 4) - 0.024 * p.bow
  p.heave = 0.023 * Math.sin(t * 5.7) - 0.032 * p.bow
  const width = aspect * 720
  const portrait = aspect < 1
  const arrival = 1 - clamp(t * 1.55, 0, 1)
  const scale = (portrait ? 49 : Math.min(width * 0.09, 92)) * (1 - 0.15 * arrival ** 3)
  const lens = clamp(width * 0.73, 330, 634)
  w.exhibit = {
    lens,
    rear: lens / scale,
    bias: portrait ? 0 : (width * 0.169) / scale,
    horizon: portrait ? 86 : 161,
    eye: portrait ? 2.85 : 2.98,
  }
  return w
}
