import { channel, depth, glacier, roadHalfWidth } from './branches.js'
import { environment, outerShore, projectedStrip, visibility } from './environment.js'
import { bermHeight, bermStart, frozenLane, skiDepth } from './glacier.js'
import { fillSymbol, passages, routeColor } from './route-map.js'
import { rooted } from './landscape.js'
import { mix, mod, sides, smooth, tau } from './math.js'
import { shoreline, zoneAt } from './track.js'
import { instanceBy } from './instance.js'

const { sin, cos } = Math
const white = 0xffffff
// Deep ice, refracted light, crystal tips, sky in the weather atlas,
// height of the escarpment. Open, bright basins alternate with ravines.
const basins = [
  [0x1464a2, 0x36eadf, 0xb4fcff, 4, 14],
  [0x3657ad, 0x5daaff, 0xffb567, 4, 23],
  [0x392482, 0x49c6ff, 0xfe83f9, 3, 19],
  [0x134895, 0x58d4ff, 0x55ffdc, 3, 24],
  [0x372f74, 0x6493ed, 0xff7649, 3, 20],
  [0x095579, 0x46eecb, 0xd7ff8c, 3, 15],
  [0x404292, 0x86d8ff, 0xff88aa, 4, 17],
  [0x144977, 0x3be6e6, 0xffdc74, 4, 21],
  [0x302277, 0x978bff, 0xffb248, 3, 23],
  [0x1369a8, 0x3bfff8, 0x93aaff, 4, 18],
  [0x49275a, 0x967fff, 0xff982f, 4, 22],
  [0x28387e, 0x65dab7, 0xc2ff5c, 3, 16],
]
const basin = track => basins[track.circuit ?? track.id]
const temperate = [0, 0, 0]
export function glacierSky(track, f, d) {
  if (f?.kind !== glacier) return temperate
  return [smooth(depth(f, d) / 39), basin(track)[3], f.phase]
}

// The same transverse section drives both renderers. Keep the frost
// boundary in metres, even on the steepest part of the shoulder.
const widths = [bermStart * roadHalfWidth, (1 + bermStart) * roadHalfWidth / 2, roadHalfWidth, 8]
const trackBed = [...widths.map(x => -x).reverse(), 0, ...widths]

// Map every layer of paint to the same plane as its jump or boost pad.
// Sampling the snow under each chevron would bury it inside the curved berm.
export function glacierBoard(at, d, x, rise) {
  const origin = at(d, x)
  const left = at(d, x - 1.73), right = at(d, x + 1.73)
  const back = at(d - 2, x), front = at(d + 2, x)
  origin[1] = Math.max(origin[1], .5 * (left[1] + right[1]), .5 * (back[1] + front[1]))
  // Keep the boost decal below the bindings on a flat stretch of ice.
  const lift = rise > 1 ? 1 : .28
  return (u, v, h = .04) => {
    const p = origin.map((a, i) => a + (right[i] - left[i]) * (u / 3.46) + (front[i] - back[i]) * (v / 4))
    p[1] += (h + (v + 2) * rise / 4) * lift
    return p
  }
}

