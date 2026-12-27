import { sides, tau, mod, smooth, colorMix } from './math.js'
import { hz, roadHalfWidth } from './chassis.js'
import { ridePose, rideSpec } from './play-park.js'
import { unitRing } from './mesh.js'
import { footprint } from './landscape.js'

// Enamel, faded canvas and tarnished brass share a warm point light.
// The turquoise paint on usable machinery stays distinct from danger red.
const navy = 0x232546, iris = 0x543878, plum = 0x853979, red = 0xf04750
const peach = 0xff9273, gold = 0xffbd49, cream = 0xffe5bf, light = 0xfff6ac
const teal = 0x18d6bc, mint = 0x8effee, verdigris = 0x146475
const bronze = 0x85432e, brass = 0xcd7732, shadow = 0x15283c, blue = 0x296088
const gondolas = [red, gold, teal, plum, peach, blue, red, iris]

// Soft contact follows the moving actor across both grade and camber.
function contact(m, half, depth, height) {
  if (!m.near) return
  const at = (x,z) => m.world.at(m.d+z,m.x+x,.053)
  m.draw.quad(at(-half,depth),at(half,depth),at(half,-depth),at(-half,-depth),
    shadow,-4,footprint,.49/(1+.29*height))
}

function footing(m, x, z, width, depth, color) {
  m.box(x, -1.6, z, width, 4.1, depth, color)
  if (m.detail) m.box(x, .35, z, width + .3, .31, depth + .3, brass)
}

// The road passes through the centre. Put both uprights outside
// the shoulders, with continuous axle clearance across the opening.
function arch(m, x, height, color, stripe) {
  m.box(x, height, 0, 22.8, 1, 1.24, color)
  for (const side of sides) {
    const u = x + side * 10.9
    m.box(u, height / 2 - 1, 0, 1, height + 2, 1.06, color)
    if (m.detail) {
      footing(m, u, 0, 2.44, 3.16, shadow)
      m.rod(u, height - 2.3, 0, u - side * 2.9, height, 0, .34, stripe, 4)
      m.box(u, height * .49, -.56, .21, height - .72, .12, stripe)
    }
  }
}

// The hangers turn freely at the rim. The big wheel carries through
// cabins. Each one stays the same size as its boarding lamp cycles.
function cabin(m, x, y, z, color, half, boarding) {
  m.box(x, y - .15, z, half*2+.16, .22, 3.68, color)
  if (!boarding && !m.near) {
    m.panel([x-.16,y+3.94,z],[x+.16,y+3.94,z],[x+.31,y-.09,z],[x-.31,y-.09,z],gold)
    return
  }
  for (const sign of sides)
    m.box(x + sign*half, y + 1.88, z, .16, 3.96, .2, cream)
  m.box(x, y + 3.83, z, half*2+.32, .2, 1.16, color)
  if (boarding) {
    m.box(x, y - .035, z, half*2-.23, .07, 3.45, navy)
    for (const sign of sides)
      m.box(x+sign*half, y + .27, z, .3, .66, 3.64, gold)
    chevron(m,y+.025,z,half,color,x)
    if (m.near) {
      // Backlit entrance. Low sun can put a cabin in the wheel's own
      // shadow just as its floor touches the road.
      const edge = (u,h) => [x+half*u,y+h,z-.61]
      m.panel(edge(-1,3.74),edge(1,3.74),edge(1,3.92),edge(-1,3.92),mint,.96)
      for (const side of sides) {
        const u = x+side*half
        m.panel([u-.14,y,z-1.84],[u+.14,y,z-1.84],
          [u+.14,y+.61,z-1.84],[u-.14,y+.61,z-1.84],mint,.94)
        m.glow(u,y+.39,z-1.94,1.03,color,.62)
        m.glow(u,y+3.85,z-.73,1.14,color,.55)
      }
    }
  }
}

function gondola(m, x, y, z, color) {
  if (m.detail) {
    m.box(x,y-1.5,z,2.48,1.18,2.21,color)
    m.box(x,y-.54,z,2,.94,1.65,blue)
    m.box(x,y-.06,z,2.45,.2,2,cream)
  } else m.box(x,y-1.05,z,2.42,2.1,2.21,color)
}

