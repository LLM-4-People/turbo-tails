import { step } from './game.js'
import { copyContest, spectatorPace, tracksWholeField } from './contest.js'
import { heldSteer } from './fizz.js'
import { restore } from './protocol.js'
import { clamp, cruiseSpeed } from './track.js'
import { inTransit } from './altitude.js'
import { glacier, join, junction, leave, paths } from './branches.js'
import { gapAt } from './gaps.js'
import { predictionTicks as limit } from './network.js'

const correctionGain = 0.4

// A critically damped correction, in simulation ticks. Ease in as well
// as out so a fresh packet cannot jab the camera on its first frame.
function correction(offset, speed, gain) {
  return speed * (1 - gain) ** 2 + offset * gain ** 2
}

// All three voyages span the full road and share its lateral coordinates.
// A split lane has its own origin and cannot carry an offset across a seam.
const continuous = route => inTransit(route) || route === glacier
const aligned = (a, b) => a === b || (!a && continuous(b)) || (!b && continuous(a))

export function predictRace(world, slot, film, onStall, onConfirm) {
  const history = []
  const inputs = []
  // A predicted retirement would mute live controls before the server
  // decides whose kart was last. Only the authority can remove a driver.
  if (world.format === 'elimination') world.predicting = true
  let official = world.format === 'potato' || tracksWholeField(world) ? copyContest(world) : null
  let confirmed = world.tick
  let completed = false
  let silent = 0
  const stalled = () => silent >= limit
  let sequence = 0
  let trigger = 0
  let timing = 0
  let timedAck = 0
  let samples = 0
  let projection = null
  const cars = world.players.map((p) => ({ ...p }))
  // Only fresh local steps advance the display stride. Replaying inputs
  // or adjusting prediction lead can move the race clock between paints.
  const view = { ...world, players: cars, motionClock: { tick: world.tick } }
  const offsets = cars.map((p) => ({
    x: 0, d: 0, xRate: 0, dRate: 0, v: p.v, last: p.d, finish: p.finish,
  }))

  function simulate(input) {
    inputs[slot] = input
    step(world, inputs)
  }

  function sent(input) {
    sequence++
    // Preserve a one-shot press even on a 120 Hz display where no
    // simulation step took place on the frame that sent the input.
    if (input.use) trigger = sequence
    return sequence
  }

  function advance(input) {
    flush()
    if (completed || stalled()) return
    if (++silent === limit) onStall?.()
    const pace = spectatorPace(world)
    if (world.tick - confirmed >= limit * pace) return
    const controls = { ...input, use: !!trigger }
    if (pace > 1) history.length = 0
    else {
      if (history.length === limit) history.shift()
      history.push({ sequence, controls, trigger })
    }
    trigger = 0
    const before = world.tick
    for (let i = 0; i < pace && !world.done; i++) simulate(controls)
    view.motionClock.tick += world.tick - before
    for (const p of world.players) {
      const error = offsets[p.id]
      if (!aligned(p.route, cars[p.id].route) || p.rescue || p.finish)
        error.x = error.d = error.xRate = error.dRate = 0
      error.xRate = clamp(correction(error.x, error.xRate, correctionGain), -0.075, 0.075)
      // A late hit can erase a dozen metres of predicted boost. Turn the
      // excess distance into a short slowdown to keep the camera moving.
      const moved = p.d - error.last
      error.last = p.d
      // Keep close rivals aligned with their collision volumes. Only
      // the local camera needs extra damping along the road.
      const gain = p.id === slot ? 0.25 : correctionGain
      error.dRate = clamp(correction(error.d, error.dRate, gain), -0.85, Math.max(0.025, moved * 0.78))
      error.x -= error.xRate
      error.d -= error.dRate
    }
  }

  // Ordered delivery may release several states between paints. Restore
  // and record each one, but replay local physics only for the newest.
  function receive(packet, rebase = false) {
    if (completed || packet.tick < confirmed || (packet.tick === confirmed && !rebase && !packet.done))
      return false
    silent = 0
    // A room freezes while every driver is offline. A reclaimed seat can
    // resume on the very same tick, with a completely new input stream.
    const reset = rebase || packet.tick - confirmed > limit
    if (reset) {
      view.motionClock = { tick: packet.tick }
      history.length = 0
      trigger = timing = timedAck = samples = 0
    }
    const predictedTick = projection ? confirmed + projection.lead : world.tick
    confirmed = packet.tick
    let lead = clamp(predictedTick - confirmed, 0, history.length)
    restoreState(packet, reset)
    // Observe only accepted state, before local input replay can change it.
    onConfirm?.(world, rebase)
    film.capture()
    completed = packet.done
    if (completed) {
      projection = null
      return true
    }

    // How many local simulation steps did this input take to reach the
    // server and come back? The difference from our current lead cancels
    // downstream jitter. Allow for inputs sent every other simulation tick.
    const ack = packet.ack?.[slot] ?? 0
    if (trigger <= ack) trigger = 0
    // A held acknowledgement means no new input arrived. Counting each
    // repeat as a longer round trip causes a lurch after a network stall.
    if (ack && ack !== timedAck) {
      timedAck = ack
      const at = history.findIndex((h) => h.sequence === ack)
      if (at >= 0) {
        // Acquire quickly, then give fresh samples one eighth of the
        // weight. Limit outliers to one input interval before smoothing.
        const age = history.length - at - 1
        timing += clamp(age - lead - timing, -2, 2) / Math.min(8, ++samples)
        if (timing > 1.8 && lead < history.length) {
          lead++
          timing--
        } else if (timing < -0.8 && lead) {
          lead--
          timing++
        }
      }
    }
    // Even before the server receives our first control sample, a late
    // packet cannot take back a still-in-flight item press.
    const pending = history.findIndex((h) => h.trigger > ack)
    if (pending >= 0) lead = Math.max(lead, history.length - pending)
    projection = { lead, ack, reset: reset || !!projection?.reset }
    return false
  }

  function sync(packet, rebase) {
    const finished = receive(packet, rebase)
    flush()
    return finished
  }

  function flush() {
    if (!projection) return
    const { lead, ack, reset } = projection
    projection = null
    for (let i = history.length - lead; i < history.length; i++) {
      const { controls, trigger } = history[i]
      simulate(trigger && trigger <= ack ? { ...controls, use: false } : controls)
    }

    for (const p of world.players) {
      const prev = cars[p.id]
      const error = offsets[p.id]
      const dx = prev.x - p.x
      const dd = prev.d - p.d
      const ease = !reset && !p.finish && !p.rescue && !prev.rescue &&
        Math.abs(dd) < 24 && aligned(prev.route, p.route)
      error.last = p.d
      error.x = ease && Math.abs(dx) < 0.8 ? dx : 0
      error.d = ease ? dd : 0
      if (!error.x) error.xRate = 0
      if (!error.d) error.dRate = 0
    }
  }

  function restoreState(packet, reset) {
    restore(world, packet)
    // Replaying local inputs can predict a steal or checkpoint before
    // remote opponents arrive. Announce only confirmed changes.
    if (official) official = copyContest(world)
    for (const p of world.players) {
      const error = offsets[p.id]
      error.finish = p.finish
      if (reset || p.bot) error.v = p.v
      if (p.id === slot || p.bot) continue
      // Hold the observed turn and acceleration of a remote human. Never
      // invent an item press. Bots continue to use their usual controller.
      // Above cruise speed, a kart coasts out of a boost even at full
      // throttle. Flight drag also says nothing about the pedal position.
      const cruise = cruiseSpeed(p.car, world.power)
      const trim = inTransit(p.route)
      inputs[p.id] = {
        gas: p.v > 0 && (p.v >= Math.min(error.v, cruise) - 0.2 || (p.jump && p.glide < 0)) ? 1 : 0,
        steer: heldSteer(p, packet.tick),
        brake: trim ? Math.max(0,-p.trim) : p.brake > 0.08 ? p.brake : false,
        drift: trim ? p.trim > 0 : p.slide > 0.35,
      }
      error.v = p.v
    }
  }

  // The display follows small corrections over several frames. The actual
  // swept pickup, collision and route tests always see unfiltered positions.
  function display() {
    flush()
    if (completed) return world
    const sameTick = view.tick === world.tick
    Object.assign(view, world)
    if (official) view.contest = official
    // A smoothed camera can be several metres from an input window.
    // Expose the unsmoothed controls and clock to the timing cues.
    view.physicsPlayers = world.players
    view.physicsTick = world.tick
    view.done = false
    view.players = cars
    for (const p of world.players) {
      const pose = cars[p.id]
      const error = offsets[p.id]
      // A correction between two paints of the same tick can move the
      // simulation just before a takeoff we already saw. Keep that exact
      // arc until the next tick, never beyond a confirmed touchdown.
      const launch = sameTick && error.d > 0 && !p.jump && pose.jump && p.d < pose.takeoff?.start
        ? { jump: pose.jump, air: pose.air, takeoff: pose.takeoff, glide: pose.glide }
        : null
      Object.assign(pose, p)
      pose.finish = error.finish
      if (!error.x && !error.d) continue
      const d = p.d + error.d
      // Keep the presentation on the correct side of a continuous seam
      // while the simulation catches up. Never choose a fork for the driver.
      const section = junction(world.track, d)
      const x = clamp(p.x + error.x, -1, 1)
      if (section?.kind && !p.route && (!p.jump || section.kind === glacier)) {
        pose.d = d
        pose.x = x
        join(pose, section, x)
      } else if (!section && continuous(p.route)) {
        const voyage = junction(world.track, p.d)
        if (voyage?.kind === p.route) leave(pose, voyage)
      }
      if (section ? !paths(section).includes(pose.route) : pose.route) continue
      pose.x = x
      // A delayed touchdown must not put a grounded kart over the void.
      const gap = error.d && !p.jump && gapAt(world.track, d)
      if (gap && launch?.takeoff.start === gap.start) Object.assign(pose, launch)
      if (gap && !pose.jump) error.d = error.dRate = 0
      else pose.d = d
    }
    return view
  }

  return { sent, advance, receive, flush, sync, display, stalled }
}
