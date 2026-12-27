import { amount, frontAt, rain, fog, fire, sandstorm, frost, blizzard } from './weather.js'
import { flash } from './atmosphere.js'
import { lightAt } from './exposure.js'
import {
  airborne,
  channel,
  contactDepth,
  depth,
  glacier,
  jet,
  jetHeight,
  jetLift,
  jetRadius,
  sky,
  skyLift,
  water,
} from './branches.js'
import { envelope, inTransit } from './altitude.js'
import { skiDepth, snow } from './glacier.js'
import { scoreMotion } from './race-cues.js'
import { diveState } from './submerge.js'
import { skyView } from './stratosphere.js'
import { clamp, sectionAt, smooth } from './math.js'
import { target } from './soundstage.js'
import { createEngine } from './engine.js'
import { draftThreshold } from './game.js'
import { tyreSlip, wheelLoad } from './traction.js'
import { roadHalfWidth, forwardSpeed, hoverHeight, hz } from './track.js'

// Resonance of surge, rockfall, electric arc, ice, lava and roots.
const hazardTone = [825, 322, 3710, 2480, 579, 1070]

const drain = 56
const rise = (segment, d) => channel(segment, d, sky).y + skyLift(segment, d)

// The wing hears a headwind on a steep dive even with a centred stick.
// Gliders crossing an ordinary gap follow the same pressure envelope.
function airstream(w, p, scene, segment) {
  if (p.route !== sky || segment?.kind !== sky) {
    if (p.jump) {
      const h = hoverHeight(p)
      scene.wing = smooth(h / 2.6)
      scene.lift = clamp(((hoverHeight(p, 1) - h) * hz) / 9, -1, 1)
    }
    return
  }
  const { d, altitude } = p
  const side = (jet(segment, d, w.tick) - p.x) / jetRadius
  const vertical = (jetLift(segment, d, w.tick) - altitude) / jetHeight
  const gradient = (rise(segment, d + 2) - rise(segment, d - 2)) * 0.25
  scene.wing = airborne(segment, d)
  scene.jet = scene.wing * smooth(1.42 - Math.hypot(side, vertical))
  scene.high = skyView(segment, d) * clamp(1 + 0.067 * altitude, 0.62, 1.2)
  scene.lift = clamp(scene.trim + (gradient * forwardSpeed(p)) / 22, -1, 1)
}

// One read of the actual road per seat drives both orchestration and
// sound design. A tunnel for one driver need not silence a rival's sea.
function sceneFor(w, p) {
  const front = frontAt(w.track, p.d, 94)
  const climate = front?.type ?? 0
  const intensity = amount(front, p.d)
  const { tunnel, shade, exit } = lightAt(w.track, p.d, p.dazzle)
  const lap = Math.max(0, Math.floor(p.d / w.track.length))
  const flight = p.route === sky || p.glide >= 0
  const dive = p.route === water
  const section = sectionAt(w.track.voyages, w.track.length, p.d, 0, drain)
  const frozen = p.route === glacier && section?.kind === glacier
  const trim = inTransit(p.route) ? clamp(p.climb / envelope(p.route).limit, -1, 1) : 0
  const column = dive && diveState(w.track, p.d, undefined, p.altitude)
  const immersion = dive ? column[0] : 0
  const pressure = dive ? clamp(column[2] / 10, 0, 1.25) : 0
  const lip =
    inTransit(p.route) && section?.kind === p.route && depth(section, p.d) <= contactDepth(p.route)
  const rolling = !p.jump && !p.rescue && ((!flight && !dive) || lip)
  const spray = (rolling && p.terrain === 0) || (dive && immersion < 0.5)
  // Wet rubber keeps throwing spray for several wheel revolutions. Both
  // the tail and the initial bead of foam follow the road in replays.
  const runoff =
    rolling && !spray && section?.kind === water && p.d >= section.end
      ? smooth(1 - (p.d - section.end) / drain)
      : 0
  const scene = {
    lap,
    rolling,
    spray,
    scrub: rolling ? tyreSlip(p) : 0,
    intensity,
    climate,
    front,
    flight,
    water: dive,
    ice: frozen ? skiDepth(section, p.d) : 0,
    powder: frozen && p.terrain === snow,
    wing: Number(flight),
    lift: trim,
    high: 0,
    jet: 0,
    runoff,
    trim,
    pressure,
    immersion,
    storm: intensity > 0.32 && [rain, blizzard, fire, sandstorm].includes(climate),
    glow: exit > 0.18,
    tunnel: tunnel > 0.4,
    dark: pressure > 0.66 || shade > 0.64 || (intensity > 0.43 && climate === fog) || !!p.rescue,
    walls: tunnel,
    shade,
    exit,
    last: w.laps > 1 && lap === w.laps - 1,
    sprint: w.end - p.d < 229 && !p.finish,
  }
  if (flight) airstream(w, p, scene, section)
  return scene
}

