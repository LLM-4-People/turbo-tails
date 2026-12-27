import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roadHalfWidth } from '../public/chassis.js'
import { powerScale } from '../public/roster.js'
import { coreSpeed, polarity, spaceLength, timeFlow } from '../public/play-space.js'
import { activateSite } from '../public/world-state.js'
import { flux, orbitAction } from '../public/world-orbit.js'
import { worldModel } from '../public/world-model.js'
import { courseOfName } from '../public/world-material.js'
import { createGame } from '../public/game.js'
import { cameraFor, raceView, rigs } from '../public/camera.js'
import { paint } from '../public/vehicle.js'
import { siteX } from '../public/worlds.js'
import { course, mesh } from './world-mesh.js'

test('landmarks and animated targets use bounded 3D meshes at both drawing distances', () => {
  for (const name of ['orbit','time','magnetic']) {
    const w = course(name)
    for (const stage of [0,1,2, ...w.track.sites.slice(0,3)]) {
      const here = mesh(w,stage)
      const far = mesh(w,stage,170)
      const label = name + ' ' + (stage.kind ?? stage)
      assert.ok(here.length > far.length && far.length > 0,label)
      assert.ok(here.length <= (stage.kind ? 400 : 300),label)
      assert.ok(far.length <= (stage.kind ? 135 : 85),label)
      assert.deepEqual(mesh(w,stage),here,label)
      if (!stage.kind) {
        const pts = here.flatMap(f => f.vertices)
        for (const dim of [0,1,2]) {
          const values = pts.map(v => v[dim])
          assert.ok(Math.max(...values) - Math.min(...values) > 3,label)
        }
        assert.ok(pts.every(([x,y]) => Math.abs(x) > 10 || y > 10),label)
      }
    }
    const preview = name === 'orbit' ? 1 : 0
    const initial = mesh(w,preview)
    w.tick += 93
    assert.notDeepEqual(mesh(w,preview),initial)
  }
})

test('only out-of-view, active rivals occupy the inverted roadway, in their own paint', () => {
  const w = course('orbit')
  const [,other] = w.players
  w.players.length = 2
  other.d = 101
  const baseline = mesh(w,0)
  other.d = -74
  const overhead = mesh(w,0)
  const body = overhead.filter(f => f.color === paint[other.car])
  assert.ok(overhead.length > baseline.length)
  assert.equal(body.length,6)
  assert.ok(body.every(f => f.vertices.every(([x,y]) => y > 10 && x < 0)))
  other.rescue = 5
  assert.deepEqual(mesh(w,0),baseline)
  other.rescue = 0
  other.finish = 9
  assert.deepEqual(mesh(w,0),baseline)
})

function centerX(faces) {
  const x = faces.flatMap(f => f.vertices.map(v => v[0]))
  assert.ok(x.length > 0)
  return (Math.max(...x) + Math.min(...x)) * .5
}

test('moon beam and midair aperture stay aligned with moving and shortened physical sites', () => {
  const w = course('orbit')
  const [moon,core] = w.track.sites.map(s => ({ ...s }))
  const center = () => centerX(mesh(w,moon).filter(f => f.alpha < 1))
  const first = center()
  assert.ok(Math.abs(first - siteX(w,moon)*roadHalfWidth) < 1e-6)
  w.tick += 71
  assert.notEqual(center(),first)
  assert.ok(Math.abs(center() - siteX(w,moon)*roadHalfWidth) < 1e-6)
  for (const clear of [120,57]) {
    core.clear = clear
    const mid = spaceLength(core)/2
    const active = mesh(w,core,-18)
    const ring = active.filter(f => f.alpha < 1 && f.vertices.every(v => v[2] === mid))
    assert.ok(Math.abs(centerX(ring) - core.x*roadHalfWidth) < 1e-6)
    assert.ok(active.every(f => f.vertices.every(v => v[2] > 0)), 'no launcher behind the camera')
  }
})

