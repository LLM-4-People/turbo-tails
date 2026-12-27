import { mod, sides, smooth, tau } from './math.js'
import { roadHalfWidth } from './branches.js'
import { housePhase, houseScale } from './house-scale.js'
import { catReach } from './play-house.js'
import { siteState } from './world-state.js'
import { unitRing } from './mesh.js'
import { bankPoint } from './environment.js'

const { sin, cos } = Math
const cream = 0xfff1c8, porcelain = 0xfffcf0, nectarine = 0xff9927, yolk = 0xffd65a
const coral = 0xfa4053, cherry = 0xbb1635, shell = 0xffad9a, mint = 0x37dabb, pool = 0x21adc9
const leaf = 0x42a822, lime = 0x9add35, stem = 0x157657, violet = 0x945be9, ink = 0x251f41
const copper = 0xbc5728, timber = 0xa95137, honey = 0xffba65, brass = 0xd08b29, oak = 0x613947
const chrome = 0xe8f9ff, steel = 0x93bacd, iron = 0x456080, shadow = 0x263655, glow = 0x96ffff

// A shared wheel-thrown profile keeps the glaze, lip and inside of each
// vessel connected at every viewing angle. Rows contain height, radius
// and the finish on the surface leading to the next row.
function turned(m, x, z, profile, n = m.detail ? 16 : 8) {
  const ring = unitRing(n)
  for (let i = 0; i < n; i++) {
    const [az,ax] = ring[i], [bz,bx] = ring[i+1]
    let left, right
    for (let k = 0; k < profile.length; k++) {
      const [y, r] = profile[k]
      const l = [x + ax*r, y, z + az*r], h = [x + bx*r, y, z + bz*r]
      if (k) m.panel(left, right, h, l, profile[k-1][2])
      left = l
      right = h
    }
  }
}

// The same pinwheel joint drives the dishwasher, cooling fans and drain.
// Each blade pitches up along one edge and finishes with a return lip.
function rotor(m, x, y, z, r, a, count, color, upright = false) {
  for (let j = 0; j < count; j++) {
    const angle = a + j * tau / count
    const u = cos(angle)*r, v = sin(angle)*r
    const point = (s, t, h) => {
      const d = s*v + t*u
      return upright ? [x+s*u-t*v, y+d, z-h] : [x+s*u-t*v, y+h, z+d]
    }
    const A = point(.10, -.06, 0), B = point(.92, -.18, 0)
    const C = point(.93, .04, .14*r), D = point(.12, .10, .065*r)
    m.panel(A, B, C, D, color)
    m.panel(D, C, point(.95, .17, .04*r), A, pool)
  }
}

const mug = [[-1,4,0x118c97],[.7,4.4,pool],[1.8,5.4,mint],[12,5.9,cream],[13,5.8,porcelain],
  [13,5.2,cream],[11.7,5.1,0x5c2d20],[11.7,0]]
function coffee(m) {
  turned(m, 0, 0, mug, m.near ? 16 : 6)
  // A bent porcelain strap, with both ends buried in the mug.
  let x = 4.2, y = 3.2
  const count = m.detail ? 5 : 3
  for (let j = 1; j <= count; j++) {
    const a = j*tau/(2*count), u = 4.2+5.3*sin(a), v = 7-3.8*cos(a)
    m.rod(-m.side*x, y, 0, -m.side*u, v, 0, .84, mint, m.detail ? 6 : 3)
    x=u
    y=v
  }
  if (!m.detail) return
  for (let i = 0; i < 5; i++) {
    const a = i*tau/5, dx = sin(a), dz = cos(a)
    m.ball(5.55*dx, 8, 5.55*dz, .75, .85, .75, cream, 5)
  }
  for (let j = 0; j < 3; j++) {
    const f = mod(.007*m.t + j/3, 1)
    const x = sin(f*7 + j)*1.4, y = 12 + f*7
    m.panel([x-1,y,0], [x,y+1,-1], [x+.9,y+3,0], [x-.7,y+2,.8], cream, .38*sin(f*tau/2))
  }
}

// Gathered gingham curtains pull away at the centre to reveal the sky.
// The wooden frame is set behind the countertop and misses the mug handle.
function windowFrame(m) {
  if (m.preview || m.island) return
  const x = 11*m.side, top = 25
  const glass=x+m.side*.19
  m.panel([glass,7,-14.7],[glass,top,-14.7],[glass,top,14.7],[glass,7,14.7],0x9ce4ff,.51)
  m.panel([x,-2,-14.7],[x,7,-14.7],[x,7,14.7],[x,-2,14.7],honey)
  if (m.near) m.box(x,7,0,1.65,.83,30,cream)
  m.box(x,top,0,.83,.89,31,cream)
  for (const k of sides) {
    m.box(x,11.94,k*14.8,.74,26.4,.77,honey)
    const n=m.near ? 7 : 2
    const edge = (i,h,z) => [x-m.side*(.63+.59*(i%2)),h,z*k]
    let a=edge(0,top,2.6), b=edge(0,13,10.8), c=edge(0,2.5,8.6)
    for (let i=1;i<=n;i++) {
      const f=i/n
      const p=edge(i,top,2.6+12*f), q=edge(i,13,10.8+3.6*f)
      const t=edge(i,2.3+.18*cos(i*3),8.6+6*f+.64*sin(.03*m.t)*sin(f*tau*.5))
      const color=i%2 ? coral : cream
      m.panel(a,p,q,b,color)
      m.panel(b,q,t,c,color)
      a=p
      b=q
      c=t
    }
    if (m.near) m.box(x-m.side,13,k*12.7,1.33,.79,4.46,yolk)
  }
  if (m.detail) m.box(x,17.52,0,.59,.55,29.3,cream)
}

function toasterShell(m) {
  if (!m.near) {
    m.box(0,4,0,14,10,14,coral)
    m.box(0,9,0,14,1,14,steel)
    return
  }
  // Rounded steel crown flows into the enamel along one continuous rim.
  const n=m.detail ? 4 : 2
  const edge=(i,j) => {
    const a=(i+j/n)*tau/4, mid=(i+.5)*tau/4
    return [5.42*Math.sign(cos(mid))+1.58*cos(a),5.42*Math.sign(sin(mid))+1.58*sin(a)]
  }
  let [x,z]=edge(3,n)
  for (let i=0;i<4;i++) for (let j=0;j<=n;j++) {
    const [u,v]=edge(i,j)
    m.panel([x,.75,z],[x,8.6,z],[u,8.6,v],[u,.75,v],coral)
    const a=[x*.94,9.5,z*.94], b=[u*.94,9.5,v*.94]
    m.panel([x,8.6,z],a,b,[u,8.6,v],steel)
    m.panel(a,[0,9.5,0],[0,9.5,0],b,chrome)
    x=u
    z=v
  }
}

function breakfast(m) {
  const bread = 0xffcc78, crumb = 0xffe7ad
  toasterShell(m)
  m.box(0,.36,0,14.2,1.21,14.2,cherry)
  // Two slices leave the toaster at different times and settle at the slots.
  for (const s of sides) {
    const x=s*3.1, lift=Math.max(0,sin(m.t*.032+s*.35+m.i)-.41)
    const y=8.7+16*lift
    m.box(x,9.5,0,3.91,.18,12,ink)
    m.box(x,y,0,2.67,9.6,9,copper)
    m.box(x,y+.1,0,2.89,9.1,8.35,bread)
    m.ball(x,y+4.03,0,1.76,2.45,5.25,honey,m.detail ? 8 : 5)
    if (m.near) m.box(x,y+.6,0,2.92,7.6,7.1,crumb)
  }
  if (m.near) {
    m.rod(0,4,-7,0,4,-7.6,2.3,iron,9)
    m.rod(0,4,-7.5,0,4,-8,1.9,chrome,9)
    m.box(0,4.8,-8.01,.22,1.5,.14,ink)
    m.box(-7*m.side,4.7,0,.31,6,1.3,ink)
    m.box(-7.83*m.side,4.7+2.5*sin(m.t*.032+m.i),0,1.82,1.12,3.42,chrome)
    if (m.detail) for (let j=0;j<4;j++) m.box(4,3+j,-7,.8,.43,.13,j===0 ? mint : cherry)
  }
}

