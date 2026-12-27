import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { cameraFor, rigs } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { createKart } from '../public/kart.js'
import { createVehicle, rally } from '../public/vehicle.js'
import { cars } from '../public/track.js'
import { panoramaPanels, skyFrame, skyTurn, sunView } from '../public/gpu.js'
import { clearCoat, lightDirection, skyOffset, sources } from '../public/illumination.js'
import { horizonAspect, skyFrames } from '../public/world-sky.js'
import { bevelU, worldModel } from '../public/world-model.js'
import { driverProgram, studioProgram } from '../public/driver3d.js'
import { family, materials } from '../public/shaders.js'
import { renderTarget } from './render-target.js'

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' != ' + expected)

test('every light rotates rigidly with the view and clears the shadow projection at every bearing', () => {
  assert.equal(sources.length, routes.length)
  const forward = { sin: 0, cos: 1 }
  const buffer = new Float64Array(3)
  for (const course of routes.keys()) for (const turn of [-3000,0,155,4900]) {
    const offset = skyOffset(turn)
    const [x,y,z] = lightDirection(forward, course, offset, [])
    assert.ok(y > .41 && y < .86 && z > 0)
    assert.equal(Math.sign(x), Math.sign(sources[course][0] - offset))
    for (let j = -12; j <= 12; j++) {
      const angle = j * Math.PI / 12
      const sin = Math.sin(angle), cos = Math.cos(angle)
      assert.equal(lightDirection({ sin, cos }, course, offset, buffer), buffer)
      close(Math.hypot(...buffer), 1)
      close(buffer[0] * cos + buffer[2] * sin, x)
      close(buffer[1], y)
      close(buffer[2] * cos - buffer[0] * sin, z)
    }
  }
})

test('banked, turning and orbiting cameras put the glare at the projected sky feature', () => {
  for (const [course,route] of routes.entries()) if (route.world) {
    const [,u,v] = skyFrames[course]
    for (const width of [450,1280,2600]) for (const orbitYaw of [-.11,0,.08]) {
      const world = { orbitYaw, aim: .12, bank: -.1, skyline: 263, cos: Math.cos(orbitYaw) }
      const horizon = 210
      const crop = skyFrame(width,horizon,world.bank,0,skyTurn(world,218))
      const [sx,sy,glare] = sunView(world,width,crop,course,0,world.skyline-horizon,1)
      let covered = 0
      panoramaPanels(crop,orbitYaw,(a,b,lo,hi) => {
        const target = .5 + u / horizonAspect
        if (target < lo || target > hi) return
        const x = a + (b-a) * (target-lo)/(hi-lo)
        const y = crop.top + (crop.bottom-crop.top)*(v-crop.v0)/(crop.v1-crop.v0)
        close((sx-.5)*width,x-world.bank*(horizon-y))
        close((1-sy)*720,y-world.bank*x)
        covered++
      })
      // A narrow split camera may legitimately crop the lamp.
      if (covered === 0) {
        assert.ok(sx < 0 || sx > 1)
        assert.equal(glare,0)
      } else assert.equal(covered,1)
    }
  }
})

test('driver, chassis, shadow and scenery share a light per split-screen seat', async t => {
  const { gpu, gl, canvas, dispose } = await renderTarget()
  t.after(dispose)
  const w = createGame(126, { circuit: routes.findIndex(r => r.world === 'tiny') }, [{},{}])
  const captures = []
  gl.uniform3fv = (key,values) => {
    if (key === 'lamp' || key === 'lightDir') captures.push({ key, values: [...values] })
  }
  gpu.frame(canvas.width, canvas.height, w.track, 2)
  function view(seat,yaw) {
    const p = w.players[seat], camera = cameraFor(w.track,p)
    camera.chase = { mix: rigs[0], field: 1, x: yaw, y: 0 }
    captures.length = 0
    gpu.view(seat,true,false,w,p,640,camera)
    assert.ok(captures.filter(x => x.key === 'lamp').length >= 2)
    assert.ok(captures.filter(x => x.key === 'lightDir').length >= 2)
    const direction = captures[0].values
    for (const record of captures) assert.deepEqual(record.values, direction)
    return direction
  }
  const first = view(0,0)
  assert.notDeepEqual(first,view(1,1.12))
  assert.deepEqual(first,view(0,0))
})

test('a pinned rigid panel has a complete bevel on all six sides without extra geometry', () => {
  const faces = []
  const draw = { quad(a,b,c,d,color,mode,uv) {
    faces.push({ uv, mode, center: [0,1,2].map(i => (a[i]+b[i]+c[i]+d[i]) / 4) })
  } }
  const m = worldModel(draw,{ at: assert.fail },{},{ d:0 },0)
  const pin = [8,-1.2,33]
  m.place(5,0,0,pin).box(0,0,0,3,4,6,0xbb6644,.21,.67,-.38)
  assert.equal(faces.length,6)
  for (const {uv,mode} of faces) {
    assert.deepEqual(uv,[bevelU,0,bevelU+1,1])
    assert.equal(mode,-5)
  }
  pin.forEach((value,i) => close(faces.reduce((sum,f) => sum+f.center[i],0)/6,value))
})

test('cloth, enamel and lacquer share geometry while finish remains local to each prop', () => {
  const modes = new Set()
  const draw = { quad(a,b,c,d,color,mode) { modes.add(mode) } }
  const kit = () => worldModel(draw,{ at: () => [0,0,0] },{},{ d:0 },0)
  const m = kit().place(0,0)
  const finish = () => {
    modes.clear()
    m.box(0,1,0,2,2,2,0x765432)
    m.ball(1,3,0,1,1,1,0x232423)
    m.rod(1,3,0,0,1,0,.35,0x221122)
    m.panel([0,0,0],[1,0,0],[1,1,0],[0,1,0],0xff5511)
    return [...modes]
  }
  m.matte = true
  assert.deepEqual(finish(),[-16])
  m.place(5,0)
  assert.deepEqual(finish(),[-5])
  m.matte = true
  assert.equal(kit().matte,false)
})

test('only dynamic bodywork and the rider use race reflections, without extra texture fetches', () => {
  assert.doesNotMatch(clearCoat,/\btexture\w*\(/)
  for (const [slot,[,fragment]] of materials.entries()) {
    assert.equal(fragment.includes(clearCoat),1 << slot === family(-7))
  }
  assert.ok(driverProgram[1].includes(clearCoat))
  assert.ok(!studioProgram[1].includes(clearCoat))
})

test('all faces of each rally tread block stay matte throughout wheel rotation', () => {
  const world = { frame: () => ({ s:0, c:1, slope:0, grade:0 }), at: (d,x,y=0) => [x,y,d] }
  const draw = createVehicle()
  for (const car of cars.keys()) if (rally(car)) {
    const p = createKart({ car },0,false,0,0,0)
    for (const distance of [0,.37,2.7]) {
      p.d = distance
      let blocks = 0, faces = 0
      draw({ billboard(){}, quad(a,b,c,d,color,m) {
        // The tread cap is followed by the three faces against its grooves.
        if (color === 0x352f3a) {
          assert.equal(faces,0)
          blocks++
          faces = 4
        }
        if (faces) {
          assert.equal(m,-16)
          faces--
        }
      } },world,p,true,32)
      assert.ok(blocks > 0)
      assert.equal(faces,0)
    }
  }
})
