import { test } from 'node:test'
import assert from 'node:assert/strict'
import { speedLimit, createGame, step, cleanInput, standings, idle, heading } from '../public/game.js'
import { biomes } from '../public/catalog.js'
import { activeTraps, circuits, terrainKind, gridSize, events, hz, makeTrack, raceTicks } from '../public/track.js'
import { botInput, planLine } from '../public/pilot.js'
import { snapshot, restore } from '../public/protocol.js'
import { assertEventWindow, gas, run } from './race-fixture.js'

function trackTest(profile = {}, others = []) {
  const w = createGame(49, { level: 2, circuit: 0, laps: 1 }, [profile, ...others])
  w.track.objects = []
  w.track.zones = []
  w.track.forks = w.track.voyages = w.track.perils = w.track.gaps = []
  w.players.length = others.length + 1
  w.tick = 0
  return w
}

test('trap expiry keeps crossing order and leaves saved frames intact', () => {
  const w = trackTest()
  const drops = [1, 4, 2, 1, 3].map((expires, i) => ({ type: 'gum', x: 0, d: 100 + i, expires }))
  w.traps = drops.slice()
  const frame = snapshot(w)
  const pending = w.traps
  const decoded = activeTraps(frame.traps, 1)
  run(w)
  assert.equal(w.traps, pending)
  assert.deepEqual(w.traps, [drops[1], drops[2], drops[4]])
  assert.deepEqual(decoded, w.traps)
  run(w)
  assert.deepEqual(w.traps, [drops[1], drops[4]])
  run(w, 2)
  assert.deepEqual(w.traps, [])
  assert.deepEqual(frame.traps, drops)
  assert.deepEqual(decoded, [drops[1], drops[2], drops[4]])
  assert.equal(activeTraps(frame.traps, 4, decoded), decoded)
  assert.deepEqual(decoded, [])
})

test('same seed replays identically and a network snapshot restores race state', () => {
  const a = createGame(519, {}, [{}])
  const b = createGame(519, {}, [{}])
  run(a, 1600)
  run(b, 1600)
  assert.deepEqual(a, b)
  run(a, 50)
  restore(b, snapshot(a))
  assert.deepEqual(snapshot(b), snapshot(a))
})
test('every seed shuffles events without replacement, mixes lap layouts and keeps map quirks', () => {
  const layouts = new Set(),
    orders = new Set(),
    turns = new Set()
  for (let seed = 0; seed < 120; seed++) {
    const id = seed % circuits.length,
      t = makeTrack(seed, id)
    const list = t.schedule.slice(0, events.length)
    for (let i = 1; i < t.schedule.length; i++)
      assert.notEqual(t.schedule[i].type, t.schedule[i - 1].type)
    assert.equal(new Set(list.map((e) => e.type)).size, events.length)
    for (const event of list) assertEventWindow(t, event)
    orders.add(list.map((e) => e.type).join(''))
    layouts.add(JSON.stringify(t.objects))
    turns.add(t.bend.filter((v, i) => i % 100 === 0).join(','))
    const laps = []
    for (let n = 0; n < 3; n++) {
      const objects = t.objects.filter((o) => Math.floor(o.d / t.length) === n)
      assert.ok(objects.some((o) => o.type === ['geyser', 'rock', 'portal'][terrainKind[t.id]]))
      laps.push(objects.map((o) => [o.d % t.length, o.x, o.type]))
    }
    assert.notDeepEqual(laps[0], laps[1])
    assert.notDeepEqual(laps[1], laps[2])
  }
  assert.equal(layouts.size, 120)
  assert.ok(orders.size >= 110)
  assert.ok(turns.size >= 40)
})
test('the four starter karts have distinct handling, acceleration and top speed', () => {
  const worlds = Array.from({ length: 4 }, (_, car) => trackTest({ car }))
  const first = worlds.map((w) => run(w, 60).v)
  assert.ok(first[0] > first[1] && first[1] > first[2])
  const max = worlds.map((w) => run(w, 190).v)
  assert.ok(max[1] > max[2] && max[2] > max[0])
  const steering = worlds.map((w) => run(w, 8, { ...gas, steer: 1 }).lateral)
  assert.ok(steering[3] > steering[0] && steering[0] > steering[1])
})
test('steering turns the nose both ways, preserves momentum and costs forward speed', () => {
  for (const steer of [-1, 1]) {
    const w = trackTest()
    const p = w.players[0]
    Object.assign(p, { x: 0, d: 0, v: 49 })
    run(w, 18, { ...gas, steer })
    assert.ok(heading(p) * steer > 0.35 && heading(p) * steer <= 0.43)
    assert.ok(p.x * steer > 0 && p.v < 49 && p.d < (18 * 49) / hz)
    const { x, v, lateral } = p
    run(w, 6)
    assert.ok((p.x - x) * steer > 0 && Math.abs(p.lateral) < Math.abs(lateral))
    assert.ok(p.v > v && heading(p) * steer > 0)
    run(w, 24)
    assert.ok(Math.abs(heading(p)) < 0.01 && Math.abs(p.lateral) < 0.02)
  }
})

