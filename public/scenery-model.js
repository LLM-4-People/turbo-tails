import { buildings } from './scenery-buildings.js'
import { instance } from './instance.js'
import { faceAxis, projectionPool } from './mesh.js'
import { mix, smooth } from './math.js'
import { bankPoint } from './environment.js'

// Read each drawing as horizontal sections through the object. Heights,
// left and right edges, half-depth and optional fore/aft offset are in
// hundredths of the cell. The span also selects the painted surface for
// that section, so a trunk gets bark and a lantern gets its own windows.
const round = (...rings) => ({ rings, curved: true })
const block = (...rings) => ({ rings, curved: false })
const leaves = (...rings) => ({ rings, curved: true, leaves: true })

// Lengthwise crops follow individual painted veins through each cell.
// Fronds can wrap all the way around the crown without copying a second
// trunk or stretching the edge of a leaf across a side wall.
const palm = [[23,40,56], [27,38,56], [31,37,53], [36,37,49], [42,38,46]]
const leafWidth = [.72, 1, .88, .91, .61]
const shade = [[28,59,68], [32,61,72], [35,63,73], [39,67,74], [44,70,74]]
const shoots = [[23, 59, 65], [30, 61, 70], [36, 67, 74]]
const hibiscus = [[46,57,65], [42,50,71], [38,47,65], [34,50,67], [31,58,67]]
const fern = [[55,41,59], [32,35,48], [14,32,40]]
const grass = [[69,42,56], [53,34,69], [39,31,72], [24,42,79], [14,52,68]]
const agave = [[67,42,59], [53,41,61], [39,43,59], [24,46,56], [15,49,53]]
const lotus = [[67,24,70], [57,32,71], [39,25,68], [29,28,61], [19,28,47]]
const bouquet = [[67,44,60], [53,34,67], [39,29,66], [29,30,64], [21,42,58]]
// The core samples the dense interior of the painting. The separate
// fronds take their finer colour from the painted tips and midribs.
const bush = (vein, front, ...rings) => ({ ...leaves(...rings), vein, front })