function wash(m) {
  m.box(0,2,0,15,5,19,iron)
  m.box(0,4.3,0,15.2,.5,19.3,chrome)
  const front = -m.side
  for (let j = 0; j < 4; j++) {
    const offset = -6.9 + 4.6*j
    m.rod(0,11,offset,0,11,offset+1,7.1,porcelain,m.detail ? 9 : 5)
    if (m.detail) {
      m.rod(0,11,offset-.51,0,11,offset,5.9,steel,8,6.4)
    }
  }
  if (!m.near) return
  m.box(front*7,6.2,0,.6,.65,19,steel)
  for (let k=-2;k<=2;k++) m.rod(front*5,4,k*4,front*7,10,k*4,.25,iron,4)
  m.rod(0,16,0,0,20,0,1.2,steel)
  rotor(m,0,19,0,10,.032*m.t,3,mint)
}

function stairwell(m) {
  for (let j = 0; j < 4; j++) {
    const h = 3.1+3.6*j, z = j*6-8
    m.box(0,h*.5-1,z,17,h+2,6,timber)
    m.box(0,h,z-.2,17.6,.75,6.4,honey)
    m.box(-m.side*8,h+4.2,z,1,8,1,cream)
  }
  m.rod(-m.side*8,11.2,-9, -m.side*8,23.2,11,.84,oak,5)
  if (!m.detail) return
  // The pull-along engine rests on a tread, puffing little steam rings.
  const z = 4, h = 12.75
  m.box(0,h,z,6.4,3.1,5.3,coral)
  m.box(0,h+2.5,z+1.7,5,4,3,mint)
  m.rod(0,h+1,z-1.2,0,h+4.6,z-1.2,.81,yolk,6,1.1)
  for (let j=0;j<3;j++) {
    const f = mod(m.t*.008 + j/3,1)
    m.glow(-f*4, h+5+6*f, z-1, 3.1*f+.8, cream, .42*(1-f))
  }
  for (const s of sides) for (const k of sides) {
    const x = s*3
    m.rod(x,h-1,z+k*1.5,x+s*.6,h-1,z+k*1.5,1.1,ink,7)
  }
}

function lounge(m) {
  // High back and rolled arms on the room's far side, facing the race.
  const pad = -m.side, velvet=0xb93576
  m.box(0,2.2,0,13,5.6,21,velvet)
  m.box(-5*pad,8,0,4,10,22,coral)
  for (const s of sides) {
    m.box(0,5.8,s*10,14,5.5,3.2,coral)
    m.box(pad,5.75,s*4,9,2,7.94,0xf95e77)
    if (m.near) {
      m.rod(-6*pad,8.1,s*10,7*pad,8.1,s*10,1.8,shell,8)
      m.box(-1.5*pad,9.2,s*5.3,3,5.7,5.8,s<0 ? yolk : mint,0,.17*s,-pad*.18)
    }
  }
  if (!m.detail) return
  for (let j=-2;j<=2;j++) m.ball(-2.9*pad,10.5,j*3.6,.22,.35,.35,velvet,5)
  // A striped ball rolls on the rug.
  const turn=.025*m.t+m.i, x=9*pad, z=6*sin(turn)
  m.ball(x,2.3,z,2.5,2.5,2.5,yolk,8)
  m.rod(x,2.3+2.2*cos(turn),z+2.2*sin(turn),x,2.3-2.2*cos(turn),z-2.2*sin(turn),1.24,pool,8)
}

// A curved lamina has a spine, upper wings, a keel and sealed tips.
// The same geometry gives the orange a leaf and the flowers raised veins.
export function blade(m, x, y, z, dx, dy, dz, lift, width, upper, lower) {
  const mag = width / (Math.hypot(dx, dz) || 1)
  const px = mag*dz, pz = -mag*dx
  const base = [x,y,z], tip = [x+dx, y+dy, z+dz]
  const cx = x+dx*.48, cy = y+dy*.48+lift, cz = z+dz*.48
  const mid = [cx,cy+width*.25,cz], keel = [cx,cy-width*.25,cz]
  for (const s of sides) {
    const edge = [cx+px*s,cy,cz+pz*s]
    // Hinge along the width on the stream's 0–2 diagonal.
    m.panel(mid,tip,edge,base,upper)
    m.panel(edge,tip,keel,base,lower)
  }
}

function citrus(m, x, y, z, r, angle, color) {
  const dx = sin(angle), dy = cos(angle)
  m.ball(x,y,z,r,.97*r,r,color,m.detail ? 10 : 6)
  const u=x+r*dx, v=y+r*dy
  m.rod(x+.75*r*dx,y+.75*r*dy,z, u+.18*r*dx,v+.18*r*dy,z,.058*r,stem,4)
  blade(m,u,v,z,-.85*r*dy,.85*r*dx,.18*r,.23*r,.35*r,lime,leaf)
  if (m.detail) {
    m.glow(x-.38*r,y+.44*r,z-.85*r,r*.41,cream,.48)
    for (let j = 0; j < 7; j++) {
      const s = (j-3)*.2
      const xx = .33*dx+dy*s, yy=.33*dy-dx*s
      m.ball(x+r*xx,y+r*yy,z-r*Math.sqrt(1-xx*xx-yy*yy),.033*r,.032*r,.025*r,honey,4)
    }
  }
}

function fruit(m) {
  turned(m,0,0,[[-2,4.6,pool],[1,4.6,mint],[4.8,8,cream],[5.6,8.2,porcelain],[5.6,0]])
  citrus(m,.4,8.4,0,5.8,-.31,nectarine)
  if (m.near) for (const s of sides) m.ball(s*4.5,6.6,-3.6,2.9,2.9,3,s>0 ? coral : lime,7)
}

function soap(m) {
  const color = m.i % 3 ? mint : pool
  turned(m,0,0,[[-1,4,color],[9,4,color],[11,2,cream],[12,2,coral],[14,2,cherry],[14,0]])
  m.box(0,14.8,0,1.87,2.2,1.87,cherry)
  const lift = .5+.5*cos(.057*m.t+m.i)
  m.box(-1*m.side,15.5+lift,0,6.5,1.3,2.04,coral)
  if (!m.near) return
  m.ball(0,5,-3.9,2.25,3,.29,porcelain,7)
  for (let j = 0; j < (m.detail ? 6 : 3); j++) {
    const k = mod(.003*m.t+j*.22,1)
    const x = -m.side*(4.1+2.5*k+sin(7*k+j))
    const r = (1+.6*cos(4*j))*sin(k*tau*.5)
    if (r > .05) {
      m.ball(x,15+8*k,0,r,r,r,j%2 ? pool : mint,5)
      m.glow(x-.4*r,15+8*k+.48*r,-.75*r,r,chrome,.9)
    }
  }
}

function blocks(m) {
  for (let j = 0; j < 6; j++) {
    const x=j<3 ? -2.8: 2.8, y=2.3+5.2*(j%3), z=sin(m.i+j)
    m.box(x,y,z,5.2,5.2,5.2,[coral,pool,yolk,mint,nectarine,violet][j], .07*sin(j*4))
    m.box(x,y,z-2.5,4.4,4.4,.6,cream)
    if (m.detail) {
      const r=j%3
      for (let i=0; i<=r; i++) {
        const offset=1.35*(i-.5*r)
        m.rod(x+offset,y+.63*offset,z-2.74,x+offset,y+.63*offset,z-2.9,.55,oak,6)
      }
    }
  }
}

function tv(m) {
  const match = sin(.044*m.t)
  const d = -4.5
  m.box(0,7,0,18,16,8,pool)
  m.box(0,7.4,d,16,11.8,1,shadow)
  for (const s of sides) {
    const ax = 4*s
    m.rod(0,14,0,ax,22,0,.24,steel,4)
    m.box(7*s,7.4+s*match*3,d-.6,.53,2.7,.25,cream)
    if (m.near) m.ball(ax,22,0,.6,.6,.6,coral,5)
  }
  m.box(match*6.76,7.4+sin(m.t*.062)*2.9,d-.6,.75,.75,.3,yolk)
  if (m.detail) for (let j=0;j<6;j++) m.box(0,3+j*1.8,d-.56,.22,.75,.2,steel)
}

