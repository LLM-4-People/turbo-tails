import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sectionsOnLap } from '../public/math.js'
import { createGame, step, speedLimit } from '../public/game.js'
import { envelope } from '../public/altitude.js'
import { chaseMotion, riderLine } from '../public/channels.js'
import { botInput, planLine } from '../public/pilot.js'
import { nextDrop, scatter } from '../public/challenges.js'
import { snapshot, restore } from '../public/protocol.js'
import { predictRace } from '../public/prediction.js'
import { cameraRoll } from '../public/replay.js'
import {
  circuits,
  events,
  forwardSpeed,
  fromSeed,
  hz,
  makeTrack,
  maxLaps,
  nearby,
  powerScale,
  roadHalfWidth,
  terrainKind,
} from '../public/track.js'
import {
  airborne,
  channel,
  cutRamp,
  depth,
  express,
  glacier,
  jet,
  jetLift,
  jetRadius,
  join,
  junction,
  leave,
  openEdge,
  padRadius,
  paths,
  pathCurve,
  reformTick,
  rescueTicks,
  scenic,
  scenicPads,
  sky,
  streamGoal,
  travel,
  water,
} from '../public/branches.js'
import { gas, use, mirrorPilot } from './race-fixture.js'

function race(count = 1, circuit = 0, voyage = water, boxes) {
  const w = createGame(
    voyage === sky ? 1 : voyage === glacier ? 385 : 3474068889,
    { circuit, laps: 1, power: 2, level: 2, boxes },
    Array.from({ length: count }, () => ({}))
  )
  w.tick = hz * 2
  w.track.schedule = []
  w.nextBall = w.end
  w.players.length = count
  return w
}

function section(w, route) {
  const f = route === express || route === scenic
    ? w.track.forks[0]
    : w.track.voyages.find((f) => f.kind === route)
  assert.ok(paths(f).includes(route))
  return f
}

function enter(w, p, route, offset = 80, x = 0) {
  Object.assign(p, {
    x,
    v: 69,
    d: section(w, route).start + offset,
    route,
    terrain: route === water ? 0 : -1,
  })
}

