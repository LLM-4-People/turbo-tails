import { circuits } from './track.js'
import { gridApproach } from './environment.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { touchKeys } from './controls.js'
import { courseDistance } from './playlist.js'
import { clamp, smooth, tau } from './math.js'
import { express, scenic, sky, skyLift, glacier } from './branches.js'
import { frozenLane } from './glacier.js'
import { fillSymbol, gapTone, passages, profile, paintProfile, routeChoices, routeColor, span, tones, weatherTone } from './route-map.js'
import { calmForecast, weatherTypes } from './weather.js'
import { raceBriefing } from './briefing.js'

// The three camera moves occupy one phrase each in the opening fanfare.
// Visit the first road split and full-width transformation in race order.
export function shot(w, f, seat = 0, splitView = false) {
  const { track } = w
  const fork = track.forks[0],
    voyage = track.voyages[0]
  const split = Number(fork.start > voyage.start)
  const beat = f * 3
  const cut = Math.min(2, Math.floor(beat))
  const t = beat - cut,
    k = smooth(t)
  if (cut === 2) {
    const p = w.players[seat]
    // Open the final shot in the actual race layout. In split screen
    // the two cranes approach along opposite edges of the starting grid.
    const side = splitView ? Math.sign(p.x) : track.direction
    const orbit = side * Math.sin(Math.PI * k)
    return {
      grid: true,
      seat,
      land: k,
      d: p.d - (1 - t) ** 2 * (p.d + gridApproach),
      x: p.x + (side * 0.74 - p.x) * (1 - k) - orbit * 0.19,
      eye: 13.4,
      horizon: 63 + 186 * k,
    }
  }
  if (cut === split) {
    // Clear the entrance gantry before descending from the centre of
    // the split. Vary which arm we follow with the seeded road shape.
    const short = fork.shape === 1
    const side = short ? fork.side : -fork.side
    return {
      d: fork.start + 12 + 112 * t,
      route: short ? express : scenic,
      x: side * (-0.88 + 1.07 * k),
      eye: 10.4 - 5.9 * k,
      horizon: 116 + 128 * k,
    }
  }
  const air = voyage.kind === sky
  const lead = air ? 33 : 38
  // The shot always lasts one beat, even on the longest passages.
  const travel = Math.min(210, (voyage.end - voyage.start) * 0.66 - lead)
  const d = voyage.start + lead + travel * t
  if (voyage.kind === glacier) {
    // Cross from the packed shoulder to the polished line as the camera
    // drops under the arches. Follow the actual slalom on every course.
    const { center, radius } = frozenLane(voyage, d)
    return {
      d,
      route: glacier,
      x: center + voyage.side * (radius + 0.13) * (1 - k),
      eye: 6.1 - 3.28 * k,
      horizon: 150 + 112 * k,
    }
  }
  return {
    d,
    route: voyage.kind,
    x: voyage.side * (0.38 - 0.71 * k),
    eye: air ? skyLift(voyage, d) + 5.1 + 0.8 * k : 3.2 - 0.8 * k,
    horizon: air ? 165 - 25 * k : 246 + 41 * k,
  }
}

const ink = '#06112e',
  sun = routeColor(express),
  foam = routeColor(scenic),
  violet = tones[weatherTone][1]

function flag(c) {
  c.save()
  c.transform(1, 0, -0.23, 1, 5, 0)
  for (let row = 0; row < 3; row++)
    for (let col = row % 2; col < 6; col += 2) c.fillRect(col * 7, row * 7, 7, 7)
  c.restore()
}

function strip(c, track, map, d, route, f) {
  const sy = 0.82
  c.save()
  c.scale(1, sy)
  paintProfile(c, map.paths, ink, map.weight)
  c.restore()
  // Show only the first lap, even if it contains several slaloms.
  c.save()
  const radius = clamp(span * 21 / track.length, 2.3, 5)
  c.lineWidth = 0.66 * radius
  for (const ring of track.rings) {
    if (ring.d >= track.length) break
    const x = map.x(ring.d),
      y = map.y(ring.d) * sy
    c.beginPath()
    c.arc(x, y, radius, 0, tau)
    c.fillStyle = ink
    c.fill()
    c.strokeStyle = sun
    c.stroke()
  }
  c.fillStyle = 'white'
  c.fillRect(span - 2, -38, 4, 38)
  c.translate(span, -39)
  c.scale(0.76, 0.76)
  flag(c)
  c.restore()
  const x = map.x(d),
    y = map.y(d, route) * sy
  c.save()
  c.translate(x, y)
  const hue = route ? routeColor(route) : sun
  const r = 24 + 3 * Math.sin(f * 37)
  const gleam = c.createRadialGradient(0, 0, 0, 0, 0, r)
  gleam.addColorStop(0.1, '#fff')
  gleam.addColorStop(1, hue + '00')
  c.fillStyle = gleam
  c.fillRect(-r, -r, 2 * r, 2 * r)
  for (const [size, color] of [
    [11, ink],
    [8, hue],
    [4, 'white'],
  ]) {
    c.beginPath()
    c.arc(0, 0, size, 0, tau)
    c.fillStyle = color
    c.fill()
  }
  c.restore()
}

