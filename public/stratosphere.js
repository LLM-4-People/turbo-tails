import {
  sky, channel, depth, airborne, skyLift, openEdge, jet, jetLift, jetRadius, jetHeight, streamGoal,
} from './branches.js'
import { roadHalfWidth } from './track.js'
import { guardRail, outerShore, shorelinePoint } from './environment.js'
import { rooted } from './landscape.js'
import { smooth, mod, sides, tau } from './math.js'

const white = 0xffffff, gold = 0xffa325, mint = 0x22fada, steel = 0x264476
const stone = [0x996d69, 0xcb572b, 0x281970, 0x76cafa, 0x332441, 0x74534a]
const cliffUV = [-1, 0, -1, 1]
const falls = [-46, 0, 0, -46, -43, -46]

// Use the same ease on the chase camera, the horizon and the distant ground.
export const skyView = (f, d) => f?.kind === sky ? smooth((depth(f, d) - 3) / 58) : 0

// The same bank of cloud brushes the wings and then the driver's visor.
export const cloudDeck = (f, d) => f?.kind === sky ? 1 - smooth(Math.abs(depth(f, d) - 23) / 17) : 0

// One terrain plane per view. The shader projects two layers onto it at
// different depths. Keep the plane out of the reflection and shadow passes.
const backdropAlpha = .64
function below({ quad }, world, p, f, height, id, t) {
  const z = 477, r = z * world.sideLimit * 1.16
  // Match the apparent floor speed to the distance travelled. Steering,
  // banking and changes in altitude all move the ground in parallax.
  const frame = world.frame(p.d)
  // Resolve the camera position in the original valley axes. The
  // bridge geometry and the ground shader must rotate around one eye.
  const across = world.orbit ? -frame.x * world.cos - frame.z * world.sin : -frame.x
  const along = world.orbit ? world.radius - frame.z * world.cos + frame.x * world.sin : 0
  const origin = p.d + along
  const top = [across * mapScale, origin * mapScale + f.phase * .39, .207 - frame.y * mapScale]
  quad([-r, .17 * z, z], [r, .17 * z, z], [r, -z * 2.8, z], [-r, -z * 2.8, z],
    white, -61, undefined, height * backdropAlpha, top)
  valley(quad, world, origin, f, top, height * backdropAlpha, id, t)
}

// The river and the little crossing below share world coordinates. Match
// the curvature in earthBelow so bridge piers also touch down at the edges.
const mapScale = .0017
const river = v => .14 * Math.sin(7.6 * v) + .052 * Math.sin(15.9 * v + 1.03)
const bridgeTint = [0xc63e29, 0x873729, 0x45cef9, 0xeaf9ff, 0x482b41, 0xd6ad52]
const distantUV = [-2, 0, -2, 1], windows = [-4, 0, -3, 1]
function valley(quad, world, station, f, origin, alpha, id, t) {
  const project = (x, h, z) => {
    x -= origin[0] / mapScale
    if (world.orbit) {
      const side = x * world.cos - z * world.sin
      z = x * world.sin + z * world.cos
      x = side
    }
    const curve = .021 - .054 * Math.min(2, (x / Math.max(1, z)) ** 2)
    return [x, h - origin[2] / mapScale + z * curve, z]
  }
  const face = (a, b, c, d, color, uv = distantUV) => quad(a, b, c, d, color, -61, uv, alpha)
  const crossing = f.start + 283 + 26 * f.shape - station
  if (id === 2) {
    for (let i = 0; i < 24; i++) {
      const z = f.start + 148 + i * 18 - station
      if ((!world.orbit && z < 57) || z > 434 || Math.abs(z - crossing) < 39) continue
      const seed = i * 17 + f.phase
      const x = 123 * Math.sin(seed)
      if (Math.abs(x - river(z * mapScale + origin[1]) / mapScale) < 29) continue
      const h = 16 + 28 * Math.cos(seed * .7) ** 2
      const tint = i % 2 ? 0x9734e5 : 0x263fc2
      const at = (u, v, k) => project(x + u * 7.5, h * v, z + k * 8)
      for (const s of sides)
        face(at(s,0,-1), at(s,0,1), at(s,1,1), at(s,1,-1), tint, windows)
      face(at(-1,0,-1), at(1,0,-1), at(1,1,-1), at(-1,1,-1), tint, windows)
      face(at(-1,1,-1), at(1,1,-1), at(1,1,1), at(-1,1,1), 0x6979df)
    }
  }
  if (!world.orbit && crossing < 32) return
  const middle = river(origin[1] + crossing * mapScale) / mapScale
  const at = (x, h, z = 0) =>
    project(middle + x * 1.27, h * 1.15, crossing + z + f.side * x * .39)
  const deck = x => 9 * smooth((134 - Math.abs(x)) / 59)
  const metal = bridgeTint[id]
  const cable = x => {
    const u = Math.min(Math.abs(x), 96 - Math.abs(x)) / 48
    return 13 + 21 * (f.shape === 1 ? u : u * u)
  }
  for (const s of sides) {
    const x = 48 * s
    for (const z of [-4,4])
      face(at(x-1.5,0,z), at(x+1.5,0,z), at(x+1,38,z), at(x-1,38,z), metal)
    face(at(x-1,36,-4), at(x+1,36,-4), at(x+1,36,4), at(x-1,36,4), metal)
  }
  const segment = world.compact ? 24 : 12
  for (let x = -144; x < 144; x += segment) {
    const u = x + segment, y = deck(x), v = deck(u)
    face(at(x,y,-4), at(u,v,-4), at(u,v,4), at(x,y,4), 0x536082)
    face(at(x,y,-4), at(u,v,-4), at(u,v-1.9,-4), at(x,y-1.9,-4), metal)
    if (x < -96 || x >= 96) continue
    const a = cable(x), b = cable(u)
    face(at(x,a,-4), at(u,b,-4), at(u,b+1.54,-4), at(x,a+1.54,-4), metal)
    if (!world.compact) face(at(x,y,-4), at(x+.67,y,-4), at(x+.67,a,-4), at(x,a,-4), metal)
  }
  for (let i = 0; i < (world.compact ? 5 : 9); i++) {
    const dir = i % 2 ? 1 : -1
    const x = dir * (mod(t * .27 + 29 * i + f.phase, 264) - 132)
    const y = deck(x), v = deck(x + 5), z = dir * 2
    const col = i % 3 ? white : 0xffba42
    face(at(x,y+2,z-1), at(x+5,v+2,z-1), at(x+5,v+2,z+1), at(x,y+2,z+1), col)
    face(at(x,y,z-1), at(x+5,v,z-1), at(x+5,v+2,z-1), at(x,y+2,z-1), col)
  }
}

