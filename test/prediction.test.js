import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, step, standings } from '../public/game.js'
import { fromSeed, hz, maxRacers, roadHalfWidth, visibleObjects } from '../public/track.js'
import { express, scenic, sky, water, glacier, junction, rescueTicks, reformTick } from '../public/branches.js'
import { glacierTerrain } from '../public/glacier.js'
import { snapshot, restore } from '../public/protocol.js'
import { createStateEncoder, decodeState } from '../public/wire.js'
import { predictRace } from '../public/prediction.js'
import { contestTuning, spectatorPace } from '../public/contest.js'
import { createRaceCues } from '../public/race-cues.js'
import { forwardSpeed } from '../public/chassis.js'
import { vaultCue, vaultTiming, vaultWindow } from '../public/vault.js'
import { dizzyTicks, heldSteer, wobbleSteer } from '../public/fizz.js'
import { createInterpolation } from '../public/interpolation.js'
import { cameraRoll } from '../public/replay.js'
import { raceMeter } from '../public/race-meter.js'
import { newReport } from '../public/race-report.js'
import { itemRoad, stack } from './item-fixture.js'

const gas = { gas: 1 }

test('camera correction cannot open or close the summit release window', () => {
  const make = () => createGame(17, { circuit: 0, laps: 1, racers: 4 }, [{}])
  for (const side of [-1, 1]) {
    const server = make(), client = make()
    const prediction = predictRace(client, 0, cameraRoll(client, [0]))
    const present = createInterpolation()
    const kart = server.players[0]
    server.tick = 100
    Object.assign(kart, { x: 0, v: 49, slide: .99 })
    const hill = server.track.crests.find(c => c.end - c.d > 95)
    const gate = hill.d - forwardSpeed(kart) * vaultTiming.start
    kart.d = gate + 2 * side
    prediction.sync(snapshot(server), true)
    prediction.display()
    server.tick++
    kart.d = gate - 2 * side
    prediction.sync(snapshot(server))
    const view = present(prediction.display(), .25)
    const pose = view.players[0]
    assert.ok((pose.d - gate) * side > 0)
    assert.equal(vaultWindow(vaultCue(view, pose)), side < 0)
    assert.equal(vaultCue(view, pose), vaultCue(client, client.players[0]))
  }
})

test('an unobserved brake at the cutoff cannot retire a live seat or play a false knockout', () => {
  const make = () => createGame(219, { format: 'elimination', circuit: 0, racers: 4, laps: 2 }, [{}, {}, {}, {}])
  const server = make(), client = make()
  const cutoff = server.contest.next
  server.tick = cutoff - 10
  for (const [i, p] of server.players.entries())
    Object.assign(p, { d: [130, 130.01, 200, 221][i], v: 35, x: i % 2 ? .65 : -.65 })
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const out = []
  const sound = createRaceCues((key, _, seat) => { if (key === 'out') out.push(seat) })
  race.sync(snapshot(server), true)
  while (server.tick < cutoff + 2) {
    step(server, [gas, { brake: true }, gas, gas])
    race.advance(gas)
    const view = race.display()
    sound(view, [0, 1])
    assert.equal(client.contest.out[0], 0)
    assert.equal(view.players[0].finish, 0)
  }
  assert.equal(server.contest.out[1], cutoff)
  assert.deepEqual(out, [])
  race.sync(snapshot(server))
  assert.deepEqual(race.display().contest.out, server.contest.out)
  race.advance(gas)
  sound(race.display(), [0, 1])
  assert.deepEqual(out, [1])
})

test('score and cargo announcements wait for the authority even when controls replay locally', () => {
  for (const format of ['potato', 'heist', 'leapfrog']) {
    const make = () => createGame(312, { circuit: 0, format, racers: 4 }, [{}])
    const client = make(), server = make()
    const race = predictRace(client, 0, cameraRoll(client, [0]))
    server.tick = 30
    race.sync(snapshot(server))
    const field = format === 'potato' ? 'earned' : 'score'
    client.contest[field][0] = 7
    client.contest.carrier = (server.contest.carrier + 1) % client.players.length
    const view = race.display()
    assert.equal(view.contest[field][0], 0)
    assert.equal(view.contest.carrier, server.contest.carrier)
    server.contest[field][0] = 2
    server.tick++
    race.sync(snapshot(server))
    assert.equal(race.display().contest[field][0], 2)
  }
})

