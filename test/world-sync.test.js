import { test } from 'node:test'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { routes } from '../public/catalog.js'
import { raceFields } from '../public/race-rules.js'
import { prepareCup } from '../public/cup.js'
import { contestTuning, spectatorPace } from '../public/contest.js'
import { createGame, racePlace, standings, step } from '../public/game.js'
import { damage, damageKart, repairKart } from '../public/impact.js'
import { hz, maxLaps, maxRacers, minRacers, powerScale } from '../public/track.js'
import { snapshot, restore } from '../public/protocol.js'
import { createStateEncoder, decodeState, readPacket } from '../public/wire.js'
import { runtimeLimits } from '../scripts/runtime.js'
import { hostGrid, raceClock } from './grid.js'

function plain() {
  return snapshot(createGame(41, { circuit: 0, racers: minRacers }, [{}]))
}

test('full and linked vectors preserve signed slots, skips, growth, clears and detached frames', () => {
  const encode = createStateEncoder()
  const bare = plain()
  const before = {
    ...bare, tick: 1,
    living: Array.from({ length: 4096 }, (_, i) => i + 1),
    mode: [0, -1, Number.MAX_SAFE_INTEGER, -0, Number.MIN_SAFE_INTEGER],
  }
  const bytes = encode(before)
  const first = decodeState(bytes)
  assert.deepEqual(first, before)
  const next = { ...before, tick: 5, living: before.living.slice(), mode: before.mode.slice() }
  next.living[0] = 0
  next.living[2181] = -34
  next.living[4095] = -0
  next.mode[1] = 0
  next.mode[2] = Number.MIN_SAFE_INTEGER
  next.mode[3] = 0
  next.mode[4]++
  const delta = encode(next, first.tick, first)
  assert.ok(delta.length < bytes.length / 50, 'a few changes should cost a few slots')
  const current = decodeState(delta, first)
  assert.deepEqual(current, next)
  assert.deepEqual(first, before)
  assert.notEqual(current.mode, first.mode)
  assert.notEqual(current.living, first.living)
  assert.throws(() => decodeState(delta, { ...first, living: [] }), /vector base/)
  // A stale cache cannot authorize delta references to another tick.
  const fresh = encode(next, first.tick, { ...first, tick: 0 })
  assert.deepEqual(decodeState(fresh, { ...bare, tick: first.tick }), next)

  let previous = current
  for (const fields of [{ mode: [2, 4] }, { living: [0] }, {}, { mode: next.mode, living: next.living }]) {
    const frame = { ...bare, tick: previous.tick + 1, ...fields }
    previous = decodeState(encode(frame, previous.tick, previous), previous)
    assert.deepEqual(previous, frame)
  }
  assert.deepEqual(decodeState(bytes), before)
})

test('vector lengths, runs, tags and values are bounded before they reach the simulation', () => {
  const encode = createStateEncoder()
  const base = plain()
  for (const field of ['living', 'mode']) {
    for (const values of [null, {}, Array(4097).fill(0), [0.5], [NaN], ['3'], [Number.MAX_SAFE_INTEGER + 1]]) {
      const state = { ...base, [field]: values }
      assert.throws(() => encode(state), RangeError)
      assert.throws(() => readPacket(JSON.stringify(state)), RangeError)
    }
    const valid = encode({ ...base, [field]: [1] })
    const prefix = valid.subarray(0, -3)
    // One slot, one run, one numeric value. Corrupt each independently.
    for (const tail of [[], [130, 64], [3, 0], [2, 2], [2, 1], [2, 1, 3], [2, 1, 2]]) {
      const packet = Uint8Array.from([...prefix, ...tail])
      assert.throws(() => decodeState(packet), RangeError)
    }
  }
})

