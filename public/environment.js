import { routes } from './catalog.js'
import { finishCoast } from './replay.js'
import { instance, instanceBy } from './instance.js'
import { mix, partitionPoint, sides, smooth, tau } from './math.js'
import { biomeFor, circuits, fromSeed, mod, curve, clamp, rearSight, sight, hz } from './track.js'

// Both renderers use metres along the racing line, including around bends.
// The last stretch dissolves into the horizon before geometry is recycled.
export { sight, visibleObjects } from './track.js'

export const sceneNear = .27, shadowMargin = 6

// Allow for the complete model and its shadow, including on a split view.
export function visibleModel(world, point, size) {
  const far = point[2] + size
  return far > sceneNear && Math.abs(point[0]) < far * (world.sideLimit ?? Infinity) + size + shadowMargin
}

// How far a group must reach from the road to pass the same planes as
// sceneCoverage. Frame centres interpolate linearly between whole metres.
// Each horizontal component of a lateral offset r stays within ±r, even
// where the shoulder blends out of the bend. Expand both axes together.
export function stripMargin(world, start, end) {
  let left = Infinity, right = -Infinity, far = -Infinity
  for (let d = Math.floor(start), last = Math.ceil(end); d <= last; d++) {
    const { x, z } = world.frame(d)
    left = Math.min(left, x)
    right = Math.max(right, x)
    far = Math.max(far, z)
  }
  const limit = world.sideLimit
  if (!Number.isFinite(limit)) return sceneNear - far
  const side = Math.max(left, -right) - limit * far - shadowMargin
  // Leave one millimetre for rounding at the boundary.
  return Math.max(sceneNear - far, side / (1 + limit)) - .001
}

// Reallocate a single stretch of track as the lens swings around the
// kart. At a broadside angle include both banks out to the waterline.
// Keep the unrounded extents for fading so crossing a road cell is smooth.
export const outerShore = 86
export const gridApproach = 58
export function viewBounds(d, rig, rear = 12) {
  let ahead = sight, behind = Math.max(12, rear)
  if (rig?.orbit) {
    // Leave the full arm clear of the outer fade, including at full zoom out.
    const near = Math.max(12, (rig.rear + 1) / .64)
    const half = (sight + near + outerShore * Math.abs(rig.sin)) * .5
    const bias = (sight - near) * .5 * rig.cos
    ahead = Math.min(sight, half + bias)
    behind = Math.min(sight, half - bias)
  }
  return {
    start: Math.floor((d - behind) / 3) * 3,
    end: Math.ceil((d + ahead) / 3) * 3,
    ahead, behind,
  }
}
export const trailingVisibility = gap => smooth(1 + gap / rearSight)

// The camera can follow several kart lengths behind its driver. A pass
// ends at the lens, even on a narrow split view or a longer chase camera.
const nearPlane = 1.1
export function visibleRacer(r, p, rear, tick, replay, world) {
  if (r === p) return r
  // A forward-looking yaw can bring the opposite rail closer to the
  // lens. Let the projected contact point decide inside that margin.
  const near = world?.orbit ? p.d - world.behind : p.d - rear + nearPlane - Math.abs(world?.sin || 0) * 16
  const far = p.d + (world?.orbit ? world.ahead : sight)
  if (r.d > far) return
  if (!r.finish) return r.d > near ? r : undefined
  // Replays already interpolate the run-out. Live finishers also keep
  // rolling beyond the timing beam without changing the classification.
  if (replay || tick - r.finish >= 2 * hz) return
  const d = r.d + finishCoast(r, tick)
  if (d > near && d <= far)
    return { ...r, d, coastAlpha: smooth((2 - (tick - r.finish) / hz) / .74) }
}

// Reproject the local driver's silhouette onto the foreground object.
// Measure from the cockpit, even when the vehicle leaves the pavement.
export const cockpit = 1.95
function separation(focus, x, y, z, radius, scale, height) {
  const ratio = z / focus[2]
  const dx = x - focus[0] * ratio
  const dy = y - (focus[1] + height * scale) * ratio
  return Math.max(Math.abs(dx), Math.abs(dy) * .68) / (radius + ratio * scale)
}