// Small flowers tilt outward from the branch. Larger clusters wrap
// several blossoms from the cherry crown around a single volume.
function cluster(x, y, z, r, front, anchor = [50, 60, 0]) {
  const ring = (h, k) => [y+h*r, x-k*r, x+k*r, k*r, z]
  if (front) return { ...round(ring(-.68, .45), ring(-.11, 1), ring(.8, .6)),
    detail: 2, nod: Math.sign(z) * .38, smooth: true, front, anchor }
  return { ...leaves(ring(-.95, .32), ring(-.6, .79), ring(.05, 1),
    ring(.58, .8), ring(.87, .37)),
    detail: 1, anchor: [x, 34, 0],
    front: [Math.max(17, x - 2.3*r), 10, Math.min(84, x + 2.3*r), 38] }
}
const stone = (front, ...rings) => ({ ...round(...rings), front, stone: true })
const bed = [42, 87, 0]
const built = buildings(round, block)
const profiles = {
  props: [
    // Curved palm trunk, wide fronds and the bed of stones around the root.
    [
      { ...round([24, 52, 62, 5], [36, 52, 62, 5], [46, 51, 62, 6],
        [55, 44, 57, 6.5], [64, 37, 52, 7.5], [73, 33, 50, 8.5], [81, 29, 47, 10]),
        vein: palm },
      // The trunk sinks into a cluster of stones. Give the hibiscus its
      // own low leaves instead of projecting a treetop over the foot.
      { ...round([76, 29, 51, 11, -5], [85, 15, 56, 21, -5], [91, 10, 60, 24, -5]),
        smooth: true, front: [31, 84, 44, 91] },
      { ...round([78, 47, 61, 9, 6], [85, 36, 72, 19, 6], [91, 29, 79, 23, 6]),
        smooth: true, front: [56, 22, 68, 30] },
      cluster(53, 77, -14, 7, [46, 79, 58, 88], bed),
      cluster(65, 76, 5, 7, [56, 75, 64, 82], bed),
      cluster(54, 79, 19, 8, [46, 78, 58, 88], bed),
    ],
    built.lighthouse,
    // A saguaro has two separate upturned arms.
    [
      round([6, 47, 60, 6], [21, 37, 67, 15], [72, 37, 63, 13], [89, 15, 80, 24]),
      round([25, 19, 29, 5, 4], [47, 14, 33, 9, 4], [59, 22, 46, 8, 3]),
      round([35, 73, 80, 4, -3], [53, 64, 85, 9, -3], [64, 57, 76, 7, -3]),
    ],
    [
      // Carve the butte into strata. Each outcrop takes its own band
      // from inside the painted silhouette, clear of the transparent edge.
      stone([30, 43, 76, 78],
        [34, 44, 67, 13], [40, 34, 75, 19], [45, 33, 76, 20], [51, 30, 79, 23],
        [56, 26, 83, 26], [62, 15, 88, 32], [69, 13, 90, 32], [81, 5, 95, 41], [90, 2, 98, 42]),
      stone([41, 15, 62, 47],
        [8, 54, 63, 5], [10, 49, 67, 9], [14, 50, 67, 9], [16, 52, 66, 8],
        [36, 50, 68, 9], [48, 44, 75, 14]),
      { ...stone([39, 20, 60, 56],
        [14, 38, 48, 5, -10], [17, 34, 52, 9, -10], [20, 36, 51, 8, -10],
        [38, 35, 52, 9, -10], [59, 33, 57, 11, -9]), detail: 1, anchor: [56, 27, 0] },
      { ...stone([49, 18, 69, 58],
        [19, 61, 71, 5, 10], [22, 57, 76, 10, 10], [27, 58, 75, 9, 10],
        [41, 57, 76, 10, 11], [66, 51, 80, 13, 9]), detail: 1, anchor: [58, 30, 1] },
      { ...stone([61, 50, 87, 78],
        [43, 64, 76, 6, -22], [48, 59, 84, 12, -22], [57, 61, 82, 11, -22],
        [68, 57, 84, 14, -21], [81, 54, 81, 10, -16]), detail: 2, anchor: [64, 60, -8] },
      { ...stone([30, 45, 50, 70],
        [42, 21, 28, 5, 14], [44, 18, 31, 7, 14], [58, 17, 32, 8, 14],
        [68, 14, 35, 11, 14], [80, 19, 42, 11, 8]), detail: 2, anchor: [32, 66, 8] },
    ],
    built.tower,
    built.saucer,
  ],
  places: [
    built.villa,
    [round([2, 20, 43, 11], [19, 8, 87, 28], [45, 7, 91, 29],
      [65, 1, 94, 34], [89, 2, 97, 41])],
    built.saloon,
    // Leave daylight through the sandstone arch, even at long range.
    [
      stone([11, 25, 26, 62], [6, 18, 49, 11], [22, 9, 52, 19], [39, 2, 34, 15],
        [60, 5, 27, 12], [89, 1, 39, 20]),
      stone([65, 20, 88, 73], [2, 74, 80, 4], [24, 52, 91, 18], [50, 61, 99, 17], [89, 46, 99, 27]),
      stone([21, 24, 83, 32], [16, 32, 73, 9], [28, 27, 72, 14], [38, 30, 65, 11]),
    ],
    built.wheel,
    built.city,
  ],
  foliage: [
    [
      bush(hibiscus, [17, 40, 76, 80], [30, 34, 65, 14], [44, 13, 83, 29], [61, 8, 94, 39],
        [81, 19, 80, 26]),
      cluster(33, 49, -19, 12, [20, 40, 44, 63]),
      cluster(68, 51, 15, 12, [47, 53, 71, 71]),
      cluster(49, 45, -5, 11, [20, 40, 44, 63]),
      cluster(38, 56, 18, 8, [77, 49, 87, 60]),
    ],
    [round([22, 33, 69, 12], [41, 8, 87, 26], [65, 1, 99, 36], [81, 7, 95, 28])],
    [bush(fern, [12, 46, 86, 81], [13, 34, 46, 6], [27, 16, 80, 22], [53, 4, 95, 36],
      [80, 16, 84, 26])],
    [bush(grass, [24, 32, 79, 79], [7, 44, 62, 7], [22, 9, 88, 28], [43, 3, 95, 37], [79, 11, 90, 23])],
    [stone([20, 26, 74, 71],
      [10, 38, 62, 11], [21, 21, 76, 23], [44, 11, 82, 30], [69, 5, 92, 34], [79, 8, 90, 31])],
    [bush(agave, [26, 31, 75, 78], [7, 48, 65, 6], [30, 3, 94, 31], [58, 12, 89, 34], [79, 3, 96, 28])],
    [
      leaves([1, 30, 66, 14], [19, 12, 87, 29], [37, 9, 95, 36], [55, 25, 72, 17]),
      { ...round([44, 47, 71, 11], [67, 32, 54, 10], [79, 10, 82, 24]), smooth: true },
      cluster(23, 31, -13, 19), cluster(74, 36, -17, 21), cluster(43, 37, -27, 18),
      cluster(32, 34, 21, 21), cluster(67, 31, 22, 23),
    ],
    [bush(bouquet, [20, 34, 82, 77], [16, 30, 84, 18], [34, 7, 94, 33], [58, 1, 98, 38], [79, 4, 94, 31])],
    [
      block([2, 49, 54, 3], [20, 34, 64, 14], [66, 29, 68, 18], [79, 6, 94, 30]),
      block([24, 77, 81, 3, -6], [46, 64, 85, 10, -6], [79, 54, 90, 15, -6]),
      block([29, 20, 23, 2, -8], [47, 11, 34, 10, -8], [79, 7, 38, 15, -8]),
    ],
  ],
  wilds: [
    [leaves([1, 51, 56, 3], [28, 23, 69, 20], [39, 18, 84, 29],
      [57, 9, 91, 36], [79, 1, 99, 46], [91, 5, 95, 40])],
    [
      block([3, 55, 59, 3], [19, 38, 62, 12], [62, 24, 79, 25], [91, 1, 98, 39]),
      block([30, 73, 77, 3, -6], [44, 60, 81, 9, -6], [88, 57, 97, 18, -6]),
      block([37, 20, 23, 3, -8], [55, 12, 43, 12, -8], [91, 2, 43, 17, -8]),
    ],
    built.cabin,
    [block([1, 37, 47, 6], [18, 28, 62, 17], [38, 17, 82, 26],
      [61, 12, 94, 33], [87, 1, 99, 42])],
    [round([31, 58, 67, 5], [45, 32, 81, 21], [61, 8, 93, 34], [87, 1, 99, 41])],
    [round([2, 33, 61, 11], [22, 25, 68, 15], [29, 35, 68, 17],
      [59, 14, 91, 34], [87, 1, 99, 44])],
    [
      round([2, 46, 63, 9], [21, 18, 90, 34], [34, 15, 94, 37], [46, 28, 76, 24]),
      round([36, 39, 65, 13], [59, 40, 61, 11], [75, 5, 92, 32], [91, 7, 85, 35]),
      round([42, 14, 28, 6, -7], [54, 1, 39, 18, -7], [72, 11, 32, 8, -7]),
    ],
    [bush(lotus, [15, 19, 84, 89], [8, 24, 59, 13], [28, 7, 88, 33], [50, 3, 95, 39],
      [64, 9, 90, 32], [90, 6, 89, 35])],
    [leaves([1, 21, 72, 21], [19, 1, 95, 40], [38, 1, 99, 44],
      [56, 18, 83, 30], [72, 20, 80, 27], [91, 1, 95, 36])],
  ],
}

