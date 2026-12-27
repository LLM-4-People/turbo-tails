import { damage, mutation, mutationScale, mutationStrength } from './impact.js'
import { raceGear } from './contest-gear.js'
import { sway } from './fizz.js'
import {signatures,rate} from './joints.js'
import {trickPose} from './tricks.js'
import { bodyColor, bodyShape, designs, specialBody, distantBody, rubber, steel, alloy, ink as inset } from './bodywork.js'
import { sky, water, glacier, rescueTicks, reformTick, streamGoal, samePath, pathCurve } from './branches.js'
import { axleTrack, runners, skiContact, skiFold } from './alpine.js'
import { snow } from './glacier.js'
import { sunlight } from './weather.js'
import { adaptTicks, lightAt } from './exposure.js'
import { perilAt, perilEdge } from './perils.js'
import { clamp, mod, smooth, sides, tau as twoPi } from './math.js'
import { unitRing as rim, vectorAt, spar } from './mesh.js'
import { wheelLoad } from './traction.js'
import { vaultCue, vaultPressure } from './vault.js'
import { heading, contactHeight, frontTrack, rearTrack, frontAxle, rearAxle, chassisLift,
  hz, curve, roadHalfWidth, hoverHeight, driftThreshold, curbHeight } from './chassis.js'

const white = 0xffffff
export const chargeColor = charge => charge > .91 ? 0xff72fd : charge > .62 ? 0x36faff : 0xffbe17
const paint = bodyColor('paint', [0xe31c22, 0x164ef5, 0xffab08, 0x1cdaae, 0xff6410, 0xf7f4fa, 0xc0043e, 0x451d91])
const trim = bodyColor('trim', [white, 0x28f9ff, 0xff8400, 0xb332ff, 0x171527, 0x0098aa, 0xffbd2b, 0xbfff20])
const field = [0, 0, 1, 1]
const tire = [0x262333, 0x1c1830, 0x332834, 0x201a2a, 0x261f28, 0x182331, 0x372831, 0x18172a, 0x13283a, 0x352032, 0x322d31, 0x171932]
const intensity = [0.47, 0.38, 0.66, 0.48, 0.51, 0.41, 0.73, 0.44, 0.431, 0.57, 0.61, 0.472]
const rally = (car) => car === 2 || car === 6 || car === 10
export { paint, trim, rally }

// Sweep a profile along a curved path. Shared corners and normals keep
// reflections flowing across the shoulders, cuffs and wing end plates.
function loft(grid, quad, steps, profile, sample, material = -5) {
  grid(steps, profile.length - 1, sample, quad, profile, material)
}

// Two rolling rows pair the transformed positions and normals. Reuse
// their slots across panels without retaining any rendered faces.
function grid(strip, cols, rows, sample, face, profile, material) {
  const width = cols + 1
  const batch = profile && material === -5 && face.band
  for (let j = 0; j <= rows; j++) {
    const current = (j & 1) * width, last = width - current
    const row = profile?.[j]
    for (let i = 0; i < width; i++) {
      const corner = strip[current + i] ??= {}
      if (row) sample(corner, i / cols, row, i)
      else sample(corner, i, j)
      if (i && j && !batch) {
        const a = strip[last + i - 1], b = strip[last + i], d = strip[current + i - 1]
        if (row) face(a.p, b.p, corner.p, d.p, row[0], material, field, 1, a.n, b.n, corner.n, d.n)
        else face(a, b, corner, d, i, j)
      }
    }
    if (batch) batch(strip, current, last, width, j, row[0], material)
  }
}

// Cross section from the inboard shoulder to the centre lock. The rim
// sits inside the rubber with a machined lip and a recessed brake rotor.
const tread = [
  [-1, 0, -1, 0],
  [-1, 0.83, -1, 0],
  [-0.92, 0.95, -0.73, 0.64],
  [-0.71, 1, 0, 1],
  [0.69, 1, 0, 1],
  [0.9, 0.964, 0.57, 0.8],
  [1, 0.87, 0.91, 0.35],
  [1.04, 0.744, 1, 0],
  [1.025, 0.69, 0.9, -0.5],
  [1.04, 0.68, 0.4, 0.9, steel],
  [1.08, 0.65, 1, 0.47, alloy],
  [1.09, 0.59, 1, -0.31],
  [0.91, 0.55, 0.2, -1, steel],
  [0.89, 0.24, 1, 0, inset],
  [1.1, 0.19, 0.8, 0.72, steel],
  [1.11, 0.13, 1, 0, alloy],
  [1.1, 0, 1, 0],
]
// Keep both sidewalls, the flattened contact and the moving tread even
// when a wheel is only a few pixels across. The hubs cap the outer faces.
const distantTread = [tread[0], [-.94, 1, -.44, .9], [.92, 1, .42, .9], tread[7], tread[16]]
const simpleTread = [tread[0], tread[1], tread[3], tread[4], tread[7], tread[11], tread[13], tread[16]]
// A tyre is still supported while the chassis starts moving off the
// lip. Let the axle follow body pitch and bank once it has clearance.
function linkage(axle, sprung, free) {
  if (!free) return axle
  if (free === 1) return sprung
  return (x, y, z) => {
    const a = axle(x, y, z)
    const b = sprung(x, y, z)
    for (let i = 0; i < 3; i++) a[i] += (b[i] - a[i]) * free
    return a
  }
}

export const hubHeight = (radius, load=1) => radius * (1 - .026 * load)
const spokeCounts = [5, 8, 6, 4, 7, 10, 5, 3, 9, 5, 6, 3]
const accents = bodyColor('hub', [0xe93326, trim[1], trim[2], trim[3], alloy, 0x44f6ff, trim[6], trim[7]])
const radii = [0.55, 0.55, 0.619, 0.55, 0.536, 0.556, 0.664, 0.566, 0.548, 0.524, 0.658, 0.551]
export const wheelRadius = (car, front) => radii[car] * (front ? 0.84 : 1)
export const wheelWidth = (car, front) =>
  (rally(car) ? 0.362 : car === 4 || car === 11 ? 0.34 : car === 9 ? 0.296 : 0.317) * (front ? 0.89 : 1)
// The close-up inspection mesh is drawn once per kart. Its tread is
// geometric so each groove follows the same rolling shoulder as the rim.
const groovedTread=[...tread.slice(0,4)]
for(const rib of [-.46,0,.46])groovedTread.push([rib-.047,1,0,1],[rib-.025,.961,.87,.33,inset],[rib+.025,.961,-.87,.33,inset],[rib+.047,1,0,1])
groovedTread.push(...tread.slice(4))

function wheel({ spokes, strip, uv, rings, strut }, quad, point, axis, racer, side, front, detail,
  roadX, along, across, lift, far, scale, bent, body, immediate) {
  const { car, d:travel, steer } = racer
  const x = side * (front ? frontTrack : rearTrack)
  const z = front ? frontAxle(car) : rearAxle
  const radius = wheelRadius(car, front), width = wheelWidth(car, front)
  const studio = detail === 2
  const steps = far ? 8 : studio ? 36 : detail ? (front ? 16 : 24) : front ? 10 : 14
  // The immutable ring feeds every tread layer in a tight loop.
  const circle = rings[steps] ??= Float64Array.from(rim(steps).flat())
  const spin = travel / radius
  const shimmy = bent ? side * (.12 + .074 * Math.sin(spin)) : 0
  const angle = (front ? steer * (0.414 + side * steer * 0.064) : 0) + shimmy
  const s = Math.sin(angle),
    c = Math.cos(angle)
  const load = far || studio ? 1 : wheelLoad(racer,front,side)
  const hub = hubHeight(radius, load)
  // Carry rolling blur on the otherwise repeating tyre UVs. No extra
  // vertex channel, texture or per-wheel uniform change.
  const blur = 4 * Math.min(5, Math.floor(racer.v / 5))
  const kerb = Math.max(0, contactHeight(roadX, x * scale, z * scale, along, across) - lift) / scale
  const project = (left, tilt, v, w) =>
    point(left + s * w, kerb + Math.max(0, hub + v), z + w * c - tilt)
  const local = (u, v, w) => project(x + u * c, u * s, v, w)
  const profile = far ? distantTread : studio && !rally(car) ? groovedTread : detail ? tread : simpleTread
  // Each wheel shares the panel strip. The first ring resets it and
  // each later ring pairs with its predecessor in the opposite row.
  const batch = quad.band, pitch = steps + 1
  const accent = accents[car]
  const step = 12 / steps,
    phase = (spin * 6) / Math.PI
  for (let j = 0; j < profile.length; j++) {
    const ring = profile[j]
    const u = ring[0], r = ring[1], n = ring[2], h = ring[3], col = ring[4]
    const offset = u * width * side
    const radial = r * radius
    // On the loaded side the sidewall spreads as the tread flattens.
    const spread = !far && r > .74 ? offset * load * .31 : 0
    const blocks = rally(car) && r > 0.95 && !detail
    const isRim = r < 0.69
    const whitewall = car === 9 && detail && ring === tread[7]
    const color = whitewall ? trim[car] : isRim ? (col ?? accent) : (col ?? tire[car])
    const material = isRim || whitewall ? -5 : -6
    const phaseBand = material === -6 ? blur : 0
    uv[0] = phaseBand + (j ? profile[j - 1][0] : 0)
    uv[2] = phaseBand + u
    // The hub converges at one vertex. Keep distinct point identities
    // in the inspection mesh, which indexes each cap segment separately.
    const center = !r && !studio ? local(offset, 0, 0) : null
    const parallel = j && profile[j - 1][2] === n && profile[j - 1][3] === h
    const left = x + offset * c, tilt = offset * s
    const nx = n * side * c, nz = side * n * s
    const current = (j & 1) * pitch, last = pitch - current
    for (let i = 0; i <= steps; i++) {
      const cosine = circle[2 * i], sine = circle[2 * i + 1]
      const block = blocks && i % 2 ? 0.96 : 1
      const corner = strip[current + i] ??= {}
      const prior = strip[last + i]
      const bulge = cosine < -.77 ? spread * (-cosine - .77) : 0
      const p = center || project(left + c * bulge, tilt + s * bulge, radial * cosine * block, radial * sine * block)
      const normal = parallel ? prior.n : axis(nx + sine * h * s, h * cosine, sine * h * c - nz)
      corner.p = p
      corner.n = normal
      if (i && j && !batch) {
        const a = strip[last + i - 1], b = strip[current + i - 1]
        const v = ((i - 1) * 12) / steps - phase
        uv[1] = v
        uv[3] = v + step
        quad(a.p, b.p, p, prior.p, color, material, uv, 1, a.n, b.n, normal, prior.n)
      }
    }
    if (batch) batch(strip, current, last, pitch, j, color, material, true, uv, phase)
  }
  if (far) return
  // Staggered tread blocks give rally cars a serrated shoulder. Each pair
  // follows wheel rotation and flattens at the same tyre contact patch.
  if (rally(car) && (!front||studio) && detail) {
    for (let i = 0; i < 14; i++) {
      const angle = spin + (i * twoPi) / 14
      for (const half of sides) {
        const block = (u, w, r) => {
          const phase = angle + w + 0.1 * u + 0.08 * half
          return local(half * width * u, Math.cos(phase) * radius * r, Math.sin(phase) * radius * r)
        }
        const a = block(0.06, 0, 1.049),
          b = block(0.87, 0, 1.025)
        const c = block(0.87, 0.282, 1.025),
          d = block(0.06, 0.282, 1.049)
        const normal = (w, k) => axis(k, Math.cos(angle + w), Math.sin(angle + w))
        const near = normal(0, 0.083 * half),
          far = normal(0.3, 0.083 * half)
        quad(a, b, c, d, 0x352f3a, -16, field, 1, near, near, far, far)
        quad(
          b,
          c,
          block(0.96, 0.304, 0.892),
          block(0.96, -0.029, 0.892),
          rubber,
          -16,
          field,
          1,
          normal(0.16, half)
        )
        quad(
          a,
          b,
          block(0.9, -0.054, 0.91),
          block(0.06, -0.054, 0.91),
          inset,
          -16,
          field,
          1,
          normal(-0.92, 0)
        )
        quad(
          c,
          d,
          block(0.06, 0.31, 0.91),
          block(0.9, 0.31, 0.91),
          inset,
          -16,
          field,
          1,
          normal(1.21, 0)
        )
      }
    }
  }
  // The upright follows the unsprung hub. Both arms and the damper
  // pivot from the moving tub, including over a kerb or a landing.
  if (detail && body) {
    const link = (a,b,c,d,color,m,uv,alpha,n,o,p,q) => quad(a,b,c,d,color,m,field,alpha,n,o,p,q)
    const tip = local(-side * width, 0, 0)
    const guide = local(-side * width, 0, .34)
    const pins = immediate ? strut : undefined
    for (const end of sides)
      spar(link,pins,body(side*.61,.32,z + end*.35),tip,guide,.052*scale,steel,0,4,.05*scale,-5)
    spar(link,pins,body(side*.78,.884,z-.235),tip,guide,.092*scale,trim[car],alloy,6,.058*scale,-5)
  }
  const count = spokeCounts[car]
  const n = axis(side * c, 0, -side * s)
  // Drive both sides of the axle from the same rotation. Steering,
  // kerb contact and folding are still applied to each wheel.
  const ends = spokes[front ? 1 : 0]
  let pointer = 0
  for (let i = 0; i < count; i++) {
    const phase = spin + (i * twoPi) / count
    const spoke = (r, offset, u = 1.07) => {
      if (side === sides[0]) {
        ends[pointer] = Math.cos(phase + offset) * r * radius
        ends[pointer + 1] = Math.sin(phase + offset) * r * radius
      }
      pointer += 2
      return local((detail ? u : 1.12) * width * side, ends[pointer - 2], ends[pointer - 1])
    }
    if (designs[car]) {
      // Swept turbine blades, petal spokes, triangular bead locks and
      // split scimitars each have a different outline in motion.
      const rake = car === 8 ? 0.37 : car === 11 ? 0.46 : 0
      const spread = car === 9 ? 0.441 : car === 11 ? 0.381 : car === 8 ? 0.129 : 0.193
      const knuckle = spoke(0.428, rake * 0.52 - spread, 1.103)
      const lip = spoke(0.608, rake - spread * 0.43, 1.038)
      const root = spoke(0.149, -0.132)
      const center = spoke(0.148, 0.255)
      const end = spoke(0.606, rake + spread * 0.44)
      const split = car === 11 ? spoke(0.589, rake + spread) : spoke(0.403, rake * 0.51 + spread, 1.083)
      quad(root, knuckle, lip, center, accent, -5, field, 1, n)
      quad(center, lip, end, split, car === 9 ? trim[car] : alloy, -5, field, 1, n)
      if (car === 10 && detail)
        quad(spoke(0.58, 0.39, 1.136), spoke(0.67, 0.39, 1.136), spoke(0.67, 0.501, 1.136),
          spoke(0.58, 0.501, 1.136), alloy, -5, field, 1, n)
      continue
    }
    const lip = spoke(0.58, 0.08),
      hub = spoke(0.17, 0.01)
    quad(spoke(0.18, -0.27), spoke(0.56, -0.08, 0.99), lip, hub, steel, -5, field, 1, n)
    quad(
      hub,
      lip,
      spoke(0.59, 0.22, 0.98),
      spoke(0.18, 0.42),
      rally(car) ? accent : alloy,
      -5,
      field,
      1,
      n
    )
  }
}

