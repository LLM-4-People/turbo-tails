import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanPlayer, createGame, rules, step } from '../public/game.js'
import { snapshot, restore } from '../public/protocol.js'
import {
  cars, circuits, cruiseSpeed, forwardSpeed, hz, items, kartSpecs, maxRacers, pilots, pilotSpecs,
  powerNames, powerScale, topSpeed, traits,
} from '../public/track.js'
import { water } from '../public/branches.js'
import { gas, use, run, mirrorPilot } from './race-fixture.js'

function setup(count = 1, circuit = 0) {
  const drivers = Array.from({ length: count }, () => ({}))
  const w = createGame(73, { circuit, level: 2 }, drivers)
  w.players.length = count
  w.tick = hz
  w.track.objects = w.track.zones = w.track.schedule = []
  w.track.bend.fill(0)
  w.track.height.fill(0)
  for (const p of w.players) Object.assign(p, { d: 100 - p.id * 10, x: 0, v: 49 })
  return w
}

test('all profiles, circuits and items are reachable through normal selection or draws', () => {
  const drivers = new Set(),
    motors = new Set(),
    drawn = new Set()
  for (const circuit of circuits.keys()) assert.equal(rules({ circuit }).circuit, circuit)
  const invalid = ['7', -1, 7.5]
  for (const bad of [...invalid, pilots.length]) {
    const p = cleanPlayer({ skin: bad, car: bad })
    assert.equal(p.skin + p.car, 0)
  }
  for (const bad of [...invalid, circuits.length]) assert.equal(rules({ circuit: bad }).circuit, -1)
  assert.ok(pilots.length >= maxRacers)
  for (const [specs, names, descriptions] of [[pilotSpecs, pilots, traits.skin], [kartSpecs, cars, traits.car]]) {
    assert.ok(Object.isFrozen(specs) && specs.every(Object.isFrozen))
    assert.deepEqual(specs.map(s => s.name), names)
    assert.deepEqual(specs.map(s => s.tip), descriptions)
    assert.equal(names.length, 12)
    assert.equal(new Set(names).size, names.length)
    assert.equal(descriptions.length, names.length)
    assert.equal(new Set(descriptions).size, names.length)
  }
  for (const skin of pilots.keys()) for (const car of cars.keys()) {
    assert.deepEqual(cleanPlayer({ skin, car }), { name: pilots[skin], skin, car })
  }
  for (let seed = 1; seed <= 120; seed++) {
    const w = createGame(seed * 1379, { circuit: seed % circuits.length }, [
      { skin: seed % pilots.length },
    ])
    assert.equal(w.track.circuit, seed % circuits.length)
    assert.equal(new Set(w.players.map((p) => p.skin)).size, w.players.length)
    for (const p of w.players.slice(1)) {
      drivers.add(p.skin)
      motors.add(p.car)
    }
    w.tick = 0
    w.track.schedule = [{ type: 3, start: 1, end: 2 }]
    step(w, [gas])
    for (const p of w.players) drawn.add(p.item)
  }
  assert.deepEqual(drivers, new Set(pilots.keys()))
  assert.deepEqual(motors, new Set(cars.keys()))
  assert.deepEqual(drawn, new Set([...items.keys()].slice(1)))
})

test('each engine class reports the same cruising speed that every kart can sustain', () => {
  assert.equal(new Set(powerNames).size, powerScale.length)
  for (const [power, scale] of powerScale.entries()) {
    assert.ok(powerNames[power].length > 0)
    for (const [car, kart] of kartSpecs.entries()) {
      assert.equal(cruiseSpeed(car, power), kart.speed * scale)
      assert.equal(topSpeed[car], kart.speed)
    }
  }
})

test('Kiko, Nori, Pico and Luna gain distinct pad, water, landing and shield effects', () => {
  function trial(skin) {
    const w = setup()
    const p = w.players[0]
    Object.assign(p, { skin, x: 0.6 })
    w.track.objects = [{ type: 'boost', d: 100.5, x: p.x }]
    const pad = run(w, 1).boost
    p.boost = 0
    w.track.zones = [{ d: 70, end: 170, side: 1 }]
    const water = run(w, 10).v
    assert.equal(p.terrain, 0)
    p.jump = p.air = 1
    const landing = run(w, 1).boost
    p.item = 2
    return { pad, water, landing, shield: run(w, 1, use).shield }
  }
  const standard = trial(0)
  assert.ok(trial(4).pad > standard.pad)
  assert.ok(trial(5).water > standard.water)
  assert.ok(trial(6).landing > standard.landing)
  assert.ok(trial(7).shield > standard.shield)
})

