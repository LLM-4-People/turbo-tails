import { clamp, colorMix, mix, mod, sides, tau } from './math.js'
import { roadHalfWidth } from './branches.js'
import { projectionPool, unitRing, vectorAt } from './mesh.js'
import { siteOwner } from './world-state.js'
import { pageLift, pageOpen, paintBands, paintJoint, paintRadius, paintRibbon, paintStride,
  platterAngle, platterBaseRPM, platterRadius, platterRPM } from './play-craft.js'

const { cos, sin } = Math
const paper = 0xfff3cf, gilt = 0xffbd39, tangerine = 0xff6545, binding = 0x195064
const pine = 0x08796f, lagoon = 0x3acdb9, cherry = 0xc7234a, plum = 0x542c58
const milk = 0xfffdfa, tin = 0xa2a8b6, chalk = 0xe3e5ec, graphite = 0x3a3945
const ebony = 0x19162f, violet = 0x6a41c2, blue = 0x41ebff, pink = 0xff4283

// Sink a roadside base into the downhill shoulder while keeping the top
// surface and every moving part at the same height as in the selector.
function base(m,y,width,height,depth,color,angle) {
  const plinth=m.preview ? 0 : 2.8
  m.box(0,y-plinth/2,0,width,height+plinth,depth,color,angle)
}

// The page bends along a row of parallel creases. Advance the free
// corners at slightly different rates so the leaf curls as it turns.
function leaf(m, lift) {
  const n = m.near ? 10 : 5
  let l = [-9, 1.9, 3], r = [9, 1.9, 3]
  for (let i = 0; i < n; i++) {
    const a = .18 + lift*1.87 + i/n*.44
    const b = a + .17*sin(m.t*.036 + i/n*2)
    const u = [-9, l[1]+sin(a)*12/n, l[2]+cos(a)*12/n]
    const v = [9, r[1]+sin(b)*12/n, r[2]+cos(b)*12/n]
    m.panel(l, r, v, u, i+1===n ? gilt : paper)
    if (m.near && i+1<n) {
      // Foil border and the staggered lines of a printed paragraph.
      const at = (f, t) => [18*f-9,
        mix(mix(l[1],u[1],t),mix(r[1],v[1],t),f)+cos(a)*.03,
        mix(mix(l[2],u[2],t),mix(r[2],v[2],t),f)-sin(a)*.03]
      for (const x of [.04,.94]) m.panel(at(x,0),at(x+.02,0),at(x+.02,1),at(x,1),gilt)
      if (i>1) {
        const x = i%3===0 ? .65 : .84
        m.panel(at(.16,.32),at(x,.32),at(x,.51),at(.16,.51),0xd9a66a)
      }
    }
    l=u
    r=v
  }
}

function spires(m, rise) {
  for (let i=-1;i<=1;i++) {
    const x = i*6, y = 3 + rise*(i===0 ? 10 : 5)
    m.box(x,1+y/2,-6,3.8,y,4,i===0 ? milk : paper)
    m.rod(x,y+1,-6,x,y+6,-6,3.45,i===0 ? cherry : pine,4,.11)
    if (!m.near) continue
    m.box(x,y+.84,-6,4.16,.55,4.3,gilt)
    for (const k of sides) {
      m.box(x+.85*k,y-.8,-8.02,.62,1.76,.12,binding)
      m.box(x+1.93*k,y-.8,-6,.12,1.76,.65,lagoon)
    }
    m.rod(x,y+5.8,-6,x,y+8.2,-6,.11,gilt,4)
    const wave = sin(m.t*.095+i)
    m.panel([x,y+8,-6],[x+1.6,y+8,-5.4],[x+3.2,y+7+wave*.4,-6+wave],[x,y+6.65,-6],tangerine)
  }
  m.box(0,2.8,-5.3,15,2.5,3,0xe1a35c)
  if (m.near) {
    m.box(0,3.45,-8.05,2,3,.23,plum)
    m.rod(0,5,-8.18,0,5,-7.9,1,gilt,10)
    for (const s of sides) m.box(3*s,5,-5.3,2.5,.55,3.5,plum)
  }
}