// Look up the unit ring once. Rotation affects the axle and spokes,
// while the suspended cabins always keep a level floor.
function wheel(m, radius, angle, count, active, half, accent) {
  const cy = radius + (active ? 3.94 + rideSpec.wheelFloor : 3.15)
  const z = active ? 2.14 : .2
  if (active) arch(m, 0, cy, navy, gold)
  else {
    footing(m, 0, 0, 13.6, 6.4, iris)
    for (const side of sides)
      m.rod(5.43 * side, .4, -2, 0, cy, z - 1.5, .65, plum, 4, .36)
  }
  const ring = unitRing(count), shift = (m.seed>>>8)%count
  const spin = Math.sin(angle), tilt = Math.cos(angle)
  const index = (i) => {
    const [c, s] = ring[i]
    return [c * spin + s * tilt, s * spin - c * tilt]
  }
  const edge = (dir, r, dz) => [dir[0] * r, cy + dir[1] * r, z + dz]
  let u = index(0)
  for (let i = 1; i <= count; i++) {
    const v = index(i)
    const x = u[0] * radius, y = cy + u[1] * radius
    const boarding = active && i === 1
    const color = boarding ? accent : iris
    const a = edge(u, radius, -.24), b = edge(v, radius, -.24)
    m.panel(a, b, edge(v, radius - .57, -.24), edge(u, radius - .57, -.24), gold)
    if (m.near)
      m.panel(a, edge(u, radius, .22), edge(v, radius, .22), b, iris)
    if (m.detail || active && m.near) {
      m.rod(0, cy, z, x, y, z, .14, cream, 3)
      m.rod(x, y, z, x, y, z - 2.14, .12, navy, 3)
    } else if (active || m.near || i%2) {
      m.panel([-.15,cy,z],[.15,cy,z],[x+.12,y,z-2.14],[x-.12,y,z-2.14],cream)
    }
    if (active) cabin(m,x,y-3.94,z-2.14,color,half,boarding)
    else gondola(m,x,y,z-2.14,gondolas[(i-1+shift)%count])
    u = v
  }
  m.rod(0, cy, z - 2.9, 0, cy, z + 1, 1.55, red, m.near ? 8 : 4)
  if (m.detail) {
    m.rod(0,cy,z-3.24,0,cy,z-2.8,.96,gold,active ? 4 : 6)
    m.glow(0,cy,z-3.45,2.1,peach)
  }
}

// A continuous figure eight. The flyover crossing and the low run have
// different heights even where their footprints coincide.
function railPath(theta) {
  const s = Math.sin(theta), c = Math.cos(theta)
  const u = c*c - s*s
  const dx = 14 * u, dz = -17 * s, length = Math.hypot(dx, dz)
  return { x:14*s*c, y:8 + 4*s + 4.6*s*c, z:17*c,
    yaw:Math.atan2(dx,dz), pitch:-Math.atan2(4*c + 4.6*u, length),
    across:dz / length, back:-dx / length }
}

function coaster(m, phase) {
  const point = (p, u, h) => [p.x + p.across*u, p.y + h, p.z + p.back*u]
  const n = m.detail ? 32 : 16
  let a = railPath(0)
  for (let i = 1; i <= n; i++) {
    const b = railPath(i * tau / n)
    m.panel(point(a,-1.36,0), point(a,1.36,0), point(b,1.36,0), point(b,-1.36,0), navy)
    for (const side of sides) {
      const edge = 1.36 * side
      m.panel(point(a,edge,.24), point(b,edge,.24), point(b,edge,-.46), point(a,edge,-.46),
        side === 1 ? gold : red)
      if (m.detail) m.panel(point(a,edge,.25), point(a,.99*side,.25),
        point(b,.99*side,.25), point(b,edge,.25), cream)
    }
    // One truss crosses above the lower track. No pier through it.
    if (i === n/4) {
      if (m.detail) {
        m.box(0,b.y-.38,0,9.55,.59,.73,red)
        for (const side of sides) m.box(4.41*side,4.31,0,.63,14.6,.7,plum)
      }
    } else if (i % (n / 4) === 0 || m.detail && i % 4 === 0) {
      m.box(b.x, b.y * .5 - 1.4, b.z, .67, b.y + 2.72, .75, plum)
      if (m.detail) m.box(b.x, b.y - .32, b.z, 2.92, .38, .71, red, b.yaw)
    }
    a = b
  }
  // Cars follow the tangent of the same path, including the dive.
  for (let i = 0; i < 3; i++) {
    const p = railPath(phase - i * .193)
    m.box(p.x, p.y + .66, p.z, 1.91, 1.12, 1.89, i === 0 ? red : gold, p.yaw, p.pitch)
    if (m.detail)
      m.box(p.x, p.y + 1.38, p.z, 1.59, .49, 1.1, teal, p.yaw, p.pitch)
  }
}

