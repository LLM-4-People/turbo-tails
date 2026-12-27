import { stripMargin } from './environment.js'
import { anchored, sceneryCanopy, sceneryModel } from './scenery-model.js'
import { shaderPalette } from './stream.js'
import { sight } from './track.js'
import { spire as pillar } from './expansion.js'
import { clamp, mod, sides } from './math.js'
import { unitRing } from './mesh.js'
import { daylight } from './vista.js'
import { worldModel } from './world-model.js'
import { blade, blossom } from './world-house.js'
import { courseOfName } from './world-material.js'

const pi = Math.PI
// Light, secondary light, bevel, deep reveal, exterior and its surface.
const palettes = [
  [0x4ffafa, 0xffb951, 0xfdf9dd, 0x0b3656, 0x1285ac, -34],
  [0xffb535, 0xffeb9a, 0xf09840, 0x552836, 0xb7532b, -32],
  [0x47f5ff, 0xff50b5, 0xa374ff, 0x221d59, 0x43398c, -34],
  [0x95fffe, 0xba94ff, 0xcef5ff, 0x1d488c, 0x6fd7ff, -41],
  [0xff6b17, 0xffc83b, 0xb65841, 0x3a2438, 0x623146, -42],
  [0xadff76, 0xffbb48, 0xcb8741, 0x5b3542, 0x97513b, -44],
]

// The cross section has straight sides below the spring line. Keeping
// the arc high here leaves clearance for the wings at full extension.
function vault(id, compact) {
  const slices = (compact ? [12, 8, 8, 10, 8, 10] : [18, 12, 8, 14, 10, 16])[id]
  const shape = [0.93, 0.77, 0.68, 0.89, 0.85, 0.96][id]
  const section = [[-11, -2.6, -1, 0, -24]]
  for (let j = 0; j <= slices; j++) {
    const u = (2 * j) / slices - 1
    const x = Math.sin((u * pi) / 2),
      y = Math.cos((u * pi) / 2)
    const h = 7.25 + 8.56 * y ** shape
    section.push([11 * Math.sign(x) * Math.abs(x) ** shape, h, x, y, 15 * u])
  }
  section.push([11, -2.6, 1, 0, 24])
  return section
}
const fish = [
  [-1.08, 0.13],
  [-0.47, 0.35],
  [0.34, 0.71],
  [1.19, 0.54],
  [1.78, 0],
]
const orb = Array.from({ length: 9 }, (_, j) => [
  Math.sin((j * pi) / 8),
  0.5 - 0.5 * Math.cos((j * pi) / 8),
])
const sections = palettes.map((_, id) => [vault(id, false), vault(id, true)])
// The arch and its reflection share the same enamel colour. A lens
// interpolates from the inner to the outer edge of the moulding.
const lens = [
  [0, -4, 0],
  [1, -4, 0],
]
const glass = [0, -4, 1, -4]
const pane = [[.8, 0], [1, .59], [.9, 1]]
const lampFoot = [[.49, 0], [1, 1]]
const lampHood = [[1, 0], [.27, 1]]
const taper = [
  [1, 0],
  [0.86, 0.92],
  [0, 1],
]
const prism = [
  [0.64, 0],
  [1, 0.59],
  [0, 1],
]
const globe = [
  [0.41, 0],
  [0.95, 0.31],
  [1, 0.68],
  [0.57, 0.91],
  [0, 1],
]
const cap = [
  [0.35, 0],
  [1, 0.24],
  [0.79, 0.63],
  [0.46, 0.9],
  [0, 1],
]

