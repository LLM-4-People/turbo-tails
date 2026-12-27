import { archFloor, guardRail } from './environment.js'
import { instance } from './instance.js'
import { mod, sides } from './math.js'
import { unitRing, vectorAt } from './mesh.js'
import { hz } from './chassis.js'
import { daylight } from './vista.js'

// Enamel, inset, running light. Evening circuits pick up their road trim.
const liveries = [
  [0xed2142, 0xfff6df, 0x4bffff], [0xc75629, 0xffc048, 0xffec83],
  [0x6922c9, 0xff389d, 0x37ffff], [0x1962b7, 0xe7ffff, 0x66ffef],
  [0xc13226, 0xff9b1a, 0xffde49], [0x00816f, 0xffce49, 0xc6ff60],
  [0x0ca5ac, 0xffefd7], [0xb44243, 0xffcf6b], [0x4235ba, 0xec4c84],
  [0x2866ac, 0x9bfff6], [0x733057, 0xffb545], [0x7538ac, 0xf995ff],
]
// Enamel and trim on the shared timing beam continue onto the deck.
export const grandstand = {
  tiny: [0xda3637, 0xffeaab], orbit: [0x414497, 0xd9faff],
  atlas: [0x0a857f, 0xffdb91], paint: [0x9a3ab6, 0x24e3d3],
  vinyl: [0x2a143b, 0xff3788], time: [0x733b68, 0xffbf4c],
  magnetic: [0xe63753, 0x3f8eff], park: [0xb3284d, 0xffdf91],
  clock: [0x40273b, 0xe08438], garden: [0x0e864e, 0xffd947],
  nested: [0x722d82, 0xff758e],
}
const extension = 2.35, radius = 2.05
export const archShoulder = z => archFloor + radius + .45 + (z ? extension : 0)

const graphite = 0x151a39, steel = 0x617499, chrome = 0xd8ebff, pearl = 0xfff8ea
const tiers = [Symbol('distant gate'), Symbol('gate'), Symbol('grid gate')]

// Each badge has a continuous back, a polished rim and a raised enamel core.
// Keep every outline counterclockwise around its central facet.
function rays(count, valley) {
  return unitRing(2 * count).slice(1).map(([u, v], i) => {
    const r = i % 2 ? 1 : valley
    return [-v * r, u * r]
  })
}
const badges = [
  rays(8, .74), // Sun
  rays(5, .56), // Star
  // Lightning
  [[-.16,-1],[1,.15],[.26,.15],[.72,1],[-.32,1],[-1,-.12],[-.18,-.12],[-.6,-1]],
  rays(6, .55), // Ice
  // Flame
  [[0,-.95],[.72,-.67],[.9,-.15],[.93,.58],[.4,.34],[.24,1.08],[-.32,.59],[-.49,.31],[-.87,.42],[-.84,-.36]],
  // Leaves
  [[0,-.95],[.27,-.54],[.82,-.41],[1.17,.48],[.38,.28],[.44,.68],
   [0,1.06],[-.44,.68],[-.38,.28],[-1.17,.48],[-.82,-.41],[-.27,-.54]],
]