const surveyKey = Symbol('glacier')
function survey(f, layout, track) {
  const palette = basin(track), { edge } = layout
  const rows = []
  const span = (f.end - f.start) / 3
  const arches = new Set([10])
  const passes = Math.max(1, Math.round((span - 23) / 41))
  for (let j = 1; j <= passes; j++) {
    const crossing = 10 + (span - 23) * j / passes
    arches.add(Math.round(crossing + 3 * sin(f.phase + j)))
  }
  // A 780 m pass can take several seconds to come into view. Build
  // each new section as the approach brings it into sight, then reuse it.
  function sample(i) {
    if (rows[i]) return rows[i]
    const d = f.start + 3 * i, gap = depth(f, d)
    const q = channel(f, d, glacier)
    const phase = f.phase + 2.4 * i
    const k = skiDepth(f, d)
    const { center, radius } = frozenLane(f, d)
    const lane = [center * roadHalfWidth, radius * roadHalfWidth, k]
    const point = (x, y, u, light, shore = 0) =>
      ({ x: q.center + x, y: q.y + y, u, light, shore })
    const bed = trackBed.map(x => point(x, bermHeight(f, d, x / roadHalfWidth), x, lane))
    const bridge = arches.has(i)
    const banks = sides.map(side => {
      const t = side * 1.76 + f.phase, s = d - f.start
      const rise = sin(.107 * s + t), chip = cos(.59 * s + t)
      const mass = sin(.045 * s + t + f.shape) + .44 * cos(.13 * s + t)
      const h = 5.3 + palette[4] * (.52 + .34 * mass) + 1.3 * chip
      const foot = 15.8 + 1.65 * rise + 1.03 * chip - 1.6 * mass
      const width = layout.width(d, side)
      const shelf = width + edge.taper
      const lip = smooth(gap / 30)
      const wall = (r, y, u, frost, light, x, base, coast = false) =>
        point(side * mix(x, r, lip), mix(base, y, lip), u,
          [light, frost, k], coast && edge.seaLevel ? 1 - lip : 0)
      const heel = layout.height(d, side, 9)
      const crest = layout.height(d, side, width)
      return [
        point(side * 8, bed[side < 0 ? 0 : bed.length - 1].y - q.y, 8, [.86, 1, k]),
        wall(9.7, .72 + .14 * rise, 9.7, 1, .95, 9, heel),
        wall(11.5 + .74 * rise, 1.8 + .63 * rise + .26 * chip, 12, 1, 1, width, crest),
        wall(foot, 1.1 + .52 * chip, 16, 1, .57, shelf, edge.shelf, true),
        wall(foot + .7 * chip, .54 * h, 16 + .54 * h, 0, .31, shelf + 2, edge.shelf, true),
        wall(foot + 2.1 * rise, h, 16 + h, .1, .92, shelf + 4, edge.shelf, true),
        wall(foot + 2.1 * rise - .73, h + .63, 17 + h, 1, .85, shelf + 5, edge.shelf, true),
        wall(foot + 4.9, h + 1.41, 22 + h, 1, 1, shelf + 8, edge.shelf, true),
        wall(38, 8 + 6 * rise, 45, 1, .76, shelf + 16, edge.shelf, true),
        wall(58, 24 + 12 * mass, 72, .74, .8, outerShore, edge.shelf, true),
      ]
    })
    // Snowy evergreens, hearths and blue ice on courses carrying the
    // wilds atlas. Root them in the same bank rendered under the snow.
    let landmark
    if (track.id >= 3 && gap >= 30 && i % 3 === 1 && !bridge && sin(phase * .34) > .03) {
      const side = i % 2 ? 1 : -1
      const index = track.id === 4 ? 1 : cos(phase) > .57 ? 2 : 0
      const height = 7.5 + 1.5 * cos(phase * 1.37)
      const ground = banks[side > 0 ? 1 : 0][2].y
      landmark = { x: side * 12.75, height, index, ground }
    }
    rows[i] = { q, d, i, gap, phase, k, lane, bed, banks, bridge, palette, landmark, sculpture: null }
    return rows[i]
  }
  return sample
}

// The survey is shared across cameras. Only two projected strips and one
// UV record need to be live while a view streams its faces to the renderer.
const iceKey = Symbol('glacier projection')
function projection(shape) {
  const point = () => ({ p: [0, 0, 0], x: 0, u: 0, light: null })
  return { bed: shape.bed.map(point), banks: shape.banks.map(bank => bank.map(point)) }
}

