import { archShoulder, grandstand } from './gantry.js'
import { footprint, gust } from './landscape.js'
import { sides, tau } from './math.js'
import { spectators } from './spectators.js'
import { firstSite } from './world-state.js'

const cream = 0xfff6de, steel = 0x9db9ce, brass = 0xffbb41, carbon = 0x231b39

function toast(m, x, y, z) {
  // The round end overlaps the straight slice inside the dark crust.
  m.box(x,y-.64,z,1.94,1.56,.56,0xa34721)
  m.rod(x,y,z-.28,x,y,z+.28,1.08,0xa34721,m.near ? 10 : 6)
  if (!m.near) return
  m.box(x,y-.65,z,1.67,1.37,.65,0xffb343)
  m.rod(x,y,z-.33,x,y,z+.33,.91,0xffd386,10)
  if (m.detail) m.box(x,y-.25,z-.36,.83,.61,.14,0xffef77,0,0,.21)
}

function planet(m, x, y, z, side, color) {
  const tilt = side * (.44 + .09 * Math.sin(.027 * m.t))
  m.ball(x,y,z,1.27,1.22,1.27,color,m.near ? 10 : 6)
  // A solid equatorial disc intersects the planet. Its axis leans
  // towards the start camera so both lips of the orbit are visible.
  m.rod(x-.06*tilt,y-.06,z-.025,x+.06*tilt,y+.06,z+.025,2.1,brass,m.near ? 12 : 8)
  if (m.detail) {
    const a = .036 * m.t * side
    const dx = 2.09 * Math.cos(a), dz = 1.84 * Math.sin(a)
    m.ball(x+dx,y-dx*tilt-dz*.42,z+dz,.31,.31,.31,cream,6)
  }
}

function tent(m, radius, y, height, fabric, stripe) {
  const n = m.near ? 12 : 8
  for (let i = 0; i < n; i++) {
    const a = i*tau/n, b = (i+1)*tau/n
    const x = Math.cos(a), z = Math.sin(a), u = Math.cos(b), v = Math.sin(b)
    const color = i%2 ? stripe : fabric
    m.panel([x*radius,y,z*1.57],[x*.13,y+height,z*.13],
      [u*.13,y+height,v*.13],[u*radius,y,v*1.57],color)
    m.panel([x*radius,y,z*1.57],[u*radius,y,v*1.57],
      [u*radius,y-.35,v*1.57],[x*radius,y-.35,z*1.57],color)
    if (m.detail && z < -.1) m.ball(x*radius,y-.34,z*1.57,.145,.145,.145,cream,4)
  }
  m.ball(0,y+height,0,.3,.32,.3,brass,m.near ? 6 : 4)
}

function roof(m, span, eave, angle, color) {
  for (const s of sides)
    m.box(s*span*.5,eave+span*.5*Math.tan(angle),0,span/Math.cos(angle)+.12,.32,3.1,color,0,0,-s*angle)
}

function cog(m, x, y, z, scale, phase, color) {
  m.rod(x,y,z-.28,x,y,z+.28,1.22*scale,color,m.near ? 12 : 8)
  const teeth = m.near ? 8 : 6
  for (let i = 0; i < teeth; i++) {
    const a = phase + i*tau/teeth
    m.box(x+1.28*scale*Math.cos(a),y+1.28*scale*Math.sin(a),z,.7*scale,.52*scale,.48,color,0,0,a)
  }
  if (m.near) {
    m.rod(x,y,z-.32,x,y,z+.32,.82*scale,carbon,8)
    m.rod(x,y,z-.43,x,y,z+.43,.43*scale,brass,8)
  }
}

function flower(m, x, y, z, color) {
  const wave = .1 * Math.sin(.064*m.t)
  for (let i = 0; i < 7; i++) {
    const a = wave + i*tau/7
    const u = Math.cos(a), v = Math.sin(a)
    if (m.near) m.ball(x+u,y+v,z,.64,.64,.36,color,4)
    else m.box(x+u,y+v,z,1.1,.75,.48,color,0,0,a)
  }
  m.ball(x,y,z-.14,.85,.85,.62,0xf58c1e,m.near ? 8 : 4)
}

