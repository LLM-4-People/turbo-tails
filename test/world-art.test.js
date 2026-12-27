import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraFor, raceView } from '../public/camera.js'
import { routes } from '../public/catalog.js'
import { environment, visibility } from '../public/environment.js'
import { createGame } from '../public/game.js'
import { dot } from '../public/math.js'
import { daylight, skyLights } from '../public/vista.js'
import { paintStride } from '../public/play-craft.js'
import { releaseWorld, worldModel } from '../public/world-model.js'
import { clearApproach, occupiedStage, unpainted, worldArt, worldLandmarks } from '../public/world-art.js'
import { worldBase } from '../public/world-state.js'
import { courseOfName } from '../public/world-material.js'
import { spaceLength } from '../public/play-space.js'

const names = routes.map(r => r.world).filter(Boolean)

test('the world model frame rotates position, light normals and held props together', () => {
  const p = { d: 110 }
  const world = {
    frame: () => ({ s: 1, c: 0, nx: 0, ny: .8, nz: -.6 }),
    start: 100, at: (d,x,y) => [x,y,d],
  }
  const faces = []
  const draw = {
    quad(a,b,c,d,color,kind,uv,alpha,na,nb=na,nc=na,nd=na) {
      const points = [a,b,c,d].map(v => v.slice())
      const normals = [na,nb,nc,nd].map(n => n.slice())
      for (const n of normals) assert.ok(Math.abs(dot(n,n)-1) < 1e-9)
      faces.push({ points, normals, kind })
    },
  }
  const m = worldModel(draw, world, {}, p, 0).place(111,3,2)
  assert.ok(m.detail)
  assert.deepEqual(m.point(0,1,2,3), [6,4,110])
  m.box(0,0,0,3,6,1,0x334455,.41,.28,-.76)
  assert.equal(faces.length,6)
  for (const { points, normals } of faces) {
    const v = points[0].map((x,i) => x - [3,2,111][i])
    assert.ok(dot(v,normals[0]) > 0)
  }
  m.rod(0,0,0,0,0,0,.2,0xffffff)
  m.panel([0,0,0],[0,0,0],[0,0,0],[0,0,0],0)
  assert.equal(faces.length,6)
  m.rod(0,0,0,6,0,0,.2,0xffffff,5,.8)
  m.ball(0,0,0,.25,.8,.4,0x317cab,7)
  assert.ok(faces.length>24 && faces.every(face => face.kind === -5))
  // A camera whose nearest sample stops at 100 cannot pin trailing art.
  m.place(63,0)
  assert.deepEqual(m.point(0,0,0,0),[-37,0,100])
  world.sphere = true
  m.place(123,0)
  assert.deepEqual(m.point(0,0,5,0),[0,4,120])
  m.place(238,0)
  assert.ok(!m.near && !m.detail)
  assert.equal(m, worldModel(draw, world, {}, p, 144))
  assert.notEqual(m, worldModel({ quad() {} }, world, {}, p, 144))
  releaseWorld(draw)
  assert.deepEqual([m.w,m.p,m.world,m.draw],[null,null,null,null])
})

// Use the real camera and clock, including far side projections on the
// sphere. Consume values immediately, just like the native surface stream.
function probe() {
  let faces, solids, geometry
  const draw = {
    distance: visibility,
    quad(a,b,c,d,color=0xffffff,material,uv,alpha=1,n) {
      for (const v of [a,b,c,d]) {
        const value = v[0] + 17*v[1] + .27*v[2]
        if (!Number.isFinite(value)) assert.fail('invalid projected point')
        geometry += value
      }
      if (!Number.isInteger(color) || color<0 || color>0xffffff || !Number.isFinite(alpha))
        assert.fail('invalid tint')
      if (n && Math.abs(dot(n,n)-1)>.001) assert.fail('invalid light normal')
      if (material===-5) solids++
      faces++
    },
  }
  return (w,d,t,simple=false) => {
    const p = w.players[0]
    w.tick = t
    p.d = d
    const world = raceView(w,p,cameraFor(w.track,p),simple ? 520 : 1190,0)
    world.compact = draw.simple = simple
    world.layout = environment(w.track,w.seed)
    faces = solids = geometry = 0
    worldArt(draw,world,w,p,t)
    return { faces, solids, geometry }
  }
}

test('every world has a dedicated opening, moving artwork, and a bounded scene with each activation in view', () => {
  const draw = probe()
  assert.deepEqual(Object.keys(worldLandmarks).sort(), names.slice().sort())
  const openings = new Set()
  for (const name of names) {
    const circuit = courseOfName(name)
    const w = createGame(671,{ circuit, laps: 2 },[{}])
    const { track } = w
    const layout = environment(track,w.seed)
    const [a,b] = layout.sites
    assert.notEqual(a.side,b.side)
    assert.ok(a.d<46 && b.d<80)
    assert.equal(layout.edge.floor,layout.edge.verge)
    assert.ok(skyLights[circuit].trim && daylight[circuit].ice)
    const start = draw(w,0,40)
    assert.ok(start.solids>100,name)
    openings.add(start.geometry)
    assert.notEqual(start.geometry,draw(w,0,101).geometry,name)
    for (const s of track.sites) {
      assert.ok(occupiedStage(track,s.d))
      assert.ok(clearApproach(track,s.d-20)<.4)
      if (s.kind==='core') assert.ok(occupiedStage(track,s.d+spaceLength(s)/2))
      for (const simple of [true,false]) {
        const frame = draw(w,s.d-27,100+s.id,simple)
        assert.ok(frame.faces>0 && frame.faces<2400, name + '/' + s.kind + ' ' + frame.faces)
      }
    }
    assert.deepEqual(draw(w,0,40),start,'seek after split view on '+name)
  }
  assert.equal(openings.size,names.length)
})

test('the shared Wet Paint palette follows actual coverage, clears on rewind and cannot desaturate other races', () => {
  const w = createGame(741,{ circuit: courseOfName('paint') },[{},{}])
  const i = worldBase(w)
  assert.equal(unpainted(w),1)
  w.living[i] = w.track.length / paintStride
  assert.ok(unpainted(w)>0 && unpainted(w)<1)
  w.living[i] *= 2
  assert.equal(unpainted(w),0)
  w.living[i] = 0
  assert.equal(unpainted(w),1)
  assert.equal(unpainted(createGame(741,{circuit:0},[{}])),0)
})
