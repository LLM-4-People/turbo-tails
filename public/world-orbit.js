import { paint, trim } from './vehicle.js'
import { forwardSpeed, roadHalfWidth } from './chassis.js'
import { powerScale } from './roster.js'
import { projectionPool, unitRing, vectorAt } from './mesh.js'
import { clamp, mod, sides, smooth, tau } from './math.js'
import { collapse, coreSpeed, polarity, spaceLength, timeFlow } from './play-space.js'

const { cos, sin, PI } = Math
const dark = 0x192446, porcelain = 0xf8f4df, silver = 0xa8cce9
const ion = 0x70fffc, plasma = 0xa673ff, honey = 0xffac30, flame = 0xfe3548
const brass = 0xcf7335, stone = 0xfac779, shadow = 0x694655

// Immediate faces copy their points. Two alternating cross sections
// serve every sweep on this view without retaining the previous frame.
const scratch = Symbol('orbital profiles')
const profiles = m => projectionPool(m.draw.quad,scratch,() => [])
function point(pool, i, x, y, z) {
  const p = vectorAt(pool,i)
  p[0] = x
  p[1] = y
  p[2] = z
  return p
}

// Concentric rims turn on a common axle, even on a tilted orbit.
function halo(m, x, y, z, radius, width, tint, tilt = 0, roll = 0, alpha = 1) {
  const c = cos(roll), s = sin(roll), rise = cos(tilt), turn = sin(tilt)
  const pool = profiles(m)
  let flip = 0, outer, inner
  for (const [a, b] of unitRing(m.detail ? 24 : 12)) {
    const dx = c * a - s * rise * b, dy = s * a + c * rise * b, dz = b * turn
    const r = radius - width
    const out = point(pool,flip,x+radius*dx,y+radius*dy,z+radius*dz)
    const inside = point(pool,flip+1,x+r*dx,y+r*dy,z+r*dz)
    flip ^= 2
    if (outer) m.panel(inner, outer, out, inside, tint, alpha)
    inner = inside
    outer = out
  }
}

// The far arc carries the livery and lateral line of racers outside the
// normal road view. Leave a clear gap between neighbouring silhouettes.
function farGrid(m, radius, base) {
  const { world, w, p } = m
  let count = 0
  const occupied = []
  for (const driver of w.players) {
    if (driver === p || driver.finish || driver.rescue ||
        (driver.d >= world.start && driver.d <= world.end)) continue
    const angle = .73 * Math.atan((driver.d - m.d) / 175)
    const z = clamp(driver.x, -1, 1) * 2.3
    const a = sin(angle), b = cos(angle)
    if (occupied.some(([u, v]) => Math.abs(u - angle) < .145 && Math.abs(v - z) < 1.6)) continue
    occupied.push([angle, z])
    const pos = (height, x) => [a * (radius - height) + b * x - m.x, b * (radius - height) - a * x + base]
    m.box(...pos(.65,0),z,2.65,.72,1.42,paint[driver.car],0,0,-angle)
    m.ball(...pos(1.31,-.22),z,.56,.59,.57,trim[driver.car],6)
    m.box(...pos(1.41,.13),z,.43,.24,1.03,dark,0,0,-angle)
    for (const side of sides) {
      const [x,y] = pos(.43,side*.86)
      m.rod(x,y,z-.87,x,y,z+.87,.43,dark,6)
    }
    if (driver.boost) m.glow?.(...pos(.68,-1.49),z,.87,ion)
    if (++count === 3) break
  }
}

