import { forwardSpeed, hz, roadHalfWidth } from './chassis.js'
import { clamp, mix, smooth, tau } from './math.js'
import { armTrick, jumpArc } from './tricks.js'
import {
  activateSite, boost, firstSite, nearSite, scaleSweep, siteCount, siteState, siteValue, turn, worldBase,
} from './world-state.js'

// Each long interaction reserves a clear piece of the real lap. A tight
// course can shorten a section, in which case the scenery and the forces
// both end before the next junction, chasm or tunnel.
const run = 120
export const spaceLength = s => Math.min(s.clear ?? run, run)
function stretch(track, d, kind) {
  if (!track.sites?.length) return null
  const sites = track.sites
  const index = firstSite(sites, d)
  const s = sites[index]?.d === d ? sites[index] : sites[index - 1]
  return s?.kind === kind && d <= s.d + spaceLength(s) ? s : null
}

function moonLane(w, s) {
  const phase = s.seed / 2 ** 32 + .31 * s.lap
  const period = 4.1 + (s.seed % 17) * .09
  return .61 * s.side * Math.sin(tau * (phase + w.tick / (hz * period)))
}

export const timeFlow = (w, s) => s.lap % 2 ? -s.side : s.side
const fastLane = (w, s) => .55 * timeFlow(w, s)

const rebuild = Math.round(1.2 * hz)
const prism = (w, s) => s.kind === 'ruins' ? w.track.sites[s.id - 1] : s

// A repeated rewind starts from the current position of the debris. The
// switch stores the remaining ascent in ticks so rejoining needs no history.
export function collapse(w, s) {
  const key = prism(w, s)
  if (!siteCount(w, key)) return 1
  const t = w.tick - siteState(w, key)
  // A fork between the switch and the ruins can add nearly a kilometre.
  // Give a driver in a slower kart time to reach the passage they opened.
  const gap = w.track.sites[key.id + 1].d - key.d
  const hold = Math.round(hz * Math.max(10, gap / 32 + 2))
  return clamp(Math.max(siteValue(w, key) - t, t - hold) / rebuild, 0, 1)
}

const rewindOpen = (w, s) => collapse(w, s) <= .5
const poleCooling = (w, s) => siteCount(w, s) > 0 && w.tick - siteState(w, s) < 3 * hz

export function polarity(w, s) {
  const pole = w.track.sites[s.id - s.slot % magneticKinds.length]
  return siteCount(w, pole) % 2 ? pole.side : -pole.side
}

export const magneticSection = (track, d) =>
  track.world === 'magnetic' ? stretch(track, d, 'coil') : null

// The strip unfurls into a pair of half cylinders with a flat centre and
// two ceiling lips. Distances along the strip, rather than projected X,
// govern steering and collisions even when the kart is upside down.
const radius = 6.6, flat = 3.5, lip = 1.6
const entry = .7, ceiling = .946
export const magneticWidth = k => mix(roadHalfWidth, flat + Math.PI * radius + lip, k)
function field(s, d) {
  const u = (d - s.d) / spaceLength(s)
  return smooth(Math.min(u, 1 - u) / .32)
}

export function magneticPose(track, d, x, s = magneticSection(track, d)) {
  if (!s) return null
  const k = field(s, d)
  const width = magneticWidth(k)
  const side = Math.sign(x)
  const ax = Math.abs(x)
  const reach = ax <= 1 ? ax * width : width + (ax - 1) * mix(roadHalfWidth, 4.6, k)
  if (reach <= flat || k < 1e-6) return { x: side * reach, y: 0, roll: 0, k }
  const r = radius / k
  const angle = Math.min(Math.PI, (reach - flat) / r)
  const extension = reach - flat - r * angle
  const sin = Math.sin(angle), cos = Math.cos(angle)
  return {
    x: side * (flat + r * sin + extension * cos),
    y: r * (1 - cos) + extension * sin,
    roll: side * angle, k,
  }
}