test('a retired spectator follows the faster clock without stalling the control connection', () => {
  const world = createGame(834, { format: 'elimination', circuit: 0, laps: 3 }, [{}])
  const { spectatorDelay, spectatorRamp, spectatorMax } = contestTuning
  const out = world.contest.next
  world.players[0].finish = world.contest.out[0] = out
  world.contest.next += out
  world.tick = out + spectatorDelay + spectatorRamp
  const race = predictRace(world, 0, cameraRoll(world, [0]))
  assert.equal(spectatorPace(world), spectatorMax)
  const before = world.tick
  for (let i = 0; i < 4; i++) race.advance(gas)
  assert.equal(race.display().tick - before, 4 * spectatorMax)
  assert.equal(race.stalled(), false)
})

function straight(forks = false) {
  const w = createGame(385, { circuit: 2, power: 2, laps: 3 }, [{ car: 7 }, { car: 7 }])
  w.players.length = 2
  w.track.bend.fill(0)
  w.track.height.fill(0)
  for (const field of [
    'objects',
    'weather',
    'schedule',
    'rings',
    'zones',
    'gaps',
    'tunnels',
    'perils',
  ])
    w.track[field] = []
  if (!forks) w.track.forks = w.track.voyages = []
  w.tick = 120
  for (const p of w.players) Object.assign(p, { v: 68, d: p.id ? 160 : 100, x: p.id ? 0.45 : 0 })
  return w
}

test('predicting a remote wheel does not apply its visible sway twice', () => {
  const server = straight(), client = straight()
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const p = server.players[1]
  const duration = p.dizzy = dizzyTicks(p)
  let error = 0
  for (let n = 0; n < duration; n++) {
    if (n % 4 === 0) race.sync(snapshot(server), !n)
    step(server, [gas, gas])
    race.advance(gas)
    error += Math.abs(client.players[1].steer - p.steer)
  }
  assert.ok(error / duration < .03)
  assert.equal(p.dizzy, 0)
  assert.equal(heldSteer(p, server.tick), p.steer)
  assert.equal(wobbleSteer(p, server.tick, -.75), -.75)
})

test('remote drivers hold the last observed vertical control between snapshots', () => {
  for(const kind of [sky,water]) for(const action of [{drift:true}, {brake:1}, {brake:.37}]){
    const server = straight(true)
    const client = straight(true)
    const f = server.track.voyages.find(v=>v.kind===kind)
    const p = server.players[1]
    Object.assign(p, { route:f.kind, x:0, d:f.start+60, v:48 })
    const inputs = [gas,{...gas,...action}]
    const race = predictRace(client,0,cameraRoll(client,[0]))
    for (let i=0;i<5;i++) step(server,inputs)
    race.sync(snapshot(server),true)
    for(let i=0;i<12;i++){
      step(server,inputs)
      race.advance(gas)
      assert.ok(Math.abs(race.display().players[1].altitude-p.altitude)<.01)
    }
  }
})

// Reliable ordered delivery in each direction, with two control samples
// per server packet. A slow packet holds all later ones until it arrives.
function orderedLink(server, race, delay) {
  const incoming = [],
    outgoing = []
  let held = {}
  return (n, input) => {
    if (n % 2 === 0) outgoing.push({ due: n + delay(n), seq: race.sent(input), input })
    while (outgoing[0]?.due <= n) {
      // The host preserves a one-shot press coalesced with its release.
      const pressed = held.input?.use
      held = outgoing.shift()
      if (pressed) held.input = { ...held.input, use: true }
    }
    step(server, [held.input, gas])
    if (held.input?.use) held.input = { ...held.input, use: false }
    if (server.tick % 4 === 0)
      incoming.push({ due: n + delay(n), packet: { ...snapshot(server), ack: [held.seq] } })
    let received = 0
    while (incoming[0]?.due <= n) {
      race.receive(incoming.shift().packet)
      received++
    }
    race.flush()
    return received
  }
}

test('a delayed item press coinciding with a refill is reported once across corrections', () => {
  const server = itemRoad(), client = itemRoad()
  for (const w of [server, client]) {
    Object.assign(w.players[0], { x: 0, d: 100, v: 43 })
    Object.assign(w.players[1], { x: .8, d: 200, v: 43 })
    for (let d = 120; d < 1000; d += 30) w.track.objects.push({ type: 'box', d, x: 0, reward: 1 })
  }
  const report = Object.assign(newReport(), { mode: 'online' })
  const meter = raceMeter(report, client)
  const race = predictRace(client, 0, cameraRoll(client, [0]), undefined, meter.confirm)
  const rand = fromSeed(401)
  const transfer = orderedLink(server, race, () => 2 + Math.floor(rand() * 6) + (rand() > .9 ? 7 : 0))
  let pickups = 0
  for (let n = 0; n < 550; n++) {
    const input = { gas: 1, brake: n % 75 > 53, use: n > 0 && n < 480 && n % 68 === 0 }
    transfer(n, input)
    if (server.players[0].pickup === server.tick) pickups++
    race.advance(input)
    meter.sample(n * 1000 / hz, client, input)
  }
  // The seventh press empties a slot just as prediction reaches a box.
  // On the server the full stack overflows first, then the press arrives.
  assert.ok(race.receive({ ...snapshot(server), done: true }))
  meter.finish(client)
  assert.equal(report.uses, 7)
  assert.equal(report.boosts, 7)
  assert.equal(report.pickups, pickups)
  assert.equal(report.frames, 549)
  assert.equal(report.brakes, 7)
})