// A swept rectangular section with shared edges keeps adjacent spans
// flush, including the colour boundary at the top of the magnet.
function vault(m, x, y, r, width, halfDepth, segments, road) {
  const p = profiles(m)
  for (let j = 0; j <= segments; j++) {
    const a = PI * j / segments
    const u = cos(a), v = sin(a)
    const at = j % 2 * 6, last = 6 - at
    const corner = (i, dr, z) => point(p,at+i,(r+dr)*u+x,y+(r+dr)*v,z)
    corner(0,0,-halfDepth)
    corner(1,width,-halfDepth)
    corner(2,width,halfDepth)
    corner(3,0,halfDepth)
    if (j) {
      const tint = road ? j % 3 ? porcelain : plasma : flux(segments/2-j+.5)
      for (let i = 0; i < 4; i++) {
        const k = (i + 1) % 4
        m.panel(p[last+i],p[at+i],p[at+k],p[last+k],road && i%2 ? dark : tint)
      }
    }
    if (m.near) {
      const z = -halfDepth-.022
      const start = road ? 0 : width - .41
      corner(4,start,z)
      corner(5,start+.24,z)
      if (j) m.panel(p[last+4],p[at+4],p[at+5],p[last+5],road ? ion : porcelain)
    }
  }
}

function horizon(m) {
  const r = Math.abs(m.x), base = -Math.max(2, m.y + 1)
  vault(m,-m.x,base,r,1.26,3.6,m.near ? 18 : 8,true)
  const facing = m.world.cos < 0 ? -1 : 1
  if (m.near && facing * (m.d - m.p.d) >= -9) farGrid(m,r,base)
  for (const s of sides) m.box(s * r - m.x, base + 1, 0, 4.1, 4, 9, dark)
}

function planet(m) {
  const y = 10 + .55 * sin(m.t * .025 + m.i)
  const roll = m.side * .31
  const phase = m.t * .014 + m.i - 2.1
  m.rod(0,-2,0, 0,2,0, 5.1, dark, 8, 4.2)
  m.ball(0,y,0, 5.9,5.5,5.9, m.i % 2 ? 0x7e62e2 : 0xff9159, m.detail ? 18 : 8)
  halo(m,0,y,0,10.5,1.7,honey,1.23,roll,.96)
  if (!m.detail) return
  halo(m,0,y,0,8.5,.52,porcelain,1.23,roll)
  halo(m,0,y,0,11.3,.32,ion,1.23,roll,.93)
  m.rod(0,2,0,0,2.5,0,4.3,ion,12)
  m.rod(0,1.48,0,0,1.88,0,4.48,silver,12)
  m.rod(0,2.5,0,0,3.02,0,3.45,dark,8,3.12)
  // The moon follows the same tilted orbital plane.
  const x = 11.9 * cos(phase), dy = 11.9 * sin(phase) * cos(1.23)
  m.ball(x * cos(roll) - dy * sin(roll), y + dy * cos(roll) + x * sin(roll),
    11.9 * sin(phase) * sin(1.23), 1.04,1.04,1.04,silver,6)
  m.glow?.(0,3.5,0,4,ion,.38)
}

function observatory(m) {
  const scan = .33 * sin(m.t * .016 + m.i)
  m.rod(0,-1,0, 0,8,0, 3.5, dark, 6, 1.4)
  m.rod(0,7.6,0,0,8.4,0,2.3,ion,6)
  // A concave radio dish with its focal receiver supported by three stays.
  const nx = -.56 * m.side + scan * .38, nz = -.48 + scan * .24
  const ny = Math.sqrt(1 - nx * nx - nz * nz)
  const l = Math.hypot(nx,nz), u = -nz / l, v = nx / l
  const hub = [0,8.38,0], focus = [nx*8,8.38+ny*8,nz*8]
  const n = m.detail ? 18 : 8
  let last
  for (let j = 0; j <= n; j++) {
    const [c,s] = unitRing(n)[j]
    const edge = [u*c + ny*v*s, -l*s, v*c - ny*u*s]
    const rim = [nx*3.2 + edge[0]*8.6, 8.38+ny*3.2+edge[1]*8.6, nz*3.2+edge[2]*8.6]
    if (last) {
      m.panel(hub,last,rim,hub,j%3 ? silver : porcelain)
      if (m.detail) m.rod(...last,...rim,.105,plasma,4)
    }
    if (j < n && j % (m.detail ? 6 : 4) === 0) m.rod(...rim,...focus,.14,porcelain,4)
    last = rim
  }
  m.ball(...focus,.74,.74,.74,honey,4)
  if (m.near) m.glow?.(...focus,1.68,honey,.34)
}

