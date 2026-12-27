import { airborne, channel, depth, fallOffset, glacier, junction, reformTick, routeLength, sky, skyLift, travel, water } from './branches.js'
import { bermHeight, skiDepth } from './glacier.js'
import { axleTrack } from './alpine.js'
import { gapAt, deckLift, rampLength } from './gaps.js'
import { clamp, mix, smooth } from './math.js'
import {rearTrack} from './chassis.js'
import { roadHalfWidth } from './track.js'
import { surfaceFrame } from './gravity.js'

function elevation(f, d, r) {
  if (r.route === glacier) return bermHeight(f, d, r.x)
  return (r.route === sky ? skyLift(f, d) : 0) + (r.altitude ?? 0)
}

export function deployment(f, d) {
  if (f.kind === glacier) return skiDepth(f, d)
  return f.kind === water || f.kind === sky ? airborne(f, d) : 0
}

export function riderLine(track, p) {
  const fork=p.route && junction(track, p.d)
  if (!fork) return
  const q=travel(fork, p.d, p.route)
  // Both roads meet on a tangent, but their curvature can change in
  // one frame. Ease just the camera heading and pitch over the apron.
  // The physical path and the vehicle's position stay on the survey.
  const edge=depth(fork,p.d), apron=16
  if(edge<apron){
    const weight=smooth(edge/apron)
    q.yaw*=weight
    q.slope*=weight
  }
  // A distant marker can recede if the whole detour is blended in at
  // the mouth of a fork. Keep the axle scale, ease in the longer view
  // more gradually and taper the extra depth beyond the next 30 metres.
  if (!fork.kind) {
    const { d, route } = p
    const axle = smooth(edge / 24)
    const sight = 60
    const ahead = smooth(edge / sight)
    // Ease the distant view toward the next stretch of the same arm.
    // Keep both gates on the original tangent through the whole apron.
    if (edge > apron) {
      const aim = (channel(fork, d + sight, route, null) - q.center) / sight
      q.lead = (aim - q.yaw) * smooth((edge - apron) / (sight - apron))
    }
    let sampled, shift
    q.extra = u => {
      // Use the actual wheel path through 30 m, then settle onto one
      // shared depth shift for the entire distant landscape.
      const gap = u - d, distance = viewReach(Math.abs(gap), 42)
      const reach = Math.sign(gap) * distance
      if (reach === sampled) return shift
      sampled = reach
      const extra = routeLength(fork, route, d, d + reach) - reach
      const far = (distance - 30) / 15
      shift = distance < 30 ? extra * mix(axle, ahead, smooth((distance - 6) / 24))
        : extra * ahead / (1 + far * far)
      return shift
    }
  }
  if (p.route === glacier) q.ski = skiDepth(fork, p.d)
  else if (fork.kind) q.wing = airborne(fork, p.d)
  q.lift=elevation(fork, p.d, p)
  return q
}

// Follow a fraction of the driver's lateral movement. At the start of
// a fork half the road width enters the lane origin in one tick. Follow
// the same fraction of that offset until the roads have separated.
const follow = 6.48
export const medianShift = line => line?.scale < 1
  ? Math.sign(line.center) * roadHalfWidth * .5 * (1 - line.k)
  : 0

// While the kart is invisible its safe landing lane may change. Follow
// that lane gradually as it reappears, including in the orbit camera.
export const recoveryPan = p => !p.rescue ? 1 : p.rescue > reformTick
  ? fallOffset(p.rescue) : smooth(1 - p.rescue / reformTick)

export function pivot(p, line, k = recoveryPan(p)) {
  const shift = medianShift(line) * (1 - follow / roadHalfWidth)
  return (line?.center ?? 0) - shift + p.x * (line?.scale ?? 1) * k * follow
}

// Move toward the axle in portrait and narrow split seats. The usual
// lateral tracking and camera arm return together by a 4:3 viewport.
export const narrowView = width => width < 960 ? smooth((960 - width) / 144) : 0

// Keep the entire rear axle and shoulders in portrait, even when steering
// along a guardrail. Ease both the pivot and the bounds away on a fall.
export function cameraCenter(p, line, exhibit, replay, lens, viewport, rear = replay?.rear, shift = 0) {
  const k = replay || exhibit ? 1 : recoveryPan(p)
  const anchor = (line?.center ?? 0) + p.x * k * roadHalfWidth * (line?.scale ?? 1)
  if (exhibit) return anchor - exhibit.bias
  const center = replay?.side ?? pivot(p, line, k) + shift
  if (!rear) return center
  const ski = replay ? 0 : line?.ski ?? 0
  const margin = Math.max(.05, (rear - 1.8 - ski * .8) * viewport / (2 * lens) - 2.24 - ski * .87)
  return clamp(replay ? center : mix(center, anchor, narrowView(viewport)), anchor - margin, anchor + margin)
}

const steady = { pace: .62, zoom: 0, pan: 0, roll: 0 }

// Scale only the automatic framing. Keep the unscaled history intact so
// a second draw at the same tick cannot apply a preference twice.
export function stabilizeChase(view, movement = 1) {
  if (!movement) return steady
  if (movement === 1) return view
  return {
    pace: steady.pace + (view.pace - steady.pace) * movement,
    zoom: view.zoom * movement,
    pan: view.pan * movement,
    roll: view.roll * movement,
  }
}

