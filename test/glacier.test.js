import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glacier, routeRows, water } from '../public/branches.js'
import { bermHeight, bermStart, frozenLane, glacierTerrain, skiDepth, snow } from '../public/glacier.js'
import { cleanInput, createGame, speedLimit, step } from '../public/game.js'
import { predictRace } from '../public/prediction.js'
import { snapshot, restore } from '../public/protocol.js'
import { circuits, driftThreshold, hoverHeight, hz, powerScale, roadHalfWidth } from '../public/track.js'
import { decodeState, createStateEncoder } from '../public/wire.js'
import { gas, run, mirrorPilot } from './race-fixture.js'

const shelf = {
  kind: glacier, start: 200, end: 560, phase: 0, shape: 0, side: 1, peak: 0, sway: 0,
}

// A flat shelf isolates the runner forces from curves, hills and wind.
function straight(x, state, route = glacier) {
  const w = createGame(385, { circuit: 0, laps: 1 }, [{}])
  w.tick = 84
  w.players.length = 1
  w.nextBall = w.end
  const t = w.track
  t.bend.fill(0)
  t.height.fill(0)
  t.weather = t.schedule = t.zones = t.perils = t.rings = t.gaps = t.tunnels = t.forks = t.objects = []
  t.voyages = route ? [shelf] : []
  Object.assign(w.players[0], { v: 49, d: shelf.start + 100, x, route }, state)
  return w
}

test('the moving racing line fits between the shoulders and both banks meet the road on a tangent', () => {
  const surfaces = new Set()
  for (let d = shelf.start; d <= shelf.end; d++) {
    const { center, radius } = frozenLane(shelf, d)
    assert.ok(radius * roadHalfWidth * 2 > 3.18)
    assert.ok(Math.abs(center) + radius < bermStart)
    assert.equal(glacierTerrain(shelf, d, center), 2)
    assert.equal(glacierTerrain(shelf, d, -bermStart), snow)
    assert.equal(glacierTerrain(shelf, d, bermStart), snow)
    surfaces.add(glacierTerrain(shelf, d, 0))
  }
  assert.equal(surfaces.size, 2)
  for (const side of [-1, 1]) {
    for (const seam of [shelf.start, shelf.end]) {
      assert.equal(bermHeight(shelf, seam, side), 0)
      assert.ok(skiDepth(shelf, seam + 0.01) < 1e-5 && skiDepth(shelf, seam - 0.01) < 1e-5)
    }
    const height = x => bermHeight(shelf, shelf.start + 50, x * side)
    assert.equal(height(bermStart), 0)
    assert.ok(height(0.92) > 0 && height(0.92) < height(1) && height(1) < height(1.16))
  }
})

test('long voyages add pads within reach and offer trick jumps only on the packed shoulder', () => {
  for (const kind of [glacier, water])
    for (const span of [234, 363, 450, 570, 780])
      for (let start = 300; start < 600; start += 9) {
        const f = { ...shelf, start, end: start + span, kind }
        const rows = routeRows([], [f], [], 5)
        const stations = [...new Set(rows.map(o => o.d))]
        assert.equal(rows.filter(o => o.type === 'box').length, 6)
        assert.ok(stations[0] >= start + 21 && stations.at(-1) <= f.end - 21)
        for (let i = 1; i < stations.length; i++) {
          const gap = stations[i] - stations[i - 1]
          assert.ok(gap >= 21 && gap <= 180)
        }
        const pads = rows.filter(o => o.type === 'boost')
        assert.equal(pads.length, stations.length - 2)
        if (kind === water) {
          for (let i = 1; i < pads.length; i++) assert.equal(pads[i].x, -pads[i - 1].x)
          continue
        }
        assert.ok(pads.length >= 2)
        for (const pad of pads) assert.equal(pad.x, frozenLane(f, pad.d).center)
        const jumps = rows.filter(o => o.type === 'ramp')
        assert.ok(jumps.length)
        for (const jump of jumps) {
          assert.equal(glacierTerrain(f, jump.d, jump.x), snow)
          const pad = pads.find(o => o.d === jump.d)
          assert.ok(Math.abs(jump.x - pad.x) > 0.6)
        }
      }
})

test('gliding gains speed and turbo life while snow catches a slide and braking bites into ice', () => {
  const fast = run(straight(0.24), 36)
  const slow = run(straight(-0.58), 36)
  assert.equal(fast.terrain, 2)
  assert.equal(slow.terrain, snow)
  assert.ok(fast.v > slow.v + 7)
  assert.equal(run(straight(0.24, { boost: 60 }), 18).boost, 51)
  assert.equal(run(straight(-0.58, { boost: 60 }), 18).boost, 42)
  const slide = (x, brake = false, car = 0) =>
    run(straight(x, { lateral: 1, car }), 10, { ...gas, steer: -0.55, brake })
  const ice = slide(0.24)
  const tap = slide(0.24, 0.35)
  const stop = slide(0.24, true)
  assert.ok(ice.lateral > tap.lateral && tap.lateral > stop.lateral)
  assert.ok(ice.v > tap.v && tap.v > stop.v)
  assert.ok(slide(0.24, false, 5).lateral < ice.lateral)
  assert.ok(slide(-0.58).lateral < 0 && ice.lateral > 0)
})

