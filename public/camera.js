import * as words from './dictionary.js'
import { labels } from './i18n.js'
import { clamp, mix, mod, sectionAt, smooth } from './math.js'
import { curve, glideLanding, hoverHeight, roadHalfWidth, sight } from './track.js'
import { archFloor, guardRail, vergeStart, viewBounds } from './environment.js'
import { cameraCenter, chaseMotion, linePan, medianShift, narrowView, recoveryPan, riderLine, stabilizeChase } from './channels.js'
import { bendRadians } from './catalog.js'
import { depth } from './branches.js'
import { deckLift, rampRise } from './gaps.js'
import { runnerRadius } from './alpine.js'
import { elevation } from './exposure.js'
import { swayRoll } from './fizz.js'
import { conditions } from './weather.js'
import { visualDefaults } from './visual-options.js'
import { instance } from './instance.js'
import { vectorAt } from './mesh.js'
import { coilView, coilLens, magneticRoad, orbitPoint, orbitRow } from './gravity.js'

const lateral = (p, line) => p.x * roadHalfWidth * (line?.scale ?? 1) * recoveryPan(p)
// Grade each corner by its location. A wider split needs a longer radius
// so the inside road and its shoulder always point in the same direction.
// Neither the viewer's road nor the distance to the lens changes a bend.
const deckSpread = (fork, d) => fork ? smooth(depth(fork, d) / 36) : 0
export const projectedBend = (bend, spread) => bend * (bendRadians * 2 / 3) * (1 - .65 * spread)
const angles = Symbol('camera angles')
const turnScale = 1.93
function turnAngles({ bend }) {
  const angle = new Float64Array(bend.length + 1)
  for (let i = 0; i < bend.length; i++) angle[i + 1] = angle[i] + bend[i] * turnScale
  return angle
}
export const cameraMotion = options => (options?.cameraMotion ?? visualDefaults.cameraMotion) / 100
const openingDistance = 60
export function cameraFor(track, p, settings = visualDefaults, seat) {
  const { d } = p
  const line = riderLine(track, p)
  const { bend } = track
  const { length } = bend
  const angle = instance(track, angles, turnAngles)
  const heightAt = u => elevation(track, u)
  // A long grid can reach back into the previous lap's last hill. Land
  // the crane level, then ease in the surveyed slope after the beam.
  const grade = (heightAt(d + 16) - heightAt(d - 10)) / 26 + (line?.slope ?? 0) * .86
  const pitch = d < 16 ? grade * smooth(d / 16) : grade
  // Add the arm's local heading to the panorama. Its tangent vanishes
  // at either mouth, so the skyline rejoins the main road in phase.
  const heading = u => {
    const i = Math.floor(u), j = mod(i, length)
    return mix(angle[j], angle[j + 1], u - i) + Math.floor(u / length) * angle[length]
  }
  const here = heading(d)
  const turn = here + (line?.extra ? Math.atan(line.yaw) * 140 : 0)
  // Two midpoint samples integrate the tangent towards the next apex.
  // Survey distance smooths the aim without delaying steering input.
  const arc = (heading(d + 15) + heading(d + 45) - 2 * here) / (2 * turnScale)
  const look = .12 * Math.tanh(projectedBend(arc, 0) * 5.6)
  const bank = (heading(d + 9) - heading(d - 9)) / (18 * turnScale)
  return {
    // Follow the pack over the timing beam. The blend travels with this
    // driver, so a late launch or a split screen needs no shared clock.
    opening: seat != null && d < openingDistance
      ? smooth(1 - d / openingDistance) * cameraMotion(settings.view?.[seat]) : 0,
    heightAt, pitch, turn, line, look, bank, deck: deckLift(track, d), steer: p.steer, lateral: lateral(p, line),
    // Descent can shorten both flight timers. Their difference still
    // gives the time since the launch ring, even across a missed gate.
    glide: p.glide >= 0 ? smooth(Math.min(p.air - p.jump, p.jump) / glideLanding) : 0,
    range: conditions(track, d, 0, p.x, p.dazzle).range,
    nameplates: settings.nameplates ?? visualDefaults.nameplates,
    speedEffects: (settings.speedEffects ?? visualDefaults.speedEffects) / 100,
    flashes: settings.flashes ?? visualDefaults.flashes,
    visor: settings.visor ?? visualDefaults.visor,
  }
}

