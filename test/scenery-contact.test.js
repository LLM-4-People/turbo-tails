import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor, raceView } from '../public/camera.js'
import { routes } from '../public/catalog.js'
import { bankPoint, environment, guardRail, vergeStart, visibility } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { bankShade, footprint, landscape } from '../public/landscape.js'
import { catBaseX } from '../public/world-house.js'
import { worldArt } from '../public/world-art.js'
import { tickWorld } from '../public/worlds.js'
import { course } from './world-mesh.js'

test('both ends of each contact stay on the actual bank through shoulders and narrowing turns', () => {
  for (const circuit of routes.keys()) {
    const w=createGame(389,{circuit},[{}])
    const p=Object.assign(w.players[0],{d:251,v:62})
    const world=raceView(w,p,cameraFor(w.track,p),1280,0)
    world.layout=environment(w.track,w.seed)
    for (const sign of [-1,1]) {
      const reach=world.layout.width(258,sign)
      for (const u of [11,reach-2]) {
        let calls=0
        bankShade((a,b,c,d,color,mat,uv,alpha) => {
          calls++
          assert.equal(uv,footprint)
          assert.equal(mat,-4)
          assert.equal(alpha,.4)
          const left=sign*u-4, right=sign*u+4
          for (const [point,x,z] of [[a,left,262],[b,right,262],[c,right,254],[d,left,254]]) {
            const width=world.layout.width(z,sign)
            const radius=Math.min(width,Math.max(vergeStart+.3,Math.abs(x)))
            const base=bankPoint(world,z,sign*radius)
            const offset=Math.hypot(...point.map((v,i)=>v-base[i]))
            assert.ok(offset>.03 && offset<.09,'contact detached on circuit '+circuit)
          }
        },world,258,sign*u,4,4,0x121abc,.4)
        assert.equal(calls,1)
      }
    }
  }
})

test('roadside grass and urban raised beds share the measured bank with their roots', () => {
  const w=createGame(389,{circuit:2},[{}])
  const at=(d,x,y=0)=>[x,y,d]
  const layout=environment(w.track,w.seed)
  const world={at,layout,sea:-1.56,sideLimit:1.7}
  const draw={atlas:{foliage:Array(9).fill([0,.25,.1,.35])},distance:visibility,billboard(){}}
  function sample(rise) {
    const sides=[], grass=[]
    world.vergeAt=(d,x,y)=>[x,y+rise,d]
    draw.quad=(a,b,c,d,color,material)=>{
      const row=material===-34?sides:material===-16?grass:null
      if (row) row.push(a[1],b[1],c[1],d[1])
    }
    landscape(draw,world,w,w.players[0],0,15)
    assert.ok(sides.length && grass.length)
    return sides.concat(grass)
  }
  const original=sample(0)
  const raised=sample(.27)
  assert.equal(raised.length,original.length)
  assert.ok(raised.every((y,i)=>Math.abs(y-original[i]-.27)<1e-7))
})

test('only the extended cat paw casts an on-road contact while its haunch stays grounded', () => {
  const w=course('tiny'), s=w.track.sites.find(site=>site.kind==='cat')
  w.players.length=1
  const p=Object.assign(w.players[0],{d:s.d-24,x:.3,v:50})
  const world={
    start:p.d, end:s.d+2, layout:{sites:[],height:()=>0,width:()=>36},
    at:(z,x,y=0)=>[x,y,z], frame:()=>({c:1,s:0}),
  }
  const contacts=()=> {
    const bank=[], road=[]
    worldArt({distance:()=>true,quad(a,b,c,d,color,mat,uv){
      if(uv!==footprint)return
      const x=(a[0]+b[0])/2
      if(Math.abs(x)>guardRail)bank.push(x)
      else road.push(x)
    }},world,w,p,w.tick)
    assert.ok(bank.some(x=>Math.abs(x-s.side*catBaseX)<1e-7))
    return road.length
  }
  assert.equal(contacts(),0)
  tickWorld(w)
  w.tick+=40
  assert.equal(contacts(),1)
  w.tick+=130
  assert.equal(contacts(),0)
})

test('both diagonals stay seated at the model origin on crests and in hollows', () => {
  for (const slope of [-.25,.25]) {
    const layout = {
      width: () => 42,
      height: (z,side,x) => slope*(z*z/30 + (x-24)*z/18),
    }
    const world = { layout, at: (d,x,y) => [x,y,d] }
    const root = bankPoint(world,0,24)
    let patches = 0
    bankShade((a,b,c,d) => {
      patches++
      for (const [left,right] of [[a,c],[b,d]]) {
        const dy = (left[1]+right[1])/2-root[1]
        assert.ok(dy > .03 && dy < .08)
      }
    },world,0,24,11,9,0,.6,root)
    assert.equal(patches,1)
  }
})