test('drift deepens the turn, countersteering catches the slide and snapshots retain it', () => {
  const w = trackTest()
  const p = w.players[0]
  Object.assign(p, { x: 0, v: 49 })
  run(w, 18, { ...gas, steer: 1, drift: true })
  assert.ok(heading(p) > 0.48 && heading(p) <= 0.56)
  const turn = { ...gas, steer: -1, brake: true }
  run(w, 3, turn)
  assert.ok(p.lateral > 0 && p.brake > 0 && p.slide > 0)
  const other = trackTest()
  restore(other, snapshot(w))
  const q = other.players[0]
  assert.ok(Math.abs(q.slide - p.slide) < 0.001 && Math.abs(q.brake - p.brake) < 0.001)
  assert.ok(Math.abs(heading(p) - heading(q)) < 0.001)
  run(w, 10, turn)
  assert.ok(p.lateral < 0 && heading(p) < 0)
})

test('brakes build pressure, stop sooner on dry road and release progressively', () => {
  const stop = { ...gas, brake: true }
  function brakingDistance(ice) {
    const w = trackTest()
    const p = w.players[0]
    Object.assign(p, { x: 0.7, d: 20, v: 49 })
    w.track.id = 2
    w.track.bend.fill(0)
    if (ice) w.track.zones = [{ d: 0, end: 108, side: 1 }]
    run(w, 1, stop)
    const initial = 49 - p.v
    const v = run(w, 9, stop).v
    assert.ok(initial > 0 && v - run(w, 1, stop).v > initial)
    run(w, 120, stop)
    assert.equal(p.v, 0)
    const distance = p.d - 20
    run(w, 10, { ...stop, steer: 1 })
    assert.equal(p.d - 20, distance)
    assert.equal(heading(p), 0)
    run(w, 1)
    assert.ok(p.v > 0 && p.brake > 0 && p.brake < 1)
    run(w, 10)
    assert.ok(p.v > 3 && p.brake < 0.01)
    return distance
  }
  const dry = brakingDistance(false)
  assert.ok(dry > 0 && brakingDistance(true) > dry * 1.3)
})

test('both starting lanes collect the closest opening bubble even with overlapping radii', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(847, { circuit }, [{}, {}])
    w.players.length = 2
    const first = w.track.objects[0].d
    for (let i = 0; i < hz * 8 && !w.players[0].item; i++) step(w, [gas, gas])
    const mirror = createGame(847, { circuit }, [{}, {}])
    restore(mirror, snapshot(w))
    for (const p of w.players) {
      assert.ok(p.item > 0)
      assert.equal(p.fx, 'pick')
      assert.equal(p.pickup, w.tick)
      assert.ok(p.d < first && first - p.d <= 2.4)
      assert.equal(p.boxD, first)
      assert.equal(p.boxX, p.id === 0 ? -0.63 : 0.63)
      const q = mirror.players[p.id]
      assert.equal(q.boxD, p.boxD)
      assert.equal(q.boxX, p.boxX)
      assert.equal(q.item, p.item)
    }
  }
})