test('a camera passing through the moving moon clears the lens while the launch pad stays visible', () => {
  const w = createGame(712, {
    circuit: courseOfName('orbit'), racers: 6, laps: 3, level: 1, power: 2,
  }, [{ skin: 7, car: 10 }],true)
  const p = w.players[0], site = w.track.sites[0]
  w.tick = 182
  p.x = siteX(w,site)
  p.v = 69
  const chase = { mix: rigs[0], field: 1 }
  for (const width of [640,1280]) for (const orbit of [undefined,{ ...chase,x:.08 },{ ...chase,y:.12 }]) {
    const view = () => {
      const camera = cameraFor(w.track,p)
      camera.chase = orbit
      if (orbit) camera.look = 0
      return raceView(w,p,camera,width,0)
    }
    p.d = site.d
    const reach = view().rear
    const exposure = depth => {
      p.d = site.d+reach-depth
      const world = view()
      let coverage = 1, body = 0, pad = false
      const draw = {
        coverage(value) { coverage = value },
        quad(a,b,c,d,color,kind,uv,alpha,n,second) {
          if (kind === -1 && !n) pad = true
          if (kind === -5 && second) {
            body = world.orbit ? world.groupCoverage ?? 1 : coverage
            if (!world.sin) assert.equal(body,coverage)
          }
        },
      }
      const m = worldModel(draw,world,w,p,w.tick).place(site.d,p.x*roadHalfWidth)
      orbitAction(m,site,0)
      assert.ok(pad)
      assert.equal(coverage,1)
      assert.equal(world.groupCoverage,undefined)
      return body
    }
    assert.equal(exposure(18),1)
    const partial = exposure(5.3)
    assert.ok(partial > 0 && partial < 1)
    assert.equal(exposure(1),0)
    assert.equal(exposure(-1),0)
  }
})

test('launch lights require enough forward speed in each power class', () => {
  const w = course('orbit')
  const [,core] = w.track.sites
  const p = w.players[0]
  const lights = () => mesh(w,core).filter(f => f.vertices.every(v => v[2] < 0)).map(f => f.color)
  for (const [power,factor] of powerScale.entries()) {
    w.power = power
    p.v = coreSpeed*factor
    p.lateral = 1
    const slow = lights()
    p.lateral = 0
    assert.notDeepEqual(lights(),slow)
    p.v -= .1
    assert.deepEqual(lights(),slow)
  }
})

test('the most visible time cues follow lane direction, rebuilding and hazard settings', () => {
  const w = course('time')
  const [rift,switchSite,ruins] = w.track.sites.map(s => ({ ...s }))
  const paint = () => mesh(w,rift,-24).filter(f => f.material === -1)
  const laneColor = () => paint().find(f => f.vertices.every(v => v[0] > 0)).color
  const before = laneColor(), side = timeFlow(w,rift)
  rift.side *= -1
  assert.equal(timeFlow(w,rift),-side)
  assert.notEqual(laneColor(),before)
  const columns = () => mesh(w,ruins).flatMap(f => f.vertices.map(v => v[1]))
  const fallen = Math.max(...columns())
  w.perils = 'off'
  assert.deepEqual(columns(),[])
  w.perils = 'on'
  activateSite(w,switchSite,w.players[0],60)
  w.tick += 60
  assert.ok(Math.max(...columns()) > fallen + 2)
})

test('one switch swaps the charged signs and wall entrance, then goes dormant', () => {
  const w = course('magnetic')
  const [pole,coil,last] = w.track.sites
  function side(s) {
    const ink = flux(polarity(w,s))
    return Math.sign(centerX(mesh(w,s).filter(f => f.color === ink && f.material === -1)))
  }
  const before = side(coil)
  assert.equal(side(last),before)
  activateSite(w,pole,w.players[0])
  assert.equal(side(coil),-before)
  assert.equal(side(last),-before)
  assert.ok(mesh(w,pole).every(f => f.material !== -1))
})
