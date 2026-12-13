import { inTransit } from './altitude.js'
import { glacier } from './branches.js'
import { snow } from './glacier.js'
import { rearTrack } from './chassis.js'
import { clamp, smooth, fromSeed } from './math.js'
import { curbHeight, roadHalfWidth, zoneAt } from './track.js'
import { rain, sandstorm, blizzard, frontAt, amount } from './weather.js'
import { lightAt } from './exposure.js'
import { bead } from './visor.js'

// The wet, loose and frozen materials share the simulation's terrain IDs.
const wet = 0,
  sand = 1,
  ice = 2,
  grit = snow + 1,
  sparks = grit + 1
const tints = [
  null,
  ['#ffc576', '#934824', '#ffefc1'],
  ['#c2f4ff', '#619cd6', '#ffffff'],
  ['#edfaff', '#a4c7ef', '#ffffff'],
  ['#c3c1bd', '#382f35', '#fff3d4'],
  ['#ff791a', '#ffab18', '#fffad3'],
]

// Irregular fragments with a softer field of fines and one catching face.
// Bake each material once so even split views need only small sprite draws.
function fleck(document, type) {
  const [dust, shade, light] = tints[type]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const c = canvas.getContext('2d')
  const haze = c.createRadialGradient(48, 48, 1, 48, 48, 46)
  haze.addColorStop(0, dust + 'ae')
  haze.addColorStop(0.44, dust + (type === sparks ? '64' : '3b'))
  haze.addColorStop(1, dust + '00')
  c.fillStyle = haze
  c.fillRect(0, 0, 96, 96)
  c.fillStyle = shade
  c.beginPath()
  c.moveTo(29, 43)
  c.lineTo(52, 34)
  c.lineTo(67, 43)
  c.lineTo(58, 57)
  c.lineTo(37, 61)
  c.fill()
  c.fillStyle = light
  c.beginPath()
  c.moveTo(29, 43)
  c.lineTo(52, 34)
  c.lineTo(67, 43)
  c.lineTo(49, type === sparks ? 56 : 46)
  c.fill()
  const rand = fromSeed(0x8f37)
  for (let i = 0; i < 13; i++) {
    c.fillStyle = i % 3 ? dust : shade
    c.beginPath()
    c.arc(
      48 + Math.cos(i) * (23 + rand() * 21),
      48 + Math.sin(i) * (20 + rand() * 21),
      1 + rand() * 3,
      0,
      6.2832
    )
    c.fill()
  }
  return canvas
}

// A trailing camera can collect spray from the closest rival's rear tyres.
// Clear air to either side of a car and jumping over its wake both count.
function source(w, p, struck, landed, enter) {
  let force = 0.09,
    side,
    type
  const speed = smooth((p.v - 7) / 63)
  for (const r of w.players) {
    if (r.route !== p.route || r.jump || r.rescue || r.finish) continue
    const own = r === p,
      gap = r.d - p.d
    const across = (r.x - p.x) * roadHalfWidth
    if (!own && (gap < -0.8 || gap > 16 || Math.abs(across) > 4.6 || r.v < 13)) continue
    const edge = !r.route && curbHeight(Math.abs(r.x) * roadHalfWidth + rearTrack)
    const impulse = own && (struck || landed || enter)
    let material = r.terrain,
      extent = 1
    if (material < 0) {
      const front = frontAt(w.track, r.d)
      if (front && (!own || impulse || r.slide > 0.5 || edge)) {
        material =
          front.type === rain
            ? wet
            : front.type === sandstorm
              ? sand
              : front.type === blizzard
                ? ice
                : -1
        if (material >= 0) extent = amount(front, r.d) * (1 - lightAt(w.track, r.d).shade)
      }
      if (material < 0 || extent < 0.15) {
        if (own && struck) material = sparks
        else if (edge || (own && landed)) material = grit
        else continue
        extent = 1
      }
    }
    const weight = own
      ? impulse
        ? 1
        : 0.37 + 0.25 * r.slide
      : smooth(r.v / 55) * smooth((16 - gap) / 13) * smooth((4.6 - Math.abs(across)) / 3)
    const impact = landed ? 0.19 * clamp(p.air / 60, 0, 1) : struck ? 0.21 : 0
    const k = extent * weight * (0.17 + 0.64 * speed + impact)
    if (k <= force) continue
    force = k
    type = material
    if (!own) side = Math.abs(across) > 0.9 ? Math.sign(across) : 0
    else if (edge) side = Math.sign(p.x)
    else if (r.route === glacier) side = r.terrain === snow ? Math.sign(r.x) : 0
    else side = r.terrain >= 0 ? zoneAt(w.track, r.d)?.side : struck ? Math.sign(-r.rollRate) : 0
  }
  if (type !== undefined) return { force, side, type }
}