// Both sides share one local profile. Only the suspension and the
// transformation from the chassis to view space change each frame.
function sideShell(car, detail) {
  const paintwork = paint[car], accent = trim[car]
  const rise = [0.02, -0.015, 0.08, 0.01, -0.104, 0.017, 0.136, -0.03][car]
  const profile = [
    [0, 0.41, 0.32, -0.6, -0.8],
    [rubber, 0.68, 0.28, 0.42, -1],
    [accent, 0.88, 0.34, 0.81, -0.68],
    [paintwork, 1, 0.56, 1, 0],
    [paintwork, 0.96, 0.8, 0.84, 0.44],
    [paintwork, 0.78, 0.95, 0.64, 0.83],
    [accent, 0.61, 1, 0.32, 1],
    [paintwork, 0.45, 1.02, 0, 1],
    [paintwork, 0.2, 1, -0.25, 1],
    [rubber, 0, 0.91, -0.74, 0.8],
    [inset, -0.1, 0.62, -1, 0.21],
  ]
  const steps = detail ? 14 : 4
  const path = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    const z = (car === 4 ? 3.05 : 2.65) * t - 1.085,
      k = t * t,
      nose = k * k
    const shoulder = 1.061 + rise + 0.118 * Math.sin(4 * t) - 0.33 * k
    const width = 0.92 + 0.19 * Math.sin(t * Math.PI * 1.41) - 0.39 * nose
    return {
      z, width, shoulder: shoulder - 0.06,
      edge: 0.09 + 0.26 * Math.sin(t * Math.PI),
      scale: car === 4 ? 1 - 0.43 * k : 1,
      normal: 2 * nose - 0.4 + 0.32 * t,
    }
  })
  return { profile, steps, path }
}

// The tub pinches in under the seat. Two sculpted pods rise over the
// rear axle and flow into separate front cowls, leaving the tyres free.
function coachwork(shell, loft, quad, billboard, body, axis, car, detail) {
  const paintwork = paint[car],
    accent = trim[car]
  const profile = [
    [0, 0.16, 0.86, 0.55, -1],
    [rubber, 0.21, 0.99, 0.62, -0.7],
    [inset, 0.43, 1, 0.62, 0],
    [paintwork, 0.85, 1, 0.62, 0.24],
    [rubber, 1.02, 0.8, 0.59, 0.68],
    [inset, 0.98, 0, 0.5, 1],
  ]
  for (const side of sides) {
    const panel = (x, y, z) => body(side * x, y, z)
    loft(quad, detail ? 9 : 4, profile, (corner, t, row) => {
      const y = row[1], x = row[2], n = row[3], h = row[4]
      const z = t * 2.66 - 1.04
      const k = t * t * t
      corner.p = panel(x * (1 - 0.48 * k), y * (1 - 0.54 * k) + 0.08, z)
      corner.n = axis(side * n * x, h, k * 0.7)
    })
    loft(quad, shell.steps, shell.profile, (corner, _, row, i) => {
      const section = shell.path[i]
      const x = (section.width + row[1] * section.edge) * section.scale
      corner.p = panel(x, 0.1 + row[2] * section.shoulder, section.z)
      corner.n = axis(side * row[3], row[4], section.normal)
    })
    // The formula car's open front wheels sit on exposed wishbones.
    if (car === 4) {
      quad(
        panel(0.89, 0.84, 0.367),
        panel(1.048, 0.772, 0.367),
        panel(1.309, 1.206, 0.461),
        panel(1.237, 1.218, 0.461),
        rubber,
        -5,
        field,
        1,
        axis(side, 0.2, -1)
      )
      if (detail) {
        const section = [
          [0, 0.512, 0, 0.7],
          [paintwork, 0.454, 0.84, 0.36],
          [paintwork, 0.381, 1, -0.21],
          [rubber, 0.346, 0.91, -0.76],
          [steel, 0.334, 0.818, -0.85],
          [inset, 0.317, 0, -1],
        ]
        const ring = rim(10)
        loft(quad, ring.length - 1, section, (corner, _, row, i) => {
          const z = row[1], r = row[2], n = row[3]
          const a = ring[i][0], b = ring[i][1]
          corner.p = panel(1.286 + 0.178 * a * r, 1.233 + 0.112 * b * r, z)
          corner.n = axis(side * a * r, b * r, n)
        })
      } else {
        quad(
          panel(1.118, 1.157, 0.37),
          panel(1.453, 1.157, 0.37),
          panel(1.438, 1.323, 0.4),
          panel(1.11, 1.323, 0.4),
          steel,
          -5,
          field,
          1,
          axis(side * 0.3, 0.46, -1)
        )
      }
      for (const height of [0.34, 0.588]) {
        const bar = (x, h, z) => panel(x, height + h, z)
        for (const z of [0.856, 1.66]) {
          const n = axis(side, 0.86, -0.46)
          quad(
            bar(0.42, 0, z - 0.052),
            bar(0.42, 0, z + 0.052),
            bar(1.16, 0, 1.45),
            bar(1.16, 0, 1.34),
            steel,
            -5,
            field,
            1,
            n
          )
          quad(
            bar(0.42, 0, z - 0.052),
            bar(1.16, 0, 1.34),
            bar(1.16, -0.059, 1.34),
            bar(0.42, -0.059, z - 0.052),
            inset,
            -5,
            field,
            1,
            axis(side, 0, -1)
          )
        }
      }
      const lip = [
        [0, 0.159, 1.44, -1, -0.24],
        [rubber, 0.154, 2.17, -0.5, 0.54],
        [inset, 0.196, 2.21, 0.37, 0.92],
        [paintwork, 0.298, 2, 0.91, 0.38],
        [rubber, 0.159, 1.44, 1, -0.62],
      ]
      loft(quad, detail ? 8 : 2, lip, (corner, t, row) => {
        const y = row[1], z = row[2], h = row[3], k = row[4]
        corner.p = panel(t * 1.165, y + 0.134 * t ** 6, z - 0.18 * t * t)
        corner.n = axis(side * t * 0.35, h, k)
      })
    }
    // The pearl speedster has a swept wheel spat. The rally car wears
    // a shorter flared guard with a gold rolled lip over the tread.
    if (car === 5 || car === 6) {
      const heavy = car === 6
      const guard = heavy ? trim[car] : 0xd7e1ed
      const spat = [
        [0, 0.916, -0.087, -0.97],
        [paintwork, 1.081, 0, -0.43],
        [guard, 1.263, 0.024, 0],
        [guard, 1.468, 0.016, 0.31],
        [accent, 1.549, -0.011, 0.67],
        [guard, 1.57, -0.056, 1],
        [inset, 1.461, -0.103, 0.57],
      ]
      const simple = [spat[0], spat[2], spat[4], spat[6]]
      loft(quad, detail ? 12 : 4, detail ? spat : simple, (corner, t, row) => {
        const x = row[1], h = row[2], n = row[3]
        const angle = (heavy ? 1.74 : 2.06) * (t - 0.5) + 0.21
        const taper = Math.sqrt(Math.max(0, Math.sin(Math.PI * t)))
        const radius = (heavy ? 0.797 : 0.689) + h * taper
        const width = 0.972 + (x - 0.972) * taper
        corner.p = panel(
          width,
          (heavy ? 0.618 : 0.546) + radius * Math.cos(angle) - 0.18 * (1 - taper),
          rearAxle + radius * Math.sin(angle)
        )
        corner.n = axis(
          side * n,
          Math.cos(angle) * (1 - Math.abs(n)) * taper,
          Math.sin(angle) - 0.55 * (1 - taper)
        )
      })
    }
    // The secondary turbines sit in line with the rear wheels, clear of
    // the driver's elbows even when leaning into a tight turn.
    if (car === 7) {
      const rotor = rim(detail ? 14 : 6)
      const tube = [
        [0, 0.45, 0.02, 0.75],
        [rubber, 0.33, 0.179, 0.51],
        [steel, 0.24, 0.191, 0.25],
        [paintwork, 0.16, 0.199, 0.2],
        [paintwork, -0.37, 0.196, -0.11],
        [steel, -0.446, 0.19, -0.34],
        [rubber, -0.481, 0.174, -0.55],
        [accent, -0.49, 0.137, -0.86],
        [inset, -0.459, 0.098, -0.96],
        [accent, -0.48, 0, -1],
      ]
      const slim = [tube[0], tube[3], tube[5], tube[7], tube[9]]
      loft(quad, rotor.length - 1, detail ? tube : slim, (corner, _, row, i) => {
        const z = row[1], r = row[2], n = row[3]
        const a = rotor[i][0], b = rotor[i][1]
        corner.p = panel(rearTrack + r * a, 1.264 + r * b - z * 0.108, z)
        corner.n = axis(side * a * r * 5, b * r * 5, n)
      })
      billboard(panel(rearTrack, 1.317, -0.507), 0.79, 0.69, field, accent, 0.81, -9)
    }
    if (detail && car !== 4) {
      // Slanted strakes feed the side intake.
      for (let j = 0; j < 4; j++) {
        const z = -0.096 + j * 0.089
        const n = axis(side, 0.23, 0.14)
        quad(
          panel(1.385, 0.52, z),
          panel(1.399, 0.51, z + 0.082),
          panel(1.296, 0.87, z + 0.2),
          panel(1.308, 0.89, z + 0.094),
          rubber,
          -5,
          field,
          1,
          n
        )
        quad(
          panel(1.39, 0.56, z),
          panel(1.404, 0.56, z + 0.032),
          panel(1.321, 0.865, z + 0.13),
          panel(1.308, 0.89, z + 0.094),
          j === 3 ? accent : rubber,
          -5,
          field,
          1,
          n
        )
      }
    }
  }
}