export function clockRate(w, p) {
  if (w.track.world !== 'time' || p.route) return 1
  const s = stretch(w.track, p.d, 'rift')
  if (!s) return 1
  const x = p.x * timeFlow(w, s)
  const u = (p.d - s.d) / spaceLength(s)
  const blend = smooth(Math.min(u, 1 - u) / .19) * smooth((Math.abs(x) - .08) / .38)
  return 1 + (x > 0 ? .48 : -.4) * blend
}

// Only ongoing, visibly marked lines are available to the driver AI.
// It still has to steer into the target using the same traction budget.
export function spaceLine(w, d) {
  const track = w.track
  switch (track.world) {
    case 'orbit': return stretch(track, d, 'core')?.x ?? null
    case 'time': {
      const s = stretch(track, d, 'rift')
      return s && fastLane(w, s)
    }
    case 'magnetic': {
      const s = magneticSection(track, d)
      return s && mix(entry, ceiling, field(s, d)) * polarity(w, s)
    }
  }
  return null
}

export const coreSpeed = 28
const orbitKinds = ['moon', 'core', 'sling']
const chargeSlot = (w, p) => worldBase(w) + p.id
export const orbit = {
  kinds: orbitKinds.concat(orbitKinds),
  size: (track, racers) => racers,
  configure(s) {
    if (s.kind === 'core') s.run = run
    s.radius = s.kind === 'moon' ? .38 : .34
  },
  role: (w, s) => s.kind === 'moon' ? 'boost' : 'jump',
  position: (w, s) => s.kind === 'moon' ? moonLane(w, s) : s.x,
  cross(w, move, s, x, signal, jump) {
    const { p } = move
    if (p.stun || p.rescue || p.glide >= 0) return
    // Track each driver's capture separately, including when several
    // drivers catch the same moon within a single simulation step.
    const index = chargeSlot(w, p)
    if (s.kind === 'moon') {
      w.living[index] = s.id + 1
      boost(w, p, signal, 72, 'magnet')
    } else if (s.kind === 'core') {
      const v = forwardSpeed(p)
      if (v < coreSpeed * move.power || p.jump) return
      const charged = w.living[index] === s.id
      w.living[index] = s.id + 1
      // A chord through the planet cuts the distance travelled. Extra
      // speed through the aperture depends on steering through its centre.
      const duration = clamp(Math.round(spaceLength(s) * hz / (v * 1.32)), 24, 170)
      jumpArc(p, duration)
      armTrick(p, move.input.drift)
      if (charged) p.trail = Math.max(p.trail, duration + 2 * hz)
      boost(w, p, signal, duration + (charged ? 2 * hz : 20), 'launch')
    } else {
      if (p.jump) return
      jump(w, p, 44, 'jump')
      armTrick(p, move.input.drift)
    }
    activateSite(w, s, p)
  },
  drive(w, move, signal) {
    const { p } = move
    if (p.route || p.stun || p.rescue) return
    if (!p.jump) {
      const s = nearSite(w.track, p.d)
      if (s?.kind !== 'moon') return
      const pull = smooth(1 - Math.abs(p.d - s.d) / 46)
      if (!pull) return
      // A committed drift holds its own line through the beam. Ease off
      // the steering and gravity can help reel the kart in again.
      const hold = smooth(p.slide * Math.abs(p.steer))
      turn(move, 24 * pull * (1 - hold) * clamp((moonLane(w, s) - p.x) * 2, -1, 1))
      return
    }
    const s = stretch(w.track, p.d, 'core')
    if (!s || w.living[chargeSlot(w, p)] !== s.id + 1) return
    const span = spaceLength(s)
    const along = p.d - s.d
    const u = along / span
    const alignment = smooth(1 - Math.abs(p.x - s.x) / .58)
    scaleSweep(move, 1 + (.1 + .54 * alignment) * 4 * u * (1 - u))
    const toRing = span / 2 - along
    if (toRing > 0 && toRing <= move.distance) {
      const x = mix(p.x, move.x, toRing / move.distance)
      if (Math.abs(x - s.x) <= s.radius) boost(w, p, signal, p.jump + hz, 'ring')
    }
  },
}