function emit(state, w, p, camera, struck, landed, enter) {
  const hit = source(w, p, struck, landed, enter)
  const { tick } = w
  if (!hit) {
    state.next = tick + 3
    return
  }
  const { type, side, force } = hit
  const rand = fromSeed(w.seed ^ Math.imul(tick + p.id * 7391, 0x9e3779b1))
  state.next = tick + Math.round(7 + rand() * 10 + 10 * (1 - force))
  const count = Math.min(40 - state.bits.length, Math.round(4 + 13 * force))
  for (let i = 0; i < count; i++) {
    const sign = side && rand() > 0.28 ? side : rand() > 0.5 ? 1 : -1
    const stick = type === wet && i % 3 !== 2
    const reach = 0.25 + 0.21 * rand()
    const speed = 0.85 + 0.35 * rand()
    state.bits.push({
      type,
      force,
      sign,
      stick,
      start: tick + rand() * 3,
      travel: (17 - 5 * force) * speed,
      life: stick ? 17 + rand() * 24 : 0,
      reach,
      x: 0.13 + 0.08 * rand(),
      y: 542 + (camera.pitch ?? 0) * 144 + rand() * 67,
      lift: (60 + rand() * 300) * (0.47 + 0.64 * force),
      radius: (3.2 + rand() ** 2 * (type === wet ? 12 : 19)) * (0.73 + 0.55 * force),
      roll: p.lateral * 0.078,
    })
  }
}

// Keep the optical axis clear. Airborne flecks accelerate out of frame.
// A larger drop flattens briefly on the lens, then the wind pulls it aside.
function draw(c, bit, width, now, sprites) {
  const { type, sign, start, travel, force, stick, reach, lift, radius } = bit
  const t = clamp((now - start) / travel, 0, 1)
  if (!t) return
  const trail = stick ? Math.max(0, now - start - travel) / bit.life : 0
  const progress = t * (0.37 + 0.63 * t)
  const dx = bit.x + (reach - bit.x) * progress + 0.1 * trail * trail
  const x = width * (0.5 + sign * dx - bit.roll * t * 0.18)
  const y = bit.y - lift * t + 38 * t * t + 49 * trail * trail
  const size = radius * clamp(width / 930, 0.54, 1) * (0.17 + 0.83 * progress)
  const fade = stick ? smooth((1 - trail) * 1.85) : smooth((1 - t) * 4)
  c.globalAlpha = fade * smooth(t * 3.8) * (0.34 + 0.47 * force)
  if (type === wet) {
    const splat = smooth((t - 0.84) / 0.16)
    const stretch =
      1.15 + 0.69 * t + 0.022 * radius - splat * 1.21 + 0.32 * smooth(trail * 8) + 0.48 * trail
    bead(c, x, y, size, stretch, sign * (0.58 + 0.019 * radius - splat * 1.17))
  } else {
    const art = (sprites[type] ??= fleck(c.canvas.ownerDocument, type))
    const half = size * (type === sparks ? 4.1 : 1.1 + progress)
    c.save()
    c.translate(x, y)
    c.rotate(
      (type === sparks ? 0 : 0.23 * Math.sin(t * 4 + radius)) -
        sign * Math.atan2(lift - 76 * t, (reach - bit.x) * width * (0.37 + 1.26 * t))
    )
    c.drawImage(art, -half, -size, 2 * half, 2 * size)
    c.restore()
  }
}

export function createRoadVisor() {
  return roadVisor.bind(null, new WeakMap(), [])
}

function roadVisor(lenses, sprites, c, w, p, viewport, camera) {
  const tick = w.tick
  // The photo-finish camera has its own clean lens. No residue crosses
  // into another seat, a respawn, a new voyage or a disabled visor.
  if (camera.visor === false || camera.replay || p.rescue || inTransit(p.route) || p.finish || tick <= 0) {
    lenses.delete(p)
    return
  }
  let state = lenses.get(p)
  if (!state || tick < state.tick || tick - state.tick > 30) {
    state = { tick: tick - 1, ground: -1, bits: [], next: tick }
    lenses.set(p, state)
  }
  if (tick !== state.tick) {
    const enter = p.terrain >= 0 && p.terrain !== state.ground
    const struck = p.contact > state.tick,
      landed = p.landing > state.tick
    if ((enter || struck || landed || tick >= state.next) && p.v > 8 && !p.jump && !camera.immersion)
      emit(state, w, p, camera, struck, landed, enter)
    state.tick = tick
    state.ground = p.terrain
  }
  if (!state.bits.length) return
  let active = 0
  c.save()
  for (const bit of state.bits) {
    if (tick >= bit.start + bit.travel + bit.life) continue
    state.bits[active++] = bit
    draw(c, bit, viewport, tick, sprites)
  }
  state.bits.length = active
  c.restore()
  return true
}