// A tapered airfoil continues the guard rail past the bridge abutment.
// It leads the eye up into the climb or back to the landing lights.
function wingTip({ quad, billboard }, pt, accent, land, pulse, compact) {
  const step = compact ? 4 : 8
  const fin = (u, v, w = 0) => {
    const width = 1.57 - 1.19 * u
    const reach = (land ? 1 : -1) * (.74 * u + w * (1 - .77 * u))
    return pt(9.18 + 4.31 * u * u + width * v, 1.32 + 3.39 * u - 1.5 * v * u, reach)
  }
  const row = u => [fin(u, 0), fin(u, .16), fin(u, .49), fin(u, 1), fin(u, 0, .84)]
  let near = row(0)
  for (let i = 1; i <= step; i++) {
    const far = row(i / step)
    const edge = (a, b, color) => quad(near[a], far[a], far[b], near[b], color, -34)
    edge(0, 1, white)
    edge(1, 2, accent)
    edge(2, 3, steel)
    edge(0, 4, i === step ? white : 0x477fab)
    near = far
  }
  billboard(fin(1, .3), .72, .72, undefined, white, 1, -4)
  billboard(fin(1, .3), 4, 4, undefined, accent, pulse, -9)
  billboard(pt(9.42, 1.36), 4.2, 4.2, undefined, accent, .79, -9)
}

function apron(draw, { at, compact }, track, z, f, a, b, t, land) {
  const { quad, billboard, material } = draw
  const accent = land ? mint : gold
  const u0 = depth(f, z), u1 = depth(f, z + 3)
  const point = (x, u, y = 0) =>
    at(z + 3 * u, x + ((1 - u) * a.center + u * b.center), y + ((1 - u) * a.y + u * b.y))
  const ax = point(-8, 0), bx = point(8, 0), cx = point(8, 1), dx = point(-8, 1)
  // The original road continues onto the ramp, until the inset panels
  // cover it entirely. Identical points give both layers identical depth.
  if (Math.min(u0, u1) < 6)
    quad(ax, bx, cx, dx, white, material?.(track, z) ?? 0, [-8, z, 8, z + 3])
  const direction = land ? -1 : 1
  quad(ax, bx, cx, dx, accent, -61, [2, direction * u0, 18, direction * u1])
  const lip = u0 === 9 || u1 === 9
  const pulse = .59 + .4 * Math.sin(t * .115 - z * .74)
  const r0 = smooth(u0 / 9), r1 = smooth(u1 / 9)
  for (const s of sides) {
    // Pick up the curb, inward bevel and guard exactly at the seam. The
    // last section sweeps outward to carry the fin on its outer edge.
    const side = (x, y, tx = x, ty = y) => {
      const pos = (u, r) => point(s * (x + (tx - x) * r), u, y + (ty - y) * r)
      return [pos(0, r0), pos(1, r1), y]
    }
    let prev = side(8, 0)
    const band = (cur, color) => {
      quad(prev[0], cur[0], cur[1], prev[1], color, -11, [prev[2], z, cur[2], z + 3])
      prev = cur
    }
    band(side(8.19, .125), steel)
    band(side(8.74, .155, 8.88, .155), accent)
    band(side(guardRail, .1, 9.18, .14), steel)
    prev = side(guardRail, -1.85, 9.18, -1.5)
    band(side(guardRail, .29, 9.18, .48), steel)
    band(side(9.24, .41, 9.32, .57), white)
    band(side(9.24, .86, 9.32, 1.16), steel)
    band(side(9.35, .97, 9.46, 1.32), accent)
    band(side(9.69, .97, 10.75, 1.32), white)
    band(side(9.69, -1.85, 10.75, -1.5), steel)
    billboard(point(s * 8.5, .5, .24), 3.4, 2.11, undefined, accent, pulse, -9)
    if (!lip) continue
    const pt = (x, h, offset = 0) => point(s * x, (land ? 0 : 1) + offset, h)
    quad(pt(0, 0), pt(8, 0), pt(8, -1.5), pt(0, -1.5), steel, -34)
    quad(pt(8, 0), pt(9.18, .14), pt(9.18, -1.5), pt(8, -1.5), steel, -34)
    // Close the faces of the two guide rails above the exposed edge.
    quad(pt(9.18, 1.32), pt(10.75, 1.32), pt(10.75, -1.5), pt(9.18, -1.5), steel, -34)
    quad(pt(9.32, 1.14, -.004), pt(10.6, 1.14, -.004),
      pt(10.6, .63, -.004), pt(9.32, .63, -.004), accent)
    if (land) {
      quad(pt(0, -1.5), pt(9.18, -1.5), pt(5, -4.55, 1), pt(0, -5.1, 1), 0x163564, -34)
      quad(pt(9.18, -1.5), pt(10.75, -1.5), pt(6, -4.42, 1), pt(5, -4.55, 1), 0x163564, -34)
      quad(pt(0, -5.1, 1), pt(6, -4.42, 1), pt(5.29, -4.87, 2), pt(0, -5.55, 2), mint)
      quad(pt(0, -.19, -.004), pt(9.18, -.19, -.004),
        pt(9.18, -.36, -.004), pt(0, -.36, -.004), mint)
      for (let j = 0; j <= 4; j++) {
        const x = 1 + j * 1.8
        const lamp = pt(x, -.81, -.02)
        billboard(lamp, .65, .29, undefined, white, 1, -4)
        billboard(lamp, 2.2, 1.7, undefined, mint, .78 * pulse, -9)
      }
    }
    wingTip(draw, pt, accent, land, pulse, compact)
  }
}