function project(world, row, view = projection(row)) {
  const { at, sea, bankLimit = Infinity } = world
  // Banking stops at a fixed lateral coordinate in the projector. As the
  // whole glacier swings across it, split the flat bed at that crease.
  // A single chord spanning it would bury a runner by up to 25 cm.
  const center = row.q.center
  const limit = bankLimit - widths[0]
  const split = Math.abs(center) < limit ? center * widths[0] / limit : Math.sign(center) * bankLimit - center
  view.row = row
  const place = (v, out, u = v.u, x = v.x) => {
    // The coastal courses have a fixed sea plane outside the road bank.
    out.u = u
    out.x = x
    out.light = v.light
    out.p = at(row.d, x, v.y, out.p)
    if (v.shore) out.p[1] = mix(out.p[1], sea, v.shore)
  }
  for (let i = 0; i < row.bed.length; i++) {
    if (i === widths.length) place(row.bed[i], view.bed[i], split, center + split)
    else place(row.bed[i], view.bed[i])
  }
  // A low side view can put the lens inside the snowbank. Press just
  // the near shoulder below the sightline to the skis, keeping the
  // continuous snow surface and the opposite cliffs intact.
  const side = world.orbit ? smooth((Math.abs(world.sin) - .28) / .38) : 0
  for (let i = 0; i < row.banks.length; i++) {
    const bank = row.banks[i]
    const near = side && (bank[0].x - center) * world.sin < 0
    for (let j = 0; j < bank.length; j++) {
      const v = view.banks[i][j]
      place(bank[j], v)
      if (!near || v.u <= 8) continue
      const [x, y, z] = v.p
      if (z >= world.radius || Math.abs(x) >= 12) continue
      const ray = -(world.eye + .36) * z / world.radius - .21
      if (y > ray) v.p[1] = mix(y, ray, side * smooth((12 - Math.abs(x)) / 5))
    }
  }
  return view
}

// The pavement and its moving shoulder patch continue under the snow
// for the first and last few metres, on exactly the same triangles.
function pavement(draw, world, w, first, last) {
  const a = first.row, b = last.row
  const { quad } = draw, { track } = w
  const { edge } = world.layout
  const surface = draw.material?.(track, a.d) ?? 0
  const zone = track.zones && zoneAt(track, a.d)
  const patch = r => zone ? [shoreline(track, zone, r.d, w.tick) * roadHalfWidth, zone.side, 1] : undefined
  const start = patch(a), end = patch(b)
  for (let j = 1; j < first.bed.length; j++) {
    const u = first.bed[j - 1], v = first.bed[j], r = last.bed[j - 1], s = last.bed[j]
    quad(u.p, v.p, s.p, r.p, white, surface, [u.u, a.d, v.u, b.d, r.u, s.u],
      1, start, start, end, end)
  }
  for (let i = 0; i < 2; i++) {
    const x = first.banks[i], y = last.banks[i]
    for (let j = 1; j < x.length; j++) {
      const u = x[j - 1], v = x[j], r = y[j - 1], s = y[j]
      const mat = j < 3 ? edge.verge : j === 3 ? edge.beach : edge.floor
      const tint = j < 3 ? edge.tint : j === 3 ? edge.beachTint : white
      quad(u.p, v.p, s.p, r.p, tint, mat, [u.x, a.d, v.x, b.d, r.x, s.x])
    }
    // Taper each rail into the rising bank, leaving room for the skis.
    if (Math.min(a.gap, b.gap) >= 12) continue
    const rail = (r, x, y) => world.at(r.d, r.q.center + sides[i] * x,
      r.q.y + y - smooth(r.gap / 12) * 1.2)
    quad(rail(a, 8, 0), rail(a, 9.24, .14), rail(b, 9.24, .14), rail(b, 8, 0),
      a.i % 2 ? white : 0xe4497a, -11, [0, a.d, .14, b.d])
    quad(rail(a, 9.24, -.25), rail(a, 9.24, .97), rail(b, 9.24, .97), rail(b, 9.24, -.25),
      0x3a73a5, -11, [-.25, a.d, .97, b.d])
    quad(rail(a, 9.24, .97), rail(a, 9.69, .97), rail(b, 9.69, .97), rail(b, 9.24, .97), white)
  }
}

