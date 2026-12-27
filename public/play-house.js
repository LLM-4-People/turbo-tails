import { clamp, fromSeed, mix, mixSeed, shuffle, smooth, tau } from './math.js'
import { hoverHeight, hz, roadHalfWidth } from './chassis.js'
import { armTrick, clearTrick } from './tricks.js'
import { houseScale, stageHouse } from './house-scale.js'
import { activateSite, boost, nearSite, scaleSweep, siteCount, siteState, siteValue, turn, worldBase } from './world-state.js'

function launch(w, move, jump, ticks, cue = 'jump') {
  jump(w, move.p, ticks, cue)
  armTrick(move.p, move.input.drift)
}

function sweep(w, s, period, width) {
  return width * s.side * Math.sin((w.tick / period + (s.seed & 255) / 256) * tau)
}

// Leave room for the guardrail and for the wheels outside the body.
const parked = s => s.side * (1.28 + s.radius)

function band(p, s, x) {
  return smooth(1 - Math.abs(p.d - s.d) / s.span) * smooth(1.5 - Math.abs(p.x - x) / s.radius)
}

// The cat chooses a spot once, before its paw descends. A feint sends the
// paw to an empty lane. Store a separate aim for every lap in a long race.
const pawWindup = .48 * hz
const pawHold = 2 * hz
const pawRest = 3.2 * hz
const pawOffset = (w, s) => worldBase(w) + s.lap * 2

function pawAge(w, s) {
  const tick = w.living?.[pawOffset(w, s)]
  return tick && tick <= w.tick && w.perils !== 'off' ? w.tick - tick : Infinity
}

export function catLocked(w, s) {
  return pawAge(w, s) < pawHold
}

export function catReach(w, s) {
  const t = pawAge(w, s)
  return smooth(Math.min(t, pawHold - t) / pawWindup)
}

function aimPaw(w) {
  if (w.perils === 'off') return
  const { sites, siteCount } = w.track
  for (let i = siteCount - 1; i < sites.length; i += siteCount) {
    const s = sites[i]
    const offset = pawOffset(w, s)
    if (pawAge(w, s) < pawRest) continue
    let target
    for (const p of w.players) {
      const gap = s.d - p.d
      if (p.finish || p.rescue || p.route || gap <= 0 || gap > clamp(p.v, 30, 92)) continue
      if (!target || p.d > target.d || (p.d === target.d && p.x * s.side < target.x * s.side)) target = p
    }
    if (target) {
      w.living[offset] = w.tick
      w.living[offset + 1] = Math.round(1000 * (clamp(target.x, -.84, .84) + 1))
    }
  }
}

const orangeTime = 11 * hz
const fallTime = hz / 2
const toppled = (w, s) => siteState(w, s) > 0 && w.tick - siteState(w, s) >= fallTime
export const tiny = {
  kinds: ['spoon', 'orange', 'jets', 'steps', 'domino', 'cat'],
  size: track => 2 * track.sites.length / track.siteCount,
  setup: stageHouse,
  configure(s) {
    if (s.kind === 'cat') s.radius = .32
    if (s.kind === 'jets') s.radius = .24
    if (s.kind === 'steps') s.span = 32
    if (s.kind === 'domino') s.span = 54
  },
  role(w, s) {
    if (s.kind === 'domino') return toppled(w, s) ? 'shortcut' : 'switch'
    if (s.kind === 'spoon' || s.kind === 'steps') return 'jump'
    if (s.kind === 'cat') {
      const age = pawAge(w, s)
      if (age >= pawHold && age < pawRest) return null
    }
    return 'danger'
  },
  position(w, s) {
    if (w.perils === 'off' && (s.kind === 'orange' || s.kind === 'jets')) return parked(s)
    if (s.kind === 'jets') return sweep(w, s, 192, .71)
    if (s.kind === 'cat' && catLocked(w, s)) return w.living[pawOffset(w, s) + 1] / 1000 - 1
    if (s.kind === 'orange') {
      const spoon = w.track.sites[s.id - 1]
      const release = siteState(w, spoon)
      if (release) {
        const t = w.tick - release
        const side = siteCount(w, spoon) % 2 ? s.x : -s.x
        return t >= orangeTime ? -side : mix(side * Math.cos(t * 2.9 / hz), -side, smooth(t / orangeTime))
      }
    }
    return s.x
  },
  tick: aimPaw,
  drive(w, move) {
    const { p } = move
    if (p.jump || p.route || p.stun) return
    const s = nearSite(w.track, p.d)
    if (s.kind === 'domino' && p.d >= s.d && toppled(w, s)) {
      scaleSweep(move, 1 + .46 * band(p, s, s.x))
    } else if (s.kind === 'steps' && p.d < s.d) {
      const load = band(p, s, s.x)
      p.heaveRate += load * Math.sin((s.d - p.d) * tau / 6) * clamp(p.v / 200, 0, .42)
    }
  },
  cross(w, move, s, x, signal, jump, hit) {
    const { p } = move
    if (p.jump || p.stun) return
    if (s.kind === 'domino') {
      if (!siteState(w, s)) {
        activateSite(w, s, p)
        p.v *= .93
        p.pitchRate -= .26
        signal(w, p, 'bump')
      } else if (toppled(w, s)) boost(w, p, signal, 66)
      return
    }
    if (s.kind === 'spoon') {
      const last = siteState(w, s)
      if (!last || w.tick - last >= orangeTime) activateSite(w, s, p)
      launch(w, move, jump, 58, 'spring')
      return
    }
    if (s.kind === 'cat' && catReach(w, s) < .84) return
    activateSite(w, s, p)
    if (s.kind === 'steps') launch(w, move, jump, 38)
    else hit(w, p, s.kind === 'jets' ? 'storm' : 'hit')
  },
}

