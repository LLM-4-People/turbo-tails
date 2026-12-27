import { daylight } from './vista.js'
import { branchStage } from './world-art.js'
import { vectorAt } from './mesh.js'
import { channel, cutBridge, cutEdge, cutEdgeDepth, depth, express, routeLength, scenic } from './branches.js'
import { archFloor, bankLength, bankLevel, bankScale, environment, guardRail, outerShore, projectedStrip } from './environment.js'
import { emblem } from './pickups.js'
import { spire } from './expansion.js'
import { footprint, rooted } from './landscape.js'
import { clamp, mix, sides, smooth } from './math.js'
import { surface } from './monuments.js'
import { roadHalfWidth } from './track.js'
import { instanceBy } from './instance.js'
import { shortcutStatus } from './shortcut.js'
import { drawHatch, shortcutGate } from './shortcut-art.js'

// Terrain follows the same pair of splines used for driving and collision.
// Cache the survey in road coordinates, never in either driver's view.
const surveyKey = Symbol('fork survey')
const forkKey = Symbol('fork projection')
const white = 0xffffff
const rails = [0, 9]
// The broad panels retain the inner shoulder and the top of the beam
// at every range. End a bevel on a shared anchor at each change of detail.
const shoulder = [0, 0, 2, 2, 5, 5, 7, 7, 8]
const broad = shoulder.concat(shoulder.map(i => i + 9))
const beveled = broad.map((_, i) => i)
const inland = [0, 0, 0],
  surf = [1, 0, 0]
const gold = 0xffc02c,
  mint = 0x36ffdd
const wallMaterial = [-48, -32, -48, -41, -42, -48]
const rock = [-32, -32, -34, -41, -42, -44]
const cliff = [0xb38a61, 0xe4864b, 0x272553, 0x409bd8, 0x674459, 0x785032]
const trim = [0xffedce, 0xffbc69, 0x79efff, 0xebffff, 0xf29862, 0xfae68b]
const crown = [0x699b3b, 0xffb462, 0x8464f4, 0xbce6ff, 0x655470, 0x679937]
const canopy = [-44, -32, -34, -41, -42, -44]
const height = [19, 25, 28, 26, 24, 22]
// The crown is a half-section from centre to cable saddle. Continue
// down both legs to the edge of the deck, then bolt on the stays.
const spans = [
  { saddle: 17, color: 0xfff4de, crown: [[0, 8], [0.34, 7.4], [0.68, 5.4], [0.91, 2.7]] },
  { saddle: 14, color: 0xbc462a, crown: [[0, 5], [0.58, 5]] },
  { saddle: 16, color: 0x723ccc, crown: [[0, 6], [0.44, 6], [0.67, 3.6], [0.89, 3.6]] },
  { saddle: 18, color: 0xa7dcff, crown: [[0, 13], [0.58, 5.1]] },
  { saddle: 20, color: 0x8b3c40, crown: [[0, -3.4], [0.52, -2.5], [0.91, 2.9]] },
  { saddle: 15, color: 0xb36633, crown: [[0, 5], [0.42, 5.3], [0.76, 3.4], [0.94, 1.2]] },
]
const railOffset = guardRail - roadHalfWidth
const ridgeStart = railOffset + 0.58

// Each road carries its own odometer. Round only the extra distance
// to whole dash periods so the paint meets the main road at both ends.
export const dashSpacing = 11, dashLength = 4, laneMark = 2.68
function marking(f, route) {
  const metres = routeLength(f, route)
  const span = f.end - f.start
  const repeats = Math.round((metres - span) / dashSpacing)
  const scale = (span + repeats * dashSpacing) / metres
  return d => f.start + routeLength(f, route, f.start, d) * scale
}