// Sample the actual edge at the join, including the nearly level sea.
// Shoulders reach out by different amounts into the mist. Keep the short
// central overhang tucked underneath either runway at all cambers.
function escarpment(draw, world, id, f, t, launch) {
  const { quad, billboard, atlas } = draw, { at, layout, sea } = world
  const bank = layout.edge, city = id === 2
  const direction = launch ? 1 : -1
  const d = launch ? f.start : f.end, frame = world.frame(d)
  const center = at(d, 0)
  for (const s of sides) {
    const width = layout.width(d, s), extent = width + bank.taper
    const n = world.compact ? 4 : 8
    let left
    const column = (x, base) => {
      const edge = smooth((x - 9) / 8)
      const noise = Math.sin(f.phase + s * x * .52) + .81 * Math.sin(s * x * 2.41 + f.phase)
      const out = edge * (city ? 2 : 6 + 2 * noise), rise = edge * (city ? 0 : .89 * noise)
      const points = [], local = []
      const add = (r, h) => {
        const reach = direction * r
        points.push([base[0] + reach * frame.s, base[1] + h, base[2] + reach * frame.c])
        local.push([s * x, base[1] - center[1] + h, reach])
      }
      add(0, 0)
      add(out + 1, rise - .77 * (1 - edge))
      add(out + 3, city ? -1 : -3 + 1.18 * rise)
      add(out * 1.17 + 4, -8 + 2 * rise)
      add(out + 12, -57)
      if (left) for (let j = 1; j < points.length; j++) {
        quad(left.points[j-1], points[j-1], points[j], left.points[j], stone[id], -61, cliffUV, 1,
          left.local[j-1], local[j-1], local[j], left.local[j])
      }
      left = { points, local }
      return points[1]
    }
    column(0, center)
    column(9, at(d, s * 9))
    for (let j = 0; j <= n; j++) {
      const x = 9 + (width - 9) * j / n
      const crown = column(x, at(d, s*x, layout.height(d, s, x)))
      // Light the skyline of the city, or tuck an outcrop or shrub into
      // the outer edge. Embed its base into the slope, even on a bank.
      if ((j !== n / 2 && j !== n * .75) || x < 13) continue
      const scale = 2.7 + 1.15 * Math.abs(Math.sin(x + f.phase))
      if (city) {
        billboard(crown, scale * 2, scale, undefined, s > 0 ? 0x4ddfff : 0xf743dc, .86, -9)
      } else {
        const sprite = id < 3 ? atlas.foliage[id * 3 + (j === n / 2 ? 0 : 2)] :
          atlas.wilds[(id - 3) * 3 + (j === n / 2 ? 0 : 1)]
        const wind = id === 0 || id === 5 ? .027 * Math.sin(x + t * .051) : 0
        if (sprite) rooted(quad, at, layout, d + direction * 1.66, x * s, scale, scale, sprite,
          id < 3 ? .292 : .39, wind, -.31, world)
      }
    }
    column(extent, shorelinePoint(at, sea, bank, d, s * extent))
    column(outerShore, shorelinePoint(at, sea, bank, d, s * outerShore))
    // Billboards are camera-facing. Pull their plane ahead of both feet
    // of the cliff to avoid a sharp triangular slice through its mist.
    const mist = at(d + direction * 20, 27 * s, -9)
    mist[2] = Math.min(mist[2], frame.z - 22 - Math.abs(frame.s) * 37)
    cloud(draw, world, mist, 57, 23, 13 + s, .89)
  }
}

function cloud({ billboard }, world, pos, width, height, seed, alpha) {
  const [x, y, z] = pos
  if (z <= 3 || Math.abs(x) > z * world.sideLimit + width * .51 || y + height * .52 < -z * 2.6) return
  // The whole cloud is in one plane. Apply its close fade before
  // rasterisation so a nearly invisible wisp cannot fill a 4K screen.
  if (z < 11) alpha *= smooth((z - 3) / 8)
  const u = .37 * seed, v = .19 * seed
  billboard(pos, width, height, [u, v, u + .61, v + .43], white, alpha, -60)
}

// Convective towers pass on opposite sides of the aircraft. Low, thinner
// wisps are close enough to sweep past the wings on takeoff and descent.
function billows(draw, world, z, f, q, t) {
  if (f.end - z < 18) return
  const i = (z - f.start) / 3
  const gap = depth(f, z)
  const low = gap < 31
  const mist = gap < 40 && gap % (world.compact ? 12 : 9) === 0 ? cloudDeck(f, z) : 0
  const tower = i % 5 === 0 && (low || Math.cos(f.phase + i * .66) > -.63)
  const wisp = !low && i % 9 === 4
  if (!tower && !wisp && !mist) return
  const seed = f.phase + i * .71
  const gust = Math.sin(t * .007 + seed)
  const x = (i % 2 ? f.side : -f.side) * (25 + 8 * Math.sin(seed) + gust * 2)
  if (tower) {
    const width = 30 + 8 * Math.cos(seed)
    const y = (low ? -5 : -17) + 8 * Math.cos(seed * .64)
    cloud(draw, world, world.at(z, q.center + x, y), width, 19, seed, low ? .92 : .82)
    if (!world.compact)
      cloud(draw, world, world.at(z, q.center + 1.53 * x, y + 6), width * 1.58, 27, seed + .31, low ? .84 : .69)
    if (low || i % 3 === 0)
      cloud(draw, world, world.at(z, q.center - .15 * x, low ? -7 : -21), 41, low ? 12 : 15, seed + 8, .48)
  }
  if (wisp) {
    const y = q.y + 2 * gust + 3
    cloud(draw, world, world.at(z, q.center + x * .58, y), 18, 3.8, seed + 3, .49)
  }
  if (mist) {
    // A sloping, wind-swept cap. Keep its denser core beyond the wing
    // tips, with only the thin, broken fringe crossing the racing line.
    for (const s of sides) {
      const wind = Math.sin(seed + s * 2.3 + t * .014)
      const y = q.y + skyLift(f, z) + .13 + 1.7 * wind
      const center = q.center + s * (11.3 + 2 * gust) + 1.46 * wind
      cloud(draw, world, world.at(z, center, y), 26, 8, seed + 3 * s, mist * .66)
      if (!world.compact)
        cloud(draw, world, world.at(z - 1.7, center * .75, y + 2), 21, 2.4, seed - s, mist * .47)
    }
  }
}

