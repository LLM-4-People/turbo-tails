import { mix, sides, tau } from './math.js'
import * as words from './dictionary.js'
import { decimal, suffix, tr } from './i18n.js'
import { touchKeys } from './controls.js'
import { createChaseView } from './orbit.js'
import { cameraFor, cameraNames, chaseFrame, deckSpread, projectedBend, projector, raceHorizon } from './camera.js'
import { shadeFace, createSoftware } from './software.js'
import { cueWidth, eventWidth, hudLayout, inventoryHeight, inventoryScale, inventoryWidth } from './hud-layout.js'
import { visualDefaults } from './visual-options.js'
import { cliff, crown, dashLength, dashSpacing, forkStructures, forkSurvey, laneMark } from './divide.js'
import { bottle, flight } from './toss.js'
import { itemTile, pearlScale } from './bonus.js'
import { bottleIcon } from './bottle.js'
import { fizzStrength, incomingBottle, sway, swayRoll, tossTicks } from './fizz.js'
import { routeColor } from './route-map.js'
import { minimap } from './minimap.js'
import {prizeRadius} from './challenges.js'
import {routeCard} from './signs.js'
import {trickCue,trickPose} from './tricks.js'
import {gapAt,rampLength,deckLift} from './gaps.js'
import {bodyFrame,seatFrame,joints} from './joints.js'
import { designs } from './bodywork.js'
import { rescueVisibility, createReaction, createVehicle, chargeColor, paint as kartPaint, trim as kartTrim } from './vehicle.js'
import { carving, skiFold, skiTrack } from './alpine.js'
import {lightAt, reserved, tunnelAt} from './exposure.js'
import { cameraCenter, deployment, linePan, pitchOffset, riderLine, stabilizeChase } from './channels.js'
import { conditions, weatherTypes, frontAt } from './weather.js'
import { paintPeril } from './hazard-art.js'
import { waterVisor } from './visor.js'
import { airVisor } from './slipstream.js'
import { createRoadVisor } from './grit.js'
import { renderRuns } from './monuments.js'
import { gantry } from './gantry.js'
import { landmarks } from './wildways.js'
import { diveState } from './submerge.js'
import { glacierSky, paintGlacier, pennant } from './blizzard.js'
import { skyView } from './stratosphere.js'
import {
  junction, paths, sky, water, glacier, express, scenic, channel, airborne, jet, jetRadius, jetHeight, jetLift, skyLift,
  openEdge, streamActive, streamGoal, reformTick, rescueTicks,
} from './branches.js'
import { overlay } from './replay.js'
import { flyover, shot } from './flyover.js'
import {
  environment, gateAt, gateSpacing, standLength,
  visibleSites,
  visibleObjects,
  visibility,
  sight,
  racerVisibility,
  visibleRacer,
  labelVisibility,
  rearSight,
  objectVisibility,
} from './environment.js'
import { createRenderer, panoramaPanels, skyFrame } from './gpu.js'
import { panoramaOverlap } from './shaders.js'
import {
  terrainKind,
  flyoverTicks,
  zoneAt,
  shoreline,
  fromSeed,
  mod,
  clamp,
  curve,
  roadHalfWidth,
  hoverHeight,
  circuits,
  hz,
  items,
  tournis,
  itemVerbs,
  bonusReady,
  events,
  nextEvent,
  driftThreshold,
  cruiseSpeed,
} from './track.js'
import { standings, heading, draftThreshold, driverLabel } from './game.js'
import { common, scenery, regionFor, createArtwork } from './artwork.js'
import { daylight } from './vista.js'

const ink = '#081936',
  yellow = '#ffdb18',
  ice = '#4ef4ff'

export function formatTime(tick) {
  const t = tick / hz
  const units = Math.round(t * 100)
  return Math.floor(units / 6000) + ':' + ((units % 6000) / 100).toFixed(2).padStart(5, '0')
}

function rect(c, color, x, y, w, h) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}
function poly(c, color, ...points) {
  c.beginPath()
  c.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  c.closePath()
  c.fillStyle = color
  c.fill()
}
function oval(c, color, x, y, w, h = w) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x, y, w, h, 0, 0, tau)
  c.fill()
}

const skiBinding = (side, k, yaw) => side * skiTrack(k) * 96 - 116 * yaw

// Fit the field at the roll pivot, before steering shears the sprite.
// A leaning pilot sweeps the ear tips outwards. The runners stay on
// the snow while the chassis rises above them.
export function rearShield(c, angle, stun, tilt, span, dive, ski, lift) {
  const turn = Math.abs(angle), swing = 145 * Math.abs(stun)
  const radius = Math.max(240 + 60 * turn + 48 * Math.abs(tilt),
    ski && Math.hypot(skiBinding(1, ski, -turn) + 42 * ski, lift + 17 * ski) + 10)
  c.save()
  c.scale(Math.max(radius, 148 + span, 160 + 96 * dive) + swing, radius + swing)
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  glow.addColorStop(0, '#37f9ff12')
  glow.addColorStop(.8, '#37f9ff35')
  glow.addColorStop(.96, '#76ffff89')
  glow.addColorStop(1, '#ceffffee')
  oval(c, glow, 0, 0, 1)
  c.restore()
}

function label(c, str, x, y, size, color = 'white', align = 'center', stroke = 0, display = true, maxWidth) {
  c.textAlign = align
  c.textBaseline = 'middle'
  c.font = display
    ? 'italic 900 ' + size + 'px Kanit, sans-serif'
    : '800 ' + size + 'px Outfit, sans-serif'
  if (stroke) {
    c.strokeStyle = ink
    c.lineJoin = 'round'
    c.lineWidth = stroke
    if (maxWidth) c.strokeText(str, x, y, maxWidth)
    else c.strokeText(str, x, y)
  }
  c.fillStyle = color
  if (maxWidth) c.fillText(str, x, y, maxWidth)
  else c.fillText(str, x, y)
}

function strip(c, a, b, l, r, col, high = 0) {
  poly(
    c,
    col,
    a.x + a.s * l,
    a.y - a.s * high,
    b.x + b.s * l,
    b.y - b.s * high,
    b.x + b.s * r,
    b.y - b.s * high,
    a.x + a.s * r,
    a.y - a.s * high
  )
}

// Project each end of the dash in metres, even where it falls between
// deck joints. A half-width entrance carries only its original stripe.
export function lanePaint(c, a, b, color, arm, next) {
  const start = arm?.mark ?? a.d
  const length = (next?.mark ?? b.d) - start
  const sign = arm?.s ?? 1
  const lo = arm ? sign * arm.u : -8
  const hi = next ? sign * next.u : -8
  function section(t) {
    const near = a.zoom ?? a.s, far = b.zoom ?? b.s
    const k = t * near / mix(far, near, t)
    const edge = mix(lo, hi, t)
    const width = sign * mix(a.s, b.s, k)
    const s = width * 16 / (8 - edge)
    return { x: mix(a.x, b.x, k) + 8 * (width - s), y: mix(a.y, b.y, k), s, edge }
  }
  for (let d = -mod(start, dashSpacing); d < length; d += dashSpacing) {
    if (d + dashLength <= 0) continue
    for (const side of sides) {
      const left = side * laneMark - .07, right = side * laneMark + .07
      if (Math.min(lo, hi) >= right) continue
      const from = Math.max(d / length, lo > right ? (right - lo) / (hi - lo) : 0)
      const to = Math.min((d + dashLength) / length, hi > right ? (right - lo) / (hi - lo) : 1)
      if (to <= from) continue
      const p = section(from), q = section(to)
      poly(c, color, p.x + p.s * Math.max(p.edge, left), p.y, q.x + q.s * Math.max(q.edge, left), q.y,
        q.x + q.s * right, q.y, p.x + p.s * right, p.y)
    }
  }
}

function skyTraffic(id, width, horizon, turn, t, seed, show, yaw = 0) {
  if (id > 2) return
  const span = width + 360
  const fly = (rate, phase) => mod(t * rate - turn * 0.72 - yaw * span / tau + phase, span) - 180
  if (id === 0) {
    show(0, fly(0.19, seed), horizon * 0.47 + Math.sin(t * 0.015) * 13, 111)
    show(1, fly(0.56, seed * 5), horizon + 34 + Math.sin(t * 0.054) * 3, 88)
    const phase = mod(t + seed, 460)
    if (phase < 110) {
      const k = phase / 110
      show(
        2,
        fly(-1.85, seed * 5 + 420),
        horizon + 99 - 85 * 4 * k * (1 - k),
        57,
        false,
        (k - 0.5) * 2.6
      )
    }
  } else if (id === 1) {
    show(4, fly(-2.1, seed), 102 + Math.sin(t * 0.033) * 21, 94)
    show(3, fly(-1.08, seed * 2), horizon + 5, 93)
  } else {
    for (let i = 0; i < 3; i++) {
      const x = fly((-1) ** i * (2.6 + i * 1.25), seed * (i + 1)),
        y = 82 + 68 * i + Math.sin(0.05 * t + i) * 18
      show(5, x, y, 47 + i * 17, i % 2 === 0)
    }
  }
}

function roadMaterial(track, z) {
  const { id } = track
  const section = mod(z, track.length) / track.length
  return id === 2
    ? section < 0.35 || section > 0.72
      ? 2
      : 5
    : section > 0.26 && section < 0.45
      ? 7
      : section > 0.55 && section < 0.78
        ? 1
        : 0
}

// The flat Canvas deck samples the same physical turns as the banked
// camera. Keep the parallel sections used by its painter and sprites.
export function ribbonView(track, p, width, camera, lens, rear, altitude, horizon) {
  const { heightAt, pitch, line, exhibit, flyover, replay } = camera
  const depth = p.d
  // A retreating camera sees more than three metres of road behind
  // the kart. Extend the same deck to the near plane in every view.
  const start = Math.floor((depth - rear) / 3) * 3
  const cameraLift = altitude + heightAt(depth) + (line?.y ?? 0) + deckLift(track, depth)
  const eye = cameraCenter(p, line, exhibit, replay, lens, width, flyover && !flyover.grid ? undefined : rear)
  const scaleAt = d => lens / Math.max(.7, rear + d - depth + (line?.extra?.(d) ?? 0))
  const path = []
  let dx = 0, slope = 0, previous = 0
  for (let i = 0; i <= (sight + rear) / 3 + 3; i++) {
    const d = start + 3 * i,
      gap = d - depth
    const scale = scaleAt(d)
    const y = horizon + (cameraLift - heightAt(d) + pitchOffset(pitch, gap)) * scale
    const route = junction(track, d)
    const bend = projectedBend(curve(track, d), route?.kind ? 0 : deckSpread(route, d))
    if (gap > 0) {
      // Integrate a linear change of curvature, including the partial
      // first cell, so the camera crosses each joint at a steady rate.
      const dz = Math.min(gap, 3)
      const from = mix(bend, previous, dz / 3)
      dx += dz * (slope + dz * (2 * from + bend) / 6)
      slope += dz * (from + bend) * .5
    }
    previous = bend
    path.push({ s: scale, x: width * .5 + scale * (dx - eye - linePan(line, gap)), y, d, route })
  }
  function project(d) {
    const t = (d - start) / 3,
      a = path[Math.floor(t)],
      b = path[Math.ceil(t)],
      k = t % 1
    const s = scaleAt(d)
    return {
      s,
      x: width / 2 + s * (((a.x - width / 2) / a.s) * (1 - k) + ((b.x - width / 2) / b.s) * k),
      y: horizon + s * (((a.y - horizon) / a.s) * (1 - k) + ((b.y - horizon) / b.s) * k),
    }
  }
  return { path, start, project, cameraLift }
}

// The neutral Canvas view projects a ribbon with parallel cross sections.
// Queue each visible face at its own depth alongside the sprites and cars.
export function ribbonProps({ draw, world }, put, eye, lift, layout) {
  world.layout = layout
  world.sea = layout.edge.shelf - lift
  const frames = new Map()
  world.frame = d => {
    let frame = frames.get(d)
    if (!frame) {
      const [x, y, z] = world.at(d, 0, 0)
      frame = { x, y, z, c: 1, s: 0 }
      frames.set(d, frame)
    }
    return frame
  }
  const side = point => {
    const limit = point[2] * world.sideLimit
    if (point[0] > limit) return 1
    if (point[0] < -limit) return 2
    return point[1] > point[2] * world.top ? 4 : point[1] < point[2] * world.bottom ? 8 : 0
  }
  // The painted ground has no depth buffer. Clip the buried feet of
  // structures at the shoulder so they never cover the foreground rail.
  const shoulder = .92
  function clip(point) {
    const d = point[3] ?? Math.round(eye + point[2]), f = world.frame(d)
    const dx = point[0] - f.x, offset = Math.abs(dx)
    const atSea = layout.edge.seaLevel && offset > layout.width(d, Math.sign(dx))
    const floor = atSea ? world.sea : f.y + clamp((11.8 - offset) * .43, 0, shoulder)
    if (point[1] < floor) point[1] = floor
  }
  // A split changes projected depth. Keep the actual course distance
  // for sorting a solid against karts and flying items, and its original
  // height so the open base behind the barrier remains double-sided.
  function at(d, x, height, point = []) {
    const f = world.frame(d)
    point[0] = f.x + x
    point[1] = f.y + height
    point[2] = f.z
    point[3] = d
    point[4] = height
    if (height < shoulder) clip(point)
    return point
  }
  function quad(a, b, u, v, color, material) {
    if (Math.min(a[2], b[2], u[2], v[2]) <= 1 || (side(a) & side(b) & side(u) & side(v))) return
    let d
    if (a[3] === undefined) {
      d = eye + (a[2] + b[2] + u[2] + v[2]) * .25
      clip(a)
      clip(b)
      clip(u)
      clip(v)
    } else {
      if (Math.min(a[4], b[4], u[4], v[4]) >= shoulder &&
        (u[0] / u[2] - a[0] / a[2]) * (v[1] / v[2] - b[1] / b[2]) >=
        (u[1] / u[2] - a[1] / a[2]) * (v[0] / v[2] - b[0] / b[2])) return
      d = (a[3] + b[3] + u[3] + v[3]) * .25
    }
    if (material < -1) color = shadeFace(a, b, u, v, color)
    put(d, () => draw.quad(a, b, u, v, color))
  }
  function billboard(pt, width, height, uv, color, alpha) {
    const z = pt[2]
    if (z <= 1 || Math.abs(pt[0]) > world.sideLimit*z + width/2) return
    put(eye + z, () => draw.billboard(pt, width, height, uv, color, alpha))
  }
  const distance = (gap, limit) => gap < limit
  function gate(w, z, t, vectors) {
    const depth = world.frame(z).z
    if (depth >= 2) gantry(quad, at, w, z, t, depth, true, vectors)
  }
  return { quad, billboard, distance, gate, world }
}

