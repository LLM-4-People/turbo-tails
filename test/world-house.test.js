import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hz, roadHalfWidth } from '../public/chassis.js'
import { activateSite } from '../public/world-state.js'
import { blade } from '../public/world-house.js'
import { siteX, tickWorld } from '../public/worlds.js'
import { course, mesh } from './world-mesh.js'

const target = (w,kind) => w.track.sites.find(s => s.kind === kind)
const vertices = faces => faces.flatMap(f => f.vertices)
const height = faces => Math.max(...vertices(faces).map(v => v[1]))

test('the cat visibly follows the locked lane even after the driver dodges it', () => {
  const w = course('tiny')
  const s = target(w,'cat')
  w.players.length = 1
  const p = Object.assign(w.players[0], { d: s.d-29, v: 62, x: -.41 })
  const low = () => vertices(mesh(w,s)).filter(([x,y]) => Math.abs(x) < roadHalfWidth && y < .65)
  assert.equal(low().length,0)
  tickWorld(w)
  const locked = p.x
  p.x = .54
  // Check both ends of the stroke. The wrist finishes its sideways
  // travel in the air, then the toes meet the same lane as the hit.
  let contacts=0
  for (let t=0;t<2*hz;t+=3) {
    const paw=low()
    if (paw.length) contacts++
    for (const [x] of paw) assert.ok(Math.abs(x/roadHalfWidth - locked) <= s.radius)
    w.tick+=3
  }
  assert.ok(contacts>0)
  assert.equal(low().length,0)
})

test('the tabby blinks and flicks its ears at rest, preserving the pose on replay', () => {
  const w=course('tiny'), s=target(w,'cat')
  const sample = tick => {
    w.tick=tick
    const faces=mesh(w,s,27)
    const pupils=vertices(faces.filter(f => f.color===0x190e29))
    const lids=pupils.map(p=>p[1])
    const ears=vertices(faces).filter(p=>p[1]>16)
    return [Math.max(...lids)-Math.min(...lids), Math.max(...ears.map(p=>p[0]))]
  }
  const start=sample(12)
  const sweep=Array.from({length:40},(_,i)=>sample(12+i*4))
  const opening=sweep.map(p=>p[0]), tip=sweep.map(p=>p[1])
  assert.ok(Math.max(...opening)>1.9 && Math.min(...opening)<.35)
  assert.ok(Math.max(...tip)-Math.min(...tip)>.4)
  assert.deepEqual(sample(12),start)
  assert.ok(mesh(w,s,27).length<1350 && mesh(w,s,200).length<160)
})

test('fur and pupils stay matte while the nose and eye glints catch the light', () => {
  const w=course('tiny'), s=target(w,'cat')
  const faces=mesh(w,s)
  const lacquer=faces.filter(f=>f.material===-5)
  assert.ok(faces.filter(f=>f.material===-16).length>faces.length*.8)
  assert.ok(!lacquer.some(f=>f.color===0x190e29))
  assert.ok(lacquer.some(f=>f.color===0x9d2038))
  assert.ok(lacquer.some(f=>f.color===0xfffcf0))
})

test('every disabled household hazard leaves the racing surface completely empty', () => {
  for (const name of ['tiny','garden']) {
    const w = course(name)
    w.perils = 'off'
    for (const s of w.track.sites) {
      if (!['jets','orange','cat','mower'].includes(s.kind)) continue
      const contacts=vertices(mesh(w,s)).filter(([x,y]) => Math.abs(x) <= roadHalfWidth && y < 2)
      assert.equal(contacts.length,0,s.kind)
    }
  }
})

test('the two triangles of each leaf face support the beetle across the full blade', () => {
  let area=0
  const panel=(a,b,c,d)=>{
    for (const p of [b,d]) {
      // Face stream indices are 012 and 023. A triangle along the
      // spine alone collapses to zero area as seen from above.
      const projected=Math.abs((c[0]-a[0])*(p[2]-a[2])-(c[2]-a[2])*(p[0]-a[0]))/2
      assert.ok(projected>0)
      area+=projected
    }
  }
  blade({panel},0,0,0,0,1,-12,.8,6)
  assert.equal(area,2*6*12)
})

test('the domino row folds out of the way and the jumping spoon resets', () => {
  const w=course('tiny')
  const domino=target(w,'domino'), spoon=target(w,'spoon')
  const resting=height(mesh(w,spoon))
  assert.ok(height(mesh(w,domino)) > 2)
  for (const s of [domino,spoon]) activateSite(w,s,w.players[0])
  assert.ok(height(mesh(w,spoon)) > resting+.45)
  w.tick += 2*hz
  assert.ok(height(mesh(w,domino)) < .7)
  assert.ok(Math.abs(height(mesh(w,spoon))-resting) < .2)
})

test('the wash and drain span the full moving current with their contact strip centred on the physics lane', () => {
  for (const [name,kind] of [['garden','hose'],['nested','drain']]) {
    const w=course(name), s=target(w,kind)
    for (const time of [60,167,232]) {
      w.tick=time
      const flow=vertices(mesh(w,s).filter(f => f.alpha < 1))
      const longitudinal=flow.map(v => v[2])
      assert.ok(Math.min(...longitudinal) <= -s.span && Math.max(...longitudinal) >= s.span)
      const x=flow.filter(v => v[2] === 0).map(v => v[0]/roadHalfWidth)
      assert.ok(Math.abs(Math.min(...x) - siteX(w,s) + s.radius) < 1e-8)
      assert.ok(Math.abs(Math.max(...x) - siteX(w,s) - s.radius) < 1e-8)
    }
  }
})

test('both shuffled cable endpoints light up without changing the pickup geometry', () => {
  for (const kind of ['plug','circuit']) {
    const w=course('nested'), s=target(w,kind)
    const before=mesh(w,s)
    activateSite(w,w.track.sites[s.link],w.players[0])
    const powered=mesh(w,s)
    assert.deepEqual(vertices(powered),vertices(before))
    assert.notDeepEqual(powered.map(f => f.color),before.map(f => f.color))
  }
})

test('apertures change size in opposite directions and leave the road clear below the lintel', () => {
  const w=course('nested')
  for (const kind of ['shrink','grow']) {
    const pts=vertices(mesh(w,target(w,kind)))
    assert.ok(pts.every(([x,y]) => Math.abs(x)>roadHalfWidth || y>3))
    const peak=k => Math.max(...pts.filter(v => k*v[2]>2).map(v=>v[1]))
    assert.equal(peak(1)>peak(-1),kind==='grow')
  }
})