function terrain(draw, world, w, a, b) {
  const strip = projectedStrip(world, iceKey, project, a, b)
  const { first, last } = strip
  const coords = strip.coords ??= [0, 0, 0, 0, 0, 0]
  if (a.k < 1 || b.k < 1) pavement(draw, world, w, first, last)
  const { quad } = draw
  coords[1] = a.d
  coords[3] = b.d
  const band = (x, y, material, color) => {
    for (let j = 1; j < x.length; j++) {
      const u = x[j - 1], v = x[j], r = y[j - 1], s = y[j]
      coords[0] = u.u
      coords[2] = v.u
      coords[4] = r.u
      coords[5] = s.u
      quad(u.p, v.p, s.p, r.p, color, material, coords,
        1, u.light, v.light, s.light, r.light)
    }
  }
  band(first.bed, last.bed, 12, a.palette[0])
  for (let i = 0; i < 2; i++) band(first.banks[i], last.banks[i], -49, a.palette[1])
}

// Store the faceted arch and crystal fan in track space once. The front
// silhouette, including the pendant icicles, also paints the Canvas view.
function sculpture(row) {
  const { i, phase, palette, bridge } = row
  const points = [], faces = [], lights = []
  const point = (x, y, z) => {
    const v = { x, y, z, index: points.length }
    points.push(v)
    return v
  }
  function prism(x, y, z, lean, h, width, tint, spin) {
    const n = h < 0 ? 4 : 6
    const tip = point(x + lean, y + h, z)
    const ring = (k, radius) => {
      const vertices = []
      for (let j = 0; j < n; j++) {
        const a = spin + j * tau / n
        vertices.push(point(x + k * lean + radius * cos(a),
          y + k * h - radius * cos(a) * lean / h, z + radius * sin(a)))
      }
      return vertices
    }
    const root = ring(0, width)
    const cut = h < 0 ? null : ring(.63 + .12 * cos(spin), width * (.82 + .13 * sin(spin)))
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n
      const edge = cut || root
      if (cut) faces.push([root[j], root[k], cut[k], cut[j], tint, -50, [0, 0, 1, .78]])
      faces.push([edge[j], edge[k], tip, tip, tint, -50, [0, cut ? .78 : 0, 1, 1, .5, .5]])
    }
    if (h > 2) lights.push(tip)
  }
  if (bridge) {
    const n = 24
    let prev
    for (let j = 0; j <= n; j++) {
      const u = 2 * j / n - 1, x = u * 15.6
      const ripple = sin(phase + j * 1.04) + .48 * cos(phase + j * 2.1)
      const soffit = 13.4 + .65 * ripple - 16.5 * u ** 6
      const crown = 18.5 + 1.4 * ripple - 7.6 * u ** 4
      const z = -2.52 + .61 * ripple
      const a = point(x, soffit, z), b = point(x, soffit, 3.52)
      const c = point(x * 1.26, crown, z - .7)
      const d = point(x * 1.29, crown + .75, z + .19)
      const e = point(x * 1.29, crown + .97, 3.83)
      if (prev) {
        const uv = [x - 1.3, 3, x, 9]
        faces.push([prev[1], b, a, prev[0], palette[0], -49, uv, [.5, 0, 1]],
          [prev[0], a, c, prev[2], palette[1], -49, uv, [.79, 0, 1]],
          [prev[2], c, d, prev[3], white, -49, uv, [1, 1, 1]],
          [prev[3], d, e, prev[4], white, -49, uv, [1, 1, 1]])
      }
      prev = [a, b, c, d, e]
      if (Math.abs(u) < .89 && sin(j * 2.1 + phase) < .77) {
        const span = 1.8 + 1.6 * cos(phase - j * 3.5) + 2 * u * u
        prism(x, soffit + .48, z + .5, .12 * ripple, -span, .31 + .053 * span, palette[1], j)
      }
    }
  } else {
    const side = i % 2 ? 1 : -1
    const h = 5.1 + 2.08 * sin(phase)
    const spread = .81 + .43 * cos(phase * 1.31)
    for (let j = 0; j < 3; j++) {
      if (j !== 1 && sin(phase * .78 - j) > .58) continue
      const x = 12.3 + j * .69 + .44 * cos(phase)
      const color = j === 1 || sin(phase) > .61 ? palette[2] : palette[1]
      const lean = side * (1.51 * (j - 1) * spread + .93 * sin(phase - j))
      prism(side * x, .04, (j - 1) * 1.6, lean,
        j === 1 ? (1.31 + .52 * spread) * h : h * (.89 + .33 * cos(phase + j)), (.83 + .29 * j) * spread, color, phase + j)
    }
  }
  return { points, faces, lights }
}

