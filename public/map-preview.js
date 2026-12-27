import { instance } from './instance.js'
import { routes } from './catalog.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { circuits, curve, makeTrack, mod } from './track.js'
import { sectionAt, sectionsOnLap, tau } from './math.js'
import { calmForecast, weatherTypes } from './weather.js'
import { channel, express, paths, scenic } from './branches.js'
import { gapTone, passages, routeChoices, routeColor, routeTone, tones, weatherTone } from './route-map.js'

export function landmarkCanvas(id) {
  const name = routes[id]?.world
  return name ? `<canvas width="1" height="1" aria-hidden="true" data-landmark="${name}"></canvas>` : ''
}

export const chartWidth = 440, chartHeight = 220
// Include the rotating driver's arrow and its halo when fitting the roads.
const inset = 28
const fitChart = (width, height) =>
  Math.min((chartWidth - 2 * inset) / width, (chartHeight - 2 * inset) / height)
// The setup draft owns its preview cache. The race and both split-screen
// seats share diagrams on the live track, independently of menu previews.
const previews = Symbol('map previews')
const diagrams = Symbol('lap diagrams')
const initialPreview = () => ({ cache: new Map(), serial: 0 })
const initialDiagrams = () => []

// The camera follows local curvature, so there's no global x/z loop to
// photograph. Integrate the same signed bends into a lap diagram. Put one
// full revolution on the dominant turns and spread closure drift by distance.
function diagram(track, lap, forks, voyages) {
  const { length } = track
  const origin = lap * length
  const n = 160
  const spacing = length / n
  const arcs = new Float32Array(n)
  for (let d = 0; d < length; d++) arcs[Math.floor((d * n) / length)] += curve(track, origin + d)
  // Keep the road straight under each pair of arms. Reserve enough
  // room for both 11-unit strokes at the widest point of every split.
  const spans = []
  for (const fork of forks) {
    const { start, end } = fork
    const entries = {}
    for (const arm of paths(fork)) entries[arm] = channel(fork, start, arm).center
    const offset = (d, arm) => channel(fork, d, arm).center - entries[arm]
    const middle = (start + end) / 2
    const width = Math.abs(offset(middle, express) - offset(middle, scenic))
    const span = { start, end, offset, width, arms: paths(fork) }
    for (let i = Math.floor((start - origin) / spacing); i * spacing < end - origin; i++) spans[i] = span
  }
  let left = 0,
    right = 0
  for (let i = 0; i < n; i++) {
    if (spans[i]) arcs[i] = 0
    const b = arcs[i]
    if (b > 0) right += b
    else left -= b
  }
  // The finish flag and passage icons have fixed sizes. Give each
  // approach enough room even when a long lap finishes with a dive.
  const reserve = new Float32Array(n)
  for (const { start, end } of voyages) {
    const middle = (start + end) / 2 - origin
    const from = Math.floor((start - origin) / spacing)
    const to = Math.ceil((end - origin) / spacing)
    reserve.fill((spacing * 46) / (end - start), from, to)
    if (middle < 500) reserve.fill((spacing * 78) / middle, 0, Math.ceil(middle / spacing))
    if (length - middle < 500) reserve.fill((spacing * 78) / (length - middle), Math.floor(middle / spacing))
  }
  const sign = right >= left ? 1 : -1
  const loop = (gain, tilt) => {
    const main = (tau + Math.min(left, right) * gain) / Math.max(left, right)
    let x = 0,
      y = 0,
      a = 0
    const points = Array.from(arcs, (b) => {
      const step = b * (b * sign > 0 ? main : gain)
      const point = { x, y }
      x += Math.cos(a + step / 2)
      y += Math.sin(a + step / 2)
      a += step
      return point
    })
    // Put the long axis across the screen, with the grid on the near side.
    let sx = 0,
      sy = 0,
      xx = 0,
      yy = 0,
      xy = 0
    for (let i = 0; i < n; i++) {
      const p = points[i]
      p.x -= (x * i) / n
      p.y -= (y * i) / n
      sx += p.x
      sy += p.y
      xx += p.x * p.x
      yy += p.y * p.y
      xy += p.x * p.y
    }
    const angle = tilt + 0.5 * Math.atan2(2 * (xy - (sx * sy) / n), xx - yy - (sx * sx - sy * sy) / n)
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    const u = points.map((p) => p.x * cos + p.y * sin)
    const v = points.map((p) => p.y * cos - p.x * sin)
    const top = Math.min(...v),
      bottom = Math.max(...v)
    const facing = v[0] > (top + bottom) / 2 ? 1 : -1
    const scaleX = (facing * 382) / (Math.max(...u) - Math.min(...u))
    // Each additional split can grow beyond the original top or bottom.
    const scaleY = (facing * (158 - 13 * (forks.length - 1))) / (bottom - top)
    for (let i = 0; i < n; i++) {
      points[i].x = u[i] * scaleX
      points[i].y = v[i] * scaleY
    }
    // A long lap can shrink the detour to the width of one stroke.
    // Enlarge both axes of each fork together, distributing the closure
    // drift over ordinary road in proportion to its projected length.
    let dx = 0,
      dy = 0,
      road = 0
    for (let i = 0; i < n; i++) {
      const p = points[i],
        q = points[(i + 1) % n]
      const vx = q.x - p.x,
        vy = q.y - p.y
      const span = spans[i]
      const size = Math.hypot(vx, vy)
      const minimum = span ? (34 * spacing) / span.width : reserve[i]
      const grow = Math.max(1, minimum / size)
      p.dx = vx * grow
      p.dy = vy * grow
      p.weight = span ? 0 : size
      road += p.weight
      dx += vx * (grow - 1)
      dy += vy * (grow - 1)
    }
    x = 0
    y = 0
    for (let i = 0; i < n; i++) {
      const p = points[i]
      p.x = x
      p.y = y
      x += p.dx - (dx * p.weight) / road
      y += p.dy - (dy * p.weight) / road
    }
    return points
  }

  // Inspect both arms and all passage badges at the scale of the
  // finished chart. Keep the strongest bends which still leave space
  // for the grid flag, marker outlines and distinct roads.
  const probes = []
  for (let i = 0; i < n; i += 2) {
    const span = spans[i]
    if (span) {
      for (const arm of span.arms) probes.push({ i, span, offset: span.offset(origin + i * spacing, arm) })
    } else probes.push({ i })
  }
  const badges = [0, ...voyages.map(({ start, end }) => Math.round(((start + end) / 2 - origin) / spacing))]
  const score = (points) => {
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity
    let width = Infinity
    for (const p of probes) {
      const { i, span, offset } = p
      const q = points[i]
      const scale = span ? offset / spacing : 0
      p.x = q.x - q.dy * scale
      p.y = q.y + q.dx * scale
      if (span) width = Math.min(width, (span.width * Math.hypot(q.dx, q.dy)) / spacing)
      left = Math.min(left, p.x)
      top = Math.min(top, p.y)
      right = Math.max(right, p.x)
      bottom = Math.max(bottom, p.y)
    }
    const fit = fitChart(right - left, bottom - top)
    // Score all distances in units of the minimum desired clearance.
    let gap = width / 25
    for (const i of badges) {
      for (const j of badges) {
        if (i <= j) continue
        gap = Math.min(gap, Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) / 49)
      }
    }
    let limit = Infinity
    for (let i = 0; i < probes.length; i++) {
      const p = probes[i]
      for (let j = i + 1; j < probes.length; j++) {
        const q = probes[j]
        if (q.i - p.i < 16 || q.i - p.i > n - 16) continue
        const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
        if (d < limit) limit = d
      }
    }
    return fit * Math.min(gap, Math.sqrt(limit) / 30)
  }
  // Try a different orientation only if relaxing the bends along the
  // principal axis still leaves two roads or symbols too close together.
  let points,
    best = -1
  for (const tilt of [0, 0.57, -0.57]) {
    for (let gain = 14; gain >= 0; gain -= 2) {
      const candidate = loop(gain / Math.min(length, 1850), tilt)
      const quality = score(candidate)
      if (quality > best) {
        best = quality
        points = candidate
      }
      if (best >= 1) break
    }
    if (best >= 1) break
  }
  return (d, route, p) => {
    const u = ((d - origin) * n) / length,
      i = Math.floor(u),
      t = u - i
    const a = points[(i + n) % n],
      b = points[(i + 1 + n) % n]
    let x = a.x + (b.x - a.x) * t
    let y = a.y + (b.y - a.y) * t
    const span = spans[i]
    if (span && route && d > span.start && d < span.end) {
      const shift = span.offset(d, route) / spacing
      x -= a.dy * shift
      y += a.dx * shift
    }
    if (!p) return [x, y]
    p[0] = x
    p[1] = y
    return p
  }
}