// The centrepieces are bolted into the upper collar. Their origin is the
// road's centreline at the mouth, so a bend cannot shear a moving part.
function crown(m, theme, palette, variant) {
  const { trim, sun, grade, road, verge, haze } = palette
  const n = m.detail ? 16 : 10
  const phase = m.t * .019 + variant
  const disk = (x, y, z, r, depth, color) => m.rod(x,y,z,x,y,z-depth,r,color,n)
  const brace = (x,y,u,v,z,width,color) => m.rod(x,y,z,u,v,z,width,color,5)
  if (theme === 'garden') {
    // The petals share a root with the stem, even while the head nods.
    for (const s of sides) {
      const sway = Math.sin(phase + s)
      const x = 14.1*s + .94*sway, y = 22.4 + 1.35*s
      const green = (verge >>> 1) & 0x7f7f7f
      m.rod(s*17,-1,1,x,y,0,.96,green,6,.64)
      for (const h of [8,13]) {
        const u = 17*s + (x-17*s)*(h+1)/(y+1)
        blade(m,u,h,.38,s*9,2+sway,4,1.6,3.4,verge,green)
      }
      blossom(m,x,y,.25+.12*sway,s>0 ? trim : sun,false)
    }
  } else if (theme === 'tiny') {
    // Two slices spring out of the breakfast toaster at different times.
    for (const s of sides) {
      const y = 22.3 + 1.6 * Math.max(0, Math.sin(phase*1.46 + s)) ** 4
      for (const inset of [0,1]) {
        const x = 3.7*s, z = -.62*inset, tint = inset ? sun : road
        m.box(x,(y+18)/2,z,6-.64*inset,y-18,.94,tint)
        m.ball(x,y,z,3.38-.32*inset,1.76-.27*inset,.63,tint,8)
      }
    }
    m.box(0,18.4,0,17.5,3.43,4.13,trim)
    m.box(0,20.17,0,17.6,.36,4.18,grade)
    m.box(9.26,18.8,0,1.53,.74,1.29,road)
  } else if (theme === 'atlas') {
    // Open book with staggered leaves and a projecting ribbon.
    for (const s of sides) {
      for (let j = 0; j <= 3; j++) {
        const a = s * (.14 + .155*j)
        m.box(5.1*s*Math.cos(a),17.03+5.1*s*Math.sin(a),0,10.4,j ? .34 : .89,
          4.8-.18*j,j ? j===1 ? sun : grade : verge,0,0,a)
      }
    }
    m.box(-2.41,17.36,-2.41,1.34,2.46,.38,trim)
  } else if (theme === 'paint') {
    // Wet ridges hang from a horizontal paint roller on its bent handle.
    m.rod(-8,19,0,8,19,0,2.45,trim,n)
    m.rod(7.95,19,0,10,19,0,.47,grade,6)
    brace(9.84,19,9.84,14.5,0,.39,grade)
    brace(9.84,14.5,13.5,12.5,0,.68,verge)
    for (let i = -3; i <= 3; i++) {
      const drop = 1.46 + .54*Math.sin(i*1.91 + phase)
      m.rod(i*2.19,18.68,-2.21,i*2.19,18.68-drop,-2.49,.45,i%2 ? trim : verge,5,.29)
    }
  } else if (theme === 'orbit') {
    m.ball(0,21,0,4.47,4.47,4.47,verge,n)
    // The tilted ring passes in front of the near hemisphere, behind the far one.
    const ellipse = unitRing(n)
    for (let i = 1; i <= n; i++) {
      const [a,b] = ellipse[i-1], [c,d] = ellipse[i]
      m.rod(7*a,21+2.4*a+1.1*b,5.7*b,7*c,21+2.4*c+1.1*d,5.7*d,.32,sun,4)
    }
    const a = Math.cos(phase), b = Math.sin(phase)
    m.ball(7*a,21+2.4*a+1.1*b,5.7*b,.86,.86,.86,trim,6)
  } else if (theme === 'time') {
    for (const s of sides) {
      m.box(0,21.5+4.52*s,0,10.4,.78,4.18,road)
      m.rod(0,21.5,0,0,21.5+4.25*s,0,.34,trim,n,3.64)
      m.rod(s*4.2,17,0,s*4.2,26,0,.37,sun,6)
    }
    for (let i = 0; i < 4; i++)
      m.ball(0,22.65-2.37*mod(i/4+phase*.3,1),-1.07,.17,.28,.17,sun,4)
  } else if (theme === 'magnetic') {
    // A pair of steel poles connected by the red and blue yoke.
    const radius = 4, count = 8
    for (let i = 0; i < count; i++) {
      const a = pi*i/count, b = pi*(i+1)/count
      brace(radius*Math.cos(a),22+radius*Math.sin(a),radius*Math.cos(b),
        22+radius*Math.sin(b),0,1.46,i < count/2 ? trim : 0xf45166)
    }
    for (const s of sides) {
      m.box(s*radius,20.63,0,2.75,3.21,2.7,s>0 ? trim : 0xf45166)
      m.box(s*radius,17.92,0,2.78,2.44,2.76,grade)
    }
  } else if (theme === 'park') {
    // Alternating canvas peaks on the midway ticket booth.
    for (let j = -2; j <= 2; j++) {
      const h = 25.52 - Math.abs(j)*2.34, x = 4.8*j
      m.rod(x,16.53,0,x,h,0,3.93,j%2 ? grade : trim,8,.18)
      m.rod(x,h-.3,0,x,h+1.65,0,.13,road,4)
      m.box(x+.9,h+1.21,.13,1.86,.91,.2,haze,0,0,.18*Math.sin(phase+j))
    }
  } else if (theme === 'nested') {
    m.box(0,20,0,13.41,6.44,3,road)
    m.box(0,20,-1.59,7.38,4.98,.38,verge)
    for (let j = -2; j <= 2; j++) {
      m.box(2.23*j,23.96,0,1.15,1.66,1.21,sun)
      m.box(1.26*j,20,-1.83,.71,2.9+1.2*Math.sin(phase+j),.27,trim)
    }
    for (const s of sides) for (let j = -1; j <= 1; j++)
      m.box(7.6*s,20+1.94*j,0,2.02,.86,1.54,sun)
  } else {
    const gear = theme === 'clock'
    const y = 21.63
    disk(0,y,.87,5.1,2.04,gear ? trim : road)
    disk(0,y,-1.12,gear ? 3.7 : 2.15,.41,gear ? road : trim)
    disk(0,y,-1.48,.69,.5,sun)
    if (gear) {
      for (let j = 0; j < 12; j++) {
        const a = j*pi/6 + phase*.36
        m.box(5.24*Math.cos(a),y+5.24*Math.sin(a),0,1.95,1.45,1.69,trim,0,0,a)
        if (!(j%3)) brace(0,y,3.88*Math.cos(a),y+3.88*Math.sin(a),-1.56,.39,sun)
      }
    } else {
      brace(8.6,17,7.6,23.4,-2.24,.37,grade)
      brace(7.6,23.4,3,20,-2.24,.36,grade)
      m.box(3,20,-1.99,1.51,.88,1.74,sun,0,0,.66)
    }
  }
}

export function tunnels(draw, world, w, p, start, t) {
  const { track } = w
  for (const tunnel of track.tunnels ?? []) {
    if (tunnel.start > (world.end ?? p.d + sight) + 5 || tunnel.end < start - 4) continue
    const model = track.world && worldModel(draw, world, w, p, t)
    build(draw, world, track.id, p.d, start, t, tunnel, model)
  }
}