// Different radial profiles give the same sweep a snowy arête, a deep
// caldera, a mesa or a glass spire. Coordinates sent to the material are
// local to the mountain so erosion and windows stay put in a banked turn.
function summit(draw, world, id, z, f, q, t, index) {
  const { quad, billboard, atlas } = draw
  const seed = index * 2.37 + f.phase
  const side = index % 2 ? f.side : -f.side
  const city = id === 2, ice = id === 3, fire = id === 4
  const r = (city ? 8 : 14) + Math.sin(seed) * 3
  const offset = side * (25 + r + 7 * Math.cos(seed))
  const h = q.y - 14 + 12 * Math.sin(seed * 1.3)
  const [x, y, a] = world.at(z, q.center + offset, h)
  if (a < -2 * r || a > 222 + 2 * r || Math.abs(x) > (a + r) * world.sideLimit + 2 * r) return
  const alpha = 1 - smooth((a - 130) / 92)
  const frame = world.frame(z)
  const point = ([u, v, w]) => [x + u * frame.c + w * frame.s, y + v, a + w * frame.c - u * frame.s]
  const face = (a, b, c, d, m = -61) =>
    quad(point(a), point(b), point(c), point(d), stone[id], m, cliffUV, m === -61 ? 1 : alpha, a, b, c, d)
  const n = city ? 8 : world.compact ? 9 : 14
  const layers = city ? [[1.18,-68],[1.16,-7],[1,-7],[1,0],[0,.04]] :
    [[1.85,-49],[1.21,-12],[.97,-4.5],[ice ? .31 : fire ? .44 : .67,0],[0,ice ? 4.7 : fire ? -1.7 : 1]]
  let prev
  for (const [radius, level] of layers) {
    const ring = []
    for (let j = 0; j < n; j++) {
      const theta = j * tau / n
      const twist = city ? 0 : .16 * Math.cos(j * 2.31 + seed) + .12 * Math.sin(j * 4.1 + level * .1)
      const size = r * radius * (1 + twist)
      const lift = level === 0 && !city ? Math.sin(j * 2.4 + seed) * (ice ? 2.8 : .83) : 0
      ring.push([Math.sin(theta) * size, level + twist * size * .63 + lift, Math.cos(theta) * size])
    }
    if (prev) for (let j = 0; j < n; j++) {
      const k = (j + 1) % n
      face(prev[j], prev[k], ring[k], ring[j])
    }
    prev = ring
  }
  if (falls[id] && (id !== 3 || index % 2)) {
    const lip = (s, width, level, distance) => [r * width * s, level, -r * distance]
    let left, right
    for (const [width, level, distance] of [[.071,.87,.13],[.12,.85,.62],[.14,-.25,.86],
      [.16,-4.8,1.15],[.1,-18,1.44],[.06,-34,1.73]]) {
      const u = lip(-1, width, level, distance), v = lip(1, width, level, distance)
      if (left) face(left, right, v, u, falls[id])
      left = u
      right = v
    }
  }
  // Cloud banks curl around the expanding foot of the mountain.
  const skirt = point([0, -22, -r * 1.67])
  skirt[2] = a - r * 2.04
  cloud(draw, world, skirt, r * 3.36, 21, seed + 4, .91)
  const flora = id < 3 ? atlas.foliage : atlas.wilds
  const village = id === 0 || id === 1 || id === 2
  const major = village ? atlas.places[id * 2 + (index % 2)] : atlas.wilds[(id - 3) * 3 + 2]
  const scale = r * (city ? 2.1 : ice ? .77 : 1.02)
  if (index % 2 || city || fire)
    billboard(point([0, scale * .32 + (ice ? 2 : 0), 0]), scale, scale, major, white, alpha, -10)
  if (!city) for (let j = 0; j < (world.compact ? 2 : 4); j++) {
    const u = Math.cos(seed + j * 2.47)
    const height = r * (.51 + .22 * Math.sin(j * 5 + seed))
    const sprite = id === 0 ? (j % 2 ? 0 : 2) : id % 3 * 3 + j % 2
    const pos = point([u * .42 * r, height * .33, Math.sin(seed + j * 2.47) * .31 * r])
    billboard(pos, height, height, flora[sprite], white, alpha, -10,
      id === 0 || id === 5 ? .04 * Math.sin(t * .041 + j) : 0)
  }
}

// Small thermals lift a loose formation alongside the driver. Leading
// feathers turn first, followed by the tips. Each bird spends part of a
// beat coasting and banks into the next rising column on its own timing.
const plumage = [0x9eb9cd, 0x78413c, 0, 0x8d9db8, 0x492746, 0xff633e]
function updraft({ quad }, world, id, z, f, t) {
  const size = world.compact ? 3 : 4 + f.shape
  const side = Math.sin(f.phase) < 0 ? f.side : -f.side
  for (let j = 0; j < size; j++) {
    const bank = f.phase + .009 * t + j * .69
    const d = z + j * 3.38 + 11 * Math.sin(bank)
    const line = channel(f, d, sky)
    const x = line.center + side * (16.6 + 2.61 * Math.sin(bank * 1.82) + 1.79 * (j % 2))
    const y = line.y + skyLift(f, d) + 2.1 + 2.7 * Math.sin(bank * 1.41 + j * 1.78)
    const pos = world.at(d, x, y)
    if (pos[2] < 1 || Math.abs(pos[0]) > world.sideLimit * pos[2] + 3.2) continue
    const beat = .22 * t + j * 4.3, lift = .12 + .78 * smooth(Math.cos(bank * 2.13) + .24)
    const lean = .41 * Math.cos(bank * 1.82)
    const frame = world.frame(d)
    const pt = (u, h, v) =>
      [pos[0] + u * frame.c + v * frame.s, pos[1] + h + u * lean, pos[2] + v * frame.c - u * frame.s]
    const breast = pt(0, -.2, .06), head = pt(0, .1, .69), tail = pt(0, .04, -.87)
    const bend = .28 + lift * Math.sin(beat) * .56
    const tip = bend - .19 + lift * Math.sin(beat - .89) * .67
    for (const s of sides) {
      const neck = pt(s * .13, .05, .21), back = pt(s * .13, -.14, -.38)
      const a = pt(s * .81, bend + .09, .26), b = pt(s * .86, bend - .13, -.22)
      const elbow = pt(s * 1.21, bend * .71 + tip * .29 + .056, .14)
      const end = pt(s * 1.84, tip, -.37)
      const joint = pt(s * 1.24, bend * .63 + tip * .37 - .09, -.21)
      quad(head, neck, back, breast, plumage[id])
      quad(breast, neck, back, tail, id === 4 ? gold : 0x40527a)
      quad(neck, a, b, back, plumage[id])
      quad(a, elbow, joint, b, plumage[id])
      quad(elbow, end, pt(s * 1.59, tip - .08, -.42), joint, id === 4 ? gold : 0x2e3860)
    }
  }
}

