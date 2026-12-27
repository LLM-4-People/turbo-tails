import { clamp, sectionAt, smooth } from './math.js'
import * as words from './dictionary.js'
import { decimal, tr } from './i18n.js'
import { cruiseSpeed, forwardSpeed, hz, powerScale } from './track.js'
import { speedLimit } from './game.js'
import {
  cutEdge,
  cutEdgeDepth,
  express,
  gateSide,
  glacier,
  jet,
  jetHeight,
  jetLift,
  jetRadius,
  reformTick,
  rescueTicks,
  routeLength,
  sky,
  streamActive,
  streamGoal,
  water,
} from './branches.js'
import { frozenLane, snow } from './glacier.js'
import { touchKeys } from './controls.js'
import { frontAt, weatherTypes, sandstorm, fire } from './weather.js'
import { gapAt, requiredSpeed } from './gaps.js'
import { protectedDriver, warningAt, warningLead } from './perils.js'
import { fillSymbol as fill, passages, routeChoices, routeColor } from './route-map.js'
import { shortcutStatus } from './shortcut.js'

const rain =
  'M-11 2A7 7 0 1 1-9-12A10 10 0 0 1 10-9A6 6 0 0 1 11 2ZM-9 5H-5L-9 13H-13ZM0 5H4L0 16H-5ZM9 5H13L9 13H5Z'
const wind =
  'M-15-9H2C8-9 6-15 2-13L0-16C12-23 16-4 3-4H-15ZM-8-1H13Q16-1 15-6L19-7Q22 4 12 4H-8ZM-18 7H5C16 7 13 23 2 17L4 13Q8 14 6 12H-18Z'
const mist =
  'M-14-13H9V-8H-14ZM-18-6H2V-1H-18ZM6-6H17V-1H6ZM-12 1H12V6H-12ZM-17 8H-7V13H-17ZM-3 8H17V13H-3Z'
const shard = 'M0-18L8-6L0 17L-8-6ZM-11-4L-17-6L-14 7L-4 15ZM11-4L17-6L14 7L4 15Z'
const flame =
  'M-2-19C-2-11-8-10-10-4L-12-9Q-23 14-3 17Q-10 11 1 2Q0 10 6 9Q8 13 4 17Q18 15 13-6L9-2Q9-11-2-19Z'
const crystal =
  'M-2-7L-2-17H2V-7L8-13L12-9L6-3H17V2H6L13 9L9 13L2 6V17H-2V6L-9 13L-13 9L-6 2H-17V-3H-6L-12-9L-8-13Z'
const hazard = {
  cliff: 'M-17-14H6V-6H-6V17H-17ZM6-3H12V6H18L9 17 0 6H6Z',
  surge: passages[water].icon,
  slide: 'M-19 14L-15-3L-3-8L5 1L1 14ZM3-9L8-17L16-12L15-5L7-3ZM8 5L15 1L20 11L6 14Z',
  arc: 'M-2-17H14L4-4H15L-7 19L-3 4H-14Z',
  floe: shard,
  lava: flame,
  roots: 'M-17-15Q5-12 3 6L14-9L18-6L8 8L17 7L18 11L5 15H-5L-8 9L-18 8L-19 3H-8L-15-5L-11-7L-2 0Q-2-7-17-10ZM4-6L5-17L16-18Q17-9 4-6Z',
}
const cone = 'M-3-14H3L5-6H-5ZM-7-2H7L9 6H-9ZM-13 9H13V14H-13Z'
const glyph = [null, rain, wind, mist, crystal, shard, flame]
const ramp = 'M-19 10L2 0V14H-19ZM-17-4Q-4-16 9-11L9-16L20-7L7-2L9-7Q-4-12-15-1ZM12 8H20V14H12Z'
const chevron = 'M-10-15L-1-15L11 0L-1 15H-10L1 0Z'
const arrow =
  'M12-30H187Q192-30 196-25L213-5Q217 0 213 5L196 25Q192 30 187 30H12Q5 30 5 23V-23Q5-30 12-30Z'