test('bubbles queue in order, a fourth gives boost and each row pays only once', () => {
  const w = trackTest()
  const p = w.players[0]
  Object.assign(p, { x: 0.35, d: 0, v: 49 })
  w.track.objects = [3, 13, 23, 33].map((d) => ({ type: 'box', d, x: 0 }))
  const held = []
  for (let i = 0; i < 4; i++) {
    Object.assign(p, { d: i * 10, x: 0.35, v: 49 })
    run(w, 1)
    assert.equal(p.boxD, 3 + i * 10)
    assert.equal(p.pickup, w.tick)
    assert.equal(p.fx, i === 3 ? 'overflow' : i ? 'reserve' : 'pick')
    const queue = [p.item, p.reserve, p.spare]
    if (i < 3) held.push(queue[i])
    assert.ok(held.every((id) => id > 0))
    assert.deepEqual(queue.filter(Boolean), held)
    const time = p.pickup
    run(w, 3)
    assert.equal(p.pickup, time)
  }
  assert.ok(p.boost > 0)
  const other = trackTest()
  restore(other, snapshot(w))
  const q = other.players[0]
  assert.deepEqual([q.item, q.reserve, q.spare], held)
  while (held.length) {
    run(w, 1, { ...gas, use: true })
    held.shift()
    assert.deepEqual([p.item, p.reserve, p.spare].filter(Boolean), held)
  }
})
test('free gifts cannot consume a bubble or rearm a collected row', () => {
  const w = trackTest()
  const p = w.players[0]
  Object.assign(p, { x: 0, d: 0, v: 49 })
  w.track.objects = [{ type: 'box', d: 4, x: 0 }]
  w.track.schedule = [
    { type: 3, start: 1, end: 2 },
    { type: 3, start: 3, end: 5 },
  ]
  run(w, 1)
  assert.ok(p.item && p.boxD === -1)
  run(w, 1)
  assert.ok(p.reserve && p.boxD === 4)
  run(w, 2)
  assert.ok(p.spare && p.boxD === 4 && p.pickup === 3 && !p.boost)
})
test('a late sideways catch with a back wheel works at Hyper speed', () => {
  const w = trackTest()
  w.power = 2
  const p = w.players[0]
  Object.assign(p, { x: 0.45, d: 1.4, v: 91, lateral: -1.8 })
  w.track.objects = [{ type: 'box', d: 0.5, x: 0 }]
  run(w, 1)
  assert.ok(p.item)
})
test('bubble overlap uses the crossing point and does not widen other objects', () => {
  function cross(type, x) {
    const w = trackTest()
    Object.assign(w.players[0], { x, d: 0, v: 49, lateral: 1.5 })
    w.track.objects = [{ type, d: 0.05, x: 0 }]
    return run(w, 1)
  }
  const p = cross('box', 0.36)
  assert.ok(p.x > 0.37 && p.item > 0)
  assert.ok(cross('box', 0.42).item)
  assert.equal(cross('box', 0.46).item, 0)
  assert.equal(cross('cone', 0.3).stun, 0)
  assert.equal(cross('boost', 0.3).boost, 0)
})