function slice(f, d, id, layout, bankLimit, cut, detour) {
  const fast = channel(f, d, express),
    wide = channel(f, d, scenic)
  const gap = (fast.center - wide.center) * f.side - (fast.scale + wide.scale) * roadHalfWidth
  const open = Math.min(1, Math.max(0, gap / (2 * ridgeStart)))
  const span = Math.max(0, gap - 2 * ridgeStart)
  const rise = smooth(span / 17)
  const near = smooth(depth(f, d) / 54)
  const swell = Math.sin(f.phase + 0.091 * d)
  const ripple = Math.cos(0.219 * d + f.phase)
  const profile = layout.edge
  const level = bankLevel(layout, d)
  const toe = fast.center - f.side * (fast.scale * roadHalfWidth + ridgeStart * open)
  const spur = Math.cos(0.047 * d - f.phase)
  const spine = toe - f.side * Math.min(span * 0.53, 22 + 3.2 * spur + 2.1 * ripple)
  const peak = Math.max(fast.y, wide.y) + rise * height[id] * (0.87 + 0.31 * spur + 0.22 * swell + 0.087 * ripple)
  const station = d - 3 * Math.round((f.start + f.end) / 6)
  const pier = 39 + 3 * f.shape
  const a = Math.abs(station)
  // Even a short, asymmetric bend needs an open basin at midspan.
  // Taper the clearance to zero at the two piers.
  const reserve = 20.5 * smooth(1 - a / pier)
  const mast = a === pier
  const bridge = smooth((depth(f, d) - 27) / 33)
  const { saddle } = spans[id]
  const cable = a < pier
    ? 2.35 + (saddle - 2.35) * (a / pier) ** 2
    : saddle * Math.max(0, 1 - (a - pier) / 42)
  const exposed = cutBridge(f)
  const drop = !!cutEdge(f, d)
  const chasm = exposed ? smooth((depth(f, d) - cutEdgeDepth + 39) / 27) : 0
  const vault = exposed
    ? depth(f, d) === cutEdgeDepth - 42
    : station === -54 + 6 * f.shape || (!f.shape && station === 36)

  function arm(q, shortcut) {
    const s = shortcut ? f.side : -f.side
    const w = q.scale * roadHalfWidth
    const x = s * q.center + w
    const { y } = q
    const v = []
    function point(u, h, sea = 0) {
      v.push([u, h, d, sea])
    }
    // The inner curbs grow from the painted seam. Only install a full
    // height barrier once there is space for both crash beams.
    function rail(side, k) {
      const lift = smooth((k - 0.7) / 0.3)
      const pt = shortcut && drop && side === s
        ? (u) => point(q.center + side * (w + 0.48 - 0.08 * (u - 0.48)), y - 0.62 * (u - 0.48))
        : (u, h) => point(q.center + side * (w + u * k), y + h * lift)
      pt(8 - roadHalfWidth, 0)
      pt(0.67, 0.125)
      pt(railOffset, 0.105)
      pt(railOffset, 0.32)
      pt(railOffset + 0.13, 0.43)
      pt(railOffset + 0.13, 0.86)
      pt(railOffset + 0.24, 0.97)
      pt(ridgeStart, 0.97)
      pt(ridgeStart, 0.038)
    }
    rail(s, 1)
    rail(-s, open)
    // Pull the escarpment towards the short road. On the opposite face
    // the valley widens into a basin below the suspension bridge.
    const inside = v[17][0]
    const width = Math.abs(spine - inside)
    const toeWidth = Math.min(17 + 3.5 * ripple, Math.max(0, width - reserve))
    const bank = shortcut ? 0.79 + 0.058 * swell : Math.min(0.73, toeWidth / (width || 1))
    const basin = bridge * rise
    const floor = shortcut ? y + rise * (0.66 + 0.36 * swell) : y - 14 * basin
    const wall = peak - floor
    point(mix(spine, inside, bank), floor + 0.038 * open)
    point(mix(spine, inside, bank * (0.82 + 0.075 * ripple)), floor + wall * (0.36 + 0.083 * swell))
    point(mix(spine, inside, bank * (0.54 + 0.097 * swell)), floor + wall * (0.84 + 0.074 * ripple))
    point(spine, peak + 0.038 * open)

    // Match the main road's verge, beach and sea exactly at both mouths.
    // The outside of the cut rises into a second bluff. The longer way
    // opens out over a low foreshore beneath the bridge.
    const verge = layout.width(d, s)
    const high = layout.height(d, s, verge)
    const fall = shortcut ? chasm : bridge
    const gorge = shortcut ? 22 : 14
    const shore = mix(17 + 3.6 * swell, 3, fall)
    const bluff = shortcut ? 11 + 4.7 * swell + 2.3 * ripple + 2.6 * spur : 0.81 + 0.54 * swell
    const ledge = y + mix(bluff, -gorge, fall)
    const sea = profile.seaLevel ? 1 - near : 0
    const run = Math.max(0, verge - 9)
    const edge = x + mix(9 - roadHalfWidth, shortcut && drop ? 0.32 : ridgeStart, near)
    point(s * edge, y + mix(layout.height(d, s, 9), mix(0.038, -1.41, fall), near))
    point(
      s * (edge + mix(run, mix(4.9 + 1.2 * swell, 0.3, fall), near)),
      y + mix(high, mix(0.67, -gorge, fall), near)
    )
    point(s * (edge + mix(run, shore * 0.65, near)), mix(high + y, ledge, near))
    point(s * (edge + mix(run, shore, near)), mix(high + y, ledge + 0.51 * (1 - fall), near))
    const beach = edge + mix(run + profile.taper, shore + 4, near)
    const bottom = mix(profile.shelf, y - mix(2, gorge, fall), near)
    point(s * beach, bottom, sea)
    const origin = x - roadHalfWidth
    // On the approach to a bridge the horizontal run contracts to 30 cm
    // while the bank drops several storeys. Unroll that face separately
    // from the valley floor, which keeps its own shoreline coordinates.
    const land = s * v[25][0] - edge
    const scale = bankScale(land, beach - edge - land, v[25][1] - mix(bottom, level, sea), 1 - near)
    const span = s * v[23][0] - edge
    const face = bankLength(span, v[23][1] - v[22][1])
    const slope = s * (edge - origin + mix(span * scale, face, near))
    const lip = s * (edge - origin + land * scale)
    const cap = s * (edge - origin + (s * v[24][0] - edge) * scale)
    point(s * (origin + outerShore), bottom, sea)
    if (!shortcut) {
      point(inside, y + 0.038 * open - 1.4 * basin)
      point(inside - s * Math.min(0.47, 0.11 * width), floor)
    } else if (exposed) {
      // Return to the same waterline as the outlying islands before
      // reaching their bases, even when the shortcut climbs above them.
      point(s * Math.max(49, beach + 1), mix(bottom, profile.shelf, chasm), profile.seaLevel ? chasm : 0)
    }
    // At the bank limit the driver's lateral slope goes flat. A single
    // chord between the curbs can pass above the tyres by 40 cm here.
    // Add a shared corner at that crease and interpolate the road UV.
    const inner = s * v[9][0],
      outer = s * v[0][0]
    // Expand the markings with the driving lane. The median opens much
    // sooner and would squeeze both stripes sideways at the split.
    const u = -s * 8 * q.k
    const fold = bankLimit <= inner ? 9 : bankLimit < outer ? v.length : 0
    const uFold =
      fold === 9 ? u : fold === 0 ? s * 8 : mix(u, s * 8, (bankLimit - inner) / (outer - inner))
    if (fold === v.length) point(s * bankLimit, y)
    const material = id === 2 ? 2 : shortcut ? 0 : id === 5 || id === 0 ? 1 : 7
    // A fork has no terrain patch. Its spare vertex fields keep the
    // driving lane and shared course distance for weather and lights.
    const weather = j => [(v[j][0] - q.center) / q.scale, d, -1]
    const insideWeather = weather(9), outsideWeather = weather(0)
    const foldWeather = fold === 9 ? insideWeather : fold === 0 ? outsideWeather : weather(fold)
    const mark = (shortcut ? cut : detour)(d)
    return { s, w, q, v, u, fold, uFold, origin, slope, lip, cap, fall, material, mark, insideWeather, foldWeather, outsideWeather }
  }
  return { d, arms: [arm(fast, true), arm(wide, false)], station, cable, open, bridge, rise,
    peak, spine, mast, vault, drop, chasm }
}

function survey(f, layout, id) {
  // A new bank limit moves the fold where the verge flattens out.
  const cut = marking(f, express), detour = marking(f, scenic)
  let limit, rows
  return (d, bankLimit = 10) => {
    if (limit !== bankLimit) {
      limit = bankLimit
      rows = []
    }
    const index = (d - f.start) / 3
    return (rows[index] ??= slice(f, d, id, layout, bankLimit, cut, detour))
  }
}

export function forkSurvey(track, seed, f, d, bankLimit) {
  return instanceBy(f, surveyKey, environment(track, seed), survey, track.id)(d, bankLimit)
}

function projectPoint({ at, sea }, v, out) {
  const p = at(v[2], v[0], v[1], out)
  if (v[3]) p[1] = mix(p[1], sea, v[3])
  return p
}

function project(world, row, view = [[], []]) {
  for (let i = 0; i < row.arms.length; i++) {
    const source = row.arms[i].v, target = view[i]
    for (let j = 0; j < source.length; j++) target[j] = projectPoint(world, source[j], target[j])
  }
  return view
}