test('each lap seeds road choices and a separate voyage, with a sprint after the last merge', () => {
  const rand = fromSeed(1963)
  for (const circuit of circuits.keys())
    for (let laps = 1; laps <= maxLaps; laps++)
      for (let n = 0; n < 9; n++) {
        // The first two seeds used to place a moving rock on a reward or a ring.
        const seed = [3474068889, 694830817, 535203586][n] ?? Math.floor(rand() * 2 ** 32)
        const track = makeTrack(seed, circuit, laps)
        const { length, objects, rings, forks, voyages } = track
        const repeat = makeTrack(seed, circuit, laps)
        for (const key of ['forks', 'voyages']) {
          assert.deepEqual(track[key], repeat[key])
          assert.ok(track[key].length >= laps)
          assert.ok(new Set(track[key].map((f) => f.shape)).size >= laps)
        }
        const finalSprint = laps * length - forks.at(-1).end
        assert.ok(finalSprint > 30 && finalSprint < 60)
        for (let i = 0; i < laps; i++) {
          const splits = sectionsOnLap(forks, length, i)
          const legs = sectionsOnLap(voyages, length, i)
          assert.ok(splits.length && legs.length)
          assert.ok(legs.every((f) => [sky, water, glacier].includes(f.kind)))
          const sections = [...splits, ...legs]
          for (const f of sections) {
            assert.ok(f.start > i * length + 200 && f.end < (i + 1) * length)
            assert.equal(f.start % 3, 0)
            assert.equal(f.end % 3, 0)
            assert.equal(junction(track, f.start - 0.01), null)
            assert.equal(junction(track, f.start), f)
            assert.equal(junction(track, f.end), null)
            assert.ok(rings.every((o) => depth(f, o.d) < -24))
          }
          const rows = objects.filter((o) => Math.floor(o.d / length) === i)
          const special = ['geyser', 'rock', 'portal'][terrainKind[track.id]]
          assert.ok(rows.some((o) => o.type === special))
          for (const o of rows) {
            assert.ok(rings.every((r) => Math.abs(r.d - o.d) >= 10))
            if (o.type === 'rock') assert.ok(rows.every((other) => other === o || other.d !== o.d))
            if (o.route) {
              const f = junction(track, o.d)
              assert.ok(f && paths(f).includes(o.route))
              assert.ok(depth(f, o.d) >= 21)
              assert.ok((o.d + 11) % 100 >= 21 && (o.d + 11) % 100 <= 79)
            } else assert.ok(sections.every((f) => depth(f, o.d) <= -16))
          }
          for (const split of sections) {
            const local = rows.filter((o) => depth(split, o.d) >= 0)
            const find = (route, type) => local.filter((o) => o.route === route && o.type === type)
            if (split.kind === sky) {
              assert.equal(local.length, 0)
              continue
            }
            const boxes = find(split.kind || scenic, 'box')
            assert.equal(boxes.length, 6)
            assert.equal(new Set(boxes.map((o) => o.d)).size, 2)
            if (split.kind) {
              assert.ok(find(split.kind, 'boost').length >= (split.kind === glacier ? 2 : 1))
              continue
            }
            const cones = find(express, 'cone')
            assert.equal(cones.length, 4)
            const gates = new Set(cones.map((o) => o.d))
            assert.equal(gates.size, 2)
            for (const d of gates) {
              assert.ok(depth(split, d) > 60)
              const pair = cones.filter((o) => o.d === d)
              assert.equal(pair.length, 2)
              assert.ok(Math.abs(pair[0].x - pair[1].x) > .5)
              assert.ok([-0.42, 0, 0.42].some((x) => pair.every((o) => Math.abs(o.x - x) > 0.4)))
            }
            const pads = find(express, 'boost')
            assert.equal(pads.length, 1)
            const [pad] = pads
            // Even during a bounce event a ramp and the exit boost
            // must not trigger together on the same strip of pavement.
            const scale = channel(split, pad.d, express).scale
            for (const o of cones) if (o.d === pad.d)
              assert.ok(Math.abs(o.x - pad.x) * scale > 2 * padRadius)
            const ramps = find(express, 'ramp')
            assert.equal(ramps.length, Number(cutRamp(split)))
            if (ramps.length) {
              const distance = cones.at(-1).d - ramps[0].d
              assert.ok(distance >= 34 && distance <= 42)
            }
            assert.equal(find(scenic, 'boost').length, scenicPads)
            assert.equal(find(scenic, 'star').length, 1)
          }
        }
      }
})

test('road splits and voyages preserve world position and reset vertical motion at both ends', () => {
  const { forks, voyages } = makeTrack(157, 1)
  for (const f of [...forks, ...voyages]) {
    for (const route of paths(f)) {
      for (const side of f.kind ? [-1, 1] : [Math.sign(route) * f.side]) {
        const p = { x: 0.35 * side, lateral: 0, altitude: 1, climb: 2 }
        const origin = p.x * roadHalfWidth
        join(p, f, p.x)
        assert.equal(p.route, route)
        assert.equal(p.altitude, 0)
        assert.equal(p.climb, 0)
        const worldX = (d) => {
          const q = channel(f, d, route)
          assert.equal(q.y, 0)
          return q.center + q.scale * p.x * roadHalfWidth
        }
        assert.ok(Math.abs(worldX(f.start) - origin) < 1e-6)
        const exit = worldX(f.end)
        Object.assign(p, { altitude: -1.2, climb: 0.4 })
        leave(p, f)
        assert.ok(Math.abs(exit - p.x * roadHalfWidth) < 1e-6)
        assert.equal(p.route, 0)
        assert.equal(p.altitude, 0)
        assert.equal(p.climb, 0)
        assert.equal(Math.sign(p.x), f.kind ? side : f.exit * Math.sign(route))
      }
    }
    for (let d = f.start; d <= f.end; d += 3) {
      const spans = paths(f).map((path) => travel(f, d, path))
      for (const [i, q] of spans.entries()) {
        const limit = f.kind ? 1.2 : paths(f)[i] === scenic ? 1.57 : 1.06
        assert.ok(q.scale >= 0.5 && q.scale <= 1 && q.stretch >= 1 && q.stretch < limit)
        assert.ok(Number.isFinite(q.slope + q.yaw + q.bend))
      }
      if (!openEdge(f, d)) continue
      if (f.kind) assert.equal(airborne(f, d), f.kind === glacier ? 0 : 1)
      else {
        const [a, b] = spans
        assert.ok(Math.abs(a.center - b.center) > roadHalfWidth * (a.scale + b.scale))
      }
    }
  }
})