export function orbit(m) {
  if (m.i % 3 === 0) horizon(m)
  else if (m.i % 3 === 1) planet(m)
  else observatory(m)
}

// Masonry falls in staggered layers. Reversing the shared phase puts
// each displaced block back into its own socket, including the lintel.
function colonnade(m, fracture, span, height, depth) {
  const h = height / 4
  for (const side of sides) {
    const width = height * .19
    for (let i = 0; i < 4; i++) {
      const f = smooth(1.44 * fracture - (3 - i) * .14)
      const t = i * .71 + side
      const x = side * (span + f * width * (.67 * cos(t) - .93))
      const y = h * (.5 + i * (1 - .79 * f))
      const z = f * i * depth * .53 * side
      const footing = i || m.preview || m.role ? 0 : h*.52
      m.box(x,y-footing,z,width,h+2*footing-.042,depth,i % 2 ? stone : brass, f*t*.35,f*.54,f * side * i * .36)
      if (m.detail) {
        if (i === 0) m.box(x,.04,z,width+.4,.76,depth+.43,shadow)
        if (i%2) m.box(x,y,z,width+.26,.38,depth+.31,honey,f*t*.35,f*.54,f*side*i*.36)
      }
    }
  }
  const lift = height * (1 - .83 * fracture)
  m.box(0,lift,0,span*2+height*.34,h*.87,depth+.18,shadow,fracture*.17,fracture*.24)
  if (m.near) m.box(0,lift+.56*h,0,2*span+.28*height,h*.32,depth+.3,stone,fracture*.17,fracture*.24)
}

function clockFace(m, y, angle) {
  m.rod(0,y,-2.51,0,y,1,5.66,shadow,m.detail ? 24 : 8)
  if (m.near) halo(m,0,y,-2.54,5.6,.55,honey)
  if (m.detail) for (let i = 0; i < 12; i++) {
    const a = i * tau / 12
    m.box(4.36*cos(a),y+4.36*sin(a),-2.64,.97,i%3 ? .18 : .48,.27,stone,0,0,a)
  }
  for (const hand of sides) {
    const a = hand === 1 ? angle : angle / 5 + 1.63
    const r = hand === 1 ? 2.17 : 1.34
    m.box(r*cos(a),y+r*sin(a),-2.95-.12*hand,2*r,.36,.21,hand === 1 ? ion : honey,0,0,a)
  }
  if (m.near) {
    m.ball(0,y,-3.18,.48,.48,.4,porcelain,6)
    halo(m,0,y,-2.56,3.41,.11,brass)
  }
}

function hourglass(m, phase) {
  m.rod(0,-2,0,0,1,0,7.6,shadow,6,7)
  m.rod(0,18,0,0,20,0,7.3,brass,6,6)
  for (const side of sides) {
    const x = side * 6.3
    m.box(x,9,0,1.2,18,1.7,stone)
    const level = .5 + .5 * side * sin(phase)
    const rim = 9.5 + 8.52 * side
    const height = 8.5 * Math.cbrt(level + .0001)
    m.rod(0,9.5,0,0,9.5+height*side,0,.24,honey,m.detail ? 12 : 6,.24+height*.57)
    if (!m.near) continue
    m.rod(0,rim,0,0,rim+.6*side,0,5.8,brass,10)
    const ring = unitRing(m.detail ? 16 : 8)
    const at = ([x,z], r, y) => [r*x,y,r*z]
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i-1], b = ring[i]
      m.panel(at(a,5.42,rim),at(b,5.42,rim),at(b,.32,9.5),at(a,.32,9.5),silver,.2)
    }
  }
  if (m.near) m.glow?.(0,9.5,0,2.2,porcelain)
}