function outcrop({ quad, billboard, vectors = [] }, world, row, alpha) {
  const { points, faces, lights } = row.sculpture ??= sculpture(row)
  for (const { index, x, y, z } of points)
    vectors[index] = world.at(row.d + z, row.q.center + x, row.q.y + y, vectors[index])
  for (const [a, b, c, d, color, m, uv, light] of faces)
    quad(vectors[a.index], vectors[b.index], vectors[c.index], vectors[d.index], color, m, uv, alpha, light)
  for (const tip of lights) billboard(vectors[tip.index], 3, 3, undefined, row.palette[2], alpha * .54, -9)
}

// The pink pennants on both sides mark the full usable width of the
// shelf. The vane bends about the mast so its leading edge stays fixed.
export function pennant(c) {
  const shade = c.createLinearGradient(0, 0, 200, 0)
  const pink = routeColor(glacier)
  shade.addColorStop(0, pink)
  shade.addColorStop(.3, '#ffd9ef')
  shade.addColorStop(.55, pink)
  shade.addColorStop(1, '#ca267e')
  c.fillStyle = shade
  c.fillRect(0, 0, 200, 224)
  c.fillStyle = 'white'
  c.fillRect(0, 186, 200, 24)
  c.translate(100, 95)
  c.fillStyle = '#0a2056'
  c.beginPath()
  c.arc(0, 0, 74, 0, tau)
  c.fill()
  c.scale(3, 3)
  fillSymbol(c, passages[glacier].icon, 'white')
}
function flags({ quad, billboard, atlas }, world, row, t, alpha) {
  for (const s of sides) {
    const wave = sin(t * .052 + row.phase)
    const at = (x, y, z = 0) => world.at(row.d + z, row.q.center + s * x, row.q.y + y)
    const mark = row.gap === 6
    const h = mark ? 6.42 : 3.51
    quad(at(9.65, 0), at(9.81, 0), at(9.81, h), at(9.65, h), 0x21345c, -1, undefined, alpha)
    quad(at(9.63, h * .67, -.02), at(9.83, h * .67, -.02), at(9.83, h, -.02),
      at(9.63, h, -.02), white, -1, undefined, alpha)
    const w = mark ? 2.93 : 1.48
    const vane = (u, v) => at(9.74 + w * u, h - .21 - v * w * 1.12 + u * .11 * wave,
      u * (.66 + .24 * wave))
    quad(vane(0, 0), vane(1, 0), vane(1, 1), vane(0, 1), white, -2, atlas?.pennant, alpha)
    billboard(at(9.73, h), .42, .42, undefined, white, alpha, -4)
    billboard(at(9.73, h), 2.41, 2.41, undefined, 0xff8bca, alpha * .81, -9)
  }
}

// World-locked snow falls in sheets along the track. A flake fades at
// both ends of its path and again on approach to the near plane.
function squall(row, side, t, compact, emit) {
  const { phase, k } = row
  if (!k) return
  for (let j = 0; j < (compact ? 5 : 13); j++) {
    const a = phase * 4.07 + j * 7.4
    const y = mod(a * 3.9 - t * (.035 + .012 * cos(a)), 13)
    const x = mod(2.11 * a + side * t * .063 + .81 * sin(t * .039 + a), 27) - 13.5
    const alpha = k * smooth(y) * smooth(13 - y) * smooth(13.5 - Math.abs(x))
    if (alpha > .03) emit(x, y, 1.41 * sin(a), .052 + .095 * sin(4 * a) ** 4, alpha)
  }
}