test('driver quirks affect drift, jump duration, stun recovery and drafting', () => {
  const values = Array.from({ length: 4 }, (_, skin) => {
    const w = trackTest({ skin }, [{}])
    const [p, q] = w.players
    p.x = 0
    p.v = 40
    w.track.bend.fill(0.7)
    run(w, 24, { ...gas, steer: 0.52, drift: true })
    const charge = p.charge
    run(w, 1)
    const boost = p.boost
    p.item = 5
    run(w, 1, { ...gas, use: true })
    const jump = p.jump
    p.jump = 0
    w.track.objects = [{ type: 'cone', x: p.x, d: p.d + 0.1 }]
    run(w, 1)
    const stun = p.stun
    // Drafting is measured after recovery, independently of stun duration.
    p.stun = 0
    p.boost = 0
    p.draft = 30
    q.d = p.d + 10
    q.x = p.x
    run(w, 1)
    return { charge, boost, jump, stun, draft: p.boost }
  })
  const [a, b, c, d] = values
  assert.ok(a.charge > b.charge && a.boost > 0)
  assert.ok(b.jump > a.jump)
  assert.ok(c.stun < a.stun)
  assert.ok(d.draft > a.draft)
})
test('smart rivals pursue reachable pickups, avoid hazards and deploy a shield in danger', () => {
  const w = trackTest({}),
    p = w.players[0]
  p.x = 0
  p.d = 0
  p.v = 46
  w.track.objects = [{ type: 'boost', x: 0.63, d: 22 }]
  assert.ok(planLine(w, p) > 0)
  w.track.objects = [{ type: 'cone', x: 0, d: 20 }]
  assert.ok(Math.abs(planLine(w, p)) > 0.25)
  p.item = 2
  w.tick = 100
  assert.equal(botInput(w, p).use, true)
  w.track.objects = []
  w.track.zones = []
  assert.equal(botInput(w, p).use, false)
})
test('another room can plan a line without overwriting the first driver’s pending choice', () => {
  const room = x => {
    const w = trackTest()
    Object.assign(w.players[0], { x: 0, d: 0, v: 46, style: 0 })
    w.track.bend.fill(0)
    w.track.objects = [{ type: 'boost', d: 22, x }]
    return w
  }
  const left = room(-0.63), right = room(0.63)
  const plan = w => planLine(w, w.players[0])
  const outside = plan(left)
  assert.ok(outside < 0)
  // Run the second planner while the first still has an unscored row.
  let inside
  left.track.objects.push({
    d: 40, x: 0,
    get type() {
      inside ??= plan(right)
      return 'boost'
    },
  })
  assert.equal(plan(left), outside)
  assert.ok(inside > 0)
  assert.equal(plan(structuredClone(left)), outside)
})

test('shock, gum, shield and jump have distinct collision effects', () => {
  const w = trackTest({}, [{}, {}])
  const [a, b, c] = w.players
  a.item = 3
  b.shield = 120
  c.jump = c.air = 32
  run(w, 1, { ...gas, use: true })
  assert.equal(b.shield, 0)
  assert.equal(c.stun + b.stun, 0)
  c.jump = 0
  c.d = a.d - 4
  c.x = a.x
  c.v = 45
  a.item = 4
  run(w, 3, { ...gas, use: true })
  assert.ok(c.stun > 0 && !a.stun)
})
test('a kart scraping the barrier can still recover and finish', () => {
  const w = trackTest()
  // Keep a 19 m/s minimum average on the full-length circuit.
  run(w, hz * Math.ceil(w.track.length/19), { ...gas, steer: -1 })
  assert.ok(w.done && w.players[0].finish > 0)
})
test('simultaneous finishes sort by fractional crossing time, slow racers get a deadline', () => {
  const w = trackTest({}, [{}, {}])
  const [p, q] = w.players
  p.d = w.end - 0.46
  q.d = w.end - 0.22
  p.v = q.v = 40
  step(w, [gas, gas])
  assert.equal(standings(w)[0], q)
  assert.ok(q.finish < p.finish)
  assert.equal(w.done, false)
  run(w, hz * 30)
  assert.equal(w.done, true)
})
test('full races on every map and difficulty stay bounded, expert beats casual and reacts to items', () => {
  const averages = []
  for (let level = 0; level < 3; level++) {
    let times = [],
      pickups = 0,
      drifts = 0,
      uses = 0
    for (const circuit of circuits.keys()) {
      // Retain each original three-lap fixture. One full lap of the
      // endurance courses covers comparable distance at the same speed.
      const laps = circuit < biomes.length ? 3 : 1
      const w = createGame((circuit || biomes.length) * 983, { level, circuit, laps }, [{}])
      const bots = w.players.slice(1)
      const limit = laps === 3 ? hz * 180 : raceTicks(laps, w.track.length)
      while (!w.done && w.tick < limit && !bots.every((p) => p.finish)) {
        step(w, [idle])
        for (const p of bots) {
          assert.ok(Math.abs(p.x) <= 1 && p.v >= 0 && p.v <= speedLimit && p.d <= w.end)
          if (p.stamp === w.tick) {
            if (p.fx === 'pick') pickups++
            if (p.fx === 'drift') drifts++
            if (['gum', 'shock', 'shield'].includes(p.fx)) uses++
          }
        }
      }
      assert.equal(bots.length, gridSize - 1)
      for (const p of bots) {
        assert.ok(p.finish > 0)
        times.push(p.finish / hz)
      }
    }
    assert.ok(pickups > 50 && drifts > 10 && uses > 10)
    averages.push(times.reduce((s, x) => s + x, 0) / times.length)
  }
  console.log(
    'Mean AI finish times in seconds',
    averages.map((t) => t.toFixed(2))
  )
  assert.ok(averages[0] > averages[1] && averages[1] > averages[2])
})
test('invalid network inputs cannot inject movement or position', () => {
  assert.deepEqual(cleanInput({ d: 1e8, gas: 2, steer: -3 }), { ...gas, steer: -1 })
  assert.deepEqual(cleanInput(null), idle)
  assert.deepEqual(cleanInput({ gas: NaN, steer: Infinity }), idle)
})

