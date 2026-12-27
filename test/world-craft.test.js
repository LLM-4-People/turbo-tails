import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hz, roadHalfWidth } from '../public/chassis.js'
import { siteX, tickWorld } from '../public/worlds.js'
import { pageLift, paintStride, pigmentGrip, platterRadius } from '../public/play-craft.js'
import { paintWay } from '../public/world-craft.js'
import { activateSite } from '../public/world-state.js'
import { course, mesh } from './world-mesh.js'

function surface(w,d) {
  const faces=[]
  const world={ at: (z,x,y)=>[x,y,z] }
  paintWay({
    quad(a,b,c,e,color) {
      faces.push({ left:a, right:b, endRight:c, endLeft:e, color })
    },
  },world,w,d)
  return faces
}

test('a continuous brush stroke crosses both the lane and road strip seams, then loses its wet rim', () => {
  const w=course('paint')
  const seam=2*paintStride
  const d=3*Math.floor(seam/3)
  assert.deepEqual(surface(w,d),[])
  const driver=w.players[0]
  for (const [x,z] of [[.22,seam],[.41,seam+paintStride]]) {
    Object.assign(driver,{ d:z,v:40,x })
    tickWorld(w)
  }
  const [before,gloss,after,shine]=surface(w,d)
  assert.ok(gloss && shine)
  assert.equal(before.endLeft[2],seam)
  assert.deepEqual(before.endLeft,after.left)
  assert.deepEqual(before.endRight,after.right)
  assert.equal(before.color,after.color)
  const line=(after.left[0]+after.right[0])/(2*roadHalfWidth)
  assert.ok(line>.22 && line<.41)
  assert.ok(pigmentGrip(w,seam,line,1)<1)
  w.tick+=10*hz
  const dry=surface(w,d)
  assert.equal(dry.length,2)
  assert.notEqual(before.color,dry[0].color)
  assert.ok(pigmentGrip(w,seam,line,1)>1)
  assert.deepEqual(before.left,dry[0].left)
  const anotherLap=surface(w,d+w.track.length)
  for (const [i,row] of dry.entries()) {
    assert.equal(anotherLap[i].color,row.color)
    assert.equal(anotherLap[i].left[0],row.left[0])
    assert.equal(anotherLap[i].endRight[0],row.endRight[0])
  }
})

test('rival paint keeps distinct colours on the same car and stays inside both curbs', () => {
  const w=course('paint')
  for (const [i,x] of [-1,0,1].entries())
    Object.assign(w.players[i],{ car:0,d:paintStride,v:25,x })
  tickWorld(w)
  const strips=surface(w,3)
  assert.equal(new Set(strips.map(row=>row.color)).size,6)
  for (const {left,right} of strips) {
    assert.ok(left[0]>-8 && right[0]<8 && left[0]<right[0])
  }
  assert.deepEqual(surface(w,0),[],'keep the start grid clear')
  assert.deepEqual(surface(w,3),strips,'drawing should not repaint a row')
})

const points=face=>face.vertices
const elevation=rows=>Math.max(...rows.flatMap(points).map(v=>v[1]))

test('nearby paint colours the brushes, canvas and pump without changing their geometry', () => {
  const w=course('paint')
  const studio=[0,1,2]
  const initial=studio.map(index=>mesh(w,index))
  for (let d=paintStride;d<=150;d+=paintStride) {
    Object.assign(w.players[0],{ d,v:40,x:.2 })
    tickWorld(w)
  }
  for (const i of studio) {
    const painted=mesh(w,i)
    assert.deepEqual(initial[i].flatMap(points),painted.flatMap(points))
    assert.ok(painted.some((row,k)=>row.color!==initial[i][k].color))
  }
})

test('the atlas bridge unfolds to both boundaries and its pylons rise with the actual launch', () => {
  const w=course('atlas')
  const [tab,,bridge]=w.track.sites
  while (pageLift(w,bridge)>.05 && w.tick<10*hz) w.tick++
  const down=mesh(w,bridge)
  activateSite(w,tab,w.players[0],w.tick)
  w.tick+=10*hz
  assert.equal(pageLift(w,bridge),1)
  const up=mesh(w,bridge)
  assert.ok(elevation(up)>elevation(down)+3)
  const ends=up.flatMap(points).map(v=>v[2])
  assert.equal(Math.min(...ends),-bridge.span)
  assert.equal(Math.max(...ends),bridge.span)
  // The high parts of the bridge stay outside the racing line.
  const centre=siteX(w,bridge)*roadHalfWidth
  for (const [x,y] of up.flatMap(points)) {
    if (y>1) assert.ok(Math.abs(x-centre)>bridge.radius*roadHalfWidth-.5)
  }
})

test('the record spins about the road centre without moving any surface vertices', () => {
  const w=course('vinyl')
  const [button,disc]=w.track.sites
  const slow=mesh(w,disc)
  activateSite(w,button,w.players[0])
  w.tick+=11
  const fast=mesh(w,disc)
  assert.deepEqual(fast.flatMap(points),slow.flatMap(points))
  assert.notDeepEqual(fast.map(row=>row.color),slow.map(row=>row.color))
  const edge=slow.flatMap(points).map(([x,,z])=>Math.hypot(x,z))
  assert.ok(Math.abs(Math.max(...edge)-platterRadius)<1e-6)
  assert.equal(Math.min(...edge),0)
})

test('the roller and stylus only occupy the lane when they can hit the driver', () => {
  for (const world of ['paint','vinyl']) {
    const w=course(world)
    const hazard=w.track.sites[2]
    const here=mesh(w,hazard)
    w.tick+=23
    assert.ok(here.length>0)
    assert.notDeepEqual(mesh(w,hazard),here)
    w.perils='off'
    assert.deepEqual(mesh(w,hazard),[])
  }
})

test('the four switch symbols clear the passing pack and dim during cooldown', () => {
  for (const world of ['atlas','paint','vinyl']) {
    const w=course(world)
    for (const s of w.track.sites.slice(0,world==='paint' ? 2 : 1)) {
      const active=mesh(w,s)
      assert.ok(elevation(active)>5)
      assert.ok(elevation(mesh(w,s,180))>5)
      activateSite(w,s,w.players[0],w.tick)
      w.tick+=21
      const spent=mesh(w,s)
      assert.ok(elevation(spent)<elevation(active))
      assert.ok(spent.length<400)
    }
  }
})