function peaks(m, rise) {
  for (let i=-1;i<=1;i++) {
    const x=i*5, y=6+rise*(i ? 6+i : 12), z=-5-Math.abs(i)*4
    m.rod(x,1.5,z,x+1,y,z,6,i===0 ? binding : lagoon,5,.25)
    m.rod(x+.65,y*.68+.55,z,x+1,y+.1,z,2.45,milk,5,.1)
    if (m.near) {
      // A second folded plane down the lit edge of each peak.
      m.panel([x-4,1.9,z-2.6],[x,1.9,z-6.15],[x+1,y,z-.2],[x-1,y*.61,z-2.3],pine)
      for (const s of sides) {
        const u=x+s*1.45, a=3.2+sin(x+s)*.8
        m.rod(u,1.75,-12,u,2+a,-12,1.5,s===1 ? pine : lagoon,4,.06)
        m.rod(u,2+a*.5,-12,u,3+a,-12,1,pine,4,.05)
      }
    }
  }
}

// The bird folds directly out of the gutter. Its wings share one keel.
function crane(m, rise) {
  const h=4+rise*8
  m.rod(0,1.8,-6,0,h,-7,.31,gilt,5)
  m.rod(0,h,-8,0,h+4,-2,2.6,tangerine,4,.05)
  m.rod(0,h-1,-7,0,h+4,-12,1.2,cherry,4,.42)
  m.rod(0,h+4,-12,0,h+2,-15,.74,gilt,4,.05)
  for (const s of sides) {
    const tip=[11*s,h+4*sin(.045*m.t)+3,-4]
    const back=[0,h+1,-4], keel=[0,h,-10], joint=[s*4,h+2,-7], lower=[s*3,h-.6,-6]
    m.panel(keel,joint,tip,back,paper)
    m.panel(keel,tip,joint,lower,tangerine)
    m.panel(back,tip,lower,keel,cherry)
    if (m.near) {
      m.ball(.46*s,h+4,-12,.14,.18,.18,ebony,4)
      const u=tip[1], x=tip[0]
      m.panel(joint,[x*.82,mix(h,u,.82),-5.2],tip,[x*.85,mix(h+1,u,.85),-4],gilt)
    }
  }
}

const folds = [spires,peaks,crane]
export function atlas(m) {
  const variant=mod(m.i,folds.length)
  const rise=.5+.5*sin(m.t*.021+m.i*1.7)
  base(m,.1,20,1.2,32,variant===1 ? cherry : binding)
  m.box(0,1.2,0,19.25,1.24,31,paper)
  m.box(0,1.7,3,19.3,.44,.55,plum)
  if (m.near) {
    for (const s of sides) {
      m.box(s*9.67,.98,0,.12,.16,31,gilt)
      for (const j of sides) m.box(s*9.03,.35,j*15.04,2.12,1.04,2.12,gilt)
    }
    m.box(-6,1.8,-12,1.65,.15,9,cherry)
    m.box(-6,1.07,-16.43,1.65,1.52,.15,cherry)
  }
  leaf(m,rise)
  folds[variant](m,.18+.82*rise)
}

// Road-bound panels project all four points independently. Even the
// widest disc conforms to the same banking and bends as the wheels.
function surface(m, x, y, z) {
  return m.world.at(m.d+z,m.x+x,y)
}

function arrow(m,x,y,z,r,color) {
  const point=(u,v)=>surface(m,x+r*u,y,z+r*v)
  for (const s of sides) m.draw.quad(point(0,.5),point(s,-.08),point(s,-.4),point(0,.14),color)
}