test('ordered jittery packets keep the camera moving and steering responsive', () => {
  const server = straight(),
    client = straight(),
    ideal = straight()
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const rand = fromSeed(1876)
  const transfer = orderedLink(server, race, () => 3 + Math.floor(rand() * 5))
  let previous = client.players[0].d
  let distanceError = 0,
    sideError = 0,
    steerError = 0,
    count = 0
  for (let n = 0; n < 20 * hz; n++) {
    const input = { ...gas, steer: 0.4 * Math.sin((n * Math.PI) / 26) }
    transfer(n, input)
    step(ideal, [input, gas])
    race.advance(input)
    const [p, rival] = race.display().players
    if (n > 2 * hz) {
      const travel = p.d - previous
      assert.ok(travel > 0 && travel < 2.1, 'no stalls, reversals or large jumps')
      assert.ok(Math.abs(rival.v - server.players[1].v) < 0.1, 'remote throttle stays down')
      distanceError += Math.abs(travel - p.v / hz)
      sideError += Math.abs(p.x - ideal.players[0].x) * roadHalfWidth
      steerError += Math.abs(p.steer - ideal.players[0].steer)
      count++
    }
    previous = p.d
  }
  assert.ok(distanceError / count < 0.015)
  assert.ok(sideError / count < 0.25)
  assert.ok(steerError / count < 0.01)
})

test('a burst of delayed acknowledgements cannot jerk the chase camera or oscillate its clock', () => {
  const client = straight(),
    server = straight()
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const rand = fromSeed(1876)
  // 33–100 ms each way plus occasional 217 ms delays. Several snapshots
  // report the same held input before the blocked controls reach the host.
  const transfer = orderedLink(server, race, (n) =>
    2 + Math.floor(rand() * 5) + (n % 347 < 12 ? 13 : 0)
  )
  let last = client.players[0].d,
    travel = 0,
    adjustments = 0,
    burst = 0
  for (let n = 0; n < 30 * hz; n++) {
    const tick = client.tick
    burst = Math.max(burst, transfer(n, gas))
    if (n > 3 * hz) adjustments += Math.abs(client.tick - tick)
    race.advance(gas)
    const { d } = race.display().players[0]
    if (n > 3 * hz) {
      assert.ok(d > last && d - last < 2, 'forward progress each frame')
      assert.ok(Math.abs(d - last - travel) < 0.12, 'smooth changes in travel per frame')
      assert.ok(Math.abs(client.tick - server.tick - 4) <= 2, 'prediction stays near the uplink delay')
    }
    travel = d - last
    last = d
  }
  assert.ok(burst >= 4)
  assert.ok(adjustments < 10)
})

test('prediction still follows a sustained change in latency in either direction', () => {
  const client = straight(),
    server = straight()
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const delay = (n) => n >= 4 * hz && n < 10 * hz ? 7 : 2
  const transfer = orderedLink(server, race, delay)
  const present = createInterpolation()
  let last = -1, distance = client.players[0].d, shown = distance
  let clock = present(race.display(), 0).tick
  for (let n = 0; n < 16 * hz; n++) {
    transfer(n, gas)
    race.advance(gas)
    const scene = race.display()
    if (n === 4 * hz - 1 || n === 10 * hz - 1 || n === 16 * hz - 1)
      assert.ok(Math.abs(client.tick - server.tick - delay(n)) <= 1)
    // A hidden tab can advance without painting. Sample both halves of
    // the next displayed step, including when the lead grows or shrinks.
    if (n % 5 === 0) continue
    const d = scene.players[0].d
    const stride = (d - distance) / (n - last)
    for (const phase of [-.25, .25]) {
      const frame = present(scene, phase)
      assert.ok(frame.tick >= clock, 'a shorter lead cannot rewind the HUD and effects')
      clock = frame.tick
      const position = frame.players[0].d
      assert.ok(position > shown)
      assert.ok(Math.abs(position - d - stride * phase) < 1e-8)
      shown = position
    }
    last = n
    distance = d
  }
})