test('every living course and format can restore an interaction, repair and earlier checkpoint', () => {
  const encode = createStateEncoder()
  const formats = raceFields.find(f => f.key === 'format').choices
  const tested = new Set()
  for (const [circuit, route] of routes.entries()) {
    if (!route.world) continue
    const format = formats[circuit % formats.length]
    tested.add(format)
    const options = { format, circuit, racers: maxRacers, direction: 'mirror' }
    const make = () => createGame(117, options, [{}])
    const authority = make()
    const client = make()
    assert.equal(authority.track.world, route.world)
    assert.equal(authority.format ?? 'classic', format)
    const start = snapshot(authority)
    authority.tick = 17
    damageKart(authority, authority.players.at(-1), 'left')
    const hit = snapshot(authority)
    authority.tick++
    repairKart(authority, authority.players.at(-1))
    const fixed = snapshot(authority)
    const update = encode(fixed, hit.tick, hit)
    for (const packet of [decodeState(encode(hit)), readPacket(JSON.stringify(hit))]) {
      restore(client, packet)
      assert.equal(damage(client, client.players.at(-1)), 'left', route.world)
      assert.notEqual(client.living, packet.living)
      assert.deepEqual(snapshot(client), hit)
      restore(client, decodeState(update, packet))
      assert.equal(damage(client, client.players.at(-1)), undefined)
      assert.deepEqual(snapshot(client), fixed)
      restore(client, start)
      assert.deepEqual(snapshot(client), start)
    }
  }
  assert.deepEqual(tested, new Set(formats))
})

test('authoritative finish order survives tied packed distances and is cleared on rewind', () => {
  const world = createGame(88, { circuit: 0, racers: minRacers }, [])
  for (const p of world.players) p.d = 33
  const initial = snapshot(world)
  const ids = world.players.map(p => p.id).reverse()
  for (const final of [{ order: ids }, { cup: { results: [ids.slice().reverse(), ids] } }]) {
    restore(world, { ...initial, ...final, done: true })
    assert.deepEqual(standings(world).map(p => p.id), ids)
    assert.notEqual(world.order, ids)
    assert.equal(racePlace(world, ids[0]), 1)
    restore(world, initial)
    assert.equal(world.order, undefined)
  }
  for (const order of [[], ids.map(() => 0), ids.map(id => id + 1)])
    assert.throws(() => restore(world, { ...initial, done: true, order }), /finishing order/)
})

test('a full Wet Paint grid can replay five laps of Echo without resending the paint map', () => {
  const { snapshotTicks, skipUpdateBytes } = runtimeLimits()
  const encode = createStateEncoder()
  const w = createGame(83291, {
    circuit: routes.findIndex(r => r.world === 'paint'),
    format: 'echo', racers: maxRacers, laps: maxLaps, power: powerScale.length - 1,
    level: 2, boxes: 'double', events: 'rapid', intensity: 'strong',
  }, [{}], true)
  const input = { gas: 1 }
  const rows = { cars: [] }
  let previous, total = 0, full = 0, vectorOnly = 0, ghosts = 0
  while (!w.done && w.tick < w.track.limit) {
    input.use = w.tick % 48 === 0
    step(w, [input])
    if (w.tick % snapshotTicks && !w.done) continue
    const state = snapshot(w, rows)
    const resume = encode(state)
    const base = previous && { tick: previous.tick, living: previous.living, mode: previous.mode }
    vectorOnly += encode(state, previous?.tick, base).length
    const bytes = encode(state, previous?.tick, previous)
    assert.ok(resume.length < skipUpdateBytes && bytes.length < skipUpdateBytes)
    previous = decodeState(bytes, previous)
    assert.deepEqual(previous, state)
    full += resume.length
    total += bytes.length
    ghosts = Math.max(ghosts, w.contest.echoes.filter(Boolean).length)
  }
  assert.ok(w.done && ghosts > 0)
  assert.ok(total < vectorOnly * .85, total + ' bytes with prior seats compared to ' + vectorOnly)
  assert.ok(total < full / 2, 'send only changed paint and Echo slots')
})

test('a shared objective survives directory, launch, finish and teammate scoring', { timeout: 12000 }, async t => {
  const { finish } = raceClock(t)
  const { add } = await hostGrid(t, { seedSource: () => 149 })
  const options = {
    circuit: routes.findIndex(r => r.world === 'paint'),
    format: 'leapfrog', racers: minRacers, laps: 1, power: 2,
  }
  const host = await add({ type: 'host', options, public: true })
  const { code } = await host.next('lobby')
  const watcher = await add({ type: 'watch' })
  const [{ options: listing }] = (await watcher.next('rooms')).list
  assert.equal(listing.format, options.format)
  assert.equal(listing.circuit, options.circuit)
  const guest = await add({ type: 'join', code })
  await host.next('lobby', m => m.members.length === 2)
  host.send({ type: 'start' })
  const launch = await guest.next('start')
  const client = createGame(launch.seed, launch.options, launch.drivers, true)
  assert.equal(client.track.world, 'paint')
  assert.equal(client.format, options.format)
  const packet = await finish(host)
  restore(client, packet)
  assert.deepEqual(standings(client).map(p => p.id), packet.order)
  assert.deepEqual(await guest.next('state', m => m.done), packet)
  const { members } = await host.next('lobby', m => m.round === 2)
  assert.ok(members[0].points > 0)
  assert.equal(members[0].points, members[1].points)
})

