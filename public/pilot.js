import { instance } from './instance.js'
import { kartDefaults, pilotDefaults } from './roster.js'
import {
  curve,
  clamp,
  visibleObjects,
  hz,
  magnetReach,
  jumpTicks,
  terrainLine,
  terrainAt,
  bendPull,
  draftReach,
  turnRate,
  topSpeed,
  kartSpecs,
  pilotSpecs,
  powerScale,
  forwardSpeed,
  tournis,
} from './track.js'
import {
  junction, samePath, sky, pathPull, pathCurve, jet, jetHeight, jetLift, streamGoal, streamActive,
  express, scenic, glacier, cutBridge, cutRamp, cutEdge, routeLength, water, wetting,
} from './branches.js'
import { frozenLane, iceDepth } from './glacier.js'
import { inTransit } from './altitude.js'
import { protectedDriver, warningAt } from './perils.js'
import { targets } from './challenges.js'
import { damage, mutation, mutationScale } from './impact.js'
import { pigmentGrip } from './play-craft.js'
import { coreSpeed, spaceLine } from './play-space.js'
import { nearSite } from './world-state.js'
import { shortcutStatus } from './shortcut.js'
import { openView, visibleWorldTargets } from './worlds.js'
import { echoToFollow, formation, friendlyFire, intent, lineWidth, pulseTarget, sprint } from './tactics.js'
import { gapAt, rampLength, requiredSpeed } from './gaps.js'
import {botTrick} from './tricks.js'
import { vaultCue, vaultReady, vaultTiming, vaultWindow } from './vault.js'
import { bottleTarget, incomingBottle, stormRange, tossTicks } from './fizz.js'
import { conditions, roadConditions, fire, frost, frontAt, weatherDepth, weatherPatch } from './weather.js'

export const hazard = (type) =>
  type === 'rock' || type === 'cone' || type === 'moving' || type === 'gum' || type === 'frost'
const lanes = [-0.79, -0.63, -0.44, -0.22, 0, 0.22, 0.44, 0.63, 0.79]
const sq = (n) => n * n
// Timers count down before the sweep, even for a box already in reach.
const arrivalTicks = (metres, speed) => Math.max(1, Math.ceil(metres * hz / speed))
const turnAt = (track, d, path, sample) => pathCurve(track, d, path, curve(track, d), null, sample)
// Pilots in the same race plan in sequence. Reuse their cost rows
// without keeping another room's traffic or objects alive.
const plannerKey = Symbol('planner')
function createPlanner(world) {
  const row = () => ({ cost: new Float64Array(lanes.length), first: new Float64Array(lanes.length) })
  const plan = {
    entry: row(), onward: row(), penalties: new Float64Array(lanes.length), stages: [], objects: [], traffic: [],
    sample: {}, driver: null, limit: 0, count: 0, springboard: false, skipBoxes: false,
    gate: null, ramp: null, landing: null, consider: null,
  }
  plan.consider = (o) => {
    const p = plan.driver
    // The illuminated next ring stays visible even through fog.
    if (p.rings && o.type === 'ring' && o.index === p.rings) {
      plan.gate = o
      return
    }
    if ((o.route ?? 0) !== p.route || o.owner === p.id || o.d <= p.d || o.d >= world.end || o.d > plan.limit) return
    if (o.type === 'ring' && o.index !== p.rings) return
    if (plan.springboard) {
      if (o.type === 'ramp') plan.ramp = o
      if (plan.ramp && o.type === 'cone') plan.landing = o
    }
    // A full-width row covers every line. Keep aiming at the pads.
    if (plan.skipBoxes && o.type === 'box') return
    // Static rows arrive in distance order. Merge each loose trap and
    // event into that order before deciding which turns they share.
    const objects = plan.objects
    let i = plan.count++
    while (i) {
      const prev = objects[i - 1]
      if (prev.d < o.d || (prev.d === o.d && prev.type <= o.type)) break
      objects[i--] = prev
    }
    objects[i] = o
  }
  return plan
}
const pickupValue = [0.45, 0.95, 4.2]
const planningInterval = [15, 9, 6]
const driftThreshold = [1.16, 1.08, 0.98]
const reactionTicks = [155, 56, 17]
const exposureLimit = [50, 28, 12]

