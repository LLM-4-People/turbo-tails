import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame } from '../public/game.js'
import { cameraFor } from '../public/camera.js'
import { renderTarget } from './render-target.js'
import { createVehicle } from '../public/vehicle.js'
import { rearTrack, roadHalfWidth, hz } from '../public/chassis.js'
import { contestOpacity, drawContest } from '../public/contest-actors.js'
import { contestColors } from '../public/contest-colors.js'
import { advanceContest, contestTuning, gateAhead, passCargo } from '../public/contest.js'
import { damageKart, repairKart, mutation, mutationStrength } from '../public/impact.js'

function setup(format) {
  const w = createGame(123,{circuit:0,format},[{},{}])
  w.tick = 153
  const p = w.players[0]
  Object.assign(p,{ x:0, d:57, v:42 })
  return {w,p}
}

const close = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' vs '+b)
function probe(w,p,axes) {
  const world = {
    start:p.d-50, end:p.d+220,
    frame:() => ({s:0,c:1,slope:0,grade:0,z:10,axes}),
    at:(d,x,y=0) => [x,y,d-p.d+10],
  }
  const colors = new Set(), lights = [], drivers = [], coverage = [], rubber = [], markings = []
  const draw = {
    vehicle:createVehicle(), vectors:[], distance:()=>true,
    coverage:k=>coverage.push(k),
    quad(a,b,c,d,color,m,uv,alpha,n) {
      for (const pos of [a,b,c,d]) assert.ok(pos.every(Number.isFinite))
      if (n) assert.ok(n.every(Number.isFinite))
      if (m === -6) rubber.push(a.slice())
      if (m === -1) markings.push(color)
      colors.add(color)
    },
    billboard(pos,width,height,uv,color,alpha) {
      assert.ok([...pos,width,height,color,alpha].every(Number.isFinite))
      lights.push({pos:pos.slice(),color,alpha})
    },
    driver(body,r) {
      const [x,y,z] = body(0,0,0)
      const [a,b,c] = body(1,0,0)
      drivers.push({id:r.id,d:r.d,x,y,z,skin:r.skin,car:r.car,right:[a-x,b-y,c-z]})
    },
  }
  const kart = (r=p,depth=10) => {
    world.frame = () => ({s:0,c:1,slope:0,grade:0,z:depth,axes})
    return draw.vehicle(draw,world,r,r===p,w.tick,undefined,w.track.id,w.players,w.track,w)
  }
  const contest = (r=p) => drawContest(draw,world,w,r,w.tick)
  return {kart,contest,colors,lights,drivers,coverage,rubber,world,markings}
}

test('held cargo transfers its lit 3D rack to exactly one kart, including distant rivals', () => {
  for (const mode of ['potato','heist']) {
    const {w,p} = setup(mode)
    const other = w.players[1]
    const color = contestColors[mode]
    w.contest.carrier = p.id
    function hasCargo(r,depth) {
      const model = probe(w,p)
      model.kart(r,depth)
      return model.colors.has(color) && model.lights.some(l=>l.color===color)
    }
    assert.ok(hasCargo(p,10))
    assert.ok(!hasCargo(other,16))
    passCargo(w,p,other)
    assert.ok(!hasCargo(p,10))
    assert.ok(hasCargo(other,16))
    assert.ok(hasCargo(other,86))
  }
})

test('ghost replays measured position, jump and identity in separate slots and restores opaque coverage', () => {
  const {w,p} = setup('echo')
  const other = w.players[1]
  Object.assign(other,{d:55,x:.34,car:3,skin:5})
  const model = probe(w,p)
  model.contest()
  assert.equal(model.drivers.length,0)
  for (const r of [p,other]) {
    const sample = w.contest.echoes[r.id] = {x:.23,d:70,altitude:4.25,route:0}
    const original = structuredClone(r)
    model.contest(r)
    const {x,y,d,car,skin,id} = model.drivers.at(-1)
    close(x,sample.x*roadHalfWidth)
    assert.ok(Math.abs(y - sample.altitude)<.24)
    assert.equal(d,sample.d)
    assert.equal(car,r.car)
    assert.equal(skin,r.skin)
    assert.ok(id >= w.players.length)
    assert.deepEqual(original,{...r})
    assert.ok(model.coverage.at(-2) > 0 && model.coverage.at(-2) < .6)
    assert.equal(model.coverage.at(-1),1)
  }
  assert.notEqual(model.drivers[0].id,model.drivers[1].id)
  assert.ok(model.lights.some(l=>l.color===contestColors.echo))
  Object.assign(w.contest.echoes[p.id],{d:p.d,x:p.x,altitude:0})
  model.contest()
  assert.equal(model.drivers.length,2,'a coincident ghost must not cover the live kart')
})

test('each split road gets its own scoring lights at its actual altitude', () => {
  for (const mode of ['heist','leapfrog']) {
    const {w,p} = setup(mode)
    const d = gateAhead(w,p)
    p.d = d-35
    w.track = {...w.track,voyages:[],forks:[{start:d-150,end:d+150,shape:0,phase:0,side:1,peak:14,kind:0}]}
    const model = probe(w,p)
    model.contest()
    const lights = model.lights.filter(l=>l.color===contestColors[mode])
    assert.equal(lights.length,4)
    const heights = lights.map(l=>l.pos[1])
    assert.ok(Math.max(...heights)-Math.min(...heights)>10)
    model.world.start = d-1
    p.d = d+4
    model.contest()
    assert.equal(model.lights.length,8,'the timing beam stays in the mirror')
  }
})