const speciesKey = Symbol('scenery')
const prepare = (tile, parts = profiles.foliage[0]) => ({ parts, levels: [] })
const species = (tile, parts) => tile[speciesKey] ?? instance(tile, speciesKey, prepare, parts)

export function registerScenery(name, tiles) {
  tiles.forEach((tile, i) => species(tile, profiles[name][i]))
  return tiles
}

// The overhead grove in the tunnel uses just the upper crown.
export function sceneryCanopy(tile) {
  if (!tile) return
  const entry = species(tile)
  if (!entry.canopy) {
    const [u, v, r, b] = tile
    entry.canopy = [u, v, r, v + (b - v) * .47]
    species(entry.canopy, [leaves([2, 21, 72, 17], [38, 1, 95, 36],
      [76, 1, 99, 39], [99, 3, 96, 31])])
  }
  return entry.canopy
}

// Simplify the least visible bends first. Endpoints survive every level,
// keeping the skyline, crown joints and points of contact stationary.
function rows(input, level) {
  if (level === 2) return input
  const rings = input.slice()
  while (rings.length > 2) {
    let remove = 0, best = level ? 4.5 : 13
    for (let i = 1; i + 1 < rings.length; i++) {
      const a = rings[i - 1], b = rings[i], c = rings[i + 1]
      const k = (b[0] - a[0]) / (c[0] - a[0])
      let cost = 0
      for (let j = 1; j < 4; j++) cost = Math.max(cost, Math.abs(b[j] - a[j] - k * (c[j] - a[j])))
      if (cost < best) {
        remove = i
        best = cost
      }
    }
    if (!remove) break
    rings.splice(remove, 1)
  }
  return rings
}

