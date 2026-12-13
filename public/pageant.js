import { sides } from './math.js'
import { projectionPool, unitRing, vectorAt } from './mesh.js'

const face = [0, 0, 1, 1]

function normal(out, x, y, z) {
  const scale = 1 / Math.sqrt(x * x + y * y + z * z)
  out[0] = x * scale
  out[1] = y * scale
  out[2] = z * scale
  return out
}

// A closed ellipsoid with a lateral offset at each pole. The inverse
// transpose keeps the light attached to the skin when a limb leans.
// Immediate streams can lend the same vector pool to consecutive shapes.
export function orb(quad, color, x, y, z, rx, ry, rz, steps = 8, rows = 4, lean = 0, m = -5, alpha = 1, vectors = [], transform) {
  const ring = unitRing(steps), arc = unitRing(rows * 2)
  const stride = 2 * steps
  for (let j = 0; j <= rows; j++) {
    const pole = !j || j === rows
    const v = -arc[j][0], radius = pole ? 0 : arc[j][1]
    const base = j * stride
    for (let i = 0; i < (pole ? 1 : steps); i++) {
      const k = base + 2 * i, u = radius * ring[i][0], w = radius * ring[i][1]
      const p = vectorAt(vectors, k)
      p[0] = x + u * rx + v * lean
      p[1] = y + v * ry
      p[2] = z + w * rz
      const n = normal(vectorAt(vectors, k + 1), u / rx, (v - lean * u / rx) / ry, w / rz)
      transform?.(p, n)
    }
    if (!j) continue
    // Pair adjacent pole triangles on the stream's common diagonal.
    const bottom = j === 1, cap = bottom || pole
    const start = bottom ? base : base - stride
    for (let i = 0; i < steps; i += cap ? 2 : 1) {
      const first = start + 2 * i
      const mid = i + 1 === steps ? start : first + 2
      const last = i + 2 >= steps ? start : first + 4
      const a = bottom ? 0 : pole ? base : first
      const b = bottom ? first : pole ? last : first + stride
      const c = cap ? mid : mid + stride
      const d = bottom ? last : pole ? first : mid
      quad(vectors[a], vectors[b], vectors[c], vectors[d], color, m, face, alpha,
        vectors[a + 1], vectors[b + 1], vectors[c + 1], vectors[d + 1])
    }
  }
}

export const stackTop = Object.freeze([.28, .72])
export const railOffset = .14
export const wheelRadius = .133

const cream = 0xfff2d2, gold = 0xffad16, red = 0xf31a2f, blue = 0x106ce2
const white = 0xf5fbff, ink = 0x132048, glass = 0x194871, alloy = 0xb3d7ed
const cyan = 0x28f7ff, pink = 0xff288f
const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]]