// A driver approaching through traffic sees the hanging switch symbol
// above other roofs. Keep the posts just outside the swept contact lane.
function sign(m,s,color,r) {
  const h=4.82, span=r+.21
  const finish=m.role ? color : graphite
  for (const k of sides) {
    const x=k*span
    m.box(x,2,0,.34,4.2,.41,finish)
    m.rod(x,4,0,k*1.21,h,0,.23,finish,4)
    if (m.near) {
      m.rod(x,0,0,x,.75,0,.47,ebony,6,.3)
      if (m.role) {
        m.box(x,2.1,-.22,.13,3.71,.095,milk)
        m.glow(x,4,0,1.62,color,.65)
      }
    }
  }
  // Spent gates retain their frame, with a dark blank where the
  // illuminated insignia returns when the switch is ready again.
  if (!m.role) {
    m.box(0,h,0,2.7,.64,.49,finish)
    return
  }
  if (s.kind==='tab') {
    for (const k of sides) {
      m.box(k*.76,h,0,1.65,2.1,.38,binding,0,0,k*.17)
      m.box(k*.73,h,-.2,1.47,1.89,.21,paper,0,0,k*.17)
      if (m.near) {
        for (let i=0;i<3;i++) m.box(k*.74,h+.55-.34*i,-.325,1.03,.095,.04,gilt,0,0,k*.17)
      }
    }
    m.box(0,h-.56,-.35,.44,2.57,.1,cherry)
  } else if (s.kind==='rpm') {
    const a=platterAngle(m.w,s,m.t)
    const n=m.near ? 16 : 8
    m.rod(0,h,.16,0,h,-.2,1.72,color,n)
    m.rod(0,h,-.21,0,h,-.32,1.48,ebony,n)
    m.box(0,h,-.35,2.87,.21,.1,milk,0,0,a)
    m.rod(0,h,-.35,0,h,-.44,.62,pink,n)
    if (m.near) m.rod(0,h,-.45,0,h,-.47,.21,milk,8)
  } else {
    m.box(0,h,0,2.81,.47,.48,color)
    if (s.kind==='dryer') {
      for (let k=0;k<3;k++) m.box(0,h,-.33,2.93,.39,.19,milk,0,0,m.t*.064+k*tau/3)
    } else {
      m.rod(0,h,0,0,h+1.75,0,1.04,color,m.near ? 10 : 5,.06)
      m.ball(0,h,-.16,1,1,1,color,m.near ? 8 : 5)
    }
  }
}

function switchPad(m,s,color,pressed) {
  const r=s.radius*roadHalfWidth
  const h=pressed ? .064 : .19
  const rim=m.near ? 16 : 10
  m.rod(0,-.17,0,0,.05,0,r+.25,ebony,rim)
  m.rod(0,.05,0,0,h,0,r,color,rim,r*.91)
  if (m.near) for (let i=0;i<8;i++) {
    const [x,z]=unitRing(8)[i]
    m.box(x*(r+.1),.074,z*(r+.1),.3,.08,.3,pressed ? milk : gilt)
  }
  if (m.near) m.glow(0,h+.3,0,r,color,.4)
  sign(m,s,color,r)
  return h
}

export function atlasAction(m,s,state) {
  if (s.kind==='tab') {
    const h=switchPad(m,s,pageLift(m.w,s)>pageOpen ? lagoon : cherry,!!state && !m.role)
    const r=s.radius*roadHalfWidth*.65
    m.box(0,h+.03,.24*r,r*1.2,.08,r*.84,paper)
    for (const k of sides) {
      m.panel([0,h+.07,0],[0,h+.07,-.16*r],[k*r*.6,h+.07,-.71*r],[k*r*.6,h+.07,0],paper)
    }
    return
  }
  const lift=pageLift(m.w,s), open=lift>pageOpen
  const r=s.radius*roadHalfWidth, span=s.span
  const color=open ? lagoon : cherry
  const bridge=s.kind==='bridge'
  const height=u=>.054+lift*.33*(1-u)
  // Each side of the hinge fans outwards as the deck comes level.
  for (const k of sides) {
    const n=m.near ? 6 : 3
    for (let i=0;i<n;i++) {
      const row=(j,side,wing=0) => {
        const u=j/n, f=bridge ? sin(u*tau*.5) : 1-u
        return surface(m,side*(r+wing*(.25+f*lift*.52)),height(u)+wing*f*(1-lift)*1.1,k*span*u)
      }
      m.draw.quad(row(i,-1),row(i,1),row(i+1,1),row(i+1,-1),bridge && i%2 ? 0xf5c986 : paper)
      for (const q of sides) {
        m.draw.quad(row(i,q),row(i,q,1),row(i+1,q,1),row(i+1,q),i%2 ? color : gilt)
      }
    }
    for (let i=0;i<3;i++) {
      const u=.24+i*.18
      arrow(m,0,height(u)+.09,span*k*u,r*.78,color)
    }
  }
  for (const q of sides) {
    // The arches fold up from the ends of the bridge. Keep the
    // interior of the lane completely free even at the highest point.
    const top=bridge ? 1+lift*4.6 : .5+lift*2
    m.rod(q*r,.03,0,q*r,top,0,.16,gilt,6)
    m.ball(q*r,top,0,.34,.47,.34,color,m.near ? 8 : 4)
    if (open && m.near) m.glow(q*r,top,0,1.25,color,.54)
    if (!bridge) continue
    const n=m.near ? 6 : 3
    for (let i=-n;i<n;i++) {
      const point=(j,h)=>surface(m,q*r,top*(1-Math.abs(j/n))**2+h,span*j/n)
      m.draw.quad(point(i,.12),point(i,.36),point(i+1,.36),point(i+1,.12),color)
      if (m.near && i) {
        const foot=(j)=>surface(m,q*r,height(Math.abs(i/n)),span*j/n)
        m.draw.quad(point(i,.18),point(i+.08,.18),foot(i+.08),foot(i),gilt)
      }
    }
  }
}