function lapPlan(track, lap, voyages) {
  const { length } = track
  const origin = lap * length
  const forks = sectionsOnLap(track.forks, length, lap)
  const [front] = sectionsOnLap(track.weather, length, lap)
  const point = diagram(track, lap, forks, voyages)
  const locate = (d, route, out) => {
    const p = point(d, route === scenic ? scenic : express, out)
    const voyage = sectionAt(track.voyages, length, d)
    if (voyage && d > voyage.start && d < voyage.end) {
      const { center, k } = channel(voyage, d, voyage.kind)
      const [x, y] = p
      const [x0, y0] = point(d - 62, 0, p),
        [x1, y1] = point(d + 62, 0, p)
      const dx = x1 - x0,
        dy = y1 - y0
      const offset = (center * k * 0.64) / Math.hypot(dx, dy)
      p[0] = x - dy * offset
      p[1] = y + dx * offset
    }
    return p
  }
  const trace = (start, end, route) => {
    const n = Math.ceil((end - start) / 8)
    const coords = []
    for (let i = 0; i <= n; i++) coords.push(locate(start + ((end - start) * i) / n, route))
    return coords
  }
  const loop = trace(origin, origin + length)
  const detours = forks.map(({ start, end }) => trace(start, end, scenic))
  const extent = loop.concat(...detours)
  // Fit all arms together at a single scale. Stretching them to fill
  // the box independently in x and y would shorten an outside detour.
  const u = extent.map(([x]) => x),
    v = extent.map(([, y]) => y)
  const left = Math.min(...u),
    right = Math.max(...u),
    top = Math.min(...v),
    bottom = Math.max(...v)
  const scale = fitChart(right - left, bottom - top)
  const x = (value) => chartWidth / 2 + (value - (left + right) / 2) * scale
  const y = (value) => chartHeight / 2 + (value - (top + bottom) / 2) * scale
  const position = ([u, v]) => x(u).toFixed(1) + ',' + y(v).toFixed(1)
  const path = (points) => 'M' + points.map(position).join(' ')
  const angle = Math.atan2(y(loop[1][1]) - y(loop[0][1]), x(loop[1][0]) - x(loop[0][0]))
  const mark = ({ start, end }, tone) => ({
    path: path(trace(start, end)), tone, color: tones[tone][1],
  })
  const via = voyages.map((voyage) => {
    const passage = passages[voyage.kind]
    const [u, v] = locate((voyage.start + voyage.end) / 2)
    return {
      ...mark(voyage, routeTone(voyage.kind)),
      get name() { return passage.names[track.circuit] },
      get label() { return passage.label },
      icon: passage.icon,
      center: [x(u), y(v)],
    }
  })
  const splits = forks.map((fork) => {
    const d = (fork.start + fork.end) / 2
    const [x0, y0] = locate(d),
      [x1, y1] = locate(d, scenic)
    return {
      ...mark(fork, routeTone(express)),
      get choices() { return routeChoices(fork) },
      center: [x((x0 + x1) / 2), y((y0 + y1) / 2)],
    }
  })
  const jumps = sectionsOnLap(track.gaps, length, lap).map((gap) => mark(gap, gapTone))
  const tunnels = sectionsOnLap(track.tunnels, length, lap)
  return {
    // Project global race distances onto this lap's layout. A rival a
    // lap behind keeps their relative position when the route changes.
    // The live radar reuses one pair for every marker and both heading samples.
    point(d, route, out) {
      const p = locate(origin + mod(d, length), route, out)
      p[0] = x(p[0])
      p[1] = y(p[1])
      return p
    },
    laps: track.bend.length / length,
    get title() { return tr(words.mapTrackLap, circuits[track.circuit], lap + 1) },
    weather: front ? { ...mark(front, weatherTone), get label() { return weatherTypes[front.type].title } } : undefined,
    lane: path(loop) + 'Z',
    detour: detours.map(path).join(''),
    splits,
    passages: via,
    jumps,
    marks: [...splits, ...via, ...jumps],
    start: position(loop[0]),
    angle: Math.round((angle * 180) / Math.PI),
    tunnelCount: tunnels.length,
    tunnel: tunnels.map(({ start, end }) => path(trace(start, end))).join(''),
  }
}