test('steering and reusable chassis samples agree at every kind of branch and apron', () => {
  const track = makeTrack(1923, 0, maxLaps)
  const motion = {}, steering = {}
  for (const f of [...track.forks, ...track.voyages]) {
    for (const path of paths(f)) {
      const middle = (f.start + f.end) / 2
      for (const d of [f.start, f.start + 1.75, middle - 3.25, middle, f.end - 0.25, f.end]) {
        const retained = travel(f, d, path)
        assert.equal(travel(f, d, path, motion), motion)
        assert.deepEqual(motion, retained)
        const { center, y, scale, k } = motion
        assert.deepEqual({ center, y, scale, k }, channel(f, d, path))
        if (d < f.end) {
          const base = track.bend[Math.floor(d)]
          const turn = pathCurve(track, d, path, base)
          assert.equal(pathCurve(track, d, path, base, retained), turn)
          assert.equal(pathCurve(track, d, path, base, null, steering), turn)
          assert.deepEqual(steering, { center, y, scale, k })
        }
        travel(f, middle + 1, path, motion)
        assert.deepEqual(retained, travel(f, d, path))
      }
    }
  }
})

test('a corrected kart joining a fork ignores terrain under its deck', () => {
  const world = race()
  const fork = section(world, express)
  Object.assign(world.players[0], { x: 0.65, v: 48, d: fork.start + 0.25 })
  world.track.zones = []
  const patched = structuredClone(world)
  patched.track.zones = [{ d: fork.start - 30, end: fork.end + 30, side: 1 }]
  step(world, [gas])
  step(patched, [gas])
  assert.ok(patched.players[0].route)
  assert.deepEqual(patched.players, world.players)
})

test('shared prizes and moving events stop before every split, dive, flight or glacier', () => {
  for (const circuit of circuits.keys())
    for (const path of [express, sky, water, glacier]) {
      const w = race(1, circuit, path),
        f = section(w, path)
      const fixed = w.track.objects.filter((o) => depth(f, o.d) >= 0)
      for (const event of events.keys()) {
        const live = []
        nearby({ ...w, event }, f.start - 15, f.end - f.start + 30, (o) => live.push(o))
        assert.equal(live.length, fixed.length)
        assert.ok(live.every((o, i) => o.d === fixed[i].d && o.x === fixed[i].x))
        assert.ok(live.every((o) => paths(f).includes(o.route)))
      }
      // Isolate the approach so the prize can burst before this specific section.
      w.track.gaps = w.track.perils = []
      if (f.kind) w.track.forks = []
      else w.track.voyages = []
      w.nextBall = nextDrop(w.track, f.start - 16)
      Object.assign(w.players[0], { d: w.nextBall, v: 55 })
      scatter(w)
      assert.ok(w.ball && w.ball.d < f.start)
      for (let i = 0; i < 3 * hz && !w.ball.burst; i++) {
        w.tick++
        scatter(w)
      }
      assert.ok(w.ball.burst && w.ball.d < f.start)
      assert.ok(w.traps.every((t) => t.type === 'star' && t.d < f.start))
    }
})

test('both box rows pay all the way to the edge at Hyper speed and never cross the median', () => {
  for (const route of [scenic, express, water, glacier])
    for (const x of [-0.999, -0.29, 0, 0.29, 0.999]) {
      const w = race(1, 0, route),
        p = w.players[0]
      const rows = new Set(
        w.track.objects
          .filter(
            (o) => o.route === (route === express ? scenic : route) && o.type === 'box' && o.d < w.end
          )
          .map((o) => o.d)
      )
      assert.equal(rows.size, 2)
      for (const d of rows) {
        enter(w, p, route, d - section(w, route).start - 2.6, x)
        if (route === water) p.altitude = x < 0 ? envelope(water).low : envelope(water).high
        p.v = speedLimit * powerScale[w.power]
        step(w, [gas])
        if (route === express) assert.equal(p.boxD, -1)
        else {
          assert.equal(p.boxD, d)
          assert.equal(p.pickup, w.tick)
        }
      }
      assert.equal(!!(p.item && p.reserve), route !== express)
      assert.equal(p.spare, 0)
    }
})