function build(
  { quad, billboard, distance, atlas },
  world,
  id,
  camera,
  start,
  t,
  tunnel,
  model
) {
  // Let a fully deployed wing pass the lanterns even on the outside
  // kerb. Only the reflectors attach directly to the guardrails below.
  const { at: road, frame, compact, sideLimit } = world
  const spanScale = 1.14
  const at = (z, x, y) => road(z, x * spanScale, y)
  const { start: mouth, end, variant = 0 } = tunnel
  const theme = model && model.w.track.world
  const paint = theme && daylight[model.w.track.circuit]
  const timber = theme === 'garden' || theme === 'atlas' || theme === 'park'
  const [light, accent, rim, reveal, body, texture] = paint ?
    [paint.trim, paint.sun, paint.grade, paint.road, paint.verge, timber ? -33 : -34] : palettes[id]
  const arc = sections[id][compact ? 1 : 0]
  const span = end - mouth
  const jagged = theme ? theme === 'garden' : id === 1 || id === 3 || id === 4 || id === 5
  const direction = variant === 1 ? -1 : 1
  const guide = theme ? (light >>> 1) & 0x7f7f7f : [0x195564, 0x874715, 0x304286, 0x325c78, 0x872515, 0x46702b][id]
  // A single shared rim between adjacent cells makes bends light-tight.
  function ring(z, radius = 0, relief = 0) {
    return arc.map(([x, y, nx, ny, u]) => {
      const r = relief
        ? radius + relief * (0.53 * Math.sin(u * 1.74 + variant) + 0.47 * Math.cos(u * 0.87))
        : radius
      const pos = [x + nx * r, y + ny * r, z - mouth]
      return [at(z, pos[0], pos[1]), pos]
    })
  }
  function skin(near, far, col, m, lightA, lightB) {
    for (let i = 1; i < arc.length; i++) {
      const [a, na] = near[i - 1],
        [b, nb] = near[i]
      const [c, nc] = far[i],
        [d, nd] = far[i - 1]
      quad(
        a,
        b,
        c,
        d,
        col,
        m,
        [arc[i - 1][4], na[2], arc[i][4], nc[2]],
        1,
        lightA ?? na,
        lightA ?? nb,
        lightB ?? nc,
        lightB ?? nd
      )
    }
  }
  function halo(point, size, color, alpha = 0.54) {
    billboard(point, size, size, undefined, color, alpha, -9)
  }
  // Rake lights along the road, or slope a brace across the facade.
  // Each end shares all four corners with its sides, even on a bank.
  function box(x, b, z, dx, h, dz, color, m, rake = 0, rise = 0) {
    const x1 = x - dx / 2, x2 = x + dx / 2, top = b + h
    const a = at(z, x1, b), c = at(z, x2, b + rise)
    const d = at(z + rake, x2, top + rise), e = at(z + rake, x1, top)
    const f = at(z + dz, x1, b), g = at(z + dz, x2, b + rise)
    const k = at(z + dz + rake, x2, top + rise), l = at(z + dz + rake, x1, top)
    const face = [0, 0, dx, h], side = [0, 0, dz, h], end = [0, 0, dx, dz]
    // The lacquer and timber shaders already light each facet. Give
    // prelit lamps a darker return and sill, including from behind.
    const shade = m === -26 ? color - ((color >>> 2) & 0x3f3f3f) : color
    quad(c, a, e, d, rake ? shade : color, m, face)
    quad(f, g, k, l, rake ? shade : color, m, face)
    quad(g, c, d, k, rake ? color : shade, m, side)
    quad(a, f, l, e, rake ? color : shade, m, side)
    quad(e, l, k, d, color, m, end)
    if (b >= 0 || b + rise >= 0) quad(a, c, g, f, shade, m, end)
  }

  const scene = { quad, pt: (x, y, d) => at(d, x, y) }
  // A pane on a lantern needs the local position for its reflection.
  // The negative V coordinate distinguishes it from a flat reflector.
  const lanternGlass = {
    pt: scene.pt,
    quad(a, b, c, d, tint, m, uv, alpha, ...axes) {
      quad(a, b, c, d, tint, m, glass, alpha, ...axes)
    },
  }
  const archProfile =
    id === 5
      ? [
          [0.29, 0],
          [1, 0.38],
          [0.82, 0.77],
          [0, 1],
        ]
      : id === 1
        ? [
            [1.08, 0],
            [0.9, 0.61],
            [0.81, 0.94],
            [0.67, 1],
            [0, 1],
          ]
        : id === 4
          ? [
              [1, 0],
              [0.88, 0.72],
              [0.67, 1],
              [0, 1],
            ]
          : [
              [1, 0],
              [0.81, 0.76],
              [0, 1],
            ]
  function spire(z, x, base, width, height, lean, col, m) {
    pillar(scene, x, base, z, width, height, archProfile, compact ? 5 : 7, col, m, lean)
  }

  // Keep the garden on the facade, even as the camera rounds a bend.
  // Sorting the fronds behind the flowers also preserves cutout edges.
  const garden = []
  function bloom(z, x, y, h, cell, w = Math.sign(x) * h, color = 0xffffff, sway = 0) {
    garden.push([z, x * spanScale, y, w * spanScale, h, cell, color, sway * spanScale])
  }
  function canopy(z, x, y, w, h, color, sway) {
    bloom(z, x, y, h, sceneryCanopy(atlas.wilds[8]), w, color, sway)
  }

  // The glowing footings are part of the reveal. Use the same local
  // profiles and materials as the structures outside each chamber.
  function lantern(z, s) {
    const x = s * 10.99
    const n = compact ? 5 : 7
    const mount = (base, r, h, profile, color, material, depth = 2.19, lean = 0) =>
      pillar(
        material === -26 ? lanternGlass : scene,
        x,
        base,
        z - depth,
        r,
        h,
        profile,
        n,
        color,
        material,
        lean * s
      )
    const height = id === 5 ? 2.92 : 3.5
    if (theme) {
      mount(-1.46, 1.04, height+.91, taper, reveal, texture)
      mount(height-.93, .79, 1.96, globe, light, -26)
      mount(height+.65, 1.07, 1.33, cap, body, texture)
      mount(height+1.66, .35, .56, taper, accent, -34)
    } else if (id === 0) {
      mount(-1.36, 1.08, 3.26, taper, rim, -34)
      mount(1.57, 0.79, 3.74, globe, light, -26)
      mount(4.79, 0.87, 1.07, cap, accent, -34)
      mount(5.61, 0.25, 0.76, taper, rim, -34)
    } else if (id === 1) {
      box(x, -1, z - 3.05, 1.63, 3.37, 2.12, body, -33)
      mount(1.99, 1.06, 0.65, taper, reveal, -34)
      mount(2.4, 0.74, 2.52, globe, accent, -26)
      mount(4.43, 1.05, 1.38, cap, reveal, -34)
      for (const side of sides) box(x + side * 0.57, 2.32, z - 2.76, 0.19, 2.5, 0.33, reveal, -34)
    } else if (id === 2) {
      box(x, -1.42, z - 2.77, 1.72, 7.02, 1.69, reveal, -34)
      for (let i = 0; i < 5; i++) {
        const y = 0.31 + i * 1.03
        box(x, y + (s < 0 ? .27 : 0), z - 2.83, 1.53, .65, .14,
          i === variant + 1 ? accent : light, -26, 0, s * .27)
      }
    } else if (id === 3) {
      mount(-1.3, 1.14, 8.63, prism, rim, -41, 2.14, 0.78)
      mount(-0.58, 0.76, 5.87, prism, light, -26, 2.81, -0.44)
      mount(-0.83, 0.56, 4.16, prism, accent, -41, 3.41, 0.71)
    } else if (id === 4) {
      mount(-1.65, 1.06, 7.72, taper, body, -42)
      mount(-1.1, 0.47, 6.41, prism, light, -43, 3.02)
      mount(-1.01, 0.71, 2.76, taper, reveal, -42, 3.28, 0.49)
    } else {
      mount(-1.6, 0.67, 4.28, taper, 0xffd895, -44)
      mount(2.01, 1.07, 1.78, globe, accent, -26)
      mount(3.07, 1.25, 2.29, cap, 0xf3454c, -45)
    }
    halo(at(z - 3.65, x, height), 7.82, id === 5 ? accent : light, 0.65)
  }

  function entrance(z, facing) {
    if (z < start - 4 || !distance(z - camera)) return
    const front = facing === 1
    const detail = front && Math.abs(z - camera) < 195
    const material = theme ? texture : id === 1 || id === 5 ? -33 : -34
    let last = ring(z)
    function edge(offset, r, color, m = material, jitter = 0) {
      const next = ring(z - offset * facing, r, jitter)
      if (front && m === -26) skin(last, next, color, m, ...lens)
      else skin(last, next, color, m)
      last = next
    }
    // A deep shadow line separates the bright glass from the wall.
    // Keep the complete silhouette and both light paths at long range.
    edge(1.07, -0.61, reveal)
    if (front) edge(1.59, -0.68, rim)
    edge(1.89, 0.09, light, -26)
    edge(1.85, 0.31, rim)
    if (front) {
      edge(1.16, 0.79, reveal)
      edge(1.12, 1.31, body, texture)
      edge(1.36, 1.61, accent, -26)
      edge(1.18, 1.89, rim)
    }
    edge(0.33, 3.1, body, texture, jagged ? 0.72 : 0)
    edge(-2.45, 3.63, reveal, texture, jagged ? 0.87 : 0)
    edge(-4.8, 0, body, texture)
    for (const s of sides) {
      const pos = at(z - 2.16 * facing, 10.59 * s, 6.46)
      halo(pos, 8.5, light, 0.59)
    }
    if (!front) return
    if (theme) {
      // Common buttresses meet the arch on its spring line. The wide
      // feet sink into the verge and stay outside the swept wing tips.
      for (const s of sides) {
        lantern(z,s)
        box(14.6*s,-2,z-1.38,4.12,13.98,6.9,body,texture)
        box(14.6*s,11.68,z-1.67,4.68,1.15,7.13,reveal,texture)
        box(14.6*s,12.6,z-1.76,4.8,.34,7.32,accent,-26)
        box(13.29*s,1.3,z-1.59,.46,9.65,.34,light,-26)
      }
      crown(model.place(z,0),theme,paint,variant)
      return
    }
    for (const s of sides) {
      const left = s * direction < 0
      const h = left ? 21 : 16
      lantern(z, s)
      if (id === 0) {
        box(s * 13.48, -1, z - 1.33, 2.97, 10.64, 5.2, rim, -34)
        for (let i = 0; i < 3; i++) {
          const y = 1.4 + i * 2.77
          box(s * 13.48, y, z - 1.45, 2.01, 0.93, 0.23, reveal, -34)
          box(s * 13.48, y + 0.21, z - 1.53, 1.51, 0.53, 0.17, light, -26)
        }
        bloom(z - 1.83, s * 14.91, 0, 6.46, atlas.foliage[1])
        bloom(z - 1.37, s * 19.34, 0, 12.36, atlas.foliage[0])
      } else if (id === 2) {
        for (let j = 0; j < 3; j++) {
          const x = (13.8 + 3.56 * j) * s
          const height = 2 + h * (1.16 - 0.21 * j) + 3.8 * Math.sin(j * 2.4 + variant)
          box(x, -1, z - 0.64 + j * 1.9, 3.51, height, 5.2, body, -34)
          box(x - 0.94 * s, 0, z - 0.91 + j * 1.9, 0.41, height - 1, 0.53, j % 2 ? accent : light, -26)
          box(x, height - 1.74, z - 0.87 + j * 1.9, 3.81, 0.41, 5.6, rim, -34)
          if (detail)
            for (let k = 0; k < 7; k++) {
              box(
                x + 0.38 * s,
                height - 2.71 - k,
                z - 0.74 + j * 1.9,
                1.39,
                0.28,
                0.37,
                k === variant ? accent : reveal,
                -26
              )
            }
        }
      } else {
        const organic = id === 5
        const n = compact ? 3 : 4
        for (let i = 0; i < n; i++) {
          const height = h + 5.9 * Math.sin(1.7 * i + s + variant) + i
          const w = id === 1 ? 6 : organic ? 4.83 : 3.33
          const x = s * (11.1 + w * 1.27 + i * w * 0.74)
          const lean = (i - 1) * s * (id === 3 ? 2.25 : 1.2)
          const z0 = z + 4 + 6 * (i % 2)
          spire(z0, x, -1, w, height, lean, body, texture)
          if (id === 4 && (i % 2 === 0 || left)) {
            // Cooling basalt leaves a narrow, overhanging tongue of molten rock.
            // Sink both flanks into the basalt, so the overhang retains
            // a glowing edge even in a side or reverse view.
            const seam = (v) => {
              const center = x + lean * v + .34 * Math.sin(v * 8 + x)
              const front = -w * (1.075 - .26 * v), back = -.32 * w
              const y = height * v - 1
              const point = (u, d) => [at(z0 + d, u, y), [u, y, d]]
              return [point(center - .41, front), point(center + .41, front),
                point(center + .41, back), point(center - .41, back)]
            }
            const hot = (a, b, c, d) => quad(a[0], b[0], c[0], d[0], 0xff7019, -43, undefined, 1,
              a[1], b[1], c[1], d[1])
            let below = seam(0)
            for (let row = 1; row <= 5; row++) {
              const above = seam(row * .2)
              for (const i of [3, 0, 1]) {
                const j = (i + 1) % 4
                hot(below[i], below[j], above[j], above[i])
              }
              below = above
            }
            hot(below[0], below[1], below[2], below[3])
          }
          if (organic)
            canopy(
              z0 + i * 0.41,
              x + lean + s * 5.7,
              height - 4.61,
              s * 20.41,
              13.1,
              i % 2 ? 0xa3c490 : 0xffef9c,
              0.026 * Math.sin(z0 + t * 0.035)
            )
        }
        if (id === 1) {
          for (let i = 0; i < 4; i++)
            bloom(
              z - 2 + 0.32 * i,
              s * (14 + i * 3.31),
              0,
              4.9 + 1.8 * Math.sin(i + s),
              atlas.foliage[3 + (i % 3)]
            )
        } else {
          const cell = atlas.wilds[id === 3 ? 1 : id === 4 ? 3 : 7]
          bloom(z - 1.14, s * 17.91, 0, 14.15, cell)
          bloom(z - 2.5, s * 14.5, -0.38, 7.37, cell)
          if (organic) {
            bloom(z - 1.63, s * 23.14, 0, 21.3, atlas.wilds[8])
            bloom(z - 1.1, s * 15.7, 13.7, 12.4, cell)
          }
        }
      }
    }
    if (id === 0) {
      // Both lobes of each flute share a ridge. A second hub behind
      // the pearl gives the scallop a curved back and seals the two ends.
      const edge = (a, r, d) => at(z - 1.66 + d, Math.sin(a) * r, 17.51 + Math.cos(a) * r)
      const hinge = edge(0, 0, 0), back = edge(0, 0, .77)
      const groove = a => edge(a, 6.71 + .42 * Math.cos(a * 3), 0)
      let last = groove(-6.5 * .17)
      quad(hinge, back, last, last, 0xcb7341, -34)
      for (let j = -6; j <= 6; j++) {
        const a = j * .17
        const tip = edge(a, 6.93 + .42 * Math.cos(a * 3), -.57)
        const next = groove(a + .085)
        quad(hinge, last, tip, tip, 0xffd87f, -34)
        quad(hinge, tip, next, next, 0xff9e37, -34)
        quad(back, tip, last, last, 0xe09338, -34)
        quad(back, next, tip, tip, 0xffc45d, -34)
        last = next
      }
      quad(back, hinge, last, last, 0xcb7341, -34)
      const pearl = { pt: (x, y, d) => at(d, x, y + 17.67), quad }
      pillar(pearl, 0, -1.59, z - 2.15, 1.59, 3.18, orb, compact ? 9 : 15, 0xfff0df, -5)
      halo(at(z - 3.65, -0.13, 18.2), 4.1, 0xffcb87, 0.67)
    } else if (id === 1) {
      for (const s of sides) box(12.31 * s, -1, z - 1.55, 2.12, 18.9, 3.9, 0x924428, -33)
      box(0, 16.65, z - 2.22, 29.2, 1.49, 3.1, rim, -33)
      for (const s of sides) {
        // Diagonal oak braces sit beneath cast iron straps wrapping the
        // lintel. The bolt heads project beyond both sides of the straps.
        box(10.54 * s, 15.14 + 1.43 * s, z - 1.52, 3.89, .85, 1.52, 0xb6612d, -33, 0, -2.86 * s)
        box(12.31 * s, 16.56, z - 2.31, .87, 1.67, 3.28, 0x563441, -34)
        if (!compact) for (const h of [16.94, 17.64])
          box(12.31 * s, h, z - 2.39, .23, .23, 3.44, 0xffcb63, -34)
      }
      for (let i = -2; i <= 2; i++)
        spire(
          z + 6,
          5.3 * i,
          15.91,
          4.53,
          7.8 + 3.6 * Math.cos(i * 2 + variant),
          i * 0.5,
          body,
          texture
        )
      for (const s of sides) {
        box(12.31 * s, 11.45, z - 1.76, 2.28, 0.62, 0.33, 0x362941, -34)
        box(12.31 * s, 14.68, z - 1.76, 2.28, 0.62, 0.33, 0x362941, -34)
        box(12.31 * s, 11.89, z - 2.07, 1.12, 2.77, 0.69, 0xffc136, -26)
        halo(at(z - 2.15, 12.31 * s, 13.28), 8.43, 0xff9a23, 0.78)
      }
    } else if (id === 2) {
      for (let i = -5; i <= 5; i++) {
        const height = 1.4 + 3.54 * (0.5 + 0.5 * Math.cos(i * 0.91 + t * 0.031))
        box(i * 1.16, 16.44, z - 0.87, 0.8, height, 1.3, i % 3 === 0 ? accent : light, -26)
      }
    } else if (id === 5) {
      for (let j = -3; j <= 3; j++) {
        const rise = 18.93 + 1.84 * Math.cos(j * 1.13 + variant)
        canopy(
          z + 2 + j * 0.36,
          j * 4,
          rise,
          j % 2 ? -15 : 15,
          10.81,
          j % 2 ? 0xb0ea7f : 0xe4d7a3,
          0.038 * Math.sin(j * 2 + t * 0.041)
        )
        const y = 16.62 - Math.abs(j) ** 1.72 * 0.91
        const h = 7.88 + 2.16 * Math.cos(j * 2.4 + variant)
        bloom(z - 1.86 + j * 0.16, j * 4 + 0.24, y, h, atlas.wilds[7])
      }
    } else {
      for (let i = -3; i <= 3; i++) {
        const h = 9 + 5.35 * Math.cos(i * 1.84 + variant)
        spire(z + 2.44, i * 3.21, 15.94, 2.18, h, i * 1.47, i % 2 ? body : rim, texture)
        if (i % 2 === 0) {
          if (id === 3)
            bloom(z - 0.63 + 0.21 * i, 3.51 * i + 0.27, 17.47 - 0.55 * i * i, 9.24, atlas.wilds[1])
          else halo(at(z - 0.7, i * 3.21, 17.83), 6.12, 0xff501d, 0.67)
        }
      }
    }
  }

  // The fish stay behind the glass ribs. Their forked tails and fins
  // flex independently so a shoal moves even when the kart has stopped.
  function shoal(z, s, phase) {
    function fin(a, b, c, d, color) {
      quad(a, b, c, c, color, -26)
      quad(b, d, c, c, color, -26)
      quad(d, a, c, c, color, -26)
    }
    for (let j = 0; j < (compact ? 2 : 4); j++) {
      const a = phase + 2.1 * j
      const v = 0.61 + 0.21 * Math.cos(phase + j)
      const depth = z + (j - 1) * 1.32 + 1.62 * Math.sin(phase * 0.29 + t * 0.017)
      const y = 4.76 + 1.35 * Math.cos(a) + 0.31 * Math.sin(t * 0.035 + a)
      const tail = 0.24 * Math.cos(a + t * 0.12)
      const point = (u, h, r = 0) => at(depth + u * v * direction, s * (10.66 - r), y + h * v)
      const tint = j % 2 === 0 ? 0x389ba1 : 0x175270
      // A diamond cross section carries the bright belly around to the
      // far flank. The last ring narrows to a single point at the nose.
      let top, mid, belly, far
      for (const [u, r] of fish) {
        const upper = point(u, r), bottom = r ? point(u, -.91 * r) : upper
        const inside = r ? point(u, 0, .36 * r) : upper, outside = r ? point(u, 0, -.36 * r) : upper
        if (top) {
          quad(top, upper, inside, mid, 0x0a3246, -26)
          quad(mid, inside, bottom, belly, tint, -26)
          quad(belly, bottom, outside, far, tint, -26)
          quad(far, outside, upper, top, 0x104364, -26)
        } else quad(upper, inside, bottom, outside, tint, -26)
        top = upper
        mid = inside
        belly = bottom
        far = outside
      }
      // The fin folds along its spine and the two lobes of the tail
      // meet at a narrow waist. Both keep their depth as the tail beats.
      const l = point(-.67, .24, .1), r = point(-.67, .24, -.1), spine = point(.41, .56)
      fin(l, r, point(-.41, 1.16), spine, 0x104364)
      quad(l, spine, r, r, 0x104364, -26)
      const waist = point(-1.78, .02, tail)
      const left = point(-.98, 0, .09), right = point(-.98, 0, -.09)
      fin(left, right, point(-2.33, .91, tail), waist, tint)
      fin(right, left, point(-2.26, -.87, tail), waist, 0x164863)
      halo(point(.99, .14, .24), .29, 0x58ffff, .94)
    }
  }

  function crystals(z, s, phase) {
    const count = compact ? 3 : 6
    for (let j = 0; j < count; j++) {
      const u = j / count,
        x = s * (0.48 + 6.6 * u)
      const d = z + Math.sin(j * 1.8 + phase) * 2.7
      const r = 0.28 + 0.43 * Math.cos(phase + j) ** 2
      const tip = at(d + 0.27, x - 0.5 * s, 10.29 + 2.4 * Math.sin(j + phase) ** 2)
      const anchor = (q) => at(d + r * Math.cos(q), x + r * Math.sin(q), 16.22)
      for (let k = 0; k < 4; k++) {
        quad(
          tip,
          anchor((k * pi) / 2),
          anchor(((k + 1) * pi) / 2),
          tip,
          [0x284f83, 0x2f838f, 0x242854, 0x173656][k],
          -26
        )
      }
      halo(tip, 1.13 + Math.sin(phase + j + t * 0.029), 0x87ffff, 0.55)
    }
  }

  function motes(z, s, phase) {
    const ember = !theme && id === 4
    const n = compact ? 7 : 15
    for (let j = 0; j < n; j++) {
      const a = phase + j * 21.27
      const v = mod(j * 0.368 + phase + t * (ember ? 0.0053 : 0.0016), 1)
      const h = 1.73 + 8.54 * v + 0.46 * Math.sin(a + t * 0.058)
      const x = s * (9.34 + 0.61 * Math.cos(a + t * 0.032))
      const point = at(z + 5.6 * Math.sin(a + t * 0.017), x, h)
      const size = Math.sin(pi * v) * (0.8 + 0.45 * Math.sin(a + t * 0.047))
      const hue = ember ? light : j % 4 === 0 ? light : accent
      halo(point, size * 1.28, hue, 0.33)
      billboard(point, 0.24 * size, size * (ember ? 0.77 : 0.24), undefined, theme ? rim : 0xffeb9c, 0.88, -4)
    }
  }

  // Metre-based UVs let daylight at each end and detail in the rock
  // follow the same sweep, even on a tight banking transition.
  const step = compact ? 9 : 6
  const stride = (id === 5 || variant === 2 ? 3 : 2) * step
  let last
  const lightAt = (d) => [clamp(1 - Math.min(d, span - d) / 18, 0, 1), variant, span]
  for (let d = 0; d < span; d += step) {
    const z = mouth + d
    const k = Math.min(d + step, span)
    if (mouth + d + 23 < start || !distance(z - camera)) continue
    // A rib includes its lamps and halos. Animated schools and motes
    // travel up to 24 metres ahead of the row that owns them.
    const animated = d % 36 === 0 && d + 18 < span
    if (world.orbit && stripMargin(world, z - 1, z + (animated ? 24 : step)) > 14) {
      last = undefined
      continue
    }
    if (animated && (!theme || theme === 'garden' || theme === 'orbit')) {
      const side = ((d / 36) % 2 === 0 ? 1 : -1) * direction
      const phase = (mouth + d) * 0.59 + variant * 0.93
      if (!theme && id === 0) {
        shoal(z + 6, side, phase)
        shoal(z + 17, -side, phase + 0.89)
      }
      if (!theme && id === 3) {
        crystals(z + 8, side, phase)
        crystals(z + 15, -side, phase + 2.36)
      }
      if (theme || id === 4 || id === 5) {
        motes(z + 8, side, phase)
        motes(z + 17, -side, phase + 1.29)
      }
    }
    if (mouth + k < start) continue
    const near = last ?? ring(z)
    last = ring(mouth + k)
    skin(near, last, reveal, -27, lightAt(d), lightAt(k))
    for (let u = d; u < k; u += 3) {
      for (const s of sides) {
        // A luminous stripe painted on the inner face of the rail.
        const line = (offset, h) => road(mouth + u + offset, s * 9.21, h)
        quad(line(0, 0.63), line(0, 0.74), line(3, 0.74), line(3, 0.63), guide, -26)
      }
    }
    if (d > 2 && d < span - 3 && d % stride === 0) {
      // The first ribs catch daylight and frame the bend. Narrower
      // ribs in the unlit core silhouette against the moving panels.
      const entry = clamp((49 - d) / 37, 0, 1)
      const radius = -0.38 - 0.31 * entry
      const inset = ring(z + 0.1, radius)
      if (entry > 0) skin(near, inset, (d / stride) % 2 ? light : accent, -26, ...lens)
      else skin(near, inset, 0x111326, -26)
      const rear = ring(z + .74, radius)
      skin(inset, rear, 0x080e1f, -26)
      skin(rear, ring(z + .84), entry > 0 ? light : 0x111326, -26)
      for (const s of sides) {
        const x = s * 10.41
        const lamp = (d / stride + variant) % 3 === 0 ? accent : light
        const phase = d * 0.253 + variant + pi * s * 0.5
        const h = id === 1 ? 5.46 + .78 * Math.sin(phase) : id === 5 ? 1.53 + .32 * Math.cos(phase) : 1.72
        if (theme) {
          box(x+.23*s,h-.51,z-.04,.68,1.23,1.31,reveal,-26)
          box(x-.11*s,h-.22,z-.13,.36,.54,1.42,lamp,-26)
          box(x+.11*s,h+.38,z-.12,.74,.18,1.39,guide,-26)
        } else if (id === 0) {
          box(x, h - 0.19, z - 0.19, 0.47, 0.36, 1.28, lamp, -26)
          box(x, h + .16, z - .12, .54, .14, 1.19, 0x256179, -26)
        } else if (id === 1) {
          // The glass enters both brass cups. Their outer ends and the
          // rear of the short bracket remain visible from the reverse lane.
          const n = compact || Math.abs(z - camera) > 55 ? 4 : 6
          pillar(lanternGlass, x, h - .46, z + .13, .34, .92, pane, n, lamp, -26, 0, 0)
          pillar(scene, x, h - .64, z + .13, .42, .21, lampFoot, n, 0x864119, -26)
          pillar(scene, x, h + .43, z + .13, .42, .26, lampHood, n, 0x67321d, -26)
          box(x, h + .66, z + .07, .11, 6.58 - h, .14, 0x412422, -26)
          box(x + s * .23, 7.13, z + .02, .74, .18, .46, 0x724124, -26)
        } else if (id === 2) {
          box(x + .35 * s, h - .54, z - .03, .54, 1.24, 2.44, 0x15143c, -26)
          for (const u of [0, 1.1])
            box(x, h - .41, z + .05 + u, .17, .98, .34, lamp, -26, .82)
        } else if (id === 3) {
          const gem = (u, h, d) => at(z + d, x + u * s, h)
          const tip = gem(0, 2.11 + 0.61 * Math.sin(phase), 0.25)
          const foot = gem(0.36, 0.33, 0.25)
          const center = gem(-.31, 1.42, .49), back = gem(.63, 1.42, .49)
          const near = gem(.24, 1.35, -.18), far = gem(.24, 1.35, .93)
          // Split along the equator. A tip-to-foot diagonal would fold
          // each pair of adjacent facets back onto the same plane.
          quad(near, tip, center, foot, lamp, -26)
          quad(center, tip, far, foot, 0x175984, -26)
          quad(far, tip, back, foot, 0x307faa, -26)
          quad(back, tip, near, foot, 0x8fe7ff, -26)
        } else if (id === 4) {
          box(x + .33 * s, h - .12, z, .49, 1.29, 3.16, 0x34131e, -26)
          for (let j = 0; j < 3; j++)
            box(x, h + j * 0.44, z - 0.03, 0.21, 0.16, 3.23, j === 0 ? light : 0x9d2109, -26)
        } else {
          const n = compact ? 5 : 7
          pillar(
            scene,
            s * 10.91,
            h,
            z,
            0.77,
            0.48,
            [
              [0.11, 0],
              [1, 0.94],
            ],
            n,
            lamp,
            -26
          )
          pillar(
            scene,
            s * 10.91,
            h + 0.43,
            z,
            0.86,
            0.75,
            [
              [1, 0],
              [0.94, 0.35],
              [0.63, 0.8],
              [0, 1],
            ],
            n,
            0x943854,
            -26
          )
        }
        halo(at(z - 0.24, x - s * 0.19, h), 3.66, lamp, 0.51)
      }
    }
  }
  entrance(end, -1)
  entrance(mouth, 1)
  // Studs sit on the upper faces of the last three guardrail posts.
  // Keep them on the same six-metre grid as the road furniture.
  const post = mouth - mod(mouth, 6)
  for (let i = 1; i <= 3; i++) {
    const z = post - i * 6
    if (z < start || !distance(z - camera)) continue
    for (const s of sides) {
      const point = road(z + .14, s * 9.39, 1.13)
      // The base also enters the sill when distant posts fold away.
      const a = road(z + .01, s * 9.39, .96), b = road(z + .14, s * 9.53, .96)
      const c = road(z + .29, s * 9.39, .96), d = road(z + .14, s * 9.25, .96)
      quad(a, b, point, point, 0xfffcdb, -26)
      quad(b, c, point, point, accent, -26)
      quad(c, d, point, point, 0xfffcdb, -26)
      quad(d, a, point, point, light, -26)
      billboard(point, 0.54, 0.41, undefined, 0xfffcdb, 0.98, -4)
      halo(point, 3.98 - 0.52 * i, i === 1 ? light : accent, 0.72)
    }
  }
  for (const [z, x, y, w, h, cell, color, sway] of garden.sort((a, b) => b[0] - a[0])) {
    if (!distance(z - camera)) continue
    if (y <= 0) anchored(quad, world, z, x, w, h, cell, 0.409, sway, y)
    else sceneryModel(quad, road(z, x, y), frame(z), w, h, cell, color, 1, sway, 0.409, sideLimit)
  }
}