// A pivoting foil with rolled edges, two pylons and separate endplates.
// Its angle of attack increases under braking and relaxes at full boost.
function spoiler(grid, loft, quad, body, axis, car, brake, detail, hyper, far) {
  const hue = car === 3 ? trim[car] : paint[car]
  const inlay = car === 3 ? paint[car] : trim[car]
  const h = [1.33, 1.295, 1.36, 1.33, 1.458, 1.309, 1.39, 1.373][car]
  const sweep = [0.1, 0.43, 0.016, 0.296, -0.068, 0.224, 0.053, -0.165][car]
  const height = [0.12, 0.068, 0.16, 0.135, 0.103, 0.074, 0.13, 0.09][car]
  const span = [1.43, 1.48, 1.39, 1.46, 1.315, 1.53, 1.55, 1.381][car]
  const arc = [0.025, 0.169, 0.009, 0.112, -0.054, 0.093, 0.015, -0.028][car]
  const capHeight = [0.187, 0.252, 0.21, 0.174, 0.235, 0.179, 0.218, 0.24][car]
  const rake = [0.18, -0.46, 0.08, 0.14, -0.21, -0.16, 0.142, -0.31][car]
  const central = car === 0 || car === 4
  const profile = [
    [0, 0.11, -0.19, -1, -0.5],
    [rubber, 0.14, -0.16, -0.7, -0.72],
    [hue, 0.135, -0.08, -1, 0],
    [hue, 0.115, -0.03, -0.66, 0.7],
    [hue, 0.08, -0.008, -0.27, 1],
    [hue, -0.06, 0, 0.18, 1],
    [hue, -0.26, -0.048, 0.73, 0.68],
    [hue, -0.31, -0.09, 1, 0],
    [rubber, -0.22, -0.16, 0.18, -0.96],
    [rubber, 0.11, -0.19, -0.3, -0.91],
  ]
  const sections = far ? [profile[0], profile[3], profile[6], profile[9]] : profile
  for (const side of sides) {
    const n = axis(0, 0.46, -1)
    const mount = (x, y, z) => body(side * x, y, z)
    quad(
      mount(0.54, 0.98, -1.151),
      mount(0.74, 0.98, -1.151),
      mount(0.7, h, -1.116),
      mount(0.55, h, -1.116),
      rubber,
      -5,
      field,
      1,
      n
    )
    quad(
      mount(0.74, 0.98, -1.151),
      mount(0.74, 1.09, -0.89),
      mount(0.7, h, -0.948),
      mount(0.7, h, -1.116),
      steel,
      -5,
      field,
      1,
      axis(side, 0.04, 0)
    )
    const foil = (x, y, z, cap = 0) =>
      body(
        side * x,
        h +
          height +
          y +
          0.7 * brake * z +
          arc * x * x +
          cap * (rally(car) ? 0.022 : 0.074),
        -1.16 - z + sweep * x * x * 0.5
      )
    const bars = far ? [0, span] : detail
      ? [0, 0.18, 0.3, 0.58, 0.92, span - 0.15, span - 0.04, span]
      : [0, 0.18, 0.71, span - 0.15, span - 0.04, span]
    // Sweep across the wing so adjacent strips share their boundary.
    grid(
      sections.length - 1,
      bars.length - 1,
      (corner, i, j) => {
        const z = sections[i][1], y = sections[i][2], u = sections[i][3], v = sections[i][4]
        const x = bars[j]
        corner.p = foil(x, y, z)
        corner.n = axis(side * sweep * x, v, u - 0.7 * brake * v)
      },
      (a, b, c, d, i, j) => {
        const accent = central ? j === 1 : car < 4 && j === bars.length - 2
        const color = sections[i][0]
        const tint = !far && accent && color === hue ? inlay : color
        quad(a.p, d.p, c.p, b.p, tint, -5, field, 1, a.n, d.n, c.n, b.n)
      }
    )
    const ring = rim(far ? 4 : detail ? 14 : 8)
    // Powered end plates fold into the wing at low speed. Their sweep
    // and rake are different for every chassis, as are the light pipes.
    if (hyper) {
      const { billboard, deploy, hue: lamp } = hyper
      const out = [0.385, 0.32, 0.27, 0.42, 0.535, 0.35, 0.285, 0.459][car]
      const run = [0.49, 0.74, 0.36, 0.62, 0.38, 0.36, 0.455, 0.717][car]
      const lift = [0.45, 0.54, 0.47, 0.59, 0.5, 0.386, 0.597, 0.673][car]
      const blade = (t, y, z) => {
        const x = span + t * out * (0.37 + 0.63 * deploy)
        const rise = t * t * (0.06 + deploy * lift)
        const depth = run * (0.38 + 0.62 * deploy) * t
        return foil(x, rise + y * (1 - 0.5 * t) - 0.11, depth + z * (1 - 0.83 * t) - 0.067)
      }
      const section = [
        [0, -0.128, -0.34, -0.76, 0.4],
        [rubber, -0.133, 0.23, -0.86, -0.3],
        [rubber, -0.079, 0.31, -0.42, -0.93],
        [lamp, 0.038, 0.304, 0.22, -1],
        [rubber, 0.119, 0.244, 0.57, -0.84],
        [hue, 0.166, 0.09, 1, -0.14],
        [hue, 0.125, -0.21, 0.72, 0.72],
        [rubber, -0.128, -0.34, -0.76, 0.4],
      ]
      const cut = far ? [section[0], section[3], section[5], section[7]] : section
      loft(quad, far ? 1 : detail ? 10 : 4, cut, (corner, t, row) => {
        const y = row[1], z = row[2], h = row[3], n = row[4]
        corner.p = blade(t, y, z)
        corner.n = axis(side * (-t * h * deploy + n * 0.32), h, n)
      })
      const tip = blade(0.94, 0.014, 0.301)
      billboard(tip, 0.96, 0.65, field, lamp, 0.65 + deploy * 0.34, -9)
      billboard(tip, 0.23, 0.092, field, white, 0.8, -4)
      if (deploy > 0.42) {
        const strength = (deploy - 0.42) / 0.58
        const end = blade(1, 0.007, 0.31)
        const f = (x, h, z) => [end[0] + side * x, end[1] + h, end[2] - z]
        const dist = 1.09 + 2.47 * strength
        quad(
          f(-0.046, 0, 0),
          f(0.046, 0, 0),
          f(0.41, -0.23, dist),
          f(0.08, -0.23, dist),
          lamp,
          -4,
          [0, 0.37, 1, 1],
          strength * 0.47
        )
      }
    }
    const endHue = car === 5 || car === 6 ? inlay : hue
    const cap = [
      [0, -0.03, 0, -1],
      [rubber, -0.052, 0.89, -0.7],
      [endHue, -0.036, 1, -0.16],
      [endHue, 0.045, 1, 0.23],
      [endHue, 0.087, 0.8, 0.7],
      [endHue, 0.114, 0, 1],
    ]
    loft(
      quad,
      ring.length - 1,
      detail ? cap : [cap[0], cap[2], cap[5]],
      (corner, _, row, i) => {
        const offset = row[1], r = row[2], n = row[3]
        const a = ring[i][0], b = ring[i][1]
        const z = -0.066 + 0.35 * a * r
        corner.p = foil(span + offset, -0.14 + capHeight * b * r + rake * z, z, (a + 1) * 0.5 * r)
        corner.n = axis(side * n, b * r * (1 - Math.abs(n)), -a * r * (1 - Math.abs(n)))
      }
    )
  }
}
const lights = [0xff391b, 0x00eaff, 0xffc421, 0xdf4bff, 0xff8d0e, 0x2afff5, 0xffca31, 0xc1ff1a, 0x4affbb, 0xffdc36, 0x4b95ff, 0xcd71ff]
const exhaustX = [0.237, 0.287, 0.206, 0.248, 0.249, 0.219, 0.229, 0.22, 0.251, 0.208, 0.233, 0.237]
const exhaustY = [0.456, 0.513, 0.466, 0.446, 0.418, 0.432, 0.443, 0.449, 0.481, 0.417, 0.452, 0.431]
const combustion = [0xff5c21, 0x14faff, 0xff822b, 0xe84aff, 0xff6816, 0x02d1f9, 0xff6c13, 0xc0ff16, 0x3bffea, 0xffce49, 0xff7527, 0x8d83ff]
function engine(normals, loft, quad, billboard, body, axis, p, t, detail, power) {
  const { car, boost, charge } = p
  const hue = power === 2 ? lights[car] : combustion[car]
  const lit = power || car === 1 || car === 3 || car === 7 || car === 8 || car === 11 || charge > 0.36 || boost
  const ring = rim(rally(car) ? 6 : detail ? 18 : 11)
  const oval = car === 1 || car === 4 || car === 8 ? .72 : 1
  const steelTube = [
    [0, -1.29, 0.92, 0, 1],
    [steel, -1.474, 1, 0.15, 0.95],
    [rubber, -1.508, 1.01, 0.23, 0.88],
    [steel, -1.558, 0.99, 0.37, 0.76],
    [alloy, -1.582, 0.93, 0.96, 0.35],
    [steel, -1.586, 0.81, 0.96, -0.21],
    [lit ? hue : rubber, -1.57, 0.735, 0.85, -0.57],
    [rubber, -1.542, 0.695, 0.52, -0.8],
    [inset, -1.51, 0.53, 0.9, -0.1],
    [lit ? hue : inset, -1.483, 0, 1, 0],
  ]
  for (const s of sides) {
    const x = s * exhaustX[car],
      y = exhaustY[car],
      radius = exhaustX[car] * 0.95
    // The outlets are parallel, with identical normals at every step.
    let cursor = 0
    loft(
      quad,
      ring.length - 1,
      detail
        ? steelTube
        : [steelTube[0], steelTube[3], steelTube[4], steelTube[6], steelTube[8], steelTube[9]],
      (corner, _, row, i) => {
        const z = row[1], r = row[2], n = row[3], d = row[4]
        const a = ring[i][0], b = ring[i][1]
        corner.p = body(x + a * r * radius, y + b * r * radius * oval, z - 0.015 * b)
        if (s === sides[0]) normals[cursor] = axis(a * d, b * d + 0.1, -n)
        corner.n = normals[cursor++]
      }
    )
    const heat = boost ? 0 : lit ? 0.51 : 0.03 + 0.42 * charge + 0.06 * Math.min(1, p.v / 33)
    if (power) {
      // Counter-rotating turbine blades with a glowing core.
      const count = detail ? 11 : 6
      const normal = axis(0.34 * s, 0.32, -1)
      const tip = (i, u, tangent) => {
        const a = s * ((i * twoPi) / count + t * 0.044 + p.d * 0.37 + tangent)
        return body(x + Math.cos(a) * u * radius, y + Math.sin(a) * u * radius * oval, -1.554 + 0.029 * u)
      }
      for (let i = 0; i < count; i++) {
        quad(
          tip(i, 0.21, 0),
          tip(i, 0.601, 0.32),
          tip(i, 0.601, 0.51),
          tip(i, 0.21, 0.23),
          steel,
          -5,
          field,
          1,
          normal
        )
      }
    }
    const pulse = 0.06 * Math.sin(t * 0.46 + s + p.id)
    billboard(body(x, y, -1.657), 0.84, 0.82, field, hue, heat + pulse, -9)
    if (lit) billboard(body(x, y, -1.63), 0.195, 0.19, field, white, 0.49 + pulse, -4)
  }
}

// Three overlapping vanes unfold from each wheel fairing. The leading
// edges bank with the sprung chassis and sweep back with speed.
function glider(loft, quad, billboard, body, axis, p, deploy, t, far) {
  const primary = paint[p.car]
  for (const side of sides) {
    for (let j = 0; j < 3; j++) {
      const wing = (s, u, h = 0) => {
        const span = (2.37 - j * 0.45) * s
        const sweep = 0.55 + span * 0.39 + j * 0.53
        const chord = (1 - 0.61 * s * s) * u * 0.69
        return body(
          side * (1.12 + span * deploy),
          0.88 +
            span * 0.14 +
            0.35 * (1 - deploy) * s +
            0.12 * s ** 4 +
            h +
            0.083 * Math.sin(u * Math.PI) -
            j * 0.09,
          1.24 - sweep - chord - (1 - deploy) * span * 0.28
        )
      }
      if (far) {
        distantFoil(quad, wing, axis, side, j === 1 ? trim[p.car] : primary)
        continue
      }
      const skin = [
        [0, 0],
        [primary, 0.08],
        [j === 1 ? trim[p.car] : primary, 0.69],
        [white, 0.79],
        [primary, 0.92],
        [0xffb424, 0.98],
        [0xfff5ca, 1],
      ]
      loft(quad, 5, skin, (corner, u, row) => {
        corner.p = wing(row[1], u)
        corner.n = axis(-0.22 * side, 1, 0.47 - u)
      })
      for (let k = 0; k < 6; k++) {
        const a = skin[k][1],
          b = skin[k + 1][1]
        quad(
          wing(a, 1),
          wing(b, 1),
          wing(b, 1, -0.082),
          wing(a, 1, -0.082),
          k < 4 ? steel : white,
          -5,
          field,
          1,
          axis(-side * 0.21, 0.22, -1)
        )
      }
      const tip = wing(0.98, 0.4, 0.09)
      billboard(tip, 0.38, 0.34, field, white, 0.9, -4)
      billboard(tip, 1.39, 1.39, field, 0x48fcff, 0.9, -9)
      const k = mod(t * 0.034 + j * 0.28, 1)
      const tail = (v, h) =>
        body(
          side * (1.12 + (2.37 - j * 0.45) * deploy + v),
          1.4 - j * 0.27 + h,
          -0.52 - j * 0.27 - k * 3.7
        )
      billboard(tail(0, 0.08), 0.11, 0.23, field, k > 0.4 ? 0xffd316 : white, 1 - k, -4)
    }
  }
}