// The calendar turns on three different axes. Planets trace the
// engraved tracks while the post and central pivot stay stationary.
function armillary(m, phase) {
  const y = 10.6
  m.rod(0,-1.6,0,0,1.84,0,5.3,shadow,6,4.54)
  m.rod(0,1.84,0,0,y,0,1.74,brass,6,.73)
  m.ball(0,y,0,2.22,2.22,2.22,honey,m.detail ? 10 : 6)
  for (let j = 0; j < 3; j++) {
    const tilt = sin(phase+j)*1.37
    const roll = j * tau/3 + phase*.45
    const r = 8.66 - j*1.85
    halo(m,0,y,0,r,.51,j === 1 ? brass : stone,tilt,roll)
    if (!m.near) continue
    const a = phase*(j+1)
    const u = (r-.25)*cos(a), v = (r-.25)*sin(a)
    m.ball(u*cos(roll)-v*sin(roll)*cos(tilt),y+u*sin(roll)+v*cos(roll)*cos(tilt),
      v*sin(tilt),.83,.83,.83,j === 1 ? plasma : ion,6)
  }
  if (m.detail) for (const side of sides) {
    m.rod(0,y+side*1.72,0,0,y+side*10,0,.41,stone,6,.17)
    m.ball(0,y+side*9.32,0,.76,.76,.76,brass,6)
  }
  if (m.near) m.glow?.(0,y,0,4.8,honey,.48)
}

export function time(m) {
  const phase = m.t * .018 + m.i - 1.15
  if (m.i % 3 === 1) return hourglass(m,phase)
  if (m.i % 3 === 2) return armillary(m,phase)
  const fracture = smooth(.32 + .73 * sin(phase))
  colonnade(m,fracture,6.42,12,3.36)
  clockFace(m,16.3 - fracture*7.8,5.7*sin(phase))
}

const north = 0xff415d, south = 0x20cce4
export const flux = sign => sign > 0 ? north : south

function chargeSign(m, x, y, z, size, sign) {
  const mark = (width, height, depth) => {
    m.box(x,y,z,width,height,size*depth,porcelain)
    const l = x-width*.5, r = x+width*.5, a = y-height*.5, b = y+height*.5
    const face = z - size*(depth*.5+.005)
    m.panel([l,a,face],[r,a,face],[r,b,face],[l,b,face],porcelain,.98)
  }
  mark(size,size*.21,.08)
  if (sign > 0) mark(size*.21,size,.09)
}

// The forks, collars and electric arc bob together above a grounded core.
function horseshoe(m, phase) {
  const lift = 4.2 + .82 * sin(phase)
  m.rod(0,-2,0,0,1,0,7.62,dark,6,6.53)
  if (m.near) m.rod(0,.98,0,0,1.48,0,5.83,ion,8)
  vault(m,0,lift+6,3.35,4.1,2.175,m.detail ? 20 : 8,false)
  for (const s of sides) {
    const x = 5.4*s
    m.box(x,lift+3,0,4.1,6,4.35,flux(s))
    m.box(x,lift-.78,0,4.33,1.7,4.6,silver)
    if (m.near) {
      chargeSign(m,x,lift+2,-2.21,2.58,s)
      m.box(x+1.76*s,lift+3,-2.197,.24,6,.03,porcelain)
      m.box(x,lift+.39,0,4.18,.47,4.41,dark)
      m.box(x,lift-.83,0,4.41,.29,4.64,ion)
    }
  }
  if (!m.near) return
  let prev = [-3.27,lift-.85,0]
  for (let i = 1; i <= 8; i++) {
    const wave = sin(i * PI / 8)
    const next = [-3.27 + i * .8175,lift-.85+wave*sin(3*i+phase*7)*1.2,wave*cos(phase*5+i)]
    m.rod(...prev,...next,.13,ion,4)
    prev = next
  }
  m.glow?.(0,lift-.84,0,3.14,ion,.6)
}

function dynamo(m, phase) {
  m.rod(0,-2,0,0,15,0,3.21,dark,6,1.83)
  for (const side of sides) {
    const y = 9 + side * 6.64
    m.rod(0,y-.62,0,0,y+.62,0,5.86,flux(side),m.detail ? 12 : 6)
  }
  const n = m.detail ? 24 : 10
  let prev
  for (let j = 0; j <= n; j++) {
    const t = j/n, theta = t*tau*2.52 + phase
    const x = 4.64*cos(theta), z = 4.64*sin(theta), h = 3.45+t*10.92
    const next = [[x,h-.64,z],[x,h+.64,z]]
    if (prev) m.panel(prev[0],next[0],next[1],prev[1],honey)
    if (prev && m.near) m.rod(...prev[1],...next[1],.18,porcelain,4)
    prev = next
  }
}