const timeKinds = ['rift', 'rewind', 'ruins']
export const time = {
  kinds: timeKinds.concat(timeKinds),
  configure(s) {
    if (s.kind === 'rift') {
      s.run = run
      s.x = 0
      s.radius = .43
    } else s.radius = .38
  },
  position: (w, s) => s.kind === 'rift' ? fastLane(w, s) : s.x,
  role(w, s) {
    if (s.kind === 'ruins') return rewindOpen(w, s) ? 'shortcut' : 'danger'
    return s.kind === 'rift' ? 'boost' : 'switch'
  },
  drive(w, move) {
    const { p } = move
    const rate = clockRate(w, p)
    if (rate === 1) return
    // Apply the same clock to both axes. An oblique entry keeps its
    // direction and normal motion returns without residual turbo or drag.
    move.x = p.x + (move.x - p.x) * rate
    scaleSweep(move, rate)
  },
  cross(w, move, s, x, signal, jump, hit) {
    const { p } = move
    if (s.kind === 'ruins' && !rewindOpen(w, s)) return hit(w, p, 'rock')
    if (p.stun || p.rescue) return
    if (s.kind === 'rewind') {
      activateSite(w, s, p, Math.round(rebuild * collapse(w, s)))
      signal(w, p, 'shock')
    } else {
      activateSite(w, s, p)
      if (s.kind === 'ruins') boost(w, p, signal, 2 * hz, 'stream')
      else signal(w, p, 'pass')
    }
  },
}

const magneticKinds = ['pole', 'coil', 'polarity']
const chargedLane = (w, s) => (s.kind === 'coil' ? entry : .62) * polarity(w, s)
export const magnetic = {
  kinds: magneticKinds.concat(magneticKinds),
  configure(s) {
    if (s.kind === 'coil') {
      s.run = run
      s.x = 0
    }
    s.radius = s.kind === 'pole' ? .32 : .37
  },
  position: (w, s) => s.kind === 'pole' ? s.x : chargedLane(w, s),
  role: (w, s) => s.kind !== 'pole' ? 'boost' : poleCooling(w, s) ? null : 'switch',
  cross(w, move, s, x, signal) {
    const { p } = move
    if (p.stun || p.rescue || p.jump) return
    if (s.kind === 'pole') {
      // A pack crossing together flips a switch once, never once per kart.
      if (poleCooling(w, s)) return
      activateSite(w, s, p)
      signal(w, p, 'magnet')
    } else {
      activateSite(w, s, p)
      boost(w, p, signal, s.kind === 'coil' ? 54 : 88)
    }
  },
  drive(w, move) {
    const { p } = move
    if (p.route || p.rescue) return
    const s = magneticSection(w.track, p.d)
    if (!s) return
    const pose = magneticPose(w.track, p.d, p.x, s)
    move.surfaceScale = magneticWidth(pose.k) / roadHalfWidth
    const side = polarity(w, s)
    const signed = side * p.x
    const pull = p.jump || p.stun ? 0 : pose.k * (1 - p.brake)
    // A damped field captures the kart on the charged strip and draws
    // it onto the roof. Countersteering releases it without a lateral snap.
    const capture = smooth((signed - .18) / .27) * (1 - smooth(-side * p.steer))
    const target = clamp(12 * (ceiling - signed), -1.5, 1.8)
    const guide = clamp(106 * (target - side * p.lateral), -88, 88)
    const force = side * mix(18, guide, capture) * pull
    turn(move, force - (p.jump ? 0 : 9.81 * Math.sin(pose.roll)))
    const ahead = magneticPose(w.track, p.d + 1, p.x, s)
    const rise = Math.hypot(1, ahead.x - pose.x, ahead.y - pose.y)
    const wall = smooth((signed - .25) / .4)
    const roof = smooth((signed - .74) / .18)
    scaleSweep(move, (1 + (.36 * wall + .36 * roof) * pull) / rise)
  },
}