test('Corail recovers from frost and storm sooner but still takes the initial hit', () => {
  for (const [item, effect] of [[8, 'storm'], [10, 'frost']]) {
    function target(skin) {
      const w = setup(2)
      const [caster, victim] = w.players
      caster.item = item
      Object.assign(victim, { skin, d: 96.5 })
      step(w, [use, gas])
      return victim
    }
    const normal = target(0)
    const corail = target(8)
    assert.equal(corail.v, normal.v)
    assert.ok(normal[effect] > 0)
    assert.equal(corail[effect], Math.ceil(normal[effect] / 2))
  }
})

test('Érable reverses steering sooner in a slide and Flip redirects a jump without gaining speed', () => {
  function turn(skin, drift, airborne = false) {
    const w = setup()
    const initial = airborne ? { air: 47, jump: 47 } : { steer: 1, slide: 1, lateral: 0.3 }
    Object.assign(w.players[0], { skin, v: 43, ...initial })
    return run(w, airborne ? 18 : 4, { ...gas, steer: -1, drift })
  }
  assert.equal(turn(9, false).lateral, turn(0, false).lateral)
  assert.ok(turn(9, true).lateral < 0 && turn(0, true).lateral > 0)
  const flip = turn(11, false, true)
  const normal = turn(0, false, true)
  assert.ok(flip.lateral < normal.lateral && forwardSpeed(flip) < forwardSpeed(normal))
  assert.equal(flip.v, normal.v)
  assert.equal(flip.jump, normal.jump)
  assert.equal(flip.boost, 0)
})

test('Squal can follow a more distant rival but must hold the line for the full draft', () => {
  function follow(skin, gap, x = 0) {
    const w = setup(2)
    const [leader, racer] = w.players
    Object.assign(leader, { d: racer.d + gap, x })
    racer.skin = skin
    for (let tick = 0; tick < hz && !racer.boost; tick++) step(w, [gas, gas])
    return racer
  }
  const far = follow(10, 28)
  assert.ok(far.boost > 0 && far.fx === 'draft')
  assert.equal(far.stamp, follow(0, 18).stamp)
  assert.equal(follow(0, 28).draft, 0)
  assert.equal(follow(10, 30).draft, 0)
  assert.equal(follow(10, 28, 0.4).draft, 0)
})

test('new drivetrains trade corner speed, ice grip, impact stability and boost power', () => {
  function speed(car, steer, boost = 0) {
    const w = setup()
    Object.assign(w.players[0], { car, v: topSpeed[car], boost })
    w.track.bend.fill(steer)
    return run(w, 45, { ...gas, steer }).v
  }
  assert.ok(speed(4, 0) > speed(1, 0) && speed(4, 1) < speed(1, 1))
  assert.ok(speed(7, 0, hz) > speed(4, 0, hz))
  function grip(car) {
    const w = setup(1, 2)
    Object.assign(w.players[0], { car, x: 0.55 })
    w.track.zones = [{ d: 70, end: 150, side: 1 }]
    return run(w, 7, { ...gas, steer: 1 }).lateral
  }
  assert.ok(grip(5) > grip(3))
  function impact(car) {
    const w = setup(2)
    Object.assign(w.players[0], { car, v: 29 })
    w.players[1].d = 98.5
    step(w, [gas, gas])
    assert.equal(w.players[0].contact, w.tick)
    return w.players[0].v
  }
  assert.ok(impact(6) < impact(2))
})

test('Mistral sheds less airspeed on both a jump and a glide while Luciole keeps lock under braking', () => {
  function flight(car, glide) {
    const w = setup()
    Object.assign(w.players[0], { car, glide, air: hz, jump: hz, v: 78 })
    return run(w, hz / 2).v
  }
  for (const glide of [-1, 0]) {
    const speed = flight(8, glide)
    assert.ok(speed > flight(0, glide) && speed < 78)
  }
  function steer(car, brake) {
    const w = setup()
    w.players[0].car = car
    return run(w, 16, { ...gas, steer: 1, brake }).lateral
  }
  assert.ok(steer(9, false) < steer(3, false))
  assert.ok(steer(9, true) > steer(3, true))
})

test('Dune loses less tyre load on crests and kerbs while Raie turns tighter after deploying its fins', () => {
  function grip(car, x, crest) {
    const w = setup()
    Object.assign(w.players[0], { car, x, brake: 1, steer: -1, lateral: 0.5 })
    if (crest) w.track.height[100] = 0.1
    const p = run(w, 1, { brake: true, steer: -1 })
    return Math.hypot(((p.v - 49) * hz) / 56, p.tire / 64)
  }
  for (const [x, crest] of [[0.93, false], [0, true]]) {
    const load = grip(10, x, crest)
    assert.ok(load < grip(10, 0, false) && load > grip(0, x, crest))
  }
  function turn(car, dive) {
    const w = setup()
    Object.assign(w.players[0], { car, route: dive ? water : 0, v: 40 })
    w.track.voyages = dive ? [{ kind: water, start: 0, end: 330, side: 1, phase: 0.3, peak: 5, shape: 1 }] : []
    return run(w, 30, { ...gas, steer: 1 }).lateral
  }
  assert.ok(turn(11, false) < turn(0, false))
  assert.ok(turn(11, true) > turn(0, true))
})

