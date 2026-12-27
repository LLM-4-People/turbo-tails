import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { instanceBy } from './instance.js'
import {
  racersFor,
  flyoverTicks,
  maxLaps,
  circuits,
  cars,
  kartSpecs,
  pilotSpecs,
  powerScale,
  driftThreshold,
  pilots,
  fromSeed,
  hz,
  magnetReach,
  trapTicks,
  activeTraps,
  roadHalfWidth,
  curbHeight,
  forwardSpeed,
  hoverHeight,
  glideLanding,
  rampTicks,
  jumpTicks,
  bendPull,
  draftReach,
  turnRate,
  clamp,
  makeTrack,
  roadIndex,
  nearby,
  updateEvent,
  terrainKind,
  zoneAt,
  terrainDepth,
  tournis,
  friendlyItem,
  bonusReady,
} from './track.js'
import { heading, contactHeight, frontAxle, rearAxle, frontTrack, rearTrack, suspension, touchdown } from './chassis.js'
import { bottleTarget, dizzyTicks, wobbleSteer, tossTicks, shockRange, stormRange } from './fizz.js'
import { mix, mixSeed, smooth, shuffle } from './math.js'
import { minimumLaps, raceOverrides } from './race-rules.js'
import { startContest, raceOrder, advanceContest, teamPlace, tracksWholeField, lastAtRisk, pulse } from './contest.js'
import { startWorld, worldGrip, integrateWorld, crossWorld, tickWorld } from './worlds.js'
import { lateralLimit } from './world-state.js'
import { damageKart, repairKart, driveImpact } from './impact.js'
import { enterShortcut, guideShortcut } from './shortcut.js'
import { createKart } from './kart.js'
import { adapt, botInput, hazard } from './pilot.js'
import { contacts, rebound } from './contact.js'
import { armTrick, advanceTrick, jumpArc, clearTrick } from './tricks.js'

import { advanceHeight, envelope, inTransit, trimHeight, wingPitch } from './altitude.js'
import { protectedDriver, rescueLane, touchPeril } from './perils.js'
import { sky, water, glacier, express, cutEdge, wetting, seabedDepth, skyLift, jetLift, jetHeight, waveLoad, samePath, junction, pathCurve, travel, jet, jetRadius, streamGoal, streamActive, pathPull, behind, join, leave, wreck, rescue, openEdge } from './branches.js'
import { bankPressure, frozenLane, iceDepth, skiDepth, snow } from './glacier.js'
import {gapAt,rampLength,flightTime,rampSlope,retrieve} from './gaps.js'
import { scatter, nextDrop } from './challenges.js'
import { afterglow } from './exposure.js'
import { roadConditions, fire, frost, sandstorm } from './weather.js'

