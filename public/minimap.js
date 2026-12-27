import { instanceBy } from './instance.js'
import { chartHeight, chartWidth, lapDiagram } from './map-preview.js'
import { addSection, fillSymbol, paintProfile, routeTone } from './route-map.js'
import { highlighted } from './contest-hud.js'
import { scenic } from './branches.js'
import { clamp, tau } from './math.js'

const radarSeat = Symbol('radar seat')
const radarImage = Symbol('radar image')
const initialSeat = (_, plan) => ({ plan, pins: [], byId: [], point: [] })
const pad = 11,
  right = chartWidth - pad,
  bottom = chartHeight - pad
const goldenAngle = Math.PI * (3 - Math.sqrt(5))

// Use the picker's circuit and the flyover's route colors. The background
// costs one blit per seat, regardless of how many bends the lap contains.
function ribbon(plan, pixels, ink, document) {
  const { Path2D } = document.defaultView
  const canvas = document.createElement('canvas')
  canvas.width = pixels
  canvas.height = (pixels * chartHeight) / chartWidth
  const c = canvas.getContext('2d')
  c.scale(pixels / chartWidth, pixels / chartWidth)
  const paths = [new Path2D(plan.lane)]
  paths[routeTone(scenic)] = new Path2D(plan.detour)
  for (const mark of plan.marks) addSection(paths, mark.tone, new Path2D(mark.path))
  if (plan.weather) paths[plan.weather.tone] = new Path2D(plan.weather.path)
  c.fillStyle = '#0615307d'
  c.fill(paths[0])
  c.lineWidth = 21
  c.strokeStyle = '#061530f0'
  c.stroke(paths[0])
  c.stroke(paths[routeTone(scenic)])
  paintProfile(c, paths, ink)
  if (plan.tunnel) {
    c.setLineDash([7, 6])
    c.lineWidth = 5
    c.strokeStyle = ink
    c.stroke(new Path2D(plan.tunnel))
  }
  // Stamp all passages below the live drivers once per lap.
  c.setLineDash([])
  for (const { center, color, icon } of plan.passages) {
    c.save()
    c.translate(...center)
    c.beginPath()
    c.arc(0, 0, 16, 0, tau)
    c.fillStyle = ink
    c.fill()
    c.lineWidth = 4
    c.strokeStyle = color
    c.stroke()
    c.scale(0.57, 0.57)
    fillSymbol(c, icon, 'white')
    c.restore()
  }
  c.translate(...plan.point(0))
  c.rotate((plan.angle * Math.PI) / 180)
  c.fillStyle = ink
  c.fillRect(-10, -18, 20, 36)
  c.fillStyle = '#fff'
  for (let row = 0; row < 4; row++) c.fillRect(row % 2 ? 0 : -8, row * 8 - 16, 8, 8)
  return canvas
}

// Only used for an occasional pin trapped between a crowd and a map edge.
const spiral = new Float64Array(96 * 2)
for (let i = 0; i < spiral.length / 2; i++) {
  const r = 12 * Math.sqrt(i + 1)
  spiral[2 * i] = r * Math.cos(i * goldenAngle)
  spiral[2 * i + 1] = r * Math.sin(i * goldenAngle)
}

function vacant(pins, pin, x, y) {
  if (x < pad || y < pad || x > right || y > bottom) return false
  for (const other of pins) {
    if (pin === other) continue
    const gap = other.local ? 29 : 18.5
    if ((x - other.x) ** 2 + (y - other.y) ** 2 < gap * gap) return false
  }
  return true
}

// Let nearby rivals share the displacement. The gold arrow stays on the
// driver's exact road even when all twelve karts are side by side.
function spread(pins) {
  for (let pass = 0; pass < 10; pass++) {
    let crowded = false
    for (let i = 0; i < pins.length; i++) {
      const a = pins[i]
      for (let j = 0; j < i; j++) {
        const b = pins[j]
        const gap = a.local || b.local ? 32 : 21
        const dx = a.x - b.x,
          dy = a.y - b.y
        const square = dx * dx + dy * dy
        if (square >= gap * gap) continue
        crowded = true
        const d = Math.sqrt(square)
        const push = (gap - d) * 1.08
        const x = d ? (dx * push) / d : push
        const y = d ? (dy * push) / d : 0
        const share = a.local ? 0 : b.local ? 1 : 0.5
        a.x = clamp(a.x + x * share, pad, right)
        a.y = clamp(a.y + y * share, pad, bottom)
        b.x = clamp(b.x - x * (1 - share), pad, right)
        b.y = clamp(b.y - y * (1 - share), pad, bottom)
      }
    }
    if (!crowded) return
  }

  for (const a of pins) {
    if (a.local || vacant(pins, a, a.x, a.y)) continue
    for (let i = 0; i < spiral.length; i += 2) {
      const x = a.x + spiral[i], y = a.y + spiral[i + 1]
      if (!vacant(pins, a, x, y)) continue
      a.x = x
      a.y = y
      break
    }
  }
}

