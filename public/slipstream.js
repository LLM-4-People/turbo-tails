import { airborne, sky, junction, depth, streamGoal } from './branches.js'
import { envelope } from './altitude.js'
import { clamp, fromSeed, smooth } from './math.js'
import { cloudDeck } from './stratosphere.js'
import { bead } from './visor.js'
import { instance } from './instance.js'

// Cache a wind-sheared bank of mist. Light catches its upper lip while
// the denser underside still holds a shadow, violet over the city.
const tints = [
  ['#87bdf1', '#fffedc'],
  ['#bd8698', '#ffe1af'],
  ['#7155d1', '#f0ceff'],
].map(colors => ({ colors, key: Symbol('mist') }))
function warmAir(owner, colors) {
  const canvas = document.createElement('canvas')
  canvas.width = 272
  canvas.height = 144
  const c = canvas.getContext('2d')
  const random = fromSeed(0x6883)
  for (let i = 0; i < 39; i++) {
    const lit = Number(i >= 18)
    const x = 50 + 172 * random()
    const y = 73 + Math.sin(x * 0.038) * 9 + 26 * (random() - 0.5) + (lit ? -8 : 2)
    const r = (lit ? 10 : 28) + 18 * random()
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    const color = colors[lit]
    g.addColorStop(0, color + (lit ? '69' : '57'))
    g.addColorStop(1, color + '00')
    c.fillStyle = g
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  return canvas
}

export function airVisor(c, w, p, width, camera) {
  if (p.route !== sky || p.rescue) return
  const sprayEnabled = camera.visor !== false
  const speedEffects = camera.speedEffects ?? 1
  if (!sprayEnabled && !speedEffects) return
  const f = junction(w.track, p.d)
  if (f?.kind !== sky) return
  const h = depth(f, p.d)
  const speed = smooth((p.v - 12) / 61)
  if (h <= 1 || !speed) return
  const span = p.d - f.start
  const wing = airborne(f, p.d)
  const sideWind = clamp(p.lateral * 0.34 + camera.line.yaw, -1, 1)
  const climb = clamp(camera.pitch + p.climb * 0.042, -0.66, 0.66)
  const rise = clamp(p.altitude / envelope(sky).high, -1, 1)
  const air = speed * (1 - 0.16 * climb)
  const layer = cloudDeck(f, p.d)
  const spray = cloudDeck(f, p.d - 11) * smooth(h / 9)
  const skim = wing * smooth(-rise) * 0.52
  const id = w.track.id
  c.save()
  if (sprayEnabled && (layer > 0.002 || skim > 0.002)) {
    const { key, colors } = tints[id === 2 ? 2 : id === 1 || id === 4 ? 1 : 0]
    const cloud = instance(c, key, warmAir, colors)
    const sweep = spray - cloudDeck(f, p.d + 11)
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? -1 : 1
      const lower = i < 2
      const n = f.phase + i * 4.72
      const pulse = Math.sin(n + span * 0.072 + w.tick * 0.017)
      const gust = 0.91 + sideWind * s * 0.14 + Math.sin(n) * 0.07
      const x = width * (0.5 + s * (0.463 + 0.044 * pulse + 0.06 * sweep))
      const y = 720 * (lower ? 0.73 + 0.1 * rise + 0.14 * pulse : 0.13 + 0.065 * pulse + 0.09 * climb)
      const veil = lower ? Math.max(layer * 0.72, skim * (0.68 + 0.32 * pulse)) : layer * 0.62
      if (veil < 0.002) continue
      c.globalAlpha = veil * air * gust
      c.save()
      c.translate(x, y)
      c.rotate(s * (y - 270) * 0.0012 * Math.min(1, width / 1000))
      const a = width * (0.273 + 0.041 * sweep),
        b = 127 + 79 * veil
      c.drawImage(cloud, -a, -b, 2 * a, 2 * b)
      c.restore()
    }
  }
  // Condensation trails the leading face of the cloud. Airflow pushes
  // the beads towards the rim and sheds the largest ones first.
  if (sprayEnabled && spray > 0.004) {
    const rand = fromSeed(0x5e1ad ^ f.start ^ (span > f.end - p.d ? 0xaad9 : 0))
    const drift = 0.5 + 0.5 * (cloudDeck(f, p.d - 22) - layer)
    for (let i = 0; i < 16; i++) {
      const s = i % 2 ? 1 : -1
      const r = 2 + rand() ** 2 * 5.5
      const x = 0.27 + rand() * 0.155 + drift * (0.034 + 0.014 * r)
      const y = 0.08 + rand() * 0.78 + drift * 0.021
      c.globalAlpha = 0.68 * spray * speed
      bead(c, width * (0.5 + s * x), 720 * y, r, 1 + speed * 0.43, -s * 1.27 + climb * 0.3)
    }
  }
  // Motes follow the centre of expansion as the wing banks and pitches.
  // Group by size and fade each trace by length to keep three strokes.
  if (speedEffects && wing && !p.boost) {
    const frost = id === 3
    const pull = Math.abs(sideWind) + Math.abs(climb)
    const charge = p.stream / streamGoal
    const amount = Math.min(1, air * wing * (0.44 + layer * 0.46 + pull * 0.26 + charge * 0.31))
    const origin = width * (0.5 - sideWind * 0.056)
    const focus = 291 - climb * 111
    c.strokeStyle = id === 4 ? '#ffdf88' : frost ? '#cafaff' : id === 2 ? '#f9c6ff' : '#efffff'
    for (let j = 0; j < 3; j++) {
      c.lineWidth = 0.66 + j * (frost ? 0.6 : 0.38)
      c.globalAlpha = amount * (0.56 + j * 0.16) * speedEffects
      c.beginPath()
      for (let i = j; i < 22; i += 3) {
        const t = span / (17 + i * 0.84) + i * 0.634 + f.phase
        const v = t - Math.floor(t)
        const angle = i * 77.74 + Math.floor(t) * 2.38
        const s = i % 2 ? -1 : 1
        const radius = (0.207 + 0.405 * v * v) * (0.91 + 0.144 * Math.sin(angle))
        const x = origin + s * width * radius
        const y = focus + Math.cos(angle) * 669 * radius
        const stretch = (0.043 + 0.19 * v + 0.11 * charge) * speed * Math.sin(v * Math.PI)
        c.moveTo(x, y)
        c.lineTo(x + (x - origin) * stretch, y + (y - focus) * stretch)
      }
      c.stroke()
    }
  }
  c.restore()
  return true
}
