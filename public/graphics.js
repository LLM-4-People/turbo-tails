import { sides, tau } from './math.js'
import { instance } from './instance.js'
import * as words from './dictionary.js'
import { suffix, tr } from './i18n.js'
import { touchKeys } from './controls.js'
import { createChaseView } from './orbit.js'
import { cameraFor, cameraNames, createRaceView } from './camera.js'
import { createSoftware } from './software.js'
import { createHudLayout, cueBounds, cueRow, cueWidth, eventWidth, inventoryHeight, inventoryScale, inventoryWidth, nameRoom } from './hud-layout.js'
import { visualDefaults } from './visual-options.js'
import { itemTile } from './bonus.js'
import { bottleIcon } from './bottle.js'
import { fizzStrength, incomingBottle, sway, tossTicks } from './fizz.js'
import { minimap } from './minimap.js'
import { contestCue, gateScore, highlighted, objective, raceDistance, spectatorPanel } from './contest-hud.js'
import { spectatorFeeds, spectatorViews } from './spectate.js'
import { damage, mutationCue } from './impact.js'
import { impactTokens, mutationNotice, repairNotice } from './impact-hud.js'
import { worldCue } from './world-hints.js'
import { planRoute, routeCard } from './signs.js'
import { trickCue } from './tricks.js'
import { vaultCue } from './vault.js'
import { vaultGauge, vaultVisible } from './vault-hud.js'
import { createVehicle } from './vehicle.js'
import { lightAt } from './exposure.js'
import { conditions, weatherTypes, frontAt } from './weather.js'
import { waterVisor } from './visor.js'
import { airVisor } from './slipstream.js'
import { createRoadVisor } from './grit.js'
import { diveState } from './submerge.js'
import { glacierSky, pennant } from './blizzard.js'
import { skyView } from './stratosphere.js'
import { junction, glacier } from './branches.js'
import { overlay } from './replay.js'
import { flyover, shot } from './flyover.js'
import { createRenderer, panoramaPanels, skyFrame, skyTurn } from './gpu.js'
import { canyonCuts, canyonSample } from './illumination.js'
import { panoramaOverlap } from './shaders.js'
import { paintHorizon } from './world-sky.js'
import {
  terrainKind, flyoverTicks, fromSeed, mod, clamp, circuits, hz, sight, items, tournis,
  itemVerbs, bonusReady, events, nextEvent, driftThreshold, cruiseSpeed,
} from './track.js'
import { standings, draftThreshold, driverLabel } from './game.js'
import { common, scenery, regionFor, createArtwork } from './artwork.js'
import { clearApproach } from './world-art.js'
import { daylight, skyLights } from './vista.js'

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
function label(c, str, x, y, size, color = 'white', align = 'center', stroke = 0, display = true, maxWidth) {
  c.textAlign = align
  c.textBaseline = 'middle'
  c.font = display
    ? 'italic 900 ' + size + 'px Kanit, sans-serif'
    : '800 ' + size + 'px Outfit, sans-serif'
  if (stroke) {
    c.strokeStyle = ink
    c.lineJoin = 'round'
  }
  paintText(c, str, x, y, color, stroke, maxWidth)
}
function paintText(c, str, x, y, color, stroke, maxWidth) {
  if (stroke) {
    c.lineWidth = stroke
    if (maxWidth) c.strokeText(str, x, y, maxWidth)
    else c.strokeText(str, x, y)
  }
  c.fillStyle = color
  if (maxWidth) c.fillText(str, x, y, maxWidth)
  else c.fillText(str, x, y)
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
const plateShades = Symbol('HUD plate gradients')
const shades = () => []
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
  // Plates share fixed heights. Keep the gradient in local coordinates
  // so each seat can apply its own translation and HUD scale.
  const fills = instance(c, plateShades, shades)
  rect(c, fills[h] ??= gradient(c, 0, h, '#345781f4', '#122949ee', '#08152ff5'), 0, 0, width, h)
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
  paintText(c, text, x, y + depth, shade, size * 0.115, maxWidth)
  paintText(c, text, x, y, face, 0, maxWidth)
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
  const { headshot, setupStudio, yieldFrame } = studio
  const { connected, raceLabel } = controls
  const { art, decode } = createArtwork(window, signal)
  const roadVisor = createRoadVisor()
  let softwareScene, raceView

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
  const painting = {}
  function backdrop(c, track, width, horizon, turn, t, polar, yaw, bank, sky) {
    horizon = Math.max(40, horizon)
    const circuit = track.id
    const light = polar ? null : skyLights[track.circuit]
    const dunes = track.circuit === 7 && !polar
    // Match the misty cloud shelf in the desert shader. A late GPU loss
    // can leave the weather bitmap closed, so keep the regional sky usable.
    const row = polar || (dunes && art.tempest?.width ? 2 : 0)
    const id = row || circuit % 3
    const panorama = row ? art.tempest : circuit < 3 ? art.horizon : art.vistas
    // Cover the exposed corners when the camera banks.
    skyFrame(width, horizon, bank, 0, turn, painting)
    if (track.world && !polar) return paintHorizon(c, track.world, light, painting, width, yaw, t, panoramaPanels)
    const left = width / 2 - painting.edge
    const bleed = Math.abs(bank) * width / 2
    if (polar && !panorama.width) {
      rect(c, gradient(c, 0, 720, '#103172', '#98d7ee', '#60aeec'), left, -bleed, 2 * painting.edge, 720 + 2 * bleed)
      return
    }
    const height = horizon * 1.28
    const imgHeight = panorama.height / (row ? 6 : 3)
    const top = Math.round(imgHeight * id) + 3
    const crop = imgHeight * (dunes && row ? .63 : .94)
    // Keep the same painting through a turn. Only a seam needs a masked
    // copy, sampled at the original resolution to avoid a filtering jump.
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
      // Split only the visible part of the sunset at its scale changes.
      const cuts = !row && track.circuit === 1 ? canyonCuts : null
      for (let i = 0, start = u, x = a; start < v; i++) {
        const end = Math.min(v, cuts?.[i] ?? v)
        if (end <= start) continue
        const lo = cuts ? canyonSample(start) : start, hi = cuts ? canyonSample(end) : end
        const right = end === v ? b : a + (end-u) * painting.span
        c.drawImage(panel, lo * panel.width, blend ? 0 : top, (hi-lo) * panel.width,
          crop, width / 2 + x, -bleed, right - x, height + bleed)
        start = end
        x = right
      }
    })
    // Even at a low horizon, finish the fade before the painting ends.
    // Leave two units for filtering along the tilted edge.
    const overlap = 64, span = 720 - height + overlap
    const fade = Math.min(.13, (overlap - 2) / Math.max(1, span))
    const ground = c.createLinearGradient(0, height - overlap, 0, 720)
    ground.addColorStop(0, '#ffffff00')
    ground.addColorStop(fade, polar ? '#93c6ef' : light?.haze ?? ['#16bcdc', '#ca6435', '#512f84'][id])
    ground.addColorStop(1, polar ? '#567fc2' : light?.verge ?? ['#60ecd6', '#fc9962', '#080b31'][id])
    // The opaque scene hides the rest of the gradient. Preserve its
    // original stops and allow for the roll at both ends of the panel.
    const visible = sky + Math.abs(bank) * painting.edge - (height - overlap)
    rect(c, ground, left, height - overlap, 2 * painting.edge, Math.min(span + bleed, Math.max(0, visible)))
    if (light) {
      const hue = light.haze
      c.globalCompositeOperation = 'multiply'
      rect(c, dunes ? '#ceffff' : hue, left, -bleed, 2 * painting.edge, height + bleed)
      c.globalCompositeOperation = 'source-over'
      const zenith = track.circuit === 10 ? '#221633c2' : hue+'13'
      rect(c, gradient(c, 0, height, zenith, hue+'45', hue+'12'), left, -bleed, 2 * painting.edge, height + bleed)
      if (track.circuit === 9) {
        // Light catches in the folds of a moving curtain above the peaks.
        const ray = cached('aurora', 4, 96, ctx => {
          rect(ctx, gradient(ctx, 0, 96, '#249bd200', '#65ffef54', '#95fff6a0', '#65ffef00'), 0, 0, 4, 96)
        })
        c.globalCompositeOperation = 'lighter'
        for (let x = Math.floor(left / 6) * 6; x < width - left; x += 6) {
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
          c.moveTo(left, height)
          for (let x = Math.floor(left / 12) * 12; x <= width - left + 12; x += 12) {
            const u = (x + offset) * .011 + 2.6 * j
            c.lineTo(x, horizon * (.71 + j*.14 + .12*Math.sin(u + 7*yaw) + .048*Math.sin(1.54*u + 11*yaw)))
          }
          c.lineTo(width - left, height)
          c.fillStyle = gradient(c, 0, height, hue, j ? '#ffcc6d' : '#f5bd7f', '#c26931')
          c.fill()
        }
      }
    }
  }
  // Mirror the backdrop tile in both directions to hide repeat seams.
  function tile(index) {
    return cached('tile' + index, 420, 420, (c) => {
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
    })
  }
  function groundDetail(c, id, width, horizon, depth, turn, t, light, bottom) {
    const top = horizon * 1.11
    if (bottom <= top) return
    const water = id === 0
    const img = tile(3 + id)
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
    const origin = top + mod(depth * 3 + (water ? t * 0.24 : 0), 210)
    c.translate(-mod(turn + (water ? t * 0.17 : 0), 630), origin)
    c.scale(1.5, 0.5)
    c.globalAlpha = light ? .31 : id === 2 ? 0.38 : 0.7
    // Bound only the repeated texture. Keep the full gradient and clip
    // so their antialiased edges are independent of the road silhouette.
    const height = Math.min(1440, 420 + 2 * (bottom - origin))
    rect(c, c.createPattern(img, 'repeat'), 0, -420, width + 630, height)
    c.restore()
    rect(c, gradient, 0, top, width, 720 - top)
    c.restore()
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
  // Only one badge per starting slot. A takeover can change a seat from
  // human to computer mid-lap, even when the displayed name stays the same.
  const plates = []
  const plateFont = '800 19px Outfit, sans-serif', plateHeight = 30
  function racerPlate(driver, key) {
    const prev = plates[driver.id]
    if (prev?.name === driver.name && prev.key === key) return prev
    // Measure in the same typeface used for painting, including wide names.
    const ctx = surface(1, 1)
    ctx.font = plateFont
    const width = Math.ceil(Math.min(124, ctx.measureText(driver.name).width)) + 59
    return (plates[driver.id] = { key, name: driver.name, width, ctx })
  }
  // A crowded pack can spend many frames showing just the badge.
  // Grow its measuring surface only when a name actually fades in.
  function paintName({ ctx, name, key, width }, hue) {
    ctx.canvas.width = width * 3
    ctx.canvas.height = plateHeight * 3
    ctx.scale(3, 3)
    ctx.beginPath()
    ctx.roundRect(1, 1, width - 2, plateHeight - 2, 11)
    ctx.fillStyle = '#061430ee'
    ctx.fill()
    driverBadge(ctx, 23, 15, key, hue)
    ctx.font = plateFont
    ctx.textAlign = 'left'
    ctx.fillStyle = 'white'
    ctx.fillText(name, 47, 15, width - 58)
    return ctx.canvas
  }

  // Both renderers submit labels back to front. Give the nearest racer
  // priority and keep the identity badge when a full name won't fit.
  function nameplates(c, names, width, badgesOnly, game, mode, card, cue) {
    if (!names.length) return
    const height = Math.min(window.innerHeight, (720 * window.innerWidth) / width)
    const minScale = clamp(400 / height, 0.76, 1.28)
    c.save()
    for (let i = names.length - 1; i >= 0; i--) {
      const plate = names[i]
      const { driver, y, k, alpha = 1 } = plate
      if (game?.out[driver.id] || alpha <= 0 || plate.x < 12 || plate.x > width - 12 || y < 40 || y > 642 || k <= 0) continue
      const scale = Math.max(minScale, Math.min(k / 30, 1.04))
      const r = (plate.r = plateHeight * scale / 2)
      const key = driverLabel(driver)
      const compact = (key.length > 2 ? 22 : 18) * scale
      let room = nameRoom(plate, width, compact, card, cue)
      const x = plate.x
      for (let j = i + 1; j < names.length; j++) {
        const other = names[j]
        if (other.half && Math.abs(y - r - other.y + other.r) < r + other.r + 2)
          room = Math.min(room, Math.abs(x - other.x) - other.half - 3)
      }
      if (room <= compact) continue
      const hue = driver.bot ? silver : ice
      const tag = badgesOnly ? null : racerPlate(driver, key)
      const half = tag ? (tag.width * scale) / 2 : compact
      // As the gap closes, let the badge glide to the center of its
      // shrinking space instead of snapping from one edge to the other.
      const full = badgesOnly ? 0 : clamp((room - half) / 9, 0, 1)
      plate.half = half
      if (full) {
        c.globalAlpha = alpha * full
        c.drawImage(tag.image ??= paintName(tag, hue), x - half, y - 2 * r - 2, 2 * half, 2 * r)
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
        driverBadge(c, 0, 0, key, hue)
        c.restore()
      }
      if (mode && highlighted(game, mode, driver.id)) {
        // Outline the badge without changing its cached AI or player color.
        c.globalAlpha = alpha * Math.min(1, (room - compact) / 8)
        const size = full ? half : compact
        c.beginPath()
        c.roundRect(x - plate.half, y - 2 * r - 2, 2 * size, 2 * r, 10 * scale)
        c.strokeStyle = mode.color
        c.lineWidth = 3
        c.stroke()
      }
      mark(x - plate.half - 4, y - 2 * r - 6, 2 * plate.half + 8, 2 * r + 10)
    }
    c.restore()
  }
  function scene(c, w, p, width, camera, viewScale) {
    const { turn } = camera
    const { track, tick: t } = w,
      { id } = track
    const depth = p.d
    const route = junction(track, depth)
    const air = skyView(route, depth)
    const cold = glacierSky(track, route, depth)
    const world = (raceView ??= createRaceView())(w, p, camera, width, air)
    const { horizon, yaw, orbitYaw, bank } = world
    const skyHeading = skyTurn(world, turn)
    const wet = diveState(track, depth, world.rear, 0, world.eye)[0]
    world.immersion = camera.immersion = wet
    const reach = sight - wet * (sight - 105) - cold[0] * (sight - 127)
    softwareScene ??= createSoftware(document, studio)
    const { surface, labels, sky, paper } = softwareScene(w, p, width, horizon, world, art, t, Math.max(air, cold[0]), camera, reach, viewScale)
    if (wet < 1) {
      if (paper) {
        c.save()
        c.filter = 'grayscale(' + paper + ')'
      }
      if (bank) {
        // Match the roll about the lens used by all projected vertices.
        c.save()
        c.transform(1, -bank, bank, 1, -bank * horizon, bank * width / 2)
      }
      if (cold[0] < 1) backdrop(c, track, width, horizon + air * 280, skyHeading, t, 0, orbitYaw, bank, sky)
      c.globalAlpha = 1 - air
      if (!track.world && air < 1 && cold[0] < 1) {
        const bottom = sky + Math.abs(bank) * width / 2
        groundDetail(c, terrainKind[id], width, horizon, depth, turn + yaw * 630 / Math.PI, t, skyLights[track.circuit], bottom)
      }
      c.globalAlpha = 1
      if (cold[0]) {
        c.globalAlpha = cold[0]
        backdrop(c, track, width, horizon, skyHeading, t, cold[1], orbitYaw, bank, sky)
        c.globalAlpha = 1
      }
      if (bank) c.restore()
      if (paper) c.restore()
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
    c.drawImage(surface, 0, 0, width, 720)
    if (wet) {
      c.globalAlpha = wet
      rect(c, gradient(c, 0, 720, '#77fffe40', '#0059aa25', '#002f7640'), 0, 0, width, 720)
      c.globalAlpha = 1
    }
    const light=lightAt(track,p.d,p.dazzle),weather=frontAt(track,p.d)
    if(light.shade)rect(c,'rgba(0,8,30,'+light.shade*.36+')',0,0,width,720)
    if(weather){
      const type=weatherTypes[weather.type]
      c.globalAlpha=(1-conditions(track,p.d,t).range/80)*.52*(1-light.shade)
      rect(c,'#'+type.haze.toString(16).padStart(6,'0'),0,0,width,720)
      c.globalAlpha=1
    }
    if(light.exit)rect(c,'rgba(255,249,230,'+light.exit*.77*clearApproach(track,p.d)+')',0,0,width,720)
    return labels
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
  function position(c, w, p, slot, rank, lap, { edge, nameEnd }, pulse, lapPulse, local, camera, mode) {
    const count = mode?.count ?? w.players.length
    // Reserve room throughout the field so position changes never move
    // the denominator or let a two-digit rank touch the portrait.
    const extra = (mode?.format === 'elimination' ? w.players.length : count) >= 10 ? 26 : 0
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
    const countdown = mode && w.deadline && !p.finish
    plate(c, edge - 194, 24, 182, 48, countdown ? '#ff6b71' : camera ? yellow : ice)
    if (countdown) label(c, tr(words.hudFinishCountdown, finishSeconds(w)), edge - 98, 48, 22, 'white', 'center', 0, false, 160)
    else if (camera) label(c, camera, edge - 98, 48, 24, yellow, 'center', 0, false, 160)
    else {
      flag(c, edge - 173, 36, 5.4)
      label(c, tr(words.mapLap).toUpperCase(), edge - 115, 49, 18, 'white', 'center', 0, false, 56)
      label(c, lap, edge - 69, 51, 42 + lapPulse * 8, yellow)
      label(c, '/ ' + w.laps, edge - 33, 54, 22)
    }
    if (mode && (!p.finish || mode.leader)) return objective(c, mode, edge, pens)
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
  function gauge(c, w, p, bottom, mode, seat, pad, touch, split) {
    const phase = vaultCue(w, p)
    const crest = vaultVisible(p, phase)
    const drift = p.charge || (!p.jump && p.slide > 0.45 && !p.boost)
    if (!mode && !drift && !crest) return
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
    if (crest) {
      const key = touch ? touchKeys.drift : raceLabel(seat, 'drift', pad, split)
      vaultGauge(c, p, phase, key, pens)
    } else if (drift) {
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
  let boostArc, cruiseArc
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
      p.boost
        ? boostArc ??= gradient(c, -65, 120, 'white', ice)
        : cruiseArc ??= gradient(c, -65, 120, '#fff041', '#ff9611')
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
  function rivalGap(c, p, order, rank, x, y, local, mode) {
    if (gateScore(c, mode, x, y, pens)) return
    const ahead = order[rank - 2]
    const next = ahead?.finish ? null : ahead
    const holder = mode?.format === 'potato' && !mode.alert && mode.target
    const target = holder || next || order[rank]
    if (!target || (mode?.format === 'elimination' && target.finish)) return
    mark(x - 25, y - 24, 153, 62)
    const forward = holder ? holder.d > p.d : next
    const tone = holder ? mode.color : forward ? yellow : ice
    const band = cached('gap' + tone, 366, 114, (ctx) => {
      ctx.scale(3, 3)
      plate(ctx, 0, 0, 111, 34, tone)
    })
    c.save()
    c.translate(x, y)
    c.drawImage(band, -3, -17, 122, 38)
    portrait(c, target.skin, 0, 0, 20)
    driverBadge(c, 0, 19, driverLabel(target, local), target.bot ? silver : ice)
    const distance = raceDistance(Math.abs(target.d - p.d))
    label(c, distance, 54, 1, 19, 'white', 'center', 0, false)
    c.translate(97, 0)
    c.scale(1, forward ? 1 : -1)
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
      label(c, order, 27, -24, 29)
    }
    if (pulse > 0) glint(c, -26, -28, 17 * pulse)
    c.restore()
  }

  // The whole pickup stays in the item tray. A center banner can hide
  // the very next obstacle, particularly on a downhill approach.
  function awardCue(c, p, stack, fade, overflow) {
    const first = !p.reserve || (p.fx !== 'reserve' && p.activeSince === p.pickup)
    const stored = !first && !overflow
    const caption = overflow ? tr(words.hudExtraBoost).toUpperCase() : stored ? tr(words.hudInReserve)
      : p.reserve ? tr(words.hudDoubleItem) : tr(words.item).toUpperCase()
    const tone = stored ? ice : yellow
    c.save()
    c.globalAlpha *= fade
    if (!stack && p.reserve) {
      label(c, caption, -268, stored ? -133 : -120, stored ? 15 : 18, tone, 'center', 0, false, 87)
      if (stored) label(c, items[p.spare || p.reserve], -268, -111, 21, 'white', 'center', 0, true, 87)
    } else {
      const x = !stack ? -218 : p.reserve ? -99 : -126
      const y = stack ? -178 : -103
      const half = stored ? 94 : p.reserve ? 76 : 55
      plate(c, x - half - 3, y - 12, half * 2, 24, tone)
      stripe(c, x - half - 3, y - 12, stored ? 85 : half * 2, 24, tone)
      label(c, caption, stored ? x - 52 : x, y, stored ? 16 : 18, ink, 'center', 0, false, stored ? 76 : half * 2 - 10)
      if (stored) label(c, items[p.spare || p.reserve], x + 42, y - 1, 18, 'white', 'center', 0, true, 94)
    }
    c.restore()
  }

  // Keep the action and active name fixed. Tuck the discs below the
  // temporary caption on narrow seats, then settle them back into place.
  function inventory(c, p, tick, x, y, key, stack, k) {
    c.save()
    c.translate(x, y)
    const age = tick - p.pickup
    const fresh = p.pickup && !p.rescue && p.activeSince <= p.pickup && p.stamp <= p.pickup && age >= 0
    const fade = fresh ? clamp((hz - age) / 12, 0, 1) : 0
    const overflow = p.fx === 'overflow' && p.stamp === p.pickup
    const pulse = overflow ? 0 : pulseAt(age, 26)
    const tuck = stack ? fade : 0
    const ready = bonusReady(p)
    const h = inventoryHeight(stack)
    c.scale(k, k)
    mark(x - (stack ? 204 : 348), y - h - 4, stack ? 212 : 356, h + 12)
    if (p.reserve && !stack) {
      plate(c, -330, -151, p.spare ? 213 : 155, 70)
      if (!fade) label(c, tr(words.hudNextItem), -268, -119, 17, ice, 'center', 0, true, 82)
    }
    if (fade) awardCue(c, p, stack, fade, overflow)
    if (p.reserve) {
      const r = 27 - 3 * tuck
      prizeDisc(c, p.reserve, stack ? -36 : -191, stack ? -151 + 10 * tuck : -121, r, p.spare ? 0 : pulse, 2)
      if (p.spare) prizeDisc(c, p.spare, stack ? -36 : -133, stack ? -93 : -121, r, pulse, 3)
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
    prizeDisc(c, p.item, stack ? -126 : -66, stack ? -126 + 9 * tuck : -65, 54 - 8 * tuck, pulseAt(tick - p.activeSince, 26))
    c.restore()
  }
  const hudLayout = createHudLayout(window, signal)
  const changes = new WeakMap()
  const pens = {
    ink, silver, yellow, ice, label, plate, gradient, stripe, poly, oval, glint, raceLabel,
    portrait, driverBadge, mark, finishSeconds,
  }
  const sign = {}, alerts = {}
  // Plan the short warning beneath the sign before either renderer paints
  // names. Reuse the same lookup and row for the visible HUD in this seat.
  function planAlerts(w, p, header, layout, card) {
    const next = nextEvent(w.track, w.tick)
    alerts.event = next && next.start - w.tick < 120 ? next : null
    alerts.stunt = trickCue(p)
    alerts.incoming = incomingBottle(w, p)
    if (!card) return null
    const { incoming, stunt, event } = alerts
    if (!incoming && !stunt && (!event || p.rescue)) return null
    const half = incoming ? 123 : stunt ? 145 : Math.min(190, 32 + 6 * eventText(event)[0].length)
    return cueBounds(alerts, layout, header, card.height, half, incoming ? 31 : stunt ? 23 : 17)
  }
  function hud(c, w, p, layout, slot, touch, settings, pad, local, camera, order, mode, header, card) {
    const { speedometer = visualDefaults.speedometer } = settings
    const seat = slot === 2 ? 1 : 0
    const { tick, track } = w
    const rank = mode?.rank ?? order.indexOf(p) + 1
    const lap = clamp(1 + Math.floor(p.d / track.length), 1, w.laps)
    const { x, y, scale, W, H, edge, bottom, narrow, mapX, mapTop, mapWidth, belt } = layout
    c.save()
    if (x || y) {
      c.translate(x, y)
      // Dirty rectangles use device pixels in the same translated frame.
      left += x * unit
      top += y * unit
    }
    c.scale(scale, scale)
    unit *= scale
    if (mode && p.id !== local[seat]) {
      // The other seat may be driving this kart. Leave its camera,
      // position animations and item prompts entirely independent.
      spectatorPanel(c, w, p, w.players[local[seat]], local, layout, mode, lap, pens)
      c.restore()
      return
    }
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
    const view = tick < prev.viewUntil && cameraNames[camera]
    if (!w.lesson) {
      // Split-screen names share a row with the clock and event hints.
      mark(0, 0, slot ? W : 256, slot ? 144 : 116)
      if (!slot) mark(edge - 214, 0, 226, 122)
      position(c, w, p, slot, rank, lap, layout, pulse, lapPulse, local, view, mode)
    }
    let itemScale = 0
    if (!p.finish) {
      gauge(c, w, p, bottom, speedometer, seat, pad, touch, !!slot)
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
        minimap(c, w, p, mapX, mapTop, mapWidth, pens, mode)
      }
      if (!p.finish && (settings.rivalGap ?? visualDefaults.rivalGap)) {
        const gapY = narrow ? [72, 150, 207][speedometer] : 34
        rivalGap(c, p, order, rank, narrow ? 57 : 230, bottom - gapY, local, mode)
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
      if (mode?.out) {
        enamel(c, tr(words.hudEliminated), 0, titleY, 66, '#ffab83', mode.color, W - 42)
        c.restore()
        return
      }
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
      const { event, incoming, stunt } = alerts
      let offset = 0
      const route = routeCard(c, w, p, header, H, W, touch, pens, slot, pad, card)
      if(route!==null)offset=route
      else if (event) offset = eventCard(c, event, tick, header)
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
      const recent = age >= 0 && age < 40 && notice && !p.rescue
      if (offset) mark(0, header - 62, W, offset + 118)
      const y = cueRow(header, offset, H)
      const span = cueWidth(layout, itemScale, y)
      let cue = true
      const form = mutationCue(w)
      const part = damage(w, p)
      if (form || part) {
        mark(W / 2 - 75, bottom - 58, 102, 56)
        impactTokens(c, form, part, bottom, pens)
      }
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
      } else if (!worldCue(c, w, p, y, span, pens, !!(form?.warning || recent))) {
        if (form?.warning) {
          mutationNotice(c, form, y, span, pens)
        } else if (recent) {
          const message = tr(notice)
          c.globalAlpha = clamp((40 - age) / 8, 0, 1)
          const lift = y - age * 0.25
          if (p.fx === 'sky' || p.fx === 'drift')
            enamel(c, message.toUpperCase(), 0, lift, 36, '#62ffdf', '#0bc1ad', span)
          else label(c, message, 0, lift, 31, yellow, 'center', 6, true, span)
        } else if (
          track.rings?.some((o) => o.index === 0 && o.d > p.d && o.d - p.d < Math.max(47, p.v * 1.6))
        ) {
          label(c, tr(words.hudAimForRings), 0, y, 26, yellow, 'center', 5, true, span)
        } else if (route !== null && event && !p.rescue) {
          const warning = tick < event.start
          const remaining = (warning ? event.start : event.end) - tick
          const text = tr(words.hudEventCountdown, eventText(event)[0], Math.ceil(remaining / hz))
          label(c, text, 0, y, 20, warning ? ice : yellow, 'center', 5, false, span)
        } else if (part && !p.rescue) repairNotice(c, part, y, span, pens)
        else if (!p.route && p.terrain === 0 && age > 40 && age < 100) {
          const key = touch ? touchKeys.drift : raceLabel(seat, 'drift', pad, !!slot)
          label(c, tr(words.hudSurfKey, key), 0, y, 23, ice, 'center', 4, false, span)
        } else cue = false
      }
      if (cue) mark(0, y - 54, W, 100)
    }
    c.restore()
  }
  let gpu
  const interruptScene = () => gpu?.interrupt()
  const installed = new Set()
  const pending = []
  const failed = new Set()
  let driversDone = false, sharedFailure, passesDone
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
  async function prepareScene(textures) {
    signal.throwIfAborted()
    try {
      // Packing textures and dispatching world shaders need not wait
      // for the worker and the badge sheets in the portrait studio.
      Object.assign(art, { document, daylight, vehicle: createVehicle(), flag: snowFlag, seams, material: roadMaterial })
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

  async function prepareShared() {
    sharedFailure = passesDone = undefined
    let missing
    const textures = decode(common).catch(error => {
      missing = error
      throw error
    })
    // Give the title a paint before starting the larger WebGL context.
    const raceRenderer = yieldFrame().then(yieldFrame).then(() => prepareScene(textures))
    try {
      await Promise.all([textures, drivers, raceRenderer])
    } catch (error) {
      // Let the failed atlas release its context before allowing a retry.
      if (error === missing) await raceRenderer
      sharedFailure = error === missing ? 'textures' : 'drivers'
      throw error
    }
    signal.throwIfAborted()
    // Canvas uses the storm atlas for glacier skies. Release its 12 MiB
    // source only after a successful upload. Context loss uses a gradient.
    if (gpu) art.tempest.close?.()
  }
  let ready = prepareShared()
  const sceneReady = (id = -1) => id < 0 ? installed.size === scenery.length : installed.has(regionFor(id))

  // Each unit is a prerequisite, not a timer. Two regions can be in
  // flight concurrently, including one the player has since left.
  function sceneProgress(id = -1) {
    const loaded = names => names.reduce((count, name) => count + Number(!!art[name]), 0)
    const imagesDone = loaded(common) / common.length
    let done = imagesDone + Number(driversDone) + Number(passesDone != null) + (passesDone || 0)
    let total = 4
    let broken = !!sharedFailure
    for (const [index, names] of scenery.entries()) {
      if (id >= 0 && index !== regionFor(id)) continue
      total++
      done += installed.has(index) ? 1 : loaded(names) / (names.length + 1)
      if (failed.has(index)) broken = true
    }
    const stage = broken ? 'failed' : sceneReady(id) ? 'ready'
      : imagesDone < 1 ? 'textures' : !driversDone ? 'drivers'
        : passesDone == null ? 'shaders' : passesDone < 1 ? 'warmup' : 'course'
    return { done, total, stage, retryable: broken && sharedFailure !== 'drivers' }
  }
  function region(index, retry) {
    if (!pending[index]) {
      if (retry && sharedFailure === 'textures') ready = prepareShared()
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
  function loadScene(id = -1, retry = false) {
    if (signal.aborted) return Promise.reject(signal.reason)
    return id < 0 ? Promise.all(scenery.map((_, i) => region(i, retry))) : region(regionFor(id), retry)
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
    const active = gpu?.frame(width, height, w.track, settings.definition, settings.optimizedShading,
      w.exhibit || w.tick < -3 * hz)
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
    const seats = overview ? [local[0]] : fly || reel || w.lesson ? local : spectatorFeeds(w, local)
    const frame = overview ? { ...w, tick: start + flyoverTicks, players: [] } : w
    const split = seats.length === 2,
      horizontal = split && width < height
    const sw = horizontal || !split ? width : width / 2,
      sh = horizontal ? height / 2 : height
    const order = !fly && !reel && standings(w)
    const paired = split && seats[0] === seats[1] &&
      spectatorViews(local, seats[0], seat => chaseView(w, seat, settings, connected(seat, pads, true)))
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
      if (!reel && !overview) camera.chase = paired ? paired[i] : chaseView(w, i, settings, pad, angle?.grid)
      if (p.dizzy && !reel && !fly) camera.sway = sway(p, w.tick) * (camera.chase?.movement ?? 1)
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
      const mode = order && !w.lesson && contestCue(w, p, order)
      const slot = split ? i + 1 : 0
      const layout = !reel && hudLayout(viewport, slot, touch, settings, w.lesson)
      const header = layout && (layout.overhead && w.tick > 42
        ? layout.mapTop + layout.mapWidth / 2 + 42 : layout.narrow ? 150 : 49)
      const driving = !reel && !w.lesson && w.tick > 42 && !p.finish && id === local[i]
      const card = driving ? planRoute(w, p, header, layout, sign) : null
      const cue = driving ? planAlerts(w, p, header, layout, card) : null
      if (!reel && w.tick > 42) nameplates(c, names, viewport, camera.nameplates === 1, w.contest, mode, card, cue)
      if (waterVisor(c,w,p,viewport,camera)) painted = -1
      if (airVisor(c,w,p,viewport,camera)) painted = -1
      if (roadVisor(c,w,p,viewport,camera)) painted = -1
      if (reel) overlay(c, reel, viewport, 720, formatTime(w.tick))
      else {
        if (p.finish) painted = -1
        if (effects(c, viewport, w.tick, p, camera)) painted = -1
        hud(c, w, p, layout, slot, touch, settings, pad, local, camera.chase?.index ?? 0, order, mode, header, card)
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
    if (fly) {
      const pad = connected(0, pads, false)
      const key = action => local.length > 1 ? undefined : touch ? touchKeys[action] : raceLabel(0, action, pad)
      flyover(c, w, width, height, f, online, touch, fly, key('drift'), key('brake'))
    }
    return !active ? 'canvas' : gpu.reduced ? 'reduced' : 'full'
  }

  signal.addEventListener('abort', () => {
    releaseRenderer()
    raceContext = null
    softwareScene = raceView = undefined
    for (const layer of cache.values()) layer.width = 0
    cache.clear()
    plates.length = pending.length = 0
    installed.clear()
    failed.clear()
  }, { once: true })
  return { render, interruptScene, loadScene, sceneReady, sceneProgress, get ready() { return ready } }
}