// Author in the direction of travel. A station gives the distance along
// the axis, two radii and an optional offset in the cross-section plane.
// Bake the indices and smooth normals once, keeping end caps sharp.
function build(shape, compact) {
  const points = [], indices = [], colors = [], materials = [], axisNormal = []
  let moving = Infinity
  function point(x, y, z, u, v, w) {
    const n = normal(axisNormal, u, v, w)
    const k = points.length / 3
    points.push(x, y, z, n[0], n[1], n[2])
    return k
  }
  function panel(a, b, c, d, color, material = -5) {
    indices.push(a, b, c, d)
    colors.push(color)
    materials.push(material)
  }
  function sweep(axis, count, paint, stations, material = -5, inset) {
    const ring = count === 4 ? corners : unitRing(count)
    const last = stations.length - 1
    function vertex(d, u, v, h, s, t) {
      return axis === 0 ? point(d, u, v, h, s, t)
        : axis === 1 ? point(v, d, u, t, h, s)
        : point(u, v, d, s, t, h)
    }
    const rows = stations.map(([d, a, b = a, u = 0, v = 0]) => {
      const row = []
      for (let i = 0; i < count; i++) row.push([d, u + a * ring[i][0], v + b * ring[i][1]])
      return row
    })
    const tint = typeof paint === 'function' ? paint : Array.isArray(paint) ? j => paint[j] : () => paint
    let previous
    for (let j = 0; j <= last; j++) {
      const [d, a, b = a] = stations[j]
      // Soften rectangular corners without flattening the narrow edge.
      const along = count === 4 ? Math.sqrt(b) : b, across = count === 4 ? Math.sqrt(a) : a
      const next = [], cap = []
      for (let i = 0; i < count; i++) {
        const [, u, v] = rows[j][i]
        const l = rows[Math.max(0, j - 1)][i], r = rows[Math.min(last, j + 1)][i]
        const s = along * ring[i][0], t = across * ring[i][1]
        const h = (s * (l[1] - r[1]) + t * (l[2] - r[2])) / (r[0] - l[0])
        next.push(vertex(d, u, v, h, s, t))
        if (!j || j === last) cap.push(vertex(d, u, v, j ? 1 : -1, 0, 0))
      }
      // Raised outer discs on the wheels and eyes share their rim vertices.
      if (!j) cap.reverse()
      if (inset && cap.length && (j ? d > 0 : d < 0)) {
        const [, , , x, y] = stations[j]
        const dir = j ? 1 : -1
        const hub = vertex(d + a*.18*dir, x, y, dir, 0, 0)
        const inner = rows[j].map(([,u,v]) =>
          vertex(d + a*.09*dir, x + (u-x)*.77, y + (v-y)*.77, dir, (u-x)/a*.23, (v-y)/b*.23))
        if (!j) inner.reverse()
        for (let i = 0; i < count; i++) {
          const k = (i+1) % count
          panel(cap[i], cap[k], inner[k], inner[i], inset[0])
          if (i%2 === 0) panel(hub, inner[i], inner[k], inner[(i+2)%count], inset[i%4 ? 2 : 1])
        }
      } else for (let i = 1; i + 1 < cap.length; i += 2)
        panel(cap[0], cap[i], cap[i+1], cap[Math.min(count-1, i+2)], tint(j ? j - 1 : 0, 0), material)
      if (j) for (let i = 0; i < count; i++) {
        const k = (i + 1) % count
        panel(previous[i], previous[k], next[k], next[i], tint(j - 1, i), material)
      }
      previous = next
    }
  }
  function box(color, x, y, z, width, height, depth) {
    const edge = v => [v, height / 2, depth / 2, y, z]
    sweep(0, 4, color, [edge(x - width / 2), edge(x + width / 2)])
  }
  function oval(color, x, y, z, rx, ry, rz, n = 6, rows = 3, lean) {
    const ids = new Map()
    function id(p, n) {
      if (!ids.has(p)) ids.set(p, point(...p, ...n))
      return ids.get(p)
    }
    orb((a, b, c, d, tint, m, uv, alpha, na, nb, nc, nd) => {
      panel(id(a, na), id(b, nb), id(c, nc), id(d, nd), tint, m)
    }, color, x, y, z, rx, ry, rz, n, rows, lean)
  }
  shape({ compact, sweep, box, oval, animate() { moving = points.length } })
  return {
    points: new Float32Array(points), indices: new Uint16Array(indices),
    colors: new Uint32Array(colors), materials: new Int8Array(materials), moving,
  }
}

// Indigo throat, standing gores, wicker gondola and a swinging burner.
function balloon({ compact, sweep, animate }) {
  const bands = [gold, 0x124ab5, gold, red, cream, blue, blue, blue, blue]
  const panel = (j, i) => {
    const color = bands[j]
    return compact || i % 2 ? color : color - ((color >> 3) & 0x1f1f1f)
  }
  sweep(1, compact ? 10 : 20, panel, [
    [-.29, .078], [-.262, .085], [-.176, .172], [-.062, .279],
    [.08, .35], [.223, .362], [.353, .322], [.433, .259], [.482, .157], [.5, .036],
  ])
  animate()
  sweep(1, compact ? 4 : 8, j => j ? 0xffc756 : 0xaa5622, [
    [-.5, .059], [-.42, .074], [-.397, .079],
  ])
  for (const s of sides) for (const k of sides) {
    if (compact && k !== s) continue
    sweep(1, 4, 0x613635, [
      [-.416, .005, .005, k * .055, s * .055], [-.254, .005, .005, k * .061, s * .061],
    ])
  }
  if (!compact) sweep(1, 6, j => j ? 0xff7927 : 0xffed84, [
    [-.402, .027], [-.348, .047], [-.28, .018],
  ])
}