export function obstruction(focus, x, y, z, radius) {
  if (z <= 0 || z >= focus[2]) return 0
  const distance = separation(focus, x, y, z, radius, 1, cockpit)
  return (1 - smooth((distance - .5) / .91)) * smooth((focus[2] - z - .46) / 2.84)
}

// Hand back to the chase view continuously when recentering the arm.
export const orbitCoverage = (sin, blocked) => 1 - blocked * Math.min(1, 3 * Math.abs(sin))

// Both points are tyre contacts in camera space, or projected cockpits
// with zero height on curved walls. A clear side pass stays fully solid.
export function racerVisibility(focus, rival, scale = 1, other = 1, height = cockpit) {
  const rear = focus[2], z = rival[2]
  if (z <= nearPlane) return 0
  if (z >= rear) return 1
  // Include both shoulders at the pursuer's depth.
  const distance = separation(focus, rival[0], rival[1] + height * other, z, other, scale, height)
  const overlap = smooth((1.45 - distance) / .205) * smooth((rear - z - .32) / 2)
  return smooth((z - nearPlane) / 1.5) * (1 - .985 * overlap)
}

// Sharing a row is exactly when two identical karts need their names.
// Retire the label as its driver falls behind or enters poor visibility.
export function labelVisibility(r, p, range, mode, depth = r.d - p.d) {
  if (mode === 0 || (mode === 2 && r.bot)) return 0
  if (r === p || r.route !== p.route || r.rescue || r.finish) return 0
  const gap = r.d - p.d
  return smooth((depth + 2) / 1.5) * smooth((Math.min(38, range) - Math.abs(gap)) / 3)
}

export function objectVisibility(o, p, world) {
  const gap = o.d - p.d
  if (o.type === 'box' && o.d === p.boxD) return clamp(gap / 2.4, 0, 1)
  if (o.type === 'ring' || o.type === 'portal')
    return trailingVisibility(world?.orbit ? gap * world.cos : gap)
  return 1
}
export function visibility(distance, limit = sight, world) {
  if (world?.orbit) limit = Math.min(limit, distance < 0 ? world.behind : world.ahead)
  const t = clamp((limit - Math.abs(distance)) / (limit * 0.36), 0, 1)
  return t * t * (3 - 2 * t)
}
// Distances use the same metre scale as the race. Each site reserves a
// footprint before planting smaller details around it. A lap always returns
// to the same landmarks, even when the items and weather change.
const tours = [
  [2, 0, 3, 1, 0, 2, 3, 0, 1, 0, 3, 2],
  [2, 1, 3, 0, 1, 2, 0, 1, 3, 1, 0, 2, 3, 1],
  [3, 0, 1, 2, 0, 3, 0, 1, 3, 2, 0, 1, 0, 3, 2],
]
const scale = [
  [9.4, 18.5, 16, 22],
  [5.1, 22, 15, 27],
  [26, 31, 22, 18],
]
// A lap can end partway through the gantry spacing. The finish arch
// replaces the last intermediate one if the straight is too short.
export const gateSpacing = 300
export const standLength = 42
export function gateAhead(track, d) {
  const section = mod(d, track.length)
  const gate = Math.ceil(section / gateSpacing) * gateSpacing
  return (gate < track.length - 100 ? gate : track.length) - section
}
// A gate belongs to one three-metre road row in either renderer.
export const gateAt = (track, d) => gateAhead(track, d - 2) < 3

export const vergeStart = 9
export const guardRail = 9.11
export const archFloor = 7.21

const layoutKey = Symbol('environment')

// Adjacent terrain strips share one edge. Reuse the two rows only in the
// current view, rebuilding the near edge after a seek or profile change.
const emptyStrip = () => ({})
export function projectedStrip(world, key, project, a, b, variant) {
  const strip = instance(world, key, emptyStrip)
  const first = strip.row === a && strip.variant === variant ? strip.last : project(world, a, strip.last, variant)
  strip.last = project(world, b, strip.first, variant)
  strip.first = first
  strip.row = b
  strip.variant = variant
  return strip
}

export function environment(track, seed) {
  return instanceBy(track, layoutKey, seed, plan)
}