test('an Echo cup keeps its format, minimum laps and exact route on successive grids', { timeout: 12000 }, async t => {
  const { finish } = raceClock(t)
  const { add } = await hostGrid(t, { seedSource: () => 971 })
  const playlist = ['tiny', 'atlas'].map(name => routes.findIndex(r => r.world === name))
  const options = { format: 'echo', playlist, racers: minRacers, laps: 1, direction: 'mirror', power: 2 }
  const host = await add({ type: 'host', options })
  await host.next('lobby')
  for (const [stage, circuit] of playlist.entries()) {
    host.send({ type: 'start' })
    const start = await host.next('start')
    const client = createGame(start.seed, start.options, start.drivers, true)
    prepareCup(start.cup, client)
    assert.equal(client.track.world, routes[circuit].world)
    assert.equal(client.track.direction, -1)
    assert.equal(client.format, options.format)
    assert.equal(client.laps, 2)
    const packet = await finish(host)
    restore(client, packet)
    assert.equal(packet.cup.played, stage + 1)
    assert.deepEqual(client.order, packet.cup.results[stage])
    assert.deepEqual(snapshot(client).mode, packet.mode)
    await host.next('lobby', m => m.cup?.played === stage + 1)
  }
})

test('an online knockout respects reconnect time, then runs the CPU playoff to one survivor', { timeout: 12000 }, async t => {
  const { advance } = raceClock(t)
  const { add } = await hostGrid(t, { seedSource: () => 55 })
  const options = { format: 'elimination', circuit: 0, laps: maxLaps, racers: minRacers }
  const host = await add({ type: 'host', options })
  const { code } = await host.next('lobby')
  let guest = await add({ type: 'join', code })
  const { ticket } = await guest.next('identity')
  await host.next('lobby', m => m.members.length === 2)
  host.send({ type: 'start' })
  const start = await host.next('start')
  const view = createGame(start.seed, start.options, start.drivers, true)
  async function receive(frames = 0) {
    if (!frames) advance()
    else for (let i = 0; i < frames; i++) advance(Math.ceil(1000 / hz))
    restore(view, await host.next('state'))
  }
  const { eliminationTicks, spectatorDelay, spectatorRamp } = contestTuning
  while (view.tick < eliminationTicks) {
    guest.send({ type: 'input', input: { gas: 1 } })
    await receive()
  }
  assert.equal(view.contest.out[0], eliminationTicks)
  assert.equal(view.done, false)
  guest.ws.terminate()
  await once(guest.ws, 'close')
  while (view.tick < eliminationTicks + spectatorDelay + spectatorRamp) await receive()
  assert.equal(view.contest.recovering, 1)
  assert.equal(spectatorPace(view), 1)
  const tick = view.tick
  guest = await add({ type: 'resume', ticket, code, racing: true })
  restore(view, await guest.next('state'))
  assert.equal(view.tick, tick)
  assert.equal(view.players[1].bot, false)
  assert.equal(view.contest.recovering, 0)
  await receive()
  assert.equal(view.tick - tick, hz / 4)
  assert.equal(spectatorPace(view), 1)
  guest.ws.close(1000)
  await once(guest.ws, 'close')

  // Run at the host's real wake cadence so the stall cap never kicks in.
  const { snapshotTicks } = runtimeLimits()
  let broadcasts = 0
  while (!view.done && broadcasts * snapshotTicks < 10 * hz) {
    await receive(snapshotTicks)
    broadcasts++
  }
  assert.ok(view.done, 'spectators should not wait for two full knockout intervals')
  assert.equal(view.tick, (minRacers - 1) * eliminationTicks)
  assert.equal(view.contest.out.filter(Boolean).length, minRacers - 1)
  assert.equal(view.order[0], view.contest.out.indexOf(0))
  assert.equal(view.order.at(-1), 0)
})