function badge(c, pens, x, hue, shape) {
  const { ink, oval, gradient } = pens
  c.save()
  c.translate(x, 0)
  oval(c, ink, 0, 1, 32)
  oval(c, 'white', 0, 0, 30)
  oval(c, gradient(c, -24, 58, 'white', hue, hue, hue + 'c2'), 0, 0, 27)
  if (shape) fill(c, shape, ink)
  c.restore()
}

function directions(c, pens, fork, p, detour, compact = false) {
  const { label, gradient, ink } = pens
  // Match the actual gate, including its choice for a centred kart.
  const lane = detour ? -fork.side : gateSide(p.x, fork.side)
  for (const { side, short, color: hue, marker, distance, detail, brief } of routeChoices(fork)) {
    if (short && detour) continue
    const lit = side === lane
    const dark = short ? '#ff9621' : '#08afef'
    const face = lit ? ink : hue
    c.save()
    c.scale(side, compact ? 0.5 : 1)
    fill(c, arrow, ink)
    c.translate(0, -3)
    fill(c, arrow, lit ? 'white' : hue)
    c.translate(3, 0)
    c.scale(0.97, 0.92)
    fill(
      c,
      arrow,
      lit
        ? gradient(c, -28, 54, '#fff', hue, hue, dark)
        : gradient(c, -28, 54, '#325984', '#142d56', '#071638')
    )
    c.translate(192, 0)
    if (short) {
      c.scale(0.8, 0.8)
      c.translate(-17, 0)
      fill(c, chevron, face)
      c.translate(17, 0)
    }
    fill(c, chevron, face)
    c.restore()

    const x = side * (short ? 91 : 96)
    const width = short ? 140 : 152
    if (compact) {
      label(c, brief, x, -1, 18, face, 'center', 0, false, width)
      continue
    }
    c.save()
    c.translate(x - (short ? 45 : 55), -14)
    c.scale(0.72, 0.72)
    if (short) fill(c, cone, face)
    else if (fork.noBoxes) fill(c, chevron, face)
    else label(c, '?', 0, 2, 35, face, 'center', 0, true, 30)
    c.restore()
    label(c, distance, x + (short ? 13 : 0), -12, 27, face, 'center', 0, true, short ? 88 : 78)
    if (!short) label(c, marker, x + 55, -12, 24, face, 'center', 0, true, 22)
    label(c, detail, x, 11, 18, lit ? ink : 'white', 'center', 0, false, width)
  }
}

function meter(c, pens, title, ratio, hue, icon, angle) {
  const { plate, label, stripe, glint } = pens
  // Reserve the pointer's full rotation even while the kart is aligned.
  const start = 78, width = 104
  plate(c, -186, -24, 376, 48, hue)
  label(c, title, -48, 0, 21, 'white', 'center', 0, false, 158)
  stripe(c, start, -6, width, 12, '#061232')
  if (ratio > 0) {
    stripe(c, start, -6, width * ratio, 12, hue)
    if (ratio >= 0.9) glint(c, start + width * ratio, 0, 7)
  }
  badge(c, pens, -168, hue, icon)
  if (angle !== undefined) {
    c.save()
    c.translate(54, 0)
    c.rotate(angle)
    c.scale(0.79, 0.79)
    fill(c, chevron, hue)
    c.restore()
  }
}

// Only warn a driver on the exposed half. On the protected side the road
// stays clear for reading the cones, the pad and the approaching merge.
function edgeWarning(fork, p) {
  if (p.route !== express || !fork || p.tether || p.shield || protectedDriver(p)) return null
  const start = fork.start + cutEdgeDepth
  const side = cutEdge(fork, Math.max(start, p.d))
  if (side * p.x < 0.4) return null
  return {
    kind: 'cliff',
    side,
    hue: '#ff8795',
    title: tr(words.weatherOpenEdge),
    distance: p.d < start ? routeLength(fork, express, p.d, start) : 0,
    hint: tr(words.weatherAvoidRedEdge),
  }
}