// The route is shared by seats on the same lap. Each keeps its own live
// marker layout because its local arrow gets priority over the pack.
export function radar(w, p) {
  const { track, players } = w
  const lap = clamp(Math.floor(p.d / track.length), 0, w.laps - 1)
  const plan = lapDiagram(track, lap)
  const view = instanceBy(p, radarSeat, plan, initialSeat)
  const { pins, point } = view
  const out = w.contest?.out
  let visible = 0
  for (let i = 0; i < players.length; i++) {
    const r = players[i]
    if (out?.[r.id] && r.id !== p.id) continue
    // Retire the pin with its owner. Preserve the remaining drivers'
    // offsets so withdrawing a kart cannot shuffle the rest of the pack.
    const pin = (view.byId[i] ??= {
      id: r.id,
      x: 0,
      y: 0,
      u: 0,
      v: 0,
      dx: 0.08 * Math.cos(i * goldenAngle),
      dy: 0.08 * Math.sin(i * goldenAngle),
    })
    pins[visible++] = pin
    const [u, v] = plan.point(r.finish && !out?.[r.id] ? 0 : r.d, r.route, point)
    pin.local = r.id === p.id
    pin.bot = !!r.bot
    pin.finished = !!r.finish
    pin.lapped = p.d - r.d >= track.length
    // Carry offsets forward to avoid flicker. A sub-pixel bias gives
    // cars at identical distances a stable order.
    pin.x = pin.local ? u : clamp(u + (pin.x - pin.u) * 0.8 + pin.dx, pad, right)
    pin.y = pin.local ? v : clamp(v + (pin.y - pin.v) * 0.8 + pin.dy, pad, bottom)
    pin.u = u
    pin.v = v
    if (pin.local) {
      const [x0, y0] = plan.point(p.d - 8, p.route, point)
      const [x1, y1] = plan.point(p.d + 8, p.route, point)
      view.angle = Math.atan2(y1 - y0, x1 - x0)
      view.here = pin
    }
  }
  pins.length = visible
  spread(pins)
  return view
}

export function minimap(c, w, p, x, y, width, { ink, ice, silver, yellow }, mode) {
  const { plan, pins, here, angle, point } = radar(w, p)
  const pixels = 2 * Math.ceil((width * c.getTransform().a) / 2)
  const canvas = instanceBy(plan, radarImage, pixels, ribbon, ink, c.canvas.ownerDocument)
  c.save()
  c.translate(x, y)
  c.scale(width / chartWidth, width / chartWidth)
  c.drawImage(canvas, 0, 0, chartWidth, chartHeight)
  c.lineCap = c.lineJoin = 'round'
  if (mode?.echo) {
    const [u, v] = plan.point(mode.echo.d, mode.echo.route, point)
    c.beginPath()
    c.arc(u, v, 13, 0, tau)
    c.lineWidth = 9
    c.strokeStyle = ink
    c.stroke()
    c.lineWidth = 5
    c.strokeStyle = mode.color
    c.stroke()
  } else if (mode?.target || mode?.team !== undefined) {
    c.beginPath()
    for (const pin of pins) {
      if (!highlighted(w.contest, mode, pin.id)) continue
      const r = pin.local ? 23 : 13
      c.moveTo(pin.x + r, pin.y)
      c.arc(pin.x, pin.y, r, 0, tau)
    }
    c.lineWidth = 6
    c.strokeStyle = mode.color
    c.stroke()
  }
  c.strokeStyle = ink
  c.lineWidth = 5
  c.beginPath()
  for (const dot of pins) {
    if ((dot.x - dot.u) ** 2 + (dot.y - dot.v) ** 2 <= 15 ** 2) continue
    c.moveTo(dot.u, dot.v)
    c.lineTo(dot.x, dot.y)
  }
  c.stroke()
  // One stroke/fill pair per shape, even on a twelve-driver grid.
  for (let group = 0; group < 2; group++) {
    const bot = group === 0
    c.beginPath()
    for (const dot of pins) {
      if (dot.local || dot.bot !== bot) continue
      const { x, y } = dot
      if (bot) c.roundRect(x - 7, y - 7, 14, 14, 3)
      else {
        c.moveTo(x + 8, y)
        c.arc(x, y, 8, 0, tau)
      }
    }
    c.stroke()
    c.fillStyle = bot ? silver : ice
    c.fill()
  }
  c.fillStyle = ink
  for (const dot of pins) {
    if (dot.local) continue
    const { x, y } = dot
    if (dot.finished) {
      c.fillRect(x - 6, y - 6, 6, 6)
      c.fillRect(x, y, 6, 6)
    } else if (dot.lapped) c.fillRect(x - 4, y - 4, 8, 8)
  }
  c.translate(here.x, here.y)
  c.rotate(angle)
  c.beginPath()
  c.moveTo(19, 0)
  c.lineTo(-14, -14)
  c.lineTo(-8, 0)
  c.lineTo(-14, 14)
  c.closePath()
  c.strokeStyle = yellow + '80'
  c.lineWidth = 15
  c.stroke()
  c.strokeStyle = ink
  c.lineWidth = 7
  c.stroke()
  c.fillStyle = yellow
  c.fill()
  c.restore()
}
