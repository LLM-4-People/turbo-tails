import { channel, express, junction } from './branches.js'
import { curbHeight, forwardSpeed, hz, rearAxle, rearTrack, roadHalfWidth } from './chassis.js'
import { tunnelAt } from './exposure.js'
import { deckLift, gapAt } from './gaps.js'
import { mutationScale } from './impact.js'
import { instance } from './instance.js'
import { sides, smooth } from './math.js'
import { magneticSection } from './play-space.js'
import { terrainDepth, terrainKind, zoneAt } from './track.js'
import { tyreSlip, wheelLoad } from './traction.js'
import { wheelHeading } from './vehicle.js'
import { amount, blizzard, frontAt, rain, sandstorm } from './weather.js'

const key = Symbol('rear contact')
const ink = [0x131425,0x174d79,0x764222,0x478cb9,0x4e74a7]
const capacity = 10

// Sample in road metres, once for both cameras. Ring entries have no
// references to cars, packets or camera matrices. Reproject at draw time.
function pool() {
  return {
    history: [],
    path: {},
    vectors: Array.from({ length: 8 }, () => [0,0,0]),
  }
}

function record(h, w, r, t, path) {
  const { d, x, route } = r
  const { track } = w
  const dt = t - h.tick
  if (dt === 0) return
  const slot = Math.floor(t/2)
  if (dt < 0 || dt > 7 || route !== h.route || d < h.d || d-h.d > 16 || Math.abs(x-h.x) > .45) h.count = 0
  h.tick = t
  h.d = d
  h.x = x
  h.route = route
  const fork = route && Math.abs(route) === express && junction(track,d)
  if (!(r.v > 4) || r.finish || r.jump || r.rescue || (route && !fork) || gapAt(track,d,0,2) || magneticSection(track,d)) {
    h.count = 0
    return
  }

  // A moving puddle can reach one tyre before reaching the chassis.
  const zone = !fork && zoneAt(track,d)
  let kind = zone ? -1 : r.terrain
  const front = kind < 0 && frontAt(track,d)
  let film = 1
  if (front && !tunnelAt(track,d)) {
    film = amount(front,d)
    kind = front.type === rain ? 0 : front.type === sandstorm ? 1 : front.type === blizzard ? 3 : -1
  }
  const slip = Math.max(tyreSlip(r), .73*r.brake, r.stun ? .61 : 0)
  const speed = smooth((r.v-4)/26)
  if (zone || speed * (kind < 0 ? slip : film) > .02) h.active = t
  else if (!h.count || t-h.active > 2*capacity) {
    h.count = 0
    return
  }
  if (!h.count || h.slot !== slot) {
    h.count = Math.min(h.count+1,capacity)
    h.index = (h.index+1)%capacity
  }
  h.slot = slot
  const a = wheelHeading(r,t), scale = mutationScale(w,r)
  const sin = Math.sin(a)*scale, cos = Math.cos(a)*scale
  const speedZ = forwardSpeed(r)
  const center = x*roadHalfWidth*(fork ? channel(fork,d,route,path).scale : 1)
  for (const side of sides) {
    const q = h.rows[h.index][side < 0 ? 0 : 1]
    const load = wheelLoad(r,false,side)
    const z = d + rearAxle*cos - side*rearTrack*sin
    const u = center + rearAxle*sin + side*rearTrack*cos
    if (fork) channel(fork,z,route,path)
    q.t = t
    q.v = speedZ
    q.lateral = r.lateral*roadHalfWidth
    q.x = u + (fork ? path.center : 0)
    q.z = z
    q.y = .05 + (fork ? path.y : deckLift(track,z) + curbHeight(u))
    const patch = zone && terrainDepth(track,zone,z,u/roadHalfWidth,t) >= 0
    q.kind = patch ? terrainKind[track.id] : kind
    const force = speed*(q.kind < 0 ? .57*slip : (patch ? 1 : film)*(.34+.21*slip))
    q.width = scale*(.15+.078*load)
    q.alpha = Math.min(.6,force*load)
  }
}

export function tyreTraces(draw, world, w, p, t) {
  if (!(t > 0) || !w.players.length) return
  const { history, path, vectors } = instance(w.track,key,pool)
  for (const r of w.players) {
    const h = history[r.id] ??= {
      index: 0, count: 0, rows: Array.from({ length: capacity }, () => [{},{}]),
    }
    record(h,w,r,t,path)
    if (h.count < 2 || world.immersion === 1 || !draw.distance(r.d-p.d,60)) continue
    for (let wheel = 0; wheel < 2; wheel++) {
      const side = 2*wheel-1
      let a,b,crest
      for (let j = 0; j < h.count; j++) {
        const q = h.rows[(h.index+capacity-j)%capacity][wheel]
        if (q.z < world.start || q.z > world.end) break
        const wet = q.kind === 0
        const elapsed = t-q.t
        const age = elapsed / (wet ? 13 : 2*capacity)
        const alpha = Math.min(1-age,(h.count-j)*.45)*q.alpha
        const k = (j%2)*2
        const left = world.at(q.z,q.x-q.width,q.y,vectors[k])
        const right = world.at(q.z,q.x+q.width,q.y,vectors[k+1])
        // The ridge of displaced water moves away from the tyre trench
        // while the original contact stays fixed against the pavement.
        if (wet && alpha > .012) {
          const lip = world.at(q.z,q.x+side*(q.width+.03+age*.9),q.y+age*(1-age)*.8,vectors[6+j%2])
          if (crest) draw.quad(wheel ? b : crest,wheel ? crest : a,wheel ? lip : left,wheel ? right : lip,0xddfaff,-1,undefined,alpha*.67)
          crest = lip
        } else crest = undefined
        if (j && alpha > .012) {
          draw.quad(a,b,right,left,ink[q.kind+1],-1,undefined,alpha)
          // Fluid and loose grains leave the outside of each pressure
          // groove, then disperse. Smoke and charge sparks ride the hub.
          if (q.kind >= 0 && age < .75 && (!world.compact || j%2)) {
            const wave = Math.sin(1.29*q.t+side+r.id)
            const lift = 4*age*(1-age)
            // Water leaves with the contact velocity and loses momentum
            // to drag. The groove itself stays where the tyre cut it.
            const carry = wet ? .76*elapsed/(hz+8*elapsed) : 0
            const z = q.z + carry*q.v
            const u = q.x+carry*q.lateral+side*(q.width+age*(1.46+.38*wave))
            const pos = world.at(z,u,q.y+lift*(.43+.24*wave),vectors[4])
            const width = .32+1.21*age
            draw.billboard(pos,width,width*.63,undefined,q.kind === 1 ? 0xffc587 : 0xe5faff,alpha,-17,-side*.58)
            if (wet && r === p) {
              const drop = world.at(z,u+side*.22,q.y+lift*(.85+.38*wave),vectors[5])
              draw.billboard(drop,.074,.17,undefined,0xffffff,alpha*1.5,-4,-side*.57)
            }
          }
        }
        a = left
        b = right
      }
    }
  }
}
