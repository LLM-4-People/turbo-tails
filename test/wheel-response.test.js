import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createKart } from '../public/kart.js'
import { createVehicle, createReaction, chargeColor, trim, wheelRadius } from '../public/vehicle.js'
import { rearTrack, frontTrack } from '../public/chassis.js'
import { wheelLoad } from '../public/traction.js'
import { bones, jointOf, vertexStride } from '../public/sculpt.js'
import { joints, seatFrame, transform } from '../public/joints.js'
import { buildModel } from '../public/driver-model.js'

const racer = (fields={}) => Object.assign(createKart({car:1,skin:1},0,false,0,0,14),{v:42},fields)
const frame = () => ({s:0,c:1,slope:0,grade:0,z:12})
const xyz = (x,y,z) => [x,y,z]
function chassis(p) {
  const wheels = Array.from({length:4},()=>({high:0, low:Infinity, width:0, contact:0}))
  const lamps = []
  function quad(a,b,c,d,color,m,uv,alpha) {
    for (const [x,y,z] of [a,b,c,d]) {
      const wheel = wheels[(x<0?0:1)+(z<0?0:2)]
      if (m===-6) {
        wheel.high=Math.max(wheel.high,y)
        wheel.low=Math.min(wheel.low,y)
        wheel.width=Math.max(wheel.width,Math.abs(x)-(z>0?frontTrack:rearTrack))
      }
      if (color===0x040313) wheel.contact=alpha
    }
    if (m===-1 && a[1]>1.45 && Math.abs(a[0])<.15) lamps.push(color)
  }
  createVehicle()({quad,billboard(){},vectors:[]},{frame,at:(d,x,y=0)=>[x,y,d-p.d]},p,true,24)
  return {wheels,lamps}
}

test('each contact patch responds to its own load without lifting the tread off the road', () => {
  const neutral=chassis(racer()).wheels
  for (const car of [1,2,11]) for (const sign of [-1,1]) {
    const p=racer({car,roll:.14*sign,pitch:-.06})
    const wheels=chassis(p).wheels
    for (let i=0; i<4; i++) {
      const {low,high}=wheels[i]
      const load=wheelLoad(p,i>=2,i%2?1:-1)
      const compression=2-high/wheelRadius(p.car,i>=2)
      assert.ok(Math.abs(compression-.026*load)<1e-6)
      assert.equal(low,0)
    }
    for (const axle of [0,2]) {
      const outer=wheels[axle+Number(sign<0)]
      const inner=wheels[axle+Number(sign>0)]
      assert.ok(outer.high<inner.high && outer.width>inner.width)
      assert.ok(outer.contact>neutral[axle].contact && inner.contact<neutral[axle].contact)
    }
  }
})

test('the physical seat lamps show charge and brake priority on the actual kart', () => {
  const idle = racer()
  for (const [change,expected] of [
    [{},trim[idle.car]],
    [{charge:.7},chargeColor(.7)],
    [{boost:1},0x7affff],
    [{brake:.95,boost:1},0xff2e18],
  ]) {
    const {lamps}=chassis({...idle,...change})
    assert.deepEqual(lamps,Array(4).fill(expected))
  }
})

test('body rebound moves the ears, scarf and crest independently of the steering grip', () => {
  const p=racer({steer:.7})
  const pose=createReaction()(p,61)
  const frame=seatFrame(xyz)
  const read = rate => joints(frame,{...p,rollRate:rate,heaveRate:rate},61,pose)
  const pressed = read(-1), relaxed = read(1)
  for (const bone of ['earL','earR','crest','scarf','wheel','pawL','pawR']) {
    const offset=bones.indexOf(bone)*16
    const matrix=pose=>pose.slice(offset,offset+16)
    const compare=bone.startsWith('paw')||bone==='wheel'?assert.deepEqual:assert.notDeepEqual
    compare(matrix(pressed),matrix(relaxed),bone)
  }
  assert.deepEqual(read(-1),pressed)
})

test('scarf tips clear the seat shell while steering and looking over the shoulder', () => {
  const scarf=bones.indexOf('scarf')
  const pose=createReaction()
  for (const skin of [0,1,4,7,10,11]) {
    const {vertices}=buildModel(skin,1)
    for (const steer of [-1,0,1]) for (const tick of [-64,0,41]) {
      const p=racer({skin,steer,v:tick>0?69:0})
      const palette=joints(seatFrame(xyz),p,tick,pose(p,tick))
      const bone=palette.subarray(scarf*16,scarf*16+16)
      for (let i=0;i<vertices.length;i+=vertexStride) {
        if (jointOf(vertices[i+3])!==scarf) continue
        const [x,y,z]=transform(bone,vertices.subarray(i,i+3))
        if (Math.abs(x)<.39 && y>1.24 && y<1.78)
          assert.ok(z>-.55,'scarf crosses seatback at '+[skin,tick,steer,x,y,z])
      }
    }
  }
})

test('only the rotating tread receives the speed band, never polished body panels', () => {
  const draw=createVehicle()
  for (const v of [0,10,72]) {
    let rubber=0
    draw({billboard(){},quad(a,b,c,d,color,m,uv) {
      if (m===-6) {
        const band=Math.floor(uv[0]/4+.5)
        assert.equal(band,Math.min(5,Math.floor(v/5)))
        assert.equal(Math.floor(uv[2]/4+.5),band)
        rubber++
      } else if(m===-5) assert.ok(Math.abs(uv[0])<2 && Math.abs(uv[2])<2)
    }},{frame,at:(d,x,y=0)=>[x,y,d]},racer({v}),true,42)
    assert.ok(rubber)
  }
})

test('the driver braces on a loaded crest only while a launch is available', () => {
  const p=racer({slide:.91})
  const track={crests:[{d:21,end:130}],height:{21:4}}
  const pose = state => createReaction()(p,32,0,undefined,undefined,state).duck
  const flat=pose({track:{}})
  assert.ok(pose({track})>flat)
  assert.equal(pose({track,lesson:true}),flat)
  p.d=41
  assert.equal(pose({track}),flat)
})