function warning(c, pens, danger, exposure) {
  const { label, plate, ice } = pens
  const { hue, side, kind, title, distance, hint } = danger
  plate(c, -190, -29, 366, 58, hue)
  badge(c, pens, 169 * side, hue, hazard[kind])
  if (exposure) {
    // The red arc closes as the remaining safe contact time runs out.
    c.lineWidth = 7
    c.strokeStyle = '#ff3353'
    c.beginPath()
    c.arc(169 * side, 0, 28, -Math.PI / 2, Math.PI * (exposure / 50 - 0.5))
    c.stroke()
  }
  const name = title.toUpperCase()
  label(c, distance > 0 ? tr(words.weatherHazardDistance, name, Math.ceil(distance)) : name, 0, -9, 20, hue, 'center', 0, true, 250)
  label(c, hint, 0, 11, 20, 'white', 'center', 0, false, 250)
  // Keep the hazard icon on the unsafe shoulder and point away from it.
  c.save()
  c.scale(-side, 1)
  c.translate(144, 0)
  fill(c, chevron, ice)
  c.translate(16, 0)
  fill(c, chevron, ice)
  c.restore()
}

function controls(c, pens, voyage, d, touch, slot, pad) {
  const { label, plate } = pens
  const { label: title, icon } = passages[voyage.kind]
  const frozen = voyage.kind === glacier
  const hue = routeColor(voyage.kind)
  const distance = voyage.start - d
  plate(c, -204, -29, 403, 58, hue)
  badge(c, pens, -188, hue, icon)
  label(c, title.toUpperCase(), -88, -9, 22, hue, 'center', 0, true, 122)
  const detail = distance > 0 ? tr(words.weatherPassageAhead, Math.ceil(distance))
    : frozen ? tr(words.weatherSlipperyRoad) : voyage.kind === sky ? tr(words.weatherFollowGold) : voyage.noBoxes ? tr(words.weatherAimForBoost) : tr(words.weatherItemBoxes)
  label(c, detail, -88, 11, 18, 'white', 'center', 0, false, 122)
  for (const action of ['drift', 'brake']) {
    const drift = action === 'drift'
    const x = drift ? 31 : 141
    if (frozen) label(c, drift ? tr(words.driftAction).toUpperCase() : tr(words.weatherSurfaceGrip).toUpperCase(), x, -9, 18, hue, 'center', 0, true, 102)
    else {
      c.save()
      c.translate(x - 43, -10)
      c.rotate(drift ? -Math.PI / 2 : Math.PI / 2)
      c.scale(0.56, 0.56)
      fill(c, chevron, hue)
      c.restore()
      label(c, drift ? tr(words.weatherClimbControl) : tr(words.weatherDiveControl), x + 10, -9, 18, hue, 'center', 0, true, 78)
    }
    const key = touch ? touchKeys[action] : pens.raceLabel(slot === 2 ? 1 : 0, action, pad, !!slot)
    label(c, key, x, 11, 18, 'white', 'center', 0, false, 102)
  }
}

// The yellow pointer is the kart. Show both packed shoulders and the
// sliding strip at the tyres, letting the driver choose speed or grip.
function surface(c, pens, voyage, p) {
  const { plate, label, stripe, ink, yellow } = pens
  const packed = p.terrain === snow
  const hue = routeColor(glacier)
  const { center, radius } = frozenLane(voyage, p.d)
  plate(c, -165, -26, 319, 52, hue)
  badge(c, pens, -148, hue, passages[glacier].icon)
  label(c, packed ? tr(words.weatherSnow) : tr(words.weatherIce), -62, -9, 21, packed ? 'white' : hue, 'center', 0, true, 92)
  const effect = p.frost ? tr(words.weatherSurfaceSlip) : packed ? tr(words.weatherSurfaceGrip) : tr(words.speed)
  label(c, effect, -62, 10, 17, p.frost ? yellow : 'white', 'center', 0, false, 92)
  c.save()
  c.translate(71, -1)
  stripe(c, -75, -10, 146, 20, ink)
  stripe(c, -71, -7, 139, 14, 'white')
  stripe(c, (center - radius) * 69.5 - 1.5, -7, 139 * radius, 14, hue)
  c.translate(clamp(p.x, -1, 1) * 69.5, 0)
  fill(c, 'M0-18 11-4H6V11H-6V-4H-11Z', ink)
  fill(c, 'M0-13 6-5H3V8H-3V-5H-6Z', yellow)
  c.restore()
}

