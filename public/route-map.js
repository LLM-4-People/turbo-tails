import { instance, instanceBy } from './instance.js'
import * as words from './dictionary.js'
import { labels, language, tr } from './i18n.js'
import { clamp, curve } from './track.js'
import { sectionAt, sectionsOnLap, sides } from './math.js'
import { elevation } from './exposure.js'
import { express, scenic, sky, water, glacier, channel, paths as branches, routeLength, cutBridge, cutRamp, scenicPads } from './branches.js'

export const span = 438
export const tones = [
  ['#526cae', '#eef5ff'],
  ['#ff8327', '#ffda2a'],
  ['#0081cf', '#58f6ff'],
  ['#9655e3', '#d8abff'],
  ['#537cf9', '#b6ddff'],
  ['#0ba483', '#5dffcf'],
  ['#dd3b23', '#ff9b70'],
  ['#ab297c', '#ff97da'],
]
const index = { [express]: 1, [scenic]: 2, [sky]: 4, [water]: 5, [glacier]: 7 }
export const weatherTone = 3, gapTone = 6
export const routeTone = (route) => index[route] ?? 0
export const routeColor = (route) => tones[routeTone(route)][1]
const profiles = Symbol('flyover profiles')
const signs = Symbol('fork signs')
const symbols = Symbol('map symbols')
const initialProfiles = () => []
const initialSymbols = () => new Map()

// One silhouette and name per passage for the SVG gallery, both canvas
// maps and the driver's sign. Location names follow the circuit catalog.
export const passages = {
  [sky]: {
    get label() { return tr(words.takeoff) },
    icon: 'M-21-13L-4-7L0 0L4-7L21-13L15-2L5 1L12 1L7 7L3 7L0 13L-3 7H-7L-12 1H-5L-15-2Z',
    names: labels([
      words.mapTradeWinds, words.mapThermals, words.mapExpressLane, words.mapAurora, words.mapPlume, words.mapCanopy,
      words.mapMainsail, words.mapMirage, words.mapViaduct, words.mapSpires, words.mapCumulus, words.mapFireflies,
    ]),
  },
  [water]: {
    get label() { return tr(words.dive) },
    icon: 'M-19 7C-11 7-13-14 4-14Q14-14 17-3Q12-9 7-5C0 2 11 9 20 6Q8 17-5 9Q-13 14-19 7ZM-2-7Q-9-2-8 4Q-3-1-2-7Z',
    names: labels([
      words.mapReef, words.mapRapids, words.mapCanal, words.mapFjord, words.mapSprings, words.mapTorrent,
      words.mapBarrierReef, words.mapOasis, words.mapCanalLock, words.mapCaves, words.mapFoam, words.mapPond,
    ]),
  },
  [glacier]: {
    get label() { return tr(words.mapGlacier) },
    icon: 'M-2-4V-9L-6-13-5-16-2-14V-20H2V-14L5-16 6-13 2-9V-4L7-7 8-12 12-13 11-9 16-12 19-8 13-5 17-3 14-1 9-2 5 0 9 2 14 1 17 3 13 5 19 8 16 12 11 9 12 13 8 12 7 7 2 4V9L6 13 5 16 2 14V20H-2V14L-5 16-6 13-2 9V4L-7 7-8 12-12 13-11 9-16 12-19 8-13 5-17 3-14 1-9 2-5 0-9-2-14-1-17-3-13-5-19-8-16-12-11-9-12-13-8-12-7-7Z',
    names: labels([
      words.mapIcebergs, words.mapWhitePass, words.mapIceRink, words.iceFloes, words.mapSummit, words.mapFirTrees,
      words.mapCrystals, words.mapFrostedDune, words.mapFrozenPier, words.mapPinnacles, words.mapBlueSteel, words.mapClearing,
    ]),
  },
}

export function fillSymbol(c, d, color) {
  const document = c.canvas.ownerDocument
  const paths = instance(document, symbols, initialSymbols)
  if (!paths.has(d)) paths.set(d, new document.defaultView.Path2D(d))
  c.fillStyle = color
  c.fill(paths.get(d))
}

// All segments sharing a tone can be stroked in one pass. Never join
// distant sections with a line across the rest of the course.
export function addSection(paths, tone, path) {
  if (paths[tone]) paths[tone].addPath(path)
  else paths[tone] = path
}

// Left to right in the driver's view. Measure each road once per fork,
// including its climbs, and reuse the same cues in all three previews.
export function routeChoices(fork) {
  return instanceBy(fork, signs, language(), measureChoices)
}

function measureChoices(fork) {
  const [risk, brief] = cutBridge(fork)
    ? [tr(words.mapDropWarning), tr(words.mapRavine)]
    : cutRamp(fork)
      ? [tr(words.mapSlalomJump), tr(words.mapRamp)]
      : [tr(words.mapTightSlalom), tr(words.slalom)]
  return sides.map((side) => {
    const short = side === fork.side
    const route = short ? express : scenic
    const title = short ? tr(words.shortcut) : tr(words.mapDetour)
    const marker = short ? '·' : '★'
    const distance = tr(words.meters, Math.round(routeLength(fork, route)))
    return {
      side,
      short,
      color: routeColor(route),
      title,
      label: side < 0 ? tr(words.mapLeftRoute, title) : tr(words.mapRightRoute, title),
      marker,
      distance,
      detail: short ? risk : fork.noBoxes ? tr(words.mapBoostCount, scenicPads) : tr(words.mapBoxesAndBoosts, scenicPads),
      brief: distance + ' · ' + (short ? brief : fork.noBoxes ? tr(words.mapBoostMarker, marker) : tr(words.mapItemMarker, marker)),
    }
  })
}