function hoist(m, phase) {
  const sign = m.side, x = sign*7.74
  const y = 10.41 + 3.06*sin(phase)
  m.box(0,-.86,0,20,2.19,8.4,dark)
  m.box(x,8.65,0,2.25,17.4,3.14,flux(sign))
  m.box(2.3*sign,17.87,0,14.2,1.67,3.5,dark)
  m.box(0,(17+y)*.5,0,.45,17.26-y,.45,silver)
  m.rod(0,y-.26,0,0,y+1.32,0,3.71,flux(sign),m.detail ? 12 : 6,2.27)
  fieldLines(m,sign,2.91,y)
  for (let i = 0; i < 3; i++) {
    const t = .5 + .5 * sin(phase*1.25 - i)
    m.box((i-1)*1.87,1.16+t*(y-2.88),0,1.62,1.5,1.74,silver,phase+i,t*.65,t*.51)
  }
  if (!m.near) return
  m.rod(0,y-.78,0,0,y-.26,0,3.58,ion,8)
  m.box(0,y+.45,-3.02,1.71,1.52,1.31,dark)
  m.rod(x,11,0,x*.35,17.77,0,.47,porcelain,6)
  for (let i = 0; i < 6; i++) m.box(x,1.4+i*2.7,-1.64,2.15,.72,.31,dark,0,0,-.31*sign)
  chargeSign(m,0,y+.45,-3.7,1.23,sign)
  m.glow?.(0,y-.75,0,4.4,ion,.46)
}

export function magnetic(m) {
  const phase = .027*m.t + m.i
  if (m.i % 3 === 1) dynamo(m,phase)
  else if (m.i % 3 === 2) hoist(m,phase)
  else horseshoe(m,phase)
}

// Markers follow bank and bends. Sampling the same world.at as the tyre
// contacts keeps jump landings registered even on a steep approach.
function arrows(m, d, x, radius, tint, sign = 1) {
  if (d < m.world.start || d > m.world.end) return
  const at = (u, v) => m.world.at(d + v * sign,x + u,.087)
  for (const s of sides) {
    const u = s * radius
    m.draw.quad(at(0,.47),at(u,-.88),at(u,-1.9),at(0,-.55),tint,-1)
  }
}

function launch(m, radius, tint, state) {
  const pulse = state && m.t - state < 25
  for (let i = 0; i < 3; i++) {
    const hot = pulse || i === Math.floor(mod(m.t / 8,3))
    arrows(m,m.d - 5 + i*2.8,m.x,radius,hot ? porcelain : tint)
  }
  if (!m.near) return
  for (const s of sides) {
    const x = s * radius
    const h = pulse ? .76 : .24
    m.box(x,h*.5,0,.26,h,1.9,dark)
    m.box(x,h,0,.21,.09,1.46,tint)
    m.glow?.(x,h,0,.77,tint)
  }
}

function moon(m, radius) {
  const y = 5.74 + .42*sin(m.t*.031)
  const r = 1.94
  // A raised chase camera can pass straight through the moon. Keep the
  // ground target readable, dissolving its overhead parts as one group.
  const [x,h,z] = m.point(0,0,y,0)
  const reach = Math.max(4*r,m.world.radius ?? 0)
  const opacity = z >= reach ? 1 : smooth((Math.hypot(x,h,Math.max(0,z))-2*r)/(reach-2*r))
  if (opacity <= .004) return
  if (opacity === 1) return satellite(m,radius,y,r)
  // The raster path uses batch coverage while looking straight ahead,
  // even if the camera was raised or zoomed manually.
  const direct = !m.world.orbit || !m.world.sin
  if (m.world.orbit) m.world.groupCoverage = opacity
  if (direct) m.draw.coverage?.(opacity)
  try {
    satellite(m,radius,y,r)
  } finally {
    if (m.world.orbit) m.world.groupCoverage = undefined
    if (direct) m.draw.coverage?.(1)
  }
}