// A planting pass only needs nearby foundations on the same bank. Keep
// the widest radius as we go so even a tower across the lap seam counts.
export function footprints(length, sites = []) {
  const count = Math.ceil(length / 32)
  const index = d => Math.floor(d * count / length)
  const bins = Array.from({ length: count }, () => [])
  let widest = 0
  function add(site) {
    bins[index(site.d)].push(site)
    widest = Math.max(widest, site.radius)
  }
  for (const site of sites) add(site)
  function some(d, side, reach, match) {
    const span = reach + widest
    const end = index(d + span)
    for (let i = index(d - span); i <= end; i++) {
      for (const site of bins[mod(i, count)]) {
        if (site.side !== side) continue
        const gap = Math.abs(site.d - d)
        const dz = Math.min(gap, length - gap)
        if (dz < reach + site.radius && match(site, dz)) return true
      }
    }
    return false
  }
  return { add, some }
}
function plan(track, seed) {
  const { id, length } = track
  const alternate = track.circuit > id
  const rand = fromSeed(seed ^ 0xafd8c3)
  const sites = []
  const foundations = footprints(length)
  const gates = []
  for (let d = 0; d < length; d += 1 + gateAhead(track, d + 1)) gates.push(d)
  function reserve(d, side, kind, index, x, height, radius) {
    d = mod(d, length)
    // Open a lower skyline for the second set of courses. Keep the
    // lagoon banks small enough for the fleet to clear the sandbar.
    if (alternate && height > 5) {
      const scale = id === 0 ? 0.68 : 0.79
      height *= scale
      radius *= scale
      x = 12 + (x - 12) * scale
    }
    if (x - radius < 10.5) return
    // Leave space for bleachers, gantries and turns marked with chevrons.
    const i = Math.min(gates.length - 1, Math.floor(d / gateSpacing))
    if (d - gates[i] < radius + (x - radius < 16 ? standLength + 8 : 9) ||
        (gates[i + 1] ?? length) - d < radius + 9) return
    if (foundations.some(d, side, radius + 1.6, (o, dz) => Math.hypot(dz, o.x - x) < radius + o.radius + 1.6))
      return
    const site = { d, side, kind, index, x, height, radius, flip: rand() < 0.5 }
    foundations.add(site)
    sites.push(site)
  }
  if (track.world) {
    // The stage leaves room for the grid and spectator terraces. Reserve
    // both the model footprint and its cast shadow before growing the banks.
    let i = 0
    for (const gate of gates) {
      let side = (rand() < .5 ? 1 : -1) * track.direction
      for (const offset of [38, 74, 119, 166, 213, 258]) {
        const d = gate + offset + Math.floor(rand() * 6) - 3
        if (d > length - 40) continue
        const seed = Math.floor(rand() * 0xffffffff) + 1
        const x = offset < 50 ? 31 : 24
        sites.push({ d, side, i, seed, kind: 'landmark', x, height: 20, radius: 13 })
        if (offset >= 74 && i % 2)
          sites.push({ d: d + 16, side: -side, i, seed, kind: 'garden', x: 17, height: 3, radius: 5 })
        i++
        side = -side
      }
    }
  } else if (id >= 3) {
    const sizes = [
      [12, 6, 12],
      [17, 6, 10],
      [9, 4, 23],
    ][id - 3]
    for (const side of sides) {
      for (let d = 5; d < length; d += 11 + Math.floor(rand() * 17)) {
        const index = rand() < 0.36 ? 2 : 0
        const h = sizes[index] * (0.69 + rand() * 0.62)
        reserve(d, side, 'garden', index, 12 + h * 0.5 + rand() * 5, h, 0.44 * h)
        if (rand() < 0.6)
          reserve(d + 12, side, 'garden', 1, 13 + rand() * 4, sizes[1] * (0.51 + rand() * 0.69), 2.1)
      }
      for (let d = 38; d < length; d += 16 + Math.floor(rand() * 21)) {
        const index = id === 5 ? 2 : 0
        const h = sizes[index] * (0.84 + rand() * 0.56)
        if (rand() > 0.32) reserve(d, side, 'garden', index, 27 + rand() * 8, h, h * 0.42)
      }
    }
  } else {
    const route = tours[id]
    const stops = alternate ? length / 100 : route.length
    for (let i = 0; i < stops; i++) {
      const d = i * 100 + 54 + Math.floor(rand() * 20)
      const side = -Math.sign(curve(track, d)) || (i % 2 ? 1 : -1) * track.direction
      const stop = route[i % route.length]
      const index = alternate && id < 2 ? Math.min(id, stop) : stop
      const h = scale[id][index] * (0.93 + rand() * 0.14)
      reserve(d, side, 'landmark', index, 14 + h * 0.5 + rand() * 3, h, h * 0.48)
      if (index === 0) continue
      if (id === 2 || (id === 1 && index === 2)) {
        const other = id === 2 ? 0 : 1
        const second = scale[id][other] * (0.72 + rand() * 0.23)
        reserve(d + 31, -side, 'landmark', other, 19 + second * 0.47, second, second * 0.46)
      }
    }
    // Break up the verges with clusters and open vistas. A single accent
    // such as a palm or a blossom tree anchors each group.
    for (const side of sides) {
      for (let d = 8; d < length; d += 26 + Math.floor(rand() * 28)) {
        const h = (id === 2 ? 9.7 : scale[id][0]) * (0.67 + rand() * 0.51)
        const x = 12 + h * 0.5 + rand() * 3.7
        if (rand() > 0.25) reserve(d, side, id === 2 ? 'garden' : 'landmark', 0, x, h, h * 0.42)
        const count = 2 + Math.floor(rand() * 4)
        for (let j = 0; j < count; j++) {
          const height = 1.55 + rand() * 2.43
          const index = id === 2 ? 1 + Math.floor(rand() * 2) : Math.floor(rand() * 3)
          reserve(d - 9 + j * 4, side, 'garden', index, 12.2 + rand() * 5, height, height * 0.44)
        }
      }
    }
    // Small undergrowth breaks up bare cuts at the lip of the verge.
    for (const side of sides) {
      for (let d = 18; d < length; d += 9 + Math.floor(rand() * 13)) {
        const cluster = rand()
        if (cluster < 0.18) continue
        const h = 1.4 + cluster * 1.85
        const x = 12.3 + rand() * 2.7
        const index = id === 2 ? 1 : Math.floor(rand() * 3)
        reserve(d, side, 'garden', index, x, h, 0.42 * h)
        if (cluster > 0.57)
          reserve(d + 4, side, 'garden', id === 2 ? 2 : (index + 1) % 3, x + 0.7, h * 0.77, 0.31 * h)
      }
      // Outcrops in the canyon and towers beyond the promenade leave a
      // clear gap between the near foliage and the distant skyline.
      if (id === 1 || id === 2)
        for (let d = 45; d < length; d += 97 + Math.floor(rand() * 83)) {
          const h = 18 + rand() * 12
          reserve(d, side, 'landmark', id === 1 ? 1 : 0, 36, h, h * 0.41)
        }
    }
  }
  // Broaden the bank to contain the full foundation of every structure.
  // Round off the shoreline over a generous approach on both sides.
  // Foundations extend to the base of the coral fans, elevated railway
  // and outer palace towers even if there are no trees along that bank.
  const shore = (alternate ? [23.5, 27, 26, 39, 27, 34] : [13.7, 46, 13.7, 20, 27, 34])[id]
  const ripple = id === 1 ? (alternate ? 11 : 0) : 1.7
  const minimum = Math.fround(shore - ripple), falloff = .016
  const widths = sides.map((side) => {
    const land = new Float32Array(length)
    for (let d = 0; d < length; d++) {
      land[d] = shore + ripple * Math.sin((tau * d * (alternate ? 9 : 5)) / length + side)
    }
    for (const site of sites)
      if (site.side === side) {
        const span = site.x + site.radius + 3.8
        // Stop where the rounded foundation falls below even the
        // narrowest part of the original shoreline.
        if (span <= minimum) continue
        const reach = Math.min(65, Math.ceil(site.radius + Math.sqrt((span - minimum) / falloff)))
        let d = mod(site.d - reach, length)
        for (let j = -reach; j <= reach; j++) {
          const distance = Math.max(0, Math.abs(j) - site.radius)
          land[d] = Math.max(land[d], span - distance * distance * falloff)
          if (++d === length) d = 0
        }
      }
    return land
  })
  const width = (z, side) => widths[side < 0 ? 0 : 1][mod(Math.floor(z), length)]
  const height = (z, side, x) => {
    const a = (tau * z) / length
    const near = 0.12 + 0.21 * Math.sin(a * 8 + side) + 0.12 * Math.sin(a * 17 + side)
    if (id === 2) return -0.22
    const ridge =
      id === 1 ? 0.065 + 0.057 * Math.sin(a * 6 + side) : 0.042 + 0.032 * Math.sin(a * 4 + side)
    return near + (x - vergeStart) * ridge
  }
  const edge = edgeProfile(track.circuit ?? id)
  return { width, height, edge, elevations: edge.seaLevel && track.height, sites: sites.sort((a, b) => a.d - b.d), gates }
}