test('a magnet attracts one distant bubble per row, without widening hazard collisions', () => {
  const w = setup()
  const p = w.players[0]
  p.item = 7
  w.track.objects = [
    { type: 'cone', d: 100.4, x: 0.5 },
    { type: 'box', d: 107, x: 0.82 },
    { type: 'box', d: 107, x: -0.63 },
  ]
  run(w, 1, use)
  assert.ok(p.magnet > 0 && p.item > 0 && !p.stun)
  assert.equal(p.boxX, -0.63)
  const tick = p.pickup
  run(w, 15)
  assert.ok(!p.reserve && p.pickup === tick)
  run(w, p.magnet)
  assert.equal(p.magnet, 0)
})

test('storms slow nearby racers in either direction and honor simultaneous defenses', () => {
  for (const slot of [0, 1]) {
    const w = setup(4)
    const p = w.players[slot]
    const q = w.players[1 - slot]
    p.item = 8
    q.item = 2
    const [, , near, far] = w.players
    far.d -= 90
    step(w, [use, use, gas, gas])
    assert.ok(near.v < far.v && near.storm && !near.stun)
    assert.ok(!far.storm && !q.storm && !q.shield && q.fx === 'guard')
    assert.ok(!p.storm)
    near.d = p.d + 15
    p.item = 8
    near.storm = 0
    step(w, [use, use, gas, gas])
    assert.ok(near.storm)
  }
})

test('feather bypasses hazards longer than a standard jump, spring launches forward faster', () => {
  function jump(item) {
    const w = setup()
    w.players[0].item = item
    w.track.objects = [{ type: 'cone', d: 100.25, x: 0 }]
    const p = run(w, 1, use)
    assert.ok(p.jump && !p.stun)
    return p
  }
  const normal = jump(5),
    feather = jump(9),
    spring = jump(11)
  assert.ok(feather.jump > normal.jump && spring.jump < normal.jump)
  assert.ok(spring.d > normal.d && spring.v > normal.v)
})

test('a frost trail reduces traction without stunning, and a shield stops it', () => {
  function ice(item = 0) {
    const w = setup(2)
    const [a, b] = w.players
    a.item = 10
    Object.assign(b, { d: 96.5, item })
    step(w, [use, use])
    assert.ok(w.traps.length > 1 && w.traps.every((o) => o.type === 'frost' && o.owner === a.id))
    assert.ok(!a.frost && !b.stun)
    for (let i = 0; i < 8; i++) step(w, [gas, { ...gas, steer: 1 }])
    return b
  }
  const slippery = ice(),
    protectedKart = ice(2)
  assert.ok(slippery.frost && !protectedKart.frost)
  assert.ok(slippery.lateral < protectedKart.lateral)
})

test('Sillage accelerates only aligned followers, including a rival in another seat', () => {
  const w = setup(4)
  const [front, caster, following, wide] = w.players
  caster.item = 12
  wide.x = 0.75
  step(w, [gas, use, gas, gas])
  assert.ok(caster.trail && caster.boost && following.boost)
  assert.ok(!front.boost && !wide.boost)
  assert.ok(following.v > wide.v)
})

test('all new items obey the same activation and networking rules for computer racers', () => {
  for (let item = 7; item < items.length; item++) {
    const w = setup(2)
    const p = w.players[1]
    Object.assign(p, { bot: true, item, reserve: 1, spare: 3 })
    if (item === 10) w.track.bend.fill(0.7)
    const { replay, advance } = mirrorPilot(w, p, [gas])
    const input = advance()
    assert.ok(input.use, items[item])
    assert.deepEqual(w.players[0], replay.players[0])
    assert.deepEqual(w.traps, replay.traps)
    assert.deepEqual([p.item, p.reserve, p.spare], [1, 3, 0])
    const client = setup(2)
    restore(client, JSON.parse(JSON.stringify(snapshot(w))))
    for (const field of ['storm', 'trail', 'magnet', 'frost', 'jump', 'boost', 'lob', 'target', 'dizzy'])
      for (const racer of w.players) assert.equal(client.players[racer.id][field], racer[field])
  }
})
