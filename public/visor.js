import { hz } from './track.js'
import { water } from './branches.js'
import { clamp, fromSeed, smooth, sectionAt, tau } from './math.js'
import { instance, instanceBy } from './instance.js'

const lensKey = Symbol('visor bead')
// A convex bead reflects the sky at its crown and concentrates that
// light in a smaller, inverted crescent on the other side. Keep its
// middle transparent so that local road colour still comes through.
function lenslet() {
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 112
  const c = sprite.getContext('2d')
  c.translate(56, 56)
  const halo = c.createRadialGradient(1, 6, 27, 1, 6, 51)
  halo.addColorStop(0, '#041e3000')
  halo.addColorStop(0.59, '#07254b52')
  halo.addColorStop(1, '#008dc200')
  c.fillStyle = halo
  c.fillRect(-56, -56, 112, 112)
  const rim = c.createRadialGradient(0, 5, 10, -3, -3, 51)
  rim.addColorStop(0, '#1f578931')
  rim.addColorStop(0.48, '#023c60a6')
  rim.addColorStop(0.71, '#001842ca')
  rim.addColorStop(0.83, '#8fc6db69')
  rim.addColorStop(1, '#cbf9ff20')
  c.fillStyle = rim
  c.beginPath()
  c.moveTo(-4, -44)
  c.bezierCurveTo(22, -46, 42, -13, 42, 11)
  c.bezierCurveTo(42, 32, 25, 45, 3, 45)
  c.bezierCurveTo(-22, 45, -43, 35, -43, 9)
  c.bezierCurveTo(-43, -10, -29, -42, -4, -44)
  c.fill()
  const shine = c.createLinearGradient(0, 8, 0, 44)
  shine.addColorStop(0, '#76fcff00')
  shine.addColorStop(0.76, '#c4ffffe1')
  shine.addColorStop(1, '#f7ffff')
  c.fillStyle = shine
  c.beginPath()
  c.moveTo(-33, 13)
  c.bezierCurveTo(-25, 33, 22, 31, 33, 10)
  c.bezierCurveTo(41, 48, -42, 54, -33, 13)
  c.fill()
  c.fillStyle = '#f9fffff6'
  c.beginPath()
  c.ellipse(-15, -24, 11, 5, -0.74, 0, tau)
  c.fill()
  c.beginPath()
  c.ellipse(-1, -33, 3, 2, -0.4, 0, tau)
  c.fill()
  return sprite
}
export function bead(c, x, y, r, stretch = 1, slant = 0) {
  const lens = instance(c, lensKey, lenslet)
  const w = r * 1.23,
    h = w * stretch
  if (slant) {
    c.save()
    c.translate(x, y)
    c.rotate(slant)
    c.drawImage(lens, -w, -h, 2 * w, 2 * h)
    c.restore()
  } else c.drawImage(lens, x - w, y - h, 2 * w, 2 * h)
}

const { sin, cos } = Math
// The wave folds over the lens in thicker channels. Each catches a
// broad soft reflection and a brighter caustic where the film thins.
const glazeKey = Symbol('visor glaze')
function reflection() {
  const glaze = document.createElement('canvas')
  glaze.width = glaze.height = 160
  const local = glaze.getContext('2d')
  const light = local.createRadialGradient(80, 103, 0, 80, 80, 80)
  light.addColorStop(0, '#59eaff2f')
  light.addColorStop(0.47, '#12648f3a')
  light.addColorStop(0.62, '#57dafa4f')
  light.addColorStop(0.71, '#eaffffa6')
  light.addColorStop(0.79, '#d5ffff78')
  light.addColorStop(1, '#86fcff00')
  local.fillStyle = light
  local.fillRect(0, 0, 160, 160)
  return glaze
}
function film(c, width, edge, phase, alpha) {
  const glaze = instance(c, glazeKey, reflection)
  const y = edge + 73
  const veil = c.createLinearGradient(0, y - 170, 0, y + 370)
  veil.addColorStop(0, '#e6ffff00')
  veil.addColorStop(0.4, '#aff8ff62')
  veil.addColorStop(0.64, '#2284ba48')
  veil.addColorStop(1, '#3edcf700')
  c.globalAlpha = alpha
  c.fillStyle = veil
  c.fillRect(0, y - 170, width, 540)
  const slip = 0.8 * sin(phase * 0.35)
  for (let i = -7; i <= 7; i++) {
    const u = (i + slip) / 12
    const q = i * 1.641 + phase
    const r = sin(i * 9.011 + 0.7 * phase)
    const h = 68 + 35 * sin(q) + 22 * r
    const w = width * (0.16 + 0.06 * cos(i * 0.57 + phase))
    const v = y - u * u * 580 + 39 * sin(q) + 64 * r
    c.globalAlpha = alpha * (0.12 + u * u * 1.77)
    c.drawImage(glaze, width * (0.5 + u) - w, v - h, w * 2, h * 2.5)
  }
}
// Generate one pattern per crossing and driver, including separate
// impacts when entering and surfacing. Replays can seek into a pattern
// at any point without playing the preceding section first.
const sprayKey = Symbol('spray')
const patterns = () => []
const maxDrops = 139
const trailLength = 118
function pattern(w, p, f, out) {
  const slots = instanceBy(f, sprayKey, w.seed, patterns)
  const index = p.id * 2 + Number(out)
  if (!slots[index]) {
    const random = fromSeed(
      w.seed ^ Math.imul(out ? f.end : f.start, 28451) ^ Math.imul(p.id + 1, 1716463)
    )
    slots[index] = Array.from({ length: maxDrops }, () => ({
      u: random() - 0.5,
      v: random() - 0.42,
      scale: random() ** 3.15,
      hold: random(),
      shift: 17 * random(),
    }))
  }
  return slots[index]
}