test('a scoring line across a cut has suspended lights and no pavement markings', () => {
  const {w,p} = setup('heist')
  const d = gateAhead(w,p)
  p.d = d-30
  w.track = {...w.track,voyages:[],forks:[],gaps:[{start:d-12,end:d+12}]}
  const model = probe(w,p)
  model.contest()
  assert.equal(model.lights.length,4)
  assert.ok(model.lights.every(l=>l.pos[1]>2.5))
  assert.equal(model.markings.length,0)
})

test('Heist lights survive a waiting handoff or a final holder and retire with unclaimable loot', () => {
  const {w,p} = setup('heist')
  p.d = gateAhead(w,p)-30
  const lights = () => {
    const model = probe(w,p)
    model.contest()
    return model.lights.length
  }
  w.contest.carrier = -1
  assert.ok(lights()>0)
  for (const r of w.players) if (r !== p) r.finish = w.tick
  assert.equal(lights(),0)
  w.contest.carrier = p.id
  assert.ok(lights()>0)
})

test('elimination, detonation and bumper pulses animate once then clear', () => {
  for (const mode of ['elimination','potato','chaos']) {
    const {w,p} = setup(mode)
    const retired = mode==='elimination'
    if (mode==='chaos') w.contest.rule='pulse'
    const times = retired ? w.contest.out : w.contest.earned
    times[p.id] = w.tick
    assert.equal(contestOpacity(w,p,w.tick),1)
    w.tick+=hz/4
    assert.equal(contestOpacity(w,p,w.tick)<1,retired)
    const model = probe(w,p)
    model.contest()
    assert.ok(model.lights.some(l=>l.color===contestColors[mode]))
    w.tick+=hz
    assert.equal(contestOpacity(w,p,w.tick),retired ? 0 : 1)
    const after = probe(w,p)
    after.contest()
    assert.equal(after.lights.length,0)
  }
})

test('damage is local to one side and repair removes geometry and smoke', () => {
  for (const part of ['left','right','panel']) {
    const {w,p} = setup()
    w.living = new Int32Array(w.players.length*2)
    const before = probe(w,p)
    before.kart()
    damageKart(w,p,part)
    const after = probe(w,p)
    after.kart()
    assert.ok(after.lights.length>before.lights.length)
    if (part!=='panel') {
      const side = part==='left' ? -1 : 1
      const tire = (model,s) => model.rubber.filter(([x])=>x*s>rearTrack/2)
      assert.deepEqual(tire(before,-side),tire(after,-side))
      assert.notDeepEqual(tire(before,side),tire(after,side))
    }
    repairKart(w,p)
    const repaired = probe(w,p)
    repaired.kart()
    assert.deepEqual(before.rubber,repaired.rubber)
    assert.deepEqual(before.lights,repaired.lights)
  }
})

test('all mutations share the tilted body, pilot and lighting transform', () => {
  const {w,p} = setup()
  w.living = new Int32Array(w.players.length*2)
  const tested = new Set()
  for (w.tick=1;w.tick<20000 && tested.size<5;w.tick+=10) {
    const effect = mutation(w)
    if (!effect || tested.has(effect.kind) || mutationStrength(w)!==1) continue
    tested.add(effect.kind)
    const model = probe(w,p,[[0,1,0],[-1,0,0],[0,0,1]])
    model.kart()
    const [x,y,z] = model.drivers[0].right
    close(x,0)
    close(y,effect.scale)
    close(z,0)
    assert.ok(model.rubber.some(([u])=>u<-.65*effect.scale))
  }
  assert.equal(tested.size,5)
})

test('a real recording reaches only its own split seat through the production draw loop',async t => {
  const {w} = setup('echo')
  const seats = w.players.slice(0,2)
  for (let i = 0; i < hz; i++) {
    w.tick = i+1
    for (const r of seats) Object.assign(r,{d:60+i,v:hz,x:r.id*.6-.3})
    advanceContest(w)
  }
  w.tick++
  for (const r of seats) r.d = w.track.length + 60
  advanceContest(w)
  const ghosts = []
  const vehicle = createVehicle()
  const {gpu,dispose} = await renderTarget({},performance,(...args) => {
    const rider = args[2]
    if (rider.echo) ghosts.push(rider.echo)
    assert.equal(args.at(-1),w)
    return vehicle(...args)
  })
  t.after(dispose)
  gpu.frame(640,360,w.track,1)
  for (const r of seats) {
    gpu.view(r.id,true,false,w,r,320,cameraFor(w.track,r))
    assert.equal(ghosts.length,r.id+1)
    assert.equal(ghosts[r.id],w.contest.echoes[r.id])
    close(ghosts[r.id].x,r.x)
    close(ghosts[r.id].d,r.d + contestTuning.headStart)
  }
})

test('tow lights grow on the charging kart and switch off on release', () => {
  for (const format of ['leapfrog','chaos','echo']) {
    const {w,p} = setup(format)
    const light = ticks => {
      w.contest.tow[p.id] = ticks
      const model = probe(w,p)
      model.kart()
      return model.lights.filter(l=>l.color===contestColors[format])
    }
    assert.equal(light(4).length,2)
    assert.ok(light(4)[0].alpha > light(1)[0].alpha)
    assert.equal(light(0).length,0)
    assert.equal(light(-1).length,0)
  }
})