test('narrow shortcuts resolve the visible cone, pad and ramp for every seat and the predicted kart', () => {
  for (const [seed, d, x, effect] of [
    [64184, 1952, .42, 'hit'],
    [64184, 2065, .15, 'turbo'],
    [10233918, 2034, -.02, 'jump'],
  ]) for (const direction of ['normal', 'mirror']) {
    const make = () => createGame(seed, {
      circuit: 12, laps: 1, racers: 4, power: 2, level: 2, events: 'off', weather: 'off', prize: 'off', direction,
    }, [{}, {}, {}, {}])
    const server = make()
    server.tick = 1880
    const p = server.players[0]
    Object.assign(p, { v: 72, d: d - .5, x: direction === 'mirror' ? -x : x, route: express })
    const bot = structuredClone(server)
    const driver = bot.players[0]
    driver.bot = true
    mirrorPilot(bot, driver).advance()
    assert.equal(driver.fx, effect)
    const client = make()
    const prediction = predictRace(client, 0, cameraRoll(client, [0]))
    prediction.sync(snapshot(server), true)
    prediction.advance(gas)
    step(server, [gas])
    assert.equal(p.fx, effect)
    assert.equal(prediction.display().players[0].fx, effect)
    for (const key of ['stun', 'boost', 'jump']) assert.equal(client.players[0][key], p[key])
  }
})

test('a fork measures the width at the row while preserving one shield block and the magnet sweep', () => {
  for (const route of [express, scenic]) {
    const sample = (type, mark, offset, lead, item = 0) => {
      const w = race()
      const f = section(w, route)
      const p = w.players[0]
      const d = f.start + mark
      w.track.objects = [{ type, d, x: 0, route }]
      enter(w, p, route, mark - lead, offset / (channel(f, d, route).scale * roadHalfWidth))
      p.item = item
      step(w, [item ? use : gas])
      return p
    }
    for (const mark of [42, 240]) {
      assert.ok(sample('box', mark, 3.31, 2.35).item)
      assert.equal(sample('box', mark, 3.38, 2.35).item, 0)
      const pulled = sample('box', mark, 3.48, 7, 7)
      assert.ok(pulled.magnet && pulled.item)
      assert.ok(sample('gum', mark, 1.55, .5).stun)
      assert.equal(sample('gum', mark, 1.69, .5).stun, 0)
      const blocked = sample('gum', mark, 1.55, .5, 2)
      assert.ok(blocked.immune && !blocked.shield && !blocked.stun)
    }
  }
})

test('the airborne ribbon charges once and drains partial charge when missed sideways or vertically', () => {
  for (const miss of ['none', 'side', 'height']) {
    const w = race(1, 0, sky),
      p = w.players[0],
      f = w.track.voyages[0]
    enter(w, p, sky)
    const x = jet(f, p.d, w.tick + 1)
    const y = jetLift(f, p.d, w.tick + 1)
    p.x = miss !== 'side' ? x : x > 0 ? -2 * jetRadius : 2 * jetRadius
    p.altitude = miss !== 'height' ? y : y > 0 ? envelope(sky).low : envelope(sky).high
    p.stream = streamGoal - 0.1
    step(w, [gas])
    if (miss !== 'none') {
      assert.ok(p.stream < streamGoal - 0.1 && !p.boost && !p.trail)
      continue
    }
    assert.equal(p.stream, streamGoal)
    assert.equal(p.fx, 'stream')
    const duration = p.boost
    assert.ok(duration >= 2 * hz && p.trail === duration)
    for (let i = 0; i < 15; i++) step(w, [gas])
    assert.equal(p.boost, duration - 15)
    assert.equal(p.trail, duration - 15)
  }
})