const morning = [breakfast,fruit,coffee,breakfast,coffee,fruit]
export function tiny(m) {
  const phase = housePhase(m.w.track,m.d)
  if (phase === 'kitchen') {
    const model = morning[mod(m.i,morning.length)]
    if (model!==breakfast) windowFrame(m)
    model(m)
  } else if (phase === 'dishwasher') (m.i%3 ? wash : soap)(m)
  else if (phase === 'stairs') (m.i%2 && !m.island ? stairwell : blocks)(m)
  else [lounge, tv, blocks][mod(m.i,3)](m)
}

export const catBaseX = 17.6, catBaseZ = 4
const socketRings = [[1.57,4.98,ink],[1.46,5.92,porcelain],[1.19,6.21,0x1fceb0],[.88,6.41,0x190e29],[0,6.5]]

// Only the striking paw enters the lane.
function tabby(m,s) {
  const k=s.side, t=m.t, reach=catReach(m.w,s)
  const flick=sin(tau*.5*reach), breath=sin(t*.04)
  const base=catBaseX*k-m.x, floor=bankHeight(m,catBaseX*k)
  const x=base-k*(2.8+reach), y=floor+9.75+.16*breath-1.1*reach-.69*flick
  const detail=m.detail && Math.abs(m.p.d-s.d)<68
  const fur=0xf58128, stripe=0xad3720, n=detail?10:m.near?8:5
  const yaw=k*(.22+.052*sin(t*.023))+.015*x*reach, c=cos(yaw), a=sin(yaw)
  function face(u,v,z,p=[]) {
    p[0]=x+u*c-z*a
    p[1]=y+v
    p[2]=-z*c-u*a
    return p
  }
  const head=(u,v,z,rx,ry,rz,color,steps=n)=>m.ball(...face(u,v,z),rx,ry,rz,color,steps)
  m.matte=true
  m.ball(base,floor+4,catBaseZ,6.4,6.7+.15*breath,7,fur,n)
  m.ball(x,y,0,6,5.2,6,nectarine,detail?24:m.near?16:10)
  const blink=smooth((cos(t*.042+s.id)-.969)*34)
  const open=(1-.94*blink)*(1-.35*flick)
  for (const h of sides) {
    const u=x+4.15*h, v=u+h*(.85+.38*cos(t*.072+h)+flick)
    const top=y+7.77-.9*flick
    m.rod(u,y+2.3,0,v,top,.15,2.38,fur,n,.53)
    if (m.near) {
      m.ball(v,top,.15,.55,.56,.55,fur,6)
      m.rod(u,y+2.7,-.91,v,top-.42,-.21,1.45,shell,7,.11)
    }
    head(h,-1.58,5.42,1.82,1.36,1.27,cream,detail?14:n)
    const gaze=h*2.22-.12*k*reach
    if (!m.near) {
      head(gaze,.19,5.48,.87,1.12*open,.8,ink)
      continue
    }
    // Two reusable rows sweep the socket through a blink.
    let prior, row=[]
    for (const [u,v] of unitRing(detail?20:12)) {
      for (let j=0;j<socketRings.length;j++) {
        const [r,d]=socketRings[j]
        row[j]=face(gaze+r*u,.19+1.13*r*v*open,d-h*.32*r*u,row[j])
      }
      if (prior) for (let j=0;j<row.length-1;j++)
        m.panel(row[j],prior[j],prior[j+1],row[j+1],socketRings[j][2])
      const swap=prior
      prior=row
      row=swap??[]
    }
    m.matte=false
    head(gaze-.24,.19+.48*open,6.53,.29,.3*open,.19,porcelain,8)
    head(gaze+.31,.19-.47*open,6.48,.14,.14*open,.15,mint,5)
    for(let j=-1;j<=1;j++)
      m.rod(x+h*2.08-6*a,y-1.66,-6*c-h*2*a,x+h*6.72-5*a,y-1.5+j*.78+.24*breath,-5*c-h*6*a,.064,cream,3,.024)
    m.matte=true
  }
  m.matte=false
  head(0,-1.02,6.59,.66,.46,.44,0x9d2038,m.near?8:4)
  if (m.near) head(0,-5,2.39,1,1.11,1,yolk,8)
  m.matte=true
  if (m.near) {
    head(0,-2.52,5.7,.9,.67+.32*reach,.46,ink,8)
    head(0,-2.82-.26*reach,6,.53,.32,.21,coral,6)
  }
  // The elbow lifts first, then the wrist drops into the locked lane.
  const paw=(base-k*3)*(1-smooth(reach/.82)), height=1.19+(1-reach)*(2.75+3.4*flick+floor)
  const elbow=base-k*(2.12+4.28*reach), joint=3.68+1.56*flick-.6*reach
  m.rod(base,5,2,elbow,joint,.72,2.55,fur,n,1.87)
  m.ball(elbow,joint,.72,1.89,1.88,1.88,fur,n)
  const arm=q=>[elbow+(paw-elbow)*q,joint+(height+.31-joint)*q,.72*(1-q)]
  let start=0
  for (const q of m.near?[.57,.72,1]:[1]) {
    m.rod(...arm(start),...arm(q),1.86-.84*start,q===.72?stripe:fur,n,1.86-.84*q)
    start=q
  }
  const width=roadHalfWidth*s.radius
  m.ball(paw,height,0,width,1.23,1.82,cream,n)
  if (!m.near) return
  for (let j=-1;j<=1;j++) {
    const dx=j*width*(.51+.09*reach)
    m.ball(paw+dx,height-.17,-1.26+.23*j*j,width*.35,.97,.95,porcelain,detail?8:6)
    const z=3.46-.2*j*j
    m.rod(...face(j*1.42,4.14,z),...face(j*1.22,2.6,5.18-.14*j*j),.46,stripe,6,.07)
    m.ball(base+1.5*k+1.31*j,floor+.97,-4.19+.3*j*j,1.08,.95,1.07,porcelain,7)
  }
  m.rod(base+k,floor+4,0,base+1.5*k,floor+1.4,-2.8,1.93,fur,8,1.61)
  m.ball(base+1.5*k,floor+1.21,-2.89,2.58,1.37,2.21,cream,n)
  if (!m.detail) return
  // The tail flick starts at the haunch and travels toward the pale tip.
  let tx=base+4.1*k, ty=4, tz=5
  for (let i=1;i<=6;i++) {
    const phase=t*.047+i*.54
    const u=base+k*(4+1.25*i+.06*i*i*sin(phase))
    const v=4+1.67*i+.19*i*cos(phase)
    const w=5+.7*i
    m.rod(tx,ty,tz,u,v,w,1.15,i===6 ? cream : i%2 ? stripe : fur,5,1)
    tx=u
    ty=v
    tz=w
  }
  m.ball(tx,ty,tz,1,1,1,cream,6)
}

function dominoes(m,s,state,r) {
  const width=1.42*r, height=1.68*width
  const d=m.d, x=m.x, step=height*.93
  for (let j=0;j<5;j++) {
    // Sample the road again at every hinge to follow banks and crests.
    const f=state ? smooth((m.t-state-j*4)/14) : 0
    const z=d+j*step, pitch=1.558*f
    const center=z+height*.5*sin(pitch)
    m.place(center,x)
    const grade=(m.world.at(center+1,x,0)[1]-m.world.at(center-1,x,0)[1])*.5
    const angle=pitch-Math.atan(grade)*f
    const y=.27+height*.5*cos(pitch)
    m.box(0,y,0,width,height,.43,j%2 ? coral : yolk,0,angle)
    if (m.detail || j===0) {
      const dy=cos(angle), dz=sin(angle)
      m.box(0,y+.223*dz,-.223*dy,width*.91,.058,.025,ink,0,angle)
      for (const k of sides) {
        const count=k>0 ? 1 : 1+j%3
        for (let n=0;n<count;n++) {
          const u=(n-.5*(count-1))*width*.25
          const h=k*height*.24+.75*u, cy=y+dy*h, cz=dz*h
          m.rod(u,cy+.2*dz,cz-.2*dy,u,cy+.24*dz,cz-.24*dy,width*.095,ink,m.detail?6:4)
        }
      }
    }
  }
  m.place(d,x)
  if (m.role!=='shortcut') return
  // Continue the fallen pips through the rest of the speed lane.
  const start=step*5+1.2, end=Math.min(s.span,s.clear)
  for (let z=start;z<end;z+=3.8) {
    const point = (u,v) => m.world.at(d+z+v,x+u,.119)
    for (const k of sides) {
      const u=k*r*.69
      m.draw.quad(point(u-.33,0),point(u,.58),point(u+.33,0),point(u,-.58),mint,-1)
    }
  }
}