// The front and rear wheels fold in opposite directions, behind the
// side hatch. Its hinge follows the suspension once it leaves the road.
function tuck(body, axis, side, front, k) {
  const roll = side * (front ? -1 : 1) * k * 1.51
  const c = Math.cos(roll),
    s = Math.sin(roll)
  const x = side * (front ? frontTrack : rearTrack)
  const span = 1 - 0.51 * k
  return [
    (u, v, w) =>
      body(
        x * (1 - 0.63 * k) + span * ((u - x) * c - (v - 0.53) * s),
        0.53 + span * ((u - x) * s + (v - 0.53) * c),
        w
      ),
    (u, v, w) => axis(u * c - v * s, u * s + v * c, w),
  ]
}

// One fairing encloses the turbine in air and the slower ducted propeller
// in water. Mirroring its local frame cancels the reaction torque.
function pump(loft, quad, billboard, body, axis, p, k, t, side, detail, flying, pitch, far) {
  const { car, boost } = p
  const light = lights[car],
    base = paint[car]
  const width = (rally(car) ? 0.59 : car === 4 ? 0.45 : 0.53) * k
  const center = 0.75 + k * (flying ? 0.71 : 0.81)
  const y = flying ? 0.606 : 0.55
  const length = 0.63 + k * (flying ? 0.37 : 0.465)
  const stage = (x, h, z) => body(side * (center + x * width), y + h * width, z * length)
  if (!flying) flipper(loft, quad, billboard, stage, axis, p, k, t, side, detail, pitch, far)
  if (far) {
    // The leading edge closes the duct. Its glowing outlet is a light,
    // while the housing keeps its depth when seen broadside.
    const a = stage(-1, -.94, -1.46), b = stage(.92, -.94, -1.46)
    const c = stage(.92, 1, -1.46), d = stage(-1, 1, -1.46)
    const e = stage(-.23, -.68, 1.75), f = stage(-.23, .69, 1.75)
    quad(a, b, c, d, trim[car], -5, field, 1, axis(0, 0, -1))
    quad(d, c, f, f, base, -5, field, 1, axis(0, 1, .18))
    quad(a, e, b, b, base, -5, field, 1, axis(0, -1, .18))
    quad(b, e, f, c, base, -5, field, 1, axis(side, 0, .1))
    quad(a, d, f, e, base, -5, field, 1, axis(-side, 0, 0))
    billboard(stage(0, 0, -1.52), width, width, field, light, k * .85, -4)
    return
  }
  const circle = rim(detail ? 20 : 10)
  const nozzle = flying ? 0.83 : 0.815
  const fin = [
    [0, 1.91, 0, 0.87],
    [trim[car], 1.71, 0.49, 0.58],
    [base, 1.55, 0.67, 0.41],
    [base, 0.91, 0.89, 0.34],
    [trim[car], 0.76, 0.919, 0.16],
    [base, -0.37, 1.11, 0.013],
    [base, -0.91, 1.1, -0.11],
    [trim[car], -1.036, 1.07, -0.21],
    [base, -1.32, 1, -0.24],
    [rubber, -1.41, 0.99, -0.39],
    [steel, -1.467, nozzle + 0.152, -0.55],
    [alloy, -1.512, nozzle + 0.103, -0.84],
    [rubber, -1.542, nozzle + 0.041, -1],
    [light, -1.518, nozzle + 0.005, -0.94],
    [steel, -1.485, nozzle - 0.037, -0.79],
    [inset, -1.448, nozzle - 0.07, -0.82],
    [light, -1.436, 0, -1],
  ]
  const shell = detail
    ? fin
    : [fin[0], fin[1], fin[3], fin[5], fin[7], fin[8], fin[11], fin[13], fin[15], fin[16]]
  loft(quad, circle.length - 1, shell, (corner, _, row, i) => {
    const z = row[1], r = row[2], n = row[3]
    const u = circle[i][0], v = circle[i][1]
    const nose = Math.max(0, z * 0.52)
    corner.p = stage(r * u - 0.34 * nose * nose, r * v, z)
    corner.n = axis(side * u, v, n)
  })
  // A pair of lacquered strakes tie the outboard jets to the tub.
  for (const q of [-0.54, 0.42]) {
    const bar = (x, z, h = 0) => stage(x, 0.36 + 0.19 * x + h, z + q - 0.07 * x)
    quad(
      bar(-1.6, 0),
      bar(0.15, 0),
      bar(0.15, 0.23),
      bar(-1.6, 0.23),
      trim[car],
      -5,
      field,
      1,
      axis(-side * 0.17, 1, 0)
    )
    quad(
      bar(-1.6, 0, -0.22),
      bar(0.15, 0, -0.22),
      bar(0.15, 0),
      bar(-1.6, 0),
      steel,
      -5,
      field,
      1,
      axis(0, 0.04, -1)
    )
  }
  const r = nozzle - 0.081
  const count = flying ? (detail ? 13 : 6) : 5
  const spin = t * 0.039 + p.d * (flying ? 0.263 : 0.121)
  const fan = (rad, a, offset = 0) =>
    stage(rad * r * Math.cos(a), rad * r * Math.sin(a), -1.487 + rad * 0.013 + offset)
  for (let i = 0; i < count; i++) {
    const a = spin + (i * twoPi) / count
    const normal = axis(side * Math.cos(a), Math.sin(a), -0.49)
    if (flying) {
      quad(fan(0.12, a), fan(0.99, a + 0.46), fan(0.98, a + 0.68), fan(0.12, a + 0.37),
        steel, -5, field, 1, normal)
    } else {
      // Cups twist toward the inlet and sweep back at the outer radius.
      const edge = fan(0.69, a + 0.08, -0.032)
      const back = fan(0.71, a + 0.91, 0.008)
      quad(fan(0.16, a), edge, back, fan(0.17, a + 0.53), steel, -5, field, 1, normal)
      quad(edge, fan(0.943, a + 0.36), fan(0.912, a + 1.03), back,
        alloy, -5, field, 1, axis(side * Math.sin(a), -Math.cos(a), -1))
    }
  }
  if (detail) {
    const cap = [
      [0, -1.486, 0.32, 0.21],
      [steel, -1.517, 0.32, 0.32],
      [light, -1.538, 0.25, 0.63],
      [rubber, -1.55, 0.22, 0.76],
      [steel, -1.63, 0, 0.99],
    ]
    const capRim = rim(12)
    loft(quad, 12, cap, (corner, _, row, i) => {
      const z = row[1], h = row[2], n = row[3]
      const x = capRim[i][0], y = capRim[i][1]
      corner.p = stage(x * h * r, y * h * r, z)
      corner.n = axis(side * x, y, -n)
    })
  }
  const rotor = stage(0, 0, -1.652)
  const heat = (boost ? 0.82 : 0.32) + 0.12 * Math.sin(t * 0.25 + car)
  billboard(rotor, width * 1.82, width * 1.82, field, light, k * heat, -9)
  billboard(rotor, width * 0.25, width * 0.25, field, white, k * 0.94, -4)
  if (!flying) return cavitation(quad, billboard, axis, rotor, width, p, k, t, side, detail)
  if (k > 0.2 && !p.rescue) {
    const dist = (boost ? 3.5 : 1.86) * k
    const jet = (x, u) => body(side * (center + width * x), y + u * 0.27, -1.54 * length - dist * u)
    quad(jet(-0.94, 0), jet(0.94, 0), jet(0.38, 1), jet(-0.38, 1), light, -19, field, 0.61 * k)
    quad(jet(-0.32, 0), jet(0.32, 0), jet(0.07, 0.82), jet(-0.07, 0.82), white, -19, field, 0.77 * k)
  }
}

// A solid foil with a sharp tip. Both transformations use the same
// moving leading and trailing edges as their fully tessellated versions.
function distantFoil(quad, point, axis, side, color, trim = 0) {
  const a = point(0, 0), b = point(0, 1, .08), c = point(0, 1, -.08)
  const d = point(1, 0), e = point(1, 1)
  // Split across the high diagonal on top and the low one below so
  // the skins cannot intersect as steering twists the tip.
  const up = trim < 0 ? -1 : 1
  quad(a, up > 0 ? b : c, e, d, color, -5, field, 1, axis(0, up, 0))
  quad(up > 0 ? c : b, a, d, e, color, -5, field, 1, axis(0, -up, 0))
  quad(b, c, e, e, steel, -5, field, 1, axis(0, 0, -1))
  quad(a, c, b, b, color, -5, field, 1, axis(-side, 0, 0))
}

// The folding outer panel carries a moving flap and two vapour filaments.
// Long gull wings, swept deltas and shorter rally vanes work from one loft.
function aerofoil(loft, quad, billboard, body, axis, p, k, t, side, detail, far, pitch) {
  const { car } = p
  const span = [2.95, 3.03, 2.64, 3.14, 2.87, 3.06, 2.73, 3.21, 3.28, 2.81, 2.56, 3.17][car]
  const sweep = [0.94, 1.63, 0.72, 1.13, 1.61, 0.69, 0.92, 1.55, 1.07, 0.81, 0.63, 1.87][car]
  const dihedral = [0.42, 0.61, 0.27, 0.69, 0.21, 0.39, 0.32, 0.79, 0.34, 0.83, 0.23, 0.57][car]
  const trimAngle = -pitch * 1.18 - side * p.steer * 0.174 + 0.018 * (p.altitude || 0)
  const charged = p.stream >= streamGoal
  const jetColor = charged ? 0xffc516 : lights[car]
  const flex = 0.066 * Math.sin(t * 0.128 + p.id + side * 0.84)
  const point = (u, z, h = 0) => {
    const tau = u * u
    const chord = 1.84 - 1.38 * tau
    const tip = tau * tau * tau
    const x = 1.03 + span * 0.6 * k * u + span * 0.4 * k * k * (u - 0.166 * tip)
    const y = 0.97 + k * ((dihedral + flex) * tau - 0.31 * u + 0.41 * tip) + h + (1 - k) * u * 0.69
    return body(side * x, y + z * trimAngle * k * u, 0.99 - sweep * u * k - chord * z - 0.38 * tip * k)
  }
  if (far) {
    distantFoil(quad, point, axis, side, paint[car], trimAngle)
    billboard(point(1, 0.6), 1.37, 1.37, field, lights[car], 0.71 * k, -9)
    return
  }
  const livery = [
    [0, 0],
    [paint[car], 0.12],
    [paint[car], 0.49],
    [paint[car], 0.56],
    [paint[car], 0.72],
    [trim[car], 0.82],
    [paint[car], 0.93],
    [lights[car], 0.976],
    [alloy, 1],
  ]
  const profile = [
    [0, 0, 0, 1],
    [0.13, 0.086, 0.87, 0.43],
    [0.51, 0.084, 1, 0],
    [0.78, 0.061, 0.92, -0.26],
    [1, 0.024, 0.6, -0.7],
  ]
  const wing = detail ? livery : [livery[0], livery[2], livery[4], livery[6], livery[8]]
  const edge = detail ? profile : [profile[0], profile[2], profile[4]]
  loft(quad, edge.length - 1, wing, (corner, _, row, j) => {
    const u = row[1]
    const z = edge[j][0], h = edge[j][1], v = edge[j][2], n = edge[j][3]
    corner.p = point(u, z, h)
    corner.n = axis(-side * (dihedral * u + 1.62 * u ** 7) * k, v, n)
  })
  for (let j = 1; j < wing.length; j++) {
    const a = wing[j - 1][1],
      b = wing[j][1]
    quad(
      point(a, 1, 0.024),
      point(b, 1, 0.024),
      point(b, 1, -0.074),
      point(a, 1, -0.074),
      b > 0.93 ? white : steel,
      -5,
      field,
      1,
      axis(side * 0.29, 0.21, -1)
    )
    quad(
      point(a, 1, -0.074),
      point(b, 1, -0.074),
      point(b, 0),
      point(a, 0),
      rubber,
      -5,
      field,
      1,
      axis(side * 0.27, -1, -0.11)
    )
  }
  // Separate elevators pivot along their leading hinges. The reflex of
  // the inner panel changes with steering and brake pressure.
  const flap = (u, f, h = 0.013) => point(u, 1 + f * 0.26, -f * 0.41 * trimAngle * k + h)
  const sections = detail ? 6 : 3
  for (let i = 0; i < sections; i++) {
    const a = 0.23 + (0.54 * i) / sections,
      b = 0.23 + (0.54 * (i + 1)) / sections
    // Bring the two sides of an ear together as it passes through profile.
  const hinge = i === sections - 1
    if ((i + 0.5) * streamGoal <= p.stream * sections) {
      const cell = (u, f) => flap(u, f, 0.026)
      quad(
        cell(a + 0.014, 0.25),
        cell(b - 0.014, 0.25),
        cell(b - 0.014, 0.73),
        cell(a + 0.014, 0.73),
        0xffde26,
        -1
      )
      billboard(cell((a + b) / 2, 0.49), 0.68, 0.43, field, 0xffad20, 0.87, -9)
    }
    quad(
      flap(a, 0),
      flap(b, 0),
      flap(b, 1),
      flap(a, 1),
      hinge ? trim[car] : paint[car],
      -5,
      field,
      1,
      axis(-side * 0.32, 1, -0.21 - trimAngle)
    )
    quad(
      flap(a, 1),
      flap(b, 1),
      flap(b, 1, -0.047),
      flap(a, 1, -0.047),
      hinge ? alloy : rubber,
      -5,
      field,
      1,
      axis(-side * 0.29, 0.15, -1)
    )
  }
  const lamp = point(0.974, 0.63, 0.079)
  const active = k * (p.boost ? 0.97 : 0.77)
  billboard(lamp, charged ? 1.89 : 1.21, charged ? 1.89 : 1.21, field, jetColor, active, -9)
  billboard(lamp, 0.243, 0.176, field, white, active, -4)
  if (p.rescue || k < 0.36 || p.v < 12) return
  for (let i = 0; i < (detail ? 2 : 1); i++) {
    const origin = point(i ? 0.81 : 0.974, 1)
    const half = i ? 0.067 : 0.107
    const tail = (u, edge) => {
      const x = edge * half
      const gust = 0.09 * Math.sin(p.id + u * 7.26 + 0.194 * t)
      return [
        origin[0] + (side * 0.34 + gust - p.lateral * 0.39) * u + side * x,
        origin[1] + u * (0.12 + gust - pitch * (i ? 3.6 : 5.66)) + x * 0.19,
        origin[2] - (i ? 3.6 : 5.66) * u,
      ]
    }
    plume(quad, tail, detail ? 6 : 2, i ? jetColor : white, active)
  }
}