const feature = r => r.bridge || (r.gap >= 15 && r.i % 3 === 1)
const marker = r => r.gap === 6 || (r.gap >= 22 && r.i % 7 === 0)
export function glacierSection(draw, world, w, p, z, f, t) {
  const sample = instanceBy(f, surveyKey, world.layout, survey, w.track)
  const i = (z - f.start) / 3, a = sample(i), b = sample(i + 1)
  terrain(draw, world, w, a, b)
  const delta = z - p.d
  const fade = visibility(delta, world.compact ? 95 : 136, world)
  if (a.landmark && draw.atlas?.wilds) {
    const { x, height, index, ground } = a.landmark
    const at = (d, u, y) => world.at(d, a.q.center + u, y)
    rooted(draw.quad, at, { height: () => ground }, z, x, height, height,
      draw.atlas.wilds[index], .403, index ? 0 : .02 * sin(.052 * t + a.phase), 0, world)
  } else if (a.bridge || (feature(a) && fade > .02 && (!world.compact || i % 4 < 2))) {
    outcrop(draw, world, a, a.bridge ? 1 : fade)
  }
  if (marker(a)) flags(draw, world, a, t, 1)
  if (Math.abs(delta) > 60) return
  const flow = visibility(delta, 60, world)
  const { billboard } = draw
  const at = (x, y, u) => world.at(z + u, a.q.center + x, a.q.y + y)
  squall(a, f.side, t, world.compact, (x, y, u, r, alpha) => {
    const pos = at(x, y, u)
    if (pos[2] < 2 || Math.abs(pos[0]) > pos[2] * world.sideLimit + r) return
    billboard(pos, r, r * 1.26, undefined, white, alpha * flow * smooth((pos[2] - 2) / 7),
      -4, f.side * .72)
  })
  if (a.k && !(i % 3)) {
    const x = 11 * (i % 2 ? 1 : -1) + 2.5 * sin(t * .024 + a.phase)
    billboard(at(x, 1.45, 0), 9.5, 1.6, undefined, 0xdafcff, flow * a.k * .42, -17, .14 * f.side)
  }
}