// Cross sections run from the right foot up and over the road. The rolled
// lips are part of the continuous shell, including around both shoulders.
function model({ id, circuit = id, world }, level) {
  const palette = daylight[circuit]
  const [paint, inset, light = palette.trim] = grandstand[world] ?? liveries[circuit] ?? [palette.road, palette.sun]
  const fine = level === 2
  const vertices = [], faces = []
  // Only the starting grid has a clear approach. Give every later gate,
  // including the finish, room for a jumping or gliding chase camera.
  // Keep the plinth fixed, the instrument strip centered and the crown rigid.
  const vertex = (x, y, d) => {
    const raised = y + extension * (y < 2 ? 0 : y < 6 ? .5 : 1)
    return vertices.push({ x, y, d, raised }) - 1
  }
  const face = (a, b, c, d, color, material = -34) => faces.push({ a, b, c, d, color, material })
  const stem = guardRail + 1.05
  const beam = archFloor + radius, elbow = stem - radius
  const path = [[stem, -.48, 1, 0]]
  const steps = fine ? 6 : level ? 4 : 2
  for (let j = 0; j <= steps; j++) {
    const angle = j * Math.PI / (2 * steps)
    const x = Math.cos(angle), y = Math.sin(angle)
    path.push([elbow + x * radius, archFloor + y * radius, x, y])
  }
  for (let j = path.length - 1; j >= 0; j--) {
    const [x, y, u, v] = path[j]
    path.push([-x, y, -u, v])
  }
  // Radius, half-depth and color of the next chamfer on the front face.
  const section = fine
    ? [[-.89,.14,graphite],[-.88,.54,steel],[-.74,.78,paint],[-.52,.83,inset],
       [.52,.83,paint],[.74,.78,pearl],[.88,.54,paint],[.91,.15,inset]]
    : [[-.88,.65,paint],[-.53,.83,inset],[.53,.83,paint],[.88,.65,paint]]
  let last
  for (const [x, y, u, v] of path) {
    const row = []
    for (const side of sides) for (let i = 0; i < section.length; i++) {
      const [r, dz] = section[side < 0 ? i : section.length - 1 - i]
      row.push(vertex(x + u * r, y + v * r, side * dz))
    }
    if (last) for (let i = 0; i < row.length; i++) {
      const j = (i + 1) % row.length
      const underside = fine && !j
      const color = j ? section[Math.min(i, row.length - 2 - i)][2] : underside ? light : graphite
      face(last[i], row[i], row[j], last[j], color, underside ? -1 : -34)
    }
    last = row
  }

  // Flared crash feet and raised metal collars wrap all four sides. The
  // plinth extends below the verge on both sides of a banked bend.
  function collar(x, bands) {
    let lower
    for (const [h, r, depth, color] of bands) {
      const a = r - .21, b = depth - .21
      const ring = [[r,b],[a,depth],[-a,depth],[-r,b],[-r,-b],[-a,-depth],[a,-depth],[r,-b]]
        .map(([u,d]) => vertex(x + u, h, d))
      if (lower) for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8
        face(lower[i], ring[i], ring[j], lower[j], color)
      }
      lower = ring
    }
  }
  for (const s of sides) {
    const x = s * stem
    if (level) collar(x, fine ? [
      [-.53,1,1.16], [.82,1,1.16,graphite], [1.04,.97,1.1,steel],
      [1.58,.97,1.1,paint], [1.77,.84,.79,chrome],
    ] : [[-.53,1,1.16], [1.13,1,1.16,graphite], [1.74,.85,.82,paint]])
    if (fine) collar(x, [
      [6.18,.84,.8], [6.23,.94,.98,steel], [6.55,.94,.98,graphite], [6.69,.84,.8,chrome],
    ])
  }

  // Build paired end plates and lens rings from counterclockwise outlines.
  // Positive depth faces out on the far side. Reverse the near winding.
  function ring(x, y, outline, size, d) {
    return outline.map(([u, v]) => vertex(x + u * size, y + v * size, d))
  }
  function join(a, b, color, side = 1, material) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      if (side > 0) face(a[i], a[j], b[j], b[i], color, material)
      else face(a[j], a[i], b[i], b[j], color, material)
    }
  }
  function seal(row, center, side, color, material) {
    for (let i = 0; i < row.length; i += 2) {
      const a = row[i], b = row[i + 1], c = row[(i + 2) % row.length]
      if (side > 0) face(center, a, b, c, color, material)
      else face(center, c, b, a, color, material)
    }
  }
  const signal = 8.79
  const panel = level
    ? [[2.55,0],[2.34,.72],[1.97,1.03],[-1.97,1.03],[-2.34,.72],[-2.55,0],
       [-2.19,-.91],[-1.73,-1.12],[1.73,-1.12],[2.19,-.91]]
    : [[2.55,0],[1.97,1.03],[-1.97,1.03],[-2.55,0],[-1.73,-1.12],[1.73,-1.12]]
  const badge = 10.49
  const emblem = level ? badges[id] : rays(4, .76)
  const caps = sides.map(side => ring(0, signal, panel, 1, (level ? .98 : 1.14) * side))
  const crests = sides.map(side => ring(0, badge, emblem, 1, (level ? .59 : .95) * side))
  join(caps[0], caps[1], steel)
  join(crests[0], crests[1], paint)
  // Swept wings root the badge in the crossbeam.
  for (const s of sides) {
    const wing = [[.38,9.95], [3.53,10.11], [4.21,10.64], [.42,10.41]]
    if (s < 0) wing.reverse()
    const rows = sides.map(side => wing.map(([x,y]) => vertex(s*x, y, side*.53)))
    join(rows[0], rows[1], paint)
    for (const row of [rows[0].reverse(), rows[1]]) face(...row, graphite)
  }

  for (let end = 0; end < 2; end++) {
    const side = sides[end]
    const stamp = (coords, color, d = .85) => {
      const row = coords.map(([x,y]) => vertex(x,y,d * side))
      if (side < 0) row.reverse()
      face(row[0], row[1], row[2], row[3], color, -1)
    }
    const lid = level ? ring(0, signal, panel, .92, 1.14 * side) : caps[end]
    if (level) join(caps[end], lid, chrome, side)
    seal(lid, vertex(0, signal, 1.14 * side), side, graphite)
    const medallion = level ? ring(0, badge, emblem, .78, .95 * side) : crests[end]
    if (level) {
      join(crests[end], medallion, inset, side)
      const gem = ring(0, badge, emblem, .52, 1.18 * side)
      join(medallion, gem, paint, side)
      seal(gem, vertex(0, badge, 1.31 * side), side, light, -1)
    } else seal(medallion, vertex(0, badge, 1.18 * side), side, light)

    // Slant each tile with the direction of its wing, keeping their shared
    // edges exact. Paint never changes direction in the rear-view camera.
    for (const s of sides) {
      const tiles = level ? 8 : 4
      const press = (row, color, d) => stamp(s < 0 ? row.reverse() : row, color, d)
      const tile = (a, b, c, d, color) => s === side
        ? face(a,b,c,d,color,-1) : face(d,c,b,a,color,-1)
      const column = i => [-1,0,1].map(j => vertex(s*(2.45+4.12*i/tiles+j*.21), beam+j*.51, .85*side))
      let edge = column(0)
      for (let i = 1; i <= tiles; i++) {
        const next = column(i)
        tile(edge[0],next[0],next[1],edge[1],i%2 ? pearl : graphite)
        tile(edge[1],next[1],next[2],edge[2],i%2 ? graphite : pearl)
        edge = next
      }
      if (!level) continue
      tile(edge[0],vertex(s*elbow,beam-.51,.85*side),vertex(s*elbow,beam+.51,.85*side),edge[2],graphite)
      press([[s*.68,10.19],[s*3.55,10.27],[s*3.87,10.52],[s*.68,10.34]], inset, .55)
      for (let i = 0; i < 3; i++) {
        const x = s * (6.65 + .45 * i)
        for (const dy of [-.43,.43]) {
          const row = [[x, beam], [x+s*.25,beam], [x+s*.54,beam+dy], [x+s*.29,beam+dy]]
          press(dy > 0 ? row : row.reverse(), -1-i, .875)
        }
      }
      const x = s * stem
      const vent = [[.42,-1.64],[.42,1.64],[0,1.98],[-.42,1.64],[-.42,-1.64],[0,-1.98]]
      const surface = fine ? .92 : .85
      const grille = ring(x, 4, vent, .91, surface * side)
      if (fine) join(ring(x, 4, vent, 1, .83 * side), grille, steel, side)
      seal(grille, vertex(x, 4, surface * side), side, graphite)
      stamp([[x-.09,2.62],[x+.09,2.62],[x+.09,4.39],[x-.09,4.39]], light, surface + .02)
      if (fine) for (let i = 0; i < 3; i++) {
        const h = 4.62 + .34 * i
        press([[x,h],[x+s*.28,h-.17],[x+s*.28,h+.03],[x,h+.2]], -3+i, .94)
        press([[x-s*.28,h-.17],[x,h],[x,h+.2],[x-s*.28,h+.03]], -3+i, .94)
      }
    }

    const disc = unitRing(fine ? 12 : level ? 8 : 6).slice(1)
    for (let i = 0; i < 3; i++) {
      const x = (i-1) * 1.39
      let lens = ring(x, signal, disc, .5, (level ? 1.27 : 1.14) * side)
      if (level) {
        join(ring(x, signal, disc, .615, 1.14 * side), lens, chrome, side)
        if (fine) {
          const jewel = ring(x, signal, disc, .405, 1.36 * side)
          join(lens, jewel, -7-i, side, -1)
          lens = jewel
        }
      }
      seal(lens, vertex(x, signal, 1.42 * side), side, -4-i, -1)
      if (fine) stamp([[x-.28,signal+.16],[x-.1,signal+.23],[x+.08,signal+.33],[x-.15,signal+.31]], pearl, 1.401)
    }
  }
  return { vertices, faces, light, paint }
}