// Aircraft fly once past the course and fade into distant haze, leaving
// thinner wakes behind them. A second crossing can go the opposite way.
function traffic(draw, world, id, z, f, q, t) {
  const { billboard, atlas } = draw
  const first = z - f.start < 100
  const sign = first ? f.side : -f.side
  const u = f.phase + t * .012 + (z - f.start) * .029
  const pos = (dx, dy) => world.at(z, q.center + dx, q.y + dy)
  const city = id === 2
  const x = mod((u + 1.3) * 31, 194) - 97
  const fade = 1 - smooth((Math.abs(x) - 57) / 38)
  const altitude = offset => 20 + 3.1 * Math.cos(u - offset / 31) - 3 * smooth(Math.abs(x - offset) / 42)
  if (fade) {
    const bank = -sign * Math.sin(u) * .17
    billboard(pos(sign * x, altitude(0)), -10 * sign, 10, atlas.life[city ? 5 : 4], white, fade, -10, bank)
    for (let j = 0; j < 4; j++) {
      const back = 5.1 + 3.22 * j
      const tail = pos(sign * (x - back), altitude(back) - .59)
      if (city)
        billboard(tail, 9, 1.81 - .3 * j, undefined, 0xff63f4, (.88 - .2 * j) * fade, -9, bank)
      else
        cloud(draw, world, tail, 6, 1.39 + .57 * j, z + j + t * .003, (.62 - .15 * j) * fade)
    }
  }
  if (!city && id !== 4 && first) {
    const x = sign * (20 + 5 * Math.sin(u * .28))
    billboard(pos(x, 1 + 6 * Math.sin(u * .6)), 9, 9, atlas.life[0], white, 1, -10, Math.cos(u) * .032)
  }
}

// A bend can leave a light close to the lens when its road cell reaches
// the draw limit. Taper it with the same approach as the guide trail.
const guideFade = (p, z, reach) => smooth((reach - Math.abs(z - p.d)) / 23)

// Intermittent warning chevrons indicate precisely where the open edge
// starts. Their lamps switch to green while the recovery tether is live.
function markers({ quad }, { at, compact }, f, p, z, q, t) {
  const fade = guideFade(p, z, compact ? 110 : 172)
  if (!fade) return
  const open = openEdge(f, z)
  const tether = p.tether && p.route === sky
  const color = open ? (tether ? mint : 0xff314d) : 0xffd667
  const phase = .5 + .5 * Math.cos(z * .43 - t * .091)
  const y = q.y + skyLift(f, z) + .35
  for (const s of sides) {
    const x = q.center + s * q.scale * roadHalfWidth
    const pt = (u, h) => at(z, x + s * u, y + h)
    quad(pt(-.42, 1), pt(1.19, 1), pt(1.19, -1), pt(-.42, -1),
      color, -62, [-.42, 1, 1.19, -1], .94 * fade, [phase, 0, -1])
  }
}

// Every gold hoop and its trail use the physical jet at the simulation
// tick. Freezing cosmetic animation never changes the target coordinates.
function stream(draw, world, p, z, f, a, b, tick, t) {
  const { quad, billboard } = draw
  const i = (z - f.start) / 3
  const near = guideFade(p, z, world.compact ? 84 : 136)
  if (!near && i % 10 !== 0) return
  const ready = p.stream >= streamGoal && p.route === sky
  const color = ready ? mint : gold
  const row = (d, q) => {
    const x = q.center + jet(f, d, tick) * roadHalfWidth * q.scale
    const y = q.y + skyLift(f, d) + jetLift(f, d, tick)
    return (u, h) => world.at(d, x + u, y + h)
  }
  const low = row(z, a)
  if (i % 10 === 0) {
    // Analytic radii keep distant rings round at every resolution. The
    // normal varying carries the rotation of the three illuminated clips.
    const w = roadHalfWidth * a.scale * jetRadius * 1.46
    const h = jetHeight * 1.46
    const angle = z * .24 + t * .032
    const phase = [Math.cos(angle), Math.sin(angle), 1]
    const left = low(-w, 1.55), right = low(w, 1.55)
    // The projector limits camber outside the main verge. Keep the
    // aperture centred even when only one end crosses that limit.
    const y = low(0, 1.55)[1], tilt = (left[1] - right[1]) * .5
    const corner = (p, sign, h) => [p[0], y + sign * tilt + h, p[2]]
    quad(corner(left, 1, h), corner(right, -1, h), corner(right, -1, -h), corner(left, 1, -h),
      color, -62, [-1.46, 1.46, 1.46, -1.46], 1, phase)
  }
  if (!near) return
  // A thin moving filament below the centre of each opening. The glints
  // describe depth and speed without painting a surface under the wheels.
  const width = .32, high = row(z + 3, b)
  quad(low(-width, .22), low(width, .22), high(width, .22), high(-width, .22),
    color, -62, [-1, z, 1, z + 3], .77 * near)
  if (!world.compact || i % 2 === 0) {
    const spin = z * .75 - t * .026
    const glow = low(Math.sin(spin) * .67, .52 + .31 * Math.cos(spin))
    billboard(glow, .29, .29, undefined, 0xfffbcd, .96 * near, -4)
    billboard(glow, 1.23, 1.17, undefined, color, .86 * near, -9)
  }
}

