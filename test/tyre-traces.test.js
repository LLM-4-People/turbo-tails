import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { channel, express, glacier, scenic, sky, water } from '../public/branches.js'
import { hz, rearAxle, rearTrack, roadHalfWidth } from '../public/chassis.js'
import { shoreline } from '../public/track.js'
import { blizzard, fog, rain, sandstorm } from '../public/weather.js'
import { tyreTraces } from '../public/tyre-traces.js'

function rig() {
  const w = createGame(42,{circuit:0},[{}])
  w.players.length = 1
  const p = w.players[0]
  Object.assign(p,{ d: 110, x: 0, v: 48, tire: 68, roll: .05 })
  const track = w.track
  track.gaps = track.tunnels = track.forks = track.voyages = track.weather = track.zones = []
  w.tick = 120
  function view(pan = 0, immersive = false) {
    const lines = [], spray = []
    const world = {
      start: 0, end: 600, immersion: +immersive,
      at(d,x,y,out) {
        assert.ok(out)
        out[0] = x + pan
        out[1] = y
        out[2] = d
        return out
      },
    }
    tyreTraces({
      distance: () => true,
      quad(a,b,c,d,color,m,uv,alpha) {
        assert.equal(m,-1)
        assert.ok(alpha > 0 && alpha < .65)
        const points = [a,b,c,d].map(v => v.slice())
        assert.ok(points.flat().every(Number.isFinite))
        lines.push({ points,color,alpha })
      },
      billboard(pos,width,height,uv,color,alpha,material) {
        assert.ok(pos.every(Number.isFinite) && alpha > 0)
        spray.push({ pos:pos.slice(), color, material })
      },
    },world,w,p,w.tick)
    return { lines,spray }
  }
  function advance(ticks = 2) {
    w.tick += ticks
    p.d += p.v*ticks/hz
    return view()
  }
  return { w,p,track,view,advance }
}

test('rear contact paths stay fixed on the road through steering and reproject once per split camera', () => {
  const { p,view,advance } = rig()
  assert.equal(view().lines.length,0)
  const frame = advance()
  assert.equal(frame.lines.length,2)
  const [left,right] = frame.lines
  assert.ok(left.alpha > right.alpha)
  const center = (a,b) => (a[0]+b[0])/2
  assert.equal(center(...left.points),-rearTrack)
  assert.equal(center(...right.points),rearTrack)
  assert.equal(left.points[0][2],p.d+rearAxle)
  assert.deepEqual(view(),frame)
  const other = view(4)
  assert.equal(other.lines.length,frame.lines.length)
  assert.equal(other.lines[0].points[0][0],left.points[0][0]+4)
  Object.assign(p,{ x: .11, steer: .8, slide: .72 })
  const turning = advance()
  assert.equal(turning.lines.length,4)
  assert.deepEqual(turning.lines[1].points,left.points)
  assert.equal(view(0,true).lines.length,0)
  for (let i = 0; i < 30; i++) assert.ok(advance().lines.length <= 18)
})

test('a flyover and a partial replay cannot size the contact history for the rest of the grid', () => {
  const { w,p,view,advance } = rig()
  w.players = []
  assert.equal(view().lines.length,0)
  w.players = [p]
  view()
  assert.equal(advance().lines.length,2)
  w.players.push({ ...p, id: 3, x: .5 })
  advance()
  assert.equal(advance().lines.length,8)
})

test('no wake bridges a seek, a fall, a landing or a transformed section', () => {
  for (const off of [{ jump: 15 }, { rescue: 35 }, { route: sky }, { route: water }, { route: glacier }, { finish: 12 }]) {
    const { p,view,advance } = rig()
    p.terrain = 0
    view()
    assert.ok(advance().spray.length)
    Object.assign(p,off)
    assert.deepEqual(advance(),{ lines: [], spray: [] })
    Object.assign(p,{ jump: 0, rescue: 0, route: 0, finish: 0 })
    assert.equal(advance().lines.length,0)
    assert.equal(advance().lines.length,4)
    assert.equal(advance(-4).lines.length,0)
    assert.equal(advance(24).lines.length,0)
    p.x += .6
    assert.equal(advance().lines.length,0)
  }
})

test('a moving shoreline can wet just one tyre, including when the driver has yet to cross it', () => {
  const { p,w,track,view,advance } = rig()
  p.tire = 0
  const zone = { d: 0, end: 500, side: 1 }
  track.zones = [zone]
  p.x = shoreline(track,zone,p.d+rearAxle,w.tick)
  view()
  const { lines,spray } = advance()
  assert.equal(lines.length,2)
  assert.ok(lines.every(line => line.points.every(([x]) => x > p.x*roadHalfWidth)))
  assert.ok(lines.some(line => line.points.some(([,y]) => y > .08)))
  assert.ok(spray.some(s => s.material === -4))
  assert.ok(spray.some(s => s.material === -17))
})

test('rain displaces water, loose grit disperses, fog and tunnel shelter leave dry tyres', () => {
  for (const type of [rain,sandstorm,blizzard,fog]) {
    const { p,track,view,advance } = rig()
    p.tire = 0
    track.weather = [{ type, power: 1, start: 0, end: 540 }]
    view()
    const { lines,spray } = advance()
    assert.equal(lines.length,type === fog ? 0 : type === rain ? 4 : 2)
    assert.equal(spray.some(s => s.material === -4),type === rain)
    assert.equal(spray.some(s => s.material === -17),type !== fog)
    track.tunnels = [{ start: 10, end: 500 }]
    advance(10)
    assert.deepEqual(advance(),{lines:[],spray:[]})
  }
})

test('road marks use the elevation, scale and lateral position of the selected deck', () => {
  for (const route of [express,scenic]) {
    const { p,track,view,advance } = rig()
    const f = { kind:0, start:0, end:380, shape:0, side:1, phase:.57, peak:15 }
    track.forks = [f]
    Object.assign(p,{route,x:.13})
    view()
    const [left] = advance().lines
    const d = p.d+rearAxle
    const q = channel(f,d,route)
    assert.ok(Math.abs(left.points[0][1]-q.y-.05)<1e-8)
    const center = (left.points[0][0]+left.points[1][0])/2
    const expected = q.center + p.x*roadHalfWidth*channel(f,p.d,route).scale - rearTrack
    assert.ok(Math.abs(center-expected)<1e-8)
  }
})

test('water carries launch velocity at normal and boosted speeds then falls behind under drag', () => {
  for (const speed of [50,98]) {
    const { p,view,advance } = rig()
    Object.assign(p,{ terrain: 0, v: speed })
    view()
    advance()
    const { spray } = advance()
    const drops = spray.filter(s => s.material === -4)
    assert.equal(drops.length,4)
    const tail = p.d + rearAxle
    const fresh = tail - drops[0].pos[2]
    const older = tail - drops[1].pos[2]
    assert.ok(fresh > 0 && fresh < 2*speed/hz)
    assert.ok(older > 2*fresh && older < 4*speed/hz)
  }
})