// Pigment follows the seat. Two drivers using the same chassis can still
// recognise which line they laid and which one belongs to an opponent.
const palette = [pink,0x1683ff,0xffb30f,0x17c498,0xff591f,0xc23bff,0xd91e33,0x5643f8,0x9acd16,0x1acbef,0xf076bc,0x18845a]
const pigment = owner => palette[owner%palette.length] ?? graphite

const brush = Symbol('road paint')
const inkPot = () => ({})
function smear(draw,world,d,end,x,u,width,wide,y,color,edge,lip) {
  const {at}=world
  const p=draw.corners
  const a=Math.max(-7.99,x-width), b=Math.min(7.99,x+width)
  const c=Math.max(-7.99,u-wide), f=Math.min(7.99,u+wide)
  draw.quad(at(d,a,y,p?.[0]),at(d,b,y,p?.[1]),at(end,f,y,p?.[2]),at(end,c,y,p?.[3]),color)
  if (lip>0) {
    draw.quad(at(d,a+.04,y+.012,p?.[0]),at(d,a+lip+.04,y+.012,p?.[1]),
      at(end,c+lip+.04,y+.012,p?.[2]),at(end,c+.04,y+.012,p?.[3]),edge)
  }
}

export function paintWay(draw,world,w,z) {
  if (!w.living || mod(z,w.track.length)<3) return
  const stroke=projectionPool(draw.quad,brush,inkPot)
  // Retain exact ten-metre physics boundaries inside a three-metre
  // roadway strip. Both adjoining strips evaluate the same brush edge.
  for (let d=z;d<z+3;) {
    const row=d-mod(d,paintStride), end=Math.min(z+3,row+paintStride)
    for (let band=0;band<paintBands;band++) {
      if (!paintRibbon(w,d,band,stroke)) continue
      const before=paintJoint(w,row-paintStride,band,stroke.owner,stroke.x)
      const after=paintJoint(w,row+paintStride,band,stroke.owner,stroke.x)
      const x=(t)=>roadHalfWidth*(t<=.5 ? mix(before,stroke.x,t*2) : mix(stroke.x,after,2*t-1))
      // A single kart can cross from one band to the next. Its brush
      // profile and draw bias must remain continuous at that join.
      const width=(u)=>roadHalfWidth*paintRadius*(1+.065*sin(mod(u,w.track.length)*1.65+stroke.owner))
      const wet=stroke.wet
      const color=colorMix(graphite,pigment(stroke.owner),.62+.38*wet)
      smear(draw,world,d,end,x((d-row)/paintStride),x((end-row)/paintStride),
        width(d),width(end),.035+stroke.owner*.002,color,colorMix(color,milk,.73),wet*.11)
    }
    d=end
  }
}