// Share the projected vertices of adjacent jet and contrail sections.
function plume(quad, edge, n, col, alpha) {
  let a = edge(0, -1),
    b = edge(0, 1)
  for (let j = 1; j <= n; j++) {
    const c = edge(j / n, 1),
      d = edge(j / n, -1)
    quad(a, b, c, d, col, -19, [0, (j - 1) / n, 1, j / n], alpha)
    a = d
    b = c
  }
}

// The root stays on the duct. The smaller rally vanes have a quicker,
// stiffer tip, while the long tips flex progressively into a turn.
function flipper(loft, quad, billboard, stage, axis, p, k, t, side, detail, pitch, far) {
  const { car } = p
  const span = [3.13, 3.68, 2.61, 3.39, 3.99, 3.34, 2.53, 3.86, 3.49, 3.04, 2.48, 4.13][car]
  const trimAngle = -0.12 * side * p.steer - 1.7 * pitch + 0.042 * (p.altitude || 0)
  const wave = Math.sin(t * 0.071 + 0.024 * p.d + p.id)
  const flex = (rally(car) ? 0.14 : 0.26) * wave
  const foil = (u, edge, h = 0) => {
    const tip = u * u
    const chord = (1 - tip * 0.96) * 2.03
    const sweep = 1.03 - u * (0.78 + 0.21 * k) - tip * (0.74 + k * 0.49)
    const x = 0.69 + span * u * (0.26 + k * 0.74)
    const y = 0.48 - 0.67 * u + (0.86 + flex) * tip + 0.51 * tip * tip
    return stage(x, y + h + trimAngle * u * (edge + 0.41), sweep - chord * edge)
  }
  const lamp = foil(0.963, 0.56, 0.08)
  billboard(lamp, 1.33, 1.33, field, lights[car], k * 0.99, -9)
  billboard(lamp, 0.143, 0.094, field, white, k, -4)
  if (far) return distantFoil(quad, foil, axis, side, paint[car], trimAngle)
  const stripes = [
    [0, 0],
    [paint[car], 0.23],
    [paint[car], 0.43],
    [paint[car], 0.57],
    [trim[car], 0.66],
    [paint[car], 0.81],
    [paint[car], 0.91],
    [lights[car], 0.965],
    [alloy, 1],
  ]
  const fin = detail ? stripes : [stripes[0], stripes[2], stripes[4], stripes[6], stripes[8]]
  const section = [
    [0, 0, 1],
    [0.17, 0.148, 0.32],
    [0.46, 0.127, -0.07],
    [1, 0.021, -0.61],
    [1, -0.081, -0.68],
    [0.31, -0.148, 0.054],
    [0, 0, 1],
  ]
  const cut = detail ? section : [section[0], section[1], section[3], section[5], section[6]]
  loft(quad, cut.length - 1, fin, (corner, _, row, j) => {
    const u = row[1]
    const edge = cut[j][0], h = cut[j][1], n = cut[j][2]
    const v = j < cut.length / 2 ? 1 : -1
    corner.p = foil(u, edge, h * (1 - u * 0.7))
    corner.n = axis(side * v * (0.18 - u ** 3), v * (1 - n * n), n)
  })
  // A small dorsal rudder is driven in opposition to the steering rack.
  const rail = [
    [0, 0],
    [paint[car], 0.54],
    [trim[car], 0.73],
    [paint[car], 0.92],
    [alloy, 1],
  ]
  const blade = rim(detail ? 8 : 4)
  loft(quad, blade.length - 1, rail, (corner, _, row, j) => {
    const u = row[1]
    const nx = blade[j][0], nz = blade[j][1]
    const x = 0.57 + 0.69 * u + nx * (0.17 - 0.15 * u) + side * p.steer * 0.24 * u * nz
    const z = 0.06 - u * 1.12 + nz * (0.77 - 0.61 * u)
    corner.p = stage(x, 0.61 + 1.44 * u - u * nz * 0.14, z)
    corner.n = axis(nx * side, 0.21 + 0.23 * u, nz)
  })
  if (detail) {
    for (let i = 0; i < 4; i++) {
      const a = 0.17 + i * 0.075, b = a + 0.044
      quad(foil(a, 0.68, 0.111), foil(b, 0.68, 0.111), foil(b + 0.09, 0.76, 0.093),
        foil(a + 0.09, 0.76, 0.093), i === 3 || p.boost ? lights[car] : steel, -1)
    }
  }
}

// Pressure falls toward the surface and increases the apparent size of
// the bubbles. They leave the hub along its axis before buoyancy wins.
function cavitation(quad, billboard, axis, rotor, width, p, k, t, side, detail) {
  if (p.jump || p.rescue || !p.v) return
  const speed = k * clamp(p.v / 49, 0, 1)
  const thrust = speed * (p.boost ? 1 : 0.74)
  const length = 2.69 + thrust * 2.87
  const [ax, ay, az] = axis(0, 0, -1)
  const [rx, ry, rz] = axis(1, 0, 0)
  const path = (u, dx, dy = 0) => [
    rotor[0] + u * (length * ax - u * p.lateral * 0.61) + dx * rx,
    rotor[1] + u * (length * ay + 0.87 * u) + dx * ry + dy,
    rotor[2] + u * length * az + dx * rz,
  ]
  plume(quad, (u, v) => path(u, v * (width * 0.67 + u * 0.38)), detail ? 5 : 2,
    p.boost ? 0xb9ffff : 0x5fdbff, 0.68 * thrust)
  const pressure = 1 + (p.altitude || 0) * 0.068
  for (let j = 0; j < (detail ? 16 : 6); j++) {
    const seed = j * 2.399 + side * 1.15 + p.id
    const r = 0.5 + 0.5 * Math.sin(seed * 3.73)
    const u = mod((t / hz) * (2.37 + r) + j * 0.618 + side * 0.119, 1)
    const a = seed + u * (3.31 - r * 1.7)
    const radius = (r + 0.62) * (width * 0.34 + u * 0.42)
    const pos = path(u, side * radius * Math.cos(a), radius * Math.sin(a) + u * u * r)
    const size = pressure * (0.081 + 0.201 * r) * (0.61 + 0.71 * u)
    billboard(pos, size, size * (1 + 0.11 * Math.sin(a)), field, 0x83ebff,
      speed * smooth(u * 8) * (1 - u * u), -66)
  }
}

// A pressurised dome unfolds from the shoulder rail. Radial coordinates
// follow the shell, so the reflection stays on the curvature when banking.
function canopy(quad, body, k, detail, t) {
  const count = detail ? 24 : 10, rows = detail ? 10 : 5
  const circle = rim(count)
  const height = 2.804 * k
  const shell = (x, y, z) => body(x * 1.579, 0.956 + height * (y + 0.52) / 1.52, z * 1.36 - 0.112)
  let last, radius, v
  for (let j = 0; j <= rows; j++) {
    const a = -0.548 + 2.119 * j / rows
    const y = Math.sin(a), r = Math.cos(a)
    const row = []
    for (let i = 0; i <= count; i++) {
      const x = circle[i][0], z = circle[i][1]
      const point = shell(x * r, y, z * r)
      row.push(point)
      if (!i || !j) continue
      const prev = circle[i - 1][0]
      const uv = [0.5 + 0.49 * prev * radius, v, 0.5 + 0.49 * x * radius, 0.5 - 0.49 * y,
        0.5 + 0.49 * prev * r, 0.5 + 0.49 * x * r]
      quad(last[i - 1], last[i], point, row[i - 1], 0x98faff, -8, uv, 0.61 * k)
    }
    last = row
    radius = r
    v = 0.5 - 0.49 * y
  }
  for (const side of sides) {
    const arc = (u, edge) => {
      const b = 0.235 + u * 0.974
      const a = 0.39 + 0.61 * u + 0.029 * Math.sin(t * 0.041) + edge * (0.023 + 0.052 * Math.sin(3.14 * u))
      return shell(side * Math.cos(b) * Math.cos(a), Math.sin(b), -Math.cos(b) * Math.sin(a))
    }
    for (let i = 0; i < 6; i++) {
      const u = i / 6, v = (i + 1) / 6
      quad(arc(u, -1), arc(u, 1), arc(v, 1), arc(v, -1), white, -1, field,
        k * (side > 0 ? 0.624 : 0.274) * Math.sin((u + v) * 1.57))
    }
  }
}

// Blend a sphere with a rounded box to clear the wheels and spoiler.
// Sweep the centre back with the wings and lift it with the ski mounts.
function shield(grid, quad, body, axis, q, grade, span, ski, sweep, steps) {
  const height = 2.62, width = height + span, depth = 2.92 + .65 * ski
  const bank = q.axes ? 0 : q.slope * q.c - grade * q.s
  const slope = q.axes ? 0 : q.slope * q.s + grade * q.c
  const circle = rim(steps)
  // Negative V distinguishes the shield from the cockpit glass. U is
  // signed incidence and crosses zero at the rim from every bearing.
  const uv = [0, -1, 0, -1, 0, 0]
  grid(steps, steps / 2, (corner, i, j) => {
    const [h, r] = circle[j], [u, v] = circle[i]
    const x = r * u, z = r * v
    const X = x * x, H = h * h, Z = z * z
    const k = Math.sqrt(Math.sqrt(2 / (1 + X * X + H * H + Z * Z)))
    const [a, b, c] = corner.p = body(width * x * k, 1.52 + .12 * ski + height * h * k, depth * z * k - .3 * sweep)
    // Transform the surface gradient through the banked road frame.
    const normal = corner.n = axis(x * (1 + X) / width, h * (1 + H) / height, z * (1 + Z) / depth)
    normal[0] += bank * normal[1]
    normal[2] -= slope * normal[1]
    const [l, m, n] = normal
    corner.u = (l * a + m * b + n * c) /
      Math.sqrt((l * l + m * m + n * n) * (a * a + b * b + c * c) + 1e-8)
  }, (a, b, c, d) => {
    if (Math.min(a.u, b.u, c.u, d.u) > 0) return
    uv[0] = a.u
    uv[2] = b.u
    uv[4] = d.u
    uv[5] = c.u
    quad(a.p, b.p, c.p, d.p, 0x76ffff, -8, uv, .86, a.n, b.n, c.n, d.n)
  })
}

export function rescueVisibility(p) {
  if (!p.rescue) return 1
  return smooth((p.rescue - reformTick - 7) / 21) + smooth((reformTick - p.rescue - 1) / 18)
}

// The recovery beam starts building from the ground after the position
// changes. A ring of hot glass glides up the body and breaks into sparks.
function recovery(quad, billboard, point, p, detail) {
  const age = rescueTicks - p.rescue
  const comeBack = p.rescue <= reformTick
  const f = comeBack ? 1 - p.rescue / reformTick : age / (rescueTicks - reformTick)
  const life = Math.sin(f * Math.PI)
  const n = detail ? 26 : 12
  const flare = comeBack ? 0x69faff : 0xffbe46
  const radius = comeBack ? 2.57 - 0.72 * f : 1.27 + f * 2
  const pos = (a, dy, out = 0) => point((radius + out) * Math.sin(a), dy, (radius + out) * Math.cos(a))
  for (let j = 0; j < n; j++) {
    const a = (twoPi * j) / n + f * 4.63,
      b = a + twoPi / n
    if (comeBack) {
      const h = 3.7 * f - 0.73
      quad(pos(a, h), pos(b, h), pos(b, h + 0.091), pos(a, h + 0.091), flare, -1, field, 0.62 * life)
      quad(pos(a, h), pos(b, h), pos(b, h - 0.81), pos(a, h - 0.81), 0x2dceff, -19, field, 0.29 * life)
    }
    const y = (comeBack ? 4 : -3) * mod(j * 0.657 + f, 1) + 0.23
    const p0 = pos(a, y, 0.31 * Math.cos(j * 8))
    billboard(p0, 0.084, 0.45 + life * 0.24, field, j % 3 ? flare : white, 0.91 * life, -4, a)
    if (!(j % 3)) {
      billboard(p0, 0.57, 0.068, field, white, life, -4, a)
      billboard(p0, 0.96, 0.96, field, flare, life, -9)
    }
  }
  if (comeBack) billboard(point(0, 1, -2.1), 4.8, 6.4, field, 0x5aeeff, 0.53 * life, -9)
}