function spoon(m,r,age) {
  const lift = age>=0 ? 1-smooth(age/75) : 0
  const tilt = .13+lift*.62, n=m.near ? 16 : 8
  const ring = unitRing(n), pivot=-.82*r
  m.box(0,.19,-3.84,.57*r,.29,4.43,steel)
  m.ball(0,.21,-5.76,.44*r,.19,.87,chrome,6)
  const point = (j,f,y) => {
    const [x,z]=ring[j], reach=r*1.34*(1+z*f)
    return [x*r*f,y+tilt*reach*.56,pivot+reach*cos(tilt*.48)]
  }
  for (let i=0;i<n;i++) {
    const k=i+1
    const a=point(i,1,.37), b=point(k,1,.37)
    const u=point(i,.84,.34), v=point(k,.84,.34)
    m.panel(a,b,v,u,porcelain)
    m.panel(u,v,point(k,0,.11),point(i,0,.11),chrome)
    m.panel(a,point(i,0,-.08),point(k,0,-.08),b,steel)
  }
  if (m.near) m.glow(...point(3,.82,.42),1,chrome,.68)
}

function waterJets(m,s,r) {
  // Hollow elbow on the bank. The last section of each spray reaches
  // the moving contact strip, leaving a clear line on the opposite side.
  const x=s.side*12.2-m.x
  m.rod(x,-2,0,x,6.8,0,.74,steel,6)
  m.rod(x,6.5,0,x*.79,6,0,.61,chrome,6,.9)
  m.rod(x*.79,6,0,x*.68,5.8,0,.98,pool,5)
  if (m.w.perils==='off' && s.kind==='jets') return
  for (let i=-1;i<=1;i++) {
    let px=x*.72, py=5.8
    for (let j=1;j<=3;j++) {
      const u=j/3, dy=5.8-5.6*u*u, dx=x*.72*(1-u)+.7*r*i*u
      m.rod(px,py,i*.2,dx,dy,i*.2,.13,i ? 0x8be7ff : chrome,3,.16)
      px=dx
      py=dy
    }
  }
  if (m.near) for (let j=0;j<9;j++) {
    const f=mod(m.t*.04+j*.36,1)
    m.ball(r*f*sin(j*5),.1+f*(1-f)*4,f*cos(j*4),.12,.19,.12,chrome,4)
  }
}

export function tinyAction(m,s,state) {
  const age=state ? m.t-state : -1, r=roadHalfWidth*s.radius
  switch (s.kind) {
    case 'spoon': return spoon(m,r,age)
    case 'orange':
      verge(m,r)
      // Roll without sliding, including the moment the spoon releases it.
      return citrus(m,0,r,0,r,(m.x-s.x*roadHalfWidth)/r,nectarine)
    case 'jets': return waterJets(m,s,r)
    case 'steps':
      for (let j=0;j<4;j++) {
        m.box(0,.105+j*.119,j-2.2,2*r,.21+.238*j,1,honey)
        m.box(0,.18+.238*j,j-2.61,2*r,.09,.18,j%2 ? coral : cream)
      }
      break
    case 'domino': return dominoes(m,s,state,r)
    case 'cat':
      try { tabby(m,s) } finally { m.matte=false }
  }
}


// A raised centre crease, two folded edges and a taper keep each petal
// legible from below as the flower nods over a miniature racing line.
export function blossom(m, x, y, tilt, color, pollen=true) {
  const n = m.detail ? 16 : 10
  const ring = unitRing(n)
  const u = sin(tilt), v = cos(tilt)
  for (let j=0;j<n;j++) {
    const [a,b] = ring[j]
    const point = (r, w, t) => [x+a*r-b*w, y+v*(b*r+a*w)+t*u, u*(b*r+a*w)-t*v]
    const base = point(2,0,0), tip = point(8+.53*sin(j*4),0,.9)
    const peak = point(5.5,0,1), keel = point(5.5,0,-.3)
    for (const k of sides) {
      const lip = point(5.5,k*20/n,.35)
      m.panel(base,peak,tip,lip,j%3 ? color : honey)
      m.panel(base,lip,tip,keel,nectarine)
    }
  }
  m.ball(x,y,0,3.65,3.54,1.91,copper,m.detail ? 10 : 6)
  if (!m.detail || !pollen) return
  // Pollen spirals around the seed head.
  for (let j=1;j<=12;j++) {
    const r=.85*Math.sqrt(j), d=j*2.4
    m.ball(x+r*sin(d),y+r*cos(d),-1.86*Math.sqrt(1-r*r/14),.4,.43,.35,j%3 ? brass : oak,4)
  }
}

function sunflower(m) {
  const sway = sin(m.i*3.07+m.t*.026)
  const x = sway*1.55, y = 17+2*cos(m.i*4)+.36*sway
  m.rod(0,-1,0,x,y,0,1.07,leaf,m.detail ? 9 : 4,.69)
  for (const k of sides) {
    const h = (y/2+k*3)
    blade(m,x*h/y,h,0,k*9,5.1+sway*k,-5.9,1.68,4.15,lime,stem)
  }
  blossom(m,x,y,.36+sway*.07,m.i%3 ? 0xff8b6d : yolk)
  if (m.detail) {
    const a=m.t*.05+m.i, dx=x+5*cos(a), dy=y+3*sin(a), dz=-6.3+sin(3*a)
    m.ball(dx,dy,dz,1.04,.8,.8,yolk,6)
    m.rod(dx-.27,dy,dz,dx+.23,dy,dz,.81,ink,7)
    for (const k of sides)
      blade(m,dx,dy+.3,dz,-.75,1+.73*sin(9*a),1.23*k,0,.62,chrome,steel)
  }
}

const cap = [[-1,2.65,cream],[1.5,2.27,porcelain],[9.5,1.76,shell],[8.3,7.6,cherry],
  [9.4,8.1,coral],[13.64,5.58,coral],[15.54,2.25,coral],[15.8,0]]
function toadstool(m) {
  turned(m,0,0,cap)
  if (!m.near) return
  for (let i=0;i<7;i++) {
    const a=i*tau/7, r=6.23
    m.ball(r*cos(a),12.14,r*sin(a),1.28,1.09,1.28,cream,m.detail ? 5 : 4)
  }
  m.ball(-.2,15.08,-2.17,1.65,.67,1.34,cream,6)
  for (const k of sides) {
    const r = 5.27*k
    blade(m,r,0,-3,1,4+.3*sin(m.t*.027+k),-2,.9,.95,leaf,stem)
  }
}

function ladybird(m) {
  const a=m.i+sin(m.t*.018+m.i)*.23
  for (let j=0;j<6;j++) {
    const f=a+j*tau/6
    blade(m,0,-.83,0,9*cos(f),10+6*cos(j*4.5),9*sin(f),3.1,3.5,j%2?leaf:lime,stem)
  }
  m.rod(0,-1,-1,1,10,-1,1.2,stem,5,.73)
  // The thorax and feet follow the bobbing crease.
  const arc=sin(m.t*.045+m.i), lift=.23*arc, y=15+lift
  blade(m,1,9.7,-1,-1,1,-12,.83+lift,6,lime,leaf)
  m.ball(0,y,-7,4,3,4.64,coral,m.detail?12:6)
  m.ball(0,y-.73,-10.36,2.73,1.93,2.46,ink,m.detail?8:5)
  if (!m.near) return
  m.rod(0,y+2.99,-8.38,0,y+2.48,-4.5,.25,ink,4)
  for (const k of sides) {
    const tip=k*(2.8+arc*.35)
    m.ball(k*1.22,y-.3,-12.5,.56,.66,.49,porcelain,6)
    m.ball(k*1.15+arc*.1,y-.35,-12.87,.31,.42,.22,ink,5)
    m.rod(k*1.32,y,-12,tip,y+2.5,-13.8,.19,ink,4)
    m.ball(tip,y+2.5,-13.8,.36,.36,.36,yolk,5)
    if (m.detail) for (let j=-1;j<=1;j++) {
      m.ball(k*(2.45+.4*j),y+2.23-.48*j*j,-7+j*2,.72,.58,.73,ink,5)
      m.rod(k*1.27,y-1.2,-7+j*2,.5+k*3,y-3.58-.33*j*j,-6.8+j*1.75,.2,ink,4)
    }
  }
}