test('terrain responds to steering, boost, vehicle, and jumping', () => {
  function onSurface(
    circuit,
    { car = 0, drift = false, jump = 0, boost = 0, x = 0.63, steer = 0 } = {}
  ) {
    const w = trackTest({ car })
    w.track.id = circuit
    w.track.zones = [{ d: 0, end: 108, side: 1 }]
    Object.assign(w.players[0], { d: 20, x, v: 49, jump, boost })
    return run(w, 11, { ...gas, drift, steer })
  }
  assert.equal(onSurface(0, { x: -0.7 }).terrain, -1)
  assert.equal(onSurface(0, { jump: 45 }).terrain, -1)
  assert.ok(onSurface(0, { drift: true }).v > onSurface(0).v)
  assert.ok(onSurface(1, { car: 2 }).v > onSurface(1).v)
  assert.ok(onSurface(1, { boost: 60 }).v > onSurface(1).v)
  assert.ok(onSurface(2, { boost: 60 }).boost > onSurface(1, { boost: 60 }).boost)
  assert.ok(onSurface(2, { steer: 1 }).lateral < onSurface(1, { steer: 1 }).lateral)
})

test('landmarks have a foundation, clearance from the road and a stable lap seam', async () => {
  const { environment, visibleSites } = await import('../public/environment.js')
  for (let seed = 0; seed < 48; seed++) {
    const track = makeTrack(seed * 9125, seed % circuits.length)
    const { length } = track
    const layout = environment(track, seed)
    const { sites, width, gates } = layout
    if (track.id < 3) assert.ok(sites.some((s) => s.kind === 'landmark'))
    assert.ok(sites.some((s) => s.kind === 'garden'))
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i]
      const { d, x, radius, side } = site
      assert.ok(x - radius >= 10.5)
      for (let step = -Math.floor(radius); step <= radius; step++) {
        assert.ok(width(d + step, side) > x + radius)
      }
      for (const gate of gates)
        assert.ok(Math.min(Math.abs(d - gate), length - Math.abs(d - gate)) >= radius + 9)
      for (let j = 0; j < i; j++) {
        const other = sites[j]
        if (side !== other.side) continue
        const dz = Math.min(d - other.d, length - d + other.d)
        assert.ok(Math.hypot(dz, x - other.x) >= radius + other.radius + 1.59)
      }
    }
    const visit = (start) => {
      const visible = []
      visibleSites(layout, length, start, start + 160, (o, z) => visible.push([o, z - start]))
      return visible
    }
    assert.deepEqual(visit(-70), visit(length - 70))
  }
})
test('item rows, surprise events and ramps always have space between them', () => {
  for (let seed = 0; seed < 120; seed++) {
    const t = makeTrack(seed, seed % circuits.length)
    for (const [i, o] of t.objects.entries()) {
      assert.ok(o.d < t.length * 3)
      if (i) assert.ok(o.d >= t.objects[i - 1].d)
      assert.ok(Math.abs((o.d % 100) - 89) >= 21)
      // Check all nearby pairs on each drivable line. The other arm
      // can carry its own equipment at the same race distance.
      for (let j = i - 1; j >= 0 && o.d - t.objects[j].d < 21; j--) {
        const prev = t.objects[j]
        if (o.route && prev.route && o.route !== prev.route) continue
        assert.equal(o.d, prev.d)
        assert.ok(Math.abs(o.x - prev.x) > 0.5)
      }
    }
  }
})