function can(m,x,y,z,r,h,color,depth=0) {
  const n=m.detail ? 12 : 6
  m.rod(x,y-depth,z,x,y+h,z,r,tin,n,r*.95)
  m.rod(x,y+.15*h,z,x,y+.78*h,z,r*1.009,chalk,n,r*.98)
  m.rod(x,y+h*.94,z,x,y+h*1.02,z,r*1.04,color,n)
  if (!m.near) return
  m.rod(x,y+h,z,x,y+h*1.025,z,r*.85,colorMix(color,milk,.22),n)
  // Different lengths of pigment run over the rim and pool into drops.
  for (let i=-1;i<=1;i++) {
    const a=i*.5+m.side*.43
    const t=.33+.21*sin(i*4+m.i)+.035*sin(m.t*.038+i)
    const u=x-r*sin(a), v=z-r*cos(a)
    m.rod(u,y+h,v,u,y+h*(1-t),v,r*(.15-.04*i),color,5,.083*r)
    m.ball(u,y+h*(1-t),v,.11*r,.14*r,.11*r,color,4)
  }
}

function brushes(m,color,accent) {
  can(m,0,-.35,0,6,10,color,m.preview ? 0 : 2)
  for (const k of sides) {
    const y=k===1 ? 25 : 20, x=k*7, z=k*3
    const rock=.66*sin(m.t*.026+k)
    const point=t=>[mix(k*1.6,x+rock,t),mix(9.8,y,t),mix(k*.4,z,t)]
    m.rod(...point(0),...point(.69),.61,k===1 ? accent : graphite,m.near ? 8 : 5,1.22)
    m.rod(...point(.66),...point(.83),1.36,tin,m.near ? 6 : 5,1.79)
    const tip=k===1 ? color : accent
    m.rod(...point(.82),...point(1.11),1.76,tip,m.near ? 10 : 5,.25)
    if (m.near) {
      m.rod(...point(.69),...point(.73),1.61,milk,6)
      m.rod(...point(.8),...point(.84),1.86,milk,6)
      m.rod(...point(.83),...point(.94),1.77,graphite,6,1.35)
      m.ball(...point(.96),1.19,1.55,1.19,tip,6)
    }
  }
}

// Rather than a texture on the easel, build a framed relief. The sail
// moves along the shore and the sun follows a slow arc above the water.
function easel(m,color,accent) {
  const a=m.side*.38
  const point=(x,y,z)=>[x*cos(a)+z*sin(a),y,z*cos(a)-x*sin(a)]
  const block=(x,y,z,w,h,d,c)=>m.box(...point(x,y,z),w,h,d,c,a)
  const foot=m.preview ? -.5 : -2.5
  for (const k of sides) m.rod(...point(k*7,foot,0),...point(k*1.3,23,0),.61,graphite,4)
  m.rod(...point(0,foot,6),...point(0,19,0),.62,tin,4)
  block(0,6,-1,21,1,3,tin)
  block(0,13.5,-1,19,14,1.3,milk)
  block(0,10,-1.74,18,6,.21,color)
  const x=4.8*sin(m.t*.013+m.i)
  m.ball(...point(-x,17.25+.5*cos(m.t*.03),-1.85),2.16,2.16,.75,accent,m.near ? 10 : 5)
  const q=(u,v)=>point(x+u,v+.2*sin(m.t*.075),-2.3)
  m.panel(q(-3,11),q(3,11),q(2,10),q(-2,10),graphite)
  m.panel(q(0,11.2),q(-2,11.2),q(-.24,15),q(0,15.3),paper)
  m.panel(q(.16,11.2),q(2,11.2),q(.38,14),q(.16,14.1),accent)
  if (!m.near) return
  for (let i=0;i<11;i++) {
    const t=i+m.t*.026
    block(-7.4+mod(i*5.4,15),7.7+i%5,-1.95,1.7+.6*sin(t),.15,.13,i%2 ? milk : accent)
  }
  block(0,20.5,-1.2,3,.88,2.3,graphite)
  for (const k of sides) block(k*9.2,13.5,-1.6,.42,14,.31,tin)
}