test('a countdown holds through a shorter lead and a stall but cuts on same-tick resume', () => {
  const client = straight(), server = straight()
  client.tick = server.tick = -3 * hz
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const present = createInterpolation()
  const paint = phase => present(race.display(), phase, race.stalled()).tick
  assert.equal(paint(-.25), client.tick - .25)
  let ack
  for (let i = 0; i < 3; i++) {
    ack = race.sent(gas)
    race.advance(gas)
  }
  const prior = paint(.25)
  step(server, [gas, gas])
  const packet = { ...snapshot(server), ack: [ack] }
  race.receive(packet)
  race.advance(gas)
  assert.equal(paint(-.25), prior)
  assert.ok(paint(.5) > prior)

  for (let i = 0; i < hz; i++) race.advance(gas)
  assert.ok(race.stalled())
  const held = paint(.25)
  assert.ok(held < 0 && held > server.tick)
  assert.equal(paint(-.25), held)
  race.receive(packet, true)
  assert.equal(paint(-.25), server.tick)
  assert.equal(paint(-.5), server.tick)
  race.advance(gas)
  assert.equal(paint(-.25), server.tick + .75)
})

test('the display holds through a stall and cuts to a reclaimed seat before measuring again', () => {
  const client = straight()
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const present = createInterpolation()
  const paint = phase => present(race.display(), phase, race.stalled()).players[0].d
  paint(0)
  for (let n = 0; n < hz; n++) {
    race.advance(gas)
    paint(.4)
  }
  assert.ok(race.stalled())
  const held = paint(-.4)
  race.advance(gas)
  assert.equal(paint(.4), held)

  // This correction is short enough to look like a normal stride.
  const server = straight()
  const corrected = Math.floor(held) + 1
  server.tick = client.tick + 1
  server.players[0].d = corrected
  race.receive(snapshot(server), true)
  assert.equal(paint(.4), corrected)
  assert.equal(paint(.6), corrected)
  race.advance(gas)
  assert.ok(paint(-.4) > corrected)
})

test('a packet burst records every confirmation and only projects the newest one', () => {
  const server = straight(),
    client = straight(),
    immediate = straight()
  for (const world of [server, client, immediate])
    Object.assign(world.players[0], { item: 1, reserve: 2 })
  const ticks = []
  const race = predictRace(client, 0, { capture: () => ticks.push(client.tick) })
  const reference = predictRace(immediate, 0, cameraRoll(immediate, [0]))
  for (let n = 0; n < 20; n++) {
    for (const r of [race, reference]) {
      if (n % 2 === 0) r.sent({ ...gas, use: n === 18 })
      r.advance(gas)
      r.display()
    }
  }
  for (let n = 1; n <= 16; n++) {
    step(server, [gas, gas])
    if (n % 4) continue
    const packet = { ...snapshot(server), ack: [n / 2] }
    reference.sync(packet)
    race.receive(packet)
    assert.equal(client.tick, packet.tick)
    assert.equal(client.players[0].item, 1)
  }
  assert.deepEqual(ticks, [124, 128, 132, 136])
  race.flush()
  assert.equal(client.players[0].item, 2)
  assert.deepEqual(snapshot(client), snapshot(immediate))
  assert.deepEqual(snapshot(race.display()), snapshot(reference.display()))

  // A final result supersedes an outstanding projection immediately.
  step(server, [gas, gas])
  race.receive(snapshot(server))
  server.done = true
  const final = snapshot(server)
  assert.equal(race.receive(final), true)
  race.flush()
  assert.deepEqual(snapshot(race.display()), final)
})

test('local and remote jumps, landings and boost runout match the server at the predicted tick', () => {
  const server = straight(),
    client = straight()
  for (const w of [server, client]) w.track.gaps = [{ start: 462, end: 486 }]
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const random = fromSeed(1876)
  const packets = [],
    truth = []
  // Record ahead so the expected pose includes the client's prediction
  // lead. Even five ticks of lead can span the takeoff or landing frame.
  for (let n = 0; n < 9 * hz; n++) {
    step(server, [gas, gas])
    truth[server.tick] = server.players.map(({ v, d, jump }) => ({ v, d, jump }))
    if (server.tick % 4 === 0)
      packets.push({
        due: n + 3 + Math.floor(random() * 5),
        state: { ...snapshot(server), ack: [Math.max(0, Math.floor((n - 4) / 2))] },
      })
  }
  const jumped = new Set()
  for (let n = 0; n < 8 * hz; n++) {
    if (n % 2 === 0) race.sent(gas)
    while (packets[0]?.due <= n) race.sync(packets.shift().state)
    race.advance(gas)
    const view = race.display()
    if (n < 2 * hz) continue
    for (const p of view.players) {
      const expected = truth[view.tick][p.id]
      if (p.jump) jumped.add(p.id)
      assert.equal(p.jump, expected.jump)
      assert.ok(Math.abs(p.v - expected.v) < 0.1)
      assert.ok(Math.abs(p.d - expected.d) < 0.1)
      assert.equal(p.rescue, 0)
    }
  }
  assert.equal(jumped.size, 2)
  assert.ok(client.players.every((p) => p.landing && !p.jump && !p.boost))
})

