import { clamp, mix, mod, smooth, tau } from './math.js'
import { hz, roadHalfWidth } from './chassis.js'
import { junction } from './branches.js'
import { gapAt } from './gaps.js'
import { armTrick } from './tricks.js'
import { activateSite, convey, nearSite, scaleSweep, siteState, siteValue, worldBase } from './world-state.js'

// Each chapter or turntable has one physical switch and two mechanisms.
// The switch belongs to the whole field, including a rival on the next lap.
const groupSize = 3
const switchFor = (w, s) => w.track.sites[s.id - s.slot % groupSize]
const pageDelay = (tab, s) => (s.d - tab.d) * hz / 125
const swing = 3 * hz
const cooldown = 2 * hz
const phase = s => (s.seed & 255) * tau / 256
// A seeded fork can put a whole kilometre between the button and its
// target. Budget a slow kart's journey on the longest lap. Using one
// duration per switch keeps its clock identical for lapped drivers.
function setup(track) {
  const { sites, siteCount } = track
  for (let slot = 0; slot < siteCount; slot += groupSize) {
    let hold = 18 * hz, delay = 0
    for (let i = slot; i < sites.length; i += siteCount) {
      const button = sites[i]
      const atlas = button.kind === 'tab'
      const target = sites[i + (atlas ? 2 : 1)]
      const start = atlas ? pageDelay(button, target) : 0
      delay = Math.max(delay, start)
      hold = Math.max(hold, Math.ceil((target.d - button.d) * hz / 36 - start) + 2 * hz)
    }
    for (let i = slot; i < sites.length; i += siteCount) {
      sites[i].hold = hold
      if (delay) sites[i].reset = hold + delay
    }
  }
}
function ready(w, s) {
  const stamp = siteState(w, s)
  if (!stamp) return true
  const age = w.tick - stamp
  if (age < cooldown) return false
  // A falling page must finish its sweep before a new wave can start.
  // Otherwise another driver could snap the bridge across occupied lanes.
  return !s.reset || age <= s.hold - swing || age >= s.reset
}
function trigger(w, s, p, signal, value = 0) {
  activateSite(w, s, p, value)
  signal(w, p, 'star')
}
function launch(w, move, s, jump, duration) {
  activateSite(w, s, move.p)
  jump(w, move.p, Math.round(duration))
  armTrick(move.p, move.input.drift)
}

export const pageOpen = .45
function pageWave(w, s, t, rise, fall) {
  const tab = switchFor(w, s)
  const stamp = siteState(w, tab)
  if (!stamp) return 0
  // A ripple travels out from the spine.
  // Repeated taps extend the window without restarting the wave.
  const local = t - pageDelay(tab, s)
  const start = siteValue(w, tab) || stamp
  return smooth((local - start) / rise) * smooth((stamp + tab.hold - local) / fall)
}
function pageLane(w, s, tick = w.tick) {
  if (s.kind !== 'bridge') return s.x
  // The bridge swings to the opposite bank over three seconds. Its
  // lane is used for telegraphing, opponent steering and contact alike.
  return mix(s.x, -s.x, pageWave(w, s, tick, swing, swing))
}
export function pageLift(w, s, t = w.tick) {
  const lift = pageWave(w, s, t, 28, 42)
  if (s.kind === 'tab') return lift
  const turn = tau * t / (7 * hz) + phase(s)
  return Math.max(lift, smooth(.38 + .74 * Math.sin(turn)))
}

export const atlas = {
  kinds: ['tab', 'page', 'bridge', 'tab', 'page', 'bridge'],
  setup,
  position: pageLane,
  configure(s) {
    if (s.kind !== 'tab') {
      s.radius = .31
      s.span = 16
    }
  },
  role(w, s) {
    if (s.kind === 'tab') return ready(w, s) ? 'switch' : null
    return pageLift(w, s) <= pageOpen ? null : s.kind === 'page' ? 'jump' : 'shortcut'
  },
  drive(w, move) {
    const p = move.p
    if (p.route || p.rescue || p.jump || p.stun) return
    const s = nearSite(w.track, p.d)
    if (s?.kind !== 'bridge' || Math.abs(p.d - s.d) >= s.span) return
    const lane = pageLane(w, s)
    const overlap = smooth((s.radius - Math.abs(p.x - lane)) / .14)
    if (!overlap) return
    const level = smooth((pageLift(w, s) - pageOpen) / .32)
    // The folded paper deck joins the two banks across a shorter chord.
    // Blend the ends so entering or leaving it costs no jump in position.
    const seam = smooth((s.span - Math.abs(p.d - s.d)) / 6)
    const contact = seam * overlap * level
    move.x += (lane - pageLane(w, s, w.tick - 1)) * contact
    scaleSweep(move, 1 + .72 * contact)
  },
  cross(w, move, s, x, signal, jump) {
    const { p } = move
    if (p.jump || p.stun) return
    if (s.kind === 'tab') {
      if (ready(w, s)) {
        const stamp = siteState(w, s)
        const extend = stamp && w.tick - stamp < s.hold
        trigger(w, s, p, signal, extend ? siteValue(w, s) : w.tick)
      }
      return
    }
    const lift = pageLift(w, s)
    if (lift > pageOpen) launch(w, move, s, jump, (s.kind === 'page' ? 44 : 20) + 39 * lift)
  },
}