// Sculptures sit over the two elbows of the beam. The central timing
// tree, checkers and clearance over the racing line remain unchanged.
function crown(m, name, side, frame, rim) {
  const n = m.near ? 10 : 6
  m.box(0,0,0,3.25,.47,1.53,frame)
  switch (name) {
    case 'tiny':
      toast(m,0,1.87,0)
      m.box(0,.56,0,2.9,.91,1.24,frame)
      if (m.near) m.box(0,1,0,2.61,.13,1.25,steel)
      break
    case 'orbit':
      planet(m,0,1.46,0,side,0x9762f8)
      break
    case 'atlas':
      m.rod(0,.14,0,0,2.18,0,1.06,cream,n)
      m.rod(0,2.14,0,0,4.27,0,1.44,side > 0 ? frame : 0xe85142,n,.06)
      if (m.near) {
        m.box(0,1.17,-1,.48,1.01,.23,carbon)
        m.box(.53,4.04,0,1.09,.52,.15,brass)
      }
      break
    case 'paint':
      m.rod(0,.15,0,0,2.74,0,1.33,steel,n)
      m.rod(0,.36,0,0,2.49,0,1.37,frame,n)
      m.rod(0,2.57,0,0,2.93,0,1.47,side > 0 ? rim : 0xff358b,n)
      if (m.near) for (let i = -1; i <= 1; i++) {
        const h = 1 + .39*Math.sin(m.t*.027+i*4.4)
        const x = i*.65, z = -Math.sqrt(1.77-x*x)
        m.rod(x,2.81,z,x,h,z,.19,side > 0 ? rim : 0xff358b,6)
      }
      break
    case 'vinyl': {
      m.rod(0,1.73,-.3,0,1.73,.3,1.68,carbon,m.near ? 16 : 8)
      m.rod(0,1.73,-.36,0,1.73,.36,.74,rim,n)
      if (m.near) {
        m.rod(0,1.73,-.42,0,1.73,.42,.19,brass,6)
        const a = m.t*.075
        m.box(Math.cos(a),1.73+Math.sin(a),-.32,.73,.13,.05,0x844f98,0,0,a)
        m.rod(1.42*side,.2,-.39,.74*side,1.57,-.43,.08,cream,6)
      }
      break
    }
    case 'time':
      for (const y of [.28,3.43]) m.box(0,y,0,2.99,.4,1.66,brass)
      for (const s of sides) {
        m.rod(s*1.28,.36,0,s*1.28,3.4,0,.14,frame,4)
        m.rod(0,1.85+s*1.41,0,0,1.85,0,.98,0x68e9e5,n,.14)
      }
      break
    case 'magnetic':
      m.box(0,1.63,0,2.59,2.86,1.25,side < 0 ? frame : rim)
      m.box(0,3.09,0,2.65,.63,1.34,steel)
      m.box(0,1.62,0,1.6,.41,1.32,cream)
      if (side < 0) m.box(0,1.62,0,.41,1.65,1.33,cream)
      break
    case 'park':
      m.rod(0,.16,0,0,1,0,1.41,frame,n)
      tent(m,1.97,1.33,2.6,frame,rim)
      break
    case 'clock':
      cog(m,0,1.54,0,1,side*m.t*.021,rim)
      break
    case 'garden':
      flower(m,0,1.58,0,side > 0 ? cream : rim)
      break
    case 'nested':
      m.box(0,1.29,0,2.74,2.24,2.49,0x7775d0)
      roof(m,1.74,2.24,.52,rim)
      if (m.near) {
        m.box(0,1,-1.26,.79,1.53,.18,frame)
        for (const s of sides) m.box(s*.86,1.51,-1.27,.51,.7,.19,0x7ffff2)
      }
  }
}