function ribbon(draw, world, id, a, b, first, last, i, front, rear, t, tether, hatch) {
  const { quad, billboard } = draw
  const v = a.arms[i].v,
    u = b.arms[i].v
  const p = first[i],
    q = last[i]
  const z = a.d,
    end = b.d
  const fast = !i,
    accent = fast ? gold : mint
  const dark = fast ? 0x643843 : 0x184475
  const paint = fast ? 0xe16b21 : 0x00a69c
  const on = z % 6 === 0
  const side = a.arms[i].s
  const profile = world.layout.edge
  // Skip guardrails wholly outside this driver's frustum. Allow for
  // bank, motion and the soft reflectors at the edges of the picture.
  const limit = world.sideLimit
  const outside = (p, q) =>
    (p[0] > p[2] * limit + 5 && q[0] > q[2] * limit + 5) ||
    (-p[0] > p[2] * limit + 5 && -q[0] > q[2] * limit + 5)
  // Keep the original lane lines straight across the join, then let a
  // second edge line appear where the two racing surfaces peel apart.
  const lo = a.arms[i],
    hi = b.arms[i]
  const { material } = lo
  if (!hatch && (lo.fold !== 9 || hi.fold !== 9))
    quad(p[9], p[lo.fold], q[hi.fold], q[9], white, material,
      [lo.u, lo.mark, lo.uFold, hi.mark, hi.u, hi.uFold],
      1, lo.insideWeather, lo.foldWeather, hi.foldWeather, hi.insideWeather)
  if (!hatch && (lo.fold !== 0 || hi.fold !== 0))
    quad(p[lo.fold], p[0], q[0], q[hi.fold], white, material,
      [lo.uFold, lo.mark, 8 * side, hi.mark, hi.uFold],
      1, lo.foldWeather, lo.outsideWeather, hi.outsideWeather, hi.foldWeather)
  const detail = front === beveled || rear === beveled
  const strip = (j, k, col, m = -11) => {
    const l = front[j] ?? j, r = front[k] ?? k, x = rear[j] ?? j, y = rear[k] ?? k
    quad(p[l], p[r], q[y], q[x], col, m,
      [v[l][1] - lo.q.y, z, v[r][1] - lo.q.y, end, u[x][1] - hi.q.y, u[y][1] - hi.q.y])
  }
  for (const j of rails) {
    if (outside(p[j], q[j])) continue
    if (fast && !j && (a.drop || b.drop)) {
      const alert = tether ? mint : 0xff314d
      strip(0, 2, on ? alert : white, -1)
      strip(2, 8, dark, -34)
      // Finish the barrier where its cross section opens onto the drop.
      // The end plate follows the same bevels as the adjoining beam.
      if (a.drop !== b.drop) {
        const tip = a.drop ? q : p
        if ((a.drop ? rear : front) === beveled) {
          quad(tip[0], tip[1], tip[2], tip[2], white)
          quad(tip[2], tip[3], tip[4], tip[8], dark)
          quad(tip[4], tip[5], tip[7], tip[8], alert)
          quad(tip[5], tip[6], tip[7], tip[7], white)
        } else quad(tip[2], tip[5], tip[7], tip[8], alert)
      }
      const line = (arm, x) => world.at(arm.v[0][2], arm.v[0][0] - side * x, arm.q.y + 0.038)
      quad(line(lo, 0), line(lo, 0.58), line(hi, 0.58), line(hi, 0), alert)
      if (a.drop && on) {
        const pt = (x, y) => world.at(z, lo.v[0][0] + side * x, lo.q.y + y)
        const glow = 0.74 + 0.24 * Math.cos(z * 0.36 - t * 0.089)
        for (const s of sides) {
          quad(pt(0.01, 0.44), pt(0.58, 0.44 + s * 0.47),
            pt(0.96, 0.44 + s * 0.47), pt(0.39, 0.44), alert)
        }
        billboard(pt(0.34, 0.44), 3.4, 2.7, undefined, alert, glow, -9)
      }
      continue
    }
    // Keep the beveled curb and crown continuous as a turn changes
    // bearing. Only vertical faces vanish edge-on. Test each at its own
    // radius, where its projected width crosses zero.
    const direction = side * (j ? -1 : 1)
    const facing = k => direction * (p[k][0] * q[k][2] - p[k][2] * q[k][0])
    if (detail) {
      strip(j, j + 1, on ? paint : 0xced1dc)
      strip(j + 1, j + 2, on ? accent : white, -1)
      if (facing(j + 2) > 0) strip(j + 2, j + 3, dark)
      strip(j + 3, j + 4, front === rear ? trim[id] : paint)
      if (facing(j + 4) > 0) strip(j + 4, j + 5, paint)
      strip(j + 5, j + 6, accent, -1)
      strip(j + 6, j + 7, trim[id])
    } else {
      strip(j, j + 2, on ? accent : white, -1)
      strip(j + 2, j + 5, paint)
      strip(j + 5, j + 7, accent, -1)
    }
    if (facing(j + 7) < 0) strip(j + 7, j + 8, dark)
    if (front === beveled && z % 15 === 0 && (!j || a.open > 0.92)) {
      const flash = 0.34 + 0.22 * Math.sin(0.17 * z - 0.084 * t)
      billboard(p[j + 5], 2.5, 1.4, undefined, accent, flash, -9)
    }
  }

  // The ground shader dissolves the horizon at 86 m. Use the shoulder
  // of this route as its origin, including when the deck is 120 m out.
  function across(arm, j, from) {
    if (j === 23 && from === 22) return arm.slope
    if (j === 24) return arm.cap
    if (j === 25) return arm.lip
    if (!fast && (j === 18 || j === 29)) return side * 30 + (arm.v[17][0] - arm.v[j][0]) * 0.43
    return arm.v[j][0] - side * arm.origin
  }
  function terrain(j, m, col, k = j + 1) {
    if (profile.world && m < 0 && m !== -34) m = -48
    const uv =
      m === -48
        ? [j === 19 ? 0.41 : 0, z, j === 18 ? 0.41 : 1, end]
        : m < 0
          ? [v[j][0], z, v[k][0], end, u[j][0], u[k][0]]
          : [across(lo, j), z, across(lo, k, j), end, across(hi, j), across(hi, k, j)]
    if (m < 0) quad(p[j], p[k], q[k], q[j], col, m, uv, 1, v[j], v[k], u[k], u[j])
    else if (id === 0 && j === 25)
      quad(p[j], p[k], q[k], q[j], col, m, uv, 1, inland, surf, surf, inland)
    else quad(p[j], p[k], q[k], q[j], col, m, uv)
  }
  if (a.rise || b.rise) {
    if (fast) terrain(17, canopy[id], crown[id])
    else {
      terrain(17, -34, dark, 28)
      if (a.bridge < 1 || b.bridge < 1) terrain(28, -34, dark)
      terrain(29, profile.floor, white, 18)
    }
    terrain(18, wallMaterial[id], cliff[id])
    terrain(19, wallMaterial[id], cliff[id])
    terrain(20, canopy[id], crown[id])
  } else terrain(17, rock[id], cliff[id], 21)
  if (lo.fall || hi.fall || Math.abs(v[8][0] - v[22][0]) > 0.0001 || Math.abs(u[8][0] - u[22][0]) > 0.0001)
    strip(8, 22, dark, -34)
  // The bridge has a shallow girder and a separate valley floor.
  // Close the embankment where those surfaces meet the solid approach.
  // On the shortcut the joint is a wedge in the rising outer bank.
  if ((lo.fall === 1) !== (hi.fall === 1)) {
    const edge = lo.fall === 1 ? p : q
    const row = lo.fall === 1 ? v : u
    if (fast) {
      quad(edge[23], edge[26], edge[28], edge[28], cliff[id], rock[id],
        [row[23][0], row[23][1], row[26][0], row[28][1], row[28][0], row[28][0]],
        1, row[23], row[26], row[28], row[28])
    } else {
      quad(edge[22], edge[28], edge[29], edge[23], dark, -34,
        [row[22][0], row[22][1], row[28][0], row[23][1], row[23][0], row[29][0]])
    }
  }
  if (lo.fall === 1 && hi.fall === 1) {
    if (fast) {
      terrain(22, -34, dark)
      terrain(23, profile.floor, white, 28)
      terrain(28, profile.floor, white, 27)
    } else {
      // Let the sea be visible between the two piers. A shallow girder
      // carries the deck without filling the entire drop with a wall.
      terrain(22, -34, dark, 28)
      terrain(29, profile.floor, white, 23)
      terrain(23, profile.floor, white, 27)
    }
    return
  }
  terrain(22, profile.verge, profile.tint)
  terrain(23, wallMaterial[id], cliff[id])
  terrain(24, fast ? canopy[id] : profile.verge, fast ? crown[id] : profile.tint)
  terrain(25, profile.beach, id === 0 ? profile.tint : profile.beachTint)
  if (fast && (a.chasm || b.chasm)) {
    terrain(26, profile.floor, white, 28)
    terrain(28, profile.floor, white, 27)
  } else terrain(26, profile.floor, white)
}