function carousel(m, phase) {
  const y = 12
  m.rod(0,-2,0,0,y,0,1.24,plum,6,.68)
  m.rod(0,-1,0,0,.79,0,6.4,iris,m.detail ? 12 : 6)
  if (m.detail) {
    m.rod(0,y,0,0,y+2.45,0,.51,gold,6,.03)
    m.rod(0,y-3.42,0,0,y-2.49,0,6.38,red,12)
  }
  const ring = unitRing(12), altitude = 3.08 + Math.sin(phase) * .29
  const c = Math.cos(phase), s = Math.sin(phase)
  let a = [c,s]
  for (let i = 1; i <= 12; i++) {
    const [u,v] = ring[i]
    const b = [u*c-v*s,u*s+v*c]
    const point = (q, radius, height) => [radius*q[0], height, radius*q[1]]
    const color = i % 2 ? cream : red
    m.panel(point(a,.39,y),point(b,.39,y),point(b,6.6,y-2.86),point(a,6.6,y-2.86),color)
    if (i % 2 === 0) {
      const x = b[0] * 8.95, z = b[1] * 8.95
      const top = point(b,5.78,y-2.62)
      if (m.detail) {
        for (const side of sides)
          m.rod(...top, x + side*b[0]*.68,altitude,z + side*b[1]*.68,.064,light,3)
        m.box(x,altitude+.44,z,1.64,1.38,.29,red,-phase-i*tau/12)
      } else m.panel(top,point(b,5.53,y-2.62),[x-.18,altitude,z],[x+.18,altitude,z],gold)
      m.box(x,altitude,z,1.89,.63,1.64,gondolas[i/2-1],-phase-i*tau/12)
    }
    a = b
  }
}

// Silver clock fronts and brass turntables use one toothed profile.
// A standing gear has its axle on Z, a turntable on Y. The root of a
// tooth on one wheel always meets the crown on the other.
function gear(m, x, y, r, angle, teeth, color, floor = false) {
  const n = 3 * teeth, ring = unitRing(n)
  const root = r-.58, crown = r+.51
  const panel = floor ? m.draw.quad : m.panel
  const bore = r * (m.near || floor ? .55 : .12)
  const c = Math.cos(angle), s = Math.sin(angle)
  const thickness = floor ? .23 : r * .115
  const vertex = (i, size, h) => {
    const [u,v] = ring[i]
    const a = size * (u*c - v*s), b = size * (u*s + v*c)
    return floor ? m.world.at(m.d+a,b,y+h) : [x+a,y+b,-h]
  }
  let edge = vertex(0,root,thickness), inner = vertex(0,bore,thickness)
  let outer = vertex(0,root,-thickness)
  for (let i = 1; i <= n; i++) {
    const radius = i%3 ? crown : root
    const next = vertex(i, radius, thickness)
    const hole = vertex(i, bore, thickness)
    panel(inner,edge,next,hole,i%3 === 2 ? gold : color)
    if (m.detail || floor) {
      const back = vertex(i, radius, -thickness)
      panel(outer,back,next,edge,bronze)
      if (m.detail)
        panel(inner,hole,vertex(i,bore,-thickness),vertex(i-1,bore,-thickness),brass)
      outer = back
    }
    inner = hole
    edge = next
  }
  for (let i = 0; i < n && (m.near || floor); i += n/4) {
    if (m.detail && !floor) {
      m.rod(...vertex(i,r*.56,0),...vertex(i,r*.06,0),r*.105,color,3)
    } else {
      const h = floor ? thickness : 0, prev = i ? i-1 : n-1
      panel(vertex(prev,r*.56,h),vertex(i+1,r*.56,h),
        vertex(i+1,r*.16,h),vertex(prev,r*.16,h),color)
    }
  }
  if (floor) m.rod(x,y-.25,0,x,y+.26,0,r*.21,navy,m.near?8:6)
  else {
    m.rod(x,y,2.28,x,y,-thickness-.42,r*.22,color,m.detail?6:3)
    if (m.detail) m.rod(x,y,-thickness-.36,x,y,-thickness-.63,r*.136,light,4)
  }
}

