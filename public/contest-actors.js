import { createKart } from './kart.js'
import { routed } from './channels.js'
import { junction, paths } from './branches.js'
import { roadHalfWidth, hoverHeight, hz } from './chassis.js'
import { gateAhead, lootRetired, tracksWholeField } from './contest.js'
import { contestColors } from './contest-colors.js'
import { sides, smooth } from './math.js'
import { projectionPool, spar, unitRing } from './mesh.js'

const shadows = Symbol('recorded karts')
function drawEcho(draw, world, w, p, t) {
  const sample = w.contest.echoes[p.id]
  if (!sample || sample.d < world.start || sample.d >= world.end || !draw.distance(sample.d - p.d)) return
  const gap = Math.hypot(sample.d - p.d, (sample.x - p.x) * roadHalfWidth,
    sample.altitude - p.altitude - hoverHeight(p))
  const opacity = .53 * (sample.route === p.route ? smooth((gap - .55) / 4) : 1)
  if (opacity <= .004) return
  // Each seat needs a private skeleton slot, separate from live drivers.
  // Keep only recorded motion. The live pilot's items, damage and boost
  // must never become part of the previous lap.
  const pool = projectionPool(draw.quad, shadows, () => [])
  const ghost = pool[p.id] ??= createKart({},0,false,0,0,0)
  ghost.id = w.players.length + p.id
  ghost.skin = p.skin
  ghost.car = p.car
  ghost.x = sample.x
  ghost.d = sample.d
  ghost.route = sample.route
  ghost.v = 36
  // Recorded altitude already includes jump and voyage height.
  ghost.echo = sample
  const {space,actor} = routed(world,w.track,ghost)
  draw.coverage(opacity)
  try {
    draw.vehicle(draw,space,actor,false,t,draw.seams,w.track.id,undefined,w.track,w)
  } finally {
    draw.coverage(1)
  }
}

const posts = Symbol('score lights')
const field = [0,0,1,1]
const road = [0]
function scoringGate(draw, world, w, d, t) {
  const fork = junction(w.track,d)
  const color = contestColors[w.format]
  const vectors = projectionPool(draw.quad, posts, () => [])
  for (const route of fork ? paths(fork) : road) {
    // Measure each side independently, including the bank, ice berms,
    // ramps and wall rides. A split can put one gate high above its twin.
    for (const side of sides) {
      const {space,actor} = routed(world,w.track,{d,x:side,route})
      const x = actor.x * roadHalfWidth
      const stage = (u,y,z=0) => space.at(d+z,x+side*u,y)
      const pole = (a,b,radius,paint,tip) =>
        spar(draw.quad,vectors,a,b,stage(0,1,1),radius,paint,0,6,tip,-5)
      if (actor.overGap) {
        // No column resting on thin air. Across a cut, thrusters hold
        // the scoring lights in formation as the racers leap through.
        pole(stage(.47,2.9),stage(.47,3.16),.16,0x1b263f,.34)
        draw.billboard(stage(.47,2.55),.46,1.27,field,color,.9,-9)
      } else {
        pole(stage(.16,0),stage(.47,2.9),.31,0x1b263f,.21)
        pole(stage(.11,.27,-.23),stage(.4,2.87,-.18),.096,color,.069)
      }
      const head = stage(.47,3.01)
      const peak = stage(.47,4.34)
      const mid = stage(.47,3.72)
      pole(head,mid,.03,color,.58)
      pole(mid,peak,.58,0xfff7ec,.03)
      const pulse = .64 + .28 * Math.sin(t*.14)
      draw.billboard(stage(.47,3.72,-.4),2.66,2.04,field,color,pulse,-9)
      // Paired chevrons light the road without spanning an open jump.
      if (!actor.overGap) for (let i = 0; i < 3; i++) {
        const u = .14*i
        const a = side * x * .8
        draw.quad(stage(-a,.094,-u),stage(0,.094,.52-u),stage(0,.094,.6-u),
          stage(-a,.094,.08-u),color,-1,field,.6-.12*i)
      }
    }
  }
}

export function contestOpacity(w, driver, t) {
  const out = w.contest?.out[driver.id]
  return out ? 1 - smooth((t - out) / (.64 * hz)) : 1
}

// Pitch and route elevation apply to every spark of the expanding
// discharge, including on a banked wall.
function discharge(draw, world, w, r, progress) {
  const {space,actor} = routed(world,w.track,r)
  const {d} = r
  const center = actor.x * roadHalfWidth, h = hoverHeight(r)
  const retired = w.format === 'elimination', fire = w.format === 'potato'
  const color = contestColors[w.format]
  const fade = 1 - progress
  const radius = retired ? .6+1.88*fade : .5+(1-fade*fade)*(fire ? 4.5 : 7)
  const y = h + (retired ? progress*5 : .26+fade*.42)
  const n = world.compact ? 12 : 20
  const ring = unitRing(n)
  let last, previous
  for (let i = 0; i <= n; i++) {
    const [u,v] = ring[i]
    const place = (rad,y) => space.at(d+rad*v,center+rad*u,y)
    const low = place(radius,y)
    const high = place(radius+.15,y+.28*fade)
    if (i) {
      draw.quad(last,low,high,previous,color,-1,field,.59*fade)
      const distance = radius * (.42 + (i%4)*.23)
      const rise = (i%5+1)*progress*(retired ? .44 : 1.8*fade)
      draw.billboard(place(distance,y+rise),.088,.67*fade,field,i%3 ? color : 0xfffad9,fade,-4,
        retired ? .11*u : u*1.47)
      if (fire && i%2) {
        const size = 1 + 1.36*fade
        draw.billboard(place(distance*.74,y+rise),size,size,field,0xff9a27,.74*fade,-9)
      }
    }
    last = low
    previous = high
  }
  draw.billboard(space.at(d,center,y),6*fade,retired ? 2 : 4,field,color,.67*fade,-9)
}

export function drawContest(draw, world, w, p, t) {
  const {format, contest} = w
  if (format === 'echo') drawEcho(draw,world,w,p,t)
  if (tracksWholeField(w) && !lootRetired(w)) {
    // Keep the previous gate in the mirror as soon as we cross the line.
    let d = gateAhead(w,{d:Math.max(0,world.start)})
    while (d >= world.start && d < world.end) {
      if (draw.distance(d - p.d)) scoringGate(draw,world,w,d,t)
      const next = gateAhead(w,{d})
      if (next <= d) break
      d = next
    }
  }
  const retired = format === 'elimination'
  if (!retired && format !== 'potato' && contest.rule !== 'pulse') return
  const times = retired ? contest.out : contest.earned
  for (const r of w.players) {
    const when = times[r.id]
    if (!when || r.d < world.start || r.d >= world.end) continue
    const progress = (t - when) / (hz * (retired ? 1 : .62))
    if (progress >= 0 && progress < 1 && draw.distance(r.d - p.d))
      discharge(draw,world,w,r,progress)
  }
}