test('a press between simulation steps spends exactly one item, even through reconciliation', () => {
  const server = straight(),
    client = straight()
  for (const world of [client, server])
    Object.assign(world.players[1], { item: 1, reserve: 2, spare: 3 })
  const race = predictRace(client, 1, cameraRoll(client, [1]))
  const first = race.sent(gas)
  race.advance(gas)
  step(server, [gas, gas])
  const activate = { ...gas, use: true }
  const second = race.sent(activate)
  // The button is already released by the next fixed update.
  race.advance(gas)
  const p = client.players[1]
  assert.deepEqual([p.item, p.reserve, p.spare], [2, 3, 0])
  race.sync({ ...snapshot(server), ack: [99, first] })
  assert.deepEqual([p.item, p.reserve, p.spare], [2, 3, 0])
  step(server, [gas, activate])
  race.advance(gas)
  race.sync({ ...snapshot(server), ack: [99, second] })
  assert.deepEqual([p.item, p.reserve, p.spare], [2, 3, 0])
  // A fast LAN can acknowledge a press before the next simulation frame.
  const third = race.sent(activate)
  step(server, [gas, activate])
  race.sync({ ...snapshot(server), ack: [99, third] })
  race.advance(gas)
  assert.deepEqual([p.item, p.reserve, p.spare], [3, 0, 0])
  assert.ok(p.shield && p.boost)
})

test('a simultaneous online refill keeps the cones, pads and next row ahead of every seat', () => {
  const row = id => 101 + Math.floor(id / 3) * 30
  const lane = id => [0, -.63, .63][id % 3]
  const seen = (view, p) => {
    const objects = []
    visibleObjects(view, p, o => objects.push(o))
    return objects
  }
  const make = () => {
    const w = itemRoad(73, maxRacers)
    w.boxes = 'double'
    w.gear = 'turbo'
    for (const p of w.players) {
      const id = p.id, held = id % 4
      Object.assign(p, { d: row(id) - 3, x: lane(id), v: 45,
        item: held ? 2 : 0, reserve: held > 1 ? 7 : 0, spare: held > 2 ? 5 : 0 })
      w.track.objects.push({ d: row(id), x: lane(id), type: 'box' })
      if (id % 3 === 2) w.track.objects.push(
        { d: row(id) + 12, x: 0, type: 'cone' },
        { d: row(id) + 12, x: .62, type: 'boost' }
      )
    }
    w.track.objects.push({ d: row(maxRacers), x: 0, type: 'box' })
    return w
  }
  const server = make(), client = make()
  const slot = maxRacers - 1
  const race = predictRace(client, slot, cameraRoll(client, [slot]))
  const encode = createStateEncoder()
  const first = decodeState(encode(snapshot(server)))
  race.sync(first, true)
  const before = server.players.map(p => seen(server, p))
  const ahead = view => {
    for (const p of view.players) {
      // Only the bubble this driver took may disappear, even before the
      // host acknowledges a simultaneous use, overflow or double reward.
      const expected = before[p.id].filter(o => o.d !== row(p.id) || o.x !== lane(p.id))
      assert.deepEqual(seen(view, p), expected)
    }
  }
  let prior = first
  for (const parity of [1, 0]) {
    const inputs = server.players.map(p => ({ gas: 1, use: p.id % 2 === parity }))
    const seq = race.sent(inputs[slot])
    race.advance(inputs[slot])
    ahead(race.display())
    step(server, inputs)
    ahead(server)
    const now = snapshot(server)
    now.ack = server.players.map(() => seq)
    const next = decodeState(encode(now, prior.tick, prior), prior)
    assert.deepEqual(next, now)
    race.sync(next)
    const view = race.display()
    ahead(view)
    for (const p of view.players) {
      const original = server.players[p.id]
      assert.deepEqual([p.boxD, p.boxX], [row(p.id), lane(p.id)])
      assert.deepEqual(stack(p), stack(original))
      assert.equal(p.pickup, first.tick + 1)
    }
    // A slower connection can still use its own older reference frame.
    assert.deepEqual(decodeState(encode(now, first.tick, first), first), now)
    prior = next
  }
})