function hint(c, q, turn) {
  c.save()
  c.translate(q.x - q.s * 10.7 * turn, q.y)
  c.scale(q.s * turn, q.s)
  rect(c, ink, -0.1, -2, 0.2, 2)
  c.beginPath()
  c.roundRect(-1.8, -3.6, 3.6, 2.2, 0.36)
  c.fillStyle = yellow
  c.fill()
  c.lineWidth = 0.095
  c.strokeStyle = ink
  c.stroke()
  for (const i of [-1.6, -0.18])
    poly(c, ink, i, -3.45, i + 0.75, -3.45, i + 1.5, -2.53, i + 0.75, -1.58, i, -1.58, i + 0.75, -2.53)
  c.restore()
}

const silver = '#d7e3f6'
function driverBadge(c, x, y, key, hue) {
  const wide = key.length > 2
  const half = wide ? 20 : 16
  c.beginPath()
  c.roundRect(x - half, y - 11, 2 * half, 22, 8)
  c.lineWidth = 4
  c.strokeStyle = ink
  c.stroke()
  c.fillStyle = hue
  c.fill()
  label(c, key, x, y, 16, ink, 'center', 0, false)
}

function effects(c, width, tick, p, camera) {
  if (p.finish) return
  if (p.dizzy) {
    // Keep the racing line and the instruments clear of the rising bubbles.
    const strength = fizzStrength(p)
    c.save()
    c.lineWidth = 2
    for (let i = 0; i < 18; i++) {
      const u = mod(tick * (.006 + i % 4 * .001) + i * .618, 1)
      const x = width * (.5 + (i % 2 ? 1 : -1) * (.355 + .11 * Math.sin(6 * u + i * 5)))
      const y = 760 - 800 * u
      const r = (6 + i % 5 * 5) * (1 + .2 * Math.sin(tick * .19 + i))
      c.globalAlpha = strength * Math.sin(Math.PI * u) * .8
      oval(c, '#a745ff45', x, y, r)
      c.strokeStyle = i % 3 ? '#63ffff' : '#ecc5ff'
      c.stroke()
      oval(c, 'white', x - r * .32, y - r * .58, r * .22, r * .12)
    }
    c.restore()
  }
  const boost = !!(p.boost && camera.speedEffects)
  if (boost) {
    const rand = fromSeed(p.id * 731 + p.car * 671)
    const force = clamp(p.boost / 14, 0, 1)
    c.save()
    for (let i = 0; i < 38; i++) {
      const side = i % 2 ? 1 : -1
      const f = mod(tick * (0.034 + rand() * 0.023) + rand(), 1)
      const dx = side * width * (0.23 + rand() * 0.13 + f * 0.26)
      const dy = (rand() - 0.42) * 620 * (0.78 + f * 0.66)
      const x = width / 2 + dx,
        y = 300 + dy
      const length = rand() * 0.28 + 0.1
      const w = 0.8 + rand() * 3.8
      c.globalAlpha = Math.sin(Math.PI * f) * force * 0.58 * camera.speedEffects
      poly(
        c,
        i % 3 ? 'white' : ice,
        x,
        y,
        x + dx * length,
        y + dy * length + w,
        x + dx * length,
        y + dy * length - w
      )
    }
    c.restore()
  }
  if (camera.flashes && p.fx === 'shock' && tick >= p.stamp && tick - p.stamp < 30) {
    const t = tick - p.stamp
    c.save()
    c.globalAlpha = 1 - t / 30
    oval(c, '#d27bff44', width / 2, 592, 30 + t * 29, 10 + t * 10)
    c.strokeStyle = 'white'
    c.lineWidth = 4
    c.stroke()
    c.restore()
    return true
  }
  return boost || !!p.dizzy
}

function gradient(c, y, h, ...colors) {
  const fill = c.createLinearGradient(0, y, 0, y + h)
  colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color))
  return fill
}
function stripe(c, x, y, width, h, color) {
  const d = h * 0.23
  poly(c, color, x + d, y, x + width + d, y, x + width, y + h, x, y + h)
}
function plate(c, x, y, width, h, color = ice) {
  c.save()
  c.translate(x + h * 0.23, y)
  c.transform(1, 0, -0.23, 1, 0, 0)
  c.beginPath()
  c.roundRect(0, 3, width, h, 6)
  c.fillStyle = '#061132bb'
  c.fill()
  c.beginPath()
  c.roundRect(0, 0, width, h, 6)
  c.clip()
  rect(c, gradient(c, 0, h, '#345781f4', '#122949ee', '#08152ff5'), 0, 0, width, h)
  rect(c, '#ffffffb5', 0, 0, width, 1.5)
  rect(c, color, 0, h - 3, width, 3)
  c.restore()
}

function flag(c, x, y, size) {
  c.save()
  c.translate(x, y)
  c.transform(size, 0, -size * 0.22, size, 0, 0)
  rect(c, ink, -0.24, -0.2, 5.44, 4.35)
  rect(c, 'white', 0, 0, 5, 4)
  for (let i = 1; i < 20; i += 2) rect(c, ink, i % 5, Math.floor(i / 5), 1.03, 1.03)
  c.restore()
}
function glint(c, x, y, r) {
  poly(
    c,
    'white',
    x,
    y - r,
    x + 2,
    y - 2,
    x + r,
    y,
    x + 2,
    y + 2,
    x,
    y + r,
    x - 2,
    y + 2,
    x - r,
    y,
    x - 2,
    y - 2
  )
}
function enamel(c, text, x, y, size, color = yellow, shade = '#fd8c0c', maxWidth) {
  const depth = size * 0.052
  const face = gradient(c, y - size * 0.39, size * 0.64, 'white', color, color, shade)
  label(c, text, x, y, size, ink, 'center', size * 0.105, true, maxWidth)
  label(c, text, x, y + depth, size, shade, 'center', size * 0.115, true, maxWidth)
  label(c, text, x, y, size, face, 'center', 0, true, maxWidth)
}
function pulseAt(t, duration) {
  return t > 0 && t < duration ? Math.sin((Math.PI * t) / duration) : 0
}
const clockColumns = [21, 35, 46, 57, 71, 82, 93, 107]
const finishSeconds = ({ deadline, tick }) => Math.ceil(Math.max(0, deadline - tick) / hz)

function arc(c, r, a, b, width, color) {
  c.beginPath()
  c.arc(0, 0, r, a, b)
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}

function startLights(c, tick) {
  const n = Math.max(1, Math.ceil(-tick / hz))
  const go = tick >= 0
  const phase = go ? tick / 42 : n + tick / hz
  const pulse = Math.max(0, 1 - phase * 4) ** 2
  const zoom = 1 + pulse * 0.23
  const bright = go ? '#62ffdf' : yellow
  const shadow = go ? '#08c8ab' : '#ff9516'
  c.save()
  c.scale(zoom, zoom)
  if (go) c.globalAlpha = clamp((1 - phase) * 3, 0, 1)
  const beam = c.createRadialGradient(0, 0, 0, 0, 0, 144)
  beam.addColorStop(0, bright)
  beam.addColorStop(1, bright + '00')
  oval(c, beam, 0, 0, 155, 134)
  for (const side of sides) {
    c.save()
    c.scale(side, 1)
    for (let i = 0; i < 3; i++) {
      const x = (go ? 148 : 71) + i * 30 + pulse * 21
      const r = 41 - i * 5
      const lit = go || i >= n - 1
      const hue = lit ? gradient(c, -r, r * 2, 'white', bright, shadow) : '#7796bd'
      poly(
        c,
        '#081535d9',
        x - 5,
        -r - 4,
        x + 23,
        -r - 4,
        x + 44,
        0,
        x + 23,
        r + 5,
        x - 5,
        r + 5,
        x + 16,
        0
      )
      poly(c, hue, x, -r, x + 21, -r, x + 40, 0, x + 21, r, x, r, x + 19, 0)
    }
    c.restore()
  }
  enamel(c, go ? tr(words.hudGo) : n, -2, 11, go ? 133 : 174, bright, shadow)
  glint(c, go ? 109 : 41, -43, 4 + Math.sin(phase * Math.PI) * 14)
  c.restore()
}

const eventText = next => next.card ?? events[next.type]
function eventCard(c, next, tick, y) {
  const [name, info] = eventText(next)
  const warning = tick < next.start
  const remaining = (warning ? next.start : next.end) - tick
  const fraction = remaining / (warning ? 120 : next.end - next.start)
  const color = warning ? ice : yellow
  const width = Math.min(eventWidth, name.length * 12 + 94)
  c.save()
  const zoom = 1 - 0.18 * Math.max(0, 1 - (tick - next.start + 120) / 10) ** 2
  c.translate(0, y)
  c.scale(zoom, zoom)
  plate(c, -width / 2 - 5, -23, width, 46, '#7393b8')
  stripe(c, -width / 2 - 5, 19, width * fraction, 4, color)
  stripe(c, width / 2 - 60, -23, 55, 42, color)
  label(c, name, -28, 0, 22, 'white', 'center', 0, false, width - 72)
  label(c, tr(words.seconds, Math.ceil(remaining / hz)), width / 2 - 27, -1, 21, ink)
  const detail = tick < next.start + 150
  if (detail) label(c, info, 0, 46, 20, 'white', 'center', 5, false, eventWidth)
  c.restore()
  return detail ? 91 : 59
}
const feedback = {
  lob: words.hudBottleThrown,
  fizz: words.hudDizzy,
  stream: words.airBoost,
  trick: words.barrelRoll,
  stunt: words.hudJumpBoost,
  perfect: words.hudPerfectLanding,
  launch: words.hudFirstRing,
  ring: words.hudNextRing,
  sky: words.hudSkyBoost,
  slow: words.hudSlowed,
  frost: words.hudFrostTrap,
  storm: words.hudStorm,
  magnet: words.hudMagnetActive,
  feather: words.hudAirborne,
  spring: words.hudLiftoff,
  trail: words.hudSlipstreamBoost,
  pass: words.hudLightningPass,
  volley: words.hudBounceBoost,
  burst: words.hudStarShower,
  overflow: words.hudExtraBoost,
  splash: words.hudWave,
  sand: words.hudSand,
  ice: words.hudBlackIce,
  bank: words.hudSnowBounce,
  draft: words.drafting,
  guard: words.hudProtected,
  star: words.shootingStar,
  drift: words.hudDriftBoost,
  hit: words.hudHit,
  jump: words.takeoff,
  shock: words.shockwave,
  shield: words.shield,
  gum: words.gum,
  turbo: words.turbo,
}