// Project the extra rings onto the next coarser shape before retiring
// them. The position of an outer edge is continuous at each switch.
function reduced(rings, y) {
  const index = rings.findIndex(r => r[0] >= y)
  const b = rings[index]
  if (b[0] === y) return b
  const a = rings[index - 1]
  const t = (y - a[0]) / (b[0] - a[0])
  return a.map((v, j) => mix(v, b[j], t))
}

// Convex horizontal outlines, ordered from front left around to the rear.
// Roofs have crisp eaves, leaves and stone bulge around the centre seam.
const rectangle = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
const oval = [[-1, -.54], [0, -1], [1, -.54], [1, .54], [0, 1], [-1, .54]]
const crown = [[-1, -.29], [-.39, -.94], [.43, -.87], [1, -.34],
  [1, .32], [.32, 1], [-.49, .85], [-1, .27]]
const leafTips = [.041, -.078, .05, -.037, .064, -.05, .02, -.049]

function build(tile, parts, level) {
  const points = [], faces = [], normals = []
  const ground = Math.max(...parts.map(p => p.rings.at(-1)[0]))
  const u = x => tile[0] + (tile[2] - tile[0]) * x * .01
  const v = y => tile[1] + (tile[3] - tile[1]) * y * .01
  const unit = (x, y, z) => {
    const f = 1 / Math.sqrt(x*x + y*y + z*z)
    return [x*f, y*f, z*f]
  }
  function cap(start, n, row, up, { front, wall, roof, stone, nod }) {
    const [y, left, right] = row
    const normal = normals.push(nod ? unit(0, up, nod*up) : [0, up, 0]) - 1
    if (wall) {
      // Lay the paint across X and along Z at the same scale. Start at
      // the facade seam and fold into the crop, never past its edge.
      const [x, t, r, b] = roof
      const width = right - left, depth = 2 * row[3]
      const span = roof === front ? wall.width : width
      const scale = Math.min((r - x) / span, (b - t) / depth)
      const lo = u((x + r - width * scale) / 2), hi = u((x + r + width * scale) / 2)
      const a = up > 0 ? start + 3 : start
      const uv = up > 0 ? [lo, v(t + depth * scale), hi, v(t)] : [lo, v(b), hi, v(b - depth * scale)]
      faces.push({ a, b: a-up, c: a-2*up, d: a-3*up, uv, l: normal, r: normal, h: normal, k: normal })
      return
    }
    if (roof && (up > 0 || y !== ground)) {
      // Split an oval along its centre line. The two trapezoids share
      // one planar projection. Leave terrain-following feet triangulated
      // as before, since their floor samples need not be coplanar.
      const [x, t, r, b] = roof
      const outline = n === 6 ? oval : rectangle
      const pole = start + (n === 6 ? 1 : 0)
      const width = points[start+2][0] - points[start][0]
      const depth = points[pole+3][2] - points[pole][2]
      const scale = Math.min((r - x) / depth, (b - t) / width)
      const along = i => u((x + r + outline[i][1] * depth * scale) / 2)
      const across = i => v((t + b + outline[i][0] * width * scale) / 2)
      function panel(a, b, c, d) {
        if (up < 0) [a, b, c, d] = [b, a, d, c]
        const uv = [along(a), across(a), along(b), across(c), along(d), along(c)]
        faces.push({ a: start+a, b: start+b, c: start+c, d: start+d, uv,
          l: normal, r: normal, h: normal, k: normal })
      }
      if (n === 6) {
        panel(1, 4, 3, 2)
        panel(4, 1, 0, 5)
      } else panel(0, 3, 2, 1)
      return
    }
    const center = front ? (front[0] + front[2]) * .5 : (left + right) * .5
    const w = front ? (front[2] - front[0]) * .35 : (right - left) * .29
    const edge = front ? front[up === 1 ? 1 : 3] : y
    const step = front ? (front[3] - front[1]) * (stone ? .16 : .03) * up : up
    const t = v(edge + step * 2)
    // A fan of paired triangles seals each ring with full quads.
    for (let j = 0; j < n - 2; j += 2) {
      const a = start, b = start + j + 1, c = b + 1, d = b + 2
      faces.push({ a, b: up > 0 ? d : b, c, d: up > 0 ? b : d,
        uv: [u(center - w), t, u(center + w), v(edge + step * 5)], l: normal, r: normal, h: normal, k: normal })
    }
  }
  function frond(vein, dx, dz, end, lift, width, first) {
    if (level < first) return
    const tree = vein === palm || vein === shade
    const length = Math.hypot(dx, dz)
    const ex = dx / length, ez = dz / length
    const x0 = tree ? .056 : 0, y0 = tree ? .709 : .129
    const steps = tree ? level === 2 ? 6 : 3 : 2
    const start = points.length
    const ribs = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const run = tree ? t * (1.5 - .5*t) : t
      const x = x0 + run * dx, y = mix(y0, end, t) + 4 * lift * t * (1 - t), z = run * dz
      const slope = end - y0 + 4 * lift * (1 - 2*t)
      const [a, b, c] = unit(-slope*ex, tree ? length*(1.5 - t) : length, -slope*ez)
      const axis = normals.length, index = points.length
      if (tree && (k === 0 || k === steps)) {
        points.push([x, y, z])
        normals.push([a,b,c], [-a,-b,-c])
        ribs.push({ axis, index, pole: true })
      } else {
        const slot = tree ? 6*t - 1 : Math.round(t * (vein.length - 1))
        const [row, left, right] = vein[slot]
        const center = u((left + right) * .5)
        const w = width * (tree ? leafWidth[slot] : k === 0 ? .15 : k === steps ? .047 : 1)
        // A raised midrib and a narrower keel give even an edge-on leaf
        // volume. The upper and lower surfaces meet along both margins.
        const ridge = w * (tree ? .51 : .41), keel = w * .19
        const curl = tree ? w * (.29 - .65*t) : 0
        points.push([x + ez*w, y + curl, z - ex*w], [x + a*ridge, y + b*ridge, z + c*ridge],
          [x - ez*w, y - curl, z + ex*w], [x - a*keel, y - b*keel, z - c*keel])
        normals.push(unit(a+.53*ez, b, c-.53*ex), [a,b,c], unit(a-.53*ez, b, c+.53*ex),
          unit(-a-.33*ez, -b, -c+.33*ex), [-a,-b,-c], unit(-a+.33*ez, -b, -c-.33*ex))
        ribs.push({ t: v(row), s: [u(left), center, u(right), center], axis, index })
      }
    }
    // Grow peripheral leaves out of the heart of the plant. Keep the
    // primary fronds at every distance and subdivide their bends nearby.
    for (let k = 0; k <= steps; k++) for (let j = 0; j < (ribs[k].pole ? 1 : 4); j++) {
      const p = points[ribs[k].index + j]
      if (level === first && first) p.push(x0-p[0], y0-p[1], -p[2])
      else if (steps === 6 && k % 2) {
        const a = points[ribs[k-1].index + (k === 1 ? 0 : j)]
        const b = points[ribs[k+1].index + (k === 5 ? 0 : j)]
        for (let l = 0; l < 3; l++) p.push((a[l]+b[l])*.5 - p[l])
      } else p.push(0, 0, 0)
    }
    function endCap(a, b, c, d, uv) {
      const n = normals.push(faceAxis(points[a], points[b], points[c], points[d], unit)) - 1
      faces.push({ a, b, c, d, uv, l: n, r: n, h: n, k: n })
    }
    const top = ribs[0], toe = ribs[steps], bottom = toe.index
    if (tree) {
      // The two margins meet at a single point. Fold the last strip
      // of colour around each tip with one quad per surface.
      for (const base of [false, true]) {
        const tip = base ? top : toe, edge = base ? ribs[1] : ribs[steps-1]
        for (let j = 0; j <= 2; j += 2) {
          const left = base ? 2-j : j, axis = edge.axis + (j ? 3 : 0)
          const uv = [edge.s[1], edge.t, edge.s[left], edge.t, edge.s[2-left], edge.s[1]]
          faces.push({ a: tip.index, b: edge.index+left, c: edge.index+j+1, d: edge.index+2-left,
            uv, l: tip.axis + j/2, r: axis + (base ? 2 : 0), h: axis+1, k: axis + (base ? 0 : 2) })
        }
      }
    } else {
      endCap(start, start+3, start+2, start+1, [top.s[0], top.t, top.s[2], top.t])
      endCap(bottom, bottom+1, bottom+2, bottom+3, [toe.s[0], toe.t, toe.s[2], toe.t])
    }
    const inset = tree ? 1 : 0
    for (let i = inset; i < steps - inset; i++) {
      const r = ribs[i], t = ribs[i+1]
      for (let j = 0; j < 4; j++) {
        const k = (j+1) % 4
        const a = r.index + j, b = r.index + k
        const n = j < 2 ? j : j + 1
        faces.push({ a, b, c: b+4, d: a+4, uv: [r.s[j], r.t, r.s[k], t.t, t.s[j], t.s[k]],
          l: r.axis+n, r: r.axis+n+1, h: t.axis+n+1, k: t.axis+n })
      }
    }
  }

  for (const part of parts) {
    if (part.detail > level) continue
    const anchor = part.detail === level && part.anchor
    const trunk = part.vein === palm
    // The bend is also the centre of the painted bark. A straight chord
    // cuts out of the trunk and into transparent pixels at long range.
    const minimum = trunk ? 1 : 0
    const bands = rows(part.rings, Math.max(level, minimum))
    const coarse = level > minimum ? rows(part.rings, level - 1) : bands
    const broad = trunk || part.leaves || (part.stone && !part.detail)
    const outline = broad && level ? crown : part.curved && level === 2 ? oval : rectangle
    const n = outline.length
    const { vein } = part
    const organic = part.leaves || part.smooth || vein
    const tuft = vein && vein !== palm
    const size = vein === lotus ? .87 : tuft ? .66 : 1
    const scale = .01 * size, rise = vein === lotus ? .94 : size
    let prev, lower
    for (const row of bands) {
      const start = points.length
      const [y, left, right, depth, z = 0] = row
      const span = part.curved ? .81 : 1
      const extent = n === 4 ? depth * span : depth
      const [, lo, hi, reach, offset = 0] = reduced(coarse, y)
      for (let k = 0; k < n; k++) {
        const [i, j] = outline[k]
        // Let each cluster of leaves reach a slightly different height.
        // Keep both end rings planar to seal the crown and seat its roots.
        const lift = part.leaves && level === 2 && prev && row !== bands.at(-1)
          ? leafTips[k] * (part.anchor ? .18 : .68) : 0
        const t = .5 + .5 * i
        const x = mix(left, right, t), d = z + extent * j
        const dx = mix(lo, hi, t) - x
        const dz = offset + reach * (n === 8 && level === 2 ? j : span * Math.sign(j)) - d
        const p = [(x - 50)*scale, (1 - y / ground + lift)*rise, d*scale]
        if (part.nod) p[1] -= part.nod * (d - z) * scale
        if (anchor) p.push((anchor[0]-50)*.01-p[0], 1-anchor[1]/ground-p[1], anchor[2]*.01-p[2])
        else p.push(dx*scale, -lift*rise, dz*scale)
        points.push(p)
      }
      if (!prev) cap(start, n, row, 1, part)
      else {
        // Compute the sides' cross products once, before any mirroring,
        // nonuniform scale, wind shear or transformation to camera space.
        const axes = []
        for (let j = 0; j < n; j++) {
          const k = (j + 1) % n
          const a = points[start - n + j], b = points[start - n + k]
          const c = points[start + k], d = points[start + j]
          axes.push(faceAxis(a, b, c, d, unit))
        }
        // A rounded ring shares tangents across the vertical seams. Keep
        // the hard changes of slope at the overhang of a mushroom or eave.
        const first = normals.length
        for (let j = 0; j < n; j++) {
          const a = axes[(j + n - 1) % n], b = axes[j]
          normals.push(part.curved ? unit(a[0]+b[0], a[1]+b[1], a[2]+b[2]) : b)
        }
        // Share the normal between adjacent bands on organic surfaces.
        // An abrupt lighting change slices a leaf in half at each ring.
        let upper = first
        if (organic) {
          upper = lower ?? normals.length
          for (let j = 0; j < n; j++) {
            const b = normals[first+j]
            if (lower == null) normals.push(b)
            else {
              const a = normals[lower+j]
              normals[lower+j] = unit(a[0]+b[0], a[1]+b[1], a[2]+b[2])
            }
          }
          lower = first
        }
        for (let j = 0; j < n; j++) {
          const k = (j + 1) % n
          const side = outline[j][0] === outline[k][0]
          // A return wall can use a separate slice of the facade. Its
          // texture progresses continuously from the roof to the base.
          const crop = side ? part.side ?? part.front : part.front
          const tex = (ring, index, direction) => {
            if (part.stone || organic) {
              // Follow the perimeter through the side faces, reversing the
              // paint at opposite corners so both halves meet seamlessly.
              const arc = 1 - Math.abs(4 * index / n - 2)
              const left = crop?.[0] ?? ring[1], right = crop?.[2] ?? ring[2]
              // Stay inside the painted outline at the narrow tips.
              const half = (right - left) * (vein === palm ? .237 : !crop && part.leaves ? .425 : .5)
              const width = part.stone || part.leaves
                ? Math.min(half, (ring[2] - ring[1] + 2 * ring[3]) * .36) : half
              return u((left + right) * .5 + arc * width)
            }
            const edge = outline[index][0]
            if (crop) {
              let t = side ? direction : edge
              if (part.wall) {
                if (!part.side) t = side ? -direction : direction
                t *= side ? 2 * ring[3] / part.wall.depth : (ring[2] - ring[1]) / part.wall.width
              }
              return u(mix(crop[0], crop[2], .5 + .5 * t))
            }
            const w = (ring[2] - ring[1]) * .5
            const sample = side ? direction * .49 + .33 * edge : edge
            return u(ring[1] + w * (1 + sample))
          }
          const depth = h => v(crop ? mix(crop[1], crop[3],
            (h - bands[0][0]) / (bands.at(-1)[0] - bands[0][0])) : h)
          faces.push({ a: start - n + j, b: start - n + k, c: start + k, d: start + j,
            uv: [tex(prev,j,-1), depth(prev[0]), tex(prev,k,1), depth(y), tex(row,j,-1), tex(row,k,1)],
            l: upper + j, r: upper + (part.curved ? k : j), h: first + (part.curved ? k : j), k: first + j })
        }
      }
      prev = row
    }
    cap(points.length - n, n, prev, -1, part)
    if (vein === palm) {
      frond(vein, -.445, -.08, .48, .18, .119, 0)
      frond(shade, .365, -.08, .46, .16, .124, 0)
      frond(vein, .025, -.403, .42, .15, .135, 0)
      frond(vein, -.326, .288, .54, .186, .124, 0)
      frond(shade, .281, .306, .59, .21, .126, 0)
      frond(shade, -.222, -.319, .38, .11, .109, 1)
      frond(vein, .232, -.298, .36, .13, .11, 1)
      frond(shade, -.048, .393, .51, .14, .126, 2)
      frond(vein, -.35, .035, .731, .186, .091, 0)
      frond(shade, .31, -.132, .711, .172, .096, 1)
      frond(shoots, .294, .03, .215, .053, .084, 2)
      frond(shoots, .161, .231, .113, .062, .079, 2)
      frond(shoots, .207, -.14, .155, .09, .095, 2)
      frond(shoots, -.118, .252, .033, .031, .082, 2)
      frond(shoots, .173, -.229, .063, .063, .071, 2)
    } else if (tuft) {
      const tall = vein === agave || vein === grass
      const tip = tall ? .89 : .73
      const width = vein === grass ? .087 : .129
      frond(vein, -.42, .073, tip-.17, .22, width, 1)
      frond(vein, .39, -.091, tip-.22, .24, width, 1)
      frond(vein, -.14, .294, tip+.081, .104, width, 1)
      frond(vein, .218, .3, tip+.018, .131, width, 2)
      frond(vein, -.312, -.237, tip-.23, .206, width, 2)
      frond(vein, .122, -.372, tip-.2, .19, width, 2)
    }
  }
  return { points, normals, faces }
}

