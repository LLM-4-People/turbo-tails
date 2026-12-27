import { contestColors } from './contest-colors.js'
import { contestTuning } from './contest-tuning.js'
import { rearAxle, rearTrack } from './chassis.js'
import { mod, sides } from './math.js'
import { projectionPool, spar, unitRing } from './mesh.js'

const field = [0,0,1,1]
const chrome = 0xcedfff, dark = 0x272438, pale = 0xfffbd1

// A flickering coil follows each rear hub. Charged field lines curl
// toward the axle while lift jets vent outwards and down.
function charge({ billboard, point, body, quad }, form, strength, t) {
  const lift = form === 'weightless'
  const color = lift ? 0x8afffc : 0xe38cff
  for (const side of sides) {
    const ring = unitRing(12)
    const stage = (i, f, dr) => {
      const [u,v] = ring[i]
      const radius = .29 + (lift ? .19 : .36) * f + dr
      const x = side * (rearTrack + (lift ? .33 * f : .51 + .45 * (1 - f)))
      return lift ? body(x + radius * u, .29 - f * .21, rearAxle + radius * v)
        : point(x, .69 + radius * v, rearAxle + radius * u)
    }
    for (let j = 0; j < 2; j++) {
      const f = mod(t / 34 + .5 * j, 1)
      const alpha = Math.sin(f * Math.PI) * strength
      let a = stage(0,f,0), b = stage(0,f,.049)
      for (let i = 1; i < ring.length; i++) {
        const c = stage(i,f,.049), d = stage(i,f,0)
        quad(a,d,c,b,color,-1,field,.58 * alpha)
        a = d
        b = c
      }
      billboard(stage(6,f,0), .72, .82, field, color, .56 * alpha, -9)
    }
  }
}

const mount = Symbol('rack')
function rod(art, a, b, radius, color, band) {
  const { quad, body, scale } = art
  const rim = Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1])
    ? body(a[0] + 1, a[1], a[2]) : body(a[0], a[1] + 1, a[2])
  spar(quad, projectionPool(quad, mount, () => []), body(...a), body(...b), rim,
    radius * scale, color, band, art.far ? 4 : 6)
}

const amber = 0xffa70d
const facets = [pale, contestColors.heist, 0xffb626, 0xffed83]
function treasure({ quad, body, axis, billboard, far }, x, y, z, t) {
  const phase = t * .045
  const ring = unitRing(far ? 4 : 8)
  const s = Math.sin(phase), c = Math.cos(phase)
  const bottom = body(x,y-.6,z), table = body(x,y+.44,z)
  let last, upper
  for (let i = 0; i < ring.length; i++) {
    const [a,b] = ring[i]
    const u = c*a - s*b, v = c*b + s*a
    const edge = body(x + u*.59,y+.1,z + v*.59)
    const crown = body(x + u*.29,y+.44,z + v*.29)
    if (i) {
      const [A,B] = ring[i-1]
      const h = (u + c*A - s*B) * .5, k = (v + c*B + s*A) * .5
      quad(last,edge,bottom,bottom,facets[i%4],-5,field,1,axis(h,-.84,k))
      quad(last,upper,crown,edge,facets[(i+2)%4],-5,field,1,axis(h,.88,k))
      quad(crown,upper,table,table,pale,-5,field,1,axis(0,1,0))
      if (v < -.7 && !far) {
        const shine = (-v - .7) * 3
        billboard(edge,.94,.09,field,pale,shine,-9,.23)
        billboard(edge,.12,.7,field,pale,shine,-9,.23)
      }
    }
    last = edge
    upper = crown
  }
}

const red = 0xb51e0a, orange = contestColors.potato
// A ceramic lower shell, a glowing equatorial seam and a brass fuse collar.
const shell = [
  [0,-.52,0,-1], [red,-.435,.288,-.83], [red,-.26,.45,-.5],
  [orange,-.094,.514,-.17], [dark,-.064,.521,-.12], [amber,.064,.521,.12],
  [dark,.094,.514,.17], [orange,.262,.45,.5], [orange,.433,.29,.83],
  [red,.497,.158,.96], [dark,.53,.172,.1], [chrome,.578,.172,.1], [dark,.583,0,1],
]
const smallShell = [shell[0],shell[2],shell[5],shell[8],shell[12]]
function bomb(art, x, y, z, t, remaining) {
  const { quad, body, axis, loft, billboard, detail, far } = art
  const ring = unitRing(far ? 6 : detail ? 14 : 10)
  loft(quad, ring.length-1, far ? smallShell : shell, (corner, _, row, i) => {
    const [u,v] = ring[i]
    const [,h,r,k] = row
    const span = Math.sqrt(1 - k*k)
    corner.p = body(x+r*u,y+h,z+r*v)
    corner.n = axis(u*span,k,v*span)
  })
  const length = .14 + .32 * remaining
  const flame = [x - .72*length, y + .58 + length, z - .13]
  rod(art, [x,y+.55,z], flame, .058, 0x7c4e32, amber)
  const tip = body(...flame)
  billboard(tip,.86,.89,field,orange,.88,-9)
  billboard(tip,.29,.48,field,pale,1,-4,.55)
  if (!far) for (let i = 0; i < 6; i++) {
    const f = mod(t * .075 + i * .39,1)
    const a = i * 2.4
    const spark = body(flame[0]+f*.44*Math.sin(a),flame[1]+f*(.51-.32*f),flame[2]+f*.4*Math.cos(a))
    billboard(spark,.042,.134,field,i%2 ? pale : orange,1-f,-4,a)
  }
}