function pump(m,color,accent) {
  const tilt=.38*sin(m.t*.043+m.i)
  base(m,.55,15,2.6,15,graphite)
  m.box(0,2,0,14,.67,14,tin)
  m.rod(4,2,0,4,19,0,2.7,chalk,6)
  m.rod(4,18,0,-4,18,0,2.66,tin,6)
  m.rod(-4,18,0,-4,14,0,2.66,accent,6,1.2)
  m.rod(-4,14,0,-4,2.5,0,.62+tilt,color,6,.7-tilt)
  m.ball(-4,2.55,0,3.4+tilt,.94,6,color,m.near ? 12 : 5)
  if (!m.near) return
  for (let i=0;i<5;i++) {
    const a=i*tau/5
    const t=mod(m.t*.018+i*.2,1)
    m.ball(-4+sin(a)*3*t,3+8*t*(1-t),cos(a)*5*t,.38,.6,.38,color,5)
  }
  m.rod(4,12,-2,4,12,-3.6,2.15,graphite,10)
  m.rod(4,12,-3.5,4,12,-3.8,1.94,milk,10)
  m.box(4+tilt,12.45,-3.98,.33,1.93,.22,accent,0,0,-tilt*1.9)
}

const studio=[brushes,easel,pump]
export function paint(m) {
  let color=chalk, accent=tin
  if (m.preview) {
    color=pink
    accent=blue
  } else {
    const ink={}
    for (let i=0;i<paintBands;i++) {
      if (paintRibbon(m.w,m.d,i,ink)) {
        if (color===chalk) color=pigment(ink.owner)
        accent=pigment(ink.owner+1)
      }
    }
  }
  studio[mod(m.i,studio.length)](m,color,accent)
}

function roller(m,r,color) {
  const n=m.near ? 16 : 8
  const a=m.t*.086
  m.rod(-r,.85,0,r,.85,0,.85,color,n)
  for (const q of sides) {
    m.rod(q*r,.85,0,q*(r+.16),.85,0,.56,milk,n)
    m.rod(q*(r+.19),.85,0,q*(r+.19),1.54,1,.11,tin,5)
    m.box(0,.85+q*cos(a)*.83,q*sin(a)*.83,2*r,.07,.29,paper,0,a)
  }
  m.rod(-r-.2,1.54,1,r+.2,1.54,1,.11,tin,5)
  m.rod(0,1.54,1,0,1.89,3,.27,graphite,6)
}

export function paintAction(m,s,state) {
  const age=state ? m.t-state : Infinity
  const color=state ? pigment(siteOwner(m.w,s)) : pigment(s.slot)
  if (s.kind==='roller') {
    if (m.role) roller(m,s.radius*roadHalfWidth,color)
    return
  }
  const dryer=s.kind==='dryer'
  const h=switchPad(m,s,!m.role ? tin : dryer ? blue : color,!m.role)
  const r=s.radius*roadHalfWidth*.75
  if (dryer) {
    for (let i=0;i<5;i++) {
      const a=i*tau/5+m.t*.065
      m.box(sin(a)*r*.55,h+.1,cos(a)*r*.55,r*.42,.13,r*.86,milk,a,.14)
    }
    m.rod(0,h+.03,0,0,h+.28,0,r*.26,graphite,8)
  } else {
    can(m,0,h,0,r*.62,r*.77,color)
  }
  if (!m.near || age>=64 || age<0) return
  for (let i=0;i<9;i++) {
    const f=clamp((age-i*2)/46,0,1)
    if (!f || f===1) continue
    const x=sin(i*3.7)*4*f
    const y=1+f*(1-f)*(.5+sin(i)*.4)*10
    m.ball(x,y,f*(6+cos(i)*3),.19,.19,dryer ? 1.25 : .34,dryer ? milk : pigment(i+siteOwner(m.w,s)),4)
  }
}

// A sprung dust cap drives a pleated cone inside the illuminated lip.
function speaker(m,x,y,z,angle,r,color,beat) {
  const n=m.detail ? 14 : 8
  const dx=sin(angle), dz=cos(angle)
  const p=(u,v,f)=>[x+r*(u*dz-f*dx),y+r*v,z-r*(u*dx+f*dz)]
  const ring=unitRing(n)
  for (let i=0;i<n;i++) {
    const [a,b]=ring[i], [c,d]=ring[i+1]
    const strip=(u,v,f,g,paint)=>m.panel(p(a*u,b*u,f),p(c*u,d*u,f),p(c*v,d*v,g),p(a*v,b*v,g),paint)
    if (m.near) {
      strip(1,.99,0,.11,graphite)
      strip(.99,.9,.11,.14,color)
      strip(.9,.83,.14,.18,tin)
    }
    if (!m.near) strip(1,.85,0,.13,color)
    strip(m.near ? .83 : .85,.31,m.near ? .18 : .13,.026+beat*.15,ebony)
  }
  m.rod(...p(0,0,.022),...p(0,0,.19+beat*.19),r*.33,milk,m.near ? n : 6,r*.21)
  if (m.detail) m.glow(...p(0,0,.23),r*.74,color,.35*beat)
}