function lanes(c, forks) {
  if (forks.length > 1) {
    c.save()
    c.fillStyle = '#d7eaff'
    c.font = '800 18px Outfit'
    c.textAlign = 'center'
    c.fillText('1/' + forks.length, span / 2, 8)
    c.restore()
  }
  for (const { side, title, marker, distance, detail, color } of routeChoices(forks[0])) {
    c.save()
    c.translate(span * 0.5 + 115 * side, 0)
    c.textAlign = 'center'
    c.fillStyle = color
    c.font = 'italic 900 22px Kanit'
    c.fillText(title + ' ' + marker + ' ' + distance, 0, -1, 190)
    c.font = '800 19px Outfit'
    c.fillStyle = 'white'
    c.fillText(detail, 0, 20, 190)
    c.translate(side * 107, 1)
    c.scale(side, 1)
    c.beginPath()
    c.moveTo(-8, -11)
    c.lineTo(8, 0)
    c.lineTo(-8, 11)
    c.closePath()
    c.fillStyle = color
    c.fill()
    c.restore()
  }
}

function key(c, laps, { voyages, gaps }) {
  const single = voyages.length === 1
  c.font = '800 20px Outfit'
  if (single) {
    c.fillStyle = 'white'
    c.fillText(laps > 1 ? tr(words.weatherFirstLap) : tr(words.track).toUpperCase(), -4, -148)
  }
  const jumps = gaps.length > 1 ? tr(words.mapJumpCount, gaps.length).toUpperCase()
    : gaps.length ? tr(words.weatherJumpLength, gaps[0].end - gaps[0].start) : ''
  c.fillStyle = tones[gapTone][1]
  c.textAlign = 'right'
  if (jumps) c.fillText(jumps, span + 4, -148)
  const width = single ? 180 : (span - c.measureText(jumps).width - 8) / voyages.length
  c.textAlign = 'center'
  if (voyages.length > 2) c.font = '800 18px Outfit'
  for (let i = 0; i < voyages.length; i++) {
    const { kind } = voyages[i]
    const { icon, label } = passages[kind]
    const name = label.toUpperCase()
    const x = single ? span / 2 : (i + 0.5) * width - 4
    const text = Math.min(width - 33, c.measureText(name).width)
    const hue = routeColor(kind)
    c.fillStyle = hue
    c.fillText(name, x + 15, -148, width - 33)
    c.save()
    c.translate(x - text / 2 - 6, -155)
    c.scale(0.58, 0.58)
    fillSymbol(c, icon, hue)
    c.restore()
  }
}

function wipe(c, width, height, t, reverse) {
  c.save()
  if (reverse) c.transform(-1, 0, 0, 1, width, 0)
  const slant = height * 0.28
  const edge = width + slant
  c.transform(1, 0, -0.28, 1, t * edge, 0)
  const color = c.createLinearGradient(0, 0, edge, 0)
  color.addColorStop(0, reverse ? '#552692' : '#064fb8')
  color.addColorStop(0.47, ink)
  color.addColorStop(1, '#092358')
  c.fillStyle = color
  c.fillRect(0, 0, edge, height)
  const size = Math.min(height / 6, edge / 5)
  for (let i = 0; i < 5; i++) {
    c.fillStyle = 'rgba(164,225,255,' + (0.18 - i * 0.04) + ')'
    for (let j = i % 2; j * size < height; j += 2)
      c.fillRect(edge - size * (i + 1), size * j, size, size)
  }
  c.fillStyle = reverse ? foam : sun
  c.fillRect(edge, 0, 18, height)
  c.fillStyle = reverse ? sun : foam
  c.fillRect(-32, 0, 25, height)
  c.fillRect(-48, 0, 7, height)
  c.restore()
}