function siteReward(role,jumper,style) {
  if (role === 'shortcut') return 3.7
  if (role === 'boost') return 2.8
  if (role === 'jump') return jumper ? 3.2 : 1.6
  // Some drivers like to play the switches. Others leave them alone.
  return 0.95 + style
}

function steeringCost(cost, need, reach) {
  return cost + 0.58 * need + 40 * sq(Math.max(0, need - reach))
}

// A destination's traffic and terrain affect every incoming line equally.
// Choose the cheapest approach first, preserving the leftmost tie. Once all
// destinations agree on the first move no later stage can change it.
function approaches(paths, next, origin, pull, reach) {
  const { cost, first } = next
  if (!paths) {
    for (let i = 0; i < lanes.length; i++) {
      first[i] = lanes[i]
      cost[i] = steeringCost(0, Math.abs(lanes[i] - origin + pull), reach)
    }
    return false
  }
  let agreed = true
  for (let i = 0; i < lanes.length; i++) {
    const x = lanes[i]
    let best = Infinity, from = 0
    for (let j = 0; j < lanes.length; j++) {
      // Steering can only add cost. An equal start cannot beat the
      // earlier lane, which keeps its priority on a tie.
      const prior = paths.cost[j]
      if (prior >= best) continue
      const value = steeringCost(prior, Math.abs(x - lanes[j] + pull), reach)
      if (value < best) {
        best = value
        from = j
      }
    }
    cost[i] = best
    first[i] = paths.first[from]
    if (first[i] !== first[0]) agreed = false
  }
  return agreed
}

// Sample active human driving, irrespective of position or race gaps.
// Smooth the group average over several seconds and synchronize one integer.
export function adapt(w, humans) {
  if (w.tick < 3 * hz || w.tick % (hz / 2) || w.event === 4) return
  let sum = 0,
    count = 0
  for (const p of humans) {
    // Rivals match the pace a driver sets on the road, not the speed
    // scrubbed away while scraping a rail.
    if (p.finish || p.rescue || p.stun || p.v < 6 || Math.abs(p.x) > 0.9) continue
    sum += clamp((forwardSpeed(p) / powerScale[w.power] - 20) / 40, 0, 1)
    count++
  }
  if (count) w.pace += Math.round(((1000 * sum) / count - w.pace) / clamp(w.tick / hz, 5, 10))
}

const surfs = (w) => w.level > 0 && w.pace > 400
const near = (r, p, range) => r !== p && !r.finish && !r.rescue && r.d >= p.d - 1 && r.d <= p.d + range
const visible = (r, p, range) => near(r, p, range) && samePath(r, p)

// Read the distances and hazards on the approach boards. Once there
// isn't room to change sides, straighten up on the road within reach.
function entrance(world, p, fork, range, pilot, kart, jumper) {
  const speed = forwardSpeed(p)
  const toGate = fork.start - p.d
  const line = (p.x + p.lateral * 0.15) * fork.side
  if (toGate < speed * 0.33 && Math.abs(line) > 0.16) return Math.sign(line) * 0.5 * fork.side

  const access = world.track.world && shortcutStatus(world,fork)
  if (access && (access.closed || access.closing)) return -.5 * fork.side
  let traffic = 0, queue = 0
  for (const r of world.players) {
    // The lane a rival has just entered is visible at the mouth.
    // Ignore traffic once it disappears around the divider.
    if (!near(r, p, range) || r.d > fork.start + 18) continue
    const side = Math.sign(r.route) || clamp(r.x * fork.side * 2.2, -1, 1)
    if (access && !r.route && r.d > p.d && side > .4) queue++
    traffic += side * (1 - 0.5 * (r.d - p.d) / range)
  }
  // Count only drivers visibly lining up for the marked shortcut.
  if (access && queue >= access.remaining) return -.5 * fork.side
  const saved = Math.round(routeLength(fork, scenic)) - Math.round(routeLength(fork, express))
  const protectedRun = p.shield > arrivalTicks(toGate, speed) || p.item === 2 || p.item === 6
  const inventory = fork.noBoxes ? 0 : p.reserve ? 0.34 : p.item ? 0.1 : -0.26
  // Bao and the Titan shrug off a bad gate. Pixel and Pico profit from
  // the springboard, while Kiko can string together the wide road's pads.
  const tough = pilot.stunTicks < pilotDefaults.stunTicks || kart.impactSpeed > kartDefaults.impactSpeed
  const affinity = pilot.padTicks > pilotDefaults.padTicks ? -0.55 : tough || (cutRamp(fork) && jumper) ? 0.32 : 0
  const risk = cutBridge(fork) && !protectedRun ? 0.24 : 0
  const finalGate = fork === world.track.forks.at(-1) ? world.level * 0.1 : 0
  const score = 0.84 * p.style + 0.13 * world.level + inventory + affinity + finalGate +
    (saved - 70) / 105 + (protectedRun ? 0.34 : 0) - risk + 0.23 * line - 0.62 * traffic
  return (score > 0 ? 0.5 : -0.5) * fork.side
}