// A pea rolls ahead of its driver and sends the mower off the racing
// line. Arrival depends on the actual distance and speed at the switch.
const mowerReturn = 6 * hz
function detour(w, s) {
  const pea = w.track.sites[s.id - 2]
  const released = siteState(w, pea)
  if (!released) return 0
  const elapsed = w.tick - released
  const arrival = siteValue(w, pea)
  const start = Math.max(0, arrival - 5 * hz)
  return smooth(Math.min(elapsed - start, arrival + mowerReturn - elapsed) / hz)
}

const glideTicks = 144
const wingAssist = .19
export function butterflyLift(w, p) {
  if (!w.living || w.track.world !== 'garden' || !p.jump || p.rings || p.glide < 0 || p.rescue || p.route || p.air > glideTicks) return -1
  const start = w.living[worldBase(w) + p.id]
  return start && start <= w.tick && w.tick - start < glideTicks ? (w.tick - start) / hz : -1
}

export const garden = {
  kinds: ['leaf', 'hose', 'pea', 'butterfly', 'mower'],
  setup: stageHouse,
  size: (track, racers) => racers,
  configure(s) {
    if (s.kind === 'leaf') s.span = 17
    if (s.kind === 'hose') s.span = 58
    if (s.kind === 'butterfly') {
      s.radius = .36
      s.run = 168
    }
    if (s.kind === 'mower') s.radius = .34
  },
  role(w, s) {
    if (s.kind === 'pea') return 'switch'
    if (s.kind === 'mower') return detour(w, s) > .91 ? null : 'danger'
    if (s.kind === 'hose') return 'boost'
    return 'jump'
  },
  position(w, s) {
    if (s.kind === 'mower') return mix(sweep(w, s, 222, .66), parked(s), w.perils === 'off' ? 1 : detour(w, s))
    if (s.kind === 'pea') return sweep(w, s, 274, .46)
    if (s.kind === 'butterfly') return sweep(w, s, 314, .55)
    if (s.kind === 'hose') return sweep(w, s, 360, .56)
    return s.x
  },
  drive(w, move) {
    const { p } = move
    if (p.route || p.stun) return
    if (butterflyLift(w, p) >= 0) {
      scaleSweep(move, 1 + wingAssist * smooth(p.jump / 36))
      return
    }
    if (p.jump) return
    const s = nearSite(w.track, p.d)
    if (Math.abs(s.d - p.d) > s.span) return
    if (s.kind === 'leaf' && p.d < s.d) {
      p.heaveRate -= .25 * band(p, s, s.x) * Math.min(1, p.v / 37)
    } else if (s.kind === 'hose') {
      const x = garden.position(w, s)
      const load = band(p, s, x)
      turn(move, (x - p.x) * roadHalfWidth * load * 10)
      scaleSweep(move, 1 + .27 * load)
    }
  },
  cross(w, move, s, x, signal, jump, hit) {
    const { p } = move
    if (p.jump || p.stun) return
    if (s.kind === 'pea') {
      const last = siteState(w, s)
      if (!last || w.tick - last >= siteValue(w, s) + mowerReturn) {
        const mower = w.track.sites[s.id + 2]
        const delay = Math.round((mower.d - s.d) * hz / Math.max(32, p.v))
        activateSite(w, s, p, delay)
      }
      boost(w, p, signal, 25, 'pass')
      return
    }
    activateSite(w, s, p)
    if (s.kind === 'leaf') {
      const spring = clamp(-p.heave * 2 + p.v / 140, 0, 1)
      launch(w, move, jump, Math.round(40 + 38 * spring), 'spring')
    } else if (s.kind === 'butterfly') {
      clearTrick(p)
      p.glide = hoverHeight(p)
      p.takeoff = p.rings = 0
      // Leave room to flare before a junction, tunnel or mower even
      // where the planner found a shorter meadow at a high power level.
      const speed = Math.max(46, p.v + 8) * (1 + wingAssist)
      p.air = p.jump = Math.min(glideTicks, Math.floor(hz * s.clear / speed))
      w.living[worldBase(w) + p.id] = w.tick
      boost(w, p, signal, 36, 'launch')
    } else if (s.kind === 'hose') boost(w, p, signal, p.slide > .18 ? 105 : 56, 'splash')
    else hit(w, p, 'hit')
  },
}