export function flyover(c, w, width, height, f, online, touch, fly = shot(w, f), drift, brake) {
  const document = c.canvas.ownerDocument
  const { track, laps } = w
  const { circuit, length } = track
  const stacked = width < height * 1.1
  const scale = Math.min(width / (stacked ? 610 : 1140), height / (stacked ? 770 : 554))
  const W = width / scale
  const H = height / scale
  const bottom = H - (touch ? H * Math.max(0.17, 50 / document.defaultView.innerHeight + 0.09) : 45)
  const top = bottom - (stacked ? 334 : 136)
  c.save()
  c.scale(scale, scale)
  c.textAlign = 'left'
  c.textBaseline = 'alphabetic'
  let { d } = fly
  if (d < 0) d += length
  const cut = Math.round(f * 3) / 3
  const offset = (f - cut) / 0.025
  if (cut > 0 && cut < 1 && Math.abs(offset) < 1) {
    const reverse = cut > 0.5 ? track.direction > 0 : track.direction < 0
    wipe(c, W, H, offset * 1.17, reverse)
    const before = shot(w, cut - 0.025).d
    let after = shot(w, cut + 0.025).d
    if (after < 0) after += length
    d = before + (after - before) * smooth(0.5 + offset * 0.5)
  }
  c.globalAlpha = smooth(Math.min(f * 10, (0.93 - f) * 7))
  if (!c.globalAlpha) {
    c.restore()
    return
  }
  const shade = c.createLinearGradient(0, top - 118, 0, H)
  shade.addColorStop(0, ink + '00')
  shade.addColorStop(142 / (H - top + 118), ink + 'bd')
  shade.addColorStop(1, ink + 'ff')
  c.fillStyle = shade
  c.fillRect(0, top - 118, W, H - top + 118)
  const inset = 42
  // Keep the same two lines through the cuts. On narrow displays the
  // first sits below the camera and pause buttons, even in split view.
  const y = stacked ? 144 : online ? 54 : 94
  const fade = c.createLinearGradient(0, 0, 0, y + 102)
  fade.addColorStop(0, ink + 'ef')
  fade.addColorStop(0.64, ink + 'bd')
  fade.addColorStop(1, ink + '00')
  c.fillStyle = fade
  c.fillRect(0, 0, W, y + 102)
  if (!online) {
    c.font = '700 23px Outfit'
    c.fillStyle = 'white'
    c.fillText(touch ? tr(words.weatherTapToSkip, touchKeys.gas) : tr(words.weatherAccelerateToSkip), inset + 36, 52)
    c.fillStyle = sun
    c.beginPath()
    for (const x of [inset, inset + 13]) {
      c.moveTo(x, 35)
      c.lineTo(x + 13, 44)
      c.lineTo(x, 53)
    }
    c.fill()
  }
  const [hint, passage] = raceBriefing(w, drift, brake)
  const room = W - (stacked ? 2 * inset : 390)
  c.font = '800 30px Outfit'
  c.fillStyle = 'white'
  c.fillText(hint, inset, y, room)
  const { kind } = track.voyages[0]
  const hue = routeColor(kind)
  c.font = '700 27px Outfit'
  c.fillStyle = hue
  c.fillText(passage, inset + 40, y + 36, room - 40)
  c.save()
  c.translate(inset + 14, y + 26)
  c.scale(0.72, 0.72)
  fillSymbol(c, passages[kind].icon, hue)
  c.restore()
  const shift = (1 - c.globalAlpha) * 55
  c.save()
  c.translate((stacked ? (W - 536) / 2 : inset) - shift, top)
  c.fillStyle = sun
  flag(c)
  c.font = '800 23px Outfit'
  const km = courseDistance(length).toUpperCase()
  const distance = laps === 1 ? tr(words.weatherSingleLapSummary, km, laps) : tr(words.weatherMultiLapSummary, km, laps)
  const summary = w.cupLength > 1 ? tr(words.weatherCupRoundSummary, w.cupRound + 1, w.cupLength, distance) : distance
  c.fillText(summary, 59, 19, 460)
  const title = circuits[circuit].toUpperCase()
  const size = Math.min(76, Math.round(1050 / title.length))
  const baseline = 72 + size * 0.35
  c.font = 'italic 900 ' + size + 'px Kanit'
  c.fillStyle = ink + 'a0'
  c.fillText(title, -4, baseline + 4, 526)
  const enamel = c.createLinearGradient(0, 50, 0, 102)
  enamel.addColorStop(0.3, 'white')
  enamel.addColorStop(1, '#c7e7ff')
  c.fillStyle = enamel
  c.fillText(title, -4, baseline, 526)
  const { title: forecast, tip } = weatherTypes[track.weather[0]?.type] ?? calmForecast
  c.font = '800 24px Outfit'
  c.fillStyle = violet
  c.fillText(forecast, 0, 136)
  const x = c.measureText(forecast).width + 30
  c.fillText('·', x - 18, 136)
  c.fillStyle = 'white'
  c.font = '630 23px Outfit'
  c.fillText(tip, x, 136, 525 - x)
  c.restore()
  c.translate((stacked ? (W - span) / 2 : W - inset - span - 26) + shift, bottom)
  const map = profile(track, document)
  lanes(c, map.forks)
  key(c, laps, map)
  c.translate(0, -65)
  strip(c, track, map, clamp(d, 0, length), fly.route, f)
  c.restore()
}