test('narrow lanes retain kart clearance, attacks and slipstreams stay on their own route', () => {
  for (const route of [express, scenic]) {
    for (const item of [3, 4, 8, 10, 12]) {
      const w = race(2),
        [a, b] = w.players
      enter(w, a, express)
      enter(w, b, route, item === 12 ? 69 : 76.5)
      a.item = item
      step(w, [use, gas])
      const effect = item === 12 ? b.boost : item === 8 ? b.storm : item === 10 ? b.frost : b.stun
      assert.equal(!!effect, route === express)
    }
    const w = race(2),
      [a, b] = w.players
    enter(w, a, express, 2, -0.24)
    enter(w, b, route, 2, 0.24)
    step(w, [gas, gas])
    assert.equal(Math.abs(a.x - b.x) > 0.64, route === express)
  }
})

test('a trap dropped at a junction stays on the lane immediately behind the driver', () => {
  for (const route of [express, scenic, sky, water, glacier])
    for (const merge of [true, false]) {
      const w = race(1, 0, route),
        f = section(w, route),
        p = w.players[0]
      const local = f.kind ? 0.31 : 0
      const through = f.kind ? local : 0.5 * f.side * Math.sign(route)
      if (merge) Object.assign(p, { d: f.end + 1, x: through, v: 48 })
      else enter(w, p, route, 1, local)
      p.item = 4
      step(w, [use])
      assert.equal(w.traps.length, 1)
      const trap = w.traps[0]
      assert.equal(trap.route ?? 0, merge ? route : 0)
      assert.equal(trap.x, merge ? local : through)
      assert.equal(trap.owner, p.id)
    }
})

test('a fall costs time, rebuilds once, retains inventory and survives multiplayer snapshots', () => {
  const w = race(1, 0, sky),
    copy = race(1, 0, sky),
    p = w.players[0],
    f = w.track.voyages[0]
  enter(w, p, sky, 90, 0.999)
  Object.assign(p, { lateral: 1.7, item: 4, boost: 12, trail: 8, altitude: -1.3, climb: 3 })
  const d = p.d
  step(w, [gas])
  assert.equal(p.fx, 'fall')
  for (let i = rescueTicks; i > 0; i--) {
    assert.equal(p.rescue, i)
    assert.equal(p.d, d)
    assert.equal(p.v + p.boost + p.trail, 0)
    if (i > reformTick) assert.ok(p.altitude < 0 && p.altitude >= -1.3)
    else assert.equal(p.altitude, 0)
    assert.equal(p.climb, 0)
    assert.equal(p.x, i > reformTick ? 1 : 0)
    if (i === rescueTicks || i === reformTick || i === 1) {
      restore(copy, JSON.parse(JSON.stringify(snapshot(w))))
      assert.deepEqual(snapshot(copy), snapshot(w))
    }
    step(w, [use])
  }
  assert.equal(p.fx, 'return')
  assert.ok(p.immune && p.tether && !p.rescue && p.item === 4 && !w.traps.length)
  enter(w, p, sky, 100, 0.999)
  Object.assign(p, { lateral: 1.7, immune: 0 })
  step(w, [gas])
  assert.ok(p.tether && !p.rescue)
  p.d = f.end - 0.1
  step(w, [gas])
  assert.ok(!p.route && !p.tether)
})

test('a tether eases the chase camera home from either flight limit, even after a snapshot', () => {
  for (const altitude of [envelope(sky).low, envelope(sky).high]) {
    const w = race(1, 0, sky),
      client = race(1, 0, sky),
      p = w.players[0],
      remote = client.players[0]
    enter(w, p, sky, 90, 0.999)
    Object.assign(p, { lateral: 1.7, altitude })
    const height = () => riderLine(w.track, p).lift
    const views = new WeakMap()
    const approach = { ...chaseMotion(p, views) }
    let before = height()
    step(w, [{ ...gas, drift: altitude > 0, brake: altitude < 0 }])
    assert.equal(p.fx, 'fall')
    assert.equal(height(), before)
    assert.deepEqual(chaseMotion(p, views), approach)
    const parked = { ...chaseMotion(remote, views) }
    while (p.rescue > reformTick) {
      if (p.rescue % 8 === 0) restore(client, JSON.parse(JSON.stringify(snapshot(w))))
      step(w, [gas])
      step(client, [gas])
      assert.ok(Math.abs(remote.altitude - p.altitude) <= 0.001)
      assert.ok(Math.abs(height() - before) < 0.13)
      assert.ok((height() - before) * altitude <= 0)
      before = height()
    }
    assert.equal(p.altitude, 0)
    assert.equal(remote.altitude, 0)
    assert.deepEqual(chaseMotion(p, views), parked)
  }
})