// Simulation velocity must stop immediately on a fall. Let each view
// coast out of its previous framing independently, even in split-screen.
export function chaseMotion(p, history, tick) {
  const last = history?.get(p)
  if (p.rescue && last) {
    const k = fallOffset(p.rescue)
    return { pace: last.pace * k, zoom: last.zoom * k, pan: last.pan * k, roll: last.roll * k }
  }
  const view = last ?? {}
  if (!last) history?.set(p, view)
  // A boost or a wheel striking the wall can change the target instantly.
  // Ease the lens and yaw in simulation time, even on a 120 Hz display.
  const dt = tick - view.tick
  if (dt === 0) return view
  const coast = dt > 0 && dt < 12 ? Math.exp(-dt * .41) : 0
  const zoom = .053 * Math.min(1, p.boost / 28) + .1 * clamp((p.v - 16) / 76, 0, 1)
  const pan = clamp(p.lateral, -2, 2) * .027
  if (tick !== undefined) view.tick = tick
  view.pace = clamp((p.v - 5) / 44, 0, 1)
  view.zoom = coast ? zoom + (view.zoom - zoom) * coast : zoom
  view.pan = coast ? pan + (view.pan - pan) * coast : pan
  view.roll = .046 * clamp(p.v / 46, 0, 1)
  return view
}

// Fade the rate of camera correction to zero across a 24 m span.
// A hard stop makes a moving crease in the road as it passes the lens.
function viewReach(distance, limit) {
  const half = 12
  if (distance < limit - half) return distance
  if (distance >= limit + half) return limit
  return limit - (limit + half - distance) ** 2 / (4 * half)
}

export function linePan(line, delta, orbit = 0) {
  if (!line) return 0
  const reach = viewReach(delta, 36)
  const gain = line.extra ? .95 : .87
  const pan = line.yaw * gain * reach
  // Hold the axle and the first six metres fixed. Fade out the extra
  // steering as manual control takes over, without changing depth.
  return line.lead ? pan + gain * line.lead * (1 - orbit) * (reach - viewReach(delta, 18)) : pan
}

// Object, driver, label, tires and shadow share one surface. Lateral
// control stays normalized even when the pavement splits in two.
export function routed(world, track, r) {
  const f=r.route && junction(track,r.d)
  if (!f) {
    const g=gapAt(track,r.d,rampLength+2,2)
    const coil = world.coilRoad && world.coilRoad.actor(r)
    if (!g && !coil && !world.sphere) return {space:world,actor:r}
    const at = g ? (u,x,h=0)=>world.at(u,x,h+deckLift(track,u)) : coil || world.at
    const frame = coil || world.sphere
      ? u => surfaceFrame(world.frame(u), at, u, r.x * roadHalfWidth) : world.frame
    const actor = g ? {...r,overGap:r.d>=g.start && r.d<g.end} : r
    return {space:{...world,at,frame},actor}
  }
  const {d,route}=r
  const q=channel(f,d,route)
  const frozen = route === glacier
  const lift = frozen ? 0 : elevation(f, d, r)
  // Chassis, cast shadow and ground markings have fixed dimensions
  // in metres, independent of the longitudinal scale of this branch.
  let step = 1
  if (!f.kind && world.frame) {
    // An offset lane travels less distance on the inside of a bend.
    // Project the turn on its tangent so manual yaw cancels out.
    const back = world.frame(d - 1), here = world.frame(d), ahead = world.frame(d + 1)
    const turn = (ahead.s - back.s) * here.c - (ahead.c - back.c) * here.s
    const extra = world.extra ? world.extra(d + 1) - world.extra(d - 1) : 0
    step = 2 / (2 + extra - q.center * turn)
  }
  const at=(u,x,h=0)=>{
    if (step !== 1) u = d + (u - d) * step
    const a=u===d ? q : channel(f,u,route)
    return world.at(u, a.center + x, a.y + h + (frozen ? bermHeight(f, u, x / roadHalfWidth) : lift))
  }
  const frame=(u)=>{
    const part=world.frame(u)
    // The same road can be viewed from either fork. Its projected
    // tangent includes the viewer's pan and the driver's bank offset.
    const x = actor.x * roadHalfWidth
    const back = at(u - 1, x), ahead = at(u + 1, x)
    const dx = ahead[0] - back[0], dz = ahead[2] - back[2]
    const length = Math.hypot(dx, dz) || 1
    // One tyre crosses the flat outside deck before its partner. Fit
    // the axle to both contact points through that transition.
    const mid = q.center + x
    const half = frozen ? axleTrack(rearTrack, actor.deploy) : rearTrack
    const limit = world.bankLimit ?? Infinity
    const bank = k => (part.slope || 0) * clamp(mid + k, -limit, limit)
      - (frozen ? bermHeight(f, u, (x + k) / roadHalfWidth) : 0)
    const left = bank(-half), right = bank(half)
    const slope = (right - left) / (2 * half)
    const bankLift = bank(0) - (left + right) * .5
    const local = { ...part, s: dx / length, c: dz / length, slope, bankLift, grade: (ahead[1] - back[1]) * .5 }
    return world.sphere ? surfaceFrame(local, at, u, x) : local
  }
  const actor={...r,x:r.x*q.scale,boxX:(r.boxX??0)*q.scale,
    deploy: deployment(f, d)}
  return {space:{at,frame,compact:world.compact,power:world.power},actor}
}