// Project the detailed painted atlas onto curved bodywork. The cockpit,
// spoiler and driver use separate local frames so suspension and lean can
// move independently. Normals drive highlights on top of the baked paint.
function patch(quad, grid, index, u0, u1, v0, v1, cols, rows, shape) {
  const unit=474/2048
  const left=((index%2)+u0)*unit, top=(Math.floor(index/2)+v0)*unit
  const du=((u1-u0)*unit)/cols, dv=((v1-v0)*unit)/rows
  grid(
    cols,
    rows,
    (corner, i, j) => shape(corner, (i / cols) * 2 - 1, j / rows),
    (a, b, c, d, i, j) => {
      const uv = [left + du * (i - 1), top + dv * (j - 1), left + du * i, top + dv * j]
      quad(a.p, b.p, c.p, d.p, white, -7, uv, 1, a.n, b.n, c.n, d.n)
    }
  )
}

// Curves follow race ticks, including fractional replay ticks. The same
// pose can be sampled in either viewport without touching simulation state.
const pulse = (age, rise, hold, end) => smooth(age / rise) * smooth((end - age) / (end - hold))
const approach = (from, to, step) => from + clamp(to - from, -step, step)
const resting = { ride: 0, focus: 0, tilt: 0, duck: 0, flutter: 0, lift: 0, shoulder: 0 }
const cornerLean = [0.266, 0.236, 0.158, 0.282, 0.205, 0.25, 0.246, 0.211, 0.253, 0.182, 0.292, 0.228]
const slow = Math.min(...rate)
const range = Math.max(...rate) - slow
const energyBySkin = rate.map(tempo => smooth((tempo - slow) / range))

// Only the most conspicuous rival on each side draws attention. Cars on
// the same line stay in peripheral vision unless they're actually passing.
function glance(p, racers) {
  let left = 0, right = 0
  for (const r of racers) {
    if (r.id === p.id || r.finish || !samePath(p, r)) continue
    const gap = p.d - r.d
    const dx = r.x - p.x
    if (gap < -11 || gap > 15 || Math.abs(dx) > 1.09) continue
    const dv = p.v - r.v
    const crossing = smooth((Math.abs(dv) - 0.65) / 8)
    const beside = smooth((11 - Math.abs(gap)) / 8)
    const behind = smooth((gap + 2) / 7) * smooth((15 - gap) / 9)
    const sweep = 0.18 * beside + crossing * (0.86 * beside + (dv > 0 ? 0.55 : 0.26) * behind)
    const sight = sweep * smooth((1.09 - Math.abs(dx)) / 0.45) * clamp(dx * 3.9, -1, 1)
    if (sight < left) left = sight
    if (sight > right) right = sight
  }
  return left + right
}

// Both seats observe the same pose within a frame. Another renderer
// can seek in the same race without changing this motion history.
export function createReaction() {
  return reaction.bind(null, new WeakMap())
}

function reaction(priorPoses, p, t, view = 0, racers, track, state) {
  const { skin, id, d } = p
  const driver = racers?.[id]
  const prior = driver && priorPoses.get(driver)
  // A tap can restart the greeting between two renders of the same tick.
  // Wait for the clock to advance so the motion limits still apply.
  if (prior?.t === t && prior.skin === skin) return prior
  const ride = clamp(p.v / 31, 0, 1)
  const lean = ride * p.steer
  const energy = energyBySkin[skin]
  const phase = t * rate[skin] + id * 3.33 + skin
  const idle = (Math.sin(phase) * 0.05 + Math.sin(phase * 0.61) * 0.027) * (1 - 0.58 * ride)
  const age = t - p.stamp
  const fx = age <= hz ? p.fx : ''
  const cheer = p.pickup ? pulse(t - p.pickup, 11, 14, 32) : 0
  const landed = p.landing ? t - p.landing : -1
  const bounce = landed > 0 && landed < 26 ? Math.sin(landed * 0.38) * (1 - landed / 26) ** 2 : 0
  const flight = p.air && p.jump ? Math.sin((Math.PI * p.jump) / p.air) : 0
  const lost = p.stun ? (Math.sin(0.46 * (25 - p.stun)) * p.stun) / 25 : 0
  const impact = p.contact ? pulse(t - p.contact, 4, 5, 19) : 0
  const spray = fx === 'splash' || fx === 'float' || fx === 'sand' ? pulse(age, 7, 12, 33) : 0
  const surge = fx === 'drift' || fx === 'turbo' || fx === 'draft' ? pulse(age, 9, 12, 34) : 0
  const ready = t < 0 ? pulse(t + 50, 27, 34, 50) : 0
  const tuck = clamp((p.v - 42) / 39, 0, 1) * (skin === 4 ? 0.205 : 0.124)
  // Counter the moving seat, with a small delay from the springs. The
  // same impulses reach the driver on a kerb, a sideswipe or a landing.
  const recoil = clamp(0.038 * p.pitchRate - 0.025 * p.heaveRate, -0.09, 0.09)
  const bank = clamp(p.roll * 0.45 - 0.04 * p.rollRate, -0.105, 0.105)
  let duck =
    0.24 * ride * p.brake +
    (0.24 + 0.09 * energy) * bounce +
    recoil +
    tuck +
    0.21 * ready +
    0.17 * impact +
    0.21 * spray -
    0.145 * surge -
    0.18 * cheer -
    0.12 * lost -
    idle -
    0.145 * flight -
    p.heave * 0.36
  if (p.slide && state?.track && Number.isFinite(vaultCue(state,p))) duck += .19 * vaultPressure(p)
  let tilt =
    lean * cornerLean[skin] +
    (p.dizzy ? .24 * sway(p, t - 3) : 0) +
    bank +
    idle * 0.83 +
    lost * 0.22 +
    (p.item % 2 ? 1 : -1) * cheer * 0.125
  let flutter =
    Math.sin(2.3 * phase) * (0.022 + 0.026 * ride) +
    0.136 * bounce +
    0.095 * cheer -
    0.057 * p.rollRate +
    0.12 * lost -
    0.108 * spray
  let focus = lean * (0.39 - 0.21 * p.slide) + idle * 1.45 + lost * 0.28
  let wink = 0
  let squint = Math.max(0.54 * bounce, 0.65 * impact, 0.4 * spray)
  let vertical = 0
  let sign = id % 2 ? -1 : 1
  let hand = signatures[skin]
  let lift = 0
  let address = 0
  if (p.intro !== undefined) {
    // Open mid-glance so the pilot meets the camera before the first
    // wave. On a tap, let the shoulders turn in from the steering pose.
    sign = -1
    const bow = p.bow || 0
    lift = p.salute || 0
    const lead = p.wave === 0 ? 0.52 : 0
    address = pulse(p.intro + lead, 0.51 - 0.14 * energy, 1.46 + lead, 2.1 + lead - 0.12 * energy)
    vertical = 0.05 * address
    if (skin === 0 || skin === 3 || skin === 6 || skin === 8 || skin === 11) wink = pulse(p.intro - 0.69, 0.07, 0.12, 0.24)
    tilt += 0.117 * address - 0.116 * bow + 0.118 * Math.sin(phase * 0.79) * lift
    flutter += 0.157 * bow + 0.072 * Math.sin(phase * 2) * address
    duck += 0.24 * bow - 0.115 * lift
  } else if (t < 0) {
    const cue = t + 166 - ((id * 17 + skin * 9) % 37)
    address = pulse(cue, 24, 55, 80)
    lift = pulse(cue - 9, 18, 35, 57)
    tilt -= 0.131 * sign * address
  } else if (p.rescue) {
    const fall = pulse(rescueTicks - p.rescue, 9, 29, rescueTicks - reformTick)
    sign = p.x < 0 ? -1 : 1
    hand = 'wave'
    lift = fall
    tilt -= 0.25 * sign * fall
    duck += 0.28 * pulse(reformTick - p.rescue, 9, 15, reformTick)
  } else if (!p.stun && !p.finish) {
    // Eyes lead the wheel into the bend. Use the chosen road, including
    // its own corners and climb, even if the camera is on another branch.
    let bend = 0
    let dazzle = smooth(p.dazzle / adaptTicks)
    let danger = smooth(p.exposure / 78)
    let side = Math.sign(p.x)
    if (track && ride) {
      const ahead = d + Math.min(43, p.v * 0.53)
      bend = ride * pathCurve(track, ahead, p.route, curve(track, ahead))
      if (p.route !== water) {
        const sun = sunlight(track, d)
        dazzle = Math.max(sun, lightAt(track, d, p.dazzle).exit)
      }
      const lead = Math.min(68, p.v * 0.91)
      const f = !p.route && !p.jump && perilAt(track, d, lead)
      if (f) {
        side = f.side
        const edge = perilEdge(f, clamp(d + 0.23 * p.v, f.start + 10, f.end - 8), t)
        const near = smooth((d + lead - f.start) / lead) * smooth((f.end - d) / 15)
        danger = Math.max(danger, near * smooth((p.x * side - edge + 0.66) / 0.87))
      }
    }
    const brace = Math.max(danger, dazzle * 0.72, impact, p.brake, p.slide * 0.87)
    const attention = Math.max(0, 1 - Math.max(brace, Math.abs(lean) * 0.76, Math.abs(bend) * 0.58))
    const check = racers && !p.jump && ride
      ? glance(driver || p, racers) * ride * attention * (0.81 + 0.24 * energy)
      : 0
    focus += 0.21 * bend + check + 0.27 * side * danger
    tilt -= check * 0.078 + side * danger * (0.16 + 0.08 * energy)
    duck += 0.14 * danger + 0.187 * dazzle
    squint = Math.max(squint, 0.56 * dazzle, 0.39 * danger)
    vertical = -0.052 * dazzle
    if (p.route === sky || p.route === water) {
      const climb = clamp(p.climb / 11, -1, 1)
      vertical += 0.081 * climb
      duck -= 0.095 * climb
    } else if (p.route === glacier && !p.jump) {
      const edge = ride * (p.deploy || 0)
      const crouch = edge * (p.terrain === snow ? .13 : .074)
      const flinch = fx === 'glacier' || fx === 'bank' ? pulse(age, 7, 10, 27) : 0
      // Tuck behind the wheel and look down the fall line as the tail
      // breaks away. Bank impacts flick the ears above the shoulders.
      duck += crouch + .14 * flinch
      tilt += edge * lean * .089
      focus += edge * clamp(p.lateral * .093, -.22, .22)
      squint = Math.max(squint, 2 * crouch + .38 * flinch)
      flutter += .13 * flinch
    }
    if (fx === 'gum' || fx === 'frost') {
      hand = 'sweep'
      address = pulse(age, 15, 20, 44) * 0.93
      lift = pulse(age, 12, 16, 37)
    } else if (fx === 'shock' || fx === 'storm' || fx === 'magnet') {
      hand = 'punch'
      lift = pulse(age, 9, 15, 33)
    } else if (fx === 'shield' || fx === 'guard') {
      hand = 'salute'
      lift = pulse(age, 12, 15, 34)
    } else if (
      fx === 'pass' ||
      fx === 'sky' ||
      fx === 'stream' ||
      fx === 'perfect' ||
      fx === 'star' ||
      fx === 'burst'
    ) {
      lift = pulse(age, 14, 25, 48 + skin * 1.1)
    } else if (p.jump && p.air > 38) {
      hand = 'sweep'
      lift = flight ** 2 * (p.trick > 1 || skin === 6 ? 1 : 0.72)
    } else if (fx === 'drift' && skin !== 2) {
      hand = 'punch'
      lift = 0.88 * pulse(age, 12, 14, 29)
    }
    // Keep both hands on the wheel when avoiding a hazard or braking.
    lift *= 1 - brace
    address *= attention * 0.61
    if (skin === 5 && p.terrain === 0) duck += Math.sin(d * 0.24 + phase) * ride * 0.074
    // Carry each driver's stage rhythm into the race. A bump ripples
    // through Corail's frills, Érable steadies the antlers in flight,
    // Squal banks through a slide and Flip springs up from a landing.
    if (skin === 8) flutter += 0.141 * Math.sin(phase*2) * (bounce + surge + spray)
    if (skin === 9) duck += 0.085 * flight - 0.071 * bounce
    if (skin === 10) tilt += 0.079 * lean * p.slide
    if (skin === 11) duck += 0.13 * bounce - 0.078 * flight
  }
  // A replay samples fresh objects at fractional ticks. Blend the racing
  // pose into the celebration so the first photo frame still tracks a pass.
  if (p.intro === undefined && (p.finish || p.photo || p.salute)) {
    const pose = p.photo || p.salute || pulse(t - p.finish, 20, 89, 141)
    const place =
      p.place ?? 1 + (racers?.filter((r) => r.finish && r.finish < p.finish).length || 0)
    const release = smooth(pose * 4)
    lift *= 1 - release
    address *= 1 - release
    const raise = p.photo ? smooth((pose - 0.25) / 0.75) : pose
    if (place === 1) {
      address += pose
      if (release === 1) hand = signatures[skin]
      lift += p.photo ? Math.max(0.37 * raise, p.salute ?? 0) : raise
      duck -= 0.16 * pose
      tilt -= sign * (0.16 + 0.055 * Math.sin(phase)) * pose
    } else if (place <= 3) {
      if (release === 1) hand = 'thumb'
      lift += raise * 0.92
      address += pose * 0.93
      duck += 0.1 * Math.sin(pose * twoPi) * pose
    } else {
      // A rueful dip and a small sideways shake after missing the podium.
      duck += 0.335 * pose
      focus += Math.sin(pose * 8.5) * pose * 0.44
      tilt += 0.14 * sign * pose
    }
  }
  const camera = p.intro !== undefined || p.photo ? view : 0
  focus += (sign * 1.93 - 0.17 * camera - focus + idle) * address
  focus = clamp(focus, -1.95, 1.95)
  lift = clamp(lift, 0, 1)
  let gazeX = clamp(0.084 * lean + 0.18 * focus + idle * 0.42, -0.176, 0.176)
  let gazeY = clamp(vertical - duck * 0.16 + idle * 0.27, -0.1, 0.1)
  let shoulder = clamp(0.388 * focus + sign * 0.07 * lift, -0.77, 0.77)
  // A pickup can interrupt a throw mid-swing. Limit joint travel per
  // tick instead of teleporting the hand or reversing the neck in a frame.
  // Key by the displayed driver, shared by both views and stable online.
  const dt = prior ? t - prior.t : 0
  if (dt > 0 && dt < 9 && prior.skin === skin) {
    if (prior.lift > 0.085) {
      if (prior.sign !== sign) lift = 0
      sign = prior.sign
      hand = prior.hand
    }
    const pace = (0.112 + 0.025 * energy) * dt
    focus = approach(prior.focus, focus, pace)
    shoulder = approach(prior.shoulder, shoulder, 0.38 * pace)
    gazeX = approach(prior.gazeX, gazeX, 0.095 * dt)
    gazeY = approach(prior.gazeY, gazeY, 0.063 * dt)
    squint = approach(prior.squint, squint, 0.19 * dt)
    lift = approach(prior.lift, lift, 0.088 * dt)
    tilt = approach(prior.tilt, tilt, 0.046 * dt)
    duck = approach(prior.duck, duck, 0.066 * dt)
    flutter = approach(prior.flutter, flutter, 0.072 * dt)
  }
  const pose = {
    t,
    skin,
    ride,
    focus: clamp(focus, shoulder - 1.18, shoulder + 1.18),
    shoulder,
    gazeX,
    gazeY,
    wink,
    squint,
    lift,
    hand,
    sign,
    tilt: clamp(tilt, -0.344, 0.344),
    duck: clamp(duck, -0.33, 0.4),
    flutter: clamp(flutter, -0.31, 0.31),
  }
  if (driver) priorPoses.set(driver, pose)
  return pose
}