export function skySection(draw, world, w, p, z, f, t) {
  const { id } = w.track
  const i = (z - f.start) / 3
  const a = channel(f, z, sky), b = channel(f, z + 3, sky)
  const h = skyView(f, p.d)
  if (h && world.flightBackdrop !== f) {
    world.flightBackdrop = f
    // The first road cell can lie at the far fade of a rear view.
    // The distant ground belongs to the entire viewport.
    if (world.orbit) draw.distance(0)
    below(draw, world, p, f, h, id, t)
    if (world.orbit) draw.distance(z - p.d)
  }
  if (depth(f, z + 1.5) < 9)
    apron(draw, world, w.track, z, f, a, b, t, z >= f.end - 9)
  if (z === f.end - 3 || (world.orbit && z === f.start))
    escarpment(draw, world, id, f, t, z === f.start)
  if (airborne(f, z) > .2) {
    stream(draw, world, p, z, f, a, b, w.tick, t)
    if (i % 5 === 0) markers(draw, world, f, p, z, a, t)
  }
  const index = Math.floor(i / 16)
  if (i % 16 === 8 + Math.round(3 * Math.sin(f.phase + index * 2.74)) && depth(f, z) > 16)
    summit(draw, world, id, z, f, a, t, index)
  if (i === 20 || i === 64) traffic(draw, world, id, z, f, a, t)
  // Emit from the forward edge of the formation. The last pair can be
  // 28 m ahead of its origin when the chase camera passes underneath.
  if (id !== 2 && i === 44 + f.shape * 6) updraft(draw, world, id, z - 30, f, t)
  billows(draw, world, z, f, a, t)
}