// The gunwale follows the narrowing stem. A pair of convex sail skins
// share the mast, curving away from the wind across their chords.
function sailboat({ compact, sweep, box, oval, animate }) {
  sweep(1, 8, [blue, 0x14367c, white], [
    [-.065, .085, .368, 0, -.06], [.04, .148, .484, 0, -.015],
    [.059, .154, .49, 0, -.01], [.091, .145, .5],
  ])
  sweep(1, 4, [white, glass, white], [
    [.086, .104, .185, 0, -.068], [.127, .097, .149, 0, -.084],
    [.163, .094, .108, 0, -.098], [.18, .101, .116, 0, -.098],
  ])
  box(alloy, .043, .526, 0, .017, .874, .017)
  if (!compact) {
    for (const s of sides) {
      for (const p of [-.137, -.05]) box(white, p, .145, .097 * s, .012, .044, .008)
      for (const p of [-.154, -.044, .066]) {
        const offset = .142 - Math.abs(p + .012) * .126
        oval(ink, p, .009, s*offset, .02, .016, .012, 4, 2)
      }
      box(white, -.296, .121, .087 * s, .133, .012, .009)
      box(alloy, -.35, .104, .087 * s, .009, .044, .009)
    }
    sweep(1, 4, alloy, [[.09, .004, .005, 0, .463], [.953, .004, .005, 0, .044]])
  }
  animate()
  box(gold, -.193, .213, 0, .511, .014, .021)
  const main = []
  for (let i = 0; i <= 5; i++) {
    const f = i / 5
    const span = .238 * (1 - f) + .008 + .048 * Math.sin(f * Math.PI)
    main.push([.218 + .695 * f, .026 * (1 - f) + .004, span, 0, .043 - span])
  }
  sweep(1, compact ? 4 : 12, j => j % 2 ? white : red, main)
  sweep(1, compact ? 4 : 8, white, [
    [.192, .025, .184, 0, .227], [.46, .021, .114, 0, .157], [.852, .006, .006, 0, .049],
  ])
  if (!compact) sweep(0, 4, red, [[-.108, .008, .006, .935], [.044, .03, .005, .949]])
}

function dolphin({ compact, sweep, oval, animate }) {
  const count = compact ? 6 : 12
  const tint = (j, i) => {
    const n = unitRing(count * 2)[i * 2 + 1][0]
    return n < -.39 ? white : n < .45 ? 0x37cafa : 0x1461cc
  }
  for (const s of sides) {
    if (compact) oval(ink, .281, .084, .124*s, .044, .041, .025, 6, 2)
    else {
      const edge = z => [z, .043, .049, .277, .083]
      sweep(2, 10, white, [edge(.121*s-.014), edge(.121*s+.014)], -5, [white, 0x061029, 0x061029])
      oval(white, .291, .096, .143*s, .012, .011, .006, 4, 2)
    }
    const fin = [[.068, .074, .039, .105, -.012], [.177, .062, .024, .072, -.099],
      [.254, .038, .018, -.005, -.154], [.287, .009, .005, -.088, -.161]]
    sweep(2, compact ? 4 : 6, blue, (s < 0 ? fin.reverse() : fin).map(([z,...p]) => [z*s,...p]))
  }
  sweep(1, compact ? 4 : 6, 0x1252b5, [[.176, .034, .119, 0, .016], [.259, .025, .067, 0, -.014],
    [.316, .008, .012, 0, -.082]])
  // A narrow shadow separates the rostrum from the lower jaw.
  if (!compact) sweep(0, 4, ink, [[.284, .004, .121, .025], [.333, .007, .098, .001],
    [.393, .007, .073, -.011], [.491, .004, .04, -.016]])
  animate()
  sweep(0, count, tint, [
    [-.431, .024, .033, -.151], [-.328, .05, .049, -.053],
    [-.214, .083, .08, .048], [-.029, .135, .12, .106],
    [.151, .173, .154, .09], [.259, .16, .137, .075],
    [.314, .129, .115, .053], [.353, .085, .077, .026],
    [.413, .053, .063, .006], [.477, .039, .046, -.003], [.5, .019, .022, -.006],
  ])
  const fin = [[-.199, .008, .005, -.485, -.228], [-.103, .081, .019, -.409, -.17],
    [0, .052, .038, -.389, -.149], [.103, .081, .019, -.409, -.17], [.199, .008, .005, -.485, -.228]]
  sweep(2, compact ? 4 : 6, 0x1078dc, fin)
}