// Cautious pilots prefer a steady flight. Once a crossing of the
// ribbon has nearly filled the gauge, they will try to complete it.
function chaseJet(w,p,f) {
  if (p.route !== sky || !f || p.stream >= streamGoal) return false
  const confident=p.style+.45*w.level+w.pace/1000>.28
  return (confident || p.stream>=streamGoal*.85) && streamActive(f,p.d+streamGoal-p.stream)
}

function observe(traffic,index,r,role,d,speed) {
  const ahead = (traffic[index] ??= {})
  ahead.x = r.x
  ahead.closing = role === 'echo' ? 0 : r.v - speed
  ahead.draft = role !== 'echo' && speed < r.v + 4
  ahead.gap = r.d - d
  ahead.role = role
  ahead.width = lineWidth(role)
}

// Re-plan a sequence of reachable lines over the next 2 seconds. Travel cost
// depends on steering against the bend, slipstream, traffic and pickup value.
export function planLine(world, p, air=conditions(world.track,p.d,world.tick,p.x,p.dazzle), cursor) {
  const range=air.range
  const speed = Math.max(24, p.v),
    horizon = Math.min(range, speed * 2)
  if(horizon<=0)return p.line
  const plan = instance(world, plannerKey, createPlanner)
  const { entry, onward, penalties, stages, objects, traffic } = plan
  const warning = warningAt(world,p)
  const fork=junction(world.track,p.d,range)
  const road = fork && !fork.kind ? p.route : 0
  const charging=chaseJet(world,p,fork)
  const pilot = pilotSpecs[p.skin], kart = kartSpecs[p.car]
  const jumper = pilot.jumpTime > 1 || pilot.landingBoost
  const choice = fork && !fork.kind && !p.route && (!p.rings || p.rings === 3)
    ? entrance(world, p, fork, range, pilot, kart, jumper) : null
  plan.driver = p
  plan.limit = p.d + horizon
  plan.springboard = road === express && cutRamp(fork)
  plan.skipBoxes = road === scenic || p.route === glacier
  plan.gate = plan.ramp = plan.landing = null
  plan.count = 0
  visibleObjects(world, p, plan.consider, p.rings ? Math.max(56, horizon) : horizon, undefined, cursor)
  const { gate, ramp, landing } = plan
  if (gate) return gate.x + p.style * [0.28, 0.17, 0.06][world.level]
  // Take the springboard only when the visible gate is within the
  // current jump's reach. Leave a few ticks for drag and steering.
  const avoidRamp = landing &&
    (jumpTicks(world, p) - 3) * forwardSpeed(p) < hz * routeLength(fork, express, ramp.d, landing.d)
  targets(world, p, horizon, plan.consider)
  if (world.track.world) visibleWorldTargets(world, p, horizon, plan.consider)
  // Keep one steering decision for objects less than four metres apart.
  // Fill gaps with regular samples at least ten metres from any decision.
  let count = 0, i = 0, sample = Math.min(18, 0.8 * horizon)
  while (i < plan.count || sample < horizon) {
    const row = (stages[count++] ??= { distance: 0, first: 0, end: 0 })
    const distance = i < plan.count ? objects[i].d - p.d : Infinity
    row.first = i
    if (sample < horizon && sample + 10 <= distance) {
      row.distance = sample
      sample += 27
    } else {
      row.distance = distance
      if (sample < distance + 10) sample += 27
      const start = objects[i++].d
      while (i < plan.count && objects[i].d - start < 4) i++
    }
    row.end = i
  }
  let rivals = 0
  for (const r of world.players) {
    if (!visible(r, p, range)) continue
    const role = world.contest ? intent(world,p,r) : ''
    observe(traffic,rivals++,r,role,p.d,speed)
  }
  if (world.contest?.rule === 'pulse') pulseTarget(world,p,traffic,rivals)
  if (world.format === 'echo') {
    const ghost = echoToFollow(world,p,range)
    if (ghost) observe(traffic,rivals++,ghost,'echo',p.d,speed)
  }
  const repair = world.living && damage(world,p)
  const form = world.living && mutation(world)?.kind
  const scale = world.living ? mutationScale(world,p) : 1
  const terrain = !p.route && world.track.sites && world.track.world
  const paint = terrain === 'paint'
  const weight = charging || choice !== null ? 5 : 0.55
  const reward = (pickupValue[world.level] * world.pace) / 700
  const reach = draftReach(world, p)
  const origin = p.x + p.lateral * (p.route === glacier && p.terrain === 2 ? 0.19 : 0.08)
  let paths,
    next = entry,
    last = 0
  let nextTurn
  for (let i = 0; i < count; i++) {
    const { distance, first, end } = stages[i]
    const d = p.d + distance
    // Distance along the longer road can be substantially greater than
    // progress towards the finish. Time steering and protection in metres.
    const metres = road ? routeLength(fork, p.route, p.d, d) : distance
    const t = metres / speed,
      dt = (metres - last) / speed
    const edge = road === express && cutEdge(fork, d)
    const bend = nextTurn ?? turnAt(world.track, d, p.route, plan.sample)
    const pull = dt*pathPull(fork,d,world.tick,p.route,bendPull(bend,speed),air.wind,speed)
    if (approaches(paths, next, origin, pull, dt * 1.32)) return next.first[0]
    // Use the next visible stage on this road as the lookahead,
    // reusing its bend when that stage becomes the current one.
    if (road && i + 1 < count) {
      const ahead = p.d + stages[i + 1].distance
      nextTurn = turnAt(world.track, ahead, road, plan.sample)
    }
    const future = road ? nextTurn ?? bend : curve(world.track, p.d + Math.min(horizon, distance + 34))
    const apex = 0.52 * bend - 0.22 * future + p.style * 0.13
    const aim = charging ? jet(fork,Math.min(fork.end,p.d+distance*[.06,.48,.81][world.level]),world.tick) : choice??apex
    const ribbon = fork?.kind === glacier && d >= fork.start && d < fork.end ? frozenLane(fork, d) : null
    const front = !p.route && frontAt(world.track, d)
    const patch = front && (front.type === frost || front.type === fire) && weatherPatch(world.track, front, d)
    const surface = p.route ? null : terrainLine(world.track, d, world.tick)
    const open = terrain && openView(world.track,p.d,distance)
    const current = open ? spaceLine(world,d) : null
    const clear = !ribbon && current == null && !(open && paint) && !warning && !edge && !patch && !surface
    for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
      const x = lanes[laneIndex]
      let penalty = weight * sq(x - aim) + 0.05 * sq(x - p.line)
      if (clear) {
        penalties[laneIndex] = penalty
        continue
      }
      if (ribbon) {
        // The slick line carries speed. A tight bend favours the snow
        // shoulder, especially for a cautious pilot without ice tyres.
        const margin = iceDepth(ribbon, x)
        const risk = kart.iceTyres ? 0 : Math.abs(bend) * (0.92 - 0.25 * world.level)
        if (margin >= 0) penalty += risk - (p.boost > t * hz ? 0.98 : 0.71) - 0.4 * margin
      }
      if (current != null) penalty += 2.3 * sq(current - x)
      if (open && paint) penalty += 3 * (1 - pigmentGrip(world,d,x,p.id))
      if(warning) penalty+=26*sq(Math.max(0,x*warning.side+.38))
      if (edge) penalty += 12 * sq(Math.max(0, x * edge - 0.32))
      const lane = patch && weatherDepth(patch, x) >= 0
      const ground = lane && front.type === frost ? 2 : terrainAt(world.track, d, x, world.tick, surface)
      if(lane && front.type===fire)penalty-=1.12
      if (ground === 1 && !kart.sandProof && p.boost < t * hz) penalty += 2.9
      if (ground === 0) penalty += form === 'amphibious' ? -1.45 : surfs(world) ? -0.33 : pilot.hydrofoil ? 0 : 0.7
      if (ground === 2) penalty += p.boost > t * hz ? -0.38 : kart.iceTyres ? 0.1 : 0.58
      penalties[laneIndex] = penalty
    }
    // Classify each pickup and project each rival once for the whole row.
    // Protection and magnetism can expire between two objects in one row.
    for (let j = first; j < end; j++) {
      const o = objects[j]
      const danger = hazard(o.type) || o.role === 'danger' || (avoidRamp && o === ramp)
      let radius = 0.17, value = reward, precision = false
      if (danger) {
        const ticks = arrivalTicks(o.d === d ? metres : routeLength(fork, road, p.d, o.d), speed)
        // A jump skips the ramp. A shield has to last through the landing gate.
        const hit = o === ramp ? arrivalTicks(routeLength(fork, road, p.d, landing.d), speed) : ticks
        if (!o.role && (p.shield > hit || p.jump > ticks)) continue
        radius = o.role ? o.radius + .06 : road ? 0.34 : 0.27
        value = -10
      } else if (o.type === 'site') {
        radius = o.radius
        value = siteReward(o.role,jumper,p.style)
        precision = true
      } else if (o.type === 'ring') value = 1.2 + world.level * 0.9 + p.style
      else if (o.type === 'box') {
        if (form === 'magnetic' || p.magnet && p.magnet > arrivalTicks(routeLength(fork, road, p.d, o.d - magnetReach), speed)) continue
        value = p.spare ? 0.85 : p.item ? 2.1 : 3.8
      } else if (ribbon && o.type === 'ramp' && (jumper || p.style > 0.6)) value += 3.2
      else if (road === scenic) {
        value += o.type === 'star' ? 1.6 : 0.35
        precision = true
      }
      if (repair && (o.type === 'box' || o.type === 'boost')) value += 2.8
      for (let k = 0; k < lanes.length; k++) {
        const miss = Math.abs(lanes[k] - o.x)
        if (miss < radius) penalties[k] -= precision ? value - 3 * sq(miss) : value
      }
    }
    for (let j = 0; j < rivals; j++) {
      const r = traffic[j]
      const gap = r.gap + r.closing * t
      const normal = Math.abs(gap) < 4 ? 2.7 : gap > 5 && gap < reach - 1 && r.draft ? -0.49 : 0
      const effect = r.role ? formation(world,r.role,gap,t,normal) : normal
      if (!effect) continue
      const width = effect > 0 ? r.width * scale : r.width
      for (let k = 0; k < lanes.length; k++) {
        if (Math.abs(lanes[k] - r.x) < width) penalties[k] += effect
      }
    }
    for (let k = 0; k < lanes.length; k++) next.cost[k] += penalties[k] / (1 + 0.7 * t)
    paths = next
    next = next === entry ? onward : entry
    last = metres
  }
  let best = 0
  for (let i = 1; i < lanes.length; i++) if (paths.cost[i] <= paths.cost[best]) best = i
  return paths.first[best]
}