// Both renderers consume the coordinates synchronously. Reuse each
// renderer's projection arrays across successive plants and racing views.
const projection = Symbol('scenery projection')
const vectors = () => ({ root: [0, 0, 0], frame: {}, points: [], normals: [] })
const storage = quad => projectionPool(quad, projection, vectors)

// root is the point of contact. The frame is fixed to the terrain or
// structure, including during a camera orbit. Only a planted foot needs
// an extra terrain sample. The rest of the model remains rigid on bends.
export function sceneryModel(quad, root, frame, width, height, tile, color = 0xffffff, alpha = 1,
  sway = 0, pivot = .38, sideLimit, floor) {
  if (!tile || !width || !height || !alpha) return
  const span = Math.abs(width)
  const [x, y, z] = root
  if (sideLimit) {
    const radius = span + Math.abs(height * sway) + 6
    if (z < -radius || Math.abs(x) > (z + radius) * sideLimit + radius) return
  }
  const range = x*x + z*z
  const near = (height * 5 + 8) ** 2, middle = (height * 9 + 19) ** 2
  const level = range < near ? 2 : range < middle ? 1 : 0
  const fold = level ? smooth((range / (level === 2 ? near : middle) - .6) * 2.5) : 0
  const entry = species(tile)
  const mesh = entry.levels[level] ??= build(tile, entry.parts, level)
  const c = frame?.c ?? 1, s = frame?.s ?? 0
  const rise = height * (.5 + pivot)
  const { points, normals } = storage(quad)
  // Grow only when a larger model first appears. No pool lookup or
  // capacity check is needed as each point or normal is transformed.
  while (points.length < mesh.points.length) points.push([0, 0, 0])
  while (normals.length < mesh.normals.length) normals.push([0, 0, 0])
  for (let i = 0; i < mesh.points.length; i++) {
    const p = mesh.points[i]
    const dy = rise * (p[1] + fold * p[4])
    const dx = width * (p[0] + fold * p[3]) + sway * dy
    const dz = span * (p[2] + fold * p[5])
    const q = points[i]
    if (floor && !dy) {
      const base = floor(dx, dz, q)
      base[1] -= .016
      // Fork sills need the same contact offset. A surface can also
      // return a borrowed camera point, which the model must never retain.
      if (base !== q) {
        q[0] = base[0]
        q[1] = base[1]
        q[2] = base[2]
      }
    } else {
      q[0] = x + c*dx + s*dz
      q[1] = y + dy
      q[2] = z + c*dz - s*dx
    }
  }
  const inv = Math.sign(width), ratio = span / rise
  for (let i = 0; i < mesh.normals.length; i++) {
    const n = mesh.normals[i]
    const nx = n[0] * inv, ny = n[1] * ratio - nx * sway, nz = n[2]
    const scale = 1 / Math.sqrt(nx*nx + ny*ny + nz*nz)
    const q = normals[i]
    q[0] = (nx*c + nz*s)*scale
    q[1] = ny*scale
    q[2] = (nz*c - nx*s)*scale
  }
  for (let i = 0; i < mesh.faces.length; i++) {
    const f = mesh.faces[i]
    quad(points[f.a], points[f.b], points[f.c], points[f.d], color, -10, f.uv, alpha,
      normals[f.l], normals[f.r], normals[f.h], normals[f.k])
  }
}

// A large foundation may straddle both the slope and the shoreline.
export function anchored(quad, world, z, x, width, height, tile, pivot, sway = 0, base = 0) {
  const floor = (dx, dz, out) => {
    const p = bankPoint(world, z + dz, x + dx, out)
    p[1] += base
    return p
  }
  const { root, frame } = storage(quad)
  sceneryModel(quad, floor(0, 0, root), world.frame?.(z, frame), width, height, tile, 0xffffff, 1, sway,
    pivot, world.sideLimit, floor)
}
