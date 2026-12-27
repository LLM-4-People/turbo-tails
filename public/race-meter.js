import { racePlace } from './game.js'
import { crossing } from './contest-results.js'
import { hz, clamp } from './track.js'
import { express, scenic, sky, water, glacier } from './branches.js'
import { inTransit } from './altitude.js'
import { frameGroups, frameStages, increment, reportSchema, slowMs, stallMs } from './race-report.js'

const inventory = p => p.spare ? 3 : p.reserve ? 2 : p.item ? 1 : 0

// One attempt owns one bounded histogram, even on a shared screen. Keep the
// initial lineup because a disconnected seat can turn into a bot mid-race.
export function raceMeter(record, world, slot = 0) {
  const driver = world.players[slot]
  const online = record.mode === 'online'
  record.circuit = world.track.circuit
  record.format = record.mode === 'tutorial' ? null : world.format ?? reportSchema.format[0]
  record.car = driver.car
  record.driver = driver.skin
  record.power = world.power
  record.level = world.level
  record.laps = world.laps
  record.starters = world.players.length
  for (const p of world.players) if (!p.bot) record.humans++

  const bins = new Uint32Array(reportSchema.frameMs99 + 1)
  const total = new Float64Array(frameStages.length), worst = new Float64Array(frameStages.length)
  const slow = new Uint32Array(frameGroups.length), stalls = new Uint32Array(frameGroups.length)
  let last, received, longest = 0, duration = 0, cut = false, suspended = false, closed = false
  let tick = Math.max(0, world.tick), held = inventory(driver), pickup = driver.pickup, route = driver.route
  let rescue = driver.rescue, stun = driver.stun, boost = driver.boost, jump = driver.jump
  let brakeTick = tick, braking = false

  function interrupt() {
    last = received = undefined
    suspended = cut = true
  }

  // Only a new simulation interval can produce events. A repeated snapshot
  // or input replay behind the last observed tick cannot spend an item twice.
  function observe(w, rebase = false) {
    const now = w.tick
    if (now < tick || (now === tick && !cut && !rebase)) return
    const p = w.players[slot]
    const items = inventory(p)
    // After time away, adopt the new baseline without crediting activity
    // from a substitute bot. A normal single step out of pause still counts.
    if (!p.bot && !rebase && (!cut || now === tick + 1)) {
      if (p.pickup > tick) increment(record, 'pickups')
      if (p.contact > tick) increment(record, 'collisions')
      if (p.slip > tick) increment(record, 'drifts')
      // A press can be blocked. A spent slot can refill on the same tick,
      // and a gift can be spent before the very first draw. A rollback or
      // tutorial restart can erase a pickup without spending it.
      if (items < held && p.pickup >= pickup) increment(record, 'uses', held - items)
      else if (held ? p.activeSince > tick : !items && p.pickup > tick) increment(record, 'uses')
      if (p.rescue && !rescue) increment(record, 'rescues')
      if (p.stun && !stun) increment(record, 'stuns')
      if (p.boost > boost) increment(record, 'boosts')
      if (p.jump && (!jump || p.landing > tick)) increment(record, 'jumps')
      if (p.route && p.route !== route) {
        if (p.route === express) increment(record, 'shortcuts')
        if (p.route === scenic) increment(record, 'detours')
        if (p.route === sky) increment(record, 'flights')
        if (p.route === water) increment(record, 'dives')
        if (p.route === glacier) increment(record, 'iceRuns')
      }
    }
    held = items
    pickup = p.pickup
    route = p.route
    rescue = p.rescue
    stun = p.stun
    boost = p.boost
    jump = p.jump
    tick = now
    cut = false
  }

  function position(w) {
    const p = w.players[slot]
    const finish = crossing(w, p)
    record.place = w.tick > 0 ? racePlace(w, slot) : 0
    record.progress = finish ? 100 : clamp(Math.floor(100 * p.d / w.end), 0, 99)
    record.finishMs = Math.min(Math.round(finish * 1000 / hz), reportSchema.finishMs)
  }

  // Server time is independent of the predicted clock. Even during a hold,
  // accept the latest baseline so the first live snapshot has a predecessor.
  function confirm(w, rebase = false, now) {
    if (closed || !online) return
    position(w)
    if (rebase) brakeTick = Math.max(0, w.tick)
    // Measure accepted main-thread arrivals only between active paints.
    // Browser scheduling affects this interval as well as network delay.
    if (rebase || w.tick <= 0 || last === undefined || !Number.isFinite(now)) received = undefined
    else if (w.tick > tick) {
      if (now >= received) {
        increment(record, 'stateGaps')
        const ms = Math.round(now - received)
        if (ms > record.maxStateGapMs) record.maxStateGapMs = Math.min(ms, reportSchema.maxStateGapMs)
      }
      received = now
    }
    if (w.tick > 0) observe(w, rebase || suspended || cut)
  }

  // Partition the paint interval in frameStages order. Render ends at
  // submission. Time spent waiting for the next callback belongs to Gap.
  function measure(elapsed, gap, update, feedback, render, steps, surface) {
    record.measuredFrames++
    if (steps > 1) record.catchupFrames++
    if (surface === 'canvas') record.canvasFrames++
    else if (surface === 'reduced') record.reducedFrames++
    total[0] += gap
    total[1] += update
    total[2] += feedback
    total[3] += render
    if (elapsed > longest) {
      longest = elapsed
      worst[0] = gap
      worst[1] = update
      worst[2] = feedback
      worst[3] = render
    }
    if (elapsed <= slowMs) return
    const half = elapsed / 2
    const i = gap > half ? 0 : update > half ? 1 : feedback > half ? 2 : render > half ? 3 : 4
    slow[i]++
    if (elapsed > stallMs) stalls[i]++
  }

  function sample(now, w, input, entry, stepped, rendering, steps, surface) {
    if (closed) return
    // Countdown and tutorial holds freeze the simulation. Retain the
    // inventory baseline so a lesson can resume on a multi-step frame.
    if (w.tick <= 0 || w.lesson?.waiting || !Number.isFinite(now)) {
      last = received = undefined
      return
    }
    suspended = false
    // Braking records local pedal presses. Online inventory and driving
    // events come exclusively from confirmed snapshots, never prediction.
    if (w.tick > brakeTick) {
      const p = w.players[slot]
      const brake = input?.brake > .15
      if (brake && !braking && !p.bot && !p.rescue && !p.finish && !inTransit(p.route))
        increment(record, 'brakes')
      brakeTick = w.tick
      braking = brake
    }
    if (!online) observe(w)
    // Two genuine paints may share a physics tick on high-refresh screens.
    if (last === undefined) {
      last = now
      return
    }
    const elapsed = now - last
    if (elapsed <= 0 || record.frames >= reportSchema.frames) return
    if (last <= entry && entry <= stepped && stepped <= rendering && rendering <= now)
      measure(elapsed, entry - last, stepped - entry, rendering - stepped, now - rendering, steps, surface)
    last = now
    duration += elapsed
    const ms = Math.round(elapsed)
    bins[Math.min(ms, bins.length - 1)]++
    record.frames++
    if (elapsed > slowMs) increment(record, 'slowFrames')
    if (elapsed > stallMs) increment(record, 'stalls')
    if (ms > record.worstMs) record.worstMs = Math.min(ms, reportSchema.worstMs)
  }

  // Match the frame benchmark's sorted index without retaining each sample.
  function percentile(fraction) {
    let index = Math.floor(record.frames * fraction)
    for (let i = 0; i < bins.length; i++) if ((index -= bins[i]) < 0) return i
    return 0
  }

  function finish(w) {
    if (closed) return record
    closed = true
    if (!online) {
      if (w.tick > 0 && !cut) observe(w)
      position(w)
    }
    // Round once per attempt to retain contributions under one millisecond.
    frameStages.forEach((stage, i) => {
      increment(record, 'total' + stage + 'Ms', Math.round(total[i]))
      increment(record, 'worst' + stage + 'Ms', Math.round(worst[i]))
    })
    frameGroups.forEach((group, i) => {
      increment(record, 'slow' + group, slow[i])
      increment(record, 'stall' + group, stalls[i])
    })
    record.seconds = Math.min(Math.round(duration / 1000), reportSchema.seconds)
    record.frameMs50 = percentile(.50)
    record.frameMs95 = percentile(.95)
    record.frameMs99 = percentile(.99)
    return record
  }

  return { sample, confirm, interrupt, finish }
}