// The gallery and race radar share one projection, in a 440×220 view box.
// Build its paths once per active lap, even with split-screen cameras.
export function lapDiagram(track, lap = 0) {
  const plans = instance(track, diagrams, initialDiagrams)
  // Practice can switch passage on the fly. The numbered race laps
  // otherwise keep exactly the same indexed sections for every seat.
  const cached = plans[lap]
  if (!cached || cached.source !== track.voyages ||
      cached.voyages.some((v, i) => track.voyages[cached.first + i] !== v)) {
    const voyages = sectionsOnLap(track.voyages, track.length, lap)
    const first = track.voyages?.indexOf(voyages[0])
    plans[lap] = { source: track.voyages, first, voyages, plan: lapPlan(track, lap, voyages) }
  }
  return plans[lap].plan
}

// Save only the route data. Generate the more expensive SVG paths on
// demand, so thumbnails and cup stops pay only for their opening lap.
function preview(id, seed = 145, options = {}, lap = 0) {
  if (!circuits[id]) return null
  const { cache } = instance(options, previews, initialPreview)
  const { laps = 3, power = 0, route, direction, weather: frequency, boxes } = options
  const key = [id, route === 'fixed' ? route : seed, laps, power, direction, frequency, boxes === 'off'].join('/')
  if (!cache.has(key)) {
    if (cache.size >= circuits.length * 2) cache.delete(cache.keys().next().value)
    const { length, bend, forks, voyages, weather, gaps, tunnels } = makeTrack(seed, id, laps, power, options)
    cache.set(key, { circuit: id, length, bend, forks, voyages, weather, gaps, tunnels })
  }
  return lapDiagram(cache.get(key), lap)
}