export function createGraphics({
  window, signal, canvas, studio, controls, chaseView = createChaseView(controls.readOrbit),
}) {
  signal.throwIfAborted()
  const { document } = window
  const { headshot, setupStudio, raster, kartRear, cast, yieldFrame } = studio
  const { model } = cast
  const { connected, raceLabel } = controls
  const { art, decode } = createArtwork(window, signal)
  const roadVisor = createRoadVisor()
  const reaction = createReaction()
  let softwareScene, flaskVectors, shots

  function surface(w, h) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas.getContext('2d')
  }
  const cache = new Map()
  function cached(key, w, h, draw) {
    if (!cache.has(key)) {
      const ctx = surface(w, h)
      draw(ctx)
      cache.set(key, ctx.canvas)
    }
    return cache.get(key)
  }
  const snowFlag = () => cached('pennant', 200, 224, pennant)
  const seams = [0.576, 0.58, 0.5, 0.504, 0.582, 0.582, 0.506, 0.515]
  function kart(p) {
    // The projected pilot sits behind the lip of the rear wing.
    return cached('car' + p.car, 400, 400, (c) => {
      if (designs[p.car]) return kartRear(c.canvas, p.car)
      const unit = art.grid.width / 2
      const row = (i) => Math.floor((i % 4) / 2) * unit
      const edge = seams[p.car] * unit
      c.drawImage(
        p.car < 4 ? art.grid : art.grid2,
        (p.car % 2) * unit,
        row(p.car) + edge,
        unit,
        unit - edge,
        0,
        225,
        400,
        175
      )
    })
  }
  function roadside(id, variant) {
    const atlas = variant < 2 ? art.props : art.places
    const size = atlas.width / 3,
      i = id * 2 + (variant % 2)
    return cached('side' + id + variant, size, size, (c) => {
      c.drawImage(
        atlas,
        (i % 3) * size + 2,
        Math.floor(i / 3) * size + 2,
        size - 4,
        size - 4,
        0,
        0,
        size,
        size
      )
    })
  }
  const painting = {}
  function backdrop(c, track, width, horizon, turn, t, polar = 0, yaw = 0) {
    horizon = Math.max(40, horizon)
    const circuit = track.id
    const light = polar ? null : skyLights[track.circuit]
    const dunes = track.circuit === 7 && !polar
    // Match the misty cloud shelf in the desert shader. A late GPU loss
    // can leave the weather bitmap closed, so keep the regional sky usable.
    const row = polar || (dunes && art.tempest?.width ? 2 : 0)
    const id = row || circuit % 3
    const panorama = row ? art.tempest : circuit < 3 ? art.horizon : art.vistas
    if (polar && !panorama.width) {
      rect(c, gradient(c, 0, 720, '#103172', '#98d7ee', '#60aeec'), 0, 0, width, 720)
      return
    }
    const height = horizon * 1.28
    const imgHeight = panorama.height / (row ? 6 : 3)
    const top = Math.round(imgHeight * id) + 3
    const crop = imgHeight * (dunes && row ? .63 : .94)
    // Keep the same painting through a turn. Only a seam needs a masked
    // copy, sampled at the original resolution to avoid a filtering jump.
    skyFrame(width, horizon, 0, 0, turn, painting)
    const offset = painting.offset * painting.span
    panoramaPanels(painting, yaw, (a, b, u, v, blend) => {
      const panel = blend ? cached('panorama' + (row ? 'storm' + row : circuit), panorama.width, imgHeight, ctx => {
        ctx.drawImage(panorama, 0, -top)
        const edge = ctx.createLinearGradient(0, 0, panorama.width * panoramaOverlap, 0)
        edge.addColorStop(0, '#0000')
        edge.addColorStop(1, '#000')
        ctx.globalCompositeOperation = 'destination-in'
        rect(ctx, edge, 0, 0, panorama.width, imgHeight)
      }) : panorama
      c.drawImage(panel, u * panel.width, blend ? 0 : top, (v-u) * panel.width,
        crop, width / 2 + a, 0, b - a, height)
    })
    const ground = c.createLinearGradient(0, height - 64, 0, 720)
    ground.addColorStop(0, '#ffffff00')
    ground.addColorStop(0.13, polar ? '#93c6ef' : light?.haze ?? ['#16bcdc', '#ca6435', '#512f84'][id])
    ground.addColorStop(1, polar ? '#567fc2' : light?.verge ?? ['#60ecd6', '#fc9962', '#080b31'][id])
    rect(c, ground, 0, height - 64, width, 720)
    if (light) {
      const hue = light.haze
      c.globalCompositeOperation = 'multiply'
      rect(c, dunes ? '#ceffff' : hue, 0, 0, width, height)
      c.globalCompositeOperation = 'source-over'
      const zenith = track.circuit === 10 ? '#221633c2' : hue+'13'
      rect(c, gradient(c, 0, height, zenith, hue+'45', hue+'12'), 0, 0, width, height)
      if (track.circuit === 9) {
        // Light catches in the folds of a moving curtain above the peaks.
        const ray = cached('aurora', 4, 96, ctx => {
          rect(ctx, gradient(ctx, 0, 96, '#249bd200', '#65ffef54', '#95fff6a0', '#65ffef00'), 0, 0, 4, 96)
        })
        c.globalCompositeOperation = 'lighter'
        for (let x = 0; x < width; x += 6) {
          const u = (x + offset)*.011 + t*.0043
          const fold = .17*Math.sin(u) + .068*Math.sin(1.54*u)
          c.globalAlpha = .39 + .21*Math.sin(u*7)
          c.drawImage(ray, x, (fold-.18)*horizon, 6, .82*horizon)
        }
        c.globalAlpha = 1
        c.globalCompositeOperation = 'source-over'
      } else if (dunes) {
        for (let j = 0; j < 2; j++) {
          c.beginPath()
          c.moveTo(0, height)
          for (let x = 0; x <= width + 12; x += 12) {
            const u = (x + offset) * .011 + 2.6 * j
            c.lineTo(x, horizon * (.71 + j*.14 + .12*Math.sin(u + 7*yaw) + .048*Math.sin(1.54*u + 11*yaw)))
          }
          c.lineTo(width, height)
          c.fillStyle = gradient(c, 0, height, hue, j ? '#ffcc6d' : '#f5bd7f', '#c26931')
          c.fill()
        }
      }
    }
  }
  // Each atlas is decoded once. A mirrored second row hides seams when a
  // material wraps. Use the same projection for physical patches and asphalt.
  function tile(index, shore = false) {
    return cached((shore ? 'shore' : 'tile') + index, 420, 420, (c) => {
      const size = art.surfaces.width / 3
      for (const x of sides)
        for (const y of sides) {
          c.setTransform(x, 0, 0, y, 210, 210)
          c.drawImage(
            art.surfaces,
            (index % 3) * size + 3,
            Math.floor(index / 3) * size + 3,
            size - 6,
            size - 6,
            0,
            0,
            210,
            210
          )
        }
      if (shore) {
        // Bake the shallow edge once. Project it outwards from the moving
        // boundary, preserving the road and lane paint under the fringe.
        c.setTransform(1, 0, 0, 1, 0, 0)
        const mask = c.createLinearGradient(0, 0, 106, 0)
        mask.addColorStop(0, '#0000')
        mask.addColorStop(.3, '#0002')
        mask.addColorStop(.51, '#0008')
        mask.addColorStop(1, '#000f')
        c.globalCompositeOperation = 'destination-in'
        rect(c, mask, 0, 0, 420, 420)
      }
    })
  }
  function terrainTexture(c, index, a, b, l, r, nextL, nextR, alpha, pixels, side = 0) {
    if (a.y - b.y < 0.8 || b.y >= 720) return
    const img = tile(index, side)
    const source = 420 / 10
    const offset = mod(-b.d / 3, 10) * source
    const bottom = Math.min(Math.round(a.y * pixels), Math.ceil(721 * pixels))
    const top = Math.round(b.y * pixels)
    const dy = (a.y - b.y) * pixels
    const span = bottom - top
    if (span < 1) return
    l -= side * 1.5
    nextL -= side * 1.5
    c.save()
    c.beginPath()
    c.moveTo(a.x + l * a.s, a.y + 1)
    c.lineTo(a.x + r * a.s, a.y + 1)
    c.lineTo(b.x + nextR * b.s, b.y - 1)
    c.lineTo(b.x + nextL * b.s, b.y - 1)
    c.clip()
    if (side < 0) c.scale(-1, 1)
    c.globalAlpha = alpha
    // Align each strip to whole device pixels to prevent seams on high-DPI
    // screens. Farther strips cover several metres but only a few pixels.
    const inset = index === 2 ? 31 : 1
    const near = side ? side * (a.x + a.s * l) : a.x - a.s * 8.4
    const far = side ? side * (b.x + b.s * nextL) : b.x - b.s * 8.4
    const width = side ? Math.max(Math.abs(r-l), Math.abs(nextR-nextL)) + .16 : 16.8
    const crop = (420 - 2 * inset) * width / 16.8
    const stride = Math.max(2, Math.floor(3.5 * pixels))
    for (let y = 0; y < span; y += stride) {
      const height = Math.min(stride, span - y)
      const t = (y + 0.5 * height) / dy,
        s = b.s + (a.s - b.s) * t
      c.drawImage(
        img,
        inset,
        offset + (y * source) / dy,
        crop,
        (source * height) / dy,
        far + (near - far) * t,
        (top + y) / pixels,
        s * width,
        height / pixels
      )
    }
    c.restore()
  }
  function groundDetail(c, id, width, horizon, depth, turn, t, light) {
    const water = id === 0
    const img = tile(3 + id)
    const top = horizon * 1.11
    c.save()
    const gradient = c.createLinearGradient(0, top, 0, 720)
    const tint = light?.verge ?? ['#1dc3dc', '#de7949', '#311953'][id]
    gradient.addColorStop(0, tint)
    gradient.addColorStop(0.25, tint + '55')
    gradient.addColorStop(1, tint + '11')
    c.beginPath()
    c.rect(0, top, width, 720 - top)
    c.clip()
    c.save()
    c.translate(
      -mod(turn + (water ? t * 0.17 : 0), 630),
      top + mod(depth * 3 + (water ? t * 0.24 : 0), 210)
    )
    c.scale(1.5, 0.5)
    c.globalAlpha = light ? .31 : id === 2 ? 0.38 : 0.7
    rect(c, c.createPattern(img, 'repeat'), 0, -420, width + 630, 1440)
    c.restore()
    rect(c, gradient, 0, top, width, 720 - top)
    c.restore()
  }
  function sprite(c, index, x, y, size, flip = false) {
    const cell = art.life.width / 3
    c.save()
    c.translate(x, y)
    if (flip) c.scale(-1, 1)
    c.drawImage(
      art.life,
      cell * (index % 3) + 3,
      cell * Math.floor(index / 3) + 3,
      cell - 6,
      cell - 6,
      -size / 2,
      -size / 2,
      size,
      size
    )
    c.restore()
  }
  function crowd(c, q, side, t, n) {
    const h = q.s * 2.28
    const center = q.x + side * q.s * 12
    oval(c, '#0822518c', center, q.y, h * 1.52, h * 0.34)
    rect(c, '#286bb4', center - h * 1.43, q.y - h * 0.15, h * 2.86, h * 0.3)
    oval(c, '#daf5ff', center, q.y - h * 0.12, h * 1.44, h * 0.13)
    for (let i = -1; i <= 1; i++) {
      const x = q.x + side * (q.s * 12 + h * i * 0.81)
      const hop = Math.abs(Math.sin(t * 0.075 + n + i * 1.5)) * 0.25
      sprite(c, 6 + mod(n + i, 3), x, q.y - h * (0.63 + hop), h, side < 0)
    }
  }
  function road(c, a, b, z, track, finish, tick, pixels) {
    // Snap both asphalt edges to the same pixel as the texture strips.
    // Painting over the previous strip leaves lines across the water.
    a = { ...a, y: Math.round(a.y * pixels) / pixels }
    b = { ...b, y: Math.round(b.y * pixels) / pixels }
    const id = terrainKind[track.id]
    const light = skyLights[track.circuit]
    const trim = light?.trim
    const odd = mod(z, 6) < 3
    const asphalt = [
      ['#626880', '#656b83'],
      ['#846476', '#876678'],
      ['#454275', '#474578'],
    ][id]
    const edge = trim || ['#1684e6', '#f99f31', '#e936e9'][id]
    strip(c, a, b, -9.9, 9.9, edge)
    strip(c, a, b, -8.72, 8.72, odd ? trim || '#ff3953' : '#fff6ed')
    strip(c, a, b, -8.12, 8.12, '#f0fcff')
    strip(c, a, b, -7.96, 7.96, light?.road ?? asphalt[+odd])
    const material = roadMaterial(track, z)
    terrainTexture(c, material, a, b, -7.94, 7.94, -7.94, 7.94, trim ? .31 : material === 0 ? 0.4 : 0.66, pixels)
    lanePaint(c, a, b, '#d9e9ff8f')
    const zone = zoneAt(track, z)
    if (zone) {
      const edge = zone.side * 7.94
      const near = shoreline(track, zone, z, tick) * roadHalfWidth,
        far = shoreline(track, zone, z + 3, tick) * roadHalfWidth
      terrainTexture(c, [3, 4, 8][id], a, b, near, edge, far, edge, 0.91, pixels, zone.side)
    }
    for (const side of sides) {
      strip(c, a, b, side * 7.94, side * 6.8, id === 2 ? '#00dfff33' : '#30334b30')
      strip(c, a, b, side * 7.94, side * 7.36, id === 2 ? '#02d9fa55' : '#0a183526')
      strip(c, a, b, side * 7.92, side * 7.71, id === 2 ? ice : '#15143240')
      if (id === 2) strip(c, a, b, side * 7.64, side * 7.54, '#ffffff77')
    }
    if (finish) {
      const mid = { s: (a.s + b.s) / 2, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      for (let i = -6; i < 6; i++) {
        const l = i * 1.34
        strip(c, a, mid, l, l + 1.34, i % 2 ? ink : 'white')
        strip(c, mid, b, l, l + 1.34, i % 2 ? 'white' : ink)
      }
    }
    for (const sign of sides) {
      const k = sign * 9.28
      const red = odd ? trim || '#f22f46' : '#f4f6ff'
      const stripe = light?.road ?? (id === 2 ? '#313866' : red)
      const face = (bottom, top, color) =>
        poly(
          c,
          color,
          a.x + a.s * k,
          a.y - a.s * bottom,
          b.x + b.s * k,
          b.y - b.s * bottom,
          b.x + b.s * k,
          b.y - b.s * top,
          a.x + a.s * k,
          a.y - a.s * top
        )
      face(0, 0.94, stripe)
      face(0, 0.23, '#09173555')
      face(0.69, 0.83, trim || (id === 2 ? ice : '#ffffff75'))
      strip(c, a, b, k, k + sign * 0.55, trim ? red : id === 2 ? '#a276ff' : odd ? '#ff7c80' : 'white', 0.94)
    }
  }
  // Project the same deck joints, bank heights and landmarks as the
  // hardware renderer. Each cross section is shared with the next strip.
  const pigments = {}
  const hex = color => pigments[color] ??= '#' + color.toString(16).padStart(6, '0')
  const rocks = cliff.map(hex), caps = crown.map(hex)
  function greenery(c, id, index, x, y, h) {
    const plant = id < 3 ? art.garden : art.wilds
    const unit = plant.width / 3
    c.drawImage(plant, index * unit + 2, (id % 3) * unit + 2, unit - 4, unit - 4,
      x - h * .5, y - h * .83, h, h)
  }
  // Reuse the compact bridge, spire, gantry and vault meshes. Convert
  // the Canvas ribbon back to metres for the common geometry builders.
  function forkPainter(c, width, horizon, lens, path, project, tick) {
    const half = width / 2, start = path[0].d, end = path.at(-1).d
    const at = (d, x, y) => {
      const q = path[(d - start) / 3] ?? project(clamp(d, start, end))
      return [(q.x - half) / q.s + x, (horizon - q.y) / q.s + y, lens / q.s]
    }
    const world = { at, compact: true, sideLimit: half / lens, top: horizon / lens, bottom: (horizon - 720) / lens }
    const x = point => half + point[0] * lens / point[2]
    const y = point => horizon - point[1] * lens / point[2]
    const atlas = { icons: { cone: 'cone', box: 'box' } }
    function quad(a, b, u, v, color, material, icon) {
      const l = x(a), r = x(b), m = x(u), n = x(v)
      if (Math.max(l, r, m, n) < 0 || Math.min(l, r, m, n) > width) return
      if (material === -5) {
        // The curved glass shares the same winding from base to stopper.
        if ((m - l) * (y(v) - y(b)) >= (n - r) * (y(u) - y(a))) return
        color = shadeFace(a, b, u, v, color)
      }
      if (material === -2) {
        const q = { x: (l + r) / 2, y: y(v), s: Math.abs(r - l) / 2.5 }
        pickup(c, { x: 0, type: icon }, q, 0, true)
      } else poly(c, hex(color), l, y(a), r, y(b), m, y(u), n, y(v))
    }
    function billboard(point, w, h, _, color, alpha) {
      const scale = lens / point[2], u = x(point), v = y(point)
      const r = scale * w / 2
      if (r < .5 || u < -r || u > width + r) return
      const glow = c.createRadialGradient(u, v, 0, u, v, r)
      glow.addColorStop(0, hex(color))
      glow.addColorStop(1, hex(color) + '00')
      const opacity = c.globalAlpha
      c.globalAlpha *= alpha
      oval(c, glow, u, v, r, scale * h / 2)
      c.globalAlpha = opacity
    }
    const draw = { quad, billboard, atlas }
    const structures = (f, a, b, id) => forkStructures(draw, world, f, a, b, id, tick)
    return { draw, world, structures }
  }
  // Project the same deck joints and banks as the hardware renderer.
  // Each cross section is shared with the next strip.
  function forkRoad(c, w, p, f, a, b, pixels, width, structures) {
    const id = w.track.id
    const row = point => point.fork ??= forkSurvey(w.track, w.seed, f, point.d)
    const near = row(a), far = row(b)
    const on = a.d % 6 === 0
    for (const i of p.route === express ? [1, 0] : [0, 1]) {
      const arm = near.arms[i], next = far.arms[i]
      const { v, s, material } = arm, u = next.v
      const hue = routeColor(i ? scenic : express)
      const dark = i ? '#164878' : '#6a3543'
      const face = (j, k, color) => poly(c, color,
        a.x + a.s * v[j][0], a.y - a.s * v[j][1], b.x + b.s * u[j][0], b.y - b.s * u[j][1],
        b.x + b.s * u[k][0], b.y - b.s * u[k][1], a.x + a.s * v[k][0], a.y - a.s * v[k][1])
      if (near.open || far.open) {
        face(17, i ? 28 : 18, i ? dark : caps[id])
        face(18, 19, rocks[id])
        face(18, 19, '#171e454a')
        face(19, 20, rocks[id])
        face(20, 21, caps[id])
      }
      if (arm.fall < 1 || next.fall < 1) {
        face(22, 23, caps[id])
        face(23, 24, rocks[id])
        face(24, 25, caps[id])
      }
      face(8, 22, dark)
      const grow = (j, scale) => {
        const x = a.x + .5 * a.s * (v[j][0] + v[j + 1][0])
        const h = a.s * Math.min(scale, Math.abs(v[j][0] - v[j + 1][0]) * .96)
        if (h < 2 || x < -h || x > width + h) return
        const y = a.y - .5 * a.s * (v[j][1] + v[j + 1][1])
        greenery(c, id, (a.d / 3 + j + f.shape) % 3, x, y, h)
      }
      if (!i && a.d > p.d - 1) {
        if (near.rise && a.d % 21 === 0) grow(20, 9)
        if (near.rise && a.d % 12 === 3) grow(17, 4.5)
        if (!arm.fall && a.d % 15 === 6) grow(22, 5)
      }
      const deck = (pt, v) => ({
        d: pt.d, zoom: pt.s,
        x: pt.x + pt.s * (v[0][0] + v[9][0]) / 2,
        y: pt.y - pt.s * v[0][1],
        s: pt.s * Math.abs(v[0][0] - v[9][0]) / 16,
      })
      const left = deck(a, v), right = deck(b, u)
      if ((left.x + 12 * a.s < 0 && right.x + 12 * b.s < 0) ||
          (left.x - 12 * a.s > width && right.x - 12 * b.s > width)) continue
      strip(c, left, right, -8, 8, i ? '#165d86' : '#494255')
      terrainTexture(c, material, left, right, -8, 8, -8, 8, .64, pixels)
      lanePaint(c, left, right, '#ffffff87', arm, next)
      for (const j of [0, 9]) {
        if (!i && !j && (near.drop || far.drop)) {
          const alert = p.tether && p.route === express ? ice : '#ff314d'
          strip(c, left, right, 7.4 * s, 8 * s, alert)
          if (near.drop && on) {
            const x = a.x + a.s * v[0][0], y = left.y - .49 * a.s
            for (const h of [-.55, .55])
              poly(c, alert, x, y, x + s * a.s * .6, y + h * a.s,
                x + s * a.s * 1.12, y + h * a.s, x + s * a.s * .52, y)
          }
          continue
        }
        face(j, j + 2, on ? hue : 'white')
        face(j + 2, j + 5, dark)
        face(j + 5, j + 7, hue)
      }
    }
    structures(f, near, far, id)
  }
  function prize(c, index, x, y, size, image = art.rewards) {
    const unit = image.width / 3
    c.drawImage(
      image,
      (index % 3) * unit + 2,
      Math.floor(index / 3) * unit + 2,
      unit - 4,
      unit - 4,
      x - size / 2,
      y - size / 2,
      size,
      size
    )
  }
  function pickup(c, o, q, tick, isolated = false) {
    const type = o.type
    c.save()
    c.translate(q.x + q.s * o.x * roadHalfWidth, q.y)
    c.scale(q.s / 100, q.s / 100)
    if (!isolated) oval(c, '#070d345e', 0, 0, 113, 26)
    const icon = { gum: 4, star: 6, cone: 7, moving: 7, rock: 8 }[type]
    if (type === 'ring') {
      c.translate(0, -o.y * 100)
      for (const [color, thick] of [
        ['#ff8b1a', 50],
        ['#ffea1e', 32],
        ['#fffdee', 12],
      ]) {
        c.beginPath()
        c.arc(0, 0, 230, 0, tau)
        c.lineWidth = thick
        c.strokeStyle = color
        c.stroke()
      }
      c.rotate(0.03 * tick)
      for (let i = 0; i < 8; i++) {
        oval(c, 'white', 0, 265, 20, 10)
        c.rotate(Math.PI * 0.25)
      }
    } else if (type === 'party') {
      const radius=prizeRadius(o)*100
      c.translate(0, -radius - o.y*100)
      c.scale(radius/158,radius/158)
      c.rotate(o.spin * 0.52)
      const sphere = c.createRadialGradient(-61, -70, 9, 0, 0, 165)
      sphere.addColorStop(0, 'white')
      sphere.addColorStop(0.24, '#ffd434')
      sphere.addColorStop(0.83, '#ff4556')
      sphere.addColorStop(1, '#c62866')
      oval(c, sphere, 0, 0, 158)
      prize(c, 6, 0, 0, 164)
    } else if (type === 'frost') {
      prize(c, 3, 0, -60, 136, art.powers)
    } else if (icon) {
      if (type === 'moving') {
        oval(c, yellow, 0, -12, 106, 22)
        oval(c, ink, 0, -15, 89, 15)
      }
      prize(c, icon, 0, type === 'star' ? -129 : type === 'gum' ? -60 : -102, type === 'gum' ? 147 : 212)
    } else if (type === 'box') {
      if (!isolated) c.scale(pearlScale, pearlScale)
      c.translate(0, -129 + Math.sin(tick * 0.073 + o.x * 5) * 13)
      const pearl = c.createRadialGradient(-38, -54, 0, 0, 0, 111)
      ;['#74fbff', '#199eff', '#4230d7', '#7928ed', '#aeffff'].forEach((color, i) =>
        pearl.addColorStop([0, 0.31, 0.6, 0.87, 1][i], color)
      )
      oval(c, ink, 0, 0, 117)
      oval(c, gradient(c, -110, 220, 'white', ice, 'white'), 0, 0, 111)
      oval(c, pearl, 0, 0, 102)
      label(c, '?', -6, 12, 212, 'white', 'center', 14)
      glint(c, -78, -57, 25)
      oval(c, 'white', -83, -30, 5)
    } else if (type === 'portal' || type === 'geyser') {
      if (type === 'portal') {
        for (const [width, color] of [
          [38, '#b42bff'],
          [14, '#fff'],
        ]) {
          c.strokeStyle = color
          c.lineWidth = width
          c.beginPath()
          c.arc(0, -105, 165, 0, tau)
          c.stroke()
        }
      } else {
        oval(c, '#0ed7ff', 0, -16, 141, 50)
        for (let i = -3; i <= 3; i++)
          oval(c, i % 2 ? '#78efff' : '#efffff', i * 29, -71, 19, 97 + 53 * Math.sin(i * 8 + tick * 0.095))
      }
    } else {
      const ramp = type === 'ramp'
      poly(c, ink, -149, 35, -118, -99, 118, -99, 149, 35)
      poly(
        c,
        ramp ? '#ff5431' : type === 'gold' ? yellow : '#05dfef',
        -143,
        22,
        -112,
        -110,
        112,
        -110,
        143,
        22
      )
      for (const top of [-104, -42])
        poly(c, 'white', -96, top + 31, 0, top, 96, top + 31, 96, top + 55, 0, top + 23, -96, top + 55)
    }
    c.restore()
  }

  const rearModels = new Map()
  const rearBody = (x, y, z) => [x, y - 2.07 + z * .118, z + 6]
  const rearSeat = seatFrame(rearBody), rearShell = bodyFrame(rearBody)
  const rearLens = [3.05, 3.05, 0, 0], rearLight = [.53, .77, -.39]
  let rearBones
  // The neutral camera fixes the seat and its light in the portrait tile.
  // Save just the occupied span, with depth so the moving pilot can lean
  // behind it. A finer worker mesh gets its own projection on arrival.
  const rearBases = []
  function rearBase(target, car, detail) {
    const mesh = studio.raceShell(car, detail)
    const layers = rearBases[detail] ??= []
    const base = layers[car]
    const { frame, depth } = studio.rasterFrame(target)
    if (base?.mesh === mesh) {
      frame.data.fill(0)
      depth.fill(0)
      frame.data.set(base.pixels, base.start * 4)
      depth.set(base.depth, base.start)
      return
    }
    raster(target, mesh, rearShell, rearLens, rearLight, 1)
    const start = depth.findIndex(z => z > 0)
    if (start < 0) return
    const end = depth.findLastIndex(z => z > 0) + 1
    layers[car] = { mesh, start, pixels: frame.data.slice(start * 4, end * 4), depth: depth.slice(start, end) }
  }
  const skiPaint = kartPaint.map(hex), skiTrim = kartTrim.map(hex)
  function snowKart(c, p, f, k, self, time, yaw) {
    const paint = skiPaint[p.car], trim = skiTrim[p.car]
    for (const side of sides) {
      c.save()
      c.translate(skiBinding(side, k, yaw), 0)
      c.scale(side * k, k)
      const nose = side * (yaw * 196 + p.steer * 29) - 19
      poly(c, ink, -31, 17, -40, 1, nose - 22, -94, nose - 11, -125,
        nose + 17, -119, nose + 33, -73, 42, 1, 31, 17)
      poly(c, paint, -29, 6, nose - 17, -88, nose - 9, -118,
        nose + 13, -113, nose + 29, -70, 36, 2, 27, 8)
      poly(c, trim, -16, 6, nose - 9, -98, nose, -116, nose + 8, -105, -3, 6)
      poly(c, ice, 26, 6, nose + 12, -113, nose + 24, -89, 36, 0)
      const top = -66 - (!p.jump ? 85 * p.heave + side * 112 * p.roll : 0)
      poly(c, ink, -82, top + 24, -64, top - 9, 17, -27, 11, 0, -25, -3)
      poly(c, '#d2e4ff', -70, top + 8, -62, top, 11, -21, 4, -12)
      poly(c, paint, -65, top + 18, -50, top + 8, -19, -31, -34, -18)
      if (self) for (let j = 0; j < 4; j++) {
        const u = -52 + j * 9, y = top + 4 + (j + 1.8) * (-top - 21) / 8
        poly(c, trim, u, y + 4, u + 4, y + 6, u + 13, y - 10, u + 9, y - 13)
      }
      oval(c, '#7483a3', 0, -17, 16)
      oval(c, trim, 0, -17, 10)
      oval(c, ink, 0, -17, 5)
      oval(c, p.brake > .17 ? '#ff482a' : ice, 0, 10, 21, 3)
      c.restore()
    }
    if (p.jump || p.rescue || p.finish || p.v < 3) return
    const speed = Math.min(1, p.v / 58)
    const alpha = c.globalAlpha
    const flash = p.charge >= driftThreshold && hex(chargeColor(p.charge))
    const plume = cached('powder', 96, 96, ctx => {
      const shade = ctx.createRadialGradient(48, 48, 3, 48, 48, 46)
      shade.addColorStop(0, 'white')
      shade.addColorStop(.45, '#e9feffb2')
      shade.addColorStop(1, '#bbddff00')
      rect(ctx, shade, 0, 0, 96, 96)
    })
    const mark = (_, x, z, slip, powder, force, span) => {
      const u = (x - p.x * roadHalfWidth) * 96, y = 15 * (p.d - z)
      const width = 4 + powder * 14
      const end = u - 96 * slip * span
      const depth = y + 23 * span
      const line = c.createLinearGradient(u, y, u, depth)
      line.addColorStop(0, '#346099')
      line.addColorStop(1, '#34609900')
      c.globalAlpha = alpha * force * .61
      poly(c, line, u - width, y, u + width, y, end + width, depth, end - width, depth)
    }
    const flake = (x, z, h, side, age, r, powder, force, spark) => {
      const u = (x - p.x * roadHalfWidth) * 96, y = 15 * (p.d - z) - 92 * h
      const size = 2.3 + 5 * r
      if (powder && !spark) {
        const w = 19 + age * 51, h = 12 + age * 33
        c.globalAlpha = alpha * force * powder * .76
        c.drawImage(plume, u - w, y - h, w * 2, h * 2)
      }
      c.globalAlpha = alpha * force
      poly(c, spark ? flash : '#c5faff', u, y - size, u + side * size, y,
        u, y + size, u - side * size * .51, y)
    }
    carving(p, f, k, speed, time, self, mark, flake, yaw)
    c.globalAlpha = alpha
  }
  function racer(c, q, p, self, tick, names, racers, track, alpha) {
    const jump = hoverHeight(p) / 1.86
    const size = q.s * 3.31
    const x = q.x + q.s * p.x * roadHalfWidth
    c.save()
    c.translate(x, q.y)
    const deploy = p.deploy ?? 0
    const ski = p.route === glacier ? deploy : 0
    if (p.rescue) c.globalAlpha *= rescueVisibility(p)
    if (!p.overGap && (!p.rescue || p.rescue < reformTick) && (!p.deploy || ski)) {
    const shadow = c.createRadialGradient(0, 0, 0, 0, 0, size * 0.64)
    shadow.addColorStop(0, '#040a23e0')
    shadow.addColorStop(0.65, '#06122b88')
    shadow.addColorStop(1, '#06122b00')
    c.save()
    c.scale(1, 0.225)
    oval(c, shadow, 0, 0, size * 0.64)
    c.restore()
    }
    c.scale(size / 320, size / 320)
    if(p.rescue){
      const k=(rescueTicks-p.rescue)/(rescueTicks-reformTick)
      c.translate(0,p.rescue>reformTick?525*k*k:-167*(p.rescue/reformTick)**2)
    }
    c.translate(0, -jump * 165)
    const angle = heading(p), stunt = trickPose(p, tick)
    const pose = reaction(p, tick, angle, racers, track)
    const stun = p.stun ? .18 * Math.sin(tick * .6) : 0
    const wings = p.glide >= 0 || p.route === sky
    const span = wings ? 128 * (p.deploy ?? clamp(jump * .7, 0, 1)) : 0
    const dive = p.route === water ? deploy : 0
    const clearance = 9 * ski, bounce = p.heave * 83, lift = 145 + stunt.rise * 68
    if (ski) {
      c.save()
      c.translate(0, -clearance)
    }
    c.translate(0, -bounce)
    c.translate(0, -lift)
    c.rotate(-p.roll-stunt.roll)
    if (p.shield) rearShield(c, angle, stun, pose.tilt, span, dive, ski, lift + bounce + clearance)
    c.translate(0,145)
    if (p.stun) c.rotate(stun)
    c.translate(-78 * angle, 0)
    c.transform(Math.cos(angle), -angle * 0.16, -angle * 0.55, 1, 0, 0)
    if (dive) {
      c.save()
      c.globalAlpha *= dive
      oval(c, '#88eeff49', 0, -185, 135, 161)
      c.strokeStyle = '#b3faffbb'
      c.lineWidth = 5
      c.stroke()
      c.restore()
    }
    if (wings) {
      for (const side of sides)
        for (let j = 0; j < 3; j++) {
          const end = side * (128 + span * (1 - 0.18 * j))
          const y = -115 + 18 * j
          poly(c, ink, side * 84, y, end, y - 22, end, y - 5, side * 84, y + 41)
          poly(c, j === 1 ? ice : yellow, side * 84, y + 3, end, y - 20, end, y - 12, side * 84, y + 26)
          oval(c, '#fff', end, y - 13, 6)
        }
    }
    const n=self?216:96
    if(!rearModels.has(n))rearModels.set(n,surface(n,n).canvas)
    const target=rearModels.get(n)
    const detail = self ? 1 : 0
    // Resolve the seat and pilot against the same depth buffer before
    // compositing the rear sprite, including in the centred chase view.
    rearBones = joints(rearSeat, p, tick, pose, false, rearBones)
    rearBase(target, p.car, detail)
    raster(target, model(p.skin, detail), rearBones, rearLens, rearLight, 2)
    // End the portrait inside the opaque spoiler. The seat and steering
    // column cannot leak through the gap between the wing and the engine.
    c.drawImage(target, 0, 0, n, n * .75, -169, -380, 338, 338 * .75)
    // Retract the tyre portion of the rear sprite under the suspension
    // covers. Leave the spoiler intact even on a wide rally chassis.
    if (ski) {
      const half = 160 - 64 * skiFold(ski)
      c.save()
      c.beginPath()
      c.rect(-161, -320, 322, 237)
      c.rect(-half, -84, 2 * half, 88)
      c.clip()
    }
    c.drawImage(kart(p), -160, -319, 320, 322)
    if (ski) {
      c.restore()
      for (const side of sides) {
        c.save()
        c.scale(side, 1)
        c.globalAlpha *= ski
        poly(c, ink, 88, -82, 117, -91, 134, -76, 121, -29, 97, -9, 83, -28)
        poly(c, skiPaint[p.car], 94, -78, 116, -85, 128, -74, 115, -44, 95, -35)
        poly(c, ice, 97, -67, 119, -73, 116, -64, 99, -59)
        c.restore()
      }
    }
    if (dive) {
      for (const side of sides) {
        c.save()
        c.translate(132 * side, -38)
        c.scale(side * dive, dive)
        poly(c, ice, 0, -32, 92, -52 - p.climb * 3, 33, 8, 0, 9)
        oval(c, ink, 0, 0, 45, 42)
        oval(c, p.boost ? 'white' : ice, 0, 0, 35, 33)
        c.rotate(tick * .32)
        for (let blade=0; blade<4; blade++) {
          oval(c, '#174874', 0, 16, 7, 14)
          c.rotate(Math.PI / 2)
        }
        c.restore()
      }
    } else if (p.boost) {
      for (const s of sides) {
        const i = s * (p.car === 1 ? 29 : p.car === 2 ? 18 : 22)
        const len = 52 + Math.sin(tick * 0.61 + s) * 15 + Math.cos(tick * 0.27) * 15
        poly(c, '#13deff', i - 16, -35, i + 16, -35, i + 12, 4, i, len, i - 12, 5)
        poly(c, '#fff', i - 9, -34, i + 9, -34, i, len * 0.72)
      }
    }
    if (ski) {
      c.restore()
      snowKart(c, p, junction(track, p.d), ski, self, tick, angle)
    } else if (p.route !== glacier && p.terrain >= 0 && p.v > 8 && !p.jump) {
      const rand = fromSeed(tick >>> 1)
      for (let i = 0; i < 14; i++) {
        const dx = i % 2 ? 1 : -1
        const outward = rand() * 102
        oval(
          c,
          ['#bbf5ffbc', '#ffb867aa', '#ccffffcc'][p.terrain],
          dx * (126 + outward),
          p.route === water ? rand() * outward - 30 : -rand() * outward * 0.7,
          2 + rand() * 7
        )
      }
    }
    if (p.charge && !ski) {
      const rand = fromSeed(Math.floor(tick / 3))
      for (let i = 0; i < 24 * p.charge; i++) {
        const s = i % 2 ? 1 : -1,
          x = s * (140 + rand() * 78),
          y = rand() * 84 - 40
        poly(c, i % 3 ? yellow : 'white', x, y, x + 26 * s, y + 12, x + 6 * s, y - 6)
      }
    }
    c.restore()
    if (!self && alpha)
      names.push({ driver: p, x, y: q.y - size * (1.08 + jump * 0.52) - 3, k: q.s, alpha })
  }
  // Only one badge per starting slot. A takeover can change a seat from
  // human to computer mid-lap, even when the displayed name stays the same.
  const plates = []
  function racerPlate(driver) {
    const key = driverLabel(driver)
    const prev = plates[driver.id]
    if (prev?.name === driver.name && prev.key === key) return prev
    const hue = driver.bot ? silver : ice
    // Measure in the same typeface used for painting, including wide names.
    const ctx = surface(1, 1)
    const font = '800 19px Outfit, sans-serif'
    ctx.font = font
    const width = Math.ceil(Math.min(124, ctx.measureText(driver.name).width)) + 59
    const height = 30
    ctx.canvas.width = width * 3
    ctx.canvas.height = height * 3
    ctx.scale(3, 3)
    ctx.beginPath()
    ctx.roundRect(1, 1, width - 2, height - 2, 11)
    ctx.fillStyle = '#061430ee'
    ctx.fill()
    driverBadge(ctx, 23, 15, key, hue)
    ctx.font = font
    ctx.textAlign = 'left'
    ctx.fillStyle = 'white'
    ctx.fillText(driver.name, 47, 15, width - 58)
    return (plates[driver.id] = { key, name: driver.name, hue, image: ctx.canvas, width, height })
  }

  // Both renderers submit labels back to front. Give the nearest racer
  // priority and keep the identity badge when a full name won't fit.
  function nameplates(c, names, width, badgesOnly) {
    if (!names.length) return
    const height = Math.min(window.innerHeight, (720 * window.innerWidth) / width)
    const minScale = clamp(400 / height, 0.76, 1.28)
    c.save()
    for (let i = names.length - 1; i >= 0; i--) {
      const plate = names[i]
      const { driver, x, y, k, alpha = 1 } = plate
      if (alpha <= 0 || x < 12 || x > width - 12 || y < 40 || y > 642 || k <= 0) continue
      const tag = racerPlate(driver)
      const scale = Math.max(minScale, Math.min(k / 30, 1.04))
      const r = (plate.r = tag.height * scale / 2)
      const half = (tag.width * scale) / 2
      let room = Math.min(x, width - x) - 2
      for (let j = i + 1; j < names.length; j++) {
        const other = names[j]
        if (other.half && Math.abs(y - r - other.y + other.r) < r + other.r + 2)
          room = Math.min(room, Math.abs(x - other.x) - other.half - 3)
      }
      const compact = (tag.key.length > 2 ? 22 : 18) * scale
      if (room <= compact) continue
      // As the gap closes, let the badge glide to the center of its
      // shrinking space instead of snapping from one edge to the other.
      const full = badgesOnly ? 0 : clamp((room - half) / 9, 0, 1)
      plate.half = half
      mark(x - half - 4, y - 2 * r - 6, 2 * half + 8, 2 * r + 10)
      if (full) {
        c.globalAlpha = alpha * full
        c.drawImage(tag.image, x - half, y - 2 * r - 2, 2 * half, 2 * r)
      }
      if (full < 1) {
        // Keep the small plate aligned with the full badge until its name
        // fades out. Only then move the badge in over the driver's head.
        const slide = badgesOnly ? 0 : clamp(1 - (half - room) / Math.min(20, half - compact), 0, 1)
        const travel = slide * (half - 23 * scale)
        if (!full) plate.half = compact + travel
        c.globalAlpha = alpha * (1 - full) * Math.min(1, (room - compact) / 8)
        c.save()
        c.translate(x - travel, y - r - 2)
        c.scale(scale, scale)
        driverBadge(c, 0, 0, tag.key, tag.hue)
        c.restore()
      }
    }
    c.restore()
  }
  const snowBrush = { gradient, oval, poly, strip, terrainTexture, flag: snowFlag, road, greenery, hex }
  function scene(c,w,p,width,camera,viewScale) {
    const {line,exhibit,flyover,replay,turn}=camera
    const { track, tick } = w,
      { id } = track
    const depth = p.d
    const route = junction(track, depth)
    const air = skyView(route, depth)
    const cold = glacierSky(track, route, depth)
    const seat = exhibit ?? replay ?? flyover
    const f = exhibit ? 1 : clamp(width / 1160, .53, 1)
    const focal = exhibit?.lens ?? 600 * f * (replay?.zoom ?? 1)
    const boom = seat?.rear ?? Math.max(6.5, 9.2 * f)
    const skyline = seat?.horizon ?? Math.max(66, raceHorizon(camera, air))
    const rig = chaseFrame(camera.chase, width, focal, boom, skyline, 330, camera)
    const lens = rig?.lens ?? focal
    const rear = rig?.rear ?? boom
    const world = rig?.orbit && projector(w, p, camera, lens, width, air, stabilizeChase(null, 0), rig)
    const yaw = world?.yaw ?? 0
    // The camera follows some of the rise so vertical input stays visible.
    // Follow the actual lens through the waterline, including between views.
    const lift = (hoverHeight(p) + (line?.lift ?? 0)) * .79
    const chase = (rig?.eye ?? 330 * rear / lens) + air * 100 * rear / lens + lift
    const altitude = (seat ? seat.eye + (chase - seat.eye) * (flyover?.land ?? 0) : chase) + (replay ? lift : 0)
    const wet = diveState(track, depth, world?.rear ?? rear, 0, world?.eye ?? altitude)[0]
    const horizon = rig?.horizon ?? skyline
    camera.immersion = wet
    const t = tick
    if (wet < 1) {
      if (cold[0] < 1) backdrop(c, track, width, horizon + air * 280, turn, t, 0, yaw)
      c.globalAlpha = 1 - air
      if (air < 1 && cold[0] < 1) {
        groundDetail(c, terrainKind[id], width, horizon, depth, turn + yaw * 630 / Math.PI, t, skyLights[track.circuit])
        skyTraffic(id, width, horizon, turn, t, w.seed % 1573, (...args) => sprite(c, ...args), yaw)
      }
      c.globalAlpha = 1
      if (cold[0]) {
        c.globalAlpha = cold[0]
        backdrop(c, track, width, horizon, turn, t, cold[1], yaw)
        c.globalAlpha = 1
      }
      if (air) {
        c.globalAlpha = air
        rect(c, gradient(c, horizon, 510, '#cbecff00', '#abeaffdd', '#d7f7ff'), 0, 0, width, 720)
        c.globalAlpha = 1
      }
    }
    if (wet) {
      c.globalAlpha = wet
      rect(c, gradient(c, 0, 720, '#78f4ff', '#074772', '#07173c'), 0, 0, width, 720)
      const glow = gradient(c, 0, 550, '#ffffff44', '#ffffff00')
      for (let i = 0; i < 14; i++) {
        const x=mod(i*531 + turn + 24*Math.sin(t*.021+i), width + 180) - 90
        poly(c,glow,x,0,x+67,0,x-56,550,x-138,550)
      }
      c.globalAlpha = 1
    }
    const reach = sight - wet * (sight - 105) - cold[0] * (sight - 127)
    let names
    if (world) {
      world.immersion = wet
      softwareScene ??= createSoftware(document, studio)
      names = softwareScene(c, w, p, width, horizon, world, art, t, Math.max(air, cold[0]), camera, reach, viewScale)
    } else names = ribbon(c, w, p, width, camera, lens, rear, altitude, horizon, wet, air, t, reach)
    if (wet) {
      c.globalAlpha = wet
      rect(c, gradient(c, 0, 720, '#77fffe40', '#0059aa25', '#002f7640'), 0, 0, width, 720)
      c.globalAlpha = 1
    }
    const light=lightAt(track,p.d,p.dazzle),weather=frontAt(track,p.d)
    if(light.shade)rect(c,'rgba(0,8,30,'+light.shade*(world ? .36 : .69)+')',0,0,width,720)
    if(weather){
      const type=weatherTypes[weather.type]
      c.globalAlpha=(1-conditions(track,p.d,tick).range/80)*.52*(1-light.shade)
      rect(c,'#'+type.haze.toString(16).padStart(6,'0'),0,0,width,720)
      c.globalAlpha=1
    }
    if(light.exit)rect(c,'rgba(255,249,230,'+light.exit*.77+')',0,0,width,720)
    return names
  }
  // Faces are queued until the end of this view. Separate gates in the
  // same queue need distinct vertices, reused by the next view.
  const gatePoints = []
  function ribbon(c, w, p, width, camera, lens, rear, altitude, horizon, wet, air, t, reach) {
    const { line, range, flyover, replay } = camera
    const { track, tick } = w, { id, length } = track
    const depth = p.d
    const { path, start, project, cameraLift } = ribbonView(track, p, width, camera, lens, rear, altitude, horizon)
    function locate(r){
      const pt=project(r.d), q=r===p ? line : riderLine(track,r)
      if(!q){
        pt.y-=deckLift(track,r.d)*pt.s
        return [pt,gapAt(track,r.d)?{...r,overGap:true}:r]
      }
      pt.x += pt.s * q.center
      pt.y -= (q.y + q.lift) * pt.s
      const deploy = deployment(junction(track, r.d), r.d)
      return [pt, { ...r, x:r.x*q.scale, deploy }]
    }
    const pixels = c.getTransform().d
    const names = []
    const objects = []
    const put = (d, draw) => { if (d <= depth + reach) objects.push({ d, draw }) }
    const layout = environment(track, w.seed)
    let painter, props, gates = 0
    const geometry = () => painter ??= forkPainter(c, width, horizon, lens, path, project, t)
    const trackside = () => props ??= ribbonProps(geometry(), put, depth - rear, cameraLift, layout)
    for (let i = path.length - 2; i >= 0; i--) {
      const a = path[i],
        b = path[i + 1],
        z = a.d
      if (z > depth + reach) continue
      const finish = mod(z, length) < 3
      const fork = a.route
      const gap=gapAt(track,z,rampLength)
      if (fork?.kind === glacier) {
        paintGlacier(c, w, p, fork, a, b, pixels, t, width, snowBrush)
        continue
      }
      if (fork && !fork.kind) {
        forkRoad(c, w, p, fork, a, b, pixels, width, geometry().structures)
        continue
      }
      if (fork) {
        for (const lane of paths(fork)) {
          const projected = q => {
            const k = channel(fork,q.d,lane)
            const lift = lane === sky ? skyLift(fork,q.d) : lane === water ? -3.6*airborne(fork,q.d) : 0
            return { d:q.d, x:q.x+q.s*k.center, y:q.y-q.s*(k.y+lift), s:q.s*k.scale }
          }
          const left = projected(a), right = projected(b)
          const hue = routeColor(lane)
          const i = (z - fork.start) / 3
          if (lane === sky && z >= fork.start + 9 && z < fork.end - 9) {
            if (air && i%5===1) {
              const cloud = cached('mist', 256, 128, c=>{
                const shade = c.createRadialGradient(128,64,21,128,64,123)
                shade.addColorStop(0,'#ffffffdf')
                shade.addColorStop(1,'#edfbff00')
                c.scale(1, .5)
                oval(c,shade,128,125,121)
              })
              const w = left.s*(11+4*Math.sin(i))
              c.globalAlpha = air
              c.drawImage(cloud,left.x-w+left.s*13*Math.cos(i+t*.004),left.y+left.s*4,2*w,w)
              c.globalAlpha = 1
            }
            if (streamActive(fork,z)) {
              if (i % 5 === 0) {
                const edge = !openEdge(fork,z) ? yellow : p.tether ? ice : '#ff4659'
                for (const sign of sides) {
                  const x = left.x + sign*left.s*roadHalfWidth, y = left.y
                  oval(c, edge, x, y, left.s*.43)
                  oval(c, 'white', x, y, left.s*.21)
                }
              }
              for (const q of [left, right]) {
                q.x += jet(fork,q.d,tick)*q.s*roadHalfWidth
                q.y -= jetLift(fork,q.d,tick)*q.s
              }
              const color = p.stream >= streamGoal ? ice : yellow
              strip(c, left, right, -.13, .13, color, .22)
              if (i % 10 === 0) {
                put(z, () => {
                  oval(c, '#fdfaf207', left.x, left.y-1.55*left.s,
                    left.s*jetRadius*roadHalfWidth, left.s*jetHeight)
                  c.lineWidth = .34*left.s
                  c.strokeStyle = color
                  c.stroke()
                  c.lineWidth = .1*left.s
                  c.strokeStyle = '#fff'
                  c.stroke()
                })
              }
            }
            continue
          }
          const dive = lane === water
          const shade = dive ? '#0a7284' : '#145685'
          strip(c,left,right,-8.02,8.02,shade)
          terrainTexture(c,dive ? 3 : roadMaterial(track,z),left,right,-8,8,-8,8,.53,pixels)
          for (const s of sides) {
            strip(c,left,right,7.08*s,7.82*s,hue)
            if (i%3 === 0) strip(c,left,right,7.3*s,7.58*s,'white')
          }
          if (dive && wet) {
            c.globalAlpha = wet
            const side = i%2 ? 1 : -1
            for (const s of sides) {
              strip(c,left,right,7.82*s,42*s,'#0f6070')
              const lip = q => q.y - q.s * (7+2*Math.sin(q.d*.27+s))
              poly(c,'#0a3c64',left.x+s*8*left.s,left.y,right.x+s*8*right.s,right.y,
                right.x+s*16*right.s,lip(right),left.x+s*16*left.s,lip(left))
            }
            if (i%9 === 2) {
              for (let j = 0; j < 4; j++) {
                const s=left.s, f=t*.023+i
                const x=left.x+s*side*(8+j+Math.sin(f))
                const y=left.y-s*(8+j*.84+Math.sin(f+j))
                const color=j%2?'#ffc750':'#30eefe'
                oval(c,color,x,y,s*.8,s*.39)
                poly(c,color,x+.55*s*side,y,x+1.12*s*side,y-s*.47,x+1.12*s*side,y+s*.47)
                oval(c,ink,x-.43*s*side,y-.09*s,.134*s)
              }
            }
            c.globalAlpha = 1
          }
          if (dive && i%3 === 0) {
            const x = left.x + (i%2 ? 1 : -1)*left.s*8.8
            for (let j=0; j<3; j++) {
              const y = left.y - left.s*mod(t*.045 + j*2.1 + z, 7)
              oval(c, '#a5faff77', x+left.s*Math.sin(i+j+t*.08), y, left.s*(.16+.09*j))
            }
          }
        }
        continue
      }
      if(gap){
        if(z<gap.start){
          const ramp=q=>({...q,y:q.y-deckLift(track,q.d)*q.s})
          strip(c,ramp(a),ramp(b),-8,8,z%6?'#16588c':'#ffb020')
        }else if(z+3===gap.end)strip(c,a,b,-9,9,ice)
        else strip(c,a,b,-10,10,'#0c1b35')
        continue
      }
      if (a.y > b.y) {
        road(c, a, b, z, track, finish, tick, pixels)
        paintPeril(c, a, b, track, tick)
      }
      const tunnel = tunnelAt(track,z)
      if(tunnel){
        const rim = id%2 ? '#ffe997' : ice
        for (const s of sides) {
          poly(c,'#112b54',a.x+s*a.s*9.3,a.y,b.x+s*b.s*9.3,b.y,
            b.x+s*b.s*9.3,b.y-b.s*7,a.x+s*a.s*9.3,a.y-a.s*7)
          strip(c,a,b,s*8.9,s*9.3,z%12 === 0 ? rim : '#184f92',.68)
        }
        strip(c,a,b,-9.3,9.3,'#09163a',7)
        if ((z-tunnel.start)%12===0) {
          c.strokeStyle = rim
          c.lineWidth = a.s*.26
          c.beginPath()
          c.moveTo(a.x-9.3*a.s,a.y)
          c.lineTo(a.x-9.3*a.s,a.y-7*a.s)
          c.lineTo(a.x+9.3*a.s,a.y-7*a.s)
          c.lineTo(a.x+9.3*a.s,a.y)
          c.stroke()
        }
        continue
      }
      const section = mod(z, length)
      if (gateAt(track, z) && !reserved(track, z, 4)) {
        trackside().gate(w, z, t, gatePoints[gates] ??= [])
        gates++
      }
      if (z < depth - rearSight) continue
      if (section % gateSpacing < standLength && z % 6 === 0) {
        const side = z % 12 === 0 ? -1 : 1
        put(z, () => crowd(c, a, side, t, z / 6))
      }
      if (z % 18 === 0 && Math.abs(curve(track, z)) > 0.47)
        put(z, () => hint(c, a, Math.sign(curve(track, z))))
    }
    const land = track.circuit >= 6 && landmarks(track, layout)
    if (land) {
      const draw = trackside()
      renderRuns(draw, draw.world, w, p, start, t, land.route)
    }
    visibleSites(land || layout, length, depth - 1, depth + reach, (site, d) => {
      if(reserved(track,d,site.radius+2))return
      const q = project(d)
      const x = q.x + q.s * site.side * site.x
      const h = q.s * site.height
      const y = q.y - q.s * layout.height(d, site.side, site.x)
      if (x < -h || x > width + h) return
      put(d, () => {
        oval(c, '#13234572', x, y, h * 0.51, h * 0.084)
        if (site.kind === 'garden') greenery(c, id, site.index, x, y, h)
        else c.drawImage(roadside(id, site.index), x - h * 0.5, y - h * 0.94, h, h)
        if (track.circuit === 11) {
          const glow = cached('firefly', 48, 48, firefly)
          const phase = d + t*.025
          const r = q.s*(.83 + .23*Math.cos(phase))
          c.drawImage(glow, x + h*.43*Math.sin(.63*phase) - r, y - h*(.58 + .2*Math.cos(phase)) - r, 2*r, 2*r)
        }
      })
    })
    // Canvas draws sprites last. Fade out the other arm as the ridge
    // closes the sight line, then reveal its racers again at the merge.
    const station = (depth - start) / 3
    const near = Math.floor(station)
    const ridge = i => path[i].fork?.rise ?? 0
    const cover = line?.extra ? ridge(near) + (station - near) * (ridge(near + 1) - ridge(near)) : 0
    const laneVisibility = r => cover && r.route === -p.route ? 1 - cover : 1
    const show = o => {
      const alpha = laneVisibility(o) * objectVisibility(o, p)
      if (alpha) put(o.d, () => {
        c.globalAlpha *= alpha
        const [pt,actor]=locate(o)
        pickup(c, actor, pt, tick)
      })
    }
    visibleObjects(w, p, show)
    if (w.ball && !w.ball.burst && w.ball.d >= depth - 3 && w.ball.d < depth + sight) show(w.ball)
    let focus
    const axle = (pt, actor) => [
      (pt.x - width / 2) / pt.s + actor.x * roadHalfWidth,
      (horizon - pt.y) / pt.s + hoverHeight(actor),
      lens / pt.s,
    ]
    for (const driver of w.players) {
      if (driver.lob && laneVisibility(driver)) {
        const arc = flight(w, driver, (shots ??= [])[driver.id] ??= {})
        if (arc && arc.d >= start) put(arc.d, () => {
          const { draw, world } = geometry()
          draw.vectors = flaskVectors ??= []
          c.globalAlpha *= laneVisibility(driver)
          bottle(draw, world, arc)
        })
      }
      const r = visibleRacer(driver, p, rear, w.tick, replay)
      const alpha = r && laneVisibility(r)
      if (!alpha) continue
      put(r.d, () => {
        c.globalAlpha *= alpha
        const [pt,actor]=locate(r)
        if (r.d < depth) {
          focus ??= axle(...locate(p))
          c.globalAlpha *= racerVisibility(focus, axle(pt, actor))
          if (c.globalAlpha <= .004) return
        }
        if (r.finish && r !== p) c.globalAlpha *= r.coastAlpha
        const tag = labelVisibility(r, p, range, camera.nameplates) * c.globalAlpha
        racer(c, pt, actor, r === p || r.id === flyover?.seat, tick, names, w.players, track, tag)
      })
    }
    const wash = c.createLinearGradient(0, horizon - 40, 0, 720)
    wash.addColorStop(0, '#ffffff00')
    wash.addColorStop(0.12, ['#d2f9ff39', '#ffd29343', '#1e39f539'][terrainKind[id]])
    wash.addColorStop(0.18, '#5e8fde00')
    wash.addColorStop(1, '#12133355')
    rect(c, wash, 0, horizon - 40, width, 760 - horizon)
    objects.sort((a, b) => b.d - a.d)
    for (const entry of objects) {
      c.globalAlpha = visibility(entry.d - depth, reach)
      entry.draw()
    }
    c.globalAlpha = 1
    return names
  }
  const skyLights = daylight.map(({haze, trim, road, verge}) => trim && ({
    haze: hex(haze), trim: hex(trim), road: hex(road), verge: hex(verge),
  }))

  function firefly(ctx) {
    const halo = ctx.createRadialGradient(24,24,0,24,24,24)
    halo.addColorStop(0, '#ffffe4')
    halo.addColorStop(.17, skyLights[11].trim)
    halo.addColorStop(1, '#c3ff4c00')
    rect(ctx, halo, 0, 0, 48, 48)
  }
  function portrait(c, skin, x, y, r) {
    const face = cached('face' + skin, 160, 160, (ctx) => {
      oval(ctx, ink, 80, 81, 79)
      oval(ctx, 'white', 80, 78, 76)
      oval(ctx, gradient(ctx, 6, 140, '#fff69b', '#ffbf16', '#ff7317'), 80, 78, 70)
      ctx.clip()
      ctx.drawImage(headshot(skin), 7, 6, 146, 146)
    })
    c.drawImage(face, x - r, y - r, 2 * r, 2 * r)
  }
  function position(c, w, p, slot, rank, lap, { edge, nameEnd }, pulse, lapPulse, local, camera) {
    const count = w.players.length
    // Reserve room throughout the field so position changes never move
    // the denominator or let a two-digit rank touch the portrait.
    const extra = count >= 10 ? 26 : 0
    c.save()
    const fit = Math.min(1, (edge - 203) / (228 + extra))
    c.scale(fit, 1)
    plate(c, 42, 24, 159 + extra, 55, yellow)
    stripe(c, 208 + extra, 24, 6, 55, yellow)
    portrait(c, p.skin, 60, 52, 40)
    driverBadge(c, 60, 86, driverLabel(p, local), yellow)
    enamel(c, rank, 127 + extra / 2, 56, (rank > 9 ? 49 : 61) + pulse * 8)
    label(c, suffix(rank), 159 + extra, 42, 21, yellow)
    label(c, '/ ' + count, 176 + extra, 63, 19)
    if (slot) {
      label(c, p.name, 92, 98, 20, 'white', 'left', 5, false, nameEnd / fit - 92)
    }
    c.restore()
    // Reuse the lap panel briefly, keeping the road and finish clock clear.
    plate(c, edge - 194, 24, 182, 48, camera ? yellow : ice)
    if (camera) label(c, camera, edge - 98, 48, 24, yellow, 'center', 0, false, 160)
    else {
      flag(c, edge - 173, 36, 5.4)
      label(c, tr(words.mapLap).toUpperCase(), edge - 115, 49, 18, 'white', 'center', 0, false, 56)
      label(c, lap, edge - 69, 51, 42 + lapPulse * 8, yellow)
      label(c, '/ ' + w.laps, edge - 33, 54, 22)
    }
    if (w.deadline && !p.finish) {
      plate(c, edge - 170, 72, 148, 34, '#ff6b71')
      label(c, tr(words.hudFinishCountdown, finishSeconds(w)), edge - 92, 88, 19, 'white', 'center', 0, false, 134)
      return
    }
    const time = formatTime(Math.max(0, p.finish || w.tick))
    plate(c, edge - 170, 72, 148, 34, '#ffffff6b')
    c.save()
    c.translate(edge - 147, 88)
    arc(c, 8, 0, tau, 2.5, ice)
    rect(c, ice, -3, -13, 6, 3)
    rect(c, 'white', -1, -5, 2, 6)
    rect(c, 'white', 0, -1, 4, 2)
    // Align proportional digits in fixed columns so the hundredths never shift the clock.
    const offset = clockColumns.length - time.length
    label(c, time[0], clockColumns[offset], 0, 22, 'white', 'center', 0, false)
    for (let i = 1; i < time.length; i++) c.fillText(time[i], clockColumns[offset + i], 0)
    c.restore()
  }
  function gauge(c, w, p, bottom, mode) {
    const drift = p.charge || (p.slide > 0.45 && !p.boost)
    if (!mode && !drift) return
    mark(0, bottom - 182, 212, 204)
    const speed = Math.round(p.v * 3.6)
    const color = p.boost ? ice : yellow
    const energy = p.boost ? p.boost / hz : p.draft > 3 ? p.draft / draftThreshold(w, p) : 0
    c.save()
    c.translate(105, bottom - 80)
    let needle
    if (mode === 2) needle = gaugeDial(c, w, p, speed, color, energy)
    else if (mode === 1) {
      plate(c, -80, -25, 146, 56, color)
      label(c, speed, -29, 6, 38)
      label(c, tr(words.hudSpeedUnit), 38, 8, 16, color, 'center', 0, false)
      if (energy) stripe(c, -80, 25, 146 * Math.min(1, energy), 6, ice)
    }
    if (drift) {
      const primed = p.charge > driftThreshold
      const hue = primed ? ice : yellow
      plate(c, -74, 47, 139, 36, '#7490b1')
      label(c, primed ? tr(words.hudDriftRelease) : tr(words.drift).toUpperCase(), 0, 62, 17, hue, 'center', 0, false)
      stripe(c, -74, 76, 139 * p.charge, 7, hue)
      stripe(c, -76 + 139 * driftThreshold, 73, 4, 13, 'white')
      if (p.charge >= 1) glint(c, 65, 79, 10)
    }
    if (needle !== undefined) {
      c.rotate(needle)
      poly(c, ink, 51, 0, 82, -10, 82, 10)
      poly(c, 'white', 57, 0, 80, -7, 80, 7)
    }
    c.restore()
  }
  function gaugeDial(c, w, p, speed, color, energy) {
    const begin = Math.PI * 0.77,
      sweep = Math.PI * 1.46
    const normal = cruiseSpeed(p.car, w.power)
    const angle = begin + sweep * clamp(p.v / (1.5 * normal), 0, 1)
    const dial = cached('dial', 380, 380, (ctx) => {
      ctx.translate(190, 190)
      ctx.scale(2, 2)
      const glow = ctx.createRadialGradient(0, 0, 27, 0, 0, 92)
      glow.addColorStop(0, '#06102bc9')
      glow.addColorStop(0.75, '#08122c88')
      glow.addColorStop(1, '#0d124400')
      oval(ctx, glow, 0, 0, 94)
      arc(ctx, 69, begin - 0.02, begin + sweep + 0.02, 13, '#07142dad')
      arc(ctx, 69, begin, begin + sweep, 8, '#e4f1ff70')
      arc(ctx, 69, begin + sweep * 0.8, begin + sweep, 8, '#ff455da6')
      ctx.rotate(begin)
      for (let i = 0; i <= 30; i++) {
        const major = i % 3 === 0
        rect(ctx, i > 23 ? '#ff8189' : 'white', major ? 52 : 57, -1, major ? 9 : 4, major ? 2.6 : 1.5)
        ctx.rotate(sweep / 30)
      }
    })
    c.drawImage(dial, -95, -95, 190, 190)
    arc(
      c,
      69,
      begin,
      angle,
      9,
      gradient(c, -65, 120, p.boost ? 'white' : '#fff041', p.boost ? ice : '#ff9611')
    )
    if (energy) {
      arc(c, 80, begin, begin + sweep, 6, '#09164f88')
      arc(c, 80, begin, begin + sweep * Math.min(1, energy), 5, ice)
    }
    label(c, speed, -2, 3, 49, 'white', 'center', 5)
    label(c, tr(words.hudSpeedUnit), 0, 32, 17, color, 'center', 3, false)
    return angle
  }
  // Keep the gap in race distance even as the two markers wrap across the line.
  function rivalGap(c, p, order, rank, x, y, local) {
    const ahead = order[rank - 2]
    const next = ahead?.finish ? null : ahead
    const target = next ?? order[rank]
    if (!target) return
    mark(x - 25, y - 24, 153, 62)
    const tone = next ? yellow : ice
    const band = cached('gap' + tone, 366, 114, (ctx) => {
      ctx.scale(3, 3)
      plate(ctx, 0, 0, 111, 34, tone)
    })
    c.save()
    c.translate(x, y)
    c.drawImage(band, -3, -17, 122, 38)
    portrait(c, target.skin, 0, 0, 20)
    driverBadge(c, 0, 19, driverLabel(target, local), target.bot ? silver : ice)
    const gap = Math.abs(target.d - p.d)
    const distance = gap < 1 ? tr(words.hudCloseGap)
      : gap > 999 ? tr(words.kilometers, decimal(gap / 1000)) : tr(words.meters, Math.round(gap))
    label(c, distance, 54, 1, 19, 'white', 'center', 0, false)
    c.translate(97, 0)
    c.scale(1, next ? 1 : -1)
    poly(c, tone, -7, 2, 0, -6, 7, 2, 7, 7, 0, 0, -7, 7)
    c.restore()
  }

  function prizeDisc(c, item, x, y, r, pulse, order = 1) {
    c.save()
    c.translate(x, y)
    const k = (r / 44) * (1 + .085 * pulse)
    c.scale(k, k)
    oval(c, ink, 0, 2, 45)
    oval(c, order > 1 ? ice : 'white', 0, 0, 43)
    oval(c, order > 1 ? '#173968' : gradient(c, -40, 80, '#fff8c4', yellow, '#f88d00'), 0, 0, 40)
    if (item === tournis)
      c.drawImage(cached('bottle', 180, 180, ctx => bottleIcon(ctx, 90, 90, 180)), -38, -38, 76, 76)
    else {
      const tile = itemTile(item)
      prize(c, tile, 0, 0, tile === item ? 80 : 75, tile === item ? art.rewards : art.powers)
    }
    if (order > 1) {
      oval(c, ink, 27, -25, 17)
      label(c, order, 27, -24, 26)
    }
    if (pulse > 0) glint(c, -26, -28, 17 * pulse)
    c.restore()
  }

  function awardCue(c, p, age, y) {
    // Firing an item and collecting its replacement can share a tick.
    const first = !p.reserve || (p.fx !== 'reserve' && p.activeSince === p.pickup)
    const bonus = first ? p.item : p.spare || p.reserve
    const pair = first && p.reserve
    const color = first ? yellow : ice
    const caption = pair ? tr(words.hudDoubleItem) : first ? tr(words.item).toUpperCase() : tr(words.hudInReserve)
    c.save()
    c.translate(0, y + 5 + 6 * Math.max(0, 1 - age / 9) ** 2)
    c.globalAlpha *= clamp((hz - age) / 12, 0, 1)
    plate(c, -109, -27, 218, 54, color)
    prizeDisc(c, bonus, -95, 0, 30, pulseAt(age, 20))
    if (pair) prizeDisc(c, pair, -54, 3, 22, 0, 2)
    const center = pair ? 36 : 20
    label(c, caption, center, -12, 15, color, 'center', 0, false, pair ? 126 : 158)
    label(c, items[bonus], center, 9, 24, 'white', 'center', 0, true, pair ? 126 : 158)
    c.restore()
  }

  // Hold the active item in one place. Only the new slot pops on pickup,
  // and the next item gets the same emphasis when promoted from reserve.
  function inventory(c, p, tick, x, y, key, stack, k) {
    c.save()
    c.translate(x, y)
    const pulse = pulseAt(tick - p.pickup, 26)
    const ready = bonusReady(p)
    const h = inventoryHeight(stack)
    c.scale(k, k)
    mark(x - (stack ? 204 : 348), y - h - 4, stack ? 212 : 356, h + 12)
    if (p.reserve) {
      if (!stack) {
        plate(c, -318, -147, p.spare ? 188 : 124, 68)
        label(c, tr(words.hudNextItem), -273, -119, 17, ice, 'center', 0, true, 62)
      }
      prizeDisc(c, p.reserve, stack ? -36 : -211, stack ? -151 : -121, 27, p.spare ? 0 : pulse, 2)
      if (p.spare) prizeDisc(c, p.spare, stack ? -36 : -146, stack ? -93 : -121, 27, pulse, 3)
    }
    const left = stack ? -96 : -218
    const prompt = stack ? -22 : -29
    const tone = ready ? yellow : silver
    plate(c, -inventoryWidth(stack), stack ? -67 : -89, stack ? 181 : 264, stack ? 63 : 85, tone)
    label(c, items[p.item], left, stack ? -50 : -65, stack ? 24 : 30, 'white', 'center', 0, true, stack ? 160 : 184)
    if (ready) {
      const span = stack ? 84 : 94
      c.fillStyle = yellow
      c.beginPath()
      c.roundRect(left - span, prompt - 14, span, 27, 7)
      c.fill()
      label(c, key, left - span / 2, prompt, stack || key.length > 8 ? 18 : 20, ink, 'center', 0, false, span - 8)
      label(c, itemVerbs[p.item], left + span / 2, prompt, stack ? 18 : 20, yellow, 'center', 0, false, span - 6)
    } else {
      label(c, tr(words.hudItemWait), left, prompt, 19, silver, 'center', 0, false)
      c.globalAlpha = .6
    }
    prizeDisc(c, p.item, stack ? -126 : -66, stack ? -126 : -65, 54, pulseAt(tick - p.activeSince, 26))
    c.restore()
  }
  // DOM controls are in CSS pixels. Reserve them only in their own viewport.
  let margins
  function insets(touch, lesson) {
    const panel = touch && document.getElementById('touch')
    const visible = panel && !panel.hidden
    const camera = visible && !lesson
    if (!margins || margins.w !== window.innerWidth || margins.h !== window.innerHeight ||
        margins.visible !== visible || margins.camera !== camera) {
      const tools = document.querySelector(camera ? '#tools [data-go=camera]' : '[data-go=pause]').getBoundingClientRect()
      margins = {
        w: window.innerWidth,
        h: window.innerHeight,
        visible,
        camera,
        right: tools.width ? window.innerWidth - tools.left : 0,
        toolsBottom: tools.bottom,
        bottom: visible ? window.innerHeight - panel.getBoundingClientRect().top : 0,
      }
    }
    return margins
  }

  const changes = new WeakMap()
  const pens = { ink, silver, yellow, ice, label, plate, gradient, stripe, oval, glint, raceLabel }
  function hud(c, w, p, width, slot, touch, settings, pad, local, camera, order) {
    const { speedometer = visualDefaults.speedometer } = settings
    const seat = slot === 2 ? 1 : 0
    const { tick, track } = w
    const rank = order.indexOf(p) + 1
    const lap = clamp(1 + Math.floor(p.d / track.length), 1, w.laps)
    let prev = changes.get(p)
    if (!prev) {
      prev = { rank, lap, pass: -999, line: -999, camera: 0, viewUntil: -Infinity }
      changes.set(p, prev)
    }
    if (prev.rank !== rank) prev.pass = tick
    if (lap > prev.lap) prev.line = tick
    if (camera !== prev.camera) {
      prev.camera = camera
      prev.viewUntil = tick + 1.25 * hz
    }
    prev.rank = rank
    prev.lap = lap
    const pulse = pulseAt(tick - prev.pass, 20)
    const since = Math.max(0, tick - prev.line)
    const lapPulse = pulseAt(since, 30)
    const horizontal = slot && window.innerWidth < window.innerHeight
    const cssHeight = window.innerHeight / (horizontal ? 2 : 1)
    const area = insets(touch, w.lesson)
    const right = !slot || slot === (horizontal ? 1 : 2) ? area.right : 0
    const layout = hudLayout(width, cssHeight, right, area.bottom, settings, w.lesson, area.toolsBottom)
    const { scale, W, H, edge, bottom, narrow, overhead, mapX, mapTop, mapWidth, belt } = layout
    c.save()
    c.scale(scale, scale)
    const header = overhead && tick > 42 ? mapTop + mapWidth / 2 + 42 : narrow ? 150 : 49
    const view = tick < prev.viewUntil && cameraNames[camera]
    unit *= scale
    if (!w.lesson) {
      // Split-screen names share a row with the clock and event hints.
      mark(0, 0, slot ? W : 256, slot ? 144 : 116)
      if (!slot) mark(edge - 214, 0, 226, 122)
      position(c, w, p, slot, rank, lap, layout, pulse, lapPulse, local, view)
    }
    let itemScale = 0
    if (!p.finish) {
      gauge(c, w, p, bottom, speedometer)
      if (p.item) {
        const key = touch ? tr(words.item).toUpperCase() : controls.itemLabel(seat, pad)
        itemScale = inventoryScale(W, belt, header, narrow)
        inventory(c, p, tick, W - 16, belt, key, narrow, itemScale)
      }
    }

    if (w.lesson) {
      w.lesson.draw(c,W,H,touch,pens)
      c.restore()
      return
    }
    if (tick > 42) {
      if (mapWidth) {
        mark(mapX - 8, mapTop - 8, mapWidth + 16, mapWidth / 2 + 16)
        minimap(c, w, p, mapX, mapTop, mapWidth, pens)
      }
      if (!p.finish && (settings.rivalGap ?? visualDefaults.rivalGap)) {
        const gapY = narrow ? [72, 150, 207][speedometer] : 34
        rivalGap(c, p, order, rank, narrow ? 57 : 230, bottom - gapY, local)
      }
    }
    c.translate(W / 2, 0)
    if (tick <= 42) {
      if (tick < 0) {
        label(c, circuits[track.circuit].toUpperCase(), 0, header + 4, 37, 'white', 'center', 6)
        if (!touch) {
          plate(c, -126, bottom - 41, 242, 40, yellow)
          label(
            c,
            settings.aids?.[seat]?.autoGas
              ? tr(words.hudAutoAccelerate)
              : tr(words.hudAccelerateKey, raceLabel(seat, 'gas', pad, !!slot)),
            0,
            bottom - 22,
            18,
            'white',
            'center',
            0,
            false,
            216
          )
        }
      }
      c.translate(0, Math.max(header + 84, H * 0.26))
      const size = narrow ? 0.73 : 0.95
      c.scale(size, size)
      startLights(c, tick)
    } else if (p.finish) {
      if (w.done) {
        c.restore()
        return
      }
      const titleY = Math.max(175, header + 25, H * 0.24)
      enamel(c, tr(words.hudFinish), 0, titleY, 78)
      label(
        c,
        w.deadline
          ? tr(words.hudWaitingCountdown, finishSeconds(w))
          : tr(words.hudWaitingForDrivers),
        0,
        titleY + 55,
        23,
        'white',
        'center',
        5,
        false
      )
    } else {
      const next = nextEvent(track, tick)
      const event = next && next.start - tick < 120
      let offset = 0
      const route = routeCard(c, w, p, header, H, W, touch, pens, slot, pad)
      if(route!==null)offset=route
      else if (event) offset = eventCard(c, next, tick, header)
      else if (since < 90) {
        offset = 74
        c.save()
        c.globalAlpha = clamp((90 - since) / 16, 0, 1)
        c.translate(-160 * Math.max(0, 1 - since / 12) ** 3, 0)
        enamel(c, lap === w.laps ? tr(words.hudFinalLap) : tr(words.mapLapNumber, lap).toUpperCase(), 0, header + 15, narrow ? 48 : 59)
        c.restore()
      }

      const notice = p.route === glacier && p.fx === 'ice' ? p.frost && feedback.frost : feedback[p.fx]
      const age = tick - p.stamp
      const picked = tick - p.pickup
      if (offset) mark(0, header - 62, W, offset + 118)
      const y = Math.max(header + (offset || 27), H * 0.22)
      const span = cueWidth(layout, itemScale, y)
      let cue = true
      const stunt=trickCue(p)
      const incoming = incomingBottle(w, p)
      if (incoming) {
        plate(c, -119, y - 23, 226, 46, '#ed91ff')
        prizeDisc(c, tournis, -94, y - 4, 25, 0)
        label(c, tr(words.hudDizzyIncoming), 21, y - 3, 22, 'white', 'center', 0, true, 162)
        stripe(c, -68, y + 12, 162 * incoming / tossTicks, 5, '#ef9bff')
      }else if(stunt){
        const text = stunt.held ? tr(words.hudStuntRelease) : touch ? tr(words.hudStuntDrift) : raceLabel(seat, 'drift', pad, !!slot)
        const hue=stunt.perfect?yellow:ice
        plate(c,-141,y-18,268,36,hue)
        label(c,text,-78,y,19,hue,'center',0,false,98)
        stripe(c,-22,y-4,139,8,'#55769c')
        stripe(c,-22+139*stunt.start,y-4,139*(stunt.end-stunt.start),8,yellow)
        stripe(c,-25+139*stunt.progress,y-10,6,20,'white')
      } else if (p.item && !p.rescue && p.pickup && picked >= 0 && picked < hz &&
        p.activeSince <= p.pickup && (!notice || p.stamp < p.pickup)) {
        awardCue(c, p, picked, y)
      } else if (age >= 0 && age < 40 && notice && !p.rescue) {
        const message = tr(notice)
        c.globalAlpha = clamp((40 - age) / 8, 0, 1)
        const lift = y - age * 0.25
        if (p.fx === 'sky' || p.fx === 'drift' || p.fx === 'overflow')
          enamel(c, message.toUpperCase(), 0, lift, 36, '#62ffdf', '#0bc1ad', span)
        else label(c, message, 0, lift, 31, yellow, 'center', 6, true, span)
      } else if (
        track.rings?.some((o) => o.index === 0 && o.d > p.d && o.d - p.d < Math.max(47, p.v * 1.6))
      ) {
        label(c, tr(words.hudAimForRings), 0, y, 26, yellow, 'center', 5, true, span)
      } else if (route !== null && event && !p.rescue) {
        const warning = tick < next.start
        const remaining = (warning ? next.start : next.end) - tick
        const text = tr(words.hudEventCountdown, eventText(next)[0], Math.ceil(remaining / hz))
        label(c, text, 0, y, 20, warning ? ice : yellow, 'center', 5, false, span)
      } else if (!p.route && p.terrain === 0 && age > 40 && age < 100) {
        const key = touch ? touchKeys.drift : raceLabel(seat, 'drift', pad, !!slot)
        label(c, tr(words.hudSurfKey, key), 0, y, 23, ice, 'center', 4, false, span)
      } else cue = false
      if (cue) mark(0, y - 54, W, 100)
    }
    c.restore()
  }
  let gpu
  const interruptScene = () => gpu?.interrupt()
  const installed = new Set()
  const pending = []
  const failed = new Set()
  let driversDone = false, sharedFailed = false, passesDone
  const textures = decode(common)
  // Let the profile owner request the saved driver first. Direct imports
  // without a menu still prepare the full studio with its default order.
  const drivers = Promise.resolve().then(async () => {
    signal.throwIfAborted()
    await setupStudio()
    driversDone = true
  })

  function releaseRenderer() {
    gpu?.dispose()
    gpu = null
  }
  async function prepareScene() {
    signal.throwIfAborted()
    try {
      // Packing textures and dispatching world shaders need not wait
      // for the worker and the badge sheets in the portrait studio.
      Object.assign(art, { document, daylight, vehicle: createVehicle(reaction), pickup, hint, flag: snowFlag, traffic: skyTraffic, seams, material: roadMaterial })
      gpu = await createRenderer(canvas, art, textures, (fraction) => {
        passesDone = fraction
      }, studio, signal)
      // The session can end between publication and promise delivery.
      if (signal.aborted) releaseRenderer()
      signal.throwIfAborted()
    } catch (error) {
      signal.throwIfAborted()
      window.console.warn(error)
      gpu = null
    }
    // If WebGL is unavailable, the Canvas renderer needs no GPU stages.
    passesDone = 1
  }

  // Give the title a paint before starting the larger WebGL context.
  const raceRenderer = yieldFrame().then(yieldFrame).then(prepareScene)
  const ready = Promise.all([textures, drivers, raceRenderer]).then(
    () => {
      signal.throwIfAborted()
      // Canvas uses the storm atlas for glacier skies. Release its 12 MiB
      // source only after a successful upload. Context loss uses a gradient.
      if (gpu) art.tempest.close?.()
    },
    (error) => {
      sharedFailed = true
      throw error
    }
  )
  const sceneReady = (id = -1) => id < 0 ? installed.size === scenery.length : installed.has(regionFor(id))

  // Each unit is a prerequisite, not a timer. Two regions can be in
  // flight concurrently, including one the player has since left.
  function sceneProgress(id = -1) {
    const loaded = names => names.reduce((count, name) => count + Number(!!art[name]), 0)
    const imagesDone = loaded(common) / common.length
    let done = imagesDone + Number(driversDone) + Number(passesDone != null) + (passesDone || 0)
    let total = 4
    let broken = sharedFailed
    for (const [index, names] of scenery.entries()) {
      if (id >= 0 && index !== regionFor(id)) continue
      total++
      done += installed.has(index) ? 1 : loaded(names) / (names.length + 1)
      if (failed.has(index)) broken = true
    }
    const stage = broken ? 'failed' : sceneReady(id) ? 'ready'
      : imagesDone < 1 ? 'textures' : !driversDone ? 'drivers'
        : passesDone == null ? 'shaders' : passesDone < 1 ? 'warmup' : 'course'
    return { done, total, stage, retryable: broken && !sharedFailed }
  }
  function region(index) {
    if (!pending[index]) {
      failed.delete(index)
      pending[index] = Promise.all([ready, decode(scenery[index])])
        .then(async () => {
          signal.throwIfAborted()
          await gpu?.install(index)
          signal.throwIfAborted()
          installed.add(index)
        }).catch(error => {
          if (!signal.aborted) {
            failed.add(index)
            pending[index] = null
          }
          throw error
        })
    }
    return pending[index]
  }
  function loadScene(id = -1) {
    if (signal.aborted) return Promise.reject(signal.reason)
    return id < 0 ? Promise.all(scenery.map((_, i) => region(i))) : region(regionFor(id))
  }
  function view(...args) {
    try {
      return gpu.view(...args)
    } catch (error) {
      window.console.warn(error)
      releaseRenderer()
      return null
    }
  }
  // Only the WebGL overlay has a transparent background. Remember the
  // previous frame's bounds in device pixels, even over a seat or HUD
  // scale change. A negative count requests a whole-surface clear.
  const regions = []
  let painted = -1, left, top, unit, remaining
  function mark(x, y, width, height) {
    if (painted < 0) return
    remaining -= width * height * unit * unit
    if (remaining <= 0) {
      painted = -1
      return
    }
    regions[painted++] = Math.floor(left + x * unit) - 1
    regions[painted++] = Math.floor(top + y * unit) - 1
    regions[painted++] = Math.ceil(width * unit) + 3
    regions[painted++] = Math.ceil(height * unit) + 3
  }
  // The GPU showroom draws no overlays. A first look at the garage
  // shouldn't create or clear a second full-size drawing surface.
  let raceContext
  const context = () => raceContext ??= canvas.getContext('2d')
  function render(w, local, settings, touch, online = false, reel = null, pads = []) {
    if (signal.aborted) return
    const { width, height } = canvas
    const active = gpu?.frame(width, height, w.track, settings.definition)
    if (active && raceContext) {
      if (painted < 0) raceContext.clearRect(0, 0, width, height)
      else for (let i = 0; i < painted; i += 4)
        raceContext.clearRect(regions[i], regions[i + 1], regions[i + 2], regions[i + 3])
    } else if (!active && gpu) releaseRenderer()
    painted = -1
    if (w.exhibit) {
      const p = w.players[0]
      const camera = { ...cameraFor(w.track, p, settings), exhibit:w.exhibit }
      const size = (720 * width) / height
      if (!active || !view(0, false, false, w, p, size, camera)) {
        const c = context()
        c.save()
        c.scale(height / 720, height / 720)
        scene(c,w,p,size,camera,height / 720)
        c.restore()
      } else painted = 0
      return
    }
    const c = context()
    const start = w.tick + 3 * hz
    const f = start < 0 ? clamp(1 + start / flyoverTicks, 0, 1) : 1
    const fly = start < 0 ? shot(w, f, local[0], local.length === 2) : null
    // Share the circuit overview. The final editorial wipe reveals the
    // actual seat layout and countdown clock so poses, flags and scenery
    // continue moving through the handover at the first start light.
    const overview = fly && !fly.grid
    if (overview && active) gpu.preparePilots(w.players, local)
    const seats = overview ? [local[0]] : local
    const frame = overview ? { ...w, tick: start + flyoverTicks, players: [] } : w
    const split = seats.length === 2,
      horizontal = split && width < height
    const sw = horizontal || !split ? width : width / 2,
      sh = horizontal ? height / 2 : height
    const order = !fly && !reel && standings(w)
    if (active && !reel && !w.lesson && w.tick > 42) {
      painted = 0
      remaining = width * height
    }
    for (const [i, id] of seats.entries()) {
      left = horizontal ? 0 : i * sw
      top = horizontal ? i * sh : 0
      unit = sh / 720
      c.save()
      c.translate(left, top)
      c.beginPath()
      c.rect(0, 0, sw, sh)
      c.clip()
      c.scale(unit, unit)
      const viewport = (720 * sw) / sh
      const angle = fly && i ? shot(w, f, id, true) : fly
      const p = angle
        ? { d: angle.d, x: angle.x, route: angle.route ?? 0, v: 0, lateral: 0, boost: 0 }
        : w.players[id]
      const camera = cameraFor(w.track, p, settings, reel || w.lesson || overview ? undefined : i)
      camera.flyover = angle
      camera.replay = reel?.shot
      const pad = connected(i, pads, split)
      if (!reel && !overview) camera.chase = chaseView(w, i, settings, pad, angle?.grid)
      const tipsy = p.dizzy && !reel && !fly
      if (tipsy) {
        const amount = camera.chase?.movement ?? 1
        const yaw = sway(p, w.tick) * amount
        if (active) camera.sway = yaw
        else {
          // Roll the current Canvas view and its labels together. Sending yaw
          // into the orbit rig would switch renderers every time it hit zero.
          const ratio = Math.max(viewport / 720, 720 / viewport)
          const bank = Math.min(swayRoll, .12 / ratio)
          const zoom = 1 + bank * ratio * amount * fizzStrength(p)
          c.save()
          c.translate(viewport / 2, 360)
          c.rotate(-bank * yaw)
          c.scale(zoom, zoom)
          c.translate(-viewport / 2, -360)
        }
      }
      let names
      if (active) {
        names = view(i, split, horizontal, frame, p, viewport, camera)
        if (!names) {
          c.restore()
          // A target may fail to allocate even after the first view worked.
          // Restore the clip and paint every seat again without the GPU.
          return render(w, local, settings, touch, online, reel, pads)
        }
      } else names = scene(c, frame, p, viewport, camera, unit)
      if (fly) {
        c.restore()
        continue
      }
      if (!reel && w.tick > 42) nameplates(c, names, viewport, camera.nameplates === 1)
      if (tipsy && !active) c.restore()
      if (waterVisor(c,w,p,viewport,camera)) painted = -1
      if (airVisor(c,w,p,viewport,camera)) painted = -1
      if (roadVisor(c,w,p,viewport,camera)) painted = -1
      if (reel) overlay(c, reel, viewport, 720, formatTime(w.tick))
      else {
        if (p.finish) painted = -1
        if (effects(c, viewport, w.tick, p, camera)) painted = -1
        hud(c, w, p, viewport, split ? i + 1 : 0, touch, settings, pad, local, camera.chase?.index ?? 0, order)
      }
      c.restore()
    }
    if (split) {
      left = top = 0
      unit = 1
      const x = horizontal ? 0 : sw - 2, y = horizontal ? sh - 2 : 0
      const barWidth = horizontal ? width : 4, barHeight = horizontal ? 4 : height
      mark(x, y, barWidth, barHeight)
      rect(c, ink, x, y, barWidth, barHeight)
    }
    if (fly) flyover(c, w, width, height, f, online, touch, fly)
  }

  signal.addEventListener('abort', () => {
    releaseRenderer()
    raceContext = null
    softwareScene = undefined
    for (const layers of [cache, rearModels]) {
      for (const layer of layers.values()) layer.width = 0
      layers.clear()
    }
    rearBases.length = plates.length = pending.length = 0
    installed.clear()
    failed.clear()
  }, { once: true })
  return { render, interruptScene, loadScene, sceneReady, sceneProgress, ready }
}