function sprinkler(m) {
  // A brass swivel feeds both jets. At full reach the spray lands near
  // the roadside grass, leaving the racing line to the active hose.
  m.rod(0,-1,0,0,2,0,5.35,pool,7,4)
  m.rod(0,2,0,0,10,0,1.72,brass,6,1)
  m.rod(0,8.75,0,0,11,0,1.84,nectarine,6)
  for (const s of sides) {
    const a=.035*m.t+m.i, x=s*cos(a), z=s*sin(a)
    m.rod(0,10,0,x*5,11,z*5,.72,mint,5,.92)
    m.rod(x*4.8,11,z*4.8,x*5.4,12.2,z*5.4,.99,brass,5)
    if (!m.near) continue
    for (let j=0;j<9;j++) {
      const q=mod(m.t*.012+j/9,1), t=a-q*.66
      const r=s*(5.45+6.25*q)
      const dx=cos(t)*r, dy=12.1+q*(30-42*q), dz=sin(t)*r
      m.ball(dx,dy,dz,.28,.56,.28,j%2?glow:pool,4)
      if (m.detail) m.glow(dx,dy,dz,.68,chrome,.36)
    }
  }
}

const can = [[-1,5,stem],[.6,5.8,mint],[10,5.8,pool],[10.55,6,cream],[10.85,5.5,iron],[10,5.3,shadow],[10,0]]
function wateringCan(m) {
  turned(m,0,0,can)
  m.rod(0,4,-4,0,13,-12,2,pool,m.detail?10:6,.89)
  m.rod(0,13,-12,0,14,-13,1,brass,m.detail?10:6,2.87)
  if (!m.near) return
  m.rod(0,14,-13,0,14.33,-13.33,2.91,honey,8)
  for (const sign of sides) m.rod(sign*5,9,0,sign*4.6,16,0,.74,steel,6)
  m.rod(-5.2,16,0,5.2,16,0,.84,coral,8)
  for (let j=0;j<8;j++) {
    const a=tau*j/8, y=14.3+1.47*cos(a)
    m.ball(2.07*sin(a),y,y-27.6,.31,.28,.31,ink,4)
  }
}

const gardenRooms = {
  leaves: [sunflower,ladybird,toadstool],
  hose: [wateringCan,sprinkler,ladybird,sprinkler],
  meadow: [toadstool,sunflower,ladybird,sunflower],
  lawn: [ladybird,sprinkler,sunflower],
}
export function garden(m) {
  const plants = gardenRooms[housePhase(m.w.track,m.d)]
  plants[mod(m.i,plants.length)](m)
}

// The wing envelopes are shared by the catch and the airborne carrier.
// Fore- and hind-wings hinge independently around the thorax.
const wings = [
  [[.05,.02],[.51,.47],[.92,.51],[1,.36],[.89,.03],[.47,-.12]],
  [[.05,.01],[.53,-.03],[.76,-.22],[.67,-.46],[.32,-.58],[.08,-.25]],
]
function monarch(m,y,r,beat,riding) {
  const detail = m.near && !riding
  for (const side of sides) {
    for (let wing=0;wing<2;wing++) {
      const a = (riding ? .45 : .66)+(riding ? .44 : .38)*sin(beat-.46*wing+side*.05)
      const x = cos(a)*side*r, h = sin(a)*r
      const cant=riding ? .12 : .67
      const point = (u,v,t=0) => [x*u, y+h*u+(t+v*cant)*r, r*v]
      const row=wings[wing], u=wing ? .39 : .58, v=wing ? -.25 : .21
      const top=point(u,v,.085), bottom=point(u,v,-.035)
      let start = point(...row[0])
      for (let j=1;j<=row.length;j++) {
        const [width,z] = row[j%row.length]
        const end=point(width,z)
        if (detail) {
          const edge = point(.78*width+.22*u,.78*z+.22*v,.0187)
          const [b,c] = row[j-1]
          const prev = point(.78*b+.22*u,.78*c+.22*v,.0187)
          m.panel(start,end,edge,prev,ink)
          m.panel(prev,edge,top,top,j%2 ? nectarine : coral)
        } else m.panel(start,end,top,top,j%3 ? nectarine : coral)
        m.panel(start,bottom,bottom,end,j%3 ? cherry : ink)
        start=end
      }
      if (detail) {
        const q=r*.095
        m.ball(...point(u,v,.095),q,.61*q,q,ink,5)
        m.glow(...point(u,v,.154),1.26*q,yolk,.93)
      }
    }
    if (detail) m.rod(0,y,.37*r,.16*r*side,y+.21*r,.55*r,.019*r,ink,3)
  }
  m.ball(0,y,0,.099*r,.096*r,r*.51,ink,detail?7:5)
}

export function gardenRide(m,age) {
  monarch(m,-.15,2.9+.57*smooth(age*6),age*16,true)
}

function rocketLeaf(m,r,age) {
  const lift = (age < 0 ? 0 : 1-smooth(age/40))
  const tip = 1+.26*sin(m.t*.064)+1.88*lift
  blade(m,0,.1,-6,0,tip,8,-.2,r,lime,stem)
  m.rod(0,.17,-6,0,tip+.17,2,.093,cream,4)
  if (!m.near) return
  for (const k of sides) for (let j=0;j<3;j++) {
    const t=.21+j*.17
    m.rod(0,.26+tip*t,t*8-6,k*r*(.65-.16*j),.1+tip*(t+.16),t*8-4.7,.066,leaf,3)
  }
}

// A parked mower or orange sits on the same bank mesh as the grass.
// The mower clears the rail during its short sidestep after a pea hit.
function bankHeight(m,x) {
  return m.world.layout ? bankPoint(m.world,m.d,x)[1]-m.world.at(m.d,x,0)[1] : 0
}

function verge(m,r) {
  const dx = Math.abs(m.x)-roadHalfWidth+r-.6
  if (dx<=0 || !m.world.layout) return
  const step=smooth(dx/(.64+2*r))
  const ground=bankHeight(m,m.x)
  m.place(m.d,m.x,ground*step+1.23*sin(step*tau*.5))
}

function mower(m,r) {
  verge(m,r)
  const idle=!m.role
  const y=.89+(idle ? 0 : .04*sin(.68*m.t))
  m.box(0,y,0,1.84*r,.64,4.2,idle?iron:cherry)
  m.box(0,y+.46,0,1.69*r,.5,3.54,idle?steel:coral)
  m.rod(0,y+.64,0,0,y+1.45,0,.53*r,shadow,m.near?9:5)
  m.rod(0,y+1.45,0,0,y+1.68,0,.47*r,idle?steel:nectarine,6)
  rotor(m,0,y+1.68,0,r*.43,idle ? 0 : .19*m.t,5,ink)
  for (const s of sides) {
    const x=s*r
    m.rod(x*.66,y+.35,1,x*.59,4.6,4.6,.101,iron,4)
    for (const k of sides) {
      m.rod(x*.69,.65,k*1.44,x,.65,k*1.44,.67,ink,m.near?8:4)
      if (m.near) m.rod(x,.65,k*1.44,x*1.06,.65,k*1.44,.35,steel,6)
    }
  }
  m.rod(-.66*r,4.6,4.6,.66*r,4.6,4.6,.22,ink,4)
  if (!m.near) return
  for (const side of sides) {
    const x=side*r*.72
    m.ball(x,y+.38,-1.88,.43,.27,.31,idle ? iron : yolk,6)
    if (!idle) m.glow(x,y+.43,-2.18,.64+.27*sin(.23*m.t),nectarine,.78)
  }
  if (idle) return
  for (let j=-2;j<=2;j++) m.box(j*.58,y,-2.11,.34,.36,.055,ink,0,0,-.28)
  for (let j=0;j<12;j++) {
    const q=mod(.032*m.t+j/12,1), x=-m.side*(r+q*2.4)
    m.box(x,.46+5*q*(1-q),sin(j*7)*q*3,.48,.082,.095,j%2?leaf:lime,j,j+q*5)
  }
}

