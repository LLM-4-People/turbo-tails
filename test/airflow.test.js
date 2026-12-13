import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, idle, step } from '../public/game.js'
import { deckLift, rampRise, requiredSpeed } from '../public/gaps.js'
import { restore, snapshot } from '../public/protocol.js'
import { glideLanding, hoverHeight, hz } from '../public/track.js'
import { riderLine } from '../public/channels.js'
import { sky, water, glacier } from '../public/branches.js'
import { sandstorm } from '../public/weather.js'
import { gas, use as trigger, run } from './race-fixture.js'

test('a high leap settles into each passage without a one-frame drop', () => {
  for (const kind of [sky,water,glacier]) {
    const w=createGame(6,{circuit:0,laps:3,power:2},[{skin:1,car:4}])
    const p=w.players[0], f=w.track.voyages.find(v=>v.kind===kind)
    w.players.length = 1
    w.tick=2
    Object.assign(p,{d:f.start-63,x:0,item:9,v:72})
    let before
    for (let t=0;t<90&&!p.route;t++) {
      before=hoverHeight(p)
      step(w,[t?gas:trigger])
    }
    assert.equal(p.route,f.kind)
    assert.ok(before>1)
    for(let i=0;i<28;i++){
      const lift=hoverHeight(p)+riderLine(w.track,p).lift
      assert.ok(Math.abs(before-lift)<.48)
      before=lift
      step(w,[gas])
    }
  }
})

function straight(speed = 52) {
  const w = createGame(420, { circuit: 1, laps: 1, power: 2 }, [{}])
  w.tick = hz
  w.players.length = 1
  const t = w.track
  t.bend.fill(0)
  t.height.fill(0)
  t.gaps = t.perils = t.voyages = t.forks = t.tunnels = t.objects = t.schedule = t.zones = t.weather = []
  Object.assign(w.players[0], { x: 0, d: 299.999, v: speed })
  return w
}

function launch(speed, gap = { start: 300, end: 327 }) {
  const w = straight(speed)
  w.track.gaps = [gap]
  run(w)
  return w
}

test('chasm flight follows one ballistic arc through the moving camera plane and far lip', () => {
  for (const span of [21, 24, 27]) {
    const gap = { start: 300, end: 300 + span }
    for (const speed of [requiredSpeed(gap), 52, 108]) {
      const w = launch(speed, gap)
      const p = w.players[0]
      const y = () => deckLift(w.track, p.d) + hoverHeight(p)
      const path = [y()]
      assert.ok(Math.abs(path[0] - rampRise) < 1e-8)
      while (p.jump) {
        const ahead = hoverHeight(p, 1)
        run(w)
        assert.ok(Math.abs(hoverHeight(p) - ahead) < 0.001)
        path.push(y())
      }
      assert.equal(path.at(-1), 0)
      assert.ok(p.d >= gap.end && !p.rescue)
      for (let i = 2; i < path.length; i++) {
        const gravity = (2 * path[i - 1] - path[i] - path[i - 2]) * hz * hz
        assert.ok(Math.abs(gravity - 24) < 0.3)
      }
    }
  }
})

test('a short launch continues sinking right into the fall animation', () => {
  for (const speed of [1, 9, 15, 23]) {
    const w = launch(speed)
    const p = w.players[0]
    run(w, p.jump - 6)
    let previous = hoverHeight(p)
    while (p.jump > 1) {
      const now = hoverHeight(run(w))
      assert.ok(now > 0 && now < previous && previous - now < 0.25)
      previous = now
    }
    run(w)
    assert.ok(p.rescue && !p.takeoff)
  }
})

test('a spring redirects even a high crossing without teleporting or rearming a roll', () => {
  const w = launch(70)
  const p = w.players[0]
  run(w, p.jump - 24)
  const expected = hoverHeight(run(structuredClone(w)))
  assert.ok(expected > 3)
  p.item = 11
  run(w, 1, trigger)
  assert.equal(p.jump, 24)
  assert.ok(Math.abs(expected - hoverHeight(p)) < 1e-9)
  assert.ok(!p.trick)
  const copy = straight()
  restore(copy, JSON.parse(JSON.stringify(snapshot(w))))
  const q = copy.players[0]
  while (p.jump) {
    assert.ok(Math.abs(hoverHeight(q) - hoverHeight(p)) < 0.001)
    run(copy)
    run(w)
  }
  assert.equal(p.landing, q.landing)
  assert.equal(hoverHeight(p), 0)
  assert.equal(p.takeoff, 0)
})

test('a delayed gap snapshot reconstructs altitude and sink rate between packets', () => {
  const server = launch(72)
  const client = structuredClone(server)
  const p = server.players[0]
  const q = client.players[0]
  while (p.jump) {
    if (server.tick % 4 === 1) restore(client, JSON.parse(JSON.stringify(snapshot(server))))
    run(client)
    run(server)
    assert.ok(Math.abs(q.d - p.d) < 0.001)
    assert.ok(Math.abs(hoverHeight(q) - hoverHeight(p)) < 0.001)
    assert.ok(Math.abs(hoverHeight(q, 1) - hoverHeight(p, 1)) < 0.001)
  }
  assert.equal(p.landing, q.landing)
})

test('a bare kart coasts in flight with quadratic drag and limited steering authority', () => {
  function coast(speed, input) {
    const w = straight(speed)
    w.players[0].item = 5
    run(w, 1, trigger)
    return run(w, 12, input)
  }
  const slow = coast(38, idle)
  const fast = coast(76, gas)
  const ratio = (76 - fast.v) / (38 - slow.v)
  assert.ok(ratio > 3.9 && ratio < 4)
  assert.equal(fast.v, coast(76, idle).v)
  const steer = { ...gas, steer: 1 }
  const turn = coast(76, steer)
  assert.ok(turn.v < fast.v && turn.x > coast(38, steer).x && turn.x < 0.1)
})

function wing() {
  const w = straight(68)
  Object.assign(w.players[0], { glide: 0, air: 180, jump: 90, rings: 2 })
  return w
}

test('wing steering trades lift for a tighter turn, and crosswinds push both ways', () => {
  const trim = run(wing(), 20)
  const bank = run(wing(), 20, { ...gas, steer: 0.8 })
  const brake = run(wing(), 20, { ...gas, steer: 0.8, brake: true })
  assert.ok(hoverHeight(trim) > hoverHeight(bank))
  assert.ok(brake.x > bank.x && bank.x > trim.x && brake.v < bank.v - 3)
  const wind = (side) => {
    const w = wing()
    w.track.weather = [{ type: sandstorm, start: 150, end: 600, power: 1, side, phase: 0 }]
    return run(w, 30).x
  }
  assert.ok(wind(1) > 0.04)
  assert.equal(wind(1), -wind(-1))
})

test('a wing flares before touchdown, even when the pilot stalls it early', () => {
  for (const stalled of [true, false]) {
    const w = wing()
    const p = w.players[0]
    if (stalled) p.v = 9
    run(w, 1, idle)
    if (stalled) assert.equal(p.jump, glideLanding)
    run(w, p.jump - 8, idle)
    const height = hoverHeight(p)
    run(w, 7, idle)
    const sink = hoverHeight(p) * hz
    assert.ok(sink > 1 && sink < 3)
    assert.ok((height * hz) / 8 > sink * 1.6)
    run(w, 1, idle)
    assert.ok(!p.jump && p.glide < 0 && p.landing === w.tick)
  }
})