function satellite(m, radius, y, r) {
  m.ball(0,y,0,r,r,r,silver,m.detail ? 12 : 8)
  halo(m,0,y,0,2.75,.19,plasma,1.22,.35,.96)
  const ring = unitRing(m.near ? 12 : 6)
  const at = ([x,z], r, h) => [r*x,h,r*z]
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i-1], b = ring[i]
    m.panel(at(a,.52,y-1.78),at(b,.52,y-1.78),at(b,radius,.13),at(a,radius,.13),ion,.12)
  }
  if (m.near) {
    for (let i = 0; i < 5; i++) {
      const a = i * 2.41 + m.t*.012, tilt = i * .43 - .82
      const x = cos(a)*cos(tilt), z = sin(a)*cos(tilt), h = sin(tilt)
      const rim = i%2 ? .35 : .57
      m.rod(x*1.77,y+h*1.77,z*1.77,x*r,y+h*r,z*r,rim,0x7096c8,8,rim*.87)
    }
    m.glow?.(0,y-1.93,0,1.77,ion)
  }
}

// Two open polar caps leave a clear bore through the planet. Bands
// rotate around the flight path, and fade at the lower road crossing.
function shell(m, r, y, phase) {
  const count = m.near ? 20 : 10
  const c = cos(phase), s = sin(phase)
  const ring = unitRing(count)
  const points = profiles(m)
  const radius2 = 3.88**2 + r*r
  let row = count+1
  for (let i = -2; i <= 2; i++) {
    const z = i * 1.94
    const radius = Math.sqrt(radius2-z*z)
    const next = count+1-row
    for (let j = 0; j <= count; j++) {
      const [u,v] = ring[j]
      const b = point(points,next+j,radius*(c*u-s*v),y+radius*(c*v+s*u),z)
      if (i === -2 || !j) continue
      const a = points[next+j-1], d = points[row+j-1], e = points[row+j]
      const low = Math.min(a[1],b[1],d[1],e[1])
      const alpha = smooth((low+.6)/2.4)
      if (!alpha) continue
      const color = j%5 === 0 ? plasma : i < 0 ? 0x7266d5 : 0x4451bc
      m.panel(d,a,b,e,color,.59*alpha)
    }
    row = next
  }
  halo(m,0,y,0,7.78,.67,honey,1.21,-.27,.62)
  if (m.near) halo(m,0,y,0,6.86,.18,porcelain,1.21,-.27,.58)
}

function passage(m, site) {
  const { d, x } = m
  const length = spaceLength(site)
  const center = d + .5*length
  arrows(m,d+length,x,site.radius*roadHalfWidth,ion)
  if (center < m.world.start || center > m.world.end) return
  // A transparent aperture at the jump apex. Drivers who skirt the
  // launcher can cross the light without hitting a solid barrier.
  m.place(center,x)
  const r = 3.45, y = 3.5, phase = m.t*.023
  shell(m,r,y,phase)
  halo(m,0,y,0,r,.27,ion,0,0,.81)
  halo(m,0,y,.34,r+.32,.25,plasma,0,0,.6)
  if (m.near) {
    const ring = unitRing(24)
    const at = ([u,v], z) => [u*r,y+v*r,z]
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i-1], b = ring[i]
      m.panel(at(a,0),at(b,0),at(b,1.94),at(a,1.94),i%3 ? plasma : ion,.23)
    }
    for (let i = 0; i < 6; i++) {
      const a = phase + i * tau / 6
      const x = (r+.33)*cos(a), h = y+(r+.33)*sin(a)
      if (h <= .4) continue
      m.box(x,h,.49,.24,.77,1.27,i%2 ? plasma : porcelain,0,0,a)
      m.glow?.(x,h,0,.67,ion)
    }
  }
  m.place(d,x)
}

