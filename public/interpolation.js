import { dizzyTicks, tossTicks } from './fizz.js'
import { fallOffset, junction, reformTick, rescueTicks } from './branches.js'
import { gapAt } from './gaps.js'
import { prizeRadius } from './challenges.js'
import { guardRail } from './environment.js'
import { clamp, forwardSpeed, hz, roadHalfWidth } from './track.js'

const limit = .8

// The fixed clock rounds to the closest tick, so the display can be on
// either side of it. Follow the last measured stride, including route
// stretch, collisions and the network predictor's eased corrections.
function motion(p) {
  return {
    d: p.d, x: p.x, steer: p.steer, route: p.route, rescue: p.rescue,
    forward: forwardSpeed(p) / hz, side: p.lateral / hz, turn: 0,
  }
}

function measure(m, p, span, advancing) {
  // A packet can refine steering or shift the prediction lead by one tick
  // between paints of an unchanged position. Keep the measured stride,
  // allowing for roundoff when the predictor reapplies the offset.
  const subframe = span === 0 || (advancing && Math.abs(span) === 1 && p.v > 0)
  if (subframe && p.route === m.route && p.rescue === m.rescue &&
      Math.abs(p.d - m.d) < 1e-9 && Math.abs(p.x - m.x) < 1e-9) {
    if (p.steer !== m.steer) {
      m.steer = p.steer
      m.turn = 0
    }
    return
  }
  // A tutorial restart, route change or snap back to a server snapshot
  // changes coordinates. Never turn that displacement into velocity.
  const same = p.route === m.route
  const normal = span > 0 && span <= 4 && !!p.rescue === !!m.rescue &&
    p.d >= m.d && p.d - m.d <= span * (p.v / hz + 1) &&
    (same ? Math.abs(p.x - m.x) <= .16 * span : !p.route || !m.route)
  m.forward = normal ? (p.d - m.d) / span : 0
  m.side = normal && same ? (p.x - m.x) / span : 0
  m.turn = normal && same ? (p.steer - m.steer) / span : 0
  m.d = p.d
  m.x = p.x
  m.steer = p.steer
  m.route = p.route
  m.rescue = p.rescue
}

// The simulation owns lane selection, takeoff and touchdown. Bound the
// displacement to the current road. Ease the final fraction into a seam
// so two refreshes before the same boundary never double back or freeze.
function travel(w, p, stride, phase) {
  if (!stride) return p.d
  const reach = phase < 0 ? -limit : limit
  let far = Math.min(w.end, p.d + stride * reach)
  if (p.route) {
    const lane = junction(w.track, p.d)
    if (!lane) return p.d
    far = clamp(far, lane.start, lane.end)
  } else {
    const cut = junction(w.track, far) || (!p.jump && !p.rescue && gapAt(w.track, far))
    if (cut) far = phase > 0 ? Math.max(p.d, cut.start) : Math.min(p.d, cut.end)
  }
  return p.d + (far - p.d) * (phase / reach)
}

function pose(w, p, m, phase) {
  if (p.finish) return
  p.d = travel(w, p, m.forward, phase)
  if (p.rescue) {
    const before = p.rescue
    p.rescue = Math.min(before > reformTick ? rescueTicks : reformTick, before - phase)
    if (p.tether && before > reformTick) p.altitude *= fallOffset(p.rescue) / fallOffset(before)
    return
  }
  p.x = clamp(p.x + m.side * phase, -1, 1)
  p.steer = clamp(p.steer + m.turn * phase, -1, 1)
  const dt = phase / hz
  p.altitude += p.climb * dt
  p.pitch = clamp(p.pitch + p.pitchRate * dt, -.2, .2)
  p.roll = clamp(p.roll + p.rollRate * dt, -.15, .15)
  p.heave = clamp(p.heave + p.heaveRate * dt, -.14, .15)
  if (p.jump) p.jump = Math.min(p.air, p.jump - phase)
  if (p.lob) p.lob = Math.min(tossTicks, p.lob - phase)
  if (p.dizzy) p.dizzy = Math.min(dizzyTicks(p), p.dizzy - phase)
  if (p.boost) p.boost -= phase
  if (p.stun) p.stun -= phase
  if (p.dazzle) p.dazzle -= phase
  // A timestamp still in the future would retrigger the visor on every
  // subframe until its clock caught up with the collision.
  if (p.contact > w.tick) p.contact = 0
  if (p.landing > w.tick) p.landing = 0
}

// Live rendering only. Keep stable object identities for both seat cameras,
// driver gestures and visor effects. All writes target reusable display
// objects, leaving simulation, sound cues, prediction and film untouched.
export function createInterpolation() {
  const views = new WeakMap()
  return function present(scene, phase, stalled = false) {
    const { players, tick, ball } = scene
    const clock = scene.motionClock ?? scene
    let history = views.get(scene)
    if (!history || history.view.track !== scene.track || history.cars.length !== players.length) {
      history = {
        view: { ...scene }, clock, tick: clock.tick, phase: -1, ball: {},
        cars: players.map(p => ({ ...p })),
        moves: players.map(motion),
      }
      views.set(scene, history)
    }
    const { view, cars, moves } = history
    // Skipped paints can cover several local steps. A reclaimed seat
    // starts a new clock, so there is no stride across that cut.
    const span = clock === history.clock ? clock.tick - history.tick : undefined
    if (stalled && span === 0 && history.phase !== -1 && !scene.done) return view
    // frameSteps leaves less than 0.78 tick in the accumulator. Discard
    // an invalid timestamp and hold steady if a network clock has stopped.
    if (stalled || span === undefined || scene.done || !Number.isFinite(phase) || Math.abs(phase) >= limit) phase = 0
    else if (span === 0) phase = Math.max(phase, history.phase)
    // A shorter prediction lead can repeat the race tick while the kart
    // moves forward. Hold the HUD and effects clock until it catches up.
    // The signed pose phase stays independent, including before launch.
    let displayTick = tick + phase
    if (scene.motionClock && span !== undefined && history.phase !== -1 && !scene.done)
      displayTick = Math.max(view.tick, displayTick)
    const advancing = phase > history.phase
    history.clock = clock
    history.tick = clock.tick
    history.phase = phase
    Object.assign(view, scene)
    // Offline and network cues share the same whole-tick input window.
    view.physicsPlayers = scene.physicsPlayers ?? players
    view.physicsTick = scene.physicsTick ?? tick
    view.tick = displayTick
    view.players = cars
    for (let i = 0; i < players.length; i++) {
      const car = Object.assign(cars[i], players[i])
      measure(moves[i], car, span, advancing)
      if (phase && tick > 0) pose(view, car, moves[i], phase)
    }
    if (ball) {
      const b = view.ball = Object.assign(history.ball, ball)
      if (phase && !b.burst && view.tick >= b.born) {
        const dt = phase / hz
        const radius = prizeRadius(b)
        const edge = (guardRail - radius) / roadHalfWidth
        b.d += b.v * dt
        b.spin += b.v * dt / radius
        b.x = clamp(b.x + b.vx * dt, -edge, edge)
        b.y = Math.max(0, b.y + b.vy * dt)
      }
    }
    return view
  }
}