// The camera follows local bends. A relief strip preserves race distance
// for the flyover cursor and every driver's position, even on a shortcut.
export function profile(track, document, lap = 0) {
  const maps = instance(track, profiles, initialProfiles)
  if (maps[lap]) return maps[lap]
  const { Path2D } = document.defaultView
  const { length } = track
  const origin = length * lap,
    finish = origin + length
  const forks = sectionsOnLap(track.forks, length, lap),
    voyages = sectionsOnLap(track.voyages, length, lap),
    gaps = sectionsOnLap(track.gaps, length, lap)
  const x = (d) => span * clamp((d - origin) / length, 0, 1)
  // Keep a readable separation between the two decks when three splits
  // have to fit in the same width as a short course with a single fork.
  const lateral = span / Math.min(2100, length)
  // Sample a fixed width on the strip. At 5 km the original 50 m window
  // was narrower than a stroke, so close switchbacks filled in the map.
  const unit = length / span
  const spread = Math.max(13, 4.5 * unit)
  const gain = Math.min(1, Math.sqrt(5 / unit))
  const relief = (d) => {
    const bend = curve(track, d - 2 * spread) + curve(track, d + 2 * spread)
      + 2 * (curve(track, d - spread) + curve(track, d + spread)) + 3 * curve(track, d)
    return gain * (-1.71 * bend - elevation(track, d) * 1.12)
  }
  const y = (d, route = 0) => {
    d = clamp(d, origin, finish)
    const a = Math.floor(d)
    let value = relief(a) * (1 + a - d) + relief(a + 1) * (d - a)
    const fork = sectionAt(track.forks, length, d)
    const voyage = !fork && sectionAt(track.voyages, length, d)
    const gap = !fork && !voyage && sectionAt(track.gaps, length, d)
    if (fork && d > fork.start && d < fork.end) {
      const arm = route === scenic ? scenic : express
      const { center, k, y: h } = channel(fork, d, arm)
      // Keep both arms legible through close bends even at phone size.
      const offset = Math.abs(center) * k * lateral
      value += (arm === express ? -14 * k - offset : 5 * k + offset) - h * 0.6
    } else if (voyage && d > voyage.start && d < voyage.end) {
      const { k, y: h } = channel(voyage, d, voyage.kind)
      value += (voyage.kind === sky ? -15 : voyage.kind === water ? 11 : 0) * k - h
    } else if (gap && d > gap.start && d < gap.end) {
      value -= 9 * Math.sin((Math.PI * (d - gap.start)) / (gap.end - gap.start))
    }
    return clamp(value, -80, 34)
  }
  function section(start, end, route) {
    const path = new Path2D()
    const n = Math.max(1, Math.ceil((end - start) / Math.max(5, unit)))
    for (let i = 0; i <= n; i++) {
      const d = start + ((end - start) * i) / n
      path.lineTo(x(d), y(d, route))
    }
    return path
  }
  const paths = []
  let cursor = origin
  for (const fork of forks) {
    addSection(paths, 0, section(cursor, fork.start))
    for (const arm of branches(fork)) addSection(paths, index[arm], section(fork.start, fork.end, arm))
    cursor = fork.end
  }
  addSection(paths, 0, section(cursor, finish))
  for (const { start, end } of sectionsOnLap(track.weather, length, lap))
    addSection(paths, weatherTone, section(start, end))
  for (const { start, end, kind } of voyages) addSection(paths, index[kind], section(start, end))
  for (const { start, end } of gaps) addSection(paths, gapTone, section(start, end))
  for (const tunnel of sectionsOnLap(track.tunnels, length, lap)) {
    // Transverse marks let the weather color run through a tunnel.
    const gates = new Path2D()
    for (const d of [tunnel.start, tunnel.end]) {
      const slope = (y(d + 5) - y(d - 5)) / (x(d + 5) - x(d - 5))
      const dy = 6 / Math.hypot(1, slope)
      gates.moveTo(x(d) - dy * slope, y(d) + dy)
      gates.lineTo(x(d) + dy * slope, y(d) - dy)
    }
    addSection(paths, 'gates', gates)
  }
  maps[lap] = { x, y, paths, forks, voyages, gaps, weight: Math.max(0.78, gain) }
  return maps[lap]
}

const order = [0, weatherTone, index[scenic], index[express], index[sky], index[water], index[glacier], gapTone]
export function paintProfile(c, paths, ink = '#06112e', weight = 1) {
  c.save()
  c.lineCap = c.lineJoin = 'round'
  const layer = (width, offset, index, color) => {
    c.lineWidth = width * weight
    offset *= weight
    c.translate(0, offset)
    for (const i of order)
      if (paths[i]) {
        c.strokeStyle = color ?? tones[i][index]
        c.stroke(paths[i])
      }
    c.translate(0, -offset)
  }
  layer(17, 4, null, ink)
  layer(12, 4, 0)
  layer(11, 0, 1)
  layer(2, -3, null, '#ffffffa6')
  if (paths.gates) {
    c.lineWidth = 8 * weight
    c.strokeStyle = '#eef5ff'
    c.stroke(paths.gates)
    c.lineWidth = 5 * weight
    c.strokeStyle = ink
    c.stroke(paths.gates)
  }
  c.restore()
}