export const stratosphereMaterial = `
// @glsl
// The valley is projected at roughly 145 m below a level flight. Erode the
// ridges around a meandering river, then shade the height field in screen
// space. The second, closer cloud layer moves past the ground in parallax.
vec3 earthBelow(vec2 ray) {
  vec2 pos = normal.xy;
  vec2 heading = vec2(-trackForward.x,trackForward.y) + ray.x * trackForward.yx;
  vec2 ground = heading * (normal.z / max(.087,ray.y));
  vec2 cell = pos + ground;
  vec2 ridges = texture(weatherField,cell).rg;
  float bank = cell.x-.14*sin(7.6*cell.y)-.052*sin(15.9*cell.y+1.03);
  float width = .011+.021*ridges.g;
  float aa = clamp(fwidth(bank)*.69,.0006,.037);
  float hill = smoothstep(width,width+.089,abs(bank));
  vec2 crag = cell-ground*(.24*(ridges.r-.43)*hill*smoothstep(.19,.57,ray.y));
  vec2 detail = texture(weatherField,crag*3.59+ridges*.23).rg;
  vec2 grain = texture(weatherField,crag*15.7+detail*.21).rg;
  float altitude = ridges.x*.68 + detail.y*.25 + grain.y*.07;
  float coast = smoothstep(.455,.535,altitude);
  float shore = abs(bank)+(grain.x-.5)*.007-width;
  float channel = 1.-smoothstep(-aa,aa+.002,shore);
  float shelf = 1.-smoothstep(.002,.014+aa,abs(shore));
  float height = altitude*(.32+.68*hill);
  vec2 slope = vec2(dFdx(height),dFdy(height))/max(fwidth(cell),vec2(.0005));
  float relief = .56 + ridges.y*.41 + grain.x*.21 + .22*clamp(dot(slope,vec2(-.19,.08)),-1.,1.);
  vec3 stream = mix(vec3(.025,.25,.47),vec3(.04,.77,.83),detail.x);
  vec3 land;
  if(circuit==0) {
    vec3 lagoon = mix(vec3(.015,.15,.52),vec3(.03,.88,.86),smoothstep(.33,.48,altitude));
    vec3 island = mix(vec3(1.,.91,.6),mix(vec3(.27,.67,.23),vec3(.04,.32,.31),ridges.y),
      smoothstep(.482,.53,altitude));
    float sparkle = smoothstep(.62,.79,grain.g)*exp(-2.3*sq(ray.x-lightDir.x));
    land = mix(lagoon+sun*.39*sparkle,island*relief,coast);
    land += shelf*vec3(.33,.26,.16);
  } else if(circuit==1) {
    float terrace = .13*sin(height*91.+ridges.y*4.);
    land = mix(vec3(1.,.67,.27),vec3(.66,.18,.11),coast)*relief*(.9+terrace);
    land += vec3(.29,.18,.02)*shelf;
  } else if(circuit==2) {
    // Roofs, façades, lighted windows and a second, lower street grid.
    vec2 block = mat2(21.,9.,-9.,21.)*cell;
    vec2 p = fract(block)-.5;
    vec2 ext = abs(p);
    float stable = 1.-smoothstep(.045,.41,length(fwidth(block)));
    float floorCount = textureLod(weatherField,(floor(block)+.5)*.137,1.).r;
    float tower = 1.-smoothstep(.35,.41,max(ext.x,ext.y));
    float roof = smoothstep(-.31,.01,p.y-.36*floorCount+.19);
    float window = smoothstep(.13,.26,grain.g-.32);
    vec3 neon = mix(vec3(.07,.75,1.),vec3(.98,.18,.69),smoothstep(.37,.66,detail.y));
    vec3 glass = vec3(.04,.017,.16)+neon*window*.67;
    vec3 top = vec3(.09,.11,.31)+neon*floorCount*.35;
    float lane = smoothstep(.43,.487,max(ext.x,ext.y));
    vec3 avenue = vec3(.026,.048,.18)+neon*lane*(.16+.61*grain.y);
    land = mix(vec3(.14,.14,.36)+neon*.1,mix(avenue,mix(glass,top,roof),tower),stable);
    stream = vec3(.025,.08,.27)+neon*detail.x*.37;
    land += shelf*neon*.45;
  } else if(circuit==3) {
    land = mix(vec3(.06,.33,.54),vec3(.52,.84,.99),coast);
    land = mix(land,vec3(.83,.94,1.)*relief,smoothstep(.48,.59,altitude));
    land += .22*shelf;
    stream *= vec3(.64,.68,.92);
  } else if(circuit==4) {
    land = mix(vec3(.12,.07,.18),vec3(.44,.11,.07),ridges.y)*relief;
    land += vec3(.88,.18,.021)*(1.-smoothstep(.003,.019,abs(altitude-.54)));
    stream = vec3(1.,.26,.0)+vec3(.3,.53,.07)*grain.g;
    land += vec3(.87,.105,.0)*shelf;
  } else {
    land = mix(vec3(.035,.23,.26),vec3(.23,.64,.19),coast)*relief;
    land += vec3(.19,.18,.02)*smoothstep(.61,.74,detail.x);
    stream += vec3(.12,.18,.17);
  }
  land = mix(land,stream,channel);
  // Tiny headlights follow the canyon and city roads. The same clock
  // moves boats through the delta, leaving white wakes in the fjords.
  float car = fract(cell.y*31.-clock*.008);
  float light = 1.-smoothstep(.02,.11,abs(car-.5));
  float stable = 1.-smoothstep(.002,.014,aa);
  if(circuit==1 || circuit==2) {
    float lane = 1.-smoothstep(.002,.004+aa,abs(bank-.049-.011*sin(cell.y*9.)));
    vec3 road = circuit==2 ? vec3(.37,.18,.64) : vec3(.23,.13,.16);
    land = mix(land,road+vec3(1.,.89,.49)*light*1.4,lane*stable);
  }else if(circuit==0 || circuit==3) {
    float wake = abs(abs(bank)-.004*(1.-car));
    float foam = 1.-smoothstep(.0005,.0016+aa,wake);
    land += (foam*car*.54+light*channel*.19)*stable;
  }
  vec2 wind = vec2(clock*.0001,0.);
  vec2 floorMist = texture(weatherField,pos*1.68 + ground*.69 + wind).rg;
  float cloud = smoothstep(.52,.676,floorMist.x*.72 + floorMist.y*.28);
  vec3 cap = mix(haze*.7,vec3(.84,.92,1.)+sun*.14,floorMist.y);
  if(circuit==2)cap *= vec3(.62,.49,.94);
  land *= .86+.21*detail.x;
  land = mix(land,cap,cloud*.81);
  land = mix(haze,land,.88*smoothstep(.035,.44,ray.y));
  return mix(land,mistColor,.55*front.y);
}

vec4 peakSurface(vec4 c) {
  vec3 n = normalize(cross(dFdx(view),dFdy(view)));
  if(dot(n,view)>0.)n = -n;
  vec2 p = vec2(normal.x+.58*normal.z,normal.y);
  vec2 map = normal.xz*.047+normal.y*vec2(.021,.031);
  vec2 moss = texture(weatherField,map).rg;
  float dust = tile(7,p*.072+normal.z*.013).g-.42;
  float ledge = normal.y + 10.*(moss.r-.52) + 4.*dust;
  float key = saturate(dot(n,lightDir));
  vec3 light = vec3(.61,.62,.74)+sun*(.13+key*.62);
  vec3 col = c.rgb;
  if(circuit==0 || circuit==5) {
    vec3 stone = mix(vec3(.18,.16,.27),vec3(.68,.51,.34),moss.y);
    vec3 leaves = tile(6,map*1.25).rgb;
    vec3 trees = mix(vec3(.03,.21,.19),vec3(.41,.73,.086),moss.g)*(.39+1.58*leaves.g);
    col = mix(stone,trees,smoothstep(-8.,-2.,ledge+3.*n.y));
  }else if(circuit==1) {
    float band = sin(ledge*.53 + normal.y*1.92);
    col = mix(col,vec3(1.,.57,.17),smoothstep(-6.,1.,ledge));
    col *= .93 + .12 * band + .07 * sin(ledge*3.);
  }else if(circuit==2) {
    vec2 window = vec2(normal.x+normal.z,normal.y)*vec2(.85,1.21);
    vec2 cell = abs(fract(window)-.5);
    float lit = 1.-smoothstep(.24,.42,max(cell.x,cell.y));
    float trim = 1.-smoothstep(.1,.25,abs(normal.y+.37));
    vec3 sky = environmentMap(reflect(normalize(view),n));
    vec3 neon = mix(vec3(.12,.83,1.),vec3(.98,.23,.84),moss.y);
    col = col*.54 + sky*.48 + neon*(trim+lit*smoothstep(.42,.6,moss.x));
  }else if(circuit==3) {
    col = mix(vec3(.13,.38,.68),vec3(.39,.81,.93),moss.y);
    col = mix(col,vec3(.93,.97,1.),smoothstep(-8.,1.,ledge+4.*n.y));
  }else{
    col += smoothstep(.21,.29,dust)*vec3(.59,.044,.0);
    col += vec3(.74,.13,.017)*smoothstep(-3.,.4,ledge);
  }
  col *= light * (.93 + dust*.59);
  float mist = .84*smoothstep(42.,193.,view.z) + .56*smoothstep(8.,46.,-normal.y);
  col = mix(col,mix(haze,mistColor,front.y*.72),min(.94,mist));
  float veil = max(smoothstep(21.,48.,-normal.y),smoothstep(43.,82.,abs(normal.x)));
  float alpha = c.a*(1.-veil)*(1.-smoothstep(130.,222.,view.z));
  if(alpha<.01)discard;
  return vec4(col,alpha);
}

// Panel coordinates are in metres. The inset grows out of a pair of skids
// cut into the track, then covers the width of the cantilever. Keep the
// concrete and the aircraft in the same pool of light.
vec4 runway(vec4 c) {
  float x = abs(uv.x-10.);
  float end = abs(uv.y);
  float along = uv.y<0. ? 9.-end : end;
  vec2 p = vec2(x,along);
  vec2 aa = clamp(fwidth(p),vec2(.008),vec2(.22));
  float grain = tile(0,p*vec2(.7,.21)).g-.46;
  float wear = tile(7,p*.21).g-.46;
  float plate = smoothstep(.05,4.7,end+.18*grain);
  vec2 seam = abs(fract(p*vec2(.5,.667)+.5)-.5)*vec2(2.,1.5);
  float joint = min(seam.x,seam.y);
  float detail = 1.-smoothstep(12.,55.,view.z);
  float shade = sunlight(view);
  vec3 body = mix(vec3(.092,.138,.247),haze,.126+wear*.24);
  body += grain*.24+.095*sun*smoothstep(.35,.94,view.x/view.z);
  body *= 1.-detail*.53*(1.-smoothstep(.0,.048,joint));
  body += detail*sun*.069*(1.-smoothstep(.0,.025,abs(joint-.06)));
  body *= (.64+.35*shade)*(.65+.35*smoothstep(.0,.83,8.-x));
  float wing = along+.23*x;
  float lane = abs(mod(wing-.62,2.5)-1.25);
  float delta = max(lane-.37,max(x-6.27,wing-8.5));
  float arrow = 1.-smoothstep(-aa.y,aa.y,delta);
  float pulse = .5+.5*cos(along*.82-clock*.146);
  float core = 1.-smoothstep(.04,.13+aa.y,lane);
  vec3 light = mix(c.rgb,vec3(.99,1.,.92),core*.53+pulse*.12);
  float edge = abs(x-7.28);
  float stripe = 1.-smoothstep(.114,.139+aa.x,edge);
  light = mix(light,vec3(.73,.92,.99),stripe);
  float lighted = max(arrow,stripe);
  float flare = exp(-4.7*abs(min(delta,edge)));
  body += c.rgb*flare*(.19+.23*pulse);
  vec3 surface = mix(body,light*(.71+.36*pulse+.22*grain+.19*shade),lighted);
  float veil = smoothstep(16.,181.,view.z);
  return vec4(mix(surface,haze,veil),c.a*max(plate,lighted*smoothstep(.07,.49,end)));
}

vec4 upperAir(vec4 c) {
  if(uv.x>1.5)return runway(c);
  if(uv.x<-1.5) {
    if(uv.x<-2.5) {
      vec2 window = uv*vec2(5.,9.);
      vec2 w = smoothstep(vec2(.48),vec2(.74),fract(window));
      float lit = mix(w.x*w.y,.16,smoothstep(.28,.81,length(fwidth(window))));
      c.rgb = c.rgb*(.31+.27*uv.y)+vec3(.62,.77,1.)*lit;
    }
    float air = .12+.68*smoothstep(170.,444.,view.z);
    return vec4(mix(c.rgb,haze,air),c.a*(1./${backdropAlpha})*(1.-smoothstep(350.,438.,view.z)));
  }
  if(uv.x<0.)return peakSurface(c);
  vec2 ray = vec2(view.x,-view.y)/view.z;
  ray.y += .021-.054*min(2.,ray.x*ray.x);
  return vec4(earthBelow(ray), c.a * (1./${backdropAlpha}) * smoothstep(-.13,.045,ray.y));
}
// @endglsl
`
export const cloudMaterial = `
// @glsl
vec4 cloudSurface(vec4 c,int m) {
  if(m==-60) {
    vec2 p = 2.*normal.xy-1.;
    float rr = dot(p,p);
    if(rr>=1.)discard;
    vec2 drift = vec2(clock*.00017,-clock*.00009);
    vec2 vapour = texture(weatherField,uv+drift).rg;
    float fringe = texture(weatherField,uv*2.83+vapour*.27+drift).g;
    // The billow's crown, shoulders and thin skirt catch different
    // amounts of sunlight. Turbulence breaks up the silver lining.
    vec2 body = p + .39*(vapour-.5);
    float head = .91-sq(body.x*1.84)-sq((body.y-.14)*1.17);
    float lobes = .71-sq((abs(body.x)-.46)*1.83)-sq((body.y+.14)*1.49);
    float skirt = .57-sq(body.x)-sq((body.y+.44)*1.85);
    float shape = max(head,max(lobes,skirt));
    float density = shape + dot(vapour-.5,vec2(1.02,.63)) + (fringe-.5)*.72;
    float softness = smoothstep(-.25,.38,density)*(1.-smoothstep(.7,1.,rr));
    float light = saturate(.45 + p.y*.49 + p.x*lightDir.x*.29 + (vapour.g-.48)*1.44 + (fringe-.5)*.49);
    light += .13*(smoothstep(-.09,.19,head)-smoothstep(.06,.61,lobes));
    vec3 shade = mix(vec3(.22,.29,.5),haze,.52);
    vec3 high = mix(vec3(.81,.89,.97),haze,.18)+sun*.11;
    vec3 col = mix(shade,high,light);
    col += (1.-smoothstep(.13,.51,density))*sun*(.12+.39*light);
    if(circuit==2)col *= vec3(.61,.5,.85);
    col = mix(col,mistColor,.43*front.y)+front.w*.27;
    return vec4(col,c.a*softness);
  }
  if(normal.z<-.5) {
    // A luminous, inward-facing flight marker. Keep the cap round
    // and compensate for the LED shrinking below a pixel in the distance.
    vec2 p = vec2(uv.x,abs(uv.y))-vec2(.15,0.);
    vec2 arm = vec2(.48,.59);
    float u = saturate(dot(p,arm)/dot(arm,arm));
    float d = length(p-arm*u);
    float aa = clamp(fwidth(d),.015,.19);
    float bar = 1.-smoothstep(.1,.155+aa,d);
    float gleam = exp(-6.*d);
    vec3 led = c.rgb+vec3(.89,.74,.34)*gleam*(.17+.5*normal.x);
    float fade = 1.-smoothstep(71.,145.,view.z);
    return vec4(led,c.a*fade*saturate(bar+.8*gleam));
  }
  if(normal.z>.5) {
    float r = length(uv);
    float aa = clamp(fwidth(r),.003,.08);
    float d = abs(r-1.);
    if(d>.45)discard;
    vec2 v = uv/max(.1,r);
    vec2 triple = v*vec2(4.*v.x*v.x-3.,3.-4.*v.y*v.y);
    float clip = smoothstep(.79,.92,dot(triple,normal.xy));
    float trim = abs(r-1.186);
    float outer = clip*(1.-smoothstep(.028,.048+aa,trim));
    float band = 1.-smoothstep(.041,.065+aa,d);
    float glow = exp(-12.*d);
    float core = 1.-smoothstep(.005,.029+aa,d);
    vec3 rim = mix(c.rgb,vec3(1.,1.,.85),core*.86+clip*.11);
    float border = smoothstep(.04,.071,d)*(1.-smoothstep(.08,.107+aa,d));
    rim = mix(rim,c.rgb*.32,border*.81);
    rim += glow*vec3(.21,.14,.045)+outer*.41;
    float fade = smoothstep(1.1,3.6,view.z)*(1.-smoothstep(57.,197.,view.z));
    return vec4(rim,c.a*fade*saturate(band+outer+glow*.71+border*.71));
  }
  float line = 1.-smoothstep(.0,.98,abs(uv.x));
  float wave = .5+.5*cos(uv.y*.83-clock*.16);
  return vec4(c.rgb+line*wave*.44,c.a*line*(.32+.68*wave));
}
// @endglsl
`