function useItem(w, p, turn, range, gap, pushing, core, cursor) {
  if (w.format === 'leapfrog' && friendlyFire(w,p,range)) return false
  // A rising damage gauge is visible in every seat. React only after
  // the normal item delay, and spend a defence the driver already owns.
  const guard = p.item === 2 || p.item === 6
  const jump = p.item === 5 || p.item === 9 || p.item === 11
  if ((guard || jump) && p.exposure >= exposureLimit[w.level] && !protectedDriver(p) && !p.shield) return true
  if (gap) {
    const speed = forwardSpeed(p)
    if (p.item === 4 || p.item === 10) return false
    if (jump) {
      // Avoid launching before the lip. Keep a jump in reserve to
      // recover a short flight, just as a player can.
      if (p.d < gap.start) return p.item === 11 && speed < requiredSpeed(gap) && gap.start - p.d < 2
      return p.glide < 0 && p.jump <= 10 && gap.end - p.d > (speed * (p.jump - 1)) / hz
    }
    if (speed < requiredSpeed(gap) && (p.item === 1 || p.item === 6 || p.item === 12)) return true
  }
  // Give the pilot two planning intervals to notice the same warning
  // as a human. A jump in flight or underwater only fires the jets.
  if (guard || (jump && !p.jump && !inTransit(p.route))) {
    const remaining = incomingBottle(w, p)
    if (remaining && tossTicks - remaining >= 2 * planningInterval[w.level] &&
        Math.max(p.jump, p.shield, Math.abs(p.immune)) <= remaining) return true
  }
  // The planetary entrance requires wheel contact. Save a jump for
  // after the launch, unless it was already needed to dodge a warning.
  if (core && jump) return false
  if (p.item === 1) return p.boost < 8 && (Math.abs(turn) < (pushing ? .84 : .55) || w.end - p.d < 145)
  if (p.item === 3) return w.players.some((r) => visible(r, p, range))
  if (p.item === 4 || p.item === 10) return Math.abs(turn) > 0.5
  if (p.item === 5 && p.v > 24 && p.boost < 5 && !p.jump && Math.abs(turn) < 0.7) return true
  if (p.item === 6 && p.boost < 12) return true
  if (p.item === 7) return p.magnet < hz
  if (p.item === 8) return w.players.some((r) => near(r, p, range) && stormRange(p,r))
  if (p.item === 9 && !p.jump && p.v > 24 && Math.abs(turn) < 0.5) return true
  if (p.item === 11) return !p.jump && (p.v < 38 || Math.abs(turn) < 0.7)
  if (p.item === 12) return p.boost < 15 && !p.jump
  if (p.item === tournis) return !p.target && (w.tick - p.activeSince > 4 * hz || !!bottleTarget(w, p, range))
  if (p.item === 2 && w.players.some((r) => visible(r, p, range) && r.d - p.d < 30)) return true
  let danger = false
  const horizon = Math.min(27,range)
  const check = o => {
    if ((o.route ?? 0) !== p.route || o.d <= p.d || o.owner === p.id) return
    const margin = o.role === 'danger' ? o.radius + .06 : hazard(o.type) ? .35 : 0
    if (Math.abs(o.x - p.x) < margin) danger = true
  }
  visibleObjects(w,p,check,horizon,undefined,cursor)
  if (!danger && w.track.world) visibleWorldTargets(w,p,horizon,check)
  return danger
}