function air(ctx, seat, { random, touchdown, impact }) {
  let bed, road, wind, below, lit, release, near, landing, swirl, lap, contact, velocity, lateral
  let engine, driving, listener, peakSlip, slipTick
  function adjust(levels) {
    if (!levels.engine) engine?.silence()
    if (!levels.effects) lap = undefined
    if (!levels.ambience && bed) {
      bed.stop()
      road.stop()
      wind.stop()
      bed = road = wind = null
    }
  }
  const stop = () => {
    if (!driving) return
    driving = false
    adjust({})
    target(seat.walls, 0, ctx.currentTime, 0.042)
    target(seat.presence, 0, ctx.currentTime, 0.026)
    seat.stop()
  }

  function drive(w, p, scene, balance, playback, levels, motor) {
    // A spectator camera can move to another kart without crossing the
    // waterline, changing laps or striking the guard rail. Reuse the same
    // ambience loops and let the new gearbox select its first gear quietly.
    if (driving && listener !== p.id) {
      engine?.silence()
      slipTick = undefined
      lap = undefined
      below = scene.immersion > 0.5
      lit = release = true
      near = 1
      swirl = ctx.currentTime + 0.13
    }
    driving = true
    listener = p.id
    const now = ctx.currentTime
    const { immersion, pressure, walls, shade } = scene
    target(seat.presence, -immersion * (7 + 7.5 * pressure), now, 0.038)
    target(seat.pan, balance, now, 0.036)
    target(seat.volume, balance ? 0.523 : 0.8, now, 0.025)
    target(seat.walls, walls * 0.397 + shade * 0.061 + pressure * 0.15, now, 0.068)
    const level = (balance ? 0.69 : 1) * (p.rescue ? 0.32 : 1)
    if (levels.engine) {
      engine ??= motor(seat.engine)
      engine.drive(w, p, scene, level, playback)
    }
    const speed = clamp(p.v / 75, 0, 1.4) * playback
    if (levels.ambience) environment(w, p, scene, balance, playback, level, speed)
    if (levels.effects) impacts(w, p, scene, speed)
  }

  function environment(w, p, scene, balance, playback, level, speed) {
    const now = ctx.currentTime
    const { front, intensity, climate, flight, walls, exit, rolling, spray, scrub, powder } = scene
    const { wing, lift, jet, high, runoff, immersion, pressure: depth } = scene
    const loadY = Math.abs(lift)
    const fall = Math.max(0, -lift) * wing
    if (!bed) {
      below = immersion > 0.5
      const phase = balance > 0 ? 0.39 : 0
      bed = seat.layer(0.07 + phase)
      wind = seat.layer(0.93 + phase)
      road = seat.layer(1.85 + phase)
      swirl = now + 0.13
      lit = release = false
      near = 0
      slipTick = undefined
    }
    const wet = climate === rain
    const dust = climate === sandstorm
    const hot = climate === fire
    const snow = climate === blizzard
    const sand = p.terrain === 1
    const ice = p.terrain === 2 || p.frost
    const side = front?.side ?? 0
    const t = w.tick
    const k = intensity * (1 - walls * 0.88) * (1 - 0.89 * immersion)
    const gust = Math.sin(t * 0.047 + p.d * 0.009) + 0.44 * Math.sin(t * 0.087 + side * 0.83)
    const pressure = 1 + gust * 0.165
    const bank = clamp(p.lateral * 0.22, -0.5, 0.5)
    const cross = clamp(bank + side * k * 0.42 + wing * (1.4 * p.roll - 0.22 * p.steer), -0.78, 0.78)
    // Sheltering behind a rival hushes the rushing air, then the
    // full wind returns as the driver pulls out of the slipstream.
    const wake = p.draft ? Math.min(1, p.draft / draftThreshold(w, p)) : 0
    const airspeed =
      0.066 * speed +
      (flight
        ? wing * (0.073 + 0.046 * loadY + 0.05 * speed) + 0.041 * high + 0.048 * fall
        : p.jump
          ? 0.061
          : 0)
    const gale = airspeed * (1 - 0.59 * wake) + k * (snow ? 0.173 : dust ? 0.131 : 0.055)
    const load = rolling ? Math.min(1, Math.abs(p.heaveRate) + Math.abs(p.heave) * 6) : 0
    // Suspension load moves the contact sound between ears. An unloaded
    // wheel makes no tread noise, even with a full steering lock.
    const left = rolling ? wheelLoad(p, true, -1) + wheelLoad(p, false, -1) : 0
    const right = rolling ? wheelLoad(p, true, 1) + wheelLoad(p, false, 1) : 0
    const weight = Math.min(1.25, (right + left) * 0.25)
    const sideLoad = (right - left) * 0.25
    const slip = weight * smooth((scrub - 0.04) / 0.91)
    // The folding tread shudders with distance. When the tyre grips again,
    // the narrow squeal gives way to a brief, lower chassis vibration.
    const chatter = slip && slip * Math.sin(p.d * 0.56 + p.rollRate + gust)
    const age = t - slipTick
    peakSlip = rolling && peakSlip > slip + 0.001 && age >= 0 && age < hz / 3
      ? Math.max(slip, peakSlip * Math.exp(-12 * age / hz))
      : slip
    slipTick = t
    const rebound = (peakSlip - slip) * weight
    // The outer tyre thumps through the kerb joints. Their spacing
    // follows the paint, while the spring travel determines the weight.
    const shoulder = rolling && !p.route ? smooth((Math.abs(p.x) - 0.84) / 0.12) : 0
    const outside = p.x < 0 ? left : right
    const rumble = shoulder * outside * (0.16 + 0.34 * load) * (0.62 + 0.38 * Math.sin((p.d * Math.PI) / 3))
    const thrum = 0.19 * rumble + 0.054 * (slip + chatter) + 0.17 * rebound
    const growl =
      (0.09 + 0.12 * load + 0.102 * immersion + 0.16 * fall + 0.076 * jet + thrum) * speed +
      k * (hot ? 0.29 : 0.17) +
      walls * 0.083
    bed.set(
      (119 + speed * 61 + gust * 17) / (1 + depth * 0.64),
      0.64,
      level * growl * pressure,
      cross * 0.27 + 0.56 * shoulder * p.x,
      0.85 + speed * 0.22
    )
    wind.set(
      ((snow ? 720 : 540) + wing * (420 - 285 * lift) + 204 * high + 245 * speed + gust * 119) /
        (1 + depth),
      snow ? 3.3 : 1.3,
      level * gale * pressure * (1 - walls * 0.76) * (1 - immersion * 0.65),
      cross,
      0.69 + speed * 0.41
    )
    const hiss = k * (wet ? 0.135 : dust ? 0.073 : hot ? 0.05 : snow ? 0.029 : 0.016)
    // Crossfade surface spray into the low pump wash using the same
    // waterline as the camera. Steep turns put more load on the jets.
    const liquid = spray || scene.water
    const tread = liquid
      ? (0.142 + 0.054 * Math.abs(bank)) * (scene.water ? 1 : weight) + 0.071 * slip
      : sand || powder
        ? (powder ? 0.153 : 0.117) * weight + 0.112 * slip
        : ice
          ? 0.043 * weight + 0.13 * slip
          : (0.024 + 0.042 * load) * weight + 0.247 * slip + 0.046 * chatter + 0.116 * rumble
    const rubbing = scene.water || rolling ? (tread + 0.121 * runoff) * speed : 0
    const center = liquid
      ? 1550 - immersion * (867 + 173 * depth - 180 * loadY)
      : powder
        ? 540 + 220 * speed + 160 * slip
        : ice
          ? 2280 + 310 * speed + 135 * chatter
          : sand
            ? 740 + 300 * speed + 175 * slip
            : 930 + 615 * speed - 245 * slip + 118 * chatter + runoff * 1000
    // Colour the existing friction voice in proportion to actual contact.
    // A glancing brush fades as the kart cools, with no repeated alarms.
    const risk = p.exposure / 100
    const tone = center + 150 * gust + (wet ? 1170 * k : 0) - 130 * load
    if (flight && wing && !rolling) {
      // The tyre voice goes idle in flight. Reuse it for flutter at
      // the loaded wingtip, tuned by the pilot's line through the jet.
      const flex = Math.abs(cross) + loadY
      road.set(
        (1120 + 720 * jet + 430 * speed + 290 * fall + 187 * gust) * playback,
        1.8 + 1.45 * jet,
        level * (hiss + speed * wing * (0.016 + 0.042 * flex + 0.082 * jet)) * pressure,
        -cross,
        0.76 + 0.49 * speed
      )
    } else
      road.set(
        tone + risk * (hazardTone[w.track.id] - tone),
        liquid || sand || powder
          ? 0.85 + immersion * 0.6
          : 1 + (ice ? 1.2 : wet ? 4.2 - 2.8 * k : 4.2) * slip + 2.2 * risk,
        level * (rubbing + hiss + 0.25 * risk) * pressure,
        clamp(-bank + 0.64 * sideLoad + p.x * (0.33 * risk + 0.38 * shoulder), -0.87, 0.87),
        0.82 + 0.32 * speed
      )
    const { hit, burst } = seat.ambience
    if (!below && immersion > 0.6) {
      below = true
      burst(790, 91, 0.71, 0.323 * speed, 0, 0.042, 0.7)
      burst(248, 1005, 0.48, 0.186 * speed, 0.086, 0.067, 3.5)
    } else if (below && immersion < 0.22) {
      below = false
      const splash = 0.88 + 0.24 * random()
      burst(288, 3980, 0.48, 0.212 * speed, 0, 0.076)
      hit(9, -11 * splash, 0.123 * speed, 0.068, 0.167, 8)
      burst(3370 * splash, 680, 1.02, 0.171 * speed, 0.127, 0.064, 1.22, -cross)
    }
    // A thunderclap follows the actual lightning frame. The low,
    // staggered drum tails have time to travel from the horizon.
    const bright = front && wet && flash(front, t) > 0.025
    if (bright && !lit && k > 0.08) {
      burst(3360, 190, 1.27, k * 0.46, 0.135, 0.032, 0.57)
      hit(7, -13, k * 0.53, 0.17, 0.64, -4)
      hit(7, -8, k * 0.31, 0.34, 0.61, -5)
      burst(126, 68, 1.82, k * 0.42, 0.23, 0.26, 0.52)
    }
    lit = bright
    if (exit > 0.35 && !release) {
      burst(390, 3150, 0.68, 0.195, 0, 0.114)
      hit(9, -5, 0.155, 0.13, 0.155, 6)
    }
    release = exit > 0.35
    // Rapid, irregular close details only run while their material
    // is under the camera. A retry after a stalled frame emits one grain.
    if (now >= swirl && below && speed > 0.1) {
      // Brief clusters of rising bubbles tighten with pump speed.
      const r = random()
      swirl = now + (0.124 + 0.25 * r) / (0.5 + speed + 0.43 * loadY)
      const pitch = (330 + 511 * r) * (1 + 0.42 * depth)
      burst(pitch, 1.73 * pitch, 0.128 - 0.071 * r, 0.181 * speed, 0, 0.006, 11)
      if (r < 0.32) hit(10, -11 + 13 * r, 0.068 * speed, 0.027, 0.086, 7)
    } else if (now >= swirl && runoff > 0.08 && speed > 0.12 && !(wet && k > 0.18)) {
      const r = random()
      swirl = now + (0.084 + 0.116 * r) / (0.61 + 0.72 * speed)
      burst(
        2050 + 2140 * r,
        670,
        0.174,
        0.114 * runoff * speed,
        0,
        0.006,
        1.91,
        r < 0.5 ? -0.57 : 0.57
      )
    } else if (now >= swirl && (k > 0.18 || (spray && speed > 0.1))) {
      const r = random()
      swirl = now + 0.069 + r * (wet ? 0.103 : spray ? 0.14 : 0.25)
      if (wet || spray) burst(1530 + 1801 * r, 6380, 0.086, 0.083 * (k + speed), 0.008, 0.004, 3.2)
      else if (hot) {
        burst(1800 * r + 250, 6970, 0.055 + r * 0.082, k * 0.132, 0, 0.003, 0.74)
        if (r < 0.37) hit(12, -9 + r * 14, k * 0.103, 0.038, 0.047)
      } else if (dust) burst(800 + 3800 * r, 417, 0.16 + r * 0.11, k * 0.102, 0, 0.021, 0.84)
      else if (climate === frost) {
        hit(11, 3 + r * 7, k * 0.097, 0, 0.085)
        swirl += 0.63
      } else if (snow) burst(795 + 470 * r, 456, 0.51, k * 0.182, 0, 0.137, 4.2)
      else if (climate === fog) {
        hit(2, 46, k * 0.195, 0, 0.39, -1)
        hit(2, 53, k * 0.129, 0.01, 0.33, -1)
        swirl += 2.36
      }
    }
    // Short impact of air as guardrails rush past. A hysteresis band
    // keeps a held steering input from retriggering every frame.
    const edge = Math.abs(p.x)
    if (edge > 0.877 && !near && speed > 0.64 && rolling) {
      burst(238, 1973, 0.33, 0.138 * speed, 0, 0.066)
      near = 1
    } else if (edge < 0.46) near = 0
  }

  function impacts(w, p, scene, speed) {
    if (lap === undefined) {
      landing = p.landing || -Infinity
      contact = p.contact || -Infinity
      velocity = p.v
      lateral = p.lateral
      lap = scene.lap
    }
    const t = w.tick
    const output = seat.effects
    // Spring compression drives touchdown, the velocity change drives a
    // side hit. Ignore corrections within a few ticks of the same impact.
    if (p.landing && p.landing > landing + 5 && t >= p.landing && t - p.landing < 9) {
      if (p.fx !== 'return' || p.stamp !== p.landing)
        touchdown(output, p, scene.spray || scene.runoff > 0.74, speed)
      landing = p.landing
    }
    if (p.contact && p.contact > contact + 5 && t >= p.contact && t - p.contact < 9) {
      if (p.fx !== 'bump' || p.stamp !== p.contact) {
        const kick = Math.hypot(velocity - p.v, roadHalfWidth * (lateral - p.lateral))
        impact(output, 'contact', 0.28 + 0.72 * Math.min(1, kick / 12))
      }
      contact = p.contact
    }
    velocity = p.v
    lateral = p.lateral
    if (scene.lap > lap && scene.lap < w.laps) {
      output.hit(11, 1, 0.192)
      if (scene.last) output.hit(11, 6, 0.164, 0.147)
    }
    lap = scene.lap
  }
  return { drive, stop, adjust }
}