test('camera easing cannot pull a kart off a pickup or alter its simulation position', () => {
  const server = straight(),
    client = straight()
  const p = client.players[0]
  p.x = 0.6
  client.track.objects = [{ type: 'box', x: 0, d: 102.3 }]
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  server.tick++
  Object.assign(server.players[0], { d: 100.25, x: 0.43 })
  const packet = snapshot(server)
  race.sync(packet)
  assert.equal(race.display().players[0].x, 0.6)
  assert.equal(p.x, 0.43)
  race.advance(gas)
  assert.ok(p.item && p.boxD === 102.3)
  const shown = race.display().players[0]
  assert.ok(shown.x > p.x && shown.x < 0.6)
  const before = snapshot(client)
  assert.equal(race.sync(packet), false)
  assert.deepEqual(snapshot(client), before)
})

test('a late hit rolls off excess boost without sending the camera backwards', () => {
  const client = straight(),
    server = straight()
  const p = client.players[0]
  Object.assign(p, { d: 113.5, v: 111, boost: 42 })
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const other = server.players[0]
  Object.assign(other, { v: 48, stun: 20, fx: 'hit', stamp: server.tick })
  server.tick++
  race.sync(snapshot(server))
  assert.equal(p.stun, 20)
  let previous = 113.5
  for (let i = 0; i < hz; i++) {
    race.advance(gas)
    step(server, [gas, gas])
    const pose = race.display().players[0]
    assert.ok(pose.d > previous)
    previous = pose.d
    if (i % 4 === 3) race.sync(snapshot(server))
  }
  assert.ok(Math.abs(previous - other.d) < 0.01)
})

test('late hits ease across flight, dive and glacier entrances and exits', () => {
  for (const kind of [water, sky, glacier]) for (const entering of [true, false]) {
    const client = straight(true),
      server = straight(true)
    const voyage = server.track.voyages.find((v) => v.kind === kind)
    const seam = entering ? voyage.start : voyage.end
    const race = predictRace(client, 0, cameraRoll(client, [0]))
    race.advance(gas)
    server.tick++
    // A late hit slowed the kart just before the seam. The preceding
    // paint showed it 2.56 metres beyond the seam at this same tick.
    const before = seam + 2.55937
    const visible = entering ? kind : 0
    Object.assign(client.players[0], { d: before, x: -0.149, route: visible, v: 65.772 })
    race.display()
    Object.assign(server.players[0], {
      d: seam - 2.243, x: -0.025, route: entering ? 0 : kind, v: 36.041, stun: 16,
      terrain: !entering && kind === water ? 0 : -1, fx: 'hit', stamp: server.tick - 9,
    })
    const packet = snapshot(server)
    race.receive(packet)
    const corrected = race.display().players[0]
    assert.equal(corrected.route, visible)
    if (visible === glacier) assert.equal(corrected.terrain, glacierTerrain(voyage, corrected.d, corrected.x))
    else assert.equal(corrected.terrain, visible === water ? 0 : -1)
    assert.equal(corrected.stun, 16)
    assert.ok(Math.abs(corrected.d - before) < 1e-6)
    assert.ok(Math.abs(corrected.x + 0.149) < 1e-6)
    assert.deepEqual(snapshot(client), packet)
    let previous = before
    for (let i = 0; i < hz; i++) {
      step(server, [gas, gas])
      race.advance(gas)
      const pose = race.display().players[0]
      // At Hyper speed a recovered driver can cover over a metre a tick.
      assert.ok(pose.d > previous && pose.d - previous <= pose.v / hz + 0.01)
      assert.equal(pose.route, junction(client.track, pose.d)?.kind ?? 0)
      previous = pose.d
      if (i % 4 === 3) race.receive(snapshot(server))
    }
    assert.ok(Math.abs(previous - server.players[0].d) < 0.01)
  }
})

