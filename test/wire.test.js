import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createGame, step } from '../public/game.js'
import { fromSeed, minRacers, maxRacers, maxLaps } from '../public/track.js'
import { snapshot, restore } from '../public/protocol.js'
import { createPacketReader, createStateEncoder, decodeState, readPacket } from '../public/wire.js'
import { kartSource } from '../scripts/kart.js'

test('the generated kart layout covers every live field on both transports', () => {
  const file = new URL('../public/kart.js', import.meta.url)
  assert.equal(readFileSync(file, 'utf8'), kartSource(), 'Regenerate with node scripts/kart.js')
  const world = createGame(211, {}, [{}])
  const player = world.players[0]
  // Only identity and seeded driving style travel in the starting grid.
  const fixed = ['id', 'name', 'car', 'skin', 'style']
  let columns = 0
  for (const key of Object.keys(player)) {
    if (fixed.includes(key)) continue
    columns++
    const value = player[key]
    player[key] = typeof value === 'number' ? columns + 0.125 : typeof value === 'boolean' ? !value : 'turbo'
  }
  const state = snapshot(world)
  assert.equal(state.cars[0].length, columns)
  const encode = createStateEncoder()
  for (const data of [encode(state), JSON.stringify(state)]) {
    const mirror = createGame(211, {}, [{}])
    restore(mirror, readPacket(data))
    assert.deepEqual(mirror.players, world.players)
  }
})

test('rooms can encode nested updates and reuse rows without leaking previous packet metadata', () => {
  const world = createGame(292, { racers: maxRacers }, [{}])
  world.ball = { type: 'party', x: 0, d: 42 }
  const retained = snapshot(world)
  const frame = snapshot(world)
  const row = frame.cars[0]
  frame.ack = [9]
  frame.cup = {}
  world.tick++
  world.ball.x = 1
  world.traps.push({ type: 'gum', x: 0, d: 3 })
  world.players.length = minRacers
  const next = snapshot(world, frame)
  assert.equal(next.cars, frame.cars)
  assert.equal(next.cars[0], row)
  assert.deepEqual(next, snapshot(world))
  assert.equal(retained.ball.x, 0)
  assert.equal(retained.traps.length, 0)
  assert.equal(retained.cars.length, maxRacers)

  const first = createStateEncoder()
  const second = createStateEncoder()
  const expected = first(next)
  let nested
  const value = row[0]
  Object.defineProperty(row, 0, {
    get() {
      nested = second(retained)
      return value
    },
  })
  assert.deepEqual(first(next), expected)
  assert.deepEqual(decodeState(nested), retained)
})

test('every grid size can join on a single frame, without any earlier updates', () => {
  const encodeState = createStateEncoder()
  const frames = []
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    const w = createGame(100 + racers, { racers }, [{}, {}], true)
    assert.equal(w.players.length, racers)
    const countdown = snapshot(w)
    const grid = encodeState(countdown)
    assert.ok(grid.length <= 12 + 4 * racers, 'Unexpected starting grid overhead')
    frames.push([grid, countdown])
    w.tick = 40
    for (const p of w.players) {
      p.bot = p.id % 2 === 0
      p.tether = p.id % 3 === 0
    }
    const state = snapshot(w)
    state.ack = w.players.map((p) => p.bot ? 0 : 100 + p.id)
    frames.push([encodeState(state), state])
  }
  // Encoding other rooms must leave earlier socket buffers intact.
  for (const [bytes, state] of frames.reverse()) {
    assert.ok(bytes instanceof Uint8Array)
    assert.deepEqual(decodeState(bytes.buffer), state)
    assert.deepEqual(readPacket(bytes), state)
  }
})

test('precise finishes, gaps, sparse inputs and changing trap shapes survive a sliced buffer', () => {
  const encodeState = createStateEncoder()
  const w = createGame(606, { racers: minRacers }, [{}])
  w.tick = 10101
  w.deadline = 11400
  w.nextBall = 1123.456789
  Object.assign(w.players[0], { finish: 10100.000000003, x: -0, fx: 'éclair 🌩', stamp: w.tick })
  Object.assign(w.players[1], { finish: 10100.000000002, d: 123.999999 })
  Object.assign(w.players[2], { takeoff: { start: 810, end: 843 }, jump: 26, air: 52 })
  const frost = { type: 'frost', d: 450.1, x: 1 / 3, owner: 0, expires: w.tick + 720 }
  w.traps = [
    frost,
    { ...frost, d: frost.d - 5 },
    { ...frost, route: -2, altitude: Math.PI },
    { ...frost, owner: -0, route: -1 },
    { ...frost, x: -0, owner: 15, route: 2, altitude: -0 },
    { ...frost, owner: 16, extra: { id: Math.E, title: 'réserve' } },
    { type: 'star', x: -0.62, d: Math.E, expires: w.tick + 360 },
    { type: 'star', x: -0, d: 1e-19, expires: w.tick + 360 },
    { type: 'gum', x: 1, d: 2, owner: 2, route: 1, expires: 9001 },
  ]
  const state = snapshot(w)
  state.ack = [0, Number.MAX_SAFE_INTEGER, 2 ** 32, 0]
  const bytes = encodeState(state)
  const chunk = Buffer.alloc(bytes.length + 13)
  chunk.set(bytes, 3)
  const slice = chunk.subarray(3, 3 + bytes.length)
  assert.deepEqual(decodeState(slice), state)
  assert.deepEqual(decodeState(new DataView(chunk.buffer, slice.byteOffset, bytes.length)), state)
  assert.throws(() => decodeState(chunk.subarray(3)), RangeError)
  for (let i = 0; i < bytes.length; i++)
    assert.throws(() => decodeState(slice.subarray(0, i)), RangeError)
  const text = JSON.stringify({ type: 'lobby' })
  assert.deepEqual(readPacket(text), readPacket(Buffer.from(text), false))
})