// Project the full current onto the banked surface. Both the taper and
// the animation run in road metres, so a bend cannot detach the spray.
function stream(m,s,r) {
  const n=m.near?18:10
  const edge = (f,k) => m.world.at(s.d+f*s.span,m.x+r*k*(1-.83*f*f),k ? .072 : .143)
  let prev = edge(-1,0)
  const rim = [edge(-1,-1),edge(-1,1)]
  for (let j=1;j<=n;j++) {
    const f=2*j/n-1, mid=edge(f,0)
    for (let k=0;k<2;k++) {
      const p=edge(f,k?1:-1)
      m.draw.quad(prev,rim[k],p,mid,k?pool:mint,-1,undefined,.63-.35*f*f)
      rim[k]=p
    }
    prev=mid
  }
  if (!m.near) return
  for (let j=0;j<14;j++) {
    const f=2*mod(m.t*.0047+j/14,1)-1
    const x=.37*r*sin(j*5)*(1-f*f)
    const point=(u,v) => m.world.at(s.d+s.span*f+v,m.x+x+u,.21)
    m.draw.quad(point(-.13,0),point(0,1.75),point(.13,0),point(0,-1),glow,-1,undefined,.8*(1-f*f))
  }
}

export function gardenAction(m,s,state) {
  const r=roadHalfWidth*s.radius, age = state ? m.t-state : -1
  switch (s.kind) {
    case 'leaf': return rocketLeaf(m,r,age)
    case 'hose':
      waterJets(m,s,r)
      stream(m,s,r)
      break
    case 'pea':
      citrus(m,0,r,0,r,m.x/r,lime)
      if (m.near) {
        const arc=age>=0 ? 1-smooth(age/50) : 0
        for (const side of sides)
          blade(m,0,.18,-2*r,r*side*1.28,r*(.63+arc),r*3.6,.53,.44*r,leaf,stem)
      }
      break
    case 'butterfly':
      monarch(m,1.66+.26*cos(m.t*.054),1.43*r,m.t*.18,false)
      break
    case 'mower': return mower(m,r)
  }
}

// Beyond the garage, every room anchors the camera with objects whose
// real dimensions are easy to recognise. A house becomes a pencil cup,
// then a single chip on the workbench becomes a tower.
function cottage(m,garage) {
  const wall = garage ? timber : m.i%3 ? shell : pool
  const roof = garage ? shadow : cherry
  m.box(0,4,0,15,11,13,wall)
  for (const k of sides) {
    const z=k*6.5
    m.panel([-7.5,9.5,z],[7.5,9.5,z],[0,14.3,z],[0,14.3,z],cream)
    m.box(k*4.2,11.6,0,10.4,1.25,15,roof,0,0,-k*.569)
    if (m.near) {
      m.box(k*7.5,4.7,-6.4,.57,9.5,.58,cream)
      m.box(k*4.26,11.58,-7.52,10.5,.48,.34,honey,0,0,-k*.569)
    }
  }
  if (garage) {
    const rise=7.22*smooth(.5+.55*sin(m.t*.027+m.i))
    m.box(0,4.1,-6.51,13,8.4,.17,ink)
    m.box(0,4.1+rise*.5,-6.77,12.5,8.25-rise,.45,steel)
    m.box(0,.24+rise,-6.83,12.65,.4,.54,coral)
    if (m.near) for (let y=rise+1.47;y<8;y+=1.4) m.box(0,y,-7,12.4,.16,.1,iron)
    if (rise>3.1 && m.detail) for (const k of sides) m.glow(3*k,2,-6.8,4,yolk,.84)
    return
  }
  m.box(3.2,14.52,2,2.62,5.86,2.56,copper)
  m.box(0,3.4,-6.56,3.2,7.3,.34,coral)
  for (const sign of sides) {
    const x=sign*4.61
    m.box(x,5.3,-6.61,3.77,4,.4,cream)
    if (m.near) {
      for (const pane of sides) m.box(x+pane*.82,5.36,-6.86,1.37,3.4,.17,iron)
      m.box(x,5.36,-6.94,3.77,.24,.23,porcelain)
      m.box(x,3.36,-7.05,4.26,.63,1.18,timber)
      for (let j=0;j<3;j++) m.ball(x+j-1,3.85,-7.21,.66,.52,.53,j%2 ? leaf : lime,5)
      m.box(sign*7.53,5.3,0,.24,4,6.6,chrome)
      m.box(sign*7.6,5.3,0,.26,3.34,6,iron)
    }
  }
  if (!m.detail) return
  m.ball(1,3.43,-6.87,.31,.31,.31,brass,6)
  m.box(3.2,17.5,2,3,.53,2.93,timber)
  const f=sin(m.t*.032+m.i)
  m.rod(-3.85,11.25,-6.63,-3.85,17.6,-6.63,.117,iron,4)
  m.panel([-3.85,17.3,-6.63],[-5.4,17.2,-6.43+f],[-6.9,16.45,-6.5-f],[-3.85,15.5,-6.63],yolk)
}

function pencilCup(m) {
  turned(m,0,0,[[-1,4.24,iron],[.82,4.32,pool],[8.99,4.83,chrome],[9.53,4.86,iron],[9.53,4.3,ink],[8,0]], m.near?16:6)
  const ring=unitRing(5)
  for (let j=0;j<5;j++) {
    const [a,b]=ring[j], y=17+sin(m.i+j*3)*3
    const n=m.detail?6:3
    m.rod(a*2,7,b*2,a*6,y,b*6,1.14,[coral,mint,yolk,leaf,violet][j],n)
    m.rod(a*6,y,b*6,a*7,y+2,b*7,1.15,cream,n,.18)
    if (m.detail) m.rod(a*6.8,y+1.68,b*6.8,a*7.4,y+2.8,b*7.4,.4,ink,5,.04)
  }
}

function lamp(m) {
  const x=-5*m.side, tilt=sin(.025*m.t+m.i), end=-x+tilt, y=19+tilt
  m.rod(0,-1,0,0,1.2,0,6,shadow,6,5)
  m.rod(0,.72,0,x,11,2,.65,iron,5)
  m.rod(x,11,2,end,y,0,.66,steel,5)
  m.rod(end,y,0,end,14,-4,2,coral,m.detail?12:6,5)
  m.rod(end,14,-4,end,13.7,-4.23,4.73,cream,7)
  if (m.near) {
    m.ball(x,11,2,1.33,1.36,1.28,nectarine,7)
    m.ball(end,13.65,-4.45,1.9,2,2,porcelain,8)
    m.glow(end,12,-5,6,yolk,.74)
    m.box(0,1.7,-2,2.5,.99,1.46,coral)
    if (m.detail) {
      m.rod(-1,1,0,x-1,11,2,.25,steel,5)
      m.rod(x,10,2,end,y-1.2,0,.25,chrome,5)
    }
  }
}

function fan(m) {
  m.box(0,8,0,17,18,6,iron)
  m.rod(0,8.6,-3,0,8.6,-3.66,8.1,ink,m.near?12:8)
  rotor(m,0,8.6,-3.7,7.92,.08*m.t,7,mint,true)
  m.rod(0,8.6,-3.7,0,8.6,-5.24,2.1,steel,7)
  if (!m.near) return
  const ring=unitRing(10)
  for (let j=0;j<10;j++) {
    const [x,y]=ring[j], [u,v]=ring[j+1]
    m.rod(8*x,8.6+8*y,-4.5,8*u,8.6+8*v,-4.5,.41,j%2 ? pool : glow,4)
    if (j%2 && m.detail) m.glow(8*x,8.6+8*y,-4.54,1.45,glow,.72)
  }
  for (const s of sides) for (const k of sides)
    m.rod(7.58*s,8.6+7.58*k,-3,7.58*s,8.6+7.58*k,-3.5,.61,steel,6)
}