function movement(m, phase) {
  if (m.near) footing(m,0,2,18,5.9,shadow)
  // Align the ratios with the pitch radii. Counter-rotation keeps the
  // tooth meeting point stationary regardless of animation time.
  const tilt = Math.atan2(6,8)
  gear(m,-4,7.6,6,phase+tilt,12,brass)
  gear(m,4,13.6,4,tilt-phase*1.5+tau/16,8,verdigris)
  for (const side of sides) {
    const height = 10.6 + side * 3
    m.box(4*side,height*.5-1,2.33,1.38,height+2.85,1.2,blue)
    if (m.detail) {
      m.box(4*side,height,2.23,2.17,2.17,1.66,brass)
      m.rod(side*7, .28, 2.6, side*4, height, 2.6, .44, shadow, 4)
    }
  }
}

function dial(m, x, y, z, radius, time) {
  const n = m.detail ? 16 : 8
  m.rod(x,y,z+1,x,y,z,radius,gold,n)
  m.rod(x,y,z+.01,x,y,z-.16,radius*.9,shadow,n)
  if (m.detail) {
    const marks = unitRing(12)
    for (let i = 0; i < 12; i++) {
      const [u,v] = marks[i]
      m.panel([x+u*radius*.85-.12*v,y+v*radius*.85+.12*u,z-.17],
        [x+u*radius*.85+.12*v,y+v*radius*.85-.12*u,z-.17],
        [x+u*radius*.68+.06*v,y+v*radius*.68-.06*u,z-.17],
        [x+u*radius*.68-.06*v,y+v*radius*.68+.06*u,z-.17], i%3 ? cream : teal)
    }
  }
  for (const short of [false,true]) {
    const angle = short ? time/12 : time
    const r = (short ? .43 : .79)*radius
    const k = z - (short ? .27 : .46)
    m.rod(x,y,k,x+r*Math.sin(angle),y+r*Math.cos(angle),k,short ? .21 : .13,short ? red : light,4,.055)
  }
  if (m.detail) m.rod(x,y,z-.2,x,y,z-.75,.42,gold,8)
}

function regulator(m, t) {
  m.box(0,7.79,0,12,20,4,verdigris)
  dial(m,0,12.8,-2.16,5.4,t)
  const angle = .61*Math.sin(t*1.27)
  const x = 5.2*Math.sin(angle), y = 7.5 - 5.2*Math.cos(angle)
  m.rod(0,7.5,-2.33,x,y,-2.33,.14,gold,4)
  m.rod(x,y,-2.37,x,y,-2.76,1.02,brass,6)
  if (m.detail) {
    footing(m,0,0,14.5,6.7,bronze)
    for (const side of sides) {
      m.rod(side*5.58,.4,-2.23,side*5.58,18.3,-2.23,.52,brass,6)
      m.rod(side*5.58,18,-2.23,side*5.58,20.1,-2.23,.77,gold,6,.055)
      m.box(side*5.58,12,0,1.96,.49,5.4,light)
    }
    m.box(0,4.21,-2,8.2,6.49,.21,shadow)
    m.rod(x,y,-2.71,x,y,-2.9,.69,light,8)
  }
}

// The crank pin slides in a yoke, so a crosshead follows each piston
// exactly as the crank turns. The two throws are a quarter turn apart.
function engine(m, phase) {
  footing(m, 0, 0, 17.7, 8.2, bronze)
  for (const side of sides) {
    const a = phase + side*tau/8, x = side*4.21, y = 6 + 2.45*Math.sin(a)
    const pin = x + 2.45*Math.cos(a)
    m.rod(x,6,.23,x,6,-.54,3.49,verdigris,6)
    m.box(x,7.6,1.28,1.76,15,2.2,shadow)
    m.rod(x,y,-.91,x,13.84,-.91,.87,gold,4)
    m.box(x,14.21,-.91,5.12,5.83,4.8,blue)
    m.box(x,y,-1,6.11,.6,.55,brass)
    if (m.detail) {
      m.rod(x,6,-.68,pin,y,-.68,.46,bronze,6)
      m.rod(pin,y,-.48,pin,y,-1.57,.58,gold,6)
      for (const h of [11.49,15.99,17.12])
        m.box(x,h,-.91,5.53,.52,5.36,h===15.99 ? mint : brass)
      m.rod(x,17.11,-1,x,19,-1,.74,brass,6)
      m.box(x,y,-1.32,5.29,.09,.09,light)
    }
  }
}