// Paint is a surface on the circuit, so its coordinates wrap each lap.
// Store up to three separate strokes in each ten metres. One nonnegative
// integer per stroke carries deposition time, the owner and the exact line.
export const paintStride = 10
export const paintBands = 3
export const paintRadius = .17
const dryTime = 4.5 * hz
const positions = 128
const ownerRange = 16
const pigments = positions * ownerRange
const strokeX = code => 2 * ((code - 1) % positions) / (positions - 1) - 1
const painter = code => Math.floor((code - 1) / positions) % ownerRange
const fresh = (code, tick) => {
  const stamp = Math.floor((code - 1) / pigments)
  return stamp ? 1 - smooth((tick - stamp) / dryTime) : 0
}
const marks = track => Math.ceil(track.length / paintStride)
const inkStart = w => worldBase(w) + w.racers + 1
const strokeRow = (w, d) =>
  inkStart(w) + paintBands * Math.floor(mod(d, w.track.length) / paintStride)

export function paintCoverage(w) {
  return clamp((w.living?.[worldBase(w)] || 0) / (marks(w.track) * 1.6), 0, 1)
}

export function paintRibbon(w, d, band, out = {}) {
  const code = w.living?.[strokeRow(w, d) + band]
  if (!code) return null
  out.x = strokeX(code)
  out.owner = painter(code)
  out.wet = fresh(code, w.tick)
  return out
}

// The renderer and the tyres use the same joins. A driver can sweep
// across a band boundary, but two different drivers never share a line.
export function paintJoint(w, d, band, owner, x) {
  const row = strokeRow(w, d)
  for (let j = Math.max(0, band - 1); j < Math.min(band + 2, paintBands); j++) {
    const code = w.living[row + j]
    if (!code || painter(code) !== owner) continue
    const next = strokeX(code)
    if (Math.abs(next - x) < paintRadius * 2) return (next + x) / 2
  }
  return x
}

export function pigmentGrip(w, d, x, id, tick = w.tick) {
  if (d < 0 || !w.living) return 1
  const row = strokeRow(w, d)
  const offset = d % paintStride / paintStride - .5
  let grip = 1, best = 0
  for (let band = 0; band < paintBands; band++) {
    const code = w.living[row + band]
    if (!code) continue
    const centre = strokeX(code)
    if (Math.abs(x - centre) >= 2 * paintRadius + .05) continue
    const owner = painter(code)
    const edge = paintJoint(w, d + (offset < 0 ? -paintStride : paintStride), band, owner, centre)
    const line = mix(centre, edge, 2 * Math.abs(offset))
    // Feather the edge across the tyre contact patch. A driver can
    // straddle two ribbons but cannot stack their traction bonuses.
    const overlap = smooth((paintRadius + .05 - Math.abs(x - line)) / .11)
    if (overlap <= best) continue
    const wet = fresh(code, tick)
    if (wet > .8 && owner === id) continue
    best = overlap
    grip = 1 + overlap * (.28 - .74 * wet)
  }
  return grip
}

function deposit(w, p, d, x) {
  const lane = clamp((x + 1) / 2, 0, 1)
  const band = Math.min(paintBands - 1, Math.floor(lane * paintBands))
  const k = strokeRow(w, d) + band
  if (!w.living[k]) w.living[worldBase(w)]++
  w.living[k] = 1 + w.tick * pigments + p.id * positions + Math.round(lane * (positions - 1))
}

function paintTrack(w) {
  const cursor = worldBase(w) + 1
  for (const p of w.players) {
    // Deposit behind the rear axle. Idling in a puddle cannot refresh
    // it and the painted line cannot steer the kart which just laid it.
    const cell = Math.floor(p.d / paintStride)
    const k = cursor + p.id
    if (p.route || p.jump || p.rescue || p.finish) {
      // Do not paint the cell we fly over upon touching down partway through it.
      w.living[k] = Math.max(w.living[k], cell + 1)
      continue
    }
    if (!p.v || cell <= w.living[k]) continue
    w.living[k] = cell
    const d = (cell - 1) * paintStride
    if (junction(w.track, d, paintStride) || gapAt(w.track, d, paintStride)) continue
    deposit(w, p, d, p.x - p.lateral * (paintStride / 2) / Math.max(12, p.v))
  }
}