function train({ compact, sweep, box, oval, animate }) {
  const [x, top] = stackTop
  box(red, -.025, .247, 0, .888, .08, .318)
  box(ink, -.025, .289, 0, .91, .039, .33)
  const boiler = (d, r) => [d, r, r, .402]
  sweep(0, compact ? 6 : 10, [blue, gold, blue, gold, ink], [
    boiler(-.235, .117), boiler(.025, .129), boiler(.057, .131),
    boiler(.271, .131), boiler(.303, .132), boiler(.397, .123),
  ])
  sweep(1, compact ? 4 : 8, [ink, red, ink], [
    [.482, .048, .048, 0, x], [.632, .053, .053, 0, x],
    [.69, .091, .091, 0, x], [top, .087, .087, 0, x],
  ])
  sweep(1, 4, [red, glass, red, blue], [
    [.294, .143, .131, 0, -.306], [.414, .142, .132, 0, -.306],
    [.548, .137, .132, 0, -.306], [.574, .15, .142, 0, -.306], [.616, .169, .178, 0, -.306],
  ])
  for (const s of sides) box(red, -.307, .48, .142*s, .027, .165, .013)
  sweep(1, 4, red, [[.048, .168, .053, 0, .447], [.244, .149, .048, 0, .375]])
  sweep(0, compact ? 4 : 8, [gold, 0xfff797], [boiler(.374, .078), boiler(.433, .069), boiler(.449, .045)])
  if (!compact) {
    oval(gold, .116, .528, 0, .056, .089, .056)
    box(gold, -.304, .412, 0, .274, .022, .294)
    box(gold, -.304, .546, 0, .274, .016, .291)
    for (const s of sides) {
      box(red, -.44, .48, .134*s, .025, .153, .034)
      box(red, -.177, .48, .134*s, .025, .153, .034)
    }
    sweep(1, 8, gold, [[.61, .056, .056, 0, x], [.635, .058, .058, 0, x]])
  }
  for (const s of sides) for (const d of [-.31, 0, .31]) {
    const z = s * railOffset
    const wheel = (p, r) => [p, r, r, d, wheelRadius]
    sweep(2, compact ? 8 : 12, 0x49233e, [wheel(z - .024, wheelRadius), wheel(z + .024, wheelRadius)],
      -5, [gold, red, 0x991335])
  }
  animate()
  for (const s of sides) box(cream, 0, wheelRadius, s*(railOffset+.052), .665, .03, .026)
}

function biplane({ compact, sweep, oval, animate }) {
  sweep(0, compact ? 6 : 10, [red, red, gold, red, ink, alloy], [
    [-.484, .026, .028, .017], [-.263, .057, .052], [-.132, .087, .085],
    [-.1, .094, .089], [.245, .126, .125], [.348, .127, .122], [.409, .096, .093],
  ])
  for (const y of [.205, -.075]) {
    const color = y > 0 ? gold : 0xff6413
    const tip = y > 0 ? .54 : .439
    const mid = y > 0 ? .143 : .088
    const wing = (z, r) => [z, r, .019, mid, y + .025 * Math.abs(z)]
    const rows = [wing(-tip, .092), wing(tip, .092)]
    if (!compact) rows.splice(1, 0, wing(.035-tip, .135), wing(tip-.035, .135))
    sweep(2, compact ? 4 : 8, j => compact || j === 1 ? color : red, rows)
    for (const s of sides) {
      if (compact && y < 0) continue
      const z = y > 0 ? .28 * s : .123 * s
      sweep(1, 4, 0x8e2535, [[-.089, .01, .011, z, .10], [.216, .01, .011, z, y > 0 ? .217 : .073]])
    }
  }
  sweep(1, 4, [red, gold, red], [
    [.015, .02, .097, 0, -.377], [.122, .018, .078, 0, -.398],
    [.159, .016, .062, 0, -.408], [.204, .01, .031, 0, -.405],
  ])
  oval(gold, -.389, .033, 0, .111, .021, .216, compact ? 4 : 8, 2)
  for (const s of sides) {
    const z = .118*s
    sweep(1, 4, ink, [[-.21, .013, .013, z, .159], [-.079, .015, .014, .058*s, .104]])
    sweep(2, compact ? 6 : 10, ink, [[z-.023, .078, .078, .159, -.207], [z+.023, .078, .078, .159, -.207]],
      -6, compact ? undefined : [ink, gold, gold])
  }
  if (!compact) {
    oval(glass, -.033, .09, 0, .088, .068, .069, 8, 3)
    oval(gold, .438, 0, 0, .062, .045, .045)
  }
  animate()
  sweep(1, 4, [cream, ink, cream], [
    [-.264, .02, .009, 0, .429], [-.228, .036, .012, 0, .429],
    [.228, .036, .012, 0, .429], [.264, .02, .009, 0, .429],
  ])
}