// Stabilize the horizon while preserving the actual grade of the road.
const pitchShift = camera => camera.pitch * 156 * (camera.chase?.movement ?? 1) * Math.cos(camera.chase?.x || 0)
const levelHorizon = 249
export const raceHorizon = (camera, rise) => levelHorizon + pitchShift(camera) - 90 * rise

// Relative lens length and trailing distance, then where the horizon and
// tyre contact should sit on a 720-unit viewport. Keep the latter independent
// so a low chase view still shows the approaching road over the driver.
export const rigs = [
  [words.gameCameraChase, 1, 1, 0, 0],
  [words.gameCameraLow, 0.985, 0.77, 83, -2],
  [words.gameCameraWide, 0.72, 0.975, -14, -18],
  [words.gameCameraHigh, 1.095, 1.21, -118, -61],
]
const neutral = { mix: rigs[0], field: 1 }
export const cameraNames = labels(rigs.map(rig => rig[0]))
export const cameraIndex = (i) => (Number.isInteger(i) && i >= 0 && i < rigs.length ? i : 0)

// Each renderer consumes a complete seat before starting the next one.
// Share its temporary coordinates between views, but keep standalone
// projections independent and chase history keyed by driver.
export function createRaceView() {
  const history = new WeakMap()
  const pool = { points: [], vectors: [] }
  return (w, p, camera, viewport, ascent) => raceView(w, p, camera, viewport, ascent, history, pool)
}

// Both renderers follow the same lens and pose, even before the first
// orbit input. A flyover, replay or garage shot has its own clock.
export function raceView(w, p, camera, viewport, ascent, history, pool) {
  const { exhibit, replay, flyover, chase } = camera
  const speed = chaseMotion(p, flyover || replay || exhibit ? null : history, w.tick)
  const view = stabilizeChase(speed, chase?.movement)
  const focal = exhibit?.lens ?? clamp(viewport * .73, 330, 634) * (replay?.zoom ?? 1 - view.zoom)
  const rise = flyover || replay ? 0 : ascent
  const skyline = exhibit?.horizon ?? replay?.horizon ?? flyover?.horizon ?? raceHorizon(camera, rise)
  const rig = chaseFrame(chase, viewport, focal, trailing(focal, view.pace), skyline, 294 + 30 * view.pace, camera)
  const world = projector(w, p, camera, rig?.lens ?? focal, viewport, rise, view, rig, pool)
  world.skyline = skyline
  world.horizon = (rig?.horizon ?? skyline) - world.braking * world.lens / world.radius
  const bank = exhibit || replay || flyover ? world.bend : camera.bank ?? world.bend
  world.bank = bank * view.roll * (rig?.cos ?? 1) + swayRoll * (camera.sway ?? 0)
  if (world.coil) {
    world.horizon = mix(world.horizon, 316, world.coil.tilt)
    world.lens = coilLens(world, p, viewport)
  }
  world.zoom = speed.zoom
  return world
}

export const trailing = (lens, pace) =>
  Math.min((6 * lens) / (294 + pace * 30), 6.85 + (lens - 317) * 0.008 + pace * 0.77)