test('a correction between paints cannot cancel a visible launch for a single frame', () => {
  const client = straight(),
    server = straight()
  const gap = { start: 120, end: 150 }
  for (const w of [client, server]) w.track.gaps = [gap]
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  race.advance(gas)
  server.tick++
  const before = gap.start + 5.465
  Object.assign(client.players[0], { d: before, v: 66.61, jump: 59, air: 63, takeoff: gap })
  race.display()
  Object.assign(server.players[0], { d: gap.start - 0.367, v: 37.119, stun: 14, fx: 'hit' })
  const packet = snapshot(server)
  race.receive(packet)
  const held = race.display().players[0]
  assert.equal(held.d, before)
  assert.equal(held.jump, 59)
  assert.equal(held.takeoff, gap)
  assert.equal(held.stun, 14)
  assert.deepEqual(snapshot(client), packet)
  race.advance(gas)
  const next = race.display().players[0]
  assert.ok(next.d > before && next.d - before < 1)
  assert.ok(next.jump && next.jump === client.players[0].jump)
})

test('a confirmed touchdown cannot ease a grounded kart through a missing deck', () => {
  const server = straight(),
    client = straight()
  for (const w of [server, client]) w.track.gaps = [{ start: 120, end: 144 }]
  Object.assign(client.players[0], { d: 136, jump: 8, air: 52 })
  Object.assign(server.players[0], { d: 146, landing: ++server.tick })
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  race.sync(snapshot(server))
  assert.equal(race.display().players[0].d, 146)
  race.advance(gas)
  assert.ok(race.display().players[0].d > 146)
})

test('a distance correction cannot choose a split lane before the simulation enters it', () => {
  for (const sign of [-1, 1]) {
    const server = straight(true),
      client = straight(true)
    const fork = server.track.forks[0]
    const side = sign * fork.side
    Object.assign(client.players[0], { d: fork.start - 0.1, x: -0.3 * side })
    Object.assign(server.players[0], { d: fork.start - 2.4, x: 0.35 * side })
    server.tick++
    const race = predictRace(client, 0, cameraRoll(client, [0]))
    race.sync(snapshot(server))
    for (let i = 0; i < 4; i++) {
      race.advance(gas)
      const pose = race.display().players[0]
      assert.equal(pose.route, client.players[0].route)
      assert.equal(!!junction(client.track, pose.d), !!pose.route)
    }
    assert.equal(client.players[0].route, sign === 1 ? express : scenic)
  }
})

test('no camera blends between roads or across the rescue reset', () => {
  const server = straight(true),
    client = straight(true)
  const fork = server.track.forks[0]
  const flight = server.track.voyages.find((f) => f.kind === sky)
  const p = server.players[0]
  Object.assign(client.players[0], { d: fork.start + 80, x: 0.4, route: express })
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  for (const [route, x, rescue] of [
    [scenic, 0.31, 0],
    [express, 0.68, 0],
    [sky, 1.02, rescueTicks],
    [sky, 0, reformTick],
  ]) {
    server.tick++
    Object.assign(p, { d: (route === sky ? flight : fork).start + 81, route, x, rescue })
    race.sync(snapshot(server))
    const pose = race.display().players[0]
    assert.equal(pose.route, route)
    assert.equal(pose.x, x)
    assert.equal(pose.d, p.d)
    assert.equal(pose.rescue, rescue)
  }
})

test('wire precision cannot skip either fork boundary or reverse a photo finish', () => {
  const world = straight(true)
  const [a, b] = world.players
  const fork = world.track.forks[0]
  a.x = fork.side * 0.55
  for (const [distance, route] of [
    [fork.start, express],
    [fork.end, 0],
  ]) {
    a.d = distance - 0.0001
    const packet = snapshot(world)
    restore(world, packet)
    assert.deepEqual(snapshot(world), packet)
    assert.ok(a.d < distance)
    step(world, [gas, gas])
    assert.equal(a.route, route)
  }
  a.finish = 143.0002
  b.finish = 143.0001
  restore(world, snapshot(world))
  assert.equal(standings(world)[0], b)
})

test('flight and dive prediction resume at the confirmed depth and vertical speed', () => {
  for (const slot of [0, 1]) {
    const client = straight(true),
      server = straight(true)
    const race = predictRace(client, slot, cameraRoll(client, [slot]))
    const f = server.track.voyages.find((v) => v.kind === [sky, water][slot])
    const p = server.players[slot]
    Object.assign(p, { d: f.start + 85, route: f.kind, altitude: 0.875, climb: -2.5 })
    server.tick++
    race.sync(snapshot(server))
    const pilot = race.display().players[slot]
    assert.equal(pilot.route, f.kind)
    assert.equal(pilot.altitude, p.altitude)
    assert.equal(pilot.climb, p.climb)
    const command = { ...gas, drift: true }
    race.sent(command)
    race.advance(command)
    step(server, [command, command])
    const next = race.display().players[slot]
    assert.ok(next.climb > -2.5)
    assert.equal(next.altitude, p.altitude)
    assert.equal(next.climb, p.climb)
  }
})