export function clock(m) {
  const phase = m.t/hz + (m.seed>>>8)*tau/2**24
  switch (m.i%3) {
    case 0: movement(m,phase*.46); break
    case 1: regulator(m,phase); break
    case 2: engine(m,phase*1.93); break
  }
}

export function park(m) {
  const phase = m.t/hz + (m.seed>>>8)*tau/2**24
  switch (m.i%3) {
    case 0: wheel(m,7.8,phase*.29,8,false); break
    case 1: coaster(m,phase*.98); break
    case 2: carousel(m,phase*.64); break
  }
}

// These belts apply force along their full length. Sample the same road
// path as the wheels at both sides of each sleeper, including on grades.
function belt(m, s, angle, half, color) {
  const length = 2*s.span, grade = Math.tan(angle)
  const at = (z,u,h) => m.world.at(s.d+z,m.x+grade*z+u,h)
  const strip = (a,b,left,right,y,h,paint) =>
    m.draw.quad(at(a,left,y),at(a,right,h),at(b,right,h),at(b,left,y),paint)
  const n = m.near ? 10 : 5, step = length/n
  for (let i = 0; i < n; i++) {
    const a = i*step-s.span, b = a+step
    strip(a,b,-half,half,.073,.073,shadow)
    for (const side of sides) {
      const u = half * side, v = u - side * .31
      strip(a,b,u,v,.21,.21,i%2 ? gold : color)
      strip(a,b,u,u,-.08,.21,bronze)
      if (m.detail) strip(a,b,v,v,.21,.06,brass)
    }
    if (m.detail) strip(a,a+.23,-half+.3,half-.3,.11,.11,blue)
  }
  const nArrows = m.near ? 6 : 3
  const spacing = (length-2.32)/nArrows
  for (let i = 0; i < nArrows; i++) {
    const z = mod(m.t*14/hz + i*spacing,length-2.32) - s.span + 1.13
    for (const side of sides) {
      const u = side * (half-.69)
      m.draw.quad(at(z,0,.152),at(z-1,u,.152),at(z-.33,u,.152),at(z+.67,0,.152),color)
    }
  }
}

// A gravity shuttle sweeps above the launch rails. The parabolic
// trough keeps its lowest point above the highest legal jump.
function shuttle(m, s, pose, half, color) {
  belt(m,s,pose.angle,half,color)
  m.place(s.d,0)
  const track = x => 8.7+.038*x*x
  for (const side of sides) {
    const x = side*11.8
    m.box(x,5.42,0,1.42,17.14,2.96,plum)
    m.box(x,13.73,0,2.36,1.02,3.83,gold)
    m.rod(x,14.19,0,x,18.85,0,2.16,red,6,.06)
    if (m.near) {
      m.box(x,6.33,-1.58,.69,14.12,.24,cream)
      for (let i=0; i<3; i++) {
        const h = 3.45+i*3.9
        m.box(x,h,-1.76,1.09,1.09,.21,red,0,0,tau/8)
        m.glow(x,h,-1.93,1.02,light,.27+.26*Math.sin(m.t*.09-i))
      }
    }
  }
  for (let i=0; i<12; i++) {
    const a = 2*i-12, b = a+2, y = track(a), h = track(b)
    const paint = i%2 ? cream : red
    m.panel([a,y,-1.4],[b,h,-1.4],[b,h,1.4],[a,y,1.4],navy)
    m.panel([a,y,-1.4],[b,h,-1.4],[b,h-.96,-1.4],[a,y-.96,-1.4],paint)
    if (m.detail) {
      for (const z of [-1.32,1.32]) m.rod(a,y,z,b,h,z,.15,gold,4)
    }
    if (m.near) m.glow(a+1,(y+h)/2-.38,-1.57,.63,light,.39)
  }
  for (const side of sides) {
    const x = 8.65*Math.sin(m.t*1.26/hz+s.phase)+side*1.08
    const y = track(x), lean = Math.atan(.076*x)
    m.box(x,y+.62,0,1.97,1.19,2.46,side < 0 ? teal : peach,0,0,lean)
    if (m.near) {
      m.box(x,y+1.48,0,1.36,.76,1.87,navy,0,0,lean)
      m.box(x,y+1.87,0,1.7,.2,2.28,gold,0,0,lean)
    }
  }
}