export { heading }
export const idle = { steer: 0, gas: 0, brake: false, drift: false, use: false }
const axis = (n) => (Number.isFinite(n) ? clamp(n, -1, 1) : 0)
function readInput(out, input) {
  out.steer = axis(input?.steer)
  out.gas = Math.max(0, axis(input?.gas))
  out.brake = input?.brake === true || Math.max(0, axis(input?.brake)) || false
  out.drift = !!input?.drift
  out.use = !!input?.use
  return out
}
export function cleanInput(input) {
  return readInput({ ...idle }, input)
}
function choice(index, entries, fallback = 0) {
  return Number.isInteger(index) && index >= 0 && index < entries.length ? index : fallback
}
export function rules(o) {
  const oneOf = (value, fallback, ...allowed) => (allowed.includes(value) ? value : fallback)
  const laps = Number.isInteger(o?.laps) && o.laps >= 1 && o.laps <= maxLaps ? o.laps : 3
  return {
    circuit: choice(o?.circuit, circuits, -1),
    laps: Math.max(minimumLaps(o), laps),
    level: oneOf(o?.level, 1, 0, 2),
    power: choice(o?.power, powerScale),
    racers: racersFor(o),
    ...raceOverrides(o),
  }
}
export function cleanName(name) {
  if (typeof name !== 'string') return ''
  return Array.from(name.normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').trim()).slice(0,12).join('')
}
export function cleanPlayer(o) {
  const name = cleanName(o?.name)
  const skin = choice(o?.skin, pilots)
  const car = choice(o?.car, cars)
  return { name: name || pilots[skin], skin, car }
}

// Controllers can disconnect or reclaim a seat without changing the
// driver name. Resolve the badge from current ownership on every view.
export function driverLabel(p, local) {
  if (p.bot) return tr(words.gameBotBadge)
  const seat = local?.indexOf(p.id) ?? -1
  if (seat >= 0 && local.length === 1) return tr(words.gameSelfBadge)
  return tr(words.playerTag, (seat < 0 ? p.id : seat) + 1)
}

// The roster covers a full grid. Draw only unclaimed drivers and keep
// their display names distinct even if a player borrowed one.
function botPicker(profiles, rand) {
  const available = [...pilots.keys()].filter(skin => !profiles.some(p => p.skin === skin))
  const names = new Set(profiles.map(p => p.name.toLowerCase()))
  return () => {
    const [skin] = available.splice(Math.floor(rand() * available.length), 1)
    const car = Math.floor(rand() * cars.length)
    let name = pilots[skin]
    for (let n = 2; names.has(name.toLowerCase()); n++) name = pilots[skin] + ' ' + n
    names.add(name.toLowerCase())
    return { name, skin, car }
  }
}

export function createGame(seed, options, drivers, preview = false) {
  const config = rules(options)
  const track = makeTrack(seed, config.circuit, config.laps, config.power, config),
    rand = fromSeed(seed ^ 0xacb387)
  const profiles = drivers.slice(0, config.racers).map(cleanPlayer)
  // Keep the pack within the last 31 metres of straight road. The first
  // two seats always start abreast, with a solo front row centred.
  const columns = config.racers > 8 ? 3 : 2
  const rows = Math.ceil(config.racers / columns)
  let nextBot
  const players = Array.from({ length: config.racers }, (_, id) => {
    const bot = !profiles[id]
    if (bot) {
      nextBot ??= botPicker(profiles, rand)
      profiles[id] = nextBot()
    }
    const column = id % columns
    const row = Math.floor(id / columns)
    const across = Math.min(columns, config.racers - row * columns)
    const offset = across === 3 ? 0.62 : 0.34
    const x = across === 1 || column === 2 ? 0 : column ? offset : -offset
    const d = -10 - (rows - 1 - row) * 7
    return createKart(profiles[id], id, bot, rand() * 2 - 1, x, d)
  })
  const world = {
    ...config,
    seed,
    track,
    players,
    tick: -3 * hz - (preview ? flyoverTicks : 0),
    end: config.laps * track.length,
    event: -1,
    pace: 500,
    ball: null,
    nextBall: config.prize === 'off' ? 0 : nextDrop(track,150 + Math.floor(rand() * 385)),
    traps: [],
    deadline: 0,
    done: false,
  }
  startWorld(world)
  if (world.format) startContest(world)
  return world
}

export function standings(w) {
  if (w.done && w.order) return w.order.map(id => w.players[id])
  return [...w.players].sort((a, b) => raceOrder(w, a, b))
}

// A single online seat needs its confirmed place on each accepted update.
// Preserve the stable grid tie-break without copying and sorting the field.
export function racePlace(w, slot) {
  const p = w.players[slot]
  if (w.format === 'leapfrog') return teamPlace(w, p)
  if (w.done && w.order) return w.order.indexOf(slot) + 1
  let place = 1
  for (let i = 0; i < w.players.length; i++) {
    const delta = raceOrder(w, w.players[i], p)
    if (delta < 0 || (delta === 0 && i < slot)) place++
  }
  return place
}
function signal(w, p, fx) {
  // Bottle clocks can recover their cues. Keep a simultaneous item or hit.
  if (p.stamp === w.tick && (fx === 'lob' || fx === 'fizz')) return
  p.fx = fx
  p.stamp = w.tick
}
const chaseDeck = [1, 1, 1, 2, 3, 3, 5, 5, 7, 8, 8, 9, 10, 11, 11, 12, tournis]
const leadDeck = [1, 2, 2, 3, 4, 4, 5, 7, 8, 9, 10, 10, 11, 12, tournis]
const friendlyChase = chaseDeck.filter(friendlyItem)
const friendlyLead = leadDeck.filter(friendlyItem)
function give(w, p, lead, box) {
  if (w.boxes === 'off') return
  // A row can reward each driver once. Free gifts leave its identity
  // intact, including when the event begins while the kart overlaps it.
  if (box) {
    p.boxD = box.d
    p.boxX = box.x
    repairKart(w, p)
  }
  p.pickup = w.tick
  // Position influences the odds. The leader gets more defensive items.
  const behind = lead > p.d + 45
  const deck = w.gear === 'friendly' ? (behind ? friendlyChase : friendlyLead) : (behind ? chaseDeck : leadDeck)
  // A gift on tick N and a box at metre N are independent rewards.
  // Crossing a row one tick later must still produce exactly the same draw.
  const source = box ? box.d : ~w.tick
  const fixed = box?.reward ?? (w.gear === 'turbo' ? 1 : 0)
  const rand = !fixed && fromSeed(mixSeed(w.seed ^ Math.imul(p.id + 1, 73471) ^ Math.imul(source, 16381)))
  const first = !p.item
  if (first) p.activeSince = w.tick
  const count = box && w.boxes === 'double' ? 2 : 1
  for (let i = 0; i < count; i++) {
    if (p.spare) {
      p.boost = Math.max(p.boost, 35)
      return signal(w, p, 'overflow')
    }
    const slot = !p.item ? 'item' : !p.reserve ? 'reserve' : 'spare'
    p[slot] = fixed || (rand() < (behind ? 0.08 : 0.018) ? 6 : deck[Math.floor(rand() * deck.length)])
  }
  signal(w, p, first ? 'pick' : 'reserve')
}
function hit(w, p, type) {
  if (p.finish || p.immune || p.jump || p.rescue) return
  if (p.shield) {
    p.shield = 0
    p.immune = 50
    signal(w, p, 'guard')
    return
  }
  if (type === 'fizz') {
    p.dizzy = dizzyTicks(p)
    signal(w, p, type)
    return
  }
  if (type === 'storm') {
    if (!p.storm) p.v *= 0.8
    p.storm = Math.ceil(72 * pilotSpecs[p.skin].effectTime)
    signal(w, p, 'slow')
    return
  }
  if (type === 'frost') {
    p.frost = Math.ceil(105 * pilotSpecs[p.skin].effectTime)
    signal(w, p, 'ice')
    return
  }
  damageKart(w, p)
  p.v *= kartSpecs[p.car].impactSpeed
  p.stun = pilotSpecs[p.skin].stunTicks
  p.immune = 92
  p.boost = p.charge = 0
  signal(w, p, 'hit')
}
// Preserve elapsed flight time even after shortening the glide.
function descend(p) {
  p.air -= p.jump - Math.min(p.jump, glideLanding)
  p.jump = Math.min(p.jump, glideLanding)
}
// Crossing a gate changes lift, never the driver's position or speed.
// Even a stalled glider lands after a short time.
function skyGate(w, p, gate, gap) {
  if (p.stun || p.rings !== gate.index) return
  const hit = gap <= 0.33
  if (!gate.index) {
    if (!hit) return
    p.glide = hoverHeight(p)
    p.takeoff = 0
    p.air = p.jump = 4 * hz + glideLanding
  } else if (!hit || gate.index === 2) {
    descend(p)
    if (!hit) {
      p.rings = 0
      return
    }
    p.trail = Math.max(p.trail, 2 * hz + p.jump)
    p.boost = Math.max(p.boost, p.trail)
  }
  p.rings++
  signal(w, p, ['launch', 'ring', 'sky'][gate.index])
}
function jump(w, p, duration = rampTicks, fx = 'jump', lip = 0) {
  if (inTransit(p.route)) {
    // A jump pickup fires the vertical jets without detaching the wing
    // or breaching the dive envelope. It still gives a short turbo.
    p.climb = envelope(p.route).limit
    p.boost = Math.max(p.boost, duration + 20)
    signal(w,p,fx)
    return
  }
  if (p.glide < 0) jumpArc(p, jumpTicks(w, p, duration), lip)
  p.boost = Math.max(p.boost, (p.glide < 0 ? p.jump : duration) + 20)
  signal(w, p, fx)
}
function shield(p, duration) {
  p.shield = Math.max(p.shield, Math.round(duration * pilotSpecs[p.skin].shieldTime))
}
function useItem(w, p, attacks) {
  switch (p.item) {
    case 1:
      p.boost += 102
      signal(w, p, 'turbo')
      break
    case 2:
      shield(p, 330)
      signal(w, p, 'shield')
      break
    case 3:
      attacks.waves.push(p)
      signal(w, p, 'shock')
      break
    case 4:
    case 10: {
      const type = p.item === 4 ? 'gum' : 'frost'
      for (let d = 3; d <= (type === 'gum' ? 3 : 13); d += 5)
        if (!gapAt(w.track, p.d - d, rampLength))
          w.traps.push({ type, ...behind(w.track,p,p.d-d), owner: p.id, expires: w.tick + trapTicks(type) })
      signal(w, p, type)
      break
    }
    case 5:
      jump(w, p)
      break
    case 6:
      p.boost += 136
      shield(p, 155)
      signal(w, p, 'star')
      break
    case 7:
      p.magnet = 6 * hz
      signal(w, p, 'magnet')
      break
    case 8:
      attacks.storms.push(p)
      signal(w, p, 'storm')
      break
    case 9:
      jump(w, p, 84, 'feather')
      break
    case 11:
      p.v = Math.min(speedLimit * powerScale[w.power], p.v + 20 * powerScale[w.power])
      jump(w, p, 24, 'spring')
      break
    case 12:
      p.trail = 2 * hz
      p.boost = Math.max(p.boost, p.trail)
      signal(w, p, 'trail')
      break
    case tournis:
      attacks.throws.push(p)
      break
  }
  p.activeSince = p.reserve ? w.tick : 0
  p.item = p.reserve
  p.reserve = p.spare
  p.spare = 0
}
// A simultaneous draw sees every expired cooldown and every new defence.
// Shuffle the whole order. A rotation biases adjacent seats when only
// some of the throwers are close enough to reach a contested target.
function launchBottles(w, queue) {
  if (queue.length > 1) shuffle(queue, fromSeed(Math.imul(w.tick ^ w.seed, 73471)))
  for (const p of queue) {
    const target = bottleTarget(w, p)
    if (target) {
      p.target = target.id + 1
      p.lob = tossTicks
      signal(w, p, 'lob')
    } else {
      // A lone driver can empty the front slot and reach the next item.
      p.boost += Math.round(.65 * hz)
      signal(w, p, 'turbo')
    }
  }
  queue.length = 0
}

const decay = (n) => (n > 0 ? n - 1 : 0)
function land(w, p) {
  p.landing = w.tick
  if (pilotSpecs[p.skin].landingBoost && p.route !== water) {
    p.boost = Math.max(p.boost, hz)
    signal(w, p, 'turbo')
  }
}
function prepare(w, p, input, attacks) {
  // Eyes recover on the driver's clock even if a rescue interrupts the exit.
  if (p.dazzle > 0) p.dazzle--
  if (p.finish) return
  if(p.rescue){
    rescue(p,w.tick)
    if (!p.rescue) repairKart(w, p)
    retrieve(w.track,p)
    rescueLane(w.track,p)
    return
  }
  const landed = p.jump === 1
  // A short flight has nothing to land on. This check precedes landing
  // bonuses and item use, so a rescue can never award a landing turbo.
  if (landed && gapAt(w.track, p.d)) {
    p.takeoff = 0
    clearTrick(p)
    wreck(p, w.tick)
    return
  }
  if (landed) touchdown(p)
  p.boost = decay(p.boost)
  p.jump = decay(p.jump)
  p.shield = decay(p.shield)
  p.stun = decay(p.stun)
  p.magnet = decay(p.magnet)
  p.storm = decay(p.storm)
  p.frost = decay(p.frost)
  p.trail = decay(p.trail)
  p.lob = decay(p.lob)
  p.dizzy = decay(p.dizzy)
  // Both kinds of impact cooldown count towards zero. The sign travels
  // with each snapshot independently of the last kart-to-kart contact.
  if (p.immune) p.immune -= Math.sign(p.immune)
  if (landed) {
    p.takeoff = 0
    p.glide = -1
    p.rings = 0
    land(w,p)
  }
  if (input.use && bonusReady(p)) {
    if (!p.jump && (p.item === 5 || p.item === 9)) p.v = Math.max(p.v, 12 * powerScale[w.power] * input.gas * (1 - Number(input.brake)))
    useItem(w, p, attacks)
  }
  if (p.trick) {
    const cue = advanceTrick(p, input, w.tick, landed)
    if (cue) signal(w, p, cue)
  }
}
export function draftThreshold(w, p) {
  return pilotSpecs[p.skin].draftTicks * (w.event === 6 ? 0.5 : 1)
}
function passing(w, p) {
  for (const r of w.players) {
    const gap = r.d - p.d
    if (r !== p && gap >= -1 && gap < 6 && samePath(p,r) && !r.finish &&
        Math.abs(r.x - p.x) < 0.49 && p.v > r.v) return true
  }
  return false
}
function slipstream(w, p) {
  if (p.finish || p.rescue) return
  const reach = draftReach(w, p)
  const trail = 26
  const range = Math.max(trail, reach)
  const lane = w.event === 6 ? 0.32 : 0.19
  let drafting = false
  if (!p.boost && !p.stun && p.v > 12) {
    for (let i = 0; i < w.players.length; i++) {
      const r = w.players[i]
      const gap = r.d - p.d
      if (gap <= 2.5 || gap >= range || r.finish || !samePath(p,r) || Math.abs(r.altitude-p.altitude)>1.85) continue
      const offset = Math.abs(p.x - r.x)
      if (r.trail && gap < trail && offset < 0.3) {
        p.boost = 45
        signal(w, p, 'draft')
        break
      }
      if (gap < reach && offset < lane) drafting = true
    }
  }
  if (drafting && !p.boost) {
    p.draft++
    if (p.draft > 15) p.wake = 24
  } else {
    p.draft = 0
    p.wake = decay(p.wake)
  }
  // Pull clear of a rival's rear wheel during the stored slipstream.
  if (p.wake && !drafting && !p.boost && !p.stun && passing(w, p)) {
    p.boost = 42
    p.wake = 0
    signal(w, p, 'pass')
  }
  if (p.draft > draftThreshold(w, p)) {
    p.boost = 35
    p.wake = 0
    signal(w, p, 'draft')
  }
}
// A kart straddling a moving edge loads both surfaces. Keep the centre
// crossing for one-shot rewards and material changes in the presentation.
const coverage = (depth) => smooth(0.5 + depth * (roadHalfWidth / (2 * rearTrack)))
const overdrive = 9
const surfHold = 18
export const speedLimit = overdrive + Math.max(...kartSpecs.map((kart) => kart.speed + kart.turbo))

function drive(w, move) {
  const { p, input } = move
  // Affect every driver after assistance and bot decisions. Full lock can
  // always counter the sway, and neither pedal is ever taken away.
  if (p.dizzy) input.steer = wobbleSteer(p, w.tick, input.steer)
  const kart = kartSpecs[p.car]
  const pilot = pilotSpecs[p.skin]
  const power = powerScale[w.power]
  const gap = move.air ? move.gap : gapAt(w.track, p.d, rampLength)
  const overGap=gap&&p.d>=gap.start
  const fork = move.air ? move.fork : p.route ? junction(w.track, p.d) : null
  const path = fork ? travel(fork, p.d, p.route, move.path) : null
  const soar=path && p.route===sky
  const surfacing=path && p.route===water
  const { height } = w.track
  const length = height.length
  const i = roadIndex(w.track, p.d)
  const bend = pathCurve(w.track, p.d, p.route, w.track.bend[i], path)
  const voyage=soar || surfacing
  const deploy = voyage ? trimHeight(p, fork, input) : 0
  // The hull starts displacing water before the fins open. At the
  // other shore, resistance fades as the tyres take the weight.
  const blend = surfacing ? wetting(fork, p.d) : deploy
  const riding=soar && streamActive(fork,p.d) && Math.abs(jet(fork,p.d,w.tick)-p.x)<jetRadius && Math.abs(jetLift(fork,p.d,w.tick)-p.altitude)<jetHeight
  const drift = !voyage && !p.stun && !p.jump && input.drift && p.v > 25
  const air = move.air ?? roadConditions(w.track, p.d, w.tick, p.x)
  // A corrected seat may already overlap a fork before choosing its
  // lane. Only a surface patch needs that extra check before the join.
  let zone = p.jump || fork || gap ? null : zoneAt(w.track, p.d)
  if (zone && !p.route && junction(w.track, p.d)) zone = null
  const lane = path && p.route === glacier && !p.jump ? frozenLane(fork, p.d) : null
  const runner = lane ? skiDepth(fork, p.d) : 0
  const depth = lane ? iceDepth(lane, p.x) : terrainDepth(w.track, zone, p.d, p.x, w.tick)
  const kind = lane ? 2 : terrainKind[w.track.id]
  const footprint = lane || zone ? coverage(depth) : 0
  const patch = lane ? runner * footprint : footprint
  const powder = runner ? bankPressure(p.x) * runner : 0
  const freeze = air.type === frost ? coverage(air.depth) : 0
  const ground = p.jump || soar ? -1 : surfacing ? 0 : air.type === frost && air.lane ? 2 : depth >= 0 ? kind : lane ? snow : -1
  if(air.type===fire && air.lane && !p.stun && !p.jump && !p.route && !p.exposure && p.v>14) p.boost=Math.max(p.boost,24)
  const surf = ground === 0 && drift
  const wet = kind === 0 && !pilot.hydrofoil ? patch * (1 - freeze) : 0
  const sand = kind === 1 && !p.boost && !kart.sandProof ? patch : 0
  const ice = p.frost ? 1 : Math.max(kind === 2 ? patch : 0, freeze)
  const slick = kart.iceTyres ? 0 : ice
  if (ground !== p.terrain && ground >= 0 && p.stamp !== w.tick)
    signal(w, p, ['splash', 'sand', 'ice', 'snow'][ground])
  p.terrain = ground
  // Water rewards holding a slide. Ice conserves boost at the cost of grip.
  if (surf) p.boost = Math.max(p.boost, surfHold)
  if (ground === 2 && p.boost && w.tick % 2 === 0) p.boost++
  if (drift && p.slide < 0.045 && Math.abs(input.steer) > 0.22) p.slip = w.tick
  // Charge on the inside lock, including under turbo. Lifting the stick or
  // countersteering keeps the banked charge until the driver releases drift.
  // A runner carving back across its own slide can also build a charge
  // on straight ice. Merely holding the steering lock earns nothing.
  if (drift && Math.abs(p.x) < 0.95) {
    const turn = input.steer * bend > 0.08 ? 0.47 + Math.abs(bend) * 0.45 : 0
    const carve = lane ? 1.32 * patch * smooth(-input.steer * p.lateral) : 0
    const gain = (turn + carve) * pilot.chargeRate * (w.contest?.rule === 'overcharge' ? 2 : 1)
    p.charge = Math.min(1, p.charge + gain / hz)
  } else if (!drift) {
    if (!input.drift && p.charge >= driftThreshold && !p.stun) {
      p.boost = Math.max(p.boost, Math.round(21 + 62 * p.charge))
      signal(w, p, 'drift')
      if (w.contest?.rule === 'spring' && !p.jump && !gap && !voyage) jump(w, p)
    }
    p.charge = 0
  }
  const steer = p.stun ? 0 : input.steer
  // Érable unwinds the wheel faster when reversing lock in a slide.
  // Actual cornering force still comes from the loaded tyres below.
  const unwind = pilot.countersteer && drift && steer * p.steer < 0 ? 1 + p.slide : 1
  p.steer += (steer - p.steer) * (0.34 - (0.002 * p.v) / power) * unwind
  p.slide = mix(p.slide, drift ? 1 : 0, 0.16)
  const brake = voyage ? 0 : Number(input.brake)
  p.brake = mix(p.brake, brake, 0.38)

  const ahead = height[i + 2 < length ? i + 2 : i + 2 - length],
    behind = height[i < 2 ? i + length - 2 : i - 2]
  const grade = (ahead - behind) / 4 + (path?.slope??(gap?rampSlope(gap,p.d):0))
  // Vertical load follows the actual route beneath each axle. Crests
  // unload the springs while climbing ramps compress them.
  const curvature = (ahead + behind - 2 * height[i]) / 4 + (path?.curvature ?? 0)
  const vertical = clamp(curvature * (p.v / (path?.stretch ?? 1)) ** 2, -12, 12)
  // Only the outer pair can reach the kerb. In a slide the front
  // and rear tyres can run on different heights even on a straight.
  let rearKerb = 0, frontKerb = 0
  const center = p.x * roadHalfWidth
  if (!p.jump && !path && curbHeight(Math.abs(center) + 2)) {
    const angle = heading(p)
    const along = Math.cos(angle), across = Math.sin(angle), side = Math.sign(center)
    rearKerb = contactHeight(center, side * rearTrack, rearAxle, along, across)
    frontKerb = contactHeight(center, side * frontTrack, frontAxle(p.car), along, across)
  }
  const curb = Math.max(frontKerb, rearKerb)
  const pull = pathPull(fork,p.d,w.tick,p.route,bendPull(bend,p.v),air.wind,p.v)
  if (p.jump) {
    // Drag grows with airspeed squared. The wing banks into a turn
    // and has a much bigger air brake and crosswind area than a bare kart.
    p.tire = 0
    const gliding = p.glide >= 0
    const drag = (gliding ? 0.00059 : 0.00038) * kart.airDrag +
      (gliding ? 0.0038 : 0.00021) * p.brake
    p.v /= 1 + (drag * p.v * (1 + 0.24 * p.steer ** 2)) / hz
    const authority = clamp(p.v / 48, 0, 1)
    const gust = air.wind * authority
    if (gliding) {
      // A tailwind fills the wing. The throttle controls how much to
      // catch, up to this kart's normal cruising speed.
      const target = kart.speed * power * input.gas * (1 - p.brake)
      p.v += clamp(target - p.v, 0, (12 * power) / hz)
      if (p.v < 12 && p.jump > glideLanding && (input.gas < 0.25 || input.brake)) descend(p)
      const bank = p.steer * (1.32 + 0.13 * p.brake) - pull * 0.32 + gust * 0.51
      p.lateral = mix(p.lateral, bank, 0.055 + 0.056 * authority)
    } else {
      const trim = p.steer * pilot.airSteer - pull * 0.4 + gust * 0.18
      p.lateral = mix(p.lateral, trim, 0.012 + 0.01 * authority)
    }
    suspension(p)
  } else {
    // Water resists forward motion, especially at turbo speed. Nori's
    // smooth hull and a charged pad each cut through this resistance.
    const stormDrag = air.type === sandstorm && !kart.sandProof && !p.boost ? 4 * air.strength : 0
    const snowDrag = lane ? (p.boost ? 1 : 3) * (runner - patch) + 16 * powder ** 2 : 0
    const drag =
      surfacing && !pilot.hydrofoil && p.boost <= surfHold
        ? (p.boost ? 7.5 : 3.4) * blend
        : Math.max(17 * sand, surf || p.boost ? 0 : 10 * wet, stormDrag, snowDrag)
    const load = p.steer * p.steer
    const top =
      (kart.speed + (w.event === 4 ? overdrive : 0) + (p.boost ? kart.turbo : riding ? 10 : lane ? 7 * patch : 0) - drag) * power
    const dragInTurn = (p.boost ? kart.turboDrag ?? kart.turnDrag : kart.turnDrag) + 0.01 * p.slide
    const target = input.gas * top * (1 - load * dragInTurn) * (p.storm ? 0.7 : 1)
    // An analogue trigger meters torque from rest. The speed governor
    // eases into its target so a steering correction cannot jab the brakes.
    const speed = p.v / power
    const pedal = input.gas * (2 - input.gas)
    const torque = (kart.launch - speed * (0.17 + 0.0024 * speed)) * (1 + (power - 1) * 0.6)
    const thrust = p.boost ? kart.turboThrust : riding ? 34 : Math.max(0, torque)
    const accel = p.stun ? 0 : power * pedal * thrust * (1 - 0.32 * load) * (1 - p.brake)
    const resistance = (4 + speed * speed * 0.0032) * (lane ? 1 - 0.48 * patch : 1) + drag * 0.54
    const normal = 1 / Math.sqrt(1 + grade * grade)
    const gravity = grade * 9.81 * normal
    const error = target - p.v
    const correction = Math.abs(error) * 8 + 0.6 * power
    const demand = clamp(error * hz, -correction, correction)
    const engine = clamp(demand + gravity, -power * resistance, accel)
    // Let a driver bleed speed into a bend without fully lifting the gas.
    // Full pressure always overrides the throttle, including during turbo.
    const driveForce = brake
      ? engine * (1 - brake) - power * (Math.max(12, resistance) * brake + 36 * p.brake)
      : engine
    const rate = p.steer * turnRate(p.car, p.slide, p.brake, surfacing ? blend : 0)
    const sideways = (p.v * rate) / Math.hypot(Math.max(19, p.v), rate * roadHalfWidth)
    // A tyre crossing standing water loses more authority at high speed.
    // The dedicated waterways and airborne channels steer independently.
    const wash = wet * (0.12 + 0.2 * Math.min(1, (p.v * p.v) / 3200))
    // Lower the serrated edges with the brake. A tap arrests a slide
    // sooner, while a harder squeeze also spends grip on deceleration.
    const iceLoss = (kart.iceTyres ? 0.15 : 0.54) * (lane ? 1.08 - 0.8 * p.brake : 1)
    const patchLoss = kind === 2 ? iceLoss * patch : Math.max(wash, 0.28 * sand)
    const gripLoss = Math.max(patchLoss, iceLoss * ice)
    const surfaceGrip = w.living && !voyage && !gap ? air.grip * worldGrip(w, p) : air.grip
    const tyres = (0.18 - 0.06 * p.slide) * (1 - gripLoss * 1.16) * surfaceGrip
    const response = mix(tyres, soar ? 0.118 : 0.094, blend)
    // In a sustained slide, excess lock scrubs the tires. A held key can
    // tighten the line gradually while countersteering keeps its full range.
    // Unequal braking tugs the nose towards the side with more grip.
    // Both wheels regain equal authority clear of a boundary or at rest.
    let bias = 0
    if (p.brake && !p.frost && (patch || freeze)) {
      const road = patchLoss * (1 - footprint) * (lane ? Math.sign(lane.center - p.x) : zone?.side ?? 0)
      const frost = iceLoss * freeze * (1 - freeze) * air.side
      bias = clamp(0.72 * (road * (1 - freeze) + frost * (1 - patch)), -0.1, 0.1)
    }
    const berm = powder * Math.sign(p.x) * 0.72
    const turn = sideways - pull - (bias * p.brake + berm) * Math.min(1, p.v / 12)
    const excess = Math.max(0, turn * Math.sign(bend))
    const scrub = p.slide * clamp(Math.abs(bend) * 6, 0, 1) * (excess / (0.15 + excess))
    // Apply only the tyre forces to the combined grip budget. Gravity
    // still acts on an icy hill even when both tyres are saturated.
    // Dune's extra droop keeps the tread on a crest or a raised kerb.
    // It cannot exceed the normal load of the road underneath it.
    const relief = vertical / 90 - curb * 0.85
    const contact = relief < 0 ? kart.loadLoss * relief : relief
    const grip = (1 - gripLoss) * surfaceGrip * (normal + contact - 0.1 * p.slide)
    const requested = (turn * (1 - scrub) - p.lateral) * roadHalfWidth * hz * response
    const relaxation = (0.53 + 0.14 * Math.min(1, speed / 48) + 0.14 * p.brake) * (1 - 0.4 * slick)
    p.tire = mix(p.tire, clamp(requested, -132 * grip, 132 * grip), relaxation)
    const longitudinal = driveForce / (56 * power)
    const lateral = p.tire / 64
    // Test squared demand first. A one percent margin keeps the exact
    // norm for every force on or close to the traction circle.
    const scale = grip > 0 && longitudinal * longitudinal + lateral * lateral < 0.99 * grip * grip
      ? 1 : 1 / Math.max(1, Math.hypot(longitudinal, lateral) / grip)
    // Keep the delivered effort in the contact patch. Retaining an
    // impossible demand would throw the kart sideways on regaining grip.
    p.tire *= scale
    const ax = clamp(driveForce * scale - gravity, -p.v * hz, (speedLimit * power - p.v) * hz)
    p.v = Math.max(0, p.v + ax / hz)
    p.lateral += p.tire / (roadHalfWidth * hz)
    let loadY = vertical
    if (gap && !overGap) {
      // The curved takeoff deck loads the springs before the jump.
      const front = frontAxle(p.car)
      const curvature = (rampSlope(gap, p.d + front) - rampSlope(gap, p.d + rearAxle)) / (front - rearAxle)
      loadY += Math.min(18, curvature * p.v * p.v)
    } else if (surfacing) {
      loadY += waveLoad(fork, p.d, w.tick, p.v, hz)
    } else if (ground === 0) {
      loadY += Math.sin(w.tick * 0.159 + p.d * 0.22) * Math.min(4, p.v * 0.1)
    } else if (lane) {
      // Runners glide quietly over ice, then chatter on packed snow.
      loadY += (runner - patch) * Math.sin((p.d - fork.start) * 0.79 + p.x * 4) * Math.min(4, p.v * p.v * 0.002)
    } else if (ground === 1) {
      // Ruts stay at the same position for every racer.
      loadY += Math.sin(p.d * 0.47 + p.x * 3) * Math.min(6, p.v * p.v * 0.003)
    }
    const bank = soar ? p.steer * 73 * deploy : 0
    // A folded axle no longer pins the splitter to a virtual road.
    // Close the extra travel with the actual clearance to the deck.
    const clearance = deploy ? (soar ? skyLift(fork, p.d) : seabedDepth(fork, p.d)) + p.altitude : 0
    suspension(p, ax + gravity, p.tire + pull * 22 + bank, loadY, rearKerb, frontKerb,
      soar ? wingPitch(p, fork) : 0, deploy * clearance)
  }
  const limit = lateralLimit(p)
  p.lateral = clamp(p.lateral, -limit, limit)
  // Sweep the pack together before testing any pickups or gate crossings.
  const x = p.x + p.lateral / hz
  const verticalSpeed = voyage ? p.climb : 0
  const trim = verticalSpeed ? Math.sqrt(Math.max(.78, 1 - verticalSpeed ** 2 / Math.max(1,p.v ** 2))) : 1
  const stride = (1 + 0.032 * bend * x) * trim / (hz * (path?.stretch ?? 1))
  move.power = power
  move.gap = gap
  move.overGap = overGap
  move.fork = fork
  move.path = path
  move.surfaceScale = 1
  move.soar = soar
  move.riding = riding
  move.x = x
  move.stride = stride
  move.distance = forwardSpeed(p) * stride
}

function collect(w, move, o) {
  const { p, distance, previousX, reach } = move
  if ((o.route ?? 0) !== p.route) return
  if (inTransit(p.route) && o.type !== 'box' && Math.abs(p.altitude - (o.altitude ?? 0)) > 1.38) return
  const ahead = o.d - p.d
  if (o.type === 'box') {
    if (o.d <= p.boxD || o.d >= w.end || (move.box && o.d > move.box.d)) return
    const from = distance > 0 ? clamp((ahead - reach) / distance, 0, 1) : 0
    const to = distance > 0 ? clamp((ahead + reach) / distance, 0, 1) : 1
    const x0 = mix(previousX, p.x, from)
    const x1 = mix(previousX, p.x, to)
    const gap = Math.abs(o.x - clamp(o.x, Math.min(x0, x1), Math.max(x0, x1))) * move.surfaceScale
    if (gap <= move.nearest) {
      move.box = o
      move.nearest = gap
    }
    return
  }
  if (ahead > 0 && ahead <= distance) move.crossings.push(o)
}

// Resolve contacts in road order. On the same mark, a direct hit grants
// immunity before ice. Keep trap creation order intact for network deltas.
const crossingOrder = (a, b) => a.d - b.d || (a.type === 'frost') - (b.type === 'frost')
function crossObject(w, move, o) {
  const { p, input, distance, previousX } = move
  const x = mix(previousX, p.x, (o.d - p.d) / distance)
  const gap = Math.abs(x - o.x) * move.surfaceScale
  if (o.type === 'ring') return skyGate(w, p, o, gap)
  const danger = hazard(o.type)
  if (gap > (danger ? 0.215 : 0.24)) return
  if (!p.jump) {
    if (danger) {
      if (o.owner !== p.id) hit(w, p, o.type)
    } else if (o.type === 'ramp' || o.type === 'geyser') {
      jump(w, p)
      armTrick(p, input.drift)
    } else if (o.type === 'star') {
      shield(p, 130)
      p.boost = Math.max(p.boost, 115)
      signal(w, p, 'star')
    } else {
      if (o.type === 'boost') repairKart(w, p)
      p.boost = Math.max(p.boost, o.type === 'portal' ? 111 : pilotSpecs[p.skin].padTicks)
      signal(w, p, 'turbo')
    }
  }
}

function advance(w, move, lead) {
  const { p, input, gap, overGap, fork, path, soar, riding } = move
  const previousX = p.x
  if (!p.route && w.track.world) guideShortcut(w, move)
  const edge = Math.abs(move.x)
  if ((overGap || (path && path.scale < 0.67)) && edge > 0.95) {
    move.x = clamp(move.x, -0.948, 0.948)
    p.lateral *= 0.57
  } else if (edge > 1) {
    // A fast kart can cross a bridge post and the edge in one tick.
    // Test the side at the actual crossing, including a sideways hit.
    const side = Math.sign(move.x)
    const exposed = soar ? openEdge(fork, p.d) : path && p.route === express &&
      cutEdge(fork, p.d + move.distance * (side - p.x) / (move.x - p.x)) === side
    if (exposed && !p.tether && !protectedDriver(p)) {
      if (!p.shield) {
        p.x = move.x
        wreck(p, w.tick)
        return
      }
      p.shield = 0
      p.immune = 65
      signal(w, p, 'guard')
    }
    const impact = rebound(move, w.end)
    if (impact === 'bank') {
      // Ploughing through powder costs speed but keeps the drift intact.
      // It must never grant immunity from the next trap.
      if (!p.contact || w.tick - p.contact > 24) {
        p.contact = w.tick
        signal(w, p, impact)
      }
    } else if (impact) {
      damageKart(w, p, side < 0 ? 'left' : 'right')
      p.immune = -32
      p.boost = 0
      p.charge = 0
      p.contact = w.tick
      signal(w, p, impact)
    }
  }
  p.x = move.x
  const distance = move.distance
  const destination = p.d + distance
  const takeoff = gap && !overGap && destination >= gap.start
  // A pickup or a hazard can change the velocity before we resolve a
  // crossing. Only the lip and the finish need this pre-impact speed.
  const forward = takeoff || destination >= w.end ? forwardSpeed(p) : 0
  // Reward following the moving stream, with leeway to correct a slide.
  // Completing the charge banks it once, even if the kart veers off line.
  if(soar && p.stream<streamGoal && !p.stun){
    p.stream=clamp(p.stream+distance*(riding?1:-.56),0,streamGoal)
    if(p.stream>=streamGoal){
      p.boost=Math.max(p.boost,2.5*hz)
      p.trail=Math.max(p.trail,2.5*hz)
      signal(w,p,'stream')
    }
  }
  // Sweep the kart from nose to tail. The question sphere has its own
  // generous collection envelope, independent of obstacle collisions.
  const reach = p.magnet ? magnetReach : 2.4
  move.box = null
  move.nearest = p.magnet ? 1.15 : 3.34 / roadHalfWidth
  move.reach = reach
  move.previousX = previousX
  nearby(w, p.d - reach, distance + 2 * reach, move.visit, false, move)
  const { crossings } = move
  if (crossings.length) {
    if (crossings.length > 1) crossings.sort(crossingOrder)
    for (const o of crossings) crossObject(w, move, o)
    crossings.length = 0
  }
  if (move.box) give(w, p, lead, move.box)
  const from = p.d
  p.d = destination
  if (w.living) crossWorld(w, move, from, signal, jump, hit)
  afterglow(w.track,p,from)
  if(touchPeril(w,p,previousX,distance))return
  if (takeoff) {
    const ticks=hz*flightTime(forward)
    if(p.jump<ticks){
      // Carry an existing hop into the updraft without losing altitude.
      if(p.glide<0){
        const fresh = !p.jump
        jump(w, p, ticks, 'jump', gap)
        if (fresh && p.jump >= rampTicks) armTrick(p, input.drift)
      } else if(ticks>=glideLanding){
        p.glide=hoverHeight(p)
        p.air=p.jump=Math.round(ticks)
      }
    }
  }
  if (path && inTransit(p.route) && advanceHeight(p, fork, from, speedLimit * move.power)) land(w,p)
  if (path && p.d>=fork.end)leave(p,fork)
  else if(!p.route){
    const next=junction(w.track,p.d)
    if(next){
      const x=distance ? p.x+(previousX-p.x)*(p.d-next.start)/distance:p.x
      if (w.track.world && !next.kind) enterShortcut(w, p, next, x)
      else join(p, next, x)
      if (p.route === glacier) signal(w, p, 'glacier')
      else if (next.kind) {
        if(p.jump){
          p.altitude = hoverHeight(p)
          p.climb = (hoverHeight(p,1)-p.altitude)*hz
          p.air=p.jump=p.rings=p.takeoff=0
          p.glide=-1
          clearTrick(p)
        }
        signal(w,p,p.route===sky?'soar':'float')
      }
    }
  }
  if (p.d >= w.end) {
    // An impact can change speed partway through this tick. Only the
    // final segment of motion covers the distance beyond the finish.
    p.finish = w.tick - Math.min(1, (p.d - w.end) / (forward * move.stride || distance))
    p.d = w.end
    p.dizzy = p.target = p.lob = 0
  }
}

// Keep temporary controls and swept motion outside snapshots. Seat order
// is stable while the contact pass sorts its own list by track position.
const frameKey = Symbol('frame')
function createFrame(w) {
  const seats = w.players.map((p) => {
    const move = {
      p, input: { ...idle }, sample: {}, air: null, power: 0, gap: null, overGap: null,
      fork: null, path: null, surfaceScale: 1, soar: null, riding: null, x: 0, stride: 0, distance: 0,
      previousX: 0, reach: 0, nearest: 0, box: null, row: 0, visit: null, crossings: [],
    }
    move.visit = (o) => collect(w, move, o)
    return move
  })
  return { seats, moves: [], humans: [], attacks: { waves: [], storms: [], throws: [] } }
}

const minFinishGrace = 30 * hz
const maxFinishGrace = 90 * hz
const graceFraction = 0.15
export function step(w, inputs) {
  if (w.done) return
  w.tick++
  if (w.tick <= 0) return
  const previous = w.event
  updateEvent(w)
  let lead = -Infinity
  for (let i = 0; i < w.players.length; i++) lead = Math.max(lead, w.players[i].d)
  if (previous !== w.event && w.event === 3) for (const p of w.players) if (!p.finish) give(w, p, lead)
  if (w.traps.length) activeTraps(w.traps, w.tick, w.traps)
  // Decide together before any kart moves or uses an item this frame.
  const { seats, moves, humans, attacks } = instanceBy(w, frameKey, w.players.length, createFrame)
  let count = 0
  for (let i = 0; i < seats.length; i++) {
    const p = w.players[i]
    const seat = seats[i]
    seat.p = p
    if (!p.bot) humans[count++] = p
    const inactive = p.finish || p.rescue
    if (!inactive && p.bot) botInput(w, p, undefined, seat.input, seat)
    else {
      seat.air = null
      readInput(seat.input, inactive ? idle : inputs[p.id])
    }
  }
  if (humans.length !== count) humans.length = count
  // A shield or jump pressed on this tick works in every seat. Resolve
  // simultaneous waves and drafting before anyone advances down the road.
  if (attacks.waves.length) attacks.waves.length = 0
  if (attacks.storms.length) attacks.storms.length = 0
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i]
    prepare(w, seat.p, seat.input, attacks)
  }
  for (let i = 0; i < attacks.waves.length; i++) {
    const p = attacks.waves[i]
    for (const r of w.players) if (shockRange(p, r)) hit(w, r)
  }
  for (let i = 0; i < attacks.storms.length; i++) {
    const p = attacks.storms[i]
    for (const r of w.players) if (stormRange(p, r)) hit(w, r, 'storm')
  }
  let airborne = attacks.throws.length > 0, impact = false
  for (let i = 0; i < seats.length; i++) {
    const p = seats[i].p
    if (p.lob) airborne = true
    else if (p.target) impact = true
    slipstream(w, p)
  }
  // Award every draft before resolving impacts, so a simultaneous
  // shield block keeps its cue regardless of the thrower's seat.
  if (impact) for (const p of w.players) if (p.target && !p.lob) {
    const r = w.players[p.target - 1]
    if (r && samePath(p, r) && !r.dizzy) hit(w, r, 'fizz')
    p.target = 0
  }
  if (attacks.throws.length) launchBottles(w, attacks.throws)
  let active = 0
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i]
    if (seat.p.finish || seat.p.rescue) continue
    driveImpact(w, seat)
    drive(w, seat)
    if (w.living) integrateWorld(w, seat, signal)
    moves[active++] = seat
  }
  if (moves.length !== active) moves.length = active
  contacts(moves, w.tick, speedLimit * powerScale[w.power], w.end, w)
  if (w.contest?.rule === 'pulse') pulse(w, hit, signal)
  for (let i = 0; i < active; i++) advance(w, moves[i], lead)
  if (w.living) tickWorld(w)
  if (airborne) for (const p of w.players) if (p.target) {
    const r = w.players[p.target - 1]
    if (!r || r.finish || !samePath(p, r)) p.lob = p.target = 0
  }
  if (w.prize !== 'off') scatter(w)
  if (w.contest && advanceContest(w, moves, signal)) {
    w.done = true
    return
  }
  if (humans.length < w.players.length) adapt(w, humans)
  // In team and cargo races the computer drivers can still score.
  // Eliminated drivers retire without starting a finish countdown.
  const field = tracksWholeField(w) ? w.players : humans
  let finished = 0, crossed = false
  for (let i = 0; i < field.length; i++) if (field[i].finish) {
    finished++
    if (field[i].d >= w.end) crossed = true
  }
  // A lone survivor can no longer be knocked out. If a rival won on
  // distance, start the usual grace period instead of waiting for timeout.
  const retired = finished === field.length
  if (w.format === 'elimination' && !crossed && (retired || !lastAtRisk(w)))
    crossed = w.players.some(p => p.finish && p.d >= w.end)
  // A longer race spreads the pack out. Scale the first finisher's grace
  // period with elapsed time, keeping the same short final warning if
  // nobody finishes. Neither countdown can move the course limit.
  if (!w.lesson && !w.deadline) {
    if (w.tick + minFinishGrace >= w.track.limit) w.deadline = w.track.limit
    else if (crossed) {
      const grace = clamp(Math.ceil(w.tick * graceFraction), minFinishGrace, maxFinishGrace)
      w.deadline = Math.min(w.track.limit, w.tick + grace)
    }
  }
  // After the last human retires, let the next actual crossing decide
  // the winner unless an earlier knockout leaves a sole survivor.
  const decided = retired && (w.format !== 'elimination' || crossed)
  w.done = decided || (w.deadline > 0 && w.tick >= w.deadline)
}