test('collected bubbles disappear for the collector and scenery fades before the draw limit', async () => {
  const { visibleObjects, sight, visibility } = await import('../public/environment.js')
  const w = createGame(412, { circuit: 0 }, [{}, {}])
  const [p, q] = w.players
  const first = w.track.objects[0].d
  const bubbles = (driver) => {
    const xs = []
    visibleObjects(w, driver, (o) => {
      if (o.type === 'box' && o.d === first) xs.push(o.x)
    })
    return xs
  }
  while (p.d < first) step(w, [gas, idle])
  assert.deepEqual(bubbles(p), [0, 0.63])
  assert.deepEqual(bubbles(q), [-0.63, 0, 0.63])
  assert.equal(visibility(150), 1)
  assert.ok(visibility(sight - 50) > 0 && visibility(sight - 50) < 1)
  assert.equal(visibility(sight), 0)
  assert.equal(visibility(sight + 1), 0)
})
test('suspension timing and pickup survive multiplayer sync', () => {
  const w = trackTest()
  w.track.objects = [{ type: 'box', d: 0.1, x: 0 }]
  const p = w.players[0]
  Object.assign(p, { d: 0, v: 43, jump: 3, air: 47 })
  run(w, 3)
  assert.equal(p.landing, 3)
  const copy = trackTest()
  restore(copy, snapshot(w))
  assert.equal(copy.players[0].landing, 3)
  assert.equal(copy.players[0].pickup, 1)
})

test('same-tick defensive items and slipstreams work regardless of seating order', () => {
  for (const slot of [0, 1]) {
    const w = trackTest({}, [{}])
    const a = w.players[slot],
      b = w.players[1 - slot]
    Object.assign(a, { v: 40, d: 22, item: 2 })
    Object.assign(b, { v: 40, d: 22, item: 3 })
    const activate = { ...gas, use: true }
    step(w, [activate, activate])
    assert.equal(a.fx, 'guard')
    assert.equal(a.item + a.stun + b.item, 0)
    Object.assign(a, { d: 20, v: 49, draft: 42, x: 0 })
    Object.assign(b, { d: 38.5, v: 49, x: 0 })
    step(w, [gas, gas])
    assert.equal(a.boost, 35)
    assert.equal(a.fx, 'draft')
  }
})
test('pulling alongside a slower rival releases the stored draft', () => {
  const w = trackTest({}, [{}])
  const [p, q] = w.players
  Object.assign(p, { v: 49, d: 20, wake: 10, x: 0 })
  Object.assign(q, { v: 41, d: 23, x: 0.34 })
  step(w, [gas, gas])
  assert.equal(p.fx, 'pass')
  assert.ok(p.boost > 0 && !p.wake)
})
test('the same rolling prize can be sent back and forth before spilling stars', async () => {
  const { scatter, targets } = await import('../public/challenges.js')
  const w = createGame(814, { circuit: 1 }, [{}, {}])
  w.tick = 463
  const [a, b] = w.players
  Object.assign(a, { d: w.nextBall, v: 41 })
  scatter(w)
  const ball = w.ball
  assert.ok(ball && ball.y > 8 && Math.abs(ball.x) < 0.82)
  const copy = createGame(814, { circuit: 1 }, [{}, {}])
  restore(copy, snapshot(w))
  assert.deepEqual(copy.ball, ball)
  let seen = 0
  targets(w, a, 15, () => seen++)
  assert.equal(seen, 0)
  targets(w, a, 80, () => seen++)
  assert.equal(seen, 1)
  for (const [i, driver] of [a, b, a].entries()) {
    w.tick += 24
    Object.assign(ball, { x: 0, y: 0.27, vy: 1 })
    Object.assign(driver, { d: ball.d - 1, x: i === 1 ? 0.21 : -0.21, v: 48 })
    scatter(w)
    assert.equal(ball.hits, i + 1)
    assert.ok(ball.vx * driver.x < 0 && ball.v > driver.v && driver.boost > 0)
    driver.d -= 15
  }
  assert.equal(ball.burst, w.tick)
  assert.ok(w.traps.some((o) => o.type === 'star'))
  w.tick += 50
  scatter(w)
  assert.equal(w.ball, null)
})

