import { tau } from './math.js'
import { createGame } from './game.js'
import { createKart } from './kart.js'
import { temperaments } from './persona.js'
import { clamp, curve, forwardSpeed, hz, roadHalfWidth, roadProfile } from './track.js'

export function greet(preview, seat = 0) {
  const p = preview?.players[seat]
  if (p) p.greeting = true
}

// Swipes work across the whole stage. Taps belong to the driver and the
// wider rear axle, leaving scenery to either side unresponsive.
export function kartAt(bounds, x, y, paired) {
  const h = bounds.height
  let distance = (x - bounds.left - bounds.width / 2) / h
  let depth = (y - bounds.top) / h
  const seat = paired && distance > 0 ? 1 : 0
  if (paired) {
    // Mirror the two targets about the gap between the karts. Like
    // the camera, scale them by width until stage height takes over.
    const span = Math.min((0.4 * bounds.width) / h, 0.94)
    distance = Math.abs(distance) / span - 0.5
    depth = 0.45 + ((depth - 0.45) * 0.84) / span
  }
  if (
    (distance / 0.29) ** 2 + ((depth - 0.34) / 0.39) ** 2 <= 1 ||
    (Math.abs(distance - 0.045) < 0.47 && depth > 0.47 && depth < 0.96)
  )
    return seat
  return -1
}

const pulse = (t, start, duration) => {
  const beat = (t - start) / duration
  return beat > 0 && beat < 1 ? Math.sin(Math.PI * beat) ** 2 : 0
}

// Optional course fields such as world must belong to this road alone.
// Keep the geometry, without live race sites or equipment in the garage.
function previewRoad({ id, circuit, length, bend, height, direction, world }) {
  return {
    id, circuit, length, bend, height, direction, world,
    objects: [], schedule: [], weather: [], rings: [], gaps: [],
    forks: [], voyages: [], perils: [], tunnels: [], zones: [],
  }
}

// Film the actual race model on its chosen circuit. No live opponents,
// collisions, pickups or weather can interrupt the driver's introduction.
export function previewKart(w, driver, config, now, aspect, partner, framing) {
  if (!w) {
    w = createGame(145, { ...config, laps: 1, format: undefined }, [driver])
    w.players.length = 1
    w.living = undefined
    w.track = previewRoad(w.track)
    w.last = now
    w.elapsed = 0
    w.phase = 0
    w.line = 0
    w.players[0].d = 44
  } else if (w.circuit !== config.circuit || w.route !== config.route || w.direction !== config.direction) {
    // The landscape changes under the same moving kart. Keeping the
    // player object also preserves the steering and reaction filters.
    w.circuit = config.circuit
    w.route = config.route
    w.direction = config.direction
    w.track = previewRoad(roadProfile(w.seed, w.circuit, 1, config))
    w.end = w.track.length
  }
  const p = w.players[0]
  const gap = now - w.last
  const dt = gap > 160 ? 1 / hz : clamp(gap, 0, 80) / 1000
  w.last = now
  w.elapsed += dt
  const t = w.elapsed
  w.power = config.power ?? w.power
  const [cadence, lean] = temperaments[driver.skin]
  const portrait = aspect < 1
  const spacing = partner ? (portrait ? 2.45 : 2.85) : 0
  const offset = spacing / roadHalfWidth
  // A damped steering response lets a driver take over without a
  // sideways cut when the player chooses a different line mid-corner.
  w.tick = Math.round(t * hz)
  w.phase += (tau * dt) / cadence
  const target = 0.037 * lean * Math.sin(w.phase)
  p.v = 23
  p.lateral += (24 * (target - w.line) - 8 * p.lateral) * dt
  w.line += p.lateral * dt
  p.d += forwardSpeed(p) * dt
  p.x = w.line - offset
  const steer = clamp(0.56 * curve(w.track, p.d) + p.lateral - w.line * 0.55, -0.86, 0.86)
  p.steer += clamp(steer - p.steer, -3 * dt, 3 * dt)
  p.roll = -0.08 * p.steer
  perform(p, driver, t)
  if (partner) {
    // Share one road and steering line. A slight lead gives both drivers
    // room to wave without either kart crossing the camera's sight line.
    const r = (w.players[1] ??= createKart(partner, 1, false, 0, 0, p.d))
    r.x = w.line + offset
    r.d = p.d + 0.25
    r.v = p.v
    r.lateral = p.lateral
    r.steer = p.steer
    r.roll = p.roll
    perform(r, partner, t)
  } else if (w.players.length > 1) w.players.length = 1
  const width = aspect * 720
  const arrival = 1 - clamp(t * 1.55, 0, 1)
  let size, lens, horizon
  if (partner) {
    // Keep the camera at a fixed distance to avoid stretching the
    // outside kart on wide screens. Size is in screen units per metre.
    size = portrait ? Math.min(width * 0.087, 37) : Math.min(width * 0.046, 76)
    lens = size * 11.6
    horizon = (portrait ? 158 : 286) - size * 1.3
  } else {
    size = portrait ? 40 : Math.min(width * 0.083, 84)
    lens = clamp(width * 0.73, 330, 634)
    horizon = portrait ? 90 : 145
  }
  const scale = (framing?.size ?? size) * (1 - 0.15 * arrival ** 3)
  if (framing) lens = Math.min(lens, framing.size * (partner ? 11.6 : 9))
  w.exhibit = {
    lens,
    rear: lens / scale,
    // Track beside the driver's waving hand. Keep both axles at the
    // same depth when the second player pulls alongside.
    aim: partner ? 0 : 0.62,
    bias: (framing?.shift ?? (portrait ? 0 : width * (partner ? 0.193 : 0.15))) / scale - spacing,
    horizon: framing?.horizon ?? horizon,
    eye: portrait ? 2.85 : 2.98,
  }
  return w
}

function perform(p, driver, t) {
  const delay = p.id * 0.24
  const [cadence, , hop] = temperaments[driver.skin]
  // Stagger the first waves, then respond to each seat immediately.
  // A tap or replacement during a gesture lets it finish.
  const first = p.wave === undefined
  if (first || ((p.greeting || p.skin !== driver.skin) && t - p.wave >= 2)) {
    p.wave = p.cue = first ? t + delay : t
    p.nextCue = p.wave + cadence + 1.2
    p.gesture = 0
  }
  p.greeting = false
  p.skin = driver.skin
  p.car = driver.car
  p.name = driver.name
  // Ambient nods leave the eyes on the road. Only an intentional tap or
  // a new driver can start another wave.
  if (t >= p.nextCue) {
    p.gesture++
    p.cue = t
    p.nextCue = t + cadence + 2.7 + 1.4 * Math.sin(p.gesture * 2.4 + p.skin)
  }
  const cue = t - p.cue
  const quick = hop > 3
  const nod = pulse(cue, 0, 0.39) + (quick ? 0.65 * pulse(cue, 0.52, 0.36) : 0)
  const wave = quick ? pulse(cue, 0.12, 0.78) + 0.83 * pulse(cue, 0.72, 0.85) : pulse(cue, 0.11, 1.53)
  p.intro = Math.max(0, t - p.wave)
  p.salute = p.wave === p.cue ? wave : 0
  p.bow = nod
  p.pitch = 0.013 * Math.sin((t - delay) * 4) - 0.024 * p.bow
  p.heave = 0.023 * Math.sin((t - delay) * 5.7) - 0.032 * p.bow
}