function relay(m, pose, half, color) {
  const height = 9.6
  arch(m,-m.x,height,navy,brass)
  m.box(0,height-.63,0,3.66,.83,1.67,color)
  for (const side of sides) {
    const x = side*1.35
    m.rod(x,height-.84,0,side*half,pose.y+3.86,0,.09,light,4)
    if (m.detail) {
      m.rod(x,height-.23,-.92,x,height-.23,.92,.52,gold,8)
      m.rod(x,height-.23,-1.2,x,height-.23,-.9,.22,navy,6)
    }
  }
  cabin(m,0,pose.y,0,color,half,true)
}

// Transfer the load to the two roadside turrets. Only the central
// portal folds down. The untouched side of the road remains passable.
function mansion(m, pose, half, activated) {
  const t = pose.progress
  const signal = m.role === 'danger' ? red : t ? peach : activated ? light : mint
  const arc = t > 0 && t < 1 ? Math.sin(t*Math.PI) : 0
  const roof = .22*Math.sin(m.t*.047)*arc
  const height = 11.45, cx = -m.x
  m.box(cx,height,0,22,4,4,iris)
  m.box(cx,height+2.64-1.26*t,0,21.8,1.39,4.8,navy,0,0,.052*t+roof*.19)
  for (const side of sides) {
    const tower = cx + side*12
    // The first shock caves in one tower before the other. The
    // remaining masonry settles on the same foundations as the gate.
    const cave = smooth(1.26*t-(side+1)*.13)
    const rim = 15.3-(1.94+.66*side)*cave
    const peak = tower+side*(.66+3.67*cave)+roof
    const tip = rim+7.7-2.22*cave
    m.box(tower,(rim-2.7)*.5,0,4.94,rim+2.7,5.56,plum)
    m.rod(tower,rim-.15,0,peak,tip,0,4.29,navy,m.detail?8:5,.14)
    if (m.detail) {
      m.box(tower,rim-.3,0,5.65,.66,6.45,brass)
      m.ball(peak,tip,0,.5,.77,.5,gold,6)
      for (let k = 0; k < 3; k++) {
        const h = (4.42+k*3.28)*rim/15.3
        const lit = colorMix(k%2 ? peach : gold,k===2 ? red : iris,cave)
        m.box(tower,h,-2.84,1.43,2.32,.24,navy)
        m.box(tower,h,-3,1.07,1.94,.16,lit)
        m.box(tower,h,-3.11,.13,1.94,.085,iris)
        m.glow(tower,h,-3.19,1.17,lit,.26*(1-cave*.72))
      }
      m.box(cx+side*6.69,height,-2.13,2.46,1.51,.32,gold,0,0,-side*.16)
    }
    // The jambs break out from their footings. Each half of the
    // pitched roof then lands on its own side of the same contact.
    const lean = -side*(1.52*t+roof)
    const foot = side*half
    m.rod(foot,-.36,0,foot,.59,0,.42,brass,4)
    const lane = (z,u) => m.world.at(m.d+z,m.x+side*(half-u),.106)
    for (const z of [-9,-5])
      m.draw.quad(lane(z,0),lane(z,.24),lane(z+4,.24),lane(z+4,0),signal)
    const dx = 1.85*Math.sin(lean), dy = 1.85*Math.cos(lean)
    const beam = .38+dy*4
    for (const k of sides) {
      const u = (2+k)
      m.box(foot+dx,.38+u*dy,k*.27,.51,3.7,.78,bronze,0,0,k*lean)
      if (m.near) m.box(foot+dx,.38+u*dy,k*.27-.43,.19,3.3,.1,signal,0,0,k*lean)
    }
    const a = side * (1-t) * .51 + roof
    const h = beam+.1 + 1.37*Math.abs(Math.sin(a))
    m.box(side*(half*.56*(1-t)+.38*t),h+.22*t*side,-.09,half*1.46,.57,2.23,
      iris,.36*t*side,-.085*t,-a)
    if (m.near) {
      m.glow(foot,1.14,-.92,.9,signal,.45)
      for (let i = 0; i < 3; i++) {
        const q = smooth((t-.07*i)*1.25)
        const drop = 1-q*q
        const x = side*(.46+i*.49+.36*Math.sin(q*Math.PI))
        m.box(x,.45+(beam+.56-i*.28)*drop,-.74-.51*i*q,.43,.92,.65,
          i === 2 ? signal : brass,.57*q,0,side*q*4.18)
      }
    }
  }
  // A cold, lit face in the dormer looms over the shortcut.
  const h = 13.3-.88*t+roof
  m.box(cx,h,-1.88,5.67,4.43,3.31,iris)
  for (const side of sides) {
    m.box(cx+side*1.61,h+2.55,-1.94,4.19,.64,3.93,navy,0,0,-side*.51)
    const u = cx+side*1.07
    m.box(u,h,-3.67,1.39,.59,.43,signal,0,0,side*.34)
    if (m.near) m.glow(u,h,-4,.93,signal,.6)
    if (m.detail) m.rod(u,h+.19,-3.96,u,h-.13,-3.96,.17,navy,4)
  }
  if (m.near && arc) {
    for (let i = 0; i < 6; i++) {
      const a = i*2.399
      m.box(Math.cos(a)*1.96,.24+arc*(2.25+i*.69),Math.sin(a)*(1+2*t),
        .39*arc,.57*arc,.86*arc,i%2 ? gold : bronze,a+t*7,a,t*6)
    }
  }
}