function advice(c, pens, title, line, hue, icon) {
  const { plate, label } = pens
  const half = clamp(Math.max(title.length * 7.5 + 36, line.length * 4.65 + 42), 122, 197)
  const width = half * 2 - 60
  plate(c, 5 - half, -29, half * 2, 58, hue)
  badge(c, pens, 14 - half, hue, icon)
  label(c, title.toUpperCase(), 25, -9, 24, hue, 'center', 0, true, width)
  label(c, line, 25, 11, 18, 'white', 'center', 0, false, width)
}

// An urgent sign may occupy the onset of a front. Keep enough time to
// read one continuous weather cue, using the same window on every frame.
function forecastStart(track, front, pace, jumpLead, weatherLead) {
  let start = front.start - weatherLead
  // A long course can put several jumps on either side of the storm.
  // Advance to the first interval with enough time to read the message.
  while (start < front.end) {
    const gap = gapAt(track, start, jumpLead + pace * 0.8)
    const danger = sectionAt(track.perils, track.length, start, warningLead(pace) + pace * 0.8)
    if (!gap && !danger) break
    start = Math.max(gap?.end ?? start, danger?.end ?? start)
  }
  return start
}

// Only one instruction owns the headline. Use race distance for reveals so
// pause, prediction corrections and split-screen all see the same prompt.
export function planRoute(w, p, header, { H, W, x = 0, y = 0, scale: unit = 1 }, card = {}) {
  const { track } = w
  const pace = cruiseSpeed(p.car, w.power)
  const approach = 2.15
  const fullLead = speedLimit * powerScale[w.power] * approach
  const fork = sectionAt(track.forks, track.length, p.d, fullLead)
  const voyageLead = pace * 1.58
  const voyage = sectionAt(track.voyages, track.length, p.d, voyageLead)
  const learn = voyage && p.d < voyage.start + pace * (voyage.kind === sky ? 0.45 : 1.3)
  const stream = voyage && p.route === sky && p.stream < streamGoal && streamActive(voyage, p.d)
  const frozen = voyage?.kind === glacier && p.route === glacier && p.terrain >= 0 && !p.jump
  const jumpLead = Math.max(100, pace * 1.65)
  const gap = gapAt(track, p.d, jumpLead)
  const jump = gap && p.d < gap.start
  const danger = warningAt(w, p) ?? edgeWarning(fork, p)
  const weatherLead = pace * 1.37
  const front = frontAt(track, p.d, weatherLead)
  const weatherStart = front && forecastStart(track, front, pace, jumpLead, weatherLead)
  const weatherEnd = front && Math.min(front.end, weatherStart + pace * 2.44)
  const forecast = front && p.d >= weatherStart && p.d < weatherEnd
  // Reserve the normal approach for a forecast. On a clear approach,
  // allow two seconds at full turbo even if the driver brakes or boosts.
  const lead = forecast && !danger && !jump ? pace * approach : fullLead
  const choose = !p.route && fork && p.d < fork.start && fork.start - p.d <= lead
    && Math.floor(p.d / track.length) === Math.floor(fork.start / track.length)
  const detour = choose && shortcutStatus(w, fork)?.remaining === 0
  if (!p.rescue && !choose && !learn && !stream && !frozen && !jump && !danger && !forecast) return null
  const scale = W < 1000 ? clamp(H / 790, 1, Math.min(1.26, W / 500)) : clamp((W - 624) / 444, 0.83, 1.05)
  // Both renderers place names before the visors. Reserve the sign
  // in the same frame, in viewport units including the seat's insets.
  card.x = W < 1000 ? 0 : -18
  card.y = header + 6 + 33 * Math.max(0, scale - 1)
  card.scale = scale
  card.center = x + (W / 2 + card.x) * unit
  card.half = 220 * scale * unit
  card.top = y + (card.y - 44 * scale) * unit
  card.extra = !!(choose && !p.rescue && (jump || danger))
  card.bottom = y + (card.y + (card.extra ? 70 : 36) * scale) * unit
  const meterOnly = !p.rescue && !danger && !jump && !choose && !learn && (stream || frozen && !forecast)
  card.height = (card.extra ? 107 : meterOnly ? 65 : 71) * scale
  card.fork = fork
  card.voyage = voyage
  card.voyageLead = voyageLead
  card.learn = learn
  card.stream = stream
  card.frozen = frozen
  card.gap = gap
  card.jump = jump
  card.jumpLead = jumpLead
  card.danger = danger
  card.forecast = forecast
  card.weatherStart = weatherStart
  card.weatherEnd = weatherEnd
  card.front = front
  card.lead = lead
  card.choose = choose
  card.detour = detour
  return card
}

