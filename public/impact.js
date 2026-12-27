import { hz } from './chassis.js'
import { water } from './branches.js'
import { clamp, mixSeed, smooth } from './math.js'
import { armTrick, jumpArc } from './tricks.js'
import { damageBase } from './world-state.js'
import { houseScale } from './house-scale.js'

const forms = [
  { kind: 'giant', scale: 1.32 },
  { kind: 'tiny', scale: 0.72 },
  { kind: 'amphibious', scale: 1 },
  { kind: 'magnetic', scale: 1 },
  { kind: 'weightless', scale: 1 },
].map(Object.freeze)
const notice = 3 * hz, duration = 6 * hz, transition = 0.4 * hz
const firstStart = 9 * hz, jitterRange = 4 * hz
const parts = [undefined, 'left', 'right', 'panel']
const repairDelay = 8 * hz, protection = 2 * hz

// Drive every seat and camera from the same clock. Each window includes a
// random delay and a guaranteed rest, even across a reconnect or replay seek.
function period(w) {
  const rest = w.events === 'rare' ? 32 : w.events === 'rapid' ? 9 : 18
  return duration + rest * hz + jitterRange
}
function age(w) {
  if (!w?.living || w.events === 'off' || w.variety === 'speed' || !(w.tick > 0)) return Infinity
  const span = period(w)
  const slot = Math.floor(w.tick / span)
  const jitter = mixSeed(w.seed ^ Math.imul(slot + 1, 0x45d9f3b)) % jitterRange
  return w.tick - slot * span - firstStart - jitter
}

// Each new group has its own starting point and stride. Five is prime,
// so each stride visits every form. If a group opens on the previous
// finale, swap only its first two draws. Seeking needs no stored deck.
const draw = (seed, group) => mixSeed(seed ^ Math.imul(group + 1, 0x357a31))
const stride = key => 1 + ((key >>> 8) % (forms.length - 1))
function form(w) {
  const slot = Math.floor(w.tick / period(w))
  const group = Math.floor(slot / forms.length)
  const key = draw(w.seed, group)
  let index = slot % forms.length
  if (group && index < 2) {
    const previous = draw(w.seed, group - 1)
    const finale = previous + stride(previous) * (forms.length - 1)
    if (key % forms.length === finale % forms.length) index = 1 - index
  }
  return forms[(key + stride(key) * index) % forms.length]
}

export function mutation(w) {
  const t = age(w)
  if (t >= 0 && t < duration) return form(w)
}

export function mutationCue(w) {
  const t = age(w)
  if (t >= -notice && t < duration)
    return { kind: form(w).kind, warning: t < 0, seconds: Math.ceil(((t < 0 ? 0 : duration) - t) / hz) }
}

function strength(t) {
  return smooth(Math.min(t, duration - t) / transition)
}

export function mutationStrength(w) {
  const t = age(w)
  return t >= 0 && t < duration ? strength(t) : 0
}

export function mutationScale(w, p) {
  const local = p && w?.track?.world === 'nested' ? houseScale(w.track, p.d) : 1
  const t = age(w)
  if (t < 0 || t >= duration) return local
  return local * (1 + (form(w).scale - 1) * strength(t))
}

function partAt(w, base) {
  if (w.living[base] > w.tick) return parts[w.living[base + 1]]
}

export function damage(w, p) {
  if (w?.living) return partAt(w, damageBase(w, p))
}

// Store an absolute expiry. A second collision cannot refresh an injury.
// Repairs also start a short safe interval, even for a kart in a pile-up.
export function damageKart(w, p, kind = 'panel') {
  if (!w.living || w.perils === 'off' || p.finish || p.rescue || p.immune || p.shield) return
  const part = parts.indexOf(kind)
  if (part <= 0 || w.tick <= 0) return
  const base = damageBase(w, p)
  const until = w.living[base]
  if (until && w.tick < until + protection) return
  w.living[base] = w.tick + repairDelay
  w.living[base + 1] = part
}

export function repairKart(w, p) {
  if (!w.living) return
  const base = damageBase(w, p)
  if (!partAt(w, base)) return
  w.living[base] = w.tick
  w.living[base + 1] = 0
}

// These are the frame's private controls after assistance and AI decisions.
// Leave full countersteering and both brakes available on a damaged axle.
export function driveImpact(w, move) {
  if (!w.living) return
  const { p, input } = move
  const base = damageBase(w, p)
  const part = partAt(w, base)
  // Once protection lapses, an otherwise empty world can disappear
  // from the network snapshot. Render and replay reads stay pure.
  if (!part && w.living[base] && w.tick >= w.living[base] + protection)
    w.living[base] = w.living[base + 1] = 0
  if (part === 'panel') {
    const speed = Math.min(1, p.v / 42)
    input.gas *= 1 - 0.095 * speed * speed
  } else if (part && !p.jump) {
    const bias = (part === 'left' ? -1 : 1) * Math.min(1, p.v / 35)
    input.steer += 0.093 * bias * (1 - input.steer ** 2)
  }
  const t = age(w)
  if (t < 0 || t >= duration) return
  const { kind, scale } = form(w)
  if (kind === 'magnetic') {
    p.magnet = Math.max(1, p.magnet)
    // Like poles at the guard rails push a coasting kart away from
    // the edge, including in races with pickups switched off.
    if (!p.jump && !p.route && Math.abs(p.x) > 0.6) {
      const repel = smooth((Math.abs(p.x) - 0.6) / 0.4)
      input.steer -= 0.21 * Math.sign(p.x) * repel * strength(t) * (1 - input.steer ** 2)
    }
  } else if (kind === 'weightless') {
    // An opening bounce gives everyone one trick. A later slide release
    // can launch another, without disturbing an existing jump or voyage.
    if (!p.jump && !p.route && !p.stun && p.v > 18 && (!t || (p.slide > 0.8 && !input.drift))) {
      jumpArc(p, Math.round(1.28 * hz))
      armTrick(p, input.drift)
    }
  } else if (kind === 'amphibious') {
    // A water jet gives sustained thrust in a channel and carries a
    // short burst onto shore. On land the rudder helps recover slides.
    if (!p.stun && (p.terrain === 0 || p.route === water) && input.gas && !input.brake)
      p.boost = Math.max(p.boost, hz / 2)
    else if (p.slide && p.steer * input.steer < 0)
      input.steer = clamp(input.steer * (1 + 0.3 * p.slide), -1, 1)
  } else {
    const change = (1 - scale) * strength(t)
    // Let a small rack lead the regular steering response, even at
    // full keyboard lock. A heavy rack instead trails the command.
    if (change > 0 && !p.stun) p.steer += change * 0.24 * (input.steer - p.steer)
    else if (change < 0) input.steer += change * (input.steer - p.steer)
  }
}