// A spring pours from the ridge. The lip and the splash apron lie on
// the same cross sections as the bank, even on steeply pitched turns.
function cascade({ quad, billboard }, world, id, a, b, i, phase, t) {
  const fire = id === 4
  const start = i ? -18 + 3 * Math.round(phase) : a.station < 0 ? -69 + 3 * Math.round(phase) : 48
  const length = fire ? 6 : 12
  // Keep plants clear of the wet rock and the apron on either side.
  if (a.rise < 0.78 || b.station < start - 3 || b.station > start + length + 3) return false
  if (a.station < start || a.station >= start + length) return true
  const edge = (r) => {
    const { v, s } = r.arms[i]
    const run = (r.station - start) / length
    const swell = Math.sin(run * Math.PI)
    const lip = (j, reach, up) => {
      const [x, y, d] = v[j]
      const u = x + s * reach
      return { p: world.at(d, u, y + up), m: [0.82 * d + 0.29 * run, y + up, 0.18 * u] }
    }
    return [
      lip(20, 0.05, 0.16),
      lip(19, 0.31 + 0.73 * swell, 0.36 + 0.47 * swell),
      lip(18, 0.35 + 0.43 * swell, 0.17),
      lip(18, 0.7 + 1.5 * swell, -0.007),
    ]
  }
  const p = edge(a),
    q = edge(b)
  for (let j = 0; j < 3; j++) {
    const x = p[j],
      y = q[j],
      u = q[j + 1],
      v = p[j + 1]
    if (j === 2 && !fire) quad(x.p, y.p, u.p, v.p, white, -20, [a.d, 0.16, b.d, 1.1])
    else quad(x.p, y.p, u.p, v.p, white, fire ? -43 : -46, undefined, 1, x.m, y.m, u.m, v.m)
  }
  const [x, y, z] = p[2].p
  const hue = fire ? 0xff842b : 0xb0fcff
  billboard(p[2].p, 5, 3.3, undefined, hue, 0.67, -9)
  if (!world.compact && z < 100) {
    for (let j = 0; j < 3; j++) {
      const age = (t * 0.018 + j / 3 + a.d * 0.114) % 1
      const v = [x + Math.cos(j + a.d + age) * 0.66, y + age * (fire ? 3 : 1.6), z - 0.4]
      const size = fire ? 0.55 : 1.2
      billboard(v, size, size, undefined, hue, (1 - age) * 0.88, -9)
    }
  }
  return true
}

// The trim under the arrow sets the clearance for airborne approaches.
const gateLift = archFloor + 4.6 - (6.03 - .17)
const panelFront = -.21

// Both halves use one model. Sweep a section along each path, assigning
// the route color to its unpainted facets when the fork is drawn.
function gateModel() {
  const vertices = [], faces = []
  const hull = 0x15234a, steel = 0x354675, chrome = 0xb8d6e9, light = null
  const face = (a, b, c, d, color) => faces.push({ a, b, c, d, color })
  function shell(path, profile, brace) {
    const n = profile.length
    function cap(row, flip) {
      for (let i = 1; i < n - 2; i += 2) {
        const a = row[i], b = row[i + 2]
        face(row[0], flip ? b : a, row[i + 1], flip ? a : b, steel)
      }
    }
    let last
    for (const [x, y, dx, dy] of path) {
      const row = profile.map(([k, z, , lip = 0]) =>
        vertices.push({ x: x + dx * k, y: y + dy * k + lip, z }) - 1)
      if (!last) cap(row, !brace)
      else {
        const a = brace ? last : row, b = brace ? row : last
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          face(a[i], b[i], b[j], a[j], profile[i][2])
        }
      }
      last = row
    }
    // The mirrored braces share an entire section at the road centre.
    if (!brace) cap(last, false)
  }

  // Sink each foot below the verge. The light strip follows the shoulder
  // onto the lintel and continues across the opposite face.
  shell([
    [guardRail + .07, -gateLift - .32, .94, 0],
    [9.47, 5.34, 1.01, .24],
    [8.16, 6.53, .69, 1.23],
    [0, 6.76, 0, 1.23],
  ], [
    [.13, .09, hull], [.36, .06, light], [.64, .06, hull], [.87, .09, chrome],
    [1, .21, steel], [1, .77, chrome],
    [.87, .9, hull], [.64, .93, light], [.36, .93, hull], [.13, .9, chrome],
    [0, .77, steel], [0, .21, chrome],
  ], true)

  // A rolled enamel housing with a fine highlight on the lower lip.
  // The rear plate fits into the face of the supporting beam.
  shell([
    [.13, 7.04, 0, .45],
    [.89, 6.21, 0, 2.26],
    [6.98, 6.03, 0, 2.23],
    [8.69, 6.55, 0, 1.16],
    [9.03, 6.84, 0, .61],
  ], [
    [0, panelFront, 0x13254a], [1, panelFront, light], [1, -.075, steel, .17], [1, .105, light, .17],
    [1, .225, hull], [0, .225, white], [0, .21, light, -.055], [0, .105, steel, -.17],
    [0, -.075, light, -.17], [0, -.195, white, -.055],
  ], false)
  return { vertices, faces }
}
const forkFrame = gateModel()