function accent(m, pose, state) {
  const flash = state ? smooth(1-(m.t-state)/hz) : 0
  return colorMix(teal,light,Math.max(flash,.84*pose.charged))
}

export function parkAction(m, s, state) {
  const pose = ridePose(m.w,s), half = s.radius*roadHalfWidth
  const color = accent(m,pose,state)
  if (s.kind !== 'coaster') contact(m,half+.59,2.42,pose.y)
  switch (s.kind) {
    case 'coaster': shuttle(m,s,pose,half,color); break
    case 'wheel': wheel(m.place(s.d,0),rideSpec.wheelRadius,pose.angle,rideSpec.cabins,true,half,color); break
    case 'relay': relay(m,pose,half,color); break
    case 'haunt': mansion(m,pose,half,state); break
  }
}

function pendulum(m, pose) {
  contact(m,2.16,1.98,pose.y)
  const pivot = rideSpec.pivot, x = -m.x
  const color = m.role === 'danger' ? red : pose.charged ? mint : gold
  arch(m,x,pivot,shadow,brass)
  m.rod(x,pivot,.01,0,pose.y,0,.26,brass,m.detail?8:4)
  m.rod(x,pivot,-1.27,x,pivot,.83,1.27,bronze,m.near?10:5)
  m.ball(0,pose.y,0,1.24,1.24,1.24,color,m.near?10:6)
  if (m.near) {
    m.rod(0,pose.y,.91,0,pose.y,-.91,.98,brass,10)
    m.rod(0,pose.y,-.87,0,pose.y,-1.14,.76,shadow,10)
    m.rod(0,pose.y,-1.14,0,pose.y,-1.27,.54,color,10)
    m.glow(0,pose.y,-1.29,1.17,color,.55)
    m.rod(x,pivot,-1.1,x,pivot,-1.43,.77,gold,8)
    if (m.detail) {
      m.rod(x,pivot,-1.54,x,pivot,-1.41,.54,blue,8)
      m.box(x,pivot,-1.57,.27,1,.13,light,0,0,pose.angle)
    }
  }
}

function chevron(m, y, z, half, color, cx = 0) {
  for (const side of sides) {
    const x = cx+side*half*.7
    m.panel([cx,y,z+.77],[x,y,z-.25],[x,y,z-.89],[cx,y,z+.09],color)
  }
}