// The driver sees the launch threshold from either seat. Each side
// fills to the tip as the kart reaches the required forward speed.
function accelerator(m, radius, state) {
  const charge = clamp(forwardSpeed(m.p)/(coreSpeed*powerScale[m.w.power]),0,1)
  const tint = charge === 1 ? ion : honey
  launch(m,radius,tint,state)
  for (const s of sides) {
    const x = s * (radius+.21), tip = x + s*.56
    m.rod(x,.17,-3.63,tip,2.42,.68,.32,dark,4,.23)
    if (!m.near) continue
    m.rod(tip,2.42,.68,x,.064,.68,.2,plasma,4,.43)
    const p = t => [x+.56*s*t,.17+2.25*t,-3.63+4.31*t]
    for (let i = 0; i < 4; i++) {
      const hot = charge >= (i+1)/4
      m.rod(...p(i*.25+.04),...p(i*.25+.21),.35,hot ? tint : silver,4)
    }
    m.glow?.(tip,2.42,.68,1.16,tint,.74)
  }
}

export function orbitAction(m, site, state) {
  const radius = site.radius*roadHalfWidth
  if (site.kind === 'core') passage(m,site)
  if (m.d < m.world.start) return
  if (site.kind === 'core') return accelerator(m,radius,state)
  launch(m,radius,site.kind === 'sling' ? honey : ion,state)
  if (site.kind === 'moon') moon(m,radius)
  if (site.kind === 'sling') for (const s of sides) {
    const x = s * (radius + .34)
    const lift = state ? 1 - smooth((m.t-state)/40) : 0
    const h = 3.5 + lift * 1.46
    m.rod(x,0,0,x+s*.8,h,0,.42,dark,6,.23)
    m.ball(x+s*.8,h,0,.47,.47,.47,honey,6)
    if (m.near) {
      m.rod(x+s*.8,h,0,x+s*.8,h*.5,-1.9,.1,honey,4)
      m.rod(x+s*.8,h*.5,-1.9,x,.22,0,.1,honey,4)
    }
  }
}

function rift(m, site) {
  const length = spaceLength(site)
  const forward = timeFlow(m.w,site)
  for (const side of sides) {
    const sign = side * forward, fast = sign === 1
    const color = fast ? ion : honey
    const lane = side * Math.abs(m.x)
    const count = Math.round(length/12)
    for (let i = 0; i < count; i++) {
      const d = m.d + mod(i*length/count + m.t * (fast ? .28 : -.097),length)
      arrows(m,d,lane,2.24,color,sign)
    }
    if (m.d < m.world.start) continue
    const x = lane - m.x, y = 6.14
    const post = 10.8*side-m.x
    m.rod(post,-1,0,post,y+.3,0,.64,shadow,6,.37)
    m.rod(post,y,0,x,y,0,.37,brass,6)
    m.rod(x,y,-.46,x,y,.33,1.87,shadow,m.detail ? 12 : 6)
    halo(m,x,y,-.49,1.82,.23,color,0,0,.96)
    if (!m.near) continue
    const a = m.t * (fast ? -.092 : .024)
    m.rod(post,-1,0,post,1.72,0,1.18,stone,6,.8)
    m.rod(post,y-2.67,0,post-side*2.82,y,0,.24,stone,4)
    m.rod(post,y-.42,0,post,y+.42,0,.78,stone,6)
    for (const q of sides) {
      m.box(x+q*1.37,y,-.52,.32,.13,.09,porcelain)
      m.box(x,y+q*1.37,-.52,.13,.32,.09,porcelain)
    }
    m.box(x+.66*cos(a),y+.66*sin(a),-.6,1.57,.24,.14,color,0,0,a)
    m.ball(x,y,-.74,.21,.21,.21,porcelain,4)
    m.glow?.(x+1.34*cos(a),y+1.34*sin(a),-.73,.91,color,.76)
  }
}