// Wind sweeps the film outwards with distance. If the kart slows or
// stops, gravity can still drain it. Use the simulation clock so a
// paused screen or an extra high-refresh draw cannot age the spray.
const drainageKey = Symbol('runoff')
const drainage = () => ({})
function runoff(w, p, f) {
  const prior = instance(p, drainageKey, drainage)
  if (prior.f !== f || prior.seed !== w.seed || w.tick < prior.tick) {
    prior.f = f
    prior.seed = w.seed
    prior.tick = w.tick
    prior.d = p.d
    prior.drained = 0
  } else if (w.tick > prior.tick) {
    const travel = Math.max(0, p.d - prior.d)
    prior.drained += Math.max(0, ((w.tick - prior.tick) * 26) / hz - travel)
    prior.tick = w.tick
    prior.d = p.d
  }
  return prior.drained
}
export function waterVisor(c, w, p, width, camera) {
  if (camera.visor === false || p.rescue || p.finish || camera.immersion >= 1) return
  const { track } = w
  const f = sectionAt(track.voyages, track.length, p.d, 0, trailLength)
  if (f?.kind !== water) return
  const wet = camera.immersion
  const out = p.d > (f.end + f.start) / 2
  if (!out && wet <= 0) return
  const d = p.d - f.end
  const phase = f.phase + p.id * 5.16 + (out ? 0 : 1.84)
  const pressure = clamp(p.v / 78, 0, 1)
  const lift = 1 - wet
  const slide = out ? Math.max(0, d + 20) : 0
  const drained = out && !camera.replay ? runoff(w, p, f) : 0
  const age = (slide + drained) / trailLength
  if (age > 1.11) return
  const clear = out ? smooth((d + drained + 27) / 33) : 0
  const entrain = smooth(lift * 5) * (out ? 1 : smooth(wet * 5))
  const curtain = entrain * (1 - smooth((d + drained + 10) / 15))
  c.save()
  if (curtain > 0) {
    const lip = out ? lift * 0.68 + 0.69 * clear : lift
    film(c, width, lip * 855 - 104, phase + lip * 1.6, curtain * (0.72 + pressure * 0.28))
  }
  const drops = pattern(w, p, f, out)
  const pull = out ? slide / 110 + 0.075 * lift : wet * 0.17
  const count = Math.min(maxDrops, Math.ceil(46 + width * 0.064))
  const size = Math.min(1, 0.53 + width / 2120)
  const lateral = clamp(p.lateral || 0, -2, 2)
  for (let i = 0; i < count; i++) {
    const { u, v, scale, hold, shift } = drops[i]
    const r = (2.3 + scale * 17) * size
    const q = phase + shift
    const span = scale * 0.59 + hold * 0.84
    const fade = 1 - smooth((age - 0.04 - span * 0.43) / 0.45)
    if (!fade) continue
    const run = pull * (0.21 + scale * 1.21 + hold * 0.39)
    const drift = run * (0.56 + run) * width
    const dx = u * drift + sin(q + run * 4) * run * 15 - lateral * run * 12
    const dy =
      (v * 0.41 + 0.09) * drift + run * run * 194 + drained * drained * (0.003 + 0.053 * scale)
    const x = width * (0.5 + u) + dx
    const y = (v + 0.42) * 720 + dy
    if (y > 760 || y < -40 || x < -40 || x > width + 40) continue
    const reveal = out ? smooth((lift - (v + 0.37) * 0.68 + clear) * 4) : 1
    if (!reveal) continue
    // Keep rival silhouettes and the braking line readable through the spray.
    const margin = Math.max(0, Math.abs(v - 0.06) - 0.15)
    const focus = smooth((u * u + 0.85 * margin * margin) * 14)
    const force = entrain * fade * reveal * (0.71 + 0.29 * pressure) * (0.14 + 0.86 * focus)
    const shape = 1 + (0.17 + 0.21 * scale) * sin(q + run * 7) + run * 1.07
    if (r > 7 && dx * dx + dy * dy > r * r * 5) {
      const trail = 0.31 + 0.12 * sin(q)
      const tx = dx * trail,
        ty = dy * trail
      const rate = smooth(((tx * tx + ty * ty) / (r * r)) * 0.1)
      const swing = r * (0.14 + run * 0.16)
      const bend = 0.42 * tx + r * sin(q + run * 8) * 0.12
      c.globalAlpha = force * 0.41 * rate
      c.fillStyle = '#96e8ff'
      c.beginPath()
      c.moveTo(x - swing, y)
      c.quadraticCurveTo(x - bend - swing, y - ty * 0.56 - swing, x - tx, y - ty)
      c.quadraticCurveTo(x - bend + swing, y - ty * 0.56 + swing, x + swing, y)
      c.fill()
      c.globalAlpha = force * 0.65 * rate
      bead(c, x - tx, y - ty, r * 0.21)
    }
    c.globalAlpha = force * (0.88 + 0.12 * sin(q + w.tick * 0.073))
    bead(
      c,
      x,
      y,
      r,
      shape,
      r > 5 ? 0.24 * sin(q) - 0.3 * u - Math.atan2(dx, Math.abs(dy) + 28) * 0.72 : 0
    )
  }
  c.restore()
  return true
}