test('a rebound on the launch rail never grants protection on an open edge', () => {
  for (const side of [-1, 1]) {
    const w = race(1, 0, sky),
      p = w.players[0],
      client = race(1, 0, sky),
      remote = client.players[0]
    enter(w, p, sky, 39, 0.99 * side)
    Object.assign(p, { lateral: 1.8 * side, v: 62 })
    const input = { ...gas, steer: side }
    step(w, [input])
    assert.equal(p.fx, 'bump')
    assert.equal(p.immune, -32)
    restore(client, JSON.parse(JSON.stringify(snapshot(w))))
    assert.equal(remote.immune, p.immune)
    for (let i = 0; i < 25 && !p.rescue; i++) {
      step(w, [input])
      step(client, [input])
      assert.equal(remote.rescue, p.rescue)
    }
    assert.equal(p.rescue, rescueTicks)
    assert.ok(openEdge(w.track.voyages[0], p.d) && p.immune < 0)
  }
})

test('a shield saves a kart once and jumping over an open edge prevents a fall', () => {
  for (const defense of [{ shield: 90 }, { immune: 12 }, { jump: 24, air: 47 }]) {
    const w = race(1, 0, sky),
      p = w.players[0]
    enter(w, p, sky, 90, 0.999)
    Object.assign(p, defense, { lateral: 1.7 })
    step(w, [gas])
    assert.ok(!p.rescue && !p.tether && !p.shield)
    if (defense.shield) assert.ok(p.immune && p.fx === 'guard')
  }
})

function approach(circuit, preference, item = 0) {
  const w = race(2, circuit), p = w.players[1], f = w.track.forks[0]
  // Hold the approaching loadout constant. Keep every reward along both
  // routes, since an empty kart should collect bonuses on the long road.
  w.track.objects = w.track.objects.filter(o => o.d >= f.start || o.type !== 'box')
  Object.assign(p, {
    bot: true, item,
    d: f.start - 68,
    x: 0.44 * Math.sign(preference) * f.side,
    v: 72,
    style: Math.sign(preference),
    skin: preference === scenic ? 5 : 0,
    shield: preference === express ? 210 : 0,
  })
  assert.ok(Number.isFinite(planLine(w, p)))
  return { ...mirrorPilot(w, p), p, f }
}

test('a pilot can reconsider the same fork with a shield in hand using normal steering', () => {
  for (const item of [0, 2]) {
    const { advance, p } = approach(6, scenic, item)
    for (let i = 0; i < 2 * hz && !p.route; i++) advance()
    assert.equal(p.route, item ? express : scenic)
  }
})

test('computer pilots use regular steering to choose both routes and match a human tick for tick', () => {
  for (const circuit of circuits.keys()) {
    let shortcut
    for (const route of [express, scenic]) {
      const { advance, p, f } = approach(circuit, route)
      let distance = 0,
        earned = false
      for (let i = 0; i < 8 * hz && p.d < f.end; i++) {
        advance()
        if (p.route) {
          assert.equal(p.route, route, JSON.stringify({ route, circuit, frame: i }))
          distance += forwardSpeed(p) / hz
          if (route === express) assert.equal(p.stun, 0)
          else earned ||= p.boxD > f.start
        }
      }
      assert.ok(
        distance && p.d >= f.end && !p.route,
        JSON.stringify({ route, circuit, d: p.d, end: f.end })
      )
      // The simulation must actually charge the longer path for its extra metres.
      if (route === express) shortcut = distance
      else assert.ok(earned && distance > shortcut + 10)
    }
  }
})