function cruiser({ compact, sweep, oval, animate }) {
  const body = (j, i) => j === 0 ? ink : i < (compact ? 2 : 3) || i >= (compact ? 6 : 9) ? white : 0x7b8dc4
  sweep(0, compact ? 8 : 12, body, [
    [-.339, .075, .115, .025], [-.29, .124, .184, .014], [-.048, .13, .232],
    [.259, .084, .153, -.016], [.5, .015, .029, -.035],
  ])
  sweep(0, compact ? 6 : 10, j => j === 1 ? pink : glass, [
    [-.21, .085, .128, .111], [-.105, .144, .164, .108],
    [-.081, .148, .167, .107], [.108, .14, .151, .075], [.314, .02, .08, .046],
  ])
  for (const s of sides) {
    const z = s * .22
    sweep(0, 4, pink, [[-.237, .016, .033, .011, z*.84], [.002, .012, .036, .004, z],
      [.384, .004, .007, -.028, z*.49]])
    sweep(1, 4, white, [[.021, .055, .078, .126*s, -.231], [.188, .013, .034, .172*s, -.321]])
    if (!compact) {
      sweep(0, 6, ink, [[-.344, .048, .06, .061, z*.817], [-.189, .044, .056, .064, z*.823]])
      sweep(0, 4, pink, [[-.185, .007, .026, -.042, z*.918], [.078, .008, .016, -.052, z*.905]])
      sweep(0, 4, cyan, [[.291, .01, .017, -.014, z*.623], [.416, .008, .014, -.021, z*.372]])
    }
  }
  oval(cyan, 0, -.121, 0, .141, .027, .164, 8, 2)
  animate()
  sweep(0, compact ? 4 : 8, cyan, [[-.5, .015, .014, .031], [-.327, .064, .092, .019]])
  if (!compact) for (const s of sides)
    sweep(0, 6, 0x60f5ff, [[-.41, .013, .018, .058, .18*s], [-.34, .038, .045, .06, .18*s]])
}

const models = [balloon, sailboat, dolphin, train, biplane, cruiser].map(shape =>
  [build(shape, false), build(shape, true)])
const scratch = Symbol('pageant')
const vectors = () => []

// Unit length from tail to nose (+X), or height for the balloon. The boat
// rides at the waterline and the engine rests on its wheel contact plane.
// Train time is wheel angle in radians. Other actors use simulation ticks.
export function pageant(quad, kind, center, size, yaw = 0, pitch = 0, roll = 0, t = 0, alpha = 1, compact = false) {
  const { points, indices, colors, materials, moving } = models[kind][compact ? 1 : 0]
  const pool = projectionPool(quad, scratch, vectors)
  const beat = kind === 3 ? t : t * (kind === 4 ? .41 : kind === 2 ? .114 : kind === 5 ? .25 : .037)
  const s = Math.sin(beat), c = Math.cos(beat)
  const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  const xx = ca*cb, xy = sa*sr-ca*sb*cr, xz = -sa*cr-ca*sb*sr
  const yx = sb, yy = cb*cr, yz = cb*sr
  const zx = sa*cb, zy = -ca*sr-sa*sb*cr, zz = ca*cr-sa*sb*sr
  for (let i = 0, k = 0; i < points.length; i += 6, k += 2) {
    const p = vectorAt(pool, k), n = vectorAt(pool, k + 1)
    let x = points[i], y = points[i+1], z = points[i+2]
    let u = points[i+3], v = points[i+4], w = points[i+5]
    if (i >= moving) {
      if (kind === 0) {
        x -= (y + .265) * .129 * s
        v += u * .129 * s
      } else if (kind === 1) {
        const wind = .098 + .065 * s
        z -= (x - .043) * wind
        u += w * wind
      } else if (kind === 2 && x < 0) {
        y += .52 * x * x * s
        u -= 1.04 * x * s * v
      } else if (kind === 3) {
        x += .057 * c
        y -= .057 * s
      } else if (kind === 4) {
        const a = y, b = v
        y = c*y-s*z
        z = s*a+c*z
        v = c*v-s*w
        w = s*b+c*w
      } else if (kind === 5 && x < -.37) {
        x += .022*s
      }
      if (kind <= 2) {
        normal(n, u, v, w)
        u = n[0]
        v = n[1]
        w = n[2]
      }
    }
    p[0] = center[0] + size*(xx*x + xy*y + xz*z)
    p[1] = center[1] + size*(yx*x + yy*y + yz*z)
    p[2] = center[2] + size*(zx*x + zy*y + zz*z)
    n[0] = xx*u + xy*v + xz*w
    n[1] = yx*u + yy*v + yz*w
    n[2] = zx*u + zy*v + zz*w
  }
  for (let i = 0, j = 0; j < colors.length; i += 4, j++) {
    const a = indices[i], b = indices[i+1], c = indices[i+2], d = indices[i+3]
    quad(pool[a], pool[b], pool[c], pool[d], colors[j], materials[j], face, alpha,
      pool[a+1], pool[b+1], pool[c+1], pool[d+1])
  }
}