function chip(m) {
  m.box(0,7.2,0,17,17,3,stem)
  m.box(0,7,-1.84,9.54,9.54,1.58,ink)
  m.box(0,7,-2.64,7.3,7.3,.21,shadow)
  const n=m.near ? 6 : 3
  for (const k of sides) {
    for (let j=0;j<n;j++) {
      const y = 3.36+j*7/(n-1)
      m.box(5.26*k,y,-2.1,1.1,.51,.52,brass)
      if (!m.near) continue
      m.box(6.41*k,y,-1.65,1.35,.21,.31,yolk)
      const live=cos(m.t*.056+j+k)>.27
      m.box(7.42*k,y,-1.8,.81,.81,.55,live?glow:pool)
      if (live) m.glow(7.42*k,y,-2.02,2,mint,.54)
    }
    if (m.detail) for (let i=0;i<4;i++) m.box((i-1.5)*2,7+k*5.34,-2.06,.65,1.28,.54,chrome)
  }
}

// A key sinks into the deck just as the next one rises. The lights
// chase the same diagonal on both the workbench and the cable route.
function keyboard(m) {
  m.box(0,1.7,0,19,5.6,15,iron)
  m.box(0,4.5,0,18.9,.8,14.7,shadow)
  for (let j=0;j<12;j++) {
    const step=mod(.056*m.t+m.i-j,12)
    const pressed=step<1.8 ? sin(step*tau/3.6) : 0
    const x=4.44*(j%4-1.5), y=6.24-1.3*pressed, z=4.51*(Math.floor(j/4)-1)
    m.box(x,y,z,4.18,3.51,4.14,j===0 ? coral : steel)
    if (m.near) {
      m.box(x,y+1.75,z,3.73,.36,3.73,j===0 ? shell : porcelain)
      m.box(x,y-.35,z-2.09,2.78,.32,.16,pressed ? glow : pool)
      if (pressed) m.glow(x,y,z-2.36,1.8,mint,.72*pressed)
    }
  }
}

const desk=[pencilCup,keyboard,lamp,pencilCup]
const ports=[chip,keyboard,socket,fan,keyboard]

function socket(m) {
  // Recessed tongue, wrapped metal shell and four gold contact pads.
  m.box(0,5.4,0,18,13,15,steel)
  m.box(0,6.54,-7.65,16,8,.66,shadow)
  m.box(0,5.27,-8.05,14,2.24,.66,pool)
  for (let j=0;j<4;j++) m.box(-4.46+j*2.97,6.37,-8.36,1.35,.52,.28,yolk)
  if (!m.near) return
  for (const s of sides) {
    m.box(s*8.42,6.4,-8.2,1.22,11,2,chrome)
    m.box(0,6.4+s*4.9,-8.2,16,1.13,2,chrome)
    m.box(s*4.5,11.98,0,4,.17,4,ink)
  }
  for (let j=0;j<7;j++) {
    const on=mod(.043*m.t+j,7)<1
    m.box((j-3)*2,1,-7.6,1.23,.61,.33,on?mint:iron)
  }
}

// The two bands follow the curvature of the flank, from the tip of the
// nose to the narrow root of the tail. The same fish swims in both tanks.
const scales = [[-1.56,0,nectarine],[-1.22,.63,nectarine],[-.61,.94,cream],
  [-.28,1,0xff6829],[.56,.89,cream],[.84,.72,nectarine],[1.39,.24,coral],[1.54,0]]
function goldfish(m,x,y,z,r,a,small=false) {
  const u=x+1.36*r, wave=.72*sin(a)*r, base=[u,y,z]
  const detail=m.detail && !small
  if (m.near) {
    const n=detail?8:6, ring=unitRing(n)
    for (let i=0;i<n;i++) {
      const [dy,dz]=ring[i], [ey,ez]=ring[i+1]
      let low=[x-1.56*r,y,z], high=low
      for (let j=1;j<scales.length;j++) {
        const [dx,h]=scales[j]
        const p=[x+dx*r,y+h*dy*r,z+h*dz*r*.8]
        const q=[x+dx*r,y+h*ey*r,z+h*ez*r*.8]
        m.panel(low,high,q,p,scales[j-1][2])
        low=p
        high=q
      }
    }
    const ridge=[x+.64*r,y+1.46*r,z]
    for (const k of sides)
      m.panel([x-.62*r,y+.75*r,z+.27*r*k],[x+.89*r,y+.49*r,z+.17*r*k],ridge,ridge,coral)
  } else m.ball(x,y,z,1.56*r,r,.78*r,nectarine,6)
  for (const sign of sides) {
    const top=[u+1.27*r,y+sign*1.07*r,z+wave], tip=[u+.87*r,y,z+wave*.75]
    const mid=[u+.72*r,y,z+wave*.58-.19*r]
    m.panel(base,top,tip,mid,coral)
    m.panel(base,mid,tip,[u+.71*r,y+.31*sign*r,z+wave*.58+.16*r],cherry)
    m.ball(x-.96*r,y+.18*r,z+sign*r*.58,.23*r,.25*r,.17*r,ink,detail?6:4)
    if (m.near) {
      m.ball(x-1.02*r,y+.24*r,z+sign*r*.74,.07*r,.076*r,.06*r,porcelain,4)
      blade(m,x,y,z+.44*r*sign,.54*r,-.51*r,sign*r*.78,.06*r,.41*r,coral,cherry)
    }
  }
}

function tank(m) {
  m.box(0,.22,0,19,3.1,14,shadow)
  m.box(0,2,0,18.8,1.06,13.72,honey)
  m.box(0,15.4,0,19,1.07,14,iron)
  const a=m.t*.04+m.i
  goldfish(m,-2+1.63*cos(a*.43),9.43+sin(a),-2,2.7,a*3)
  for (const s of sides) {
    const z=s*6.87
    m.panel([-9.4,2,z],[9.4,2,z],[9.4,15,z],[-9.4,15,z],pool,.22)
    const x=s*9.4
    m.panel([x,2,-6.87],[x,2,6.87],[x,15,6.87],[x,15,-6.87],pool,.25)
    if (!m.near) continue
    for (let j=0;j<3;j++)
      blade(m,6.4*s,2.5,0,2.41*sin(a+j),3+j*2,3*j-3,1.8,1.43,j%2?leaf:lime,stem)
    m.box(x,8.6,-6.87,.35,13,.35,steel)
  }
  if (m.detail) for (let j=0;j<6;j++) {
    const q=mod(.007*m.t+j/6,1)
    const x=-6+1.5*sin(a+.8*j)
    m.ball(x,3+11*q,-5,.33,.34,.35,glow,5)
  }
}

function pipe(m) {
  m.rod(0,-1,0,0,13,0,5.82,pool,7)
  m.rod(0,12,1,0,12,-6,5.58,mint,7)
  m.rod(0,12,-6,0,12,-7.4,6.32,iron,7)
  m.rod(0,12,-7.4,0,12,-7.54,5.56,shadow,7)
  rotor(m,0,12,-7.55,5.3,m.t*.072,6,pool,true)
  if (m.near) {
    m.ball(0,12,0,5.83,5.81,5.68,mint,8)
    m.rod(0,12,-8,0,12,-8.73,1.24,chrome,8)
    m.rod(0,2.15,0,0,3.26,0,6.24,steel,8)
  }
}

// Familiar silhouette repeated at each new scale. Each one is a closed
// gabled prism, including the reverse face seen by the replay camera.
function modelHouse(m,x,z,r) {
  const u=x-r,v=x+r,a=z-r,b=z+r,y=1.27*r,h=1.98*r
  const U=[u,y,a],V=[v,y,a],W=[v,y,b],X=[u,y,b]
  const A=[u,-1,a],B=[v,-1,a],C=[v,-1,b],D=[u,-1,b]
  const l=[x,h,a],q=[x,h,b]
  m.panel(A,U,V,B,pool)
  m.panel(B,V,W,C,pool)
  m.panel(C,W,X,D,pool)
  m.panel(D,X,U,A,pool)
  m.panel(U,l,l,V,cream)
  m.panel(W,q,q,X,cream)
  m.panel(U,X,q,l,coral)
  m.panel(l,q,W,V,cherry)
  const d=a-.03
  m.panel([x-.21*r,0,d],[x-.21*r,.77*r,d],[x+.21*r,.77*r,d],[x+.21*r,0,d],coral)
  for (const side of sides) {
    const p=x+side*.66*r, w=r*.19
    m.panel([p-w,.48*r,d],[p-w,.94*r,d],[p+w,.94*r,d],[p+w,.48*r,d],yolk)
  }
}