test('a stunned kart cannot earn a draft boost until it recovers', () => {
  const w = trackTest({}, [{}])
  const [p, q] = w.players
  Object.assign(p, { v: 40, stun: 15, draft: 42 })
  Object.assign(q, { x: p.x, d: p.d + 10, v: 40 })
  step(w, [gas, gas])
  assert.equal(p.boost, 0)
  assert.equal(p.draft, 0)
})

test('a one-tick prediction difference preserves a row reward', () => {
  for (const circuit of circuits.keys()) {
    for (let seed = 0; seed < 40; seed++) {
      const collect = (tick) => {
        const w = createGame(30164 + seed, { circuit, power: 1 }, [{}])
        const p = w.players[0]
        Object.assign(p, { d: w.track.objects[0].d - 2.5, v: 60 })
        w.tick = tick
        step(w, [gas])
        assert.ok(p.item)
        return p.item
      }
      assert.equal(collect(120), collect(121))
    }
  }
})
test('computer drivers react to each active item, independently of later pickups', () => {
  const w = createGame(341, { circuit: 1, level: 2 }, [{}])
  w.players.length = 2
  const p = w.players[1]
  Object.assign(p, { item: 7, reserve: 11, spare: 9, d: 40, activeSince: 5 })
  w.tick = 140
  w.track.objects = [{ type: 'box', x: p.x, d: 41 }]
  // Keep the first item until the queue overflows.
  p.magnet = hz + 1
  step(w, [idle])
  assert.equal(p.pickup, w.tick)
  assert.equal(p.activeSince, 5)
  p.magnet = 0
  step(w, [idle])
  assert.equal(p.item, 11)
  assert.equal(p.activeSince, w.tick)
  const copy = createGame(w.seed, w, [{}])
  restore(copy, snapshot(w))
  assert.equal(copy.players[1].activeSince, w.tick)
  for (let i = 0; i < 11; i++) step(w, [idle])
  assert.equal(p.item, 11)
  for (let i = 0; i < 15; i++) step(w, [idle])
  assert.equal(p.item, 9)
})

test('physical viewport sizing preserves native UHD at common display scales and on split screens', async () => {
  const { drawingSize } = await import('../public/gpu.js')
  for (const scale of [1, 1.25, 1.5, 2]) {
    const size = drawingSize(3840 / scale, 2160 / scale, scale)
    assert.deepEqual(size, [3840, 2160])
    assert.deepEqual(drawingSize(...size), size)
  }
  assert.deepEqual(drawingSize(1080, 1920, 2), [2160, 3840])
  assert.deepEqual(drawingSize(7680, 4320, 1), [3840, 2160])
  assert.deepEqual(drawingSize(1280, 720, 1), [1280, 720])
  assert.ok(drawingSize(1095, 629, 1.5).every((n) => n % 2 === 0))
})