test('packed poses and optional columns retain signed zero, escape values and repeated fields', () => {
  const state = snapshot(createGame(1142, { racers: maxRacers }, [{}]))
  const encode = createStateEncoder()
  const values = [
    -0, 0, 0.001, -0.127, -1.023, 1.023, 2.048, -32.768, 131.071, 16777.216,
    191, 192, 254, 255, 256, 16127, 16128, Math.PI, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER,
  ]
  const pattern = state.cars[0]
  for (let i = 0; i < values.length; i++) {
    state.tick = values[i]
    state.cars = state.cars.map((_, seat) => pattern.map((value, column) => {
      if (typeof value === 'boolean') return !!(seat % 2)
      if (typeof value === 'string') return seat < 3 ? '⚡éclair' : 'jump'
      // The first two seats share values before fields diverge.
      return values[(column + i + (seat >>> 1)) % values.length]
    }))
    const bytes = encode(state)
    assert.deepEqual(decodeState(bytes), state)
  }
})

test('linked seats can change any optional column, reset to the grid, or freeze and resume a clock', () => {
  const random = fromSeed(77043)
  const encode = createStateEncoder()
  const grid = snapshot(createGame(1707, { circuit: 0, racers: maxRacers }, [{}, {}]))
  const samples = [-0, 0, 1, 1.001, -3.14, 17, 127, 255, 256, Math.PI, 123456789, Number.MAX_SAFE_INTEGER]
  let before = { ...grid, tick: 2 }
  let received = decodeState(encode(before))
  for (let i = 1; i <= 160; i++) {
    const elapsed = 1 + Math.floor(random() * 93)
    const cars = before.cars.map((row, seat) => {
      if ((i + seat) % 13 === 0) return grid.cars[seat].slice()
      return row.map((v, index) => {
        const chance = random()
        if (chance < .4) return v
        if (chance < .6) return grid.cars[seat][index]
        if (typeof v === 'boolean') return !v
        if (typeof v === 'string') return chance < .8 ? 'landing' : '⊕'
        if (chance < .75) return Math.max(0, v - elapsed)
        return samples[Math.floor(random() * samples.length)]
      })
    })
    const state = { ...grid, tick: before.tick + elapsed, cars }
    const raw = encode(state, before.tick, before)
    const next = decodeState(raw, received)
    assert.deepEqual(next, state)
    assert.deepEqual(received, before)
    assert.deepEqual(encode(next, before.tick, received), raw)
    before = state
    received = next
  }
})

test('a crowded race can grow the encoder without corrupting existing packets', () => {
  const encodeState = createStateEncoder()
  const w = createGame(21, { racers: maxRacers }, [{}])
  const empty = snapshot(w)
  const first = encodeState(empty)
  w.traps = Array.from({ length: 350 }, (_, i) => ({
    type: 'gum', d: Math.sqrt(i + 1), x: Math.sin(i), owner: i % maxRacers, expires: 800 + i,
  }))
  const full = snapshot(w)
  const bytes = encodeState(full)
  assert.ok(bytes.length > 2048)
  assert.deepEqual(decodeState(bytes), full)
  assert.deepEqual(decodeState(first), empty)
})

test('flight, target and wobble counters are sparse and clear on linked updates', () => {
  const make = () => createGame(724, { racers: maxRacers }, [{}])
  const world = make(), mirror = make()
  const driver = world.players.at(-1)
  const encode = createStateEncoder()
  const read = createPacketReader()
  world.tick = 200
  let since
  function transfer(lob, target, dizzy, fx) {
    world.tick++
    Object.assign(driver, { lob, target, dizzy })
    if (fx) Object.assign(driver, { fx, stamp: world.tick })
    const state = snapshot(world)
    const full = encode(state)
    assert.deepEqual(decodeState(full), state)
    for (const packet of [read(encode(state, since)), readPacket(JSON.stringify(state))]) {
      restore(mirror, packet)
      assert.deepEqual(mirror.players, world.players)
    }
    since = state.tick
    return full.length
  }
  const idle = transfer(0, 0, 0)
  // One mask and a byte per active counter. Each fresh effect costs
  // one more mask, one timestamp and one dictionary symbol.
  assert.equal(transfer(48, 1, 240), idle + 4)
  const effect = idle + 3
  assert.equal(transfer(48, 2, 0, 'lob'), effect + 3)
  assert.equal(transfer(1, 2, 0), effect + 3)
  assert.equal(transfer(0, 0, 240, 'fizz'), effect + 2)
  assert.equal(transfer(0, 0, 1), effect + 2)
  assert.equal(transfer(0, 0, 0), effect)
})