// All opaque glacier geometry joins the existing ground pass. The ice
// reflects the live pack, whereas snow scatters light into the shadows.
export const glacierMaterial = `
// @glsl
vec4 snowRun(vec4 c){
  vec2 flow=texture(weatherField,uv*vec2(.129,.054)).rg-.5;
  float grit=tile(0,uv*vec2(.69,.43)).g-.41;
  float speedLine=abs(uv.x-normal.x)-normal.y;
  float rim=speedLine+.59*flow.x+.21*grit;
  float snow=smoothstep(-.21,.24,rim);
  float dust=flow.y+.41*grit;
  float groove=abs(abs(uv.x-normal.x)-normal.y-.42+.08*flow.y);
  float line=exp(-21.*groove)*(1.-smoothstep(8.,38.,view.z));
  float drift=tile(4,uv*vec2(.079,.166)+flow*.15).g-.59;
  vec3 powder=vec3(.675,.758,.86)+.26*dust+.12*flow.x+.24*drift;
  powder-=vec3(.16,.12,.08)*line;
  powder+=.032*sin(.29*uv.y+.51*uv.x)+.94*max(.0,grit-.21);
  float bank=smoothstep(5.5,8.,abs(uv.x));
  powder=mix(powder,powder*vec3(.71,.82,.98),bank*.73);
  if(snow<1.){
    vec3 incident=normalize(view);
    vec2 bend=uv+.19*flow+.069*grit;
    vec3 crack=tile(8,bend*.116);
    // Parallax between the buried fissures and the skate scratches
    // separates the two layers as the eye moves across the ice.
    vec2 deep=bend+.67*incident.xz+.58*flow;
    vec3 core=tile(8,vec2(deep.x+.57*deep.y,deep.y-.57*deep.x)*.049);
    float seam=smoothstep(.63,.89,crack.r);
    float bubble=smoothstep(.63,.9,core.r);
    float polished=pow(1.-abs(incident.y),3.);
    vec3 env=vec3(.25,.39,.68)+.31*core+.17*flow.x;
    vec3 reflectionColor=reflected(.014*flow.y+.012*(crack.r-.59),env);
    vec3 ice=c.rgb*(.43+.57*core.r)+vec3(.02,.29,.39)*crack.r;
    ice+=vec3(.18,.48,.62)*bubble+.17*flow.y;
    ice=mix(ice,reflectionColor,.33+.34*polished);
    float scrape=tile(0,uv*vec2(2.4,.046)).r-.38;
    ice+=vec3(.49,.75,.81)*seam+.14*scrape;
    ice+=vec3(.24,.47,.51)*exp(-4.8*abs(rim+.11));
    powder=mix(ice,powder,snow);
  }
  c.rgb=powder;
  c.a*=smoothstep(.015,.89,normal.z+.25*(flow.x+grit)+.19*bank);
  return c;
}
vec4 iceCliff(vec4 c,bool prism){
  vec3 n=normalize(cross(dFdx(view),dFdy(view)));
  vec3 eye=normalize(-view);
  vec3 ray=reflect(-eye,n);
  float facing=abs(dot(n,eye));
  float lit=.5+.5*dot(n,lightDir);
  float gloss=pow(saturate(dot(ray,normalize(lightDir))),24.);
  if(prism){
    float rim=1.-smoothstep(.017,.064+fwidth(uv.x),min(uv.x,1.-uv.x));
    float cap=smoothstep(.775,.79,uv.y);
    float core=.16+.21*uv.y+.35*lit+.41*ray.x;
    float internal=tile(8,uv*vec2(.54,1.32)+ray.xy*.2).r-.56;
    core=max(.14,core+internal*.58);
    float gleam=pow(saturate(1.-facing),3.);
    c.rgb*=core+.26*cap+.36*gleam;
    c.rgb+=vec3(.14,.16,.21)*sq(uv.y)+.31*rim+.48*gloss;
    c.rgb+=vec3(.11,.22,.31)*exp(-51.*sq(uv.x-.68));
    return c;
  }
  vec2 swirls=texture(weatherField,uv*.08).rg-.5;
  vec3 ice=tile(8,uv*vec2(.071,.121)+.24*swirls);
  float strata=sin(uv.x*2.14+6.8*swirls.x+.36*uv.y);
  float vein=smoothstep(.71,.93,ice.r+.14*swirls.y);
  float frosted=smoothstep(.31,.92,normal.y+.21*swirls.y);
  float back=sq(1.-facing);
  vec3 core=vec3(.043,.064,.26)+c.rgb*(.07+.44*lit+.23*back);
  core+=vec3(.06,.13,.23)*(strata*.29+.87*swirls.x+1.87*(ice.r-.57));
  core*=.57+.66*normal.x;
  core+=vec3(.29,.72,.81)*vein+.39*gloss;
  vec3 cap=vec3(.73,.84,.97)*(.38+.39*normal.x+.29*lit+.23*swirls.x);
  c.rgb=mix(core,cap,frosted);
  c.a*=smoothstep(0.,.77,normal.z);
  return c;
}
// @endglsl
`

export const glacierBackdrop = `
// @glsl
vec3 polarSky(vec3 c) {
  if(normal.x<=0.)return c;
  vec2 off=texture(weatherField,uv*.52+clock*vec2(.00053,.00011)).rg-.5;
  vec2 q=vec2(mirror(uv.x+1.+.087*sin(normal.z)+.037*off.x),clamp(uv.y+.126+.036*off.y,.015,.973));
  vec3 glow=texture(tempest,vec2(q.x,(q.y+normal.y)/6.)).rgb;
  return mix(c,glow,normal.x);
}
// @endglsl
`