// Wrap visible sites around the lap seam without moving a landmark into
// another camera's view or changing its scale.
const behind = (site, start, offset) => site.d + offset < start
export function visibleSites({ sites }, length, start, end, visit) {
  for (let lap = Math.floor(start / length); lap <= Math.floor(end / length); lap++) {
    const offset = length * lap
    const first = offset < start ? partitionPoint(sites, start, behind, offset) : 0
    for (let i = first; i < sites.length; i++) {
      const site = sites[i]
      const z = site.d + offset
      if (z > end) break
      visit(site, z)
    }
  }
}

// Material choices and cross sections at the open edge of each biome.
// Both racing surfaces and chasm walls close on these same shores.
const edges = circuits.map((_, course) => {
  if (routes[course].world) {
    // The texture follows the course, including the shared edge of
    // shortcuts. Save ocean and lava materials for real terrain patches.
    return { world: routes[course].world, course, taper: 11, verge: 6, tint: 0xffffff, beach: 6, beachTint: 0xffffff,
      floor: 6, shelf: -1.73, seaLevel: false }
  }
  const id = biomeFor(course)
  const oasis = course === 7
  const city=id===2, desert=id===1 || id===4, polar=id===3, fire=id===4
  return {
    taper: city?.9:desert?6.4:10.5,
    verge: polar?9:fire?10:desert?4:city?7:6,
    tint: city?0x524b86:0xfff8ed,
    beach: polar?9:fire?10:city?2:4,
    beachTint: city?0x494f90:0xf3daac,
    floor: oasis?5:fire?11:desert?4:city?5:3,
    shelf: oasis?-.9:desert?.16:-1.56,
    seaLevel: id===0 || polar
  }
})
export const edgeProfile = course => edges[course]