test('the first crossing is always complete and linked finishers keep losing glare', () => {
  const world = createGame(76, {}, [{}])
  world.tick = 88
  const driver = world.players[0]
  const encode = createStateEncoder()
  const read = createPacketReader()
  Object.assign(driver, { lob: 48, target: 2, dizzy: 240 })
  const base = read(encode(snapshot(world)))
  // A crossing exactly one tick behind the next packet can be new.
  driver.finish = world.tick
  world.tick++
  driver.d = world.end
  driver.dazzle = 16
  driver.lob = driver.target = driver.dizzy = 0
  const crossing = encode(snapshot(world), base.tick)
  const prior = read(crossing)
  assert.deepEqual(prior, snapshot(world))

  world.tick += 4
  driver.dazzle -= 4
  const coasting = encode(snapshot(world), prior.tick)
  assert.ok(coasting.length < crossing.length)
  assert.throws(() => decodeState(coasting, { ...prior, cars: base.cars }), /Invalid pose/)
  assert.deepEqual(read(coasting), snapshot(world))
  // Missing the crossing must still clear the throw and wobble together.
  assert.deepEqual(decodeState(encode(snapshot(world), base.tick), base), snapshot(world))
  assert.deepEqual(decodeState(encode(snapshot(world))), snapshot(world))
  // A late effect can change a previously parked seat. Resend its row,
  // then resume the shorter coasting representation when it settles.
  const resting = snapshot(world)
  world.tick += 4
  Object.assign(driver, { fx: 'pass', stamp: world.tick, v: 37 })
  const changed = snapshot(world)
  const active = encode(changed, resting.tick, resting)
  assert.deepEqual(decodeState(active, resting), changed)
  world.tick += 4
  driver.dazzle -= 4
  const held = snapshot(world)
  const still = encode(held, changed.tick, changed)
  assert.deepEqual(decodeState(still, changed), held)
  assert.ok(still.length < active.length)
})

test('a full-length large-grid race resumes in less than a fifth of the JSON payload', () => {
  const encodeState = createStateEncoder()
  const make = () => createGame(114, {
    racers: maxRacers, laps: maxLaps, level: 2, power: 2, circuit: 0,
  }, [{}, {}], true)
  const w = make()
  const joins = []
  const receive = createPacketReader()
  let since, previous, streamed = 0, linked = 0
  const inputs = [{ gas: 1 }, { gas: 0.87 }]
  let wire = 0, text = 0, prizes = 0, traps = 0, finishes = 0, samples = 0
  while (!w.done) {
    step(w, inputs)
    // Sparse samples mimic a recipient skipping superseded poses.
    if (w.tick % 32) continue
    const state = snapshot(w)
    state.ack = w.players.map((p) => p.bot ? 0 : Math.max(0, w.tick * 2 + p.id))
    const bytes = encodeState(state)
    assert.deepEqual(decodeState(bytes), state)
    const update = encodeState(state, since)
    assert.deepEqual(receive(update), state)
    const diff = encodeState(state, since, previous)
    previous = decodeState(diff, previous)
    assert.deepEqual(previous, state)
    linked += diff.length
    if (!since || since <= 0) assert.deepEqual(bytes, update)
    since = state.tick
    streamed += update.length
    samples++
    wire += bytes.length
    text += Buffer.byteLength(JSON.stringify(state))
    const finished = w.players.some(p => p.finish)
    if ((!prizes && state.ball) || (!traps && state.traps.length) || (!finishes && finished))
      joins.push([state, bytes])
    if (state.ball) prizes++
    if (state.traps.length) traps++
    if (finished) finishes++
  }
  assert.ok(prizes && traps && finishes)
  // Restore a new seat and a reconnecting seat out of order. Compare
  // unsnapped physics after prediction resumes from each selected packet.
  const expected = make(), received = make()
  for (const [state, bytes] of joins.reverse()) {
    restore(expected, state)
    restore(received, decodeState(bytes))
    for (let i = 0; i < 12; i++) {
      step(expected, inputs)
      step(received, inputs)
    }
    assert.deepEqual(received.players, expected.players)
    assert.deepEqual(snapshot(received), snapshot(expected))
  }
  // Include the prize, traps and input acknowledgements in the grid budget.
  assert.ok(streamed <= samples * maxRacers * 38, streamed / samples + ' bytes per update on a live socket')
  assert.ok(linked < streamed, 'seat prediction should still help after skipping seven updates')
  assert.ok(wire <= samples * maxRacers * 48, wire / samples + ' bytes per update')
  assert.ok(wire * 5 < text, wire + ' bytes compared to ' + text + ' bytes as JSON')
})