// Two open lanes and no centre post. A driver approaching exactly on
// the seam can still read both arrows and cross the line safely.
function gateway(draw, { at }, f, t, state) {
  const { quad, billboard } = draw
  const ink = panelFront - .027
  for (const s of sides) {
    const vectors = draw.vectors ?? []
    const fast = s === f.side
    const tint = fast ? state?.remaining === 0 ? 0xff314d : gold : mint
    const pt = (x, y, z, out) => at(f.start + z, s * x, y + gateLift, out)
    for (let i = 0; i < forkFrame.vertices.length; i++) {
      const { x, y, z } = forkFrame.vertices[i]
      vectors[i] = pt(x, y, z, vectorAt(vectors, i))
    }
    for (const { a, b, c, d, color } of forkFrame.faces) {
      const m = color === null ? -1 : -34
      if (s > 0) quad(vectors[a], vectors[b], vectors[c], vectors[d], color ?? tint, m)
      else quad(vectors[a], vectors[d], vectors[c], vectors[b], color ?? tint, m)
    }
    const arrow = (x, y, color) => {
      const v = (a, b) => pt(x + a, y + b, ink)
      for (const k of sides) quad(v(0, 0), v(-0.94, k * 0.77), v(-0.06, k * 0.77), v(0.97, 0), color)
    }
    if (fast && state) {
      shortcutGate(draw, at, pt, f, state, t)
      if (!state.remaining) continue
    }
    emblem(draw, at, f.start, pt(2.52, fast ? 6.35 : 7.32, -.95), fast, t)
    for (let j = fast ? 0 : 1; j < 2; j++) {
      const x = fast ? 4.35 + j * 1.82 : 5.63
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.093 - j * 1.6)
      arrow(x, 7.39 - 0.037 * x, j ? white : tint)
      if (!fast)
        quad(
          pt(3.98, 7.38, ink),
          pt(5.97, 7.31, ink),
          pt(5.97, 6.99, ink),
          pt(3.98, 7.06, ink),
          white
        )
      billboard(pt(x, 7.39 - 0.037 * x, -0.34), 2.8, 2.5, undefined, tint, 0.11 + 0.36 * pulse, -9)
    }
    billboard(pt(9.9, 4.55, -.08), 3.6, 3.6, undefined, tint, .74, -9)
  }
}

// A narrow triangular section keeps the same front face and stays
// visible when the camera looks down the length of the barrier.
function upright(quad, a, b, c, d, heel, head, color, uv) {
  quad(a, b, c, d, color, -34, uv)
  quad(b, heel, head, c, color, -34, uv)
  quad(heel, a, d, head, color, -34, uv)
}

// Inward arrows on the two outer barriers warn of the shared lane
// before the horizon reveals the other racers.
function mergeMarker({ quad, billboard }, { at }, arm, d, tint) {
  const { q, s, w } = arm
  const p = (x, h, z = 0) => at(d + z, q.center + s * (w + x), q.y + h)
  const back = .16, steel = 0x19355c
  const left = p(1.91, 2.32, back), right = p(2.21, 2.32, back), head = p(2.06, 2.32, back + .23)
  // Root the foot below even the sloped, distant guardrail profile.
  upright(quad, p(1.91, .5), p(ridgeStart - .02, .5), right, left, p(2.01, .5, .18), head, steel)
  quad(left, right, head, head, steel, -34)
  for (const y of sides) {
    // The two halves share their centre edge. Close only the outline,
    // leaving the dark keyline and reflective stripe on the front.
    const band = (x, u, h, z) => {
      const a = p(x, 2.53, z), b = p(x + .89, 2.53 + y * h, z)
      const c = p(u + .89, 2.53 + y * h, z), e = p(u, 2.53, z)
      return s === y ? [a, b, c, e] : [e, c, b, a]
    }
    const rim = z => band(1.6, 2.94, .93, z)
    const [a, b, c, e] = rim(0), [A, B, C, E] = rim(back)
    quad(a, b, c, e, tint)
    quad(E, C, B, A, steel, -34)
    quad(a, A, B, b, steel, -34)
    quad(b, B, C, c, steel, -34)
    quad(c, C, E, e, steel, -34)
    quad(...band(1.75, 2.77, .81, -.034), steel)
    quad(...band(1.93, 2.49, .65, -.076), white)
  }
  billboard(p(2.08, 2.53, -0.14), 2.2, 2.2, undefined, tint, 0.43, -9)
}

// The cut narrows beneath eroded arches. Their feet sit beyond the
// guardrails, and the soffit follows the deck throughout its depth.
function vault(draw, world, a, b, id, phase) {
  const { quad, billboard } = draw
  const pt = (x, y, d) => world.at(d, x, y)
  const theme = world.layout.edge.world && daylight[world.layout.edge.course]
  const city = id === 2 || theme
  const steps = world.compact ? 12 : 16
  const arch = (u, v) => {
    const angle = u * Math.PI
    const h = Math.sin(angle)
    const face = Math.round(5 * v)
    const aft = face === 3 || face === 4
    const edge = face === 1 || face === 2 || face === 3
    const arm = (aft ? b : a).arms[0]
    const { q, w } = arm
    const thick = face === 1 ? 0.22 : edge ? 1 : 0
    const grit = city ? 0 : Math.sin(angle * 5 + phase) * 0.39 + 0.19 * Math.sin(13 * angle - phase)
    const radius = w + 5.09 + thick * (2.4 + grit)
    const x = q.center + radius * Math.cos(angle)
    const y =
      q.y -
      0.93 +
      (14.4 + Math.sin(phase) * 1.06) * h ** 0.54 +
      (id === 5 ? 1.57 : 2.36) * thick +
      grit
    const z = (aft ? 3 : 0) + (face === 1 ? -0.48 : 0) + 0.23 * grit
    return [x, y, z]
  }
  surface({ quad, pt }, a.d, 5, steps, arch, theme ? theme.verge : cliff[id], theme ? -34 : rock[id])
  if (!theme && (id === 0 || id === 5)) {
    const overgrowth = (u, v) => {
      const [x, y, z] = arch(u * 0.75 + 0.125, v === 0 ? 0.2 : 0.4)
      return [x, y + (v ? 0.17 : 0.36 + 0.54 * Math.sin(u * 27 + phase)), z - 0.055]
    }
    surface({ quad, pt }, a.d, 1, steps, overgrowth, crown[id], -44)
  }
  // Keep little pools of light under the lip. Their reflections and
  // shadows travel over the cars as they pass through the cut.
  const light = theme ? theme.trim : [0xffe487, 0xffc65d, 0xff5aca, 0x80faff, 0xff7738, 0x8cff7f][id]
  for (const s of sides) {
    const [x, y, z] = arch(0.5 + s * 0.255, 0)
    const foot = pt(x, y - 0.23, a.d + z - 0.11)
    billboard(foot, 0.44, 0.37, undefined, 0xfff5c3, 0.99, -9)
    billboard(foot, 3.9, 3.6, undefined, light, 0.82, -9)
  }
}

