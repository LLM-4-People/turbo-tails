import { bendPull, clamp, curve, hz, turnRate } from './track.js'
import { pathCurve } from './branches.js'
import { inTransit } from './altitude.js'
import { vaultCue } from './vault.js'

const bonusDelay = 2 * hz

function bend(track, p) {
  return pathCurve(track, p.d, p.route, curve(track, p.d))
}

// Give the driver room to hold a line and choose either road at a split.
// Anticipate the sideways motion still to come after releasing the stick.
function correction(world, p, corners, drift) {
  const coast = p.jump || p.terrain === 2 || p.frost ? 0.38 : 0.24
  const line = p.x + p.lateral * coast
  const edge = Math.max(0, Math.abs(line) - (corners ? 0.28 : 0.54))
  const turn = corners ? bendPull(bend(world.track, p), p.v) / turnRate(p.car, p.slide) : 0
  const steer = clamp(turn - Math.sign(line) * edge * 2.8, -1, 1)
  // Don't spend a neutral spring hold on a computer-generated slide.
  // Full correction still protects the driver at an approaching rail.
  if (Math.abs(line) < .85 && (drift || Math.abs(steer) > .4) &&
      Number.isFinite(vaultCue(world, p, true))) {
    // Keep below the lock threshold even if the same input sample spans
    // several ticks of an increasingly tight turn.
    const limit = drift ? .05 : .4
    return clamp(steer, -limit, limit)
  }
  return steer
}

export function applyThrottle(input) {
  input.gas = input.brake ? 0 : input.gas || 1
}

// Own only local button history. Feed the same bounded controls to local
// simulation, prediction and the server, without touching a racer or track.
export function createAssist() {
  let previousConnection, disconnected = false, manualDrift = false, nextBonus = 0
  function assist(world, p, input, options, connection, active, touchGas = false) {
    // A spare can replace a pad in the same poll. Wait for the driver to
    // take control again, including on the keyboard or touch screen.
    if (previousConnection && previousConnection !== connection) disconnected = true
    previousConnection = connection
    if (!active || !options || world.lesson || world.done || p.bot || p.finish) return
    if (input.gas || input.brake || input.steer || input.drift || input.use) disconnected = false
    if (disconnected || world.tick < 0 || p.rescue || p.stun) return

    if (options.autoGas || touchGas) applyThrottle(input)
    // A manual release must cash in a charged drift even mid-corner.
    if (input.drift) manualDrift = true
    else if (!input.steer) manualDrift = false
    if (input.brake) return
    if (input.steer) {
      if (options.autoDrift && !manualDrift && Math.abs(input.steer) > 0.45 &&
          p.v > 28 && !p.jump && !inTransit(p.route) && input.steer * bend(world.track, p) > 0.12)
        input.drift = true
    } else if (options.steeringAssist && p.v > 0) {
      input.steer = correction(world, p, options.steeringAssist === 2, input.drift)
    }
    // A reserve has its own pickup clock. Also leave time after a press
    // so an older online snapshot cannot spend the next item immediately.
    if (options.autoUse && p.item && p.v > 0 && !p.jump &&
        world.tick >= Math.max(p.activeSince + bonusDelay, nextBonus)) input.use = true
    if (input.use) nextBonus = world.tick + bonusDelay
  }
  assist.waiting = () => disconnected
  // A local disconnect pauses before the next driving sample. Retire the
  // old connection too, or that first sample will suspend assistance again.
  assist.resumeTouch = () => {
    if (!previousConnection && !disconnected) return false
    previousConnection = undefined
    disconnected = false
    return true
  }
  return assist
}