function paintTool(w, move, s, x, signal, jump, hit) {
  const { p } = move
  if (p.jump || p.stun) return
  if (s.kind === 'roller') {
    activateSite(w, s, p)
    hit(w, p, 'frost')
    return
  }
  if (!ready(w, s)) return
  trigger(w, s, p, signal)
  const start = Math.floor(s.d / paintStride) * paintStride
  const spill = s.kind === 'bucket'
  // The fan cures any color in its cone. A bucket spills a fan of ink
  // in front of its owner, giving pursuers a wet line to dodge.
  for (let i = 0; i < (spill ? 6 : 10); i++) {
    const d = start + i * paintStride
    if (d >= w.end || junction(w.track, d, paintStride) || gapAt(w.track, d, paintStride)) break
    if (spill) deposit(w, p, d, mix(x, -.15 * s.side, i / 6))
    else {
      const row = strokeRow(w, d)
      for (let j = row; j < row + paintBands; j++) {
        const code = w.living[j]
        if (code) w.living[j] = 1 + (code - 1) % pigments
      }
    }
  }
}

export const paint = {
  kinds: ['bucket', 'dryer', 'roller', 'bucket', 'dryer', 'roller'],
  size: (track, racers) => 1 + racers + paintBands * marks(track),
  tick: paintTrack,
  grip: (w, p) => pigmentGrip(w, p.d, p.x, p.id),
  cross: paintTool,
  position: craftLane,
  role(w, s) {
    if (s.kind === 'roller') return 'danger'
    return ready(w, s) ? 'switch' : null
  },
}

// Integrate the 45 RPM intervals, including completed ones. The grooves
// and the stylus keep their phase when somebody changes the belt speed.
export const platterBaseRPM = 100 / 3
const fast = 45
export const platterRadius = 16
function fastTicks(w, button, t) {
  const start = siteState(w, button)
  return siteValue(w, button) + (start ? clamp(t - start, 0, button.hold) : 0)
}
export function platterRPM(w, s, t = w.tick) {
  const button = switchFor(w, s)
  const stamp = siteState(w, button)
  return stamp && t >= stamp && t < stamp + button.hold ? fast : platterBaseRPM
}
export function platterAngle(w, s, t = w.tick) {
  const high = fastTicks(w, switchFor(w, s), t)
  return -s.side * (platterBaseRPM * t + (fast - platterBaseRPM) * high) * tau / (60 * hz)
}
function craftLane(w, s) {
  if (s.kind === 'needle') return .74 * Math.sin(platterAngle(w, s) * .44 + s.side * phase(s))
  if (s.kind === 'roller') return .72 * s.side * Math.sin(w.tick * tau / (4.5 * hz) + phase(s))
  return s.x
}

export const vinyl = {
  kinds: ['rpm', 'platter', 'needle', 'rpm', 'platter', 'needle'],
  setup,
  configure(s) {
    if (s.kind === 'platter') {
      s.span = platterRadius
      s.x = s.side * .56
    }
  },
  position: craftLane,
  role(w, s) {
    if (s.kind === 'rpm') return ready(w, s) ? 'switch' : null
    return s.kind === 'needle' ? 'danger' : 'jump'
  },
  drive(w, move) {
    const p = move.p
    if (p.jump || p.route || p.rescue || p.stun || p.v < 1) return
    const s = nearSite(w.track, p.d)
    if (s?.kind !== 'platter') return
    const z = p.d + move.distance * .5 - s.d
    if (Math.abs(z) >= platterRadius) return
    const x = (p.x + move.x) * .5 * roadHalfWidth
    const traction = smooth((platterRadius - Math.hypot(x, z)) / 5)
    if (!traction) return
    const omega = -s.side * platterRPM(w, s) * tau / 60
    // Tangential velocity at (x,z) is (omega*z, -omega*x). The outside
    // groove pulls the kart forward. Lateral slip lets the driver
    // counter-steer through the opposite pulls at entry and exit.
    convey(move, -omega * x, omega * z * .19, traction * .62)
  },
  cross(w, move, s, x, signal, jump, hit) {
    const { p, input } = move
    if (p.jump || p.stun) return
    if (s.kind === 'rpm') {
      if (ready(w, s)) trigger(w, s, p, signal, fastTicks(w, s, w.tick))
    } else if (s.kind === 'needle') {
      activateSite(w, s, p)
      hit(w, p, 'rock')
    } else if (p.v >= 20 && !input.brake) {
      const coast = 1 - input.gas
      const spin = platterRPM(w, s) / platterBaseRPM
      launch(w, move, s, jump, (36 + 27 * coast) * spin)
    }
  },
}