const svg = (name, art) =>
  `<svg class="course-chart" viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="${name}" fill="none" stroke-linecap="round" stroke-linejoin="round">${art}</svg>`
const surprise = () => svg(
  tr(words.mysteryTrack),
  `<g stroke="#061638" stroke-width="14" transform="translate(220 110) rotate(10)">
  <rect x="-72" y="-72" width="144" height="144" rx="43" fill="#ffd22e" />
  <path d="M-31-23C-31-60 32-60 32-23S0-5 0 16M0 44v1" stroke-width="23"/>
  </g>`
)

function chart(plan, options) {
  if (!plan) return surprise()
  const { title, lane, detour, marks, splits, start, angle, tunnel, weather } = plan
  const features = splits.map(({ choices }, i) => {
    const routes = choices.map(
      ({ label, distance, detail, short }) =>
        short ? [label, distance, detail].join(', ') : tr(words.mapRouteWithStar, label, distance, detail)
    )
    return tr(words.mapForkChoices, i + 1, routes.join(' · '))
  })
  for (const { name, label } of plan.passages) features.push(label + ' · ' + name)
  if (plan.jumps.length) features.push(jumpLabel(plan))
  if (tunnel) features.push(plan.tunnelCount === 1 ? tr(words.mapTunnel) : tr(words.mapTunnelCount, plan.tunnelCount))
  const badges = plan.passages.map(({ center, color, icon }) => `
    <g transform="translate(${center})">
      <circle r="16" fill="#102b61" stroke="${color}" stroke-width="3"/>
      <path d="${icon}" transform="scale(.55)" fill="white"/>
    </g>`)
  if (splits.length > 1) {
    for (const [i, { center }] of splits.entries()) badges.push(`
      <text transform="translate(${center})" text-anchor="middle" y="6" fill="white"
        stroke="#041533" stroke-width="6" paint-order="stroke" font-size="18" font-family="Outfit" font-weight="900">${i + 1}</text>`)
  }
  const ref = 'lap' + ++instance(options, previews, initialPreview).serial
  const gate = `<g transform="translate(${start}) rotate(${angle})">
    <path d="M-13-13H4L18 0 4 13H-13Z" fill="#ffd62b" stroke="#041738" stroke-width="4"/>
    <path fill="white" d="M-11-9H7V9H-11Z"/>
    <path fill="#041738" d="M-11-9h6v6h-6zm12 0h6v6H1zM-5-3h6v6h-6zM-11 3h6v6h-6zM1 3h6v6H1z"/>
  </g>`
  return svg(
    `${title} · ${weather?.label ?? calmForecast.title} · ${features.join(' · ')}`,
    `
    <defs><path id="${ref}" d="${lane}" pathLength="1000"/>
      <path id="${ref}s" d="${detour}"/>
      <g id="${ref}r"><use href="#${ref}"/><use href="#${ref}s"/></g>
    </defs>
    <use href="#${ref}r" stroke="#041533" stroke-width="19" y="2"/>
    <use href="#${ref}r" stroke="${tones[0][0]}" stroke-width="12" y="3"/>
    <use href="#${ref}" stroke="${tones[0][1]}" stroke-width="10"/>
    <use href="#${ref}s" stroke="${routeColor(scenic)}" stroke-width="10"/>
    ${weather ? `<path d="${weather.path}" stroke="${weather.color}" stroke-width="11"/>` : ''}
    ${marks.map(({ path, color }) => `<path d="${path}" stroke="${color}" stroke-width="11"/>`).join('')}
    ${tunnel ? `<path d="${tunnel}" stroke="#264475" stroke-width="9" stroke-linecap="butt" stroke-dasharray="4 4"/>` : ''}
    ${badges.join('')}
    ${gate}
    <g class="lap-marker" stroke-dasharray="1 999">
      <use href="#${ref}" stroke="#0c2557" stroke-width="19"/>
      <use href="#${ref}" stroke="#ff4861" stroke-width="12"/>
    </g>`
  )
}