// Canvas shares the surveyed crests, ice lane, silhouettes and wind field.
// Only the shading differs. The mirrored ice tile takes the place of the
// live reflection and the far facets collapse into one vertical wash.
export function paintGlacier(c, w, p, f, a, b, pixels, t, width, brush) {
  const { gradient, oval, poly, strip, terrainTexture, flag, road, greenery, hex } = brush
  const sample = instanceBy(f, surveyKey, environment(w.track, w.seed), survey, w.track)
  const i = (a.d - f.start) / 3, near = sample(i), far = sample(i + 1)
  const { palette, lane } = near
  const point = (r, pt) => ({
    d: r.d, s: pt.s, x: pt.x + pt.s * r.q.center,
    y: Math.round((pt.y - pt.s * r.q.y) * pixels) / pixels,
  })
  const l = point(near, a), r = point(far, b)
  const s = l.s
  const k = (near.k + far.k) / 2
  if (k < 1) road(c, l, r, a.d, w.track, false, w.tick, pixels)
  const deep = hex(palette[0]), shine = hex(palette[1])
  c.globalAlpha = k
  for (let j = 0; j < 2; j++) {
    const v = near.banks[j], u = far.banks[j]
    const band = (i, h, color) => poly(c, color,
      a.x + a.s * v[i].x, a.y - a.s * v[i].y, b.x + b.s * u[i].x, b.y - b.s * u[i].y,
      b.x + b.s * u[h].x, b.y - b.s * u[h].y, a.x + a.s * v[h].x, a.y - a.s * v[h].y)
    const top = a.y - v[5].y * s
    const cliff = gradient(c, top, l.y - top, '#dfffff', shine, deep, '#173671')
    band(9, 7, '#9ec5e7')
    band(7, 5, '#edffff')
    band(5, 3, cliff)
    band(5, 4, i % 3 ? '#60a5ff3a' : '#eefcff2d')
    band(4, 3, i % 2 ? '#23427644' : '#32a5ff39')
    band(3, 2, '#93b1dd')
    band(2, 0, '#d4e6fc')
  }
  strip(c, l, r, -8.08, 8.08, '#d8ecff')
  const [x, radius] = lane, [y, end] = far.lane
  const ice = (start, next, color) => poly(c, color, l.x + s * (x - start), l.y,
    l.x + s * (x + start), l.y, r.x + r.s * (y + next), r.y,
    r.x + r.s * (y - next), r.y)
  ice(radius + .23, end + .23, '#f4ffff')
  ice(radius + .11, end + .11, shine)
  ice(radius, end, deep)
  terrainTexture(c, 8, l, r, x - radius, x + radius, y - end, y + end, .53 * k, pixels)
  for (const side of sides) {
    strip(c, l, r, side * 6.6, side * 8.1, '#abc7f1')
    strip(c, l, r, side * 7.6, side * 8.1, '#92b3df')
  }
  if (near.landmark) {
    const { x, index, height, ground } = near.landmark
    greenery(c, 3, index, l.x + s * x, a.y - s * ground, s * height)
  } else if (feature(near) && (near.bridge || l.d < p.d + 104)) {
    const { faces } = near.sculpture ??= sculpture(near)
    for (const [v, u, m, n, tint, material, uv] of faces) {
      // Only the front of each prism and the cap of each span are visible.
      if (material === -50 && v.z + u.z > 2 * n.z && uv[1]) continue
      const glass = material === -50
      const color = glass ? uv[1] ? '#f0ffff' : v.x < u.x ? hex(tint) : '#629bd7'
        : tint === white ? '#e3fdff' : tint === palette[0] ? deep
          : gradient(c, l.y - n.y * s, (n.y - v.y) * s, shine, deep)
      poly(c, color,
        l.x + s * v.x, l.y - s * v.y, l.x + s * u.x, l.y - s * u.y,
        l.x + s * m.x, l.y - s * m.y, l.x + s * n.x, l.y - s * n.y)
    }
  }
  c.globalAlpha = 1
  if (marker(near)) for (const side of sides) {
    const x = l.x + side * 9.73 * s
    const mark = near.gap === 6
    const h = (mark ? 6.42 : 3.51) * s
    const w = (mark ? 2.93 : 1.48) * s
    c.fillStyle = '#1e3361'
    c.fillRect(x - s * .09, l.y - h, s * .18, h - s * .57)
    c.drawImage(flag(), x + (side < 0 ? -w : 0), l.y - h + s * .21, w, w * 1.12)
  }
  if (l.d < p.d + 60) squall(near, f.side, t, true, (dx, y, u, r, alpha) => {
    const x = l.x + s * dx
    if (x < 0 || x > width || s > 124) return
    c.globalAlpha = alpha * visibility(l.d - p.d, 60)
    oval(c, 'white', x, l.y - s * y, r * s * .61)
  })
  c.globalAlpha = 1
}