export function nested(m) {
  const phase=housePhase(m.w.track,m.d)
  if (phase!=='street' && m.near && !m.island) {
    const size=2.04/houseScale(m.w.track,m.d)
    modelHouse(m,-m.side*4.8,-14.5,size)
  }
  switch (phase) {
    case 'street': return cottage(m,false)
    case 'garage': return cottage(m,true)
    case 'bench': return desk[mod(m.i,desk.length)](m)
    case 'circuit': return (m.i%2 ? chip : fan)(m)
    case 'usb': return ports[mod(m.i,ports.length)](m)
    case 'aquarium': return tank(m)
    case 'drain': return pipe(m)
  }
}

// Place a room landmark directly at each transfer as well as along the
// roadside. This keeps the shuffled rooms legible even between two forks.
const transfers = { spring: lamp, circuit: fan, plug: socket, drain: pipe }

export function nestedAction(m,s,state) {
  const landmark=transfers[s.kind]
  if (landmark) {
    const x=m.x, edge=20*s.side
    m.place(m.d,edge,bankHeight(m,edge))
    landmark(m)
    m.place(m.d,x)
  }
  const r=roadHalfWidth*s.radius
  const pulse = state ? 1-smooth((m.t-state)/54) : 0
  switch (s.kind) {
    case 'shrink':
    case 'grow': return iris(m,s.kind==='grow',pulse)
    case 'spring': return trampoline(m,r,pulse)
    case 'circuit':
    case 'plug': return contact(m,s,r,pulse)
    case 'aquarium':
      flume(m,r,pulse)
      surge(m,r,pulse)
      break
    case 'drain':
      stream(m,s,r)
      turned(m,0,0,[[.035,r,chrome],[.23,r,steel],[.23,.84*r,iron],[.13,.84*r,shadow],[.13,0]])
      rotor(m,0,.24,0,.91*r,-m.t*.098,7,glow)
      if (m.near) surge(m,r,.16*pulse)
  }
}

// Three open ribs telescope from garage scale to workbench scale (or
// the reverse). Even the smallest aperture spans both road shoulders.
function iris(m,grow,pulse) {
  const n=m.near?12:5, direction=grow?1:-1
  const color=grow ? yolk : mint
  for (let j=-1;j<=1;j++) {
    const r=11.8+direction*j*2.53, z=j*3.7
    for (const k of sides) {
      if (m.near) m.box(k*r,-.67,z,1.52,3.46,1.87,steel)
      if (j) {
        const size=3.57-2.12*direction*j
        modelHouse(m,k*(r+1.05+size),z*1.75,size)
      }
    }
    for (let i=0;i<n;i++) {
      const a=(i+.5)*tau/(2*n)
      const x=cos(a)*r,y=sin(a)*r
      const live=mod(.062*m.t+j*direction,3)<1
      const length=2.04*r*Math.tan(tau/(4*n))
      m.box(x,y,z,length,.94,1.03,j===0 ? shadow : live?color:steel,0,0,a+tau*.25)
      if (j!==0 || !m.near) continue
      m.box(x,y,z-.57,length*.81,.55,.35,live?chrome:color,0,0,a+tau*.25)
      if (live || pulse) m.glow(x,y,z-.88,1.56+pulse,color,.51)
    }
  }
}

function trampoline(m,r,pulse) {
  const height=.55+2.22*pulse+.1*cos(.11*m.t)
  const n=m.near ? 24 : 10
  m.rod(0,-.12,0,0,.23,0,r,steel,6)
  let x=.65*r,z=0
  for (let j=1;j<=n;j++) {
    const f=j/n, a=f*tau*2
    const dx=.65*r*cos(a), dz=.65*r*sin(a)
    m.rod(x,.14+height*(j-1)/n,z,dx,.14+height*f,dz,.142,pool,4)
    x=dx
    z=dz
  }
  m.rod(0,height,0,0,height+.24,0,r,coral,m.detail?12:6)
  if (m.near) m.rod(0,height+.24,0,0,height+.27,0,r*.8,yolk,10)
}

function contact(m,s,r,pulse) {
  const powered = siteState(m.w,m.w.track.sites[s.link])
  const color = powered ? glow : yolk
  m.box(0,.11,.65,2*r,.22,4.8,s.kind==='plug'?iron:stem)
  if (s.kind==='plug') {
    m.box(0,.31,1.24,1.92*r,.28,3.61,pool)
    m.box(0,.2,-.75,1.84*r,.12,1.83,chrome)
    // The two bus bars outline the full usable length of the shortcut.
    const n=m.near ? 20 : 10
    for (const k of sides) {
      const point=(j,width) => m.world.at(s.d+s.span*(2*j/n-1),m.x+k*r*width,.104)
      let a=point(0,.83), b=point(0,1)
      for (let j=1;j<=n;j++) {
        const c=point(j,.83), d=point(j,1)
        m.draw.quad(a,b,d,c,mod(j-m.t*.13,6)<2 ? color : pool,-1)
        a=c
        b=d
      }
    }
  } else m.box(0,.23,1.24,1.4*r,.16,3.45,ink)
  const spacing=.42*r
  for (let j=0;j<4;j++) {
    const x=(j-1.5)*spacing
    m.box(x,.47,-.17,.5*spacing,.19,2.9,color)
    m.box(x,.56,1.35,.68*spacing,.25,.6,powered ? mint : brass)
    if (m.near) {
      const f=mod(m.t*.035+j*.27,1)
      m.glow(x,.65+pulse*f*2,3*f-1.65,(powered?1.25:.55)+pulse,color,.82)
    }
  }
}

// The road runs under a glass channel. An illuminated school circles
// overhead, while a second fish breaks the surface at the launch point.
function flume(m,r,pulse) {
  const center=-m.x, n=m.near?12:7
  const point=(i,z,h=0) => {
    const a=i*tau/(2*n)
    return [center+cos(a)*11.7,(9.2+h)*sin(a)-.7,z]
  }
  for (let j=0;j<n;j++) {
    const k=j+1
    m.panel(point(j,-2),point(k,-2),point(k,3.5),point(j,3.5),pool,.67)
    m.panel(point(j,-2),point(k,-2),point(k,-2,2),point(j,-2,2),mint,.53)
    if (m.near) {
      m.panel(point(j,3.5),point(k,3.5),point(k,3.5,2),point(j,3.5,2),pool,.58)
      m.panel(point(j,-2,2),point(k,-2,2),point(k,3.5,2),point(j,3.5,2),glow,.6)
      m.panel(point(j,-2.1),point(k,-2.1),point(k,-2.1,.24),point(j,-2.1,.24),chrome)
    }
  }
  const beat=.05*m.t
  const arc=.5+.5*sin(beat)
  goldfish(m,-.58*r,1.83+arc+3*pulse,.45,.74*r,beat*3.3)
  if (m.near) {
    const x=6.7*sin(beat*.74), y=9.71-.034*x*x
    goldfish(m,center+x,y,-2.86,1.42,beat*3.4,true)
    for (const k of sides) for (let j=0;j<3;j++)
      blade(m,center+11.36*k,-.81,-3.2,k*(j-1)*2,4+j*1.17,1.3-j,1.28,.89,j%2?lime:leaf,stem)
    for (const k of sides) for (let j=0;j<6;j++) {
      const q=mod(m.t*.012+j/6,1), size=.15+.39*q
      m.ball(k*(r+.61*sin(beat+j)),.27+q*(2.8+2*pulse),-1,size,size,size,glow,4)
    }
  }
}

function surge(m,r,pulse) {
  const n=m.near?14:7
  for (let j=0;j<n;j++) {
    const q=mod(.033*m.t+j/n,1), a=j*2.4-q*2
    const x=r*(.45+.58*q)*sin(a), z=r*cos(a)
    const y=.17+(2.5+8*pulse)*q*(1-q)
    m.ball(x,y,z,r*.16,r*(.13+.17*q),r*.18,j%3?pool:chrome,4)
  }
}