// Negative colors index the running lamps. Both cameras share a single
// clock and the launch tree follows the same three beats as the HUD.
export function gantry(quad, at, { track, tick }, z, t, depth, compact = false, vectors = []) {
  const level = depth > (compact ? 92 : 147) ? 0 : compact || depth > 61 ? 1 : 2
  const { vertices, faces, light, paint } = instance(track, tiers[level], model, level)
  const grid = z === 0
  for (let i = 0; i < vertices.length; i++) {
    const { x, y, d, raised } = vertices[i]
    vectors[i] = at(z + d, x, grid ? y : raised, vectorAt(vectors, i))
  }
  const start = grid && tick < hz * 2
  const lamps = start ? 4 + Math.floor(tick / hz) : 3
  const chase = mod(Math.floor(t / 9) + Math.floor(z / 3), 3)
  const colors = []
  for (let i = 0; i < 3; i++) {
    colors[i] = i === 2 - chase ? pearl : light
    colors[i + 3] = i >= lamps ? 0x354261 : start ? tick < 0 ? 0xffd42c : 0x62ffdf : light
    colors[i + 6] = i >= lamps ? graphite : start ? tick < 0 ? 0xf85612 : 0x00b587 : paint
  }
  for (const { a, b, c, d, color, material } of faces)
    quad(vectors[a], vectors[b], vectors[c], vectors[d], color < 0 ? colors[-1-color] : color, material)
}