function mast(draw, world, row, next, id) {
  const { quad, billboard } = draw
  const pt = (x, y, d) => world.at(d, x, y)
  const { saddle, crown, color } = spans[id]
  const half = crown.length + 2
  const rail = (u, v) => {
    const section = Math.round(5 * v)
    const rear = section === 3 || section === 4
    const { w, q } = (rear ? next : row).arms[1]
    const rim = section === 1 ? 0.17 : section === 2 || section === 3 ? 1 : 0
    const k = Math.round(half * (u * 2 - 1))
    const i = Math.abs(k)
    const leg = i >= crown.length
    const r = leg ? 1 : crown[i][0]
    const h = i === half ? -14.7 : i === half - 1 ? 3.4 : saddle + (leg ? 0 : crown[i][1])
    const x = q.center + Math.sign(k) * r * (w + 2.33 + 1.92 * rim)
    return [x, q.y + h + (leg ? 0 : 1.81 * rim), rear ? 3 : section === 1 ? -0.25 : 0]
  }
  const steps = half * 2
  const theme = world.layout.edge.world && daylight[world.layout.edge.course]
  surface({ quad, pt }, row.d, 5, steps, rail, theme ? theme.road : color, theme ? -34 : id === 3 ? -41 : id === 5 ? -44 : -34)
  let last
  for (let i = 0; i <= steps; i++) {
    const at = (v) => {
      const [x, y, d] = rail(i / steps, v)
      return pt(x, y, row.d + d - 0.035)
    }
    const a = at(0),
      b = at(0.2)
    if (last) quad(last[0], a, b, last[1], mint)
    if (i === half || Math.abs(i - half) === crown.length) {
      billboard(b, 4.9, 4.9, undefined, mint, 0.73, -9)
      billboard(b, 0.47, 0.47, undefined, white, 0.99, -9)
    }
    last = [a, b]
  }
}

function stayBack(a, b, next) {
  return [
    mix((a[0] + b[0]) * .5, next[0], .04),
    mix((a[1] + b[1]) * .5, next[1], .04),
    mix((a[2] + b[2]) * .5, next[2], .04),
  ]
}

function viaduct({ quad, billboard }, { at }, a, b, t) {
  for (const s of sides) {
    const point = (r, h, n = 0) => {
      const { q, w } = r.arms[1]
      return at(r.d, q.center + s * (w + 1.99 + 0.04 * h + n), q.y + 0.94 + h)
    }
    const A = point(a, a.cable),
      B = point(b, b.cable)
    const above = ([x, y, z]) => [x, y + 0.28, z]
    quad(A, B, above(B), above(A), 0xf5fcff, -34, [a.d, 0, b.d, 0.28])
    const outer = point(b, b.cable, .29)
    quad(A, B, outer, point(a, a.cable, .29), 0x328aae)
    if (a.station % 6 === 0 && a.cable > 0.001) {
      // Interpolate the rear edge along the actual cable and deck.
      // Both ends enter existing geometry, so no end plates are needed.
      const root = -.34
      const foot = point(a, root), toe = point(a, root, .13), tip = point(a, a.cable, .13)
      upright(quad, foot, toe, tip, A, stayBack(foot, toe, point(b, root)),
        stayBack(A, tip, outer), 0x21c8bc, [0, 0, .13, a.cable])
      billboard(A, 2.3, 2.3, undefined, mint, 0.46 + 0.25 * Math.cos(a.d * 0.24 - t * 0.075), -9)
    }
  }
}

// A single landmark on the outside of the sweeping turn gives the
// bridge its own horizon. Its foot continues below the valley floor.
const column = [[1, 0], [0.93, 0.74], [1.09, 0.83], [1, 1], [0, 1]]
const taper = [[1, 0], [0.72, 0.57], [0.57, 0.82], [0, 1]]
const skerry = [[1, 0], [0.73, 0.81], [0.42, 1], [0, 1]]
function headland({ quad, billboard }, world, row, id, t) {
  const { s, q, w } = row.arms[1]
  const x = q.center + s * (w + 28)
  const base = q.y - 18
  const d = row.d
  const view = world.at(d, x, base)
  if (view[2] < -14 || Math.abs(view[0]) > view[2] * world.sideLimit + 36) return
  const scene = { quad, pt: (u, h, z) => world.at(z, u, h) }
  const n = world.compact ? 6 : 9
  const build = (h, r, length, shape, color, m, lean = 0, offset = 0, dz = 0, sides = n) =>
    spire(scene, x + s * offset, base + h, d + dz, r, length, shape, sides, color, m, s * lean)
  if (!id) {
    // Striped harbour light with an overhanging gallery and beacon.
    build(0, 11, 9, skerry, 0x998878, -32)
    build(8, 4, 10, [[1, 0], [0.83, 1]], 0xfff8d7, -31)
    build(18, 3.32, 8, [[1, 0], [0.67, 1]], 0xf53342, -34)
    build(26, 2.23, 5, column, 0xffefcc, -34)
    build(31, 1.83, 3.5, column, 0xfff27f, -1)
    build(34.5, 3.15, 2.8, taper, 0xe73d36, -34)
    const pulse = 0.5 + 0.47 * Math.sin(t * 0.041)
    billboard(world.at(d - 2.4, x, base + 32.6), 15, 13, undefined, 0xffde50, pulse, -9)
  } else if (id === 1) {
    build(0, 9, 39, column, 0xce6537, -32, 2)
    build(0, 6, 24, column, 0xeb8248, -32, -1, -6, -11)
  } else if (id === 2) {
    build(0, 12, 46, column, 0x412888, -48, 0, 0, 0, 6)
    build(0, 7, 29, column, 0x26326e, -48, 0, -8, -12, 5)
    build(46, 6, 15, taper, 0xfc55db, -34)
  } else if (id === 3) {
    build(0, 11, 43, taper, 0x86dbff, -41, 5, 0, 0, 6)
    build(0, 8, 30, taper, 0xb6f7ff, -41, -6, -6, -5, 5)
    build(0, 5, 19, taper, 0x65ceff, -41, -3, -7, -14, 5)
  } else if (id === 4) {
    build(0, 12, 23, [[1, 0], [0.44, 0.85], [0.48, 1]], 0x532635, -42)
    build(22, 5.6, 6, skerry, 0xff7535, -43)
    for (let i = 0; i < n; i++) {
      const age = (t * 0.012 + i / n) % 1
      const hot = world.at(d - 5 * age, x + 15 * age * Math.cos(i * 8), base + 27 + age * (47 - 58 * age))
      billboard(hot, 7, 8, undefined, 0xff8811, 0.81, -9)
      billboard(hot, 1, 1, undefined, 0xffec5d, 1, -9)
    }
  } else {
    build(0, 6, 32, [[1, 0], [0.51, 0.61], [0.74, 1]], 0xffcc84, -44, -4)
    const hood = [[0, 0.12], [0.89, 0], [1, 0.26], [0.89, 0.59], [0.54, 0.93], [0, 1]]
    build(29, 12, 11, hood, 0xff3575, -45, 0, -4, 0, n + 3)
    billboard(world.at(d - 4, x - 4 * s, base + 28), 22, 10, undefined, 0xffbe24, 0.47, -9)
  }
}