function stack(m,color,beat) {
  const a=m.side*.36
  base(m,10,15,22,9,ebony,a)
  m.box(0,21,0,15.6,.7,9.6,color,a)
  for (const k of sides) {
    m.box(k*7.55*cos(a),10,-k*7.55*sin(a),.65,22,9.2,violet,a)
    if (m.near) {
      const u=k*6.95*cos(a)-4.62*sin(a), v=-k*6.95*sin(a)-4.62*cos(a)
      m.box(u,10,v,.36,19,.24,tin,a)
      const h=4+beat*13
      m.box(u,h/2+1,v-.2,.37,h,.19,color,a)
    }
  }
  speaker(m,-4.5*sin(a),7.2,-4.5*cos(a),a,6,color,beat)
  speaker(m,-4.5*sin(a),16.8,-4.5*cos(a),a,3.34,gilt,1-beat)
}

function deck(m,color,beat) {
  base(m,2,21,5,23,ebony)
  m.box(0,4.6,0,21.3,.75,23.3,color)
  const n=m.detail ? 20 : 10
  m.rod(-1,4.95,0,-1,5.9,0,9,ebony,n)
  m.rod(-1,5.85,0,-1,6.12,0,3.5,pink,n)
  m.rod(-1,6,0,-1,7,0,.48,gilt,6)
  const a=m.t*.047+m.i
  m.box(-1+sin(a)*5.9,5.97,cos(a)*5.9,.48,.12,4.9,milk,a)
  if (!m.near) return
  m.rod(8,4.8,8,8,8,8,1.55,tin,10)
  m.rod(8,8,8,6,8,-1,.36,milk,8)
  m.rod(6,8,-1,3.8,7.09,-2,.36,tin,8)
  m.box(3.6,6.66,-2,1.75,1.5,1.3,gilt,.46)
  for (let i=0;i<10;i++) {
    const active=i<beat*10
    m.box(i*1.4-6.3,5,-10.2,1,.58,1.8,active ? blue : violet)
  }
}

function synth(m,color,beat) {
  const n=m.near ? 12 : 6
  base(m,3,16,7,29,ebony)
  m.box(0,6.6,0,16.6,.69,29.6,color)
  m.box(0,10,6,16,6.5,13,graphite)
  for (let i=0;i<n;i++) {
    const x=14*(i+.5)/n-7
    m.box(x,7-.36*Math.max(0,sin(.12*m.t+i*2)),-7,13/n,.91,11,milk)
    if (m.near && i%7!==2 && i%7!==6) m.box(x+.6,7.74,-5,.66,1.26,6.7,ebony)
  }
  if (!m.near) return
  for (let i=-2;i<=2;i++) {
    const a=sin(i+m.t*.033)
    m.rod(i*3,13.2,2,i*3,14.66,2,1.17,tin,8)
    m.box(i*3+sin(a)*.56,14.75,2+cos(a)*.56,.23,.24,1.18,ebony,a)
    m.box(i*3,10+beat, -.56,1,1,.35, i%2 ? color : gilt)
  }
}

const speakers=[stack,deck,synth]
export function vinyl(m) {
  const beat=Math.max(0,cos(m.t*.214+m.i*.23))**3
  speakers[mod(m.i,speakers.length)](m,m.i%2 ? pink : blue,beat)
}