export function raceSound(ctx, studio, levels, foley, recording) {
  let motor
  const seats = [],
    airflow = []
  let next = 0,
    previous = false,
    focus
  const seat = (i) => {
    if (!seats[i]) {
      seats[i] = studio.seat()
      airflow[i] = air(ctx, seats[i], foley)
    }
    return seats[i]
  }
  function adjust(updated) {
    levels = updated
    if (levels.master && levels.engine) motor ??= createEngine(ctx, recording)
    for (const a of airflow) a?.adjust(levels)
    next = 0
  }
  function silence() {
    for (const a of airflow) a?.stop()
    target(studio.presence, 0, ctx.currentTime, 0.03)
    next = 0
    focus = null
  }
  function drive(w, local, effects, playback = 1) {
    const now = ctx.currentTime
    if (now < next && effects === previous && focus) return focus
    next = now + 1 / 42
    previous = effects
    focus = null
    let pressure
    for (let i = 0; i < local.length; i++) {
      const p = w.players[local[i]]
      const scene = sceneFor(w, p)
      if (!p.finish)
        pressure = Math.min(pressure ?? Infinity, scene.immersion * (0.4 + 0.6 * scene.pressure))
      if (!focus && (!p.finish || i === local.length - 1)) {
        focus = scene
        if (w.track.world && levels.music) scoreMotion(w, p, scene)
      }
      if (effects && !p.finish) {
        seat(i)
        const balance = local.length === 2 ? (i ? 0.54 : -0.54) : 0
        airflow[i].drive(w, p, scene, balance, playback, levels, motor)
      } else airflow[i]?.stop()
    }
    // Thin the shared arrangement only while every live seat is under water.
    target(studio.presence, -7.1 * (pressure ?? 0), now, 0.078)
    for (let i = local.length; i < airflow.length; i++) airflow[i]?.stop()
    return focus
  }
  adjust(levels)
  return { drive, silence, seat, adjust }
}