// Sample the visible current where the kart is heading. Brake dives and
// drift climbs. Lead with vertical speed so the pilot can coast through
// the target instead of reversing the controls on every frame.
function trim(w,p,f,range) {
  let aim=0
  if (chaseJet(w,p,f)) {
    const ahead=Math.min(range,forwardSpeed(p)*[.08,.18,.25][w.level])
    aim=jetLift(f,Math.min(f.end,p.d+ahead),w.tick)
  } else if (w.level>0 && streamActive(f,p.d)) {
    // Pass a slower driver above or below when the lane is occupied.
    // Release the controls for a neutral approach to the next pickup.
    let soonest=2
    for(const r of w.players){
      const closing=p.v-r.v
      if(closing<=3 || r.d<=p.d || Math.abs(r.x-p.x)>=.32 || !visible(r,p,Math.min(range,18))) continue
      const eta=(r.d-p.d)/closing
      if(eta>=soonest)continue
      soonest=eta
      aim=r.altitude<.3?2:-1.55
    }
  }
  const error=aim-p.altitude-.15*p.climb
  const tolerance=jetHeight*[.52,.34,.2][w.level]
  return Math.abs(error)>tolerance ? Math.sign(error) : 0
}

// Spot the summit on a normal planning tick. Once committed, keep
// checking the same camera range and release window as a human driver.
const vaultHold = .6
const releaseAt = [.19, .14, .09]
function loadVault(w, p, phase, steer, range) {
  if (phase <= 0 || Math.abs(steer) > .3 || Math.abs(p.x + p.lateral * .35) > .75) return false
  if (vaultWindow(phase) && (p.slide < .05 || (vaultReady(p) && phase <= releaseAt[w.level]))) return false
  // At high speed the landing may still be out of sight. Require a clear
  // view just over the summit and never inspect terrain beyond that view.
  const speed = forwardSpeed(p)
  const runway = Math.min(range, speed * (phase + vaultTiming.lead))
  return runway >= speed * (phase + vaultTiming.start) && p.d + runway < w.end &&
    openView(w.track, p.d, runway) && Math.abs(curve(w.track, p.d + runway)) < .7 && !warningAt(w, p)
}