// A straight sill crossing a folded surface can leave a triangular
// opening. Inspect the intersection in the rendered XZ plane after both
// ends have been seated. Convex folds and buried edges need no support.
function sill(quad, a, b, l, r, tint) {
  const u = b[0] - a[0], v = b[2] - a[2], w = r[0] - l[0], t = r[2] - l[2]
  const x = l[0] - a[0], z = l[2] - a[2], det = u * t - v * w
  if (!det) return
  const i = (x * t - z * w) / det, j = (x * v - z * u) / det
  if (i <= 0 || i >= 1 || j < 0 || j > 1) return
  const floor = mix(l[1], r[1], j)
  if (mix(a[1], b[1], i) - floor <= .035) return
  const tip = [a[0] + u * i, floor - .025, a[2] + v * i]
  quad(a, b, tip, tip, tint, -34)
}

const flat = { height: () => 0 }
const landmark = [
  [0, 3, 0, 1, 2],
  [0, 1, 0, 2, 3],
  [0, 2, 1, 3],
  [0, 2, 0, 1],
  [0, 1, 2],
  [0, 2, 1, 2],
]
const lowPlants = [
  [0, 1, 0, 1],
  [1, 0, 1],
  [1, 0, 1, 0, 0],
]
function plant(draw, world, id, arm, p, q, j, t, index, large, sample, armIndex, fork) {
  const { quad, atlas, billboard } = draw
  const v = arm.v
  const span = Math.abs(v[j + 1][0] - v[j][0])
  if (span < 1.52) return
  const z = v[j][2]
  // A narrow shelf gets a palm or a cactus. Reserve buildings for
  // ground broad enough to carry them at a convincing scale.
  const site = large && span >= (id === 2 ? 10 : 8)
  const sapling = large && !site && id < 2
  const palette = site ? landmark[id] : lowPlants[id - 3]
  const cell = sapling ? 0 : palette ? palette[index % palette.length] : index % 3
  const sprite =
    id >= 3
      ? atlas.wilds[3 * (id - 3) + cell]
      : !site && !sapling
        ? atlas.foliage[id * 3 + cell]
        : (cell < 2 ? atlas.props : atlas.places)[id * 2 + (cell % 2)]
  const size = site ? 15.8 : sapling ? 7.5 : 4.7
  const h = Math.min(0.91 * span, size * (0.84 + 0.31 * Math.sin(z * 0.62)))
  const u = span * 0.5
  const x = 10 + u
  // A foundation can span several strips on either side of its centre.
  // Reuse the two drawn rows and project only the extra corners it needs.
  let ahead, behind
  const edge = (step, side) => {
    if (!step) return q[j + side]
    if (step === -1) return p[j + side]
    const points = step > 0 ? (ahead ??= []) : (behind ??= [])
    const k = 2 * (step > 0 ? step - 1 : -step - 2) + side
    return points[k] ??= projectPoint(world, sample(z + 3 * step, world.bankLimit).arms[armIndex].v[j + side])
  }
  let left, right, across
  const floor = (d, a, out = [0, 0, 0]) => {
    const r = clamp((a - 10) / span, 0, 1)
    const end = clamp(z + 3 * Math.ceil((d - z) / 3), fork.start + 3, fork.end)
    const step = (end - z) / 3
    const s = clamp(1 + (d - end) / 3, 0, 1)
    // Use the same near-left to far-right diagonal as the terrain quad.
    left = edge(step - 1, 0)
    right = edge(step, 1)
    across = r > s
    const corner = across ? edge(step - 1, 1) : edge(step, 0)
    const c = Math.min(r, s), k = Math.abs(r - s)
    const mixAxis = i => left[i] * (1 - c - k) + corner[i] * k + right[i] * c
    for (let i = 0; i < 3; i++) out[i] = mixAxis(i)
    return out
  }
  const base = floor(z, x)
  if (base[2] < -1 || Math.abs(base[0]) > base[2] * world.sideLimit + h) return
  if (base[2] < 110) {
    const shadow = (i, k) => {
      const v = floor(z - k, x + i * h * 0.47)
      v[1] += 0.039
      return v
    }
    const len = Math.min(2.9, h * 0.58)
    quad(shadow(-1, 0), shadow(1, 0), shadow(1, len), shadow(-1, len), 0x191633, -4, footprint, 0.52)
  }
  const sway =
    ((id === 0 || id === 3) && !cell) || (id === 5 && cell === 1)
      ? Math.sin(t * 0.032 + z) * 0.018
      : 0
  const pivot = id >= 3 ? 0.403 : site || sapling ? 0.389 : 0.267
  // Straight edges of a foundation have consecutive corners at equal
  // depth. Reuse the diagonal already sampled for those corners.
  let previous, row, side, seams
  const foot = (d, a, _, out) => {
    const point = floor(d, a, out)
    if (d === row && d !== z && side !== across) (seams ??= []).push(previous, point, left, right)
    previous = point
    row = d
    side = across
    return point
  }
  rooted(quad, foot, flat, z, x, h * (index % 2 ? 1 : -1), h, sprite, pivot, sway, 0, world)
  if (seams) for (let k = 0; k < seams.length; k += 4)
    sill(quad, seams[k], seams[k + 1], seams[k + 2], seams[k + 3], cliff[id])
  if (!world.compact && base[2] < 105 && (id === 2 || id >= 4)) {
    const tint = id === 2 ? 0x72cbff : id === 4 ? 0xff7736 : 0xeeff8a
    const dot = [
      base[0] + 0.85 * Math.sin(t * 0.037 + z),
      base[1] + h * 0.4 + 0.43 * Math.cos(t * 0.03 + z),
      base[2] - 0.41,
    ]
    billboard(dot, 2.8, 2.8, undefined, tint, 0.53, -9)
    if (id !== 2) billboard(dot, 0.24, 0.24, undefined, white, 0.94, -9)
  }
}