// Survey the slope in track space. Camera pitch and roll change the
// projected sea level, but should never make the grain slide along a bank.
export const bankLevel = ({ edge, elevations }, d) =>
  edge.shelf - (elevations ? elevations[mod(d, elevations.length)] : 0)
export const bankLength = (run, rise) => Math.sqrt(run * run + rise * rise)
// Pin the shoulder and waterline. Split the span by face length, but
// keep the near verge within half a mip level of its original density
// even when a cliff hides the beach. A divided bluff has its own cap.
export function bankScale(verge, beach, rise, shore = 1) {
  return Math.max(shore * Math.SQRT1_2, (verge + beach) / (verge + bankLength(beach, rise)))
}
export function bankLip(width, taper, rise) {
  const land = width - vergeStart
  return vergeStart + land * bankScale(land, taper, rise)
}

export function shorelinePoint(at, sea, profile, d, x, out) {
  const p=at(d,x,profile.shelf,out)
  if(profile.seaLevel)p[1]=sea
  return p
}

// Follow the same two slopes as the verge mesh. Extending the first
// incline past the edge of a narrow bank leaves roots above the shore.
export function bankPoint({ at, vergeAt = at, layout, sea }, d, x, out) {
  const side = Math.sign(x), radius = Math.abs(x)
  const width = layout.width(d, side)
  if (radius <= width) return vergeAt(d, x, layout.height(d, side, radius), out, width)
  const { edge } = layout
  const k = (radius - width) / edge.taper
  if (k >= 1) return shorelinePoint(at, sea, edge, d, x, out)
  const top = layout.height(d, side, width)
  if (!edge.seaLevel) return at(d, x, mix(top, edge.shelf, k), out)
  const root = at(d, x, top, out)
  root[1] = mix(root[1], sea, k)
  return root
}