function motor(m, pose, half, color, piston) {
  const lift = pose.y, top = lift+rideSpec.platformTop
  const n = m.detail ? 12 : 6
  m.rod(0,-.61,0,0,.14,0,half+.26,shadow,n)
  if (piston) {
    m.rod(0,-.12,0,0,lift+.29,0,half*.71,brass,n)
    m.rod(0,lift+.08,0,0,lift+.33,0,half*.86,verdigris,n)
  } else {
    // A continuous helical ribbon unwinds between the moving platform
    // and its base. The stroke uses the physical cam phase.
    const rim = unitRing(n)
    const point = i => {
      const [x,z] = rim[i%n]
      return [x*half*.69,.09+(lift+.09)*i/(2*n),z*half*.69]
    }
    let a = point(0)
    for (let i = 1; i <= 2*n; i++) {
      const b = point(i)
      if (m.detail) m.rod(...a,...b,.117,gold,4)
      else m.panel(a,b,[b[0],b[1]+.13,b[2]],[a[0],a[1]+.13,a[2]],gold)
      a = b
    }
  }
  m.rod(0,top-.29,0,0,top-.08,0,half,brass,n)
  m.rod(0,top-.08,0,0,top,0,half*.93,shadow,n)
  chevron(m,top+.02,.07,half,color)
  // The foot follows the tarmac. At the lip, the ramp meets the
  // launch disc exactly at the height used to integrate the jump.
  const z = -half*.34, edge = half*.78
  const foot = (u,h) => m.world.at(m.d-5.73,m.x+u,h)[1]-m.world.at(m.d,m.x,0)[1]
  const left = foot(-edge,.21), right = foot(edge,.21)
  m.panel([-edge,left,-5.73],[edge,right,-5.73],[edge,top,z],[-edge,top,z],blue)
  for (const side of sides) {
    const x = side*edge, y = side > 0 ? right : left
    m.panel([x,y,-5.73],[x,top,z],[x,top-.22,z],[x,y-.22,-5.73],brass)
    const u = x-side*.23
    m.panel([x,y+.02,-5.73],[u,y+.02,-5.73],[u,top+.02,z],[x,top+.02,z],color)
  }
  if (m.near) {
    for (const side of sides) {
      m.rod(side*half,-.42,0,side*half,lift+.29,0,.23,bronze,6)
      m.rod(side*half,lift+.29,0,side*half,lift+.51,0,.21,color,6)
      m.glow(side*half,lift+.51,0,.6,color,.43)
    }
  }
}

function turntable(m, s, pose, half, color) {
  const x = m.x
  m.place(s.d,0)
  gear(m,0,-.11,rideSpec.gearRadius,pose.angle,8,brass,true)
  const at = (u,z) => m.world.at(s.d+z,x+u,.18)
  for (const side of sides) {
    const u = side*half*.76
    m.draw.quad(at(0,.9),at(u,-.16),at(u,-.88),at(0,.18),color)
    const wall = side*13.31
    m.box(wall,3.38,2.34,1.72,12.52,1.74,shadow)
    gear(m,wall,8.84,5.11,.46*pose.angle*side,8,side === s.side ? color : brass)
    if (m.near) {
      footing(m,wall,1.8,4.71,5.62,bronze)
      m.box(wall,8.37,2.24,3.74,4.2,1.83,verdigris)
      m.rod(side*9.74,.12,2.62,wall,7.31,2.62,.32,gold,4)
      m.rod(side*14.88,.12,2.62,wall,7.31,2.62,.32,gold,4)
      m.glow(wall,8.84,-1.31,1.6,light,.38)
    }
    // Bright studs delineate the powered part of the rotating disc.
    if (m.near) {
      for (let i=-1; i<=1; i++) {
        const z = 1.25*i
        m.draw.quad(at(u,z-.37),at(u,z+.37),at(u*.78,z+.37),at(u*.78,z-.37),color)
      }
    }
  }
}

export function clockAction(m, s, state) {
  const pose = ridePose(m.w,s), half = s.radius*roadHalfWidth
  const color = accent(m,pose,state)
  switch (s.kind) {
    case 'gear': turntable(m,s,pose,half,color); break
    case 'pendulum': pendulum(m,pose); break
    case 'spring': motor(m,pose,half,color,false); break
    case 'piston':
      belt(m,s,0,half,color)
      motor(m,pose,half,color,true)
      break
  }
}