export function roadFork(draw, world, w, p, z, f, t) {
  const { id } = w.track
  const sample = instanceBy(f, surveyKey, world.layout, survey, id)
  const a = sample(z, world.bankLimit), b = sample(z + 3, world.bankLimit)
  const { first, last } = projectedStrip(world, forkKey, project, a, b)
  const gap = Math.abs(z - p.d)
  const near = gap < (world.compact ? 78 : 127)
  const local = (z - f.start) / 3
  for (let i = 0; i < 2; i++) {
    const here = !p.route || p.route === (i ? scenic : express)
    const profile = row => !world.compact && Math.abs(row.d - p.d) < 127 && (here || row.rise < .58)
      ? beveled : broad
    const hatch = !i && w.track.world && drawHatch(draw, world, w, f, a, b)
    ribbon(draw, world, id, a, b, first, last, i, profile(a), profile(b), t, p.tether && p.route === express, hatch)
    if (w.track.world) {
      if (local % 20 === 7 + i * 10 && depth(f, z) > 24) branchStage(draw, world, w, p, a, i, t)
      continue
    }
    const wet = (id === 0 || id === 4 || id === 5) && cascade(draw, world, id, a, b, i, f.phase, t)
    const free = !a.mast && !b.mast && !a.vault && !b.vault
    const arm = b.arms[i],
      index = local + i * 3 + f.shape
    const place = (j, large) => {
      const cell = Math.floor(index / 5) + j + Math.floor(f.phase * 3)
      plant(draw, world, id, arm, first[i], last[i], j, t, cell, large, sample, i, f)
    }
    if (!wet && b.rise > 0.64) {
      if (index % 6 === 1) place(20, true)
      if (!i && free && near && (index % 5 === 0 || index % 11 === 2)) place(17, false)
    }
    if (!arm.fall && !a.arms[i].fall && depth(f, b.d) > 3) {
      if (free && index % 5 === 2 && Math.abs(f.end - b.d - 30) > 6) place(22, false)
      if (!i && index % 7 === 2 && b.rise > 0.2) place(24, true)
      if (near && index % 4 === 1 && (i || index % 7 !== 2)) place(24, false)
    }
  }
  if (z === f.start) gateway(draw, world, f, t, shortcutStatus(w, f))
  forkStructures(draw, world, f, a, b, id, t, w.track.world)
}

function forkStructures(draw, world, f, a, b, id, t, theme) {
  if (f.end - a.d === 30) {
    mergeMarker(draw, world, a.arms[0], a.d, gold)
    mergeMarker(draw, world, a.arms[1], a.d, mint)
  }
  if (a.mast) mast(draw, world, a, b, id)
  if (!theme && a.station === 0) headland(draw, world, a, id, t)
  if (a.cable || b.cable) viaduct(draw, world, a, b, t)
  if (a.vault) vault(draw, world, a, b, id, f.phase + 0.27 * a.d)
}

// Use road-space metres for the surface detail. The first UV component
// runs from the foot to the crown, independent of the elevation change.
export const divideMaterial = `
// @glsl
vec3 divideWall(vec3 base){
  vec3 n=normalize(cross(dFdx(view),dFdy(view)));
  if(dot(n,view)>0.) n=-n;
  vec2 p=vec2(normal.z+.28*normal.x,normal.y);
  float light=max(dot(lightDir,n),0.);
  float detail=1.-smoothstep(38.,120.,view.z);
  if(themed){
    float stripe=1.-smoothstep(.016,.057,abs(uv.x-.86));
    vec3 wall=mix(roadTone,vergeTone,smoothstep(.14,.92,uv.x));
    return wall*(.63+.56*light+.21*tile(0,p*.16).g)+trimLight*.37*stripe;
  }
  if(circuit==2){
    vec3 ray=reflect(normalize(view),n);
    vec2 pane=p*vec2(.44,.51);
    vec2 frame=abs(fract(pane)-.5);
    float mullion=smoothstep(.425,.482,max(frame.x,frame.y));
    vec3 glass=base*.74+environmentMap(ray)*.28+tile(5,p*.038+ray.xy*.15)*.23;
    float room=sin(dot(floor(pane),vec2(4.78,21.19)));
    vec3 lamp=mix(vec3(.055,.43,.82),vec3(.85,.19,.45),step(.79,room));
    glass+=lamp*smoothstep(.17,.85,room)*(.94-1.23*frame.y);
    glass=mix(glass,base*.79,mullion*detail);
    float chase=.59+.41*sin(p.x*.24-clock*.055);
    float strip=min(abs(uv.x-.049),abs(uv.x-.923));
    glass+=mix(vec3(.045,.82,.99),vec3(.99,.043,.48),step(.5,uv.x))
      *(.58+chase*.48)*exp(-151.*strip);
    return glass;
  }
  vec3 grain=tile(7,p*.091);
  float rough=grain.g-.4;
  vec3 moss=tile(6,p*.14+rough*.047);
  float knots=tile(1,p*vec2(.19,.048)).g;
  float fiber=tile(6,p*vec2(.27,.064)).g;
  float run=uv.x+rough*.61+.72*(fiber-.44)+sin(p.x*.93)*.086;
  float leaves=smoothstep(.57,.95,run)+1.-smoothstep(-.041,.22,run);
  vec3 stone=base*(.75+rough*1.43+knots*.48);
  if(circuit==5){
    stone=base*(.46+knots*1.4+rough*.62);
    leaves=max(leaves,smoothstep(.47,.76,fiber));
  }
  vec3 green=moss*vec3(.94,1.13,.78)*(.57+.98*fiber);
  vec3 col=mix(stone,green,saturate(leaves));
  return col*(vec3(.65,.68,.78)+sun*(.079+.67*light)+.12*n.y);
// @endglsl
}`