function carrier(art, state, p, t, cargo) {
  const { body, billboard, far } = art
  const hot = cargo === 'potato'
  const remaining = Math.min(1, Math.max(0,(state.contest.next - t) / contestTuning.potatoTicks))
  const pulse = hot ? .5 + .5 * Math.sin(26 * Math.log(.1 + remaining)) : .42
  const x = -1.25 + .07 * Math.sin(t*.13 + p.id)
  const y = 2.28 + .05 * Math.sin(t*.19 + p.id)
  const z = -1.54
  const color = contestColors[cargo]
  const foot = [-.76,.73,-1.09]
  // The mount flexes with the payload but stays bolted to the rear deck.
  rod(art, foot, [x,y-.51,z], .095, dark, chrome)
  if (!far) rod(art, [x,y-.69,z], [x,y-.56,z], .195, dark, color)
  if (hot) bomb(art,x,y,z,t,remaining)
  else treasure(art,x,y,z,t)
  billboard(body(x,y,z-.25),2,2,field,color,.25+.46*pulse,-9)
  billboard(body(x,y-.54,z-.13),.91,.19,field,color,.65,-9)
}

function loosePanel(art, t, paint, trim) {
  const { body, quad, axis } = art
  // One hinge holds the upper inboard corner. A curled lip exposes a
  // dark inner face and a stripe of bare metal when the panel swings.
  const pitch = .57 + .29 * Math.sin(t*.33) + .09 * Math.sin(t*.73)
  const c = Math.cos(pitch), s = Math.sin(pitch)
  const panel = (u, v, h) => body(.51 + u + .14*v, .94 - c*v - s*h - .2*u, -1.45 - s*v + c*h)
  const normal = axis(0,s,-c)
  const a = panel(0,0,0), b = panel(.57,0,0), e = panel(.53,.57,0), f = panel(.09,.62,0)
  const g = panel(.51,.68,-.092), h = panel(.14,.7,-.092)
  const A = panel(0,0,.064), B = panel(.57,0,.064), E = panel(.53,.57,.064), F = panel(.09,.62,.064)
  quad(a,b,e,f,paint,-5,field,1,normal)
  quad(e,f,h,g,chrome,-5,field,1,axis(0,s+.3,-c))
  quad(A,B,E,F,dark,-5,field,1,axis(0,-s,c))
  quad(a,b,B,A,trim,-5,field,1,axis(0,c,s))
  quad(b,e,E,B,chrome,-5,field,1,axis(1,0,0))
  quad(f,a,A,F,dark,-5,field,1,axis(-1,0,0))
  quad(e,E,g,g,chrome,-5,field,1,axis(1,0,0))
  quad(f,h,F,F,dark,-5,field,1,axis(-1,0,0))
  quad(g,h,F,E,dark,-5,field,1,axis(0,-c,-s))
  quad(panel(.07,.1,-.012),panel(.52,.12,-.012),panel(.5,.21,-.012),
    panel(.08,.19,-.012),trim,-5,field,1,normal)
  rod(art,[.41,.86,-1.18],[.57,.94,-1.48],.06,chrome,dark)
}

function smoke({ point, billboard, detail }, p, t, side) {
  const x = side ? side*rearTrack : .94
  const speed = Math.min(1,p.v/42)
  for (let i = 0; i < (detail ? 10 : 5); i++) {
    const spark = i%3 === 1
    const f = mod(t * (spark ? .056 : .026) + .618*i + p.id*.22,1)
    const h = spark ? .09 + .36*f*(1-f) : .47 + f*(1.54 - speed*.63)
    const pos = point(x + f*.36*Math.cos(3*f + i),h,-1.51 - f*(.66 + speed*2.25))
    if (spark) billboard(pos,.045,.18,field,amber,(1-f)*speed,-4,i)
    else {
      const size = .4 + f*.79
      billboard(pos,size,size*1.32,field,i%2 ? 0xaab3c3 : 0x545265,.49*(1-f),-4,i+f)
    }
  }
}

// A matching pair of trails grows as the driver holds a tow. The
// recorded kart always carries the full cyan trail and a broader glow.
function wake({ quad, body, billboard, tow }, t, ghost, format) {
  const color = contestColors[format]
  const target = format === 'echo' ? contestTuning.echoTicks : contestTuning.towTicks
  const strength = ghost ? 1 : Math.min(1,tow/target)
  for (const side of sides) {
    const x = side * rearTrack
    const a = body(x-.16,.53,-1.34), b = body(x+.16,.53,-1.34)
    const end = body(x,.52,-1.34 - strength*(2.96 + .52*Math.sin(t*.21)))
    quad(a,b,end,end,color,-1,field,.54*strength)
    billboard(a,1.94,1.28,field,color,strength,-9)
  }
  if (ghost) billboard(body(0,1.36,-1.6),4.62,3.24,field,color,.62,-9)
}

export function raceGear(art, state, p, t) {
  const {cargo, part, bentSide, form, strength, tow, paint, trim} = art
  if (cargo) carrier(art,state,p,t,cargo)
  if (p.echo || tow > 0) wake(art,t,p.echo,state.format)
  if (art.far) return
  if (part) {
    if (part === 'panel') loosePanel(art,t,paint,trim)
    smoke(art,p,t,bentSide)
  }
  if (form === 'magnetic' || form === 'weightless') charge(art,form,strength,t)
}