function stylus(m,s) {
  // Fixed roadside pivot, sliding pickup head. The counterweight points
  // opposite the arm, even as the needle sweeps across the far lane.
  const side=s.side, x=side*13-m.x, r=s.radius*roadHalfWidth
  const scale=3/Math.hypot(x,7)
  const n=m.near ? 10 : 6
  m.rod(x,-3,7,x,8,7,2.6,ebony,n,1.6)
  m.rod(x,7.74,7,x,9.5,7,2.24,pink,n)
  m.rod(x+scale*x,9,7+scale*7,0,7,0,.55,tin,n)
  m.rod(x+scale*x,9,7+scale*7,x,8.7,7,1.3,violet,n)
  m.rod(0,7.1,0,0,3.7,0,.31,milk,n)
  m.box(0,3.32,0,r*2,1.7,2.54,ebony)
  m.box(0,2.36,0,r*1.9,.44,2.32,pink)
  m.rod(0,2.16,0,0,.02,0,r*.77,gilt,n,.17)
  if (!m.near) return
  m.glow(0,.22,0,1.8,pink,.78)
  for (let i=0;i<7;i++) {
    const f=mod(m.t*.082+i/7,1)
    const x=sin(i*2.13)*f*1.85
    m.rod(x,.2+f*.6,-f*2,x*1.2,.42+f*.6,-f*2-.41,.075,gilt,4,.025)
  }
  for (const q of sides) m.box(q*r*.5,3.27,-1.35,.32,1.27,.17,gilt,0,0,-.56)
}

const grooveBands=[0,.18,.2,.34,.355,.53,.55,.71,.73,.88,.935,.99,1]
const farBands=[0,.2,.88,1]
const platterKey=Symbol('record surface')
const platterRows=()=>({vertices:[],previous:[],sheen:[],label:[]})
function record(m,s,color) {
  const n=24
  const angle=platterAngle(m.w,s,m.t), sa=sin(angle), ca=cos(angle)
  const bands=m.near ? grooveBands : farBands
  const ring=unitRing(n)
  const {vertices,previous,sheen,label}=projectionPool(m.draw.quad,platterKey,platterRows)
  const vertex=(i,r,h,row)=>{
    const [u,v]=ring[i]
    return m.world.at(m.d+platterRadius*r*u,platterRadius*r*v,h,vectorAt(vertices,row*(n+1)+i))
  }
  // Keep the mesh stationary on the road. Spin the record label and
  // highlights through that mesh so the outer edge never wobbles.
  for (let i=1;i<=n;i++) {
    const [u,v]=ring[i]
    const light=u*ca+v*sa
    label[i]=colorMix(violet,color,clamp(.5+light*2,0,1))
    sheen[i]=Math.min(1,Math.abs(light))**26
  }
  for (let j=0;j<bands.length;j++) {
    const r=bands[j]
    const narrow=j>0 && r-bands[j-1]<.042
    let p, q
    for (let i=0;i<=n;i++) {
      const a=vertex(i,r,.087,j%2)
      if (i && j) {
        const tone=narrow ? 0x505476 : j%3 ? ebony : 0x241f47
        const ink=r<=.2 ? label[i]
          : r===1 && m.near ? tin : r>=.93 ? (i%2 ? color : ebony)
          : colorMix(tone,0x7b85c4,sheen[i])
        m.draw.quad(q,previous[i],a,p,ink)
        if (r===1) m.draw.quad(p,a,vertex(i,1,-.85,2),vertex(i-1,1,-.85,2),violet)
      }
      q=previous[i]
      previous[i]=p=a
    }
  }
  m.rod(-m.x,.072,0,-m.x,.28,0,.54,tin,8)
  for (let i=0;i<3;i++) arrow(m,0,.157,-i*2,s.radius*roadHalfWidth*.88,i===0 ? milk : color)
}

export function vinylAction(m,s,state) {
  if (s.kind==='needle') {
    if (m.role) stylus(m,s)
    return
  }
  const color=platterRPM(m.w,s)>platterBaseRPM ? pink : blue
  if (s.kind==='platter') {
    record(m,s,color)
    return
  }
  const h=switchPad(m,s,color,!!state && !m.role)
  const angle=platterAngle(m.w,s,m.t)
  const r=s.radius*roadHalfWidth*.74
  m.rod(0,h,0,0,h+.42,0,r,ebony,m.near ? 16 : 8)
  m.box(sin(angle)*r*.54,h+.45,cos(angle)*r*.54,.24,.08,r*.89,milk,angle)
  if (m.near) {
    m.rod(0,h+.41,0,0,h+.56,0,r*.27,color,8)
    m.glow(0,h+.59,0,r*.82,color,.55)
  }
}