test('a controlled change of edge earns a drift turbo on straight ice, even when released on snow', () => {
  for (const route of [glacier, 0]) {
    const w = straight(0.01, {}, route)
    const p = run(w, 26, { ...gas, steer: 1, drift: true })
    assert.equal(p.charge, 0)
    run(w, 17, { ...gas, steer: -1, drift: true })
    assert.equal(p.charge >= driftThreshold, !!route)
    if (route) assert.equal(p.terrain, snow)
    run(w)
    assert.equal(!!p.boost, !!route)
    assert.equal(p.charge, 0)
  }
})

test('a soft snowbank damps the impact, preserves charge and gives no protection against a trap', () => {
  for (const side of [-1, 1]) {
    const strike = route => {
      const w = straight(0.9999 * side, { lateral: 1.7 * side, boost: 40, charge: 0.4 }, route)
      run(w, 1, { ...gas, steer: side, drift: true })
      return w
    }
    const w = strike(glacier)
    const p = w.players[0], rail = strike(0).players[0]
    assert.equal(p.fx, 'bank')
    assert.equal(p.contact, w.tick)
    assert.ok(p.v < 49 && p.v > rail.v)
    assert.ok(rail.lateral * side < p.lateral * side && p.lateral * side < 0)
    assert.equal(p.charge, 0.4)
    assert.ok(p.boost && !p.immune && !p.rescue)
    w.traps.push({ type: 'gum', d: p.d + 0.1, x: p.x, owner: 1, route: glacier, expires: w.tick + 60 })
    run(w)
    assert.ok(p.stun && !p.boost)
  }
})

test('a low hop clears a level bumper but clips one riding higher on the bank', () => {
  for (const x of [0.6, 0.99]) {
    const w = straight(x, { lateral: -1 })
    const p = w.players[0]
    const q = { ...p, id: 1, x: x - 0.14, lateral: 1, jump: 12, air: 47 }
    w.players.push(q)
    step(w, [gas, gas])
    assert.ok(hoverHeight(q) > 1.32)
    assert.equal(p.contact, q.contact)
    assert.equal(p.contact === w.tick, x > bermStart)
  }
})

test('jump clocks and trick inputs survive crossing the glacier and a late network correction', () => {
  for (const entering of [true, false]) {
    const at = entering ? shelf.start : shelf.end
    const before = entering ? 0 : glacier
    const after = entering ? glacier : 0
    const server = straight(0, { d: at - 0.1, route: before, jump: 29, air: 47, trick: 1 })
    const client = structuredClone(server)
    const race = predictRace(client, 0, { capture() {} })
    Object.assign(client.players[0], { d: at + 0.7, route: after })
    race.display()
    server.tick++
    race.sync(snapshot(server))
    const pose = race.display().players[0]
    assert.equal(pose.route, after)
    assert.ok(pose.d > at && pose.jump === 29)
    const p = run(server, 1, { ...gas, drift: true })
    assert.equal(p.route, after)
    assert.equal(p.jump, 28)
    assert.ok(p.twist && !p.altitude && !p.climb && !p.trim)
    run(server, 28)
    assert.equal(p.landing, server.tick)
    assert.equal(p.fx, 'perfect')
  }
})

test('ice, powder, entry and impact packets restore signed steering, bank contact and terrain', () => {
  const states = [
    [0, { d: shelf.start - 0.05, route: 0 }, 'glacier'],
    [0.24, { terrain: snow }, 'ice'],
    [-0.58, { terrain: 2 }, 'snow'],
    [-0.9999, { lateral: -1.7 }, 'bank'],
  ]
  for (const [x, state, effect] of states) {
    const w = straight(x, state)
    const a = structuredClone(w), b = structuredClone(w)
    const p = run(w, 1, { ...gas, steer: -0.7 })
    assert.equal(p.fx, effect)
    const packet = snapshot(w)
    const decoded = decodeState(createStateEncoder()(packet))
    assert.deepEqual(decoded, packet)
    restore(a, decoded)
    restore(b, JSON.parse(JSON.stringify(packet)))
    assert.deepEqual(snapshot(a), packet)
    for (let i = 0; i < 12; i++) {
      const input = { ...gas, steer: -0.21, brake: 0.35, drift: i < 6 }
      run(a, 1, input)
      run(b, 1, input)
      assert.deepEqual(snapshot(a), snapshot(b))
    }
  }
})

test('an AI crossing matches a human replaying its steering, braking, drift and items tick for tick', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(1803 + circuit, { circuit, laps: 3, power: 2, level: 2 }, [{}])
    const f = w.track.voyages.find(f => f.kind === glacier)
    w.players.length = 2
    w.pace = 750
    w.tick = 200
    w.nextBall = w.end
    w.track.schedule = []
    const p = w.players[1]
    Object.assign(p, { d: f.start - 3, v: 68, x: 0 })
    const { advance } = mirrorPilot(w, p)
    for (let i = 0; p.d < f.end && i < hz * 24; i++) {
      const input = advance()
      assert.deepEqual(cleanInput(input), input)
      assert.ok(p.v <= speedLimit * powerScale[w.power] && Math.abs(p.x) <= 1)
    }
    assert.ok(p.d >= f.end && p.boxD > f.start && !p.rescue && !p.route)
    assert.equal(p.terrain, -1)
  }
})