// The plug and circuit are two ends of the same cable. They stay
// together even when the workbench and fish tank trade places.
function connectRooms(s, seed) {
  const random = fromSeed(mixSeed(seed ^ 0xcab1e))
  const cable = random() < .5 ? ['plug', 'circuit'] : ['circuit', 'plug']
  const order = shuffle([['spring'], cable, ['aquarium']], random).flat()
  s.kind = order[s.slot - 1]
  if (s.kind === cable[0]) s.link = s.id + 1
  else if (s.kind === cable[1]) s.link = s.id - 1
  if (s.kind === 'plug') s.span = 36
}

export const nested = {
  kinds: ['shrink', 'spring', 'circuit', 'plug', 'aquarium', 'drain', 'grow'],
  setup: stageHouse,
  configure(s, track, seed) {
    if (s.kind === 'shrink' || s.kind === 'grow') {
      s.x = 0
      s.radius = 1.1
    } else if (s.kind === 'drain') s.span = 54
    else connectRooms(s, seed)
  },
  role(w, s) {
    if (s.kind === 'spring' || s.kind === 'aquarium') return 'jump'
    return s.kind === 'plug' ? 'shortcut' : 'boost'
  },
  position(w, s) {
    return s.kind === 'drain' ? sweep(w, s, 216, .52) : s.x
  },
  drive(w, move) {
    const { p } = move
    if (p.route || p.stun || p.jump) return
    const size = houseScale(w.track, p.d)
    if (size < 1 && p.steer) turn(move, p.steer * roadHalfWidth * (1 - size) * 1.8)
    const s = nearSite(w.track, p.d)
    if (Math.abs(p.d - s.d) >= s.span) return
    if (s.kind === 'plug') {
      scaleSweep(move, 1 + .38 * band(p, s, s.x))
    } else if (s.kind === 'drain') {
      const x = nested.position(w, s)
      const flow = smooth(1 - Math.abs(p.d - s.d) / s.span)
      turn(move, (x - p.x) * roadHalfWidth * flow * 6)
      scaleSweep(move, 1 + flow * (.26 - .32 * Math.abs(p.x - x)))
    }
  },
  cross(w, move, s, x, signal, jump) {
    const { p } = move
    if (p.jump || p.stun) return
    activateSite(w, s, p)
    if (s.kind === 'spring') launch(w, move, jump, 66, 'spring')
    else if (s.kind === 'aquarium') launch(w, move, jump, 56, 'splash')
    else if (s.link !== undefined) {
      const powered = siteState(w, w.track.sites[s.link])
      boost(w, p, signal, powered ? 106 : 48, powered ? 'stream' : 'shock')
    } else boost(w, p, signal, s.kind === 'drain' ? 78 : 30, 'stream')
  },
}