test('a long outage bounds prediction and resumes from the server, without stale actions', () => {
  const world = straight(),
    server = straight()
  let warnings = 0
  const race = predictRace(world, 0, cameraRoll(world, [0]), () => warnings++)
  for (let i = 0; i < hz * 3; i++) {
    assert.equal(race.stalled(), i >= hz / 2)
    const input = { ...gas, use: i === hz * 3 - 1 }
    race.sent(input)
    race.advance(input)
  }
  assert.equal(warnings, 1)
  assert.ok(world.tick <= server.tick + hz / 2)
  server.tick += hz * 3
  Object.assign(server.players[0], { d: 241.3, item: 1 })
  race.sync({ ...snapshot(server), ack: [1] })
  assert.equal(race.stalled(), false)
  assert.deepEqual(snapshot(world), snapshot(server))
  race.advance(gas)
  assert.equal(world.players[0].item, 1)
})

function confirmItem(server, client, race, press, seq) {
  assert.equal(client.players[0].item, 2)
  step(server, [press, gas])
  race.sync({ ...snapshot(server), ack: [seq] })
  race.advance(gas)
  assert.equal(client.players[0].item, 2)
}

test('a frozen room resumes on the same tick with no old inputs, offsets or duplicate item presses', () => {
  const server = straight(),
    client = straight()
  for (const w of [server, client])
    Object.assign(w.players[0], { v: 1, item: 1, reserve: 2, spare: 3 })
  const confirmed = []
  const race = predictRace(client, 0, cameraRoll(client, [0]), undefined,
    (w, rebase) => confirmed.push([w.tick, w.players[0].item, rebase]))
  const press = { ...gas, use: true }
  const first = race.sent(press)
  for (let n = 0; n < hz; n++) {
    race.advance(gas)
    race.display()
  }
  assert.equal(race.stalled(), true)
  assert.equal(client.players[0].item, 2)
  const queued = race.sent(press)
  const frozen = { ...snapshot(server), ack: [first] }
  race.sync(frozen)
  race.sync({ ...frozen, tick: frozen.tick - 1 }, true)
  assert.equal(race.stalled(), true)
  race.sync(frozen, true)
  assert.deepEqual(confirmed, [[frozen.tick, 1, true]])
  assert.equal(race.stalled(), false)
  assert.deepEqual(snapshot(race.display()), snapshot(server))
  race.advance(gas)
  assert.equal(client.players[0].item, 1)
  const fresh = race.sent(press)
  assert.equal(fresh, queued + 1)
  race.advance(gas)
  step(server, [gas, gas])
  race.sync({ ...snapshot(server), ack: [first] })
  confirmItem(server, client, race, press, fresh)
})

test('an early snapshot without any acknowledgement cannot cancel the first item press', () => {
  const server = straight(),
    client = straight()
  for (const w of [server, client]) Object.assign(w.players[0], { item: 1, reserve: 2 })
  const race = predictRace(client, 0, cameraRoll(client, [0]))
  const press = { use: true }
  const seq = race.sent(press)
  race.advance(gas)
  step(server, [gas, gas])
  race.sync(snapshot(server))
  confirmItem(server, client, race, press, seq)
})

test('only server frames enter the finish replay and only one result is accepted', () => {
  const client = straight(),
    server = straight()
  for (const w of [client, server]) {
    w.players[0].d = w.end - 110
    w.players[1].d = w.end - 128
  }
  const film = cameraRoll(client, [0])
  const race = predictRace(client, 0, film)
  const positions = new Map()
  let seq = 0,
    finishes = 0,
    provisional = 0
  for (let i = 0; i < hz * 3 && !server.done; i++) {
    if (i % 2 === 0) seq = race.sent(gas)
    race.advance(gas)
    step(server, [gas, gas])
    const view = race.display()
    if (client.players[0].finish && !view.players[0].finish) provisional++
    if (server.tick % 4 === 0 || server.done) {
      const packet = { ...snapshot(server), ack: [Math.max(0, seq - 4)] }
      if (race.sync(packet)) finishes++
      positions.set(packet.tick, server.players[0].d)
    }
  }
  assert.ok(provisional)
  assert.equal(finishes, 1)
  assert.equal(race.sync(snapshot(server)), false)
  assert.deepEqual(snapshot(client), snapshot(server))
  const [clip] = film.cut()
  assert.equal(clip.finish, server.players[0].finish)
  for (const frame of clip.frames) {
    assert.ok(positions.has(frame.tick))
    assert.ok(Math.abs(frame.players[0].d - positions.get(frame.tick)) < 0.001)
  }
})
