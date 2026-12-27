import { sky, water } from './branches.js'
import { frontAxle, rearAxle, frontTrack, rearTrack, roadHalfWidth, heading, hz, curbHeight, contactHeight } from './chassis.js'
import { clamp, mix, smooth } from './math.js'
import { kartSpecs } from './roster.js'

const floating = p => p.jump || p.rescue || p.route === sky || p.route === water

// Only the outer pair can reach the kerb. In a slide the front and
// rear tyres can run on different heights even on a straight.
export function axleKerb(p, front) {
  const center = p.x * roadHalfWidth
  if (p.jump || p.route || !curbHeight(Math.abs(center) + 2)) return 0
  const angle = heading(p)
  return contactHeight(center, Math.sign(center) * (front ? frontTrack : rearTrack),
    front ? frontAxle(p.car) : rearAxle, Math.cos(angle), Math.sin(angle))
}

// Sample compression where the strut meets the sprung body. The damper
// reacts to motion before the body settles into its new attitude. A nose
// dive loads the front pair, positive roll loads the left pair.
export function wheelLoad(p, front, side) {
  return floating(p) ? 0 : pressureAt(p, front ? frontAxle(p.car) : rearAxle,
    side * (front ? frontTrack : rearTrack), side * p.x > 0 ? axleKerb(p, front) : 0)
}

function pressureAt(p, z, x, rise) {
  return clamp(1 - 2.95 * (p.heave + z * p.pitch + x * p.roll - rise +
    .025 * (p.heaveRate + z * p.pitchRate + x * p.rollRate)), 0, 2)
}

// Read the same tyre effort and slip angle on a live kart, in a replay
// and on a remote seat, without keeping another network timer.
export function tyreSlip(p) {
  if (floating(p) || !(p.v > 4)) return 0
  const slip = Math.abs(p.steer - p.lateral * .63)
  const effort = Math.abs(p.tire) / 64
  return smooth((p.v - 4) / 24) * smooth(.74 * effort + .51 * slip + .44 * p.slide - .22)
}

// The pressure felt by a tyre spans its own tread. The softer shoulder
// of the patch also wets part of the axle as the boundary passes under it.
const tread = .46
function coating(depth, loss, edge, weight) {
  return 1 - mix(loss, edge * smooth(.5 + depth / tread), weight)
}

// A shared friction ellipse per contact. Return the applied drive force
// and store only the lateral acceleration that reached the road. The
// existing tyre register also supplies the relaxation on the next step.
export function traction(p, drive, power, sideways, turn, response, relaxation,
  pressure, loss, edge, side, depth, overlap, frontKerb, rearKerb) {
  const grip = (1 - loss) * pressure
  const thrust = drive / (56 * power)
  const floatingAxles = floating(p)
  const z = frontAxle(p.car)
  const front = -rearAxle / (z - rearAxle)
  const adhesion = Math.max(0, 1 - loss * 2)
  let fl, fr, rl, rr, split
  if (!floatingAxles) {
    const right = p.x > 0
    fl = pressureAt(p, z, -frontTrack, right ? 0 : frontKerb)
    fr = pressureAt(p, z, frontTrack, right ? frontKerb : 0)
    rl = pressureAt(p, rearAxle, -rearTrack, right ? 0 : rearKerb)
    rr = pressureAt(p, rearAxle, rearTrack, right ? rearKerb : 0)
    const frontLoad = fl + fr, rearLoad = rl + rr
    // Transfer can redistribute the supported weight, never create it.
    const support = Math.max(1, .5 * (front * frontLoad + (1 - front) * rearLoad))
    pressure /= support
    split = .5 * (1 - front) * (frontLoad - rearLoad) / support
    if (frontKerb || rearKerb) {
      const roughness = 1.7 * kartSpecs[p.car].loadLoss
      const f = 1 - frontKerb * roughness, r = 1 - rearKerb * roughness
      if (p.x > 0) {
        fr *= f
        rr *= r
      } else {
        fl *= f
        rl *= r
      }
    }
    if (edge) {
      const angle = heading(p)
      const cross = Math.sin(angle) * side
      const along = Math.cos(angle) * side
      const center = depth * roadHalfWidth
      const f = center + z * cross, r = center + rearAxle * cross
      // Join the uniform surface continuously, even with the kart yawed.
      // Opposing ice and weather fronts lose their steering bias as
      // they reach equal strength, before the other front takes over.
      const patch = smooth((rearTrack - Math.abs(center)) / tread) * (1 - overlap / loss)
      const weight = .77 * patch
      fl *= coating(f - frontTrack * along, loss, edge, weight)
      fr *= coating(f + frontTrack * along, loss, edge, weight)
      rl *= coating(r - rearTrack * along, loss, edge, weight)
      rr *= coating(r + rearTrack * along, loss, edge, weight)
      // A split surface pivots a braking kart towards the dry shoulder.
      turn += clamp(fr + rr - (fl + rl), -1, 1) * .1 * p.brake * patch * Math.min(1, p.v / 12)
    } else pressure *= 1 - loss
    // Weight on the front axle bites into the corner. Under power the
    // rear settles and the steering opens up. Countersteer catches a slide.
    const bite = clamp((frontLoad - rearLoad) * .16, -.18, .18)
    turn += sideways * bite * adhesion
    const catchSlide = p.slide * clamp(-p.lateral * p.steer, 0, 1)
    relaxation = mix(relaxation, .15 + .85 * adhesion, catchSlide)
    response *= 1 + .65 * catchSlide * adhesion
  }
  const request = (turn - p.lateral) * roadHalfWidth * hz * response
  const lateral = mix(p.tire, clamp(request, -132 * grip, 132 * grip), relaxation) / 64
  if (floatingAxles) {
    // A hull or a wing reacts as a single body while the wheels are stowed.
    const scale = 1 / Math.max(1, Math.hypot(thrust, lateral) / grip)
    p.tire = 64 * lateral * scale
    return drive * scale
  }

  // The rear receives more engine torque, the front more brake effort.
  // Divide the demand about the centre of mass before limiting each tyre
  // individually. A saturated inside tyre cannot spend the outer's grip.
  let forward = 0, across = 0
  for (let i = 0; i < 2; i++) {
    const bias = i ? rearAxle / z : 1
    const axle = i ? 1 - front : front
    const torque = 1 + bias * mix(split, drive > 0 ? -.22 : .31 * p.brake, adhesion)
    const corner = 1 + bias * mix(split, .16 - .4 * p.slide, adhesion)
    const square = (torque * thrust) ** 2 + (corner * lateral) ** 2
    const left = i ? rl : fl, right = i ? rr : fr
    let share = axle
    if (square > (Math.min(left, right) * pressure) ** 2) {
      const gain = pressure / Math.sqrt(square)
      share *= .5 * (Math.min(1, left * gain) + Math.min(1, right * gain))
    }
    forward += torque * share
    across += corner * share
  }
  p.tire = lateral * 64 * across
  return drive * forward
}
