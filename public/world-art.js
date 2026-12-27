import { hoverHeight, roadHalfWidth } from './chassis.js'
import { bankPoint, visibleModel, visibleSites } from './environment.js'
import { reserved } from './exposure.js'
import { bankShade, footprint } from './landscape.js'
import { paintCoverage } from './play-craft.js'
import { butterflyLift, catReach } from './play-house.js'
import { magneticSection, spaceLength } from './play-space.js'
import { nearSite, siteState } from './world-state.js'
import { siteRole, siteX } from './worlds.js'
import { sides, smooth, tau } from './math.js'
import { daylight } from './vista.js'
import { worldModel } from './world-model.js'
import * as house from './world-house.js'
import * as craft from './world-craft.js'
import * as space from './world-orbit.js'
import * as park from './world-park.js'

// Pigment is a property of the race. Both views see the same amount of
// restored colour, including immediately after a replay seek or reconnect.
export const unpainted = w => w.track.world === 'paint' ? 1 - paintCoverage(w) : 0

export const worldLandmarks = {
  tiny: house.tiny, garden: house.garden, nested: house.nested,
  atlas: craft.atlas, paint: craft.paint, vinyl: craft.vinyl,
  orbit: space.orbit, time: space.time, magnetic: space.magnetic,
  park: park.park, clock: park.clock,
}
const actions = {
  tiny: house.tinyAction, garden: house.gardenAction, nested: house.nestedAction,
  atlas: craft.atlasAction, paint: craft.paintAction, vinyl: craft.vinylAction,
  orbit: space.orbitAction, time: space.timeAction, magnetic: space.magneticAction,
  park: park.parkAction, clock: park.clockAction,
}

// Keep arches and their spectators clear of the ceiling and of moving
// attractions which sweep across more than one lane.
export function occupiedStage(track, d) {
  if (track.world === 'magnetic' &&
      (magneticSection(track, d) || magneticSection(track, d - 14) || magneticSection(track, d + 14))) return true
  const site = nearSite(track, d)
  if (site?.kind === 'core' && Math.abs(d - site.d - spaceLength(site) / 2) < 13) return true
  return !!site && Math.abs(d - site.d) < 18
}

// Keep low detail on the opposite bank so drivers stay legible. Stems
// and balloon strings move around a fixed root, even on steep slopes.
function garden(m, theme) {
  const { trim, sun, road, verge } = daylight[m.w.track.circuit]
  const phase = m.t * .027 + m.i * 1.9
  if (theme === 'garden' || theme === 'tiny') {
    const lean = .22 * Math.sin(phase)
    m.rod(0,-.8,0,lean,3,0,.21,0x23875c,4)
    if (m.near) {
      for (let i = 0; i < 5; i++) {
        const angle = tau / 5 * i + lean
        m.ball(lean + Math.cos(angle)*.74,3 + Math.sin(angle)*.74,0,.53,.56,.42,trim,5)
      }
    }
    m.ball(lean,3,-.25,.73,.74,.6,sun,6)
  } else if (theme === 'nested') {
    // Clipped trees and a flower box give the street a human scale.
    for (let j = -1; j <= 1; j++) {
      const h = j ? 2.1 : 3.66, x = j * 1.72
      m.rod(x,-.7,0,x,h,0,.21,0x7e3b43,4)
      m.ball(x,h,0,1.32,1.64,1.3,j ? 0x328971 : 0x73bb5c,m.detail ? 6 : 4)
    }
    m.box(0,.13,-.6,5.4,.97,1.84,road)
  } else if (theme === 'park') {
    for (let j = -1; j <= 1; j++) {
      const x = j * 1.7 + .54 * Math.sin(phase)
      const y = 5.8 - Math.abs(j) + .27 * Math.cos(phase + j)
      m.rod(0,-.4,0,x,y,0,.062,sun,4)
      m.ball(x,y,0,1.11,1.38,1.11,j ? trim : 0xf1395d,m.near ? 6 : 4)
    }
  } else if (theme === 'clock' || theme === 'vinyl' || theme === 'magnetic') {
    for (let j = -1; j <= 1; j++) {
      const h = 2.6 + 1.3 * Math.sin(phase + j)
      m.box(0,h*.5-.5,j*1.68,1.6,h+1,1.4,road)
      m.box(0,h,j*1.68,1.71,.38,1.55,j ? trim : sun)
    }
  } else {
    const tilt = .35 * Math.sin(phase)
    m.box(0,-.2,0,4.4,1.7,4.4,road)
    if (theme === 'paint') {
      for (let j = -1; j <= 1; j++)
        m.rod(j,.47,0,1.63*j+tilt,4.3-j*j,0,.4,j ? trim : sun,5)
    } else if (theme === 'atlas') {
      m.rod(0,.54,0,0,5.1,0,.16,road,4)
      m.panel([0,4.97,0],[2.4,4.1,tilt],[0,3.3,0],[0,3.3,0],trim)
    } else {
      m.rod(0,.54,0,0,1.85,0,1.8,verge,6,1.35)
      m.ball(0,2.52,0,1.19,1.19,1.19,trim,m.detail ? 8 : 5)
      if (m.detail) m.glow(0,2.8,-.85,2.5,sun,.32)
    }
  }
}