export { preview as prepareMap }
export function routeMap(id, seed, options = {}) {
  return chart(preview(id, seed, options), options)
}

function legend({ label, name, color, icon } = { label: calmForecast.title, color: tones[0][1] }) {
  const symbol = icon ? `<svg aria-hidden="true" viewBox="-21 -21 42 42"><path fill="${color}" d="${icon}"/></svg>` : ''
  return `<span style="--mark:${color}">${symbol}${label}${name ? '<i> · ' + name + '</i>' : ''}</span>`
}

function direction({ title, marker, distance, detail, color, short }) {
  const name = `<em>${title}${short ? ' ' + marker : ''}</em>`
  return `<div class="lap-direction" style="--mark:${color}"><b>${name}${short ? '' : ' ' + marker} ${distance}</b><small>${detail}</small></div>`
}

const jumpLabel = ({ jumps }) => (jumps.length === 1 ? tr(words.mapJump) : tr(words.mapJumpCount, jumps.length))

function drawing(plan, options) {
  const features = plan.passages.map(legend)
  if (plan.jumps.length) features.push(legend({ color: tones[gapTone][1], label: jumpLabel(plan) }))
  const key = '<div class="lap-features">' + features.join('') + '</div>'
  const multi = plan.splits.length > 1
  const rows = plan.splits.map(({ choices: [left, right] }, i) => `
    <div class="lap-fork">
      ${direction(left)}
      ${multi ? '<strong>' + (i + 1) + '</strong>' : key}
      ${direction(right)}
    </div>`)
  return chart(plan, options) + `<div class="lap-key${multi ? ' multi' : ''}">${rows.join('')}${multi ? key : ''}</div>`
}

export function courseMapDetails(id, seed, options = {}) {
  const plan = preview(id, seed, options)
  if (!plan) return `<div class="lap-preview">${surprise()}</div>`
  const { laps } = plan
  const tabs = laps === 1 ? '' : Array.from({ length: laps }, (_, i) =>
    `<button type="button" data-go="forecast-${i}" aria-pressed="${i === 0}" aria-label="${tr(words.mapLapNumber, i + 1)}">${i + 1}</button>`
  ).join('')
  return `<div class="lap-preview" aria-live="off">
    <div class="lap-plan">${drawing(plan, options)}</div>
    <div class="lap-strip" role="group" aria-label="${tr(words.mapLapPreview)}">
      <b>${tabs ? tr(words.mapLap) : tr(words.mapLapNumber, 1)}</b>${tabs}
      <div class="forecast">${legend(plan.weather)}</div>
    </div>
  </div>`
}

// Advance after each lap until the player selects one manually.
export function bindCourseMap(stage, id, seed, options) {
  const document = stage.ownerDocument
  const view = stage.querySelector('.lap-preview')
  const tabs = view.querySelectorAll('button')
  if (!tabs.length) return
  let index = 0
  function select(lap) {
    if (index === lap) return
    const plan = preview(id, seed, options, lap)
    tabs[index].setAttribute('aria-pressed', 'false')
    tabs[lap].setAttribute('aria-pressed', 'true')
    view.querySelector('.lap-plan').innerHTML = drawing(plan, options)
    view.querySelector('.forecast').innerHTML = legend(plan.weather)
    index = lap
  }
  tabs.forEach((tab, i) => {
    tab.onfocus = tab.onclick = () => {
      view.onanimationiteration = null
      select(i)
    }
  })
  view.onanimationiteration = (event) => {
    if (!document.hidden && event.target.matches('.lap-marker')) select((index + 1) % tabs.length)
  }
}