// A lens and a horizontal arm are shared by the two renderers. The
// straight-ahead view keeps its original framing, including during a cut
// between presets. Rotate about the driver once the player takes control.
export function chaseFrame(view, width, focal, boom, skyline, ground, camera) {
  const racing = camera && !camera.exhibit && !camera.replay && (!camera.flyover || camera.flyover.grid)
  const narrow = racing ? narrowView(width) : 0
  const wing = racing ? camera.line?.wing ?? 0 : 0
  // Reserve space for the near rim as the road climbs. Let the full
  // wing allowance take over on the apron without moving the lens.
  const grade = racing ? Math.max(0, skyline - levelHorizon) : 0
  // Keep the edge allowance continuous when the kart switches from
  // the shared road to the local coordinates of a fork.
  const side = (camera?.lateral || 0) + medianShift(camera?.line)
  const edge = racing ? smooth(Math.max(Math.abs(side) / roadHalfWidth, Math.abs(camera.line?.yaw || 0))) : 0
  // Follow the physical deck independently of the airborne animation.
  // Undo its quadratic climb before easing through the lip.
  const ramp = racing && camera.deck ? smooth(Math.sqrt(camera.deck / rampRise)) : 0
  const uphill = Math.min(88, grade + 18 * smooth(grade / 9) + 14 * edge + 20 * ramp)
  // Deployed wings pitch with the road even when the sky horizon
  // lowers for altitude. Allow for the near rim on that grade too.
  const framing = mix(uphill, 88, narrow + (1 - narrow) * wing)
    + (wing ? 50 * wing * smooth((pitchShift(camera) - 24) / 32) : 0)
  const opening = camera?.opening ?? 0
  const wobble = camera?.sway ?? 0
  const ski = camera?.line?.ski ?? 0
  const steer = Math.abs(camera?.steer || 0)
  if (!view) {
    // Below this width a front wheel at full lock can already reach
    // the edge before the first look. Match both sides of recentering.
    if (!framing && !opening && !wobble && (!camera || camera.exhibit || camera.replay || camera.flyover || (!ski && width >= 1.3 * focal))) return
    view = neutral
  }
  const [, zoom, range, tilt, drop] = view.mix
  const room = smooth((width - 320) / 340)
  const near = range < 1 ? 1 + (range - 1) * (0.12 + 0.88 * room) : range
  const yaw = (view.x || 0) + .045 * wobble
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const lift = clamp(view.y || 0, -1, 1)
  const dolly = clamp(view.zoom || 0, -1, 1)
  const orbit = !!(yaw || lift || dolly)
  const turn = 2 * Math.abs(yaw) + Math.abs(lift)
  const weight = smooth(turn + Math.abs(dolly))
  const follow = opening * (1 - weight)
  const limit = 11.95
  let base = clamp(boom * near * (1 + .20 * follow), Math.min(5.6, boom), limit)
  let fitted = focal
  if (narrow) {
    // Frame a glider even on the road. Only the course itself opens
    // the view for the longer wings, never a pickup or a driver pose.
    // Pull back first, widening the lens only at the end of the arm.
    const span = (8.3 + 2.5 * wing) * Math.max(1, zoom)
    const reach = clamp(1.8 + span * focal / width, 8.2 + 1.4 * wing, limit)
    base += narrow * Math.max(0, reach - base)
    fitted += narrow * Math.min(0, width * (limit - 1.8) / span - focal)
  }
  // Keep the low preset behind both tips as they unfold.
  if (wing) base += wing * Math.max(0, 9.6 - base)
  const preset = Math.min(fitted * zoom / view.field, width * (base - 1) / 4.15)
  // Leave room below the axle for the near rim on a steep ascent.
  const contact = ground + drop - framing
  const clearance = Math.max(archFloor - 0.96, (ground * boom) / focal)
  let height = clamp((contact - tilt) / (preset / base), 2.93, clearance)
  // Look over the nearest helmet while staying below the gantry. Reserve
  // sky even on a low preset and give manual orbit control priority.
  if (follow) {
    const above = Math.min(clearance, (contact + 96) * base / preset)
    height += follow * Math.max(0, above - height)
  }
  const target = skyline + contact - lift * 45
  const eye = lift ? clamp(height + lift * 3, 1.85, clearance) : height
  let rear = base, lens = preset, horizon = target - eye * (lens / rear)
  // Fit the wheels and fully extended skis or glider, then ease the
  // transition. Fitting intermediate bounds made the horizon reverse
  // as the limiting constraint switched between headroom and width.
  const swing = turn ? smooth(turn) : 0
  const glide = racing && swing && !ski ? camera.glide || 0 : 0
  const extension = ski || glide
  const first = orbit || steer ? Math.floor(extension) : 1
  for (let open = first; open <= Math.ceil(extension); open++) {
    const deployed = ski ? open : 0
    // Reserve room for the nearest tyre and both ears at every angle.
    // Stop the dolly before the lens would have to zoom back out. The
    // quadratic solves lens * (foot - head) = available screen height.
    const sweep = deployed || swing
    const panel = wing || (glide && open ? sweep : 0)
    const low = eye + .31 + .36 * deployed
    // At the banked snow edge the near rim rises above the helmet.
    const high = eye - 4.13 - (deployed ? .11 + 1.25 * swing * edge : 0)
    const tyre = deployed ? runnerRadius : 2.27 + (.5 + panel) * sweep
    const ears = high < 0 ? -1.28 : 1.28
    const margin = 35, available = 720 - 2 * margin
    const ratio = preset / available
    const a = (tyre - ears + ratio * (low - high)) * .5
    const vertical = a + Math.sqrt(a * a + tyre * ears + ratio * (low * ears + high * tyre))
    // Seen diagonally, the outer front wheel extends past the rear axle.
    const extent = deployed ? runnerRadius + .3 : 2.18 + .51 * smooth(3 * Math.abs(yaw) + steer)
    const horizontal = extent * Math.hypot(1, 2 * preset / width)
    const nearest = Math.max(4.95 + deployed + 2.8 * panel, vertical, horizontal)
    // Give the near wing room as it swings toward the lens. Keep
    // the rail limit tied to this position so zoom stays monotonic.
    const rest = Math.max(base + panel * Math.max(0, (wing ? 11.4 : 10.2) - base) * sweep, nearest + .39 * sweep)
    const reach = dolly > 0 ? rest + dolly * (nearest - rest) : Math.min(15, rest * Math.exp(-dolly * .41))
    // Retract toward a rail gradually as the camera swings sideways.
    // Over water and open sky the wing needs the full orbit radius.
    const space = guardRail - .55 + Math.sign(sin) * (camera?.lateral ?? 0)
    const rail = Math.max(5.4 + deployed, space / Math.max(.001, Math.abs(sin)))
    const stop = rail < rest ? mix(rest, rail, (1 - panel) * smooth(Math.abs(sin))) : rail
    const arm = Math.min(reach, stop)
    const foot = low / (arm - tyre)
    const head = high / (arm + ears)
    const focalLength = Math.min(preset * arm / reach, available / (foot - head),
      width * Math.sqrt(arm * arm - extent * extent) / (2 * extent))
    const axis = eye * (focalLength / arm)
    const top = margin + axis - head * focalLength
    const bottom = 720 - margin + axis - foot * focalLength
    const row = mix(target, clamp(target, top, bottom), deployed || weight) - axis
    if (open && extension < 1) {
      // Let the skis take their first load before pulling the camera.
      // This keeps the horizon still at the edge of the ice.
      const progress = glide || ski * ski / (ski + .05 * (1 - ski))
      rear = mix(rear, arm, progress)
      lens = mix(lens, focalLength, progress)
      horizon = mix(horizon, row, progress)
    } else {
      rear = arm
      lens = focalLength
      horizon = row
    }
  }
  if (!framing && !follow && view === neutral && !ski && !orbit && rear === base && preset === focal) return
  // Pitch by the same amount as the crane descends to keep the local
  // axle on its mark through the last shot and the first starting light.
  if (camera?.flyover?.grid) horizon = skyline + (horizon - skyline + pitchShift(camera)) * camera.flyover.land
  return { lens, rear, horizon, eye, yaw, sin, cos, orbit, weight }
}