// The glass can bloom on leaving a tunnel but a driver approaching
// a moving target still needs its exact position and silhouette.
export function clearApproach(track, d) {
  const site = nearSite(track, d)
  return site ? .26 + .74 * smooth((Math.abs(site.d - d) - 24) / 48) : 1
}

// The same soft patch must extend beyond a pedestal yet remain tight
// around a stem. These pairs are the half-width and half-depth in metres.
const bases = {
  garden:[5,5], orbit:[7,6], atlas:[13,15], vinyl:[13,14],
  magnetic:[11,7], clock:[12,7], park:[11,11], time:[10,8],
}
const wide=[12,11], accent=[3.4,3.3], stem=[1.82,1.61]
const contactColor=0x14203c

function contact(m, site) {
  const { w, world, d, x, draw } = m
  if (site.kind==='cat') {
    bankShade(draw.quad, world, d+house.catBaseZ-2, site.side*house.catBaseX, 8, 8, contactColor, .52)
    if (catReach(w,site)<=.72) return
  }
  if (!m.role) return
  const r = site.radius * roadHalfWidth
  const edge = (u,v) => world.at(d+v,x+u,.055)
  draw.quad(edge(-r,2.6),edge(r,2.6),edge(r,-2.6),edge(-r,-2.6),contactColor,-4,footprint,.29)
}

function assign(m, site, i) {
  m.side = site.side
  m.i = i
  m.seed = site.seed
}

// Stand the props on deep turned footings wherever the ground opens
// below them. The racing lines through these sections can be 120 m apart.
function island(m, d, side, x, y) {
  const { world, circuit } = m.w.track
  const { road, trim, verge } = daylight[circuit]
  m.i = Math.floor(d / 51)
  if (world === 'orbit' && !(m.i % 3)) m.i++
  m.seed = (m.w.seed ^ m.i) >>> 0
  m.side = side
  m.role = null
  m.place(d, x, y)
  m.rod(0,-26,0,0,-1.5,0,7.5,road,8,9.4)
  m.rod(0,-2.3,0,0,-.22,0,10.4,verge,8,11.6)
  m.rod(0,-.34,0,0,.05,0,11.68,trim,8)
  m.island = true
  worldLandmarks[world](m)
  m.island = false
}

export function branchStage(draw, world, w, p, row, index, t) {
  const arm = row.arms[index]
  const { s, q } = arm
  const x = q.center + s * (arm.w + 25)
  if (!visibleModel(world, world.at(row.d, x, q.y), 32)) return
  const y = Math.max(q.y, arm.v[25][1])
  island(worldModel(draw, world, w, p, t), row.d, s, x, y)
}

function reach(site) {
  if (site.kind === 'core' || site.kind === 'rift') return spaceLength(site)
  return site.span
}

// Repeat scenery at the lap seam. Interactions use the absolute survey
// for this lap and share the simulation's moving lane and activation clock.
export function worldArt(draw, world, w, p, t) {
  const { track } = w
  const { world: name, sites, length } = track
  const m = worldModel(draw, world, w, p, t)
  const model = worldLandmarks[name]
  const { layout, start, end } = world
  m.role = null
  visibleSites(layout, length, start - 22, end, (site, d) => {
    if (reserved(track, d, 20) || occupiedStage(track, d) || !draw.distance(d - p.d)) return
    const x = site.side * site.x
    const base = bankPoint(world, d, x)
    if (!visibleModel(world, base, 54)) return
    assign(m, site, site.i)
    const small = site.kind === 'garden'
    m.place(d, x, layout.height(d, site.side, site.x), base)
    if (m.near) {
      const [r,depth] = small ? (name==='garden'||name==='tiny'||name==='park' ? stem : accent) : bases[name] ?? wide
      bankShade(draw.quad, world, d, x, r, depth, contactColor, small ? .41 : .55, base)
    }
    if (small) garden(m, name)
    else model(m)
  })
  // Only a few sites exist per lap. A sweep also covers long attractions
  // whose starting point is behind the eye while their far end is ahead.
  for (const site of sites ?? []) {
    if (site.d > end) break
    const behind = site.d - p.d
    const last = site.d + reach(site)
    if (last + 40 < start || !draw.distance(behind > 0 ? behind : Math.min(0, last + 40 - p.d))) continue
    assign(m, site, site.id)
    m.role = siteRole(w, site)
    m.place(site.d, siteX(w, site) * roadHalfWidth)
    if (m.near && behind > -4) contact(m, site)
    actions[name](m, site, siteState(w, site))
    if (name === 'garden' && behind > -4) {
      // Leave the mower's moving path free while carrying the flowers
      // through to the tunnel mouth, clear of its sides and of the road.
      for (const side of sides) {
        const d = site.d + 7 * side, x = 24 * side
        if (reserved(track, d, 4)) continue
        m.place(d, x, 0, bankPoint(world,d,x))
        garden(m, name)
      }
    }
  }
  for (const gap of track.gaps) {
    const mid = (gap.start + gap.end) / 2
    if (mid > end) break
    if (mid < start || !draw.distance(mid - p.d)) continue
    const side = gap.start % 2 ? -1 : 1
    island(m, mid, side, side * 28, 0)
  }
  if (name !== 'garden') return
  for (const rider of w.players) {
    const age = butterflyLift(w, rider)
    if (age < 0 || !draw.distance(rider.d - p.d)) continue
    m.place(rider.d, rider.x * roadHalfWidth, hoverHeight(rider))
    house.gardenRide(m, age)
  }
}