export function timeAction(m, site, state) {
  if (site.kind === 'rift') return rift(m,site)
  if (m.role === null) return
  const broken = collapse(m.w,site)
  const radius = site.radius*roadHalfWidth
  if (site.kind === 'ruins') {
    colonnade(m,broken,radius+.29,5.47,1.27)
    if (m.role === 'shortcut') launch(m,radius-.33,ion,state)
    else for (const side of sides)
      m.box(0,1.29,-1.34,radius*1.54,.23,.2,flame,0,0,.48*side)
    return
  }
  const y = 3.48 + .26*sin(m.t*.041)
  const color = broken > .5 ? honey : ion
  launch(m,radius,color,state)
  for (const s of sides) {
    m.rod(0,y,0,0,y+s*1.1,0,.78,s === 1 ? ion : plasma,6,.06)
    halo(m,0,y,0,1.48,.13,color,s * .74 + m.t*.043,s*.76)
  }
  m.glow?.(0,y,0,1.5,color,.48)
}

// Two intertwined flux paths rise from the skids to the suspended pole.
// A charged particle follows each line, reversing with the sign.
function fieldLines(m, target, radius, y) {
  const color = flux(target), n = m.near ? 14 : 8
  const pulse = mod(m.t*.025*target,1)
  const pool = profiles(m)
  for (const side of sides) {
    const line = (t, winding) => {
      const a = side*m.t*.062 + 8*t
      const arc = sin(t*PI)
      const dx = radius + (1.12-radius)*t*t*t + (.51 + .41*cos(a)*winding)*arc
      return point(pool,4,side*dx,.27+(y-.27)*t,.81*arc*sin(a)*winding)
    }
    for (const winding of sides) {
      if (!m.near && winding === -1) continue
      const w = winding === 1 ? .11 : .058
      let left, right
      for (let i = 0; i <= n; i++) {
        const [x,h,z] = line(i/n,winding)
        const at = i%2 * 2
        const lo = point(pool,at,x-w,h-w*side,z)
        const hi = point(pool,at+1,x+w,h+w*side,z)
        if (i) m.panel(left,right,hi,lo,winding === 1 ? color : porcelain,.89)
        left = lo
        right = hi
      }
      if (m.near) {
        const t = mod(pulse+(winding < 0 ? .5 : 0),1)
        const p = line(t,winding)
        m.ball(...p,.21,.28,.21,porcelain,4)
        m.glow?.(...p,.81,color,.75)
      }
    }
  }
}

export function magneticAction(m, site, state) {
  const sign = polarity(m.w,site)
  const color = flux(sign)
  if (m.role === null) {
    m.rod(0,4.48,-.31,0,4.48,.42,1.26,dark,6)
    m.box(0,4.48,-.32,1.43,.23,.14,silver,0,0,.9)
    return
  }
  const target = site.kind === 'pole' ? -sign : sign
  const radius = Math.min(site.radius*roadHalfWidth,roadHalfWidth-.14-Math.abs(m.x))
  launch(m,radius,flux(target),state)
  if (site.kind === 'coil') {
    const x = -m.x
    m.box(x,15.53,0,27.2,1.34,2.3,dark)
    for (const s of sides) {
      const pole = x+13.12*s
      m.box(pole,6.5,0,1.87,18,2.52,dark)
      m.rod(pole,7.43,0,x+s*5.7,15.47,0,.64,flux(s),6)
      m.box(x+6.18*s,15.51,-1.17,11.21,.65,.16,s === sign ? color : silver)
      if (m.near) for (let i = 1; i <= 4; i++)
        m.box(pole,2.82*i,-1.33,1.59,1.47,.23,flux(s))
    }
  }
  // A polarity switch advertises the destination it will select. Other
  // sites mark the powered side with the current pole's colour and sign.
  const y = 4.48 + .25*sin(m.t*.069)
  fieldLines(m,target,radius,y)
  m.rod(0,y,-.31,0,y,.42,1.26,flux(target),m.detail ? 16 : 6)
  chargeSign(m,0,y,-.34,1.46,target)
  halo(m,0,y,-.34,1.28,.16,flux(target),0,0,.96)
  if (!m.near) return
  halo(m,0,y,0,1.67,.14,porcelain,m.t*.038,0,.9)
  m.glow?.(0,y,-.47,1.57,flux(target),.32)
}