// Accumulate bends in both directions from the kart, then transform each
// road cross-section into camera space once. All renderers, props and
// vehicles sample the same banked ribbon, including behind the start line.
export function projector(w, p, camera, lens, viewport, rise, view, rig, pool) {
  view ??= stabilizeChase(chaseMotion(p), camera.chase?.movement)
  const { track } = w
  const sphere = track.world === 'orbit'
  const magnetic = track.world === 'magnetic'
  const { heightAt, pitch, line } = camera
  const { orbit = false, weight = 0 } = rig ?? {}
  const followRoad = (1 - weight) * (1 - (line?.k || 0))
  const gain = camera.exhibit || camera.flyover || camera.replay ? 0 :
    followRoad * (camera.chase?.movement ?? 1) * recoveryPan(p)
  // Steering and corner anticipation rotate about the same pivot.
  // Moving each row by its distance times the pan would shear a bend.
  const lead = camera.exhibit?.aim ?? ((camera.look || 0) * gain * smooth((view.zoom || 0) * 25)
    + (view.pan || 0) * followRoad)
  const base = heightAt(p.d) + (line?.y ?? 0) + (camera.deck ?? deckLift(track, p.d))
  const radius = camera.exhibit?.rear ?? camera.replay?.rear ?? rig?.rear ?? trailing(lens, view.pace)
  const points = pool?.points ?? []
  const vectors = pool?.vectors
  let cursor = 0
  const height = camera.exhibit?.eye ?? camera.replay?.eye ?? rig?.eye ?? radius * (294 + view.pace * 30) / lens
  // Follow a deliberate dive through its full depth so the near rim
  // stays visible. Ease in below neutral and leave upward trim free.
  const sink = line?.wing && p.altitude < 0 ? p.altitude * smooth(-2 * p.altitude) : 0
  const follow = .79 + .21 * weight
  // Let the suspension take the impact. The camera reaches pavement
  // with zero vertical velocity while the kart traces its full arc.
  const h = hoverHeight(p)
  const lift = (h - (h > 0 ? gain * .19 * h / (h + .19) : 0) + (line?.lift ?? 0)) * follow
  const chase = height + lift + sink * (1 - follow) +
    radius / lens * 100 * rise * (1 - weight)
  let eye = camera.flyover ? camera.flyover.eye + (chase - camera.flyover.eye) * (camera.flyover.land ?? 0) : chase
  let center = cameraCenter(p, line, camera.exhibit, camera.replay, lens, viewport,
    camera.flyover && !camera.flyover.grid ? undefined : radius)
  // Keep the kart on the same depth plane throughout the transition.
  // Follow its original lateral framing until the orbit takes over.
  let anchor = orbit || lead ? (line?.center ?? 0) + (camera.lateral ?? lateral(p, line)) : center
  const coil = magnetic && !camera.flyover && !camera.exhibit && coilView(track, p, eye, lift, center, anchor)
  if (coil) {
    anchor = coil.anchor
    center = coil.center
    eye = coil.eye
    lens *= 1 - .17 * coil.tilt
  }
  // Look into a bend as a rigid rotation about the axle. A small lead
  // keeps the forward view range and releases to manual camera input.
  const upright = 1 - (coil?.k ?? 0)
  const aim = lead * upright
  const orbitYaw = rig?.yaw || 0
  const yaw = orbitYaw + aim
  const sin = aim ? Math.sin(yaw) : rig?.sin ?? 0, cos = aim ? Math.cos(yaw) : rig?.cos ?? 1
  const rotate = orbit || aim
  const rear = radius * cos
  const bounds = viewBounds(p.d, rig, rear)
  const metre = Math.floor(p.d)
  const first = orbit ? bounds.start - 25 : metre - 14
  const count = orbit ? bounds.end + 27 - first : sight + 40
  // Damp the nose dive with the sprung body. Pitch the sight line down
  // by the matching amount in raceView so the rear axle stays planted.
  const braking = p.brake && p.pitch < 0
    ? gain * .18 * p.brake * smooth(-p.pitch / .12) * upright : 0
  eye += braking
  const bias = (anchor - center) * (1 - weight)
  const bankLimit = 10
  const banking = .094
  // Tilt every row by one grade. A distance limit bends the road into
  // a moving crest. Ease the tilt itself on very steep climbs instead.
  const tilt = .76 * pitch / Math.sqrt(1 + 16 * pitch * pitch)
  const start = curve(track, p.d)
  const bend = start + (p.d - metre) * (curve(track, p.d + 1) - start)
  const bank = bend * banking
  const shift = bank * clamp(anchor - bias, -bankLimit, bankLimit)
  // Include the fraction of a turn behind the axle. Its arc starts
  // along the same tangent as the preceding row in either direction.
  const fraction = p.d - metre
  const turn = projectedBend(start, deckSpread(sectionAt(track.forks, track.length, metre), metre))
  const heading = -fraction * turn
  // On the small planet the surface normal must also be vertical at
  // the axle. Centre its interpolated chord exactly before wrapping.
  const bearing = sphere ? heading + .5 * turn : .5 * heading
  const x0 = -fraction * Math.sin(bearing), z0 = -fraction * Math.cos(bearing)
  for (let direction = 1; direction >= -1; direction -= 2) {
    const backwards = direction < 0
    const origin = backwards ? metre - 1 : metre
    let x = x0, z = z0, angle = heading
    // Long courses can show two forks at once. Keep each shoulder
    // aligned to its own deck, advancing only at the next boundary.
    let fork, boundary = origin
    for (let i = origin - first; i >= 0 && i < count; i += direction) {
      const d = first + i
      if (d === boundary) {
        fork = sectionAt(track.forks, track.length, d, backwards ? 0 : count - 1 - i, backwards ? i : 0)
        if (fork) boundary = backwards ? Math.ceil(fork.start) - 1 : Math.ceil(fork.end)
      }
      const gap = direction * (d - p.d)
      const spread = deckSpread(fork, d)
      const curvature = curve(track, d)
      // Curvature belongs to the segment starting at d, even when we
      // traverse it backwards. A long turn may double back out of sight.
      const k = projectedBend(curvature, spread)
      const a = angle + direction * .5 * k
      const dx = Math.sin(a), dz = Math.cos(a)
      if (backwards) {
        x -= dx
        z -= dz
        angle -= k
      }
      const u = x - anchor - (line ? direction * linePan(line, gap, weight) : 0)
      const extra = line?.extra?.(d) ?? 0
      const depthAt = z + extra
      const q = points[i] ??= {}
      q.x = rotate ? u * cos - depthAt * sin + bias : u
      q.y = heightAt(d) - base - tilt * (d - p.d) - eye + shift
      q.z = rotate ? u * sin + depthAt * cos + radius : depthAt + rear
      q.spread = spread
      q.s = Math.sin(angle - yaw)
      q.c = Math.cos(angle - yaw)
      q.slope = curvature * banking
      if (sphere) orbitRow(q, x, z, sin, cos)
      if (!backwards) {
        x += dx
        z += dz
        angle += k
      }
    }
  }
  function frame(d, out) {
    const t = clamp(d - first, 0, count - 2)
    const i = Math.floor(t),
      a = points[i],
      b = points[i + 1],
      k = t - i
    if (!k) return a
    out ??= {}
    out.x = a.x + (b.x - a.x) * k
    out.y = a.y + (b.y - a.y) * k
    out.z = a.z + (b.z - a.z) * k
    out.spread = a.spread + (b.spread - a.spread) * k
    out.s = a.s + (b.s - a.s) * k
    out.c = a.c + (b.c - a.c) * k
    out.slope = a.slope + (b.slope - a.slope) * k
    if (sphere) {
      out.nx = mix(a.nx, b.nx, k)
      out.ny = mix(a.ny, b.ny, k)
      out.nz = mix(a.nz, b.nz, k)
    }
    return out
  }
  // Very distant backdrop peaks can extend beyond the bend radius.
  function offset(q, x, arm, out) {
    out[0] = q.x + x * cos + arm * (q.c - cos)
    out[2] = q.z + x * sin - arm * (q.s + sin)
    return out
  }
  // A cross section usually projects several consecutive points at
  // the same distance. Keep fractional interpolation private to at().
  const scratch = {}
  let previous, current
  function sample(d) {
    if (d !== previous) {
      current = frame(d, scratch)
      previous = d
    }
    return current
  }
  function point(q, x, y, out, banked) {
    out[1] = q.y + y - banked * q.slope
    // Rotate the entire deck. Capping the horizontal axis along with
    // the bank makes the outer arm of a split turn with the camera.
    out[0] = q.x + x * q.c
    out[2] = q.z - x * q.s
    if (sphere) orbitPoint(q, out)
    return out
  }
  function at(d, x, y = 0, out = vectorAt(vectors, cursor++)) {
    return point(sample(d), x, y, out, clamp(x, -bankLimit, bankLimit))
  }
  // The verge spans one face from the rail to the shoreline. Interpolate
  // the bank between those ends. A divided road has its own cross section.
  function vergeAt(d, x, y, out = vectorAt(vectors, cursor++), width) {
    const q = sample(d)
    const inner = Math.sign(x) * vergeStart
    const banked = !q.spread && Math.abs(x) > vergeStart && width > bankLimit
      ? inner + (x - inner) * (bankLimit - vergeStart) / (width - vergeStart)
      : clamp(x, -bankLimit, bankLimit)
    return point(q, x, y, out, banked)
  }
  // The reflection pass evaluates the local pavement height as a
  // function of camera-space x and z. Rotate its gradient as well.
  const grade = pitch - tilt
  const across = -bank * cos - grade * sin
  const along = grade * cos - bank * sin
  const coilRoad = magnetic ? magneticRoad(w, at) : undefined
  // Distance from the lens along the deck, independent of the camera yaw.
  // Render detail can follow the road itself rather than the view direction.
  const span = track.length / 2
  const distance = d => radius + Math.abs(mod(d - p.d + span, track.length) - span)
  return {
    ...bounds, at: coilRoad?.at ?? at, vergeAt, frame, offset, distance, bend, bankLimit, extra: line?.extra,
    sphere, coilRoad, coil,
    lens, rear, radius, eye, yaw, aim, orbitYaw, sin, cos, orbit, braking,
    plane: [-eye - along * radius - (bank + across) * bias, across, along],
    sea: -base - eye + shift - 1.56,
  }
}