// This path is prelit. The dark wall keeps its natural hue, while the
// strips and reflectors stay visible beyond the reach of the headlamps.
export const portalMaterial = `
// @glsl
${shaderPalette('enamel', palettes, 0, true)}
vec3 portalHue(){
  return themed ? trimLight : enamel[circuit];
}
float skylight(float d){
  return (1.-smoothstep(5.,53.,d))*(1.-.76*beam.w);
}
// Bounce from the apron, a broad pool from the overhead glass and two
// long specular streaks from the lights in the footings. All three
// follow the same course position as the tunnel lamps and headlights.
vec3 portalLight(vec3 c,vec2 coursePos,bool rail){
  float d=coursePos.y-passage.x;
  if(d < -24. || d > 53.)return c;
  float x=rail?8.7:abs(coursePos.x);
  float apron=smoothstep(-24.,-3.,d)*skylight(d)*(1.-smoothstep(9.,14.,x));
  float edge=smoothstep(3.6,8.8,x);
  float streak=1./(1.+sq(1.5*(x-6.97))+sq(.132*(d+5.4)));
  float pool=1./(1.+sq(.64*(x-8.7))+sq(.137*(d+2.8)));
  vec3 hue=portalHue();
  vec3 glass=mix(hue,vec3(1.,.91,.65),.29);
  vec3 fill=mix(haze,glass,.56)*smoothstep(-2.,10.,d)*(.34+.08*edge);
  vec3 light=fill+hue*(.26*pool+.08*edge)+glass*.29*streak;
  return c+apron*light*(1.-.78*c)*(rail?.67:1.);
}
// @endglsl
`
export const tunnelMaterial = `
// @glsl
vec3 tunnelSurface(int m,vec3 c) {
  float z=max(0.,view.z-6.);
  float mist=(1.-exp(-.000061*z*z))*.93;
  if(m==-26&&uv.y < -3.){
    float side=normal.x*inversesqrt(max(.001,dot(normal.xz,normal.xz)));
    float stripe=exp(-92.*sq(side+.43))+.35*exp(-49.*sq(side-.64));
    float flame=exp(-3.7*sq(side-.13)-.14*sq(normal.y-1.32));
    c=c*(.65+.36*flame)+vec3(1.,.94,.72)*(.59*flame+.46*stripe);
    mist*=.47;
  }else if(m==-26&&normal.y < -3.){
    // The lens has a milky bright core and a darker gasket. Soft
    // highlights along the arc are wide enough to read at race speed.
    float d=max(0.,uv.y);
    float a=abs(uv.x);
    float v=abs(normal.x*2.-1.);
    float joint=abs(fract(a*.253)-.5);
    float clip=(1.-smoothstep(.415,.5,joint))*.27+.73;
    float core=1.-smoothstep(.05,.81,v);
    float glint=exp(-.69*sq(a-15.3))+.84*exp(-.28*sq(a-6.61));
    c=(c*(.85+.34*core)+vec3(1.,.95,.78)*(.39*core+.47*glint))*clip;
    c=mix(vec3(.049,.061,.13),c,skylight(d));
    mist*=1.-.64*skylight(d);
  }else if(m==-27){
    vec2 p=uv, q=p*.035;
    float time=clock*.00165;
    vec2 n=texture(weatherField,q).rg;
    vec3 grain=tile(7,q*2.4);
    float door=normal.x*normal.x;
    float shell=abs(p.x);
    float height=saturate(1.-shell/23.);
    float filterLight=grain.g;
    if(themed){
      // Keep the fixtures visible through dark adaptation. Subtle moving
      // highlights pick up the same pigments as the entrance and verge.
      float fade=1.-smoothstep(.3,1.8,fwidth(p.y));
      vec3 wall=mix(roadTone,vergeTone,.18+.51*grain.g);
      vec3 tint=trimLight;
      float glow=0.;
      if(course==${courseOfName('garden')}){
        vec2 leaf=tile(6,q*1.6).rg;
        float vein=cos(1.57*shell+sin(.38*p.y)+2.8*leaf.r);
        wall=vergeTone*(.54+leaf.g)+.16*roadTone;
        tint=mix(sun,vergeTone,.52);
        glow=smoothstep(.86,1.,vein)*(.26+.41*leaf.g);
        filterLight=leaf.r+.48*leaf.g;
      }else if(course==${courseOfName('orbit')}){
        float dust=smoothstep(.67,.89,n.r)*smoothstep(.51,.78,grain.g);
        float band=exp(-.84*abs(shell-7.-4.*sin(.18*p.y+time*.42)));
        glow=.57*band+1.17*dust;
        tint=mix(sun,haze,dust);
      }else if(course==${courseOfName('paint')} || course==${courseOfName('atlas')}){
        float edge=fract((p.y+3.2*n.g)*.087);
        float ink=course==${courseOfName('paint')} ? n.r*1.3 : .29+.23*sin(.6*shell);
        glow=smoothstep(ink-.19,ink,edge)*(1.-smoothstep(ink,ink+.07,edge));
        tint=mix(trimLight,vergeTone,smoothstep(.25,.71,grain.g));
      }else if(course==${courseOfName('park')} || course==${courseOfName('tiny')}){
        vec2 panel=p*vec2(.14,.17);
        float stripe=panel.y+(course==${courseOfName('park')} ? .36*panel.x : .5*floor(panel.x));
        float band=.5+.5*cos(6.283*stripe);
        glow=.42*smoothstep(.54,.72,band);
        wall=mix(wall,sun,.3*band);
      }else if(course==${courseOfName('clock')} || course==${courseOfName('time')}){
        float angle=.72*p.y+sin(.49*shell);
        float tooth=smoothstep(.47,.62,cos(3.*angle));
        glow=(.38+.62*tooth)*exp(-1.21*abs(shell-11.-2.2*cos(angle+time)));
      }else if(course==${courseOfName('vinyl')}){
        float beat=sin(floor(p.y*.7)*.81+time*4.3);
        glow=smoothstep(.13,.3,abs(fract(p.y*.7)-.5))*
          (1.-smoothstep(.8,1.2+1.52*(1.+beat),abs(shell-12.)));
        tint=mix(trimLight,sun,.5+.5*beat);
      }else{
        float bend=sin(.57*p.y+time*.67);
        float line=course==${courseOfName('nested')} ? clamp(5.*bend,-1.,1.) : 2.9*bend;
        glow=exp(-3.*abs(shell-11.-line))+.29*exp(-2.*abs(shell-8.-line));
      }
      c=wall*(.087+.16*grain.g+.27*door)+tint*(.38*glow*fade+.12*door);
    }else if(circuit==0) {
      vec2 wave=tile(3,q*1.41+vec2(time*.28,0.)).rg;
      float crest=tile(3,q*1.9-wave*.19-vec2(.0,time*.31)).g;
      float glint=smoothstep(.52,.99,wave.g*crest+.24*n.g);
      float beams=pow(.54+.46*sin(p.y*.65+n.r*4.+time*2.),4.);
      c=vec3(.0,.041,.102)+vec3(.006,.137,.16)*(glint+height*(.29+.51*beams));
      c+=vec3(.12,.73,.81)*(door*.49+.14*glint);
      filterLight=.18+.67*beams+1.25*glint;
    }else if(circuit==1){
      float band=p.x*.82+sin(p.y*.32)+1.4*n.g+1.8*grain.g;
      float ore=smoothstep(.68,.98,grain.g+.22*n.r)*smoothstep(.64,1.,cos(band));
      c=vec3(.18,.097,.079)*(.18+.84*grain.g+.17*sin(band*2.2)+door*4.);
      c+=vec3(.39,.18,.026)*ore;
      filterLight=.28+.64*grain.g+.15*cos(band*2.2)+.85*ore;
    }else if(circuit==2) {
      vec2 panel=tile(5,p*vec2(.093,.047)).rb;
      c=vec3(.018,.013,.073)+vec3(.087,.032,.134)*panel.r;
      float lane=abs(shell-11.-1.2*sin(p.y*.13+normal.y));
      float beat=.5+.5*cos(p.y*.207-time*4.1);
      c+=mix(vec3(.61,.04,.38),vec3(.024,.5,.71),beat)*exp(-lane*3.2);
      float bar=abs(fract(p.y*.68)-.5);
      float meter=floor(p.y*.68)*.33+normal.y;
      float height=1.23+.78*sin(meter+time*7.)+.4*cos(meter*2.3-time*2.1);
      float detail=1.-smoothstep(.19,.64,fwidth(p.y)*.68);
      float lit=mix(.52,1.-smoothstep(.22,.39,bar),detail)*smoothstep(13.,13.13,shell)*(1.-smoothstep(13.+height,13.24+height,shell));
      c+=mix(vec3(.11,.41,.66),vec3(.66,.13,.34),beat)*lit;
      c+=vec3(.09,.06,.23)*(door*2.1+panel.g);
      filterLight=.13+.38*panel.r+.63*panel.g+.53*lit;
    }else if(circuit==3) {
      float cracks=tile(8,q*1.7+grain.r*.03).g;
      float curtain=exp(-abs(shell-9.+n.g*4.+1.3*sin(.29*p.y+time))*.56);
      float shafts=texture(weatherField,q*vec2(.58,4.)+vec2(.0,time*.32)).r;
      c=vec3(.07,.144,.248)*(.32+.54*cracks+door*4.);
      c+=mix(vec3(.32,.14,.55),vec3(.07,.61,.54),.5+.5*sin(p.y*.18+time))*curtain*shafts;
      filterLight=.21+.42*cracks+1.36*curtain*shafts;
    }else if(circuit==4) {
      float pulse=tile(3,q+.15*n+vec2(.0,time*.72)).r;
      float lava=abs(grain.r+n.r*.41-.62);
      float seam=exp(-lava*47.)*smoothstep(.13,.87,pulse+grain.g-.26);
      float stream=abs(p.y+sin(p.x*.65+n.r*3.)+n.g*6.);
      float hot=exp(-abs(mod(stream,17.)-6.)*(3.9+grain.g*4.));
      c=vec3(.135,.047,.066)*(.5+grain.r+door*3.)+vec3(.77,.16,.012)*(seam+hot*(.77+.83*pulse));
      filterLight=.07+.94*grain.r+1.23*hot+.53*seam;
    }else {
      vec2 wood=tile(1,vec2(p.y*.27,p.x*.032)+n*.16).rg;
      float moss=tile(6,q*1.8).g;
      float leaf=smoothstep(.38,.7,n.r)*smoothstep(.49,.84,moss+.16*n.g);
      c=vec3(.16,.096,.13)*wood.r+vec3(.04,.21,.13)*(leaf+door);
      c+=vec3(.21,.153,.068)*door*1.6;
      filterLight=.78*wood.r+.54*leaf;
    }
    float pocket=smoothstep(-.15,.92,cos(6.283*p.y/normal.z+normal.y*1.7));
    c*=(.53+.47*smoothstep(.0,.9,height+.38))*(1.-.24*pocket);
    if(p.y<53.){
      float day=skylight(p.y);
      float shaft=exp(-.12*sq(shell-14.7));
      float shine=exp(-.56*abs(shell-18.9));
      float reveal=exp(-.13*sq(p.y-3.7+1.75*height-.16*p.x));
      float fleck=.41+.85*filterLight;
      vec3 spill=portalHue()*(.24+.24*shaft+.18*shine+.11*reveal);
      c+=day*(spill+.12*sun*(.44+reveal))*fleck*(1.-.63*c);
      mist*=1.-.51*day;
    }
  }
  return mix(c,haze,mist);
}
// @endglsl
`