test('vertical controls reach both limits, then ease back to neutral before landing', () => {
  for (const route of [sky, water]) {
    const { low, high, limit } = envelope(route)
    assert.ok(low <= -1.7 && high >= 1.7)
    for (const rise of [true, false]) {
      const w = race(1, 0, route),
        p = w.players[0]
      w.track.objects = []
      enter(w, p, route, 63)
      const target = rise ? high : low
      for (let i = 0; i < hz; i++) {
        step(w, [{ ...gas, brake: !rise, drift: rise }])
        assert.ok(p.altitude >= low && p.altitude <= high && Math.abs(p.climb) <= limit)
      }
      assert.ok(Math.abs(p.altitude - target) < 0.01)
      for (let i = 0; i < hz / 2; i++) step(w, [gas])
      assert.equal(p.route, route)
      assert.ok(Math.abs(p.altitude) < Math.abs(target) * 0.5 && target * p.climb < 0)
    }
  }
})

test('jump items pulse the jets without detaching a wing or leaving the water', () => {
  for (const route of [sky, water])
    for (const item of [5, 9, 11]) {
      const w = race(1, 0, route),
        p = w.players[0]
      enter(w, p, route)
      p.item = item
      step(w, [use])
      assert.equal(p.item, 0)
      assert.equal(p.jump, 0)
      assert.ok(p.boost && p.climb > 0 && p.altitude > 0)
      assert.equal(p.route, route)
    }
})

test('diving and rising preserve throttle, while a level pass over a submerged pad gains speed', () => {
  function testRun(mode) {
    const w = race(),
      p = w.players[0]
    const pad = w.track.objects.find((o) => o.route === water && o.type === 'boost')
    const aim = mode === 'pad' || mode === 'over'
    enter(w, p, water, pad.d - w.track.voyages[0].start - 0.2, aim ? pad.x : 0)
    if (mode === 'over') p.altitude = envelope(water).high
    p.v = 85
    const input = { ...gas, drift: mode === 'rise', brake: mode === 'dive' }
    for (let i = 0; i < 14; i++) step(w, [input])
    assert.equal(p.terrain, 0)
    assert.equal(p.slide, 0)
    return p
  }
  const coast = testRun('coast'),
    rise = testRun('rise'),
    dive = testRun('dive'),
    pad = testRun('pad')
  assert.ok(dive.altitude < coast.altitude && coast.altitude < rise.altitude)
  assert.ok(dive.climb < 0 && rise.climb > 0)
  assert.ok(Math.min(dive.v, rise.v) > coast.v - 4 && !dive.boost && !rise.boost)
  assert.ok(!testRun('over').boost)
  assert.ok(pad.boost && pad.v > Math.max(coast.v, rise.v, dive.v))
})

test('pilots weigh inventory at the fork and cannot attack a rival in another lane', () => {
  const w = race(2),
    [p, r] = w.players,
    f = w.track.forks[0]
  w.tick = 7 * hz
  w.level = 0
  w.track.objects = w.track.zones = w.track.weather = []
  w.track.bend.fill(0)
  Object.assign(p, { d: f.start - 42, x: 0, v: 56, style: 0 })
  assert.equal(Math.sign(planLine(w, p)), -f.side)
  Object.assign(p, { item: 3, reserve: 4, shield: 120 })
  assert.equal(Math.sign(planLine(w, p)), f.side)
  enter(w, p, express)
  enter(w, r, scenic, 92)
  assert.equal(botInput(w, p).use, false)
  enter(w, r, express, 92)
  assert.equal(botInput(w, p).use, true)
})

test('a driver with no items stops seeking supplies when boxes are disabled', () => {
  for (const boxes of [undefined, 'off']) {
    const w = race(1, 0, water, boxes)
    const p = w.players[0], fork = w.track.forks[0]
    w.level = 0
    w.track.objects = w.track.zones = w.track.weather = w.track.perils = []
    w.track.bend.fill(0)
    Object.assign(p, { d: fork.start - 42, x: 0, v: 56, style: 0 })
    const side = Math.sign(planLine(w, p))
    assert.equal(side, boxes === 'off' ? fork.side : -fork.side)
  }
})

test('a computer shoved past the exposed edge falls and rebuilds exactly like a human', () => {
  const w = race(2, 0, sky),
    p = w.players[1]
  enter(w, p, sky, 90, 0.999)
  Object.assign(p, { bot: true, lateral: 1.7 })
  const { advance } = mirrorPilot(w, p)
  for (let i = 0; i <= rescueTicks; i++) {
    advance()
    assert.equal(p.rescue, rescueTicks - i)
  }
  assert.equal(p.fx, 'return')
})