export function botInput(w, p, air, out = {}, seat) {
  const skill = w.pace / 1000
  const interval = planningInterval[w.level] + Math.round((0.5 - skill) * 6)
  const fork = p.route ? junction(w.track, p.d) : null
  const path = inTransit(p.route) && fork
  const planning = (w.tick + p.id) % interval === 0
  // Sight only affects planning, item use and a visible takeoff. Grip
  // and wind still apply every tick, even between decisions.
  const approach = gapAt(w.track, p.d, 58)
  const site = w.track.world === 'orbit' && !p.route && nearSite(w.track,p.d)
  const toCore = site?.kind === 'core' ? site.d - p.d : 0
  const ready = p.item && !p.stun &&
    w.tick - p.activeSince > reactionTicks[w.level] * (1.3 - 0.6 * skill)
  const crest = planning || p.slide >= .05 ? vaultCue(w, p) : Infinity
  air ??= planning || ready || approach || toCore > 0 || crest <= vaultHold
    ? conditions(w.track, p.d, w.tick, p.x, p.dazzle)
    : roadConditions(w.track, p.d, w.tick, p.x)
  // The kart reaches the ramp independently of how far its pilot sees.
  if (seat) {
    seat.air = air
    seat.fork = fork
    seat.gap = approach && approach.start <= p.d + rampLength ? approach : null
  }
  if (planning) {
    p.line = planLine(w, p, air, seat)
    if (path) p.trim = trim(w,p,path,air.range)
  }
  const turn = turnAt(w.track, p.d + 4, p.route, seat?.sample)
  const sliding = p.route === glacier && !p.jump && p.terrain === 2
  const catchSlide = sliding && Math.abs(p.x + 0.31 * p.lateral) > 0.82 && p.x * p.lateral > 0
  const driftPerk = w.contest?.rule === 'spring' || w.contest?.rule === 'overcharge'
  const drift =
    (p.terrain === 0 && surfs(w)) ||
    ((Math.abs(turn) > driftThreshold[w.level] - skill * 0.55 - (driftPerk ? .29 : 0) ||
      (sliding && w.level > 0 && (p.charge || Math.abs(p.lateral) > 0.42))) &&
      p.v > 30 &&
      p.charge < 0.95 &&
      p.boost < 10 &&
      !p.jump)
  const err =
    p.line - p.x - p.lateral * (((p.terrain === 2 || p.frost) && !kartSpecs[p.car].iceTyres) || p.jump ? 0.25 : 0.13)
  const pull = pathPull(path,p.d,w.tick,p.route,bendPull(turn,p.v),air.wind,p.v)
  const wet = path && p.route === water ? wetting(path, p.d) : 0
  const steer =
    p.glide >= 0
      ? clamp((err * 6.3 + pull * 0.32) / 1.32, -1, 1)
      : clamp((err * 6.3 + pull) / turnRate(p.car, p.slide, p.brake, wet), -1, 1)
  // Ease off for learners and leave room to gain time through clean corners.
  const pushing = w.contest && sprint(w,p)
  const target =
    (pushing ? 3.8 : 0) +
    Math.max(20, 19.5 + 29 * skill + Math.min(0, skill - 0.42) * 7) +
    (w.level - 1) +
    p.style * 1.8 +
    Math.max(0, skill - 0.7) * 14
  const gap = approach && approach.start <= p.d + air.range ? approach : null
  // Drivers can anticipate a visible lip but have to reach it on their
  // own throttle. A curve or an impact can still cost them the jump.
  const core = toCore > 0 && toCore <= air.range && openView(w.track,p.d,toCore)
  const takeoff = gap ? (requiredSpeed(gap) + 6) / powerScale[w.power] : core ? coreSpeed + 6 : 0
  out.steer = steer
  out.brake = path ? p.trim < 0 : catchSlide
  out.drift = path ? p.trim > 0 : p.jump ? botTrick(w, p) : !catchSlide && drift
  out.gas = Math.min(1, Math.max(target, takeoff) / topSpeed[p.car])
  out.use = !!ready && useItem(w, p, turn, air.range, gap, pushing, core, seat)
  if (crest <= vaultHold && !gap && !core && !out.drift && !out.brake && !out.use)
    out.drift = loadVault(w, p, crest, steer, air.range)
  return out
}