function canopy(m, name, side, frame, rim, cheer) {
  const n = m.near ? 8 : 4
  switch (name) {
    case 'tiny':
      m.box(0,1.39,1.34,5.91,1.53,.59,frame)
      m.box(0,2.16,1.34,6.14,.26,.65,steel)
      for (const s of sides) toast(m,1.37*s,3.46+.7*cheer,1.42)
      if (m.near) m.box(2.73*side,1.23-.41*cheer,1.07,.52,.39,.49,carbon)
      break
    case 'orbit':
      m.rod(0,.48,1.24,0,4.7,1.24,.24,steel,6)
      planet(m,0,5.07,1.24,side,0x29bad5)
      for (const s of sides) {
        m.box(2.36*s,3.2,1.25,1.23,3.47,.32,frame,0,0,-s*.19)
        if (m.near) for (let i = -1; i <= 1; i++) m.box((2.36+.16*i)*s,3.2+.78*i,1.25,1.28,.08,.39,rim,0,0,-s*.19)
      }
      break
    case 'atlas':
    case 'nested': {
      const height = name === 'atlas' ? 5.23 : 4.49
      for (const s of sides) m.box(2.86*s,(height+.5)/2,1.18,.33,height-.5,.38,frame)
      if (name === 'atlas') {
        // A book opens at the spine. The lower cover and the block of
        // pages have different thicknesses and share the same fold.
        roof(m,3.35,5.31,-.31,frame)
        roof(m,3.19,5.54,-.31,cream)
        m.rod(0,4.33,-1.57,0,4.33,1.57,.23,brass,6)
      } else {
        roof(m,3.3,4.18,.47,rim)
        m.box(-1.91*side,5.56,.29,.71,1.92,.82,frame)
        m.box(-1.91*side,6.47,.29,.89,.27,1,cream)
      }
      break
    }
    case 'paint':
      for (const s of sides) {
        const x = 2.64*s
        m.rod(x,.35,1,x,3.99,1,.33,0xf8bd6b,n,.43)
        m.rod(x,3.74,1,x,4.82,1,.53,steel,n)
        m.rod(x,4.82,1,x,6.03,1,.59,s>0 ? rim : 0xff358b,n,.15)
      }
      if (m.near) for (let i = -2; i <= 2; i++)
        m.box(i*1.19,.3,-1.48,1.13,.56,.22,[0x58dfff,0x53df88,brass,0xff6844,0xff4987][i+2])
      break
    case 'vinyl':
      for (let i = -3; i <= 3; i++) {
        const h = 3.77 + .92*Math.sin(m.t*.115+i*.89) + cheer
        m.box(i*.85,h*.5,1.29,.77,h,.77,frame)
        m.box(i*.85,h,1.29,.78,.36,.81,i%2 ? rim : 0x64edff)
      }
      break
    case 'time': {
      m.box(0,3.15,1.51,.61,5.61,.58,frame)
      m.rod(0,4.79,.97,0,4.79,1.59,1.69,brass,m.near ? 12 : 8)
      m.rod(0,4.79,.91,0,4.79,1.62,1.44,carbon,m.near ? 12 : 8)
      for (const k of [1,2]) {
        const a = m.t*.008*k*k
        m.rod(0,4.79,.79,.63*k*Math.cos(a),4.79+.63*k*Math.sin(a),.79,.12,k===1 ? brass : 0x68e9e5,4)
      }
      break
    }
    case 'magnetic':
      for (const s of sides) {
        const color = s < 0 ? frame : rim
        m.box(2.87*s,2.55,1.23,.71,3.86,.92,color)
        m.box(2.19*s,4.37,1.23,2.1,.77,.92,color)
        m.box(1.12*s,4.37,1.23,.68,.83,.96,steel)
      }
      if (m.near) for (let i = 0; i < 4; i++) {
        const wave = j => 4.37 + (j%4 ? .41 * Math.sin(.21*m.t+4*j) : 0)
        m.rod(-.87+.435*i,wave(i),1.23,-.87+.435*(i+1),wave(i+1),1.23,.11,0x61feff,4)
      }
      break
    case 'park':
      for (const s of sides) m.rod(s*2.82,.42,.88,s*2.82,4.12,.88,.17,brass,n)
      tent(m,3.28,4.41,2.13,frame,rim)
      break
    case 'clock':
      for (const s of sides) {
        m.rod(s*1.46,.46,1.48,s*1.46,4.12,1.48,.29,brass,6)
        cog(m,1.46*s,4.16,1.31,.98,s*(.024*m.t+Math.PI/16)+Math.PI/16,s < 0 ? brass : rim)
      }
      break
    case 'garden':
      m.rod(0,.5,1.15,0,4.91,1.15,.32,frame,n,.22)
      m.ball(0,4.73,0,3.26,.97,1.92,0xe73843,m.near ? 10 : 6)
      if (m.near) for (let i = -2; i <= 2; i++) {
        const x = 1.14*i
        m.ball(x,5.2-.082*i*i,-1.45+.08*i*i,.39,.34,.31,cream,6)
      }
  }
}

// Two banks of fans instead of a row of matching kiosks. Stagger the
// nearer bank away from the first landmark to leave its sightline open.
export function worldGrid(m, z, section, sector, gate, variant) {
  const row = Math.floor(sector / 15)
  if (!gate && (!row || row > 2 || sector - row * 15 >= 3)) return
  const name = m.w.track.world
  const [frame, rim] = grandstand[name]
  if (gate) {
    for (const side of sides) {
      m.place(z, 8.75 * side, archShoulder(z))
      crown(m,name,side,frame,rim)
    }
    return
  }
  const { layout } = m.world
  const first = layout.sites[firstSite(layout.sites, section - sector)]
  const side = (first?.side ?? 1) * (row === 1 ? -1 : 1)
  const x = 13.1
  const rise = layout.height(z, side, x)
  const cheer = gust(m.w,z)[side < 0 ? 0 : 1]
  m.place(z, side * x, rise)
  m.box(0,-.93,0,6.15,2.86,2.85,frame)
  m.box(0,.57,0,6.34,.24,2.91,rim)
  canopy(m,name,side,frame,rim,cheer)
  // The feet must sample the same rigid platform the audience stands
  // on, including on banks and on the miniature planet.
  const deck = [
    m.point(0,-3*side,.69,-1.35), m.point(1,3*side,.69,-1.35),
    m.point(2,3*side,.69,1.35), m.point(3,-3*side,.69,1.35),
  ]
  spectators(m.draw.quad,m.draw.vectors,deck,side,m.t,variant,cheer,m.world,footprint)
}