export function routeCard(c, w, p, header, H, W, touch, pens, slot = 0, pad, card = planRoute(w, p, header, { H, W })) {
  if (!card) return null
  const { scale, fork, voyage, voyageLead, learn, stream, frozen, gap, jump, jumpLead, danger,
    forecast, weatherStart, weatherEnd, front, lead, choose, detour } = card
  const { yellow, ice, ink, label, plate, stripe } = pens
  const { tick } = w
  c.save()
  c.translate(card.x, card.y)
  c.scale(scale, scale)
  const enter = (k) => {
    const a = smooth(k)
    c.globalAlpha *= a
    c.translate(0, (a - 1) * 10)
  }

  if (p.rescue) {
    const pct = 1 - p.rescue / rescueTicks
    const hue = p.rescue > reformTick ? '#ff8795' : ice
    const timer = decimal(Math.ceil((10 * p.rescue) / hz) / 10)
    meter(c, pens, tr(words.weatherRespawnTimer, timer), pct, hue)
    label(c, tr(words.weatherKnockout), -168, 2, 23, ink, 'center', 0, true, 46)
  } else if (danger && (!jump || danger.distance < gap.start - p.d)) {
    warning(c, pens, danger, p.exposure)
  } else if (jump) {
    const distance = gap.start - p.d
    const target = requiredSpeed(gap)
    const ready = forwardSpeed(p) >= target
    const hue = ready ? yellow : '#ff8893'
    if (!choose) enter((jumpLead - distance) / 12)
    plate(c, -190, -28, 368, 56, hue)
    badge(c, pens, -174, hue, ramp)
    const title = ready ? tr(words.mapJump).toUpperCase() : p.v >= target ? tr(words.weatherJumpStraight) : tr(words.weatherJumpAccelerate)
    label(c, title, -55, -7, 25, hue, 'center', 0, true, 158)
    label(c, tr(words.weatherJumpTargetSpeed, Math.ceil(target * 3.6)), -55, 12, 19, 'white', 'center', 0, false, 158)
    stripe(c, 41, -27, 119, 52, hue)
    label(c, tr(words.meters, Math.ceil(distance)), 106, 0, 29, ink, 'center', 0, true, 100)
  } else if (choose) {
    enter((p.d + lead - fork.start) / 14)
    directions(c, pens, fork, p, detour)
  } else if (learn) {
    enter((p.d + voyageLead - voyage.start) / 14)
    controls(c, pens, voyage, p.d, touch, slot, pad)
  } else if (stream) {
    // Direct the pilot in both axes. In-range axes stay neutral so a
    // height correction never sends the kart out of the horizontal jet.
    const dx = (jet(voyage, p.d, tick) - p.x) / jetRadius
    const dy = ((p.altitude ?? 0) - jetLift(voyage, p.d, tick)) / jetHeight
    const x = Math.abs(dx) < 1 ? 0 : dx
    const y = Math.abs(dy) < 1 ? 0 : dy
    const angle = x || y ? Math.atan2(y, x) : undefined
    meter(c, pens, tr(words.weatherFollowGold), p.stream / streamGoal, yellow, passages[sky].icon, angle)
  } else if (frozen && !forecast) {
    surface(c, pens, voyage, p)
  } else {
    const { title, tip } = weatherTypes[front.type]
    enter(Math.min(p.d - weatherStart, weatherEnd - p.d) / 11)
    advice(
      c,
      pens,
      title,
      tip,
      front.type === sandstorm || front.type === fire ? '#ffc14a' : ice,
      glyph[front.type]
    )
  }
  // On tight layouts an urgent warning can run almost up to the fork.
  // Keep the two choices below it until the full arrows can take over.
  if (card.extra) {
    c.translate(0, 51)
    directions(c, pens, fork, p, detour, true)
  }
  c.restore()
  return card.height
}