const slipFlick = (p,t) =>
  p.slip && t >= p.slip && t - p.slip < 14 ? Math.sin(((t - p.slip) * Math.PI) / 14) : 0

export function wheelHeading(p,t,flick=slipFlick(p,t)) {
  return heading(p) + p.steer * flick * 0.072 + (p.stun ? 0.26 * Math.sin(t * 0.61) : 0)
}

export function createVehicle(reaction = createReaction()) {
  const strip = [], panel = grid.bind(null, strip)
  const tyre = wheel.bind(null, { strip, uv: [0, 0, 0, 0], rings: [], spokes: [[], []], strut: [] })
  return vehicle.bind(null, reaction, [], panel, loft.bind(null, panel), tyre, engine.bind(null, []))
}

function vehicle(
  reaction, bodies, grid, loft, tyre, exhaust,
  { quad, billboard: light, driver, vectors },
  { frame, at, compact, power = 0,studio=false },
  p,
  self,
  t,
  seams,
  id,
  racers,
  track,
  state
) {
  const { car, d, skin } = p
  const scale = mutationScale(state, p)
  const billboard = scale === 1 ? light : (pos, w, h, uv, color, alpha, material, angle) =>
    light(pos, w * scale, h * scale, uv, color, alpha, material, angle)
  const part = p.echo ? undefined : damage(state, p)
  const bentSide = part === 'left' ? -1 : part === 'right' ? 1 : 0
  const form = mutation(state)?.kind
  const strength = form ? mutationStrength(state) : 0
  const contest = state?.contest
  const cargo = !p.echo && contest && contest.carrier === p.id ? state.format : undefined
  const tow = contest?.tow[p.id]
  const q = frame(d)
  const x = p.x * roadHalfWidth
  const deploy = p.route === sky || p.route === water || p.route === glacier ? p.deploy || 0 : 0
  const ski = p.route === glacier ? deploy : 0
  const wing = p.route === sky ? deploy : 0
  const dive = p.route === water ? deploy : 0
  const incidence = wing || dive ? Math.atan2(p.climb || 0, Math.max(29, p.v)) * deploy : 0
  const falling =
    p.rescue > reformTick ? (rescueTicks - p.rescue) / (rescueTicks - reformTick) : 0
  const returning = p.rescue && p.rescue <= reformTick ? p.rescue / reformTick : 0
  const fallSide = Math.sign(p.x) * falling
  const origin = at(d, x + fallSide * 3.11)
  const shift = p.rescue
    ? deploy * (1 - smooth((falling - 0.14) / 0.58)) * (1 - smooth((returning - 0.48) / 0.51))
    : deploy
  const rise =
    (p.echo?.altitude ?? hoverHeight(p)) -
    8.74 * falling ** 2 +
    returning * returning * 2.94 -
    0.23 * Math.sin(returning * twoPi) * returning
  const impact = p.contact && t >= p.contact ? Math.max(0, 1 - (t - p.contact) / 15) : 0
  const flick = slipFlick(p,t)
  const stunt=trickPose(p,t)
  const turn = stunt.yaw + wheelHeading(p,t,flick)
  const yaw = Math.atan2(q.s, q.c) + turn
  const detail = self && !compact
  const far = !self && q.z > (compact ? 38 : 53)
  const glide = !deploy && p.glide >= 0 && rise > .09 ? Math.min(1, rise / 2.7) : 0
  const view = yaw - Math.atan2(origin[0], origin[2])
  const pose = skin === undefined ? resting : reaction(p, t, view, racers, track, state)
  const drive = pose.ride
  const along = Math.cos(turn),
    across = Math.sin(turn)
  const grade = q.axes ? 0 : q.grade ?? (at(d + 1, x)[1] - at(d - 1, x)[1]) * 0.5
  const s = Math.sin(yaw),
    c = Math.cos(yaw)
  const bob = p.heave +
    0.04 * flick +
    0.021 * impact * (1 + Math.cos(t * 1.38)) +
    (0.013 - 0.009 * drive) * Math.sin(t * 0.12 + p.id)
  let cursor = 0
  // Tilt the entire kart into the local road frame, including suspension,
  // driver bones, shield and lighting normals. Its yaw stays in the deck.
  const orient = q.axes && ((u, v, w) => {
    const [right, up, forward] = q.axes
    const lateral = u * along + w * across, depth = w * along - u * across
    const result = vectorAt(vectors, cursor++)
    for (let i = 0; i < 3; i++) result[i] = right[i] * lateral + up[i] * v + forward[i] * depth
    return result
  })
  const axle = orient || ((u, v, w) => {
    const n = vectorAt(vectors, cursor++)
    n[0] = u * c + w * s
    n[1] = v
    n[2] = w * c - u * s
    return n
  })
  const liftOff = rise + (q.bankLift ?? 0) + flick * .083
  const axleHeight = origin[1] + liftOff
  const bodyHeight = stunt.rise + 0.52 + chassisLift(car) + bob + .11 * ski
  // Fold scale, banking and the climb into the chassis axes once.
  const right = c * scale, ahead = s * scale
  const bankX = (-q.slope * along - grade * across) * scale
  const bankZ = (grade * along - q.slope * across) * scale
  const point = orient ? (u, v, w) => {
    const result = orient(u * scale, v * scale + liftOff, w * scale)
    for (let i = 0; i < 3; i++) result[i] += origin[i]
    return result
  } : (u, v, w) => {
    const result = vectorAt(vectors, cursor++)
    result[0] = origin[0] + right * u + ahead * w
    result[1] = axleHeight + scale * v + bankX * u + bankZ * w
    result[2] = origin[2] + right * w - ahead * u
    return result
  }
  const pitch = stunt.pitch + p.pitch + incidence - 0.49 * falling + 0.131 * returning
  const roll = stunt.roll + p.roll * (1 - 2.53 * wing) -
    wing * p.steer * 0.079 -
    dive * (p.steer * 0.149 + p.roll * 1.3) -
    fallSide * 3.75 +
    returning * 0.27 * Math.sin(returning * twoPi)
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll)
  const body = (u, v, w) => {
    const h = (v - 0.52) * cr + u * sr
    return point(
      stunt.side+u * cr - (v - 0.52) * sr,
      bodyHeight + h * cp + w * sp,
      w * cp - h * sp
    )
  }

  const axis = (u, v, w) => {
    const h = v * cr + u * sr
    return axle(u * cr - v * sr, h * cp + w * sp, w * cp - h * sp)
  }
  const shadow = (u, v, bias=.073) => {
    u *= scale
    v *= scale
    const lateral = x + u * along + v * across
    return at(d + v * along - u * across, lateral, bias + (ski ? 0 : curbHeight(lateral)))
  }
  const contact = 1 - smooth((wing + dive) * 4)
  const shade = (cx, h, k, a, col) =>
    quad(
      shadow(cx - h, k),
      shadow(cx + h, k),
      shadow(cx + h, -k),
      shadow(cx - h, -k),
      col,
      -4,
      field,
      a * contact
    )
  // The returning kart already shares its fade with the ground lights.
  // Let its height bring the contact shadows back as the wheels descend.
  if ((!p.rescue || returning) && !p.overGap && contact) {
    shade(-0.34, 2.71, 2.66, 0.47 - rise * 0.14, 0x0a0822)
    shade(0, 1.99, 1.92, 0.67 - rise * 0.27, 0x030317)
    if (id === 2 || p.boost) shade(0, 2.19, 1.79, 0.43, p.boost ? 0x0ceafe : trim[car])

    if (rise < 0.65)
      for (const side of sides)
        for (const z of [rearAxle, frontAxle(car)]) {
          const axle = z > 0 ? frontTrack : rearTrack
          const width = axleTrack(axle, ski)
          const load = ski || far ? 1 : wheelLoad(p,z>0,side)
          const tireContact = (u, v) => shadow(side * width + u, (1 + .5 * ski) * v + z,.035)
          quad(
            tireContact(-0.75, -0.85),
            tireContact(0.75, -0.85),
            tireContact(0.75, 0.85),
            tireContact(-0.75, 0.85),
            0x040313,
            -4,
            field,
            Math.max(0,.69 + .23 * (load - 1) - rise) * contact
          )
        }
  }
  const design = designs[car]
  const seam = seams?.[car] ?? 0
  if (p.rescue && !far) recovery(quad, billboard, point, p, detail)
  const lift = p.jump ? rise : 0
  const free = smooth(lift / .46)
  const hubPoint = linkage(point, body, free)
  const hubAxis = linkage(axle, axis, free)
  if (ski && shift > .01) {
    runners({
      quad, billboard, loft, rim, body,
      point: hubPoint, axis: hubAxis,
    }, p, shift, paint[car], trim[car], detail && ski > skiContact, far)
  } else if (shift > 0.01) {
    for (const side of sides) {
      if (wing) aerofoil(loft, quad, billboard, body, axis, p, shift, t, side, detail, far, incidence)
      pump(loft, quad, billboard, body, axis, p, shift, t, side, detail, !!wing, incidence, far)
    }
    if (dive && !far) canopy(quad, body, shift, detail, t)
  }
  // On land, fold the hydrofoils away and lift the ducted fans over
  // the tyres. Retract the fans as the route-specific hull takes over.
  const pods = form === 'amphibious' ? strength * (1 - smooth(deploy * 2)) : 0
  if (pods > .01) for (const side of sides) {
    const pod = (u, v, z) => body(u + side * .34 * pods, v + .82 * pods, z)
    pump(loft, quad, billboard, pod, axis, p, pods, t, side, detail, true, 0, far)
  }
  const fold = ski ? skiFold(ski) : smooth(deploy / 0.74)
  const axles = [hubPoint, hubAxis]
  // The skis take the load before the wheels roll inboard. The
  // shoulder of a folding tyre can still flatten against the snow.
  const hinge = ski ? (x, h, z) => hubPoint(x, Math.max(0, h), z) : body
  if (fold < 1)
    for (const side of sides) {
      for (const front of [true, false]) {
        const [hub, normal] = fold
          ? tuck(hinge, ski ? hubAxis : axis, side, front, fold)
          : axles
        cursor = 0
        tyre(
          quad,
          hub,
          normal,
          p,
          side,
          front,
          studio?2:detail && !fold,
          p.route ? 0 : x,
          along,
          across,
          lift,
          far,
          scale,
          side === bentSide,
          fold ? undefined : body,
          vectors
        )
      }
    }
  cursor = 0
  if (far) distantBody(quad, body, axis, car, paint[car], trim[car], ski ? 0 : shift)
  if (!far && design) specialBody(bodies, quad, billboard, body, axis, p, detail, t, power, studio, loft)
  if (!design) {
    if (!far) {
      const shell = bodyShape(bodies, car, detail, sideShell)
      coachwork(shell, loft, quad, billboard, body, axis, car, detail)
    }
    const wingBottom = seam + [0.111, 0.106, 0.115, 0.125, 0.087, 0.089, 0.098, 0.086][car]
    const margin = [0.174, 0.146, 0.208, 0.15, 0.18, 0.143, 0.209, 0.159][car]
    const baseWidth = rally(car) ? 1.054 : 1.102
    patch(
      quad,
      grid,
      car,
      margin,
      1 - margin,
      wingBottom,
      0.977,
      far ? 4 : detail ? 18 : 8,
      far ? 3 : detail ? 14 : 6,
      (corner, u, v) => {
        const wrap = Math.max(0, 1 - 3.93 * v)
        const lower = Math.max(0, 2 * v - 1)
        const z = -1.405 + 0.183 * u * u + 0.561 * wrap * wrap + 0.059 * lower * lower
        corner.p = body(u * baseWidth, 1.198 - v * 1.053 - 0.034 * u * u * wrap, z)
        corner.n = axis(u * 0.54, 0.45 - v + wrap * 1.5, -1)
      }
    )
  }
  if (glide) glider(loft, quad, billboard, body, axis, p, glide, t, far)
  if (!far) {
    cursor = 0
    exhaust(loft, quad, billboard, body, axis, p, t, detail, power)
    // The diffuser sweeps into the lower edge of the rear fascia.
    const valance = rally(car) ? steel : car === 3 || car === 5 ? trim[car] : rubber
    const skirt = [
      [0, -1.19, 0.14, -0.83],
      [inset, -1.49, 0.131, -0.57],
      [valance, -1.526, 0.17, 0.09],
      [valance, -1.48, 0.215, 0.67],
      [rubber, -1.24, 0.27, 1],
    ]
    loft(quad, detail ? 20 : 8, skirt, (corner, t, row) => {
      const z = row[1], h = row[2], n = row[3]
      const x = (t * 2 - 1) * 1.03
      corner.p = body(x, h + 0.115 * x ** 4, z + 0.24 * x * x)
      corner.n = axis(0.42 * x, n, -1)
    })
    if (detail) {
      for (const side of sides) {
        for (let i = 0; i < 3; i++) {
          const x = side * (0.636 + i * 0.123)
          const fin = (w, y, z) => body(x + w, y + 0.02256 * i * i, z + 0.034 * i)
          quad(
            fin(-0.014, 0.153, -1.53),
            fin(0.014, 0.153, -1.53),
            fin(0.026, 0.25, -1.43),
            fin(-0.026, 0.25, -1.43),
            0x38445c,
            -5,
            field,
            1,
            axis(0, 0.51, -1)
          )
          quad(
            fin(0.014, 0.153, -1.53),
            fin(0.016, 0.15, -1.18),
            fin(0.03, 0.28, -1.18),
            fin(0.026, 0.25, -1.43),
            inset,
            -5,
            field,
            1,
            axis(1, 0, 0.1)
          )
        }
      }
    }
  }
  if (!design) spoiler(
    grid, loft,
    quad,
    body,
    axis,
    car,
    p.brake * 0.64 * drive - (p.boost ? 0.27 : 0),
    detail,
    power === 2 ? { billboard, hue: lights[car], deploy: clamp((p.v - 16) / 71, 0, 1) } : null,
    far
  )
  for (const side of sides) {
    const pos = design ? body(side * design.tail[0], design.tail[1], design.tail[2] - 0.071) : body(
      side * [0.685, 0.793, 0.646, 0.777, 0.66, 0.65, 0.648, 0.673][car],
      car === 6 ? 0.695 : 0.765,
      -1.445
    )
    billboard(
      pos,
      1.16 + p.brake * 0.65,
      0.69 + p.brake * 0.55,
      field,
      0xff3214,
      p.stun ? 0.93 : intensity[car] + p.brake * 0.45,
      -9
    )
    if (p.brake > 0.05) billboard(pos, 0.43, 0.18, field, 0xffd1ae, p.brake * 0.82, -4)
  }
  // Two chevrons in the seat bezel turn into a physical charge lamp.
  if (!far) {
    const lamp = p.brake > .3 ? 0xff2e18 : p.boost ? 0x7affff :
      p.charge >= driftThreshold ? chargeColor(p.charge) : trim[car]
    const normal = axis(0,.18,-1)
    for (const side of sides) for (const y of [1.564,1.657]) {
      const edge = body(.111*side,y,-.797)
      quad(edge,body(0,y+.053,-.811),body(0,y+.112,-.805),
        body(.111*side,y+.057,-.797),lamp,-1,field,1,normal)
    }
  }
  // Every view uses the same joints, from visor glints to tyre contact.
  const resolution = self && !compact ? 2 : self || q.z < 23 ? 1 : 0
  driver?.(body,p,t,pose,resolution)
  if (cargo || part || tow > 0 || form === 'weightless' || form === 'magnetic' || p.echo) {
    cursor = 0
    raceGear({
      quad, billboard, loft, body, point, axis, far, detail, scale,
      cargo, part, bentSide, form, strength, tow, paint:paint[car], trim:trim[car],
    }, state, p, t)
  }
  if ((impact || p.draft) && !far) {
    const spark = !!impact
    const strength = spark ? impact : Math.min(1, p.draft / 28)
    for (let i = 0; i < (self ? 20 : 6); i++) {
      const side = i % 2 ? 1 : -1
      const f = mod(t * (0.034 + 0.011 * Math.cos(i)) + i * 0.618, 1)
      const pos = point(
        side * (1.68 + f * (spark ? 0.86 : 1.27)),
        0.18 + (i % 7) * 0.24 + Math.sin(f * 4 + i) * 0.18,
        spark ? -0.3 - f * 2 : 4 - f * 6
      )
      billboard(
        pos,
        spark ? 0.043 : 0.068,
        spark ? 0.39 : 1.27,
        field,
        spark ? 0xffb726 : 0x9dffff,
        strength * (1 - f) * 0.86,
        -4,
        side * (spark ? 0.75 : 1.06)
      )
    }
  }
  const age = t - p.pickup
  if (!far && p.pickup && age >= 0 && age < 32) {
    const k = age / 32
    const color =
      [
        white,
        0xffce3b,
        0x40ffff,
        0xac68ff,
        0xff729f,
        0x7cffa8,
        0xffe129,
        0xff284f,
        0x8978ff,
        0xffecfc,
        0x5efcff,
        0x65f938,
        0xffda13,
      ][p.item] ?? white
    // Let an off-centre burst settle towards the kart as the row recedes.
    const offset = p.boxD < 0 ? 0 : (p.boxX - p.x) * roadHalfWidth * smooth(1 - (p.d - p.boxD) / 10)
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4 + p.pickup * 0.07
      const size = (0.18 + 0.07 * Math.cos(i * 17)) * (1 - k)
      const r = 0.75 + 3.3 * k
      const pos = point(
        offset * (1 - k) + r * Math.cos(angle),
        1.16 + 4 * k + Math.sin(angle) * r * 0.65,
        -1.6 + Math.sin(i + angle)
      )
      billboard(pos, size, size * 1.92, field, i % 3 ? color : white, 1 - k * k, -4, angle)
    }
  }
  if (dive < 1 && (p.boost || (power === 2 && p.v > 70))) {
    // A ribbon through the exhaust axis faces the camera even when the
    // tail steps out. Its hot core shortens before the outer plume fades.
    const flame = [0x0ec7ff, 0x188bff, 0xff6611, 0xc227ff, 0xff5110, 0x08d4e7, 0xff8510, 0xb7ff15, 0x06e9c4, 0xfe489a, 0xff7f29, 0x993dff][car]
    const tip = [0xa6ffff, 0x42ffff, 0xffcf28, 0xff78fc, 0xffdf6f, 0xc3fffe, 0xffef8f, 0xe6ff91, 0xadffce, 0xffdf4d, 0x76d7ff, 0x4dffff][car]
    const fade = (1 - dive) * Math.min(1, Math.max(p.boost * 0.16, power === 2 ? (p.v - 70) * 0.024 : 0))
    for (const side of sides) {
      const x = side * exhaustX[car],
        y = exhaustY[car]
      const phase = t * 0.37 + side + p.id
      const length = (1.66 + 0.31 * Math.sin(phase) + 0.16 * Math.sin(t * 0.226 + p.id)) * fade
      const start = body(x, y, -1.62),
        end = body(x + side * 0.09, y, -1.62 - length)
      const a = end[1] * start[2] - start[1] * end[2]
      const b = start[0] * end[2] - end[0] * start[2]
      const scale = 1 / Math.max(0.001, Math.hypot(a, b))
      const across = (p, x) => [p[0] + a * x * scale, p[1] + b * x * scale, p[2]]
      const jet = (width, size, color, alpha, offset = 0) => {
        const target = across(
          body(x + side * 0.11 * size, y + 0.063 * Math.sin(phase), -1.62 - size * length),
          offset
        )
        quad(
          across(start, -width),
          across(start, width),
          across(target, 0.73 * width),
          across(target, -0.73 * width),
          color,
          -4,
          [0, 0.053, 1, 1],
          alpha * fade
        )
      }
      jet(0.21, 0.72, white, 0.99)
      jet(0.269, 0.89, tip, 0.97)
      jet(0.325, 1.16, flame, 0.89)
      if (!far) {
        for (const a of sides) {
          jet(0.125, 0.74 + 0.3 * Math.cos(a + phase), tip, 0.51, a * 0.185)
          const s = mod(t * 0.09 + 0.23 * a + side * 0.3, 0.99)
          const ember = across(body(x, y, -1.67 - length * s), a * (0.2 + 0.3 * s))
          billboard(ember, 0.047, 0.24, field, tip, (1 - s) * fade, -4, turn)
        }
      }
      billboard(start, 0.41, 0.41, field, white, 0.83 * fade, -4)
      billboard(start, 2.27, 1.86, field, flame, 0.72 * fade, -9)
    }
  }

  if (
    !far &&
    drive &&
    !p.jump &&
    !deploy && p.route !== glacier && p.terrain !== 0 &&
    (p.charge || p.terrain >= 0 || p.stun || p.brake > 0.41 || p.slide > 0.51)
  ) {
    const spray = p.terrain >= 0
    const smoke = !spray && p.charge < driftThreshold
    for (let i = 0; i < (self ? 32 : 9); i++) {
      const side = i % 2 ? 1 : -1
      const f = mod(t * (0.041 + 0.021 * Math.sin(i * 1.83)) + i * 0.618, 1)
      const drift = Math.abs(Math.sin(i * 94.3 + p.id))
      const height = 0.09 + 4 * f * (1 - f) * (0.12 + drift * 0.72)
      const pos = point(side * (1.33 + f * drift * 1.27), height, -1.19 - f * 2.45)
      const color = spray
        ? [0xe2ffff, 0xffc985, 0xb7faff][p.terrain]
        : smoke
          ? 0xdbe3ef
          : chargeColor(p.charge)
      const size = smoke ? 0.24 + f * 0.96 : spray ? 0.042 + 0.136 * drift : 0.057
      billboard(
        pos,
        size,
        smoke ? size * (1.51 - 0.87 * drift) : spray ? size * 1.28 : 0.42,
        field,
        i % 4 ? color : white,
        smoke ? (0.14 + 0.075 * drift) * (1 - f) : 0.93 - f * 0.71,
        -4,
        side * 0.64
      )
    }
  }
  if (p.shield) {
    cursor = 0
    const span = Math.max(.66 * pods, ski ? shift : 2.04 * shift + 1.22 * glide)
    shield(grid, quad, linkage(body, hubPoint, ski), linkage(axis, hubAxis, ski),
      q, grade, span, ski, wing + dive, self ? 36 : far ? 16 : 20)
  }
  return rise + (skin===1?3.99:3.46) * scale
}
