import assert from 'node:assert/strict'
import { test } from 'node:test'
import { itemRoad } from './item-fixture.js'
import { createAudio } from '../public/audio.js'
import { sky, wreck } from '../public/branches.js'
import { chaseFrame } from '../public/camera.js'
import { bottleTarget, dizzyTicks, fizzStrength, sway, tossTicks } from '../public/fizz.js'
import { idle, step } from '../public/game.js'
import { createInterpolation } from '../public/interpolation.js'
import { snapshot, restore } from '../public/protocol.js'
import { strikeSeconds } from '../public/recordings.js'
import { hz, items, pilots, tournis } from '../public/track.js'
import { gas, mirrorPilot } from './race-fixture.js'

function grid(count = 2) {
  const w = itemRoad(31, count)
  for (const p of w.players) Object.assign(p, { x: 0, d: 32 + p.id * 8 })
  return w
}

function press(w, p, item) {
  p.item = item
  const controls = []
  controls[p.id] = { ...idle, use: true }
  step(w, controls)
}

function coast(w, ticks) {
  for (let i = 0; i < ticks; i++) step(w, [])
}

// Capture the selected instrument slots through the real mixer. Only the
// item fader is open. Run past its cooldown to exercise stamp deduplication.
async function itemMixer(t) {
  let now = 0
  const notes = []
  const param = () => ({
    setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  })
  const node = () => ({
    frequency: param(), gain: param(), pan: param(), playbackRate: param(),
    delayTime: {}, threshold: {}, knee: {}, ratio: {}, Q: {},
    connect(out) { return out }, disconnect() {}, stop() {},
    start(time, offset, duration) {
      if (duration) notes.push(offset / strikeSeconds)
    },
  })
  class AudioContext {
    state = 'running'
    sampleRate = 48000
    get currentTime() { return now }
    createGain = node
    createDelay = node
    createStereoPanner = node
    createDynamicsCompressor = node
    createBufferSource = node
    createBiquadFilter = node
    createBuffer() { return { duration: 1, getChannelData: () => new Float32Array(1) } }
    async decodeAudioData() { return {} }
    close() {}
  }
  const fetch = async () => ({ ok: true, arrayBuffer: () => new ArrayBuffer(1) })
  const audio = createAudio({ window: { AudioContext, AbortController, fetch }, random: () => .5 })
  t.after(audio.dispose)
  audio.unlock({ sound: true, effects: true, effectsVolume: 0, engineVolume: 0, ambienceVolume: 0 }, () => {})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(audio.audioState(), 'running')
  function listen(w, local = [0, 1]) {
    now += .2
    audio.mix(w, local)
    return notes.splice(0).sort((a, b) => a - b)
  }
  return { listen, silence: audio.silence }
}

test('a split-screen return throw and impact sound once, including across a pause or correction', async t => {
  const { listen, silence } = await itemMixer(t)
  const w = grid(), [a, b] = w.players
  press(w, a, tournis)
  assert.deepEqual(listen(w), [10, 12])
  coast(w, tossTicks - 1)
  press(w, b, tournis)
  assert.ok(b.dizzy && b.lob)
  assert.deepEqual(listen(w), [10, 10, 10, 10, 10, 12])
  silence()
  assert.deepEqual(listen(w), [])
  coast(w, 3)
  b.dizzy++
  b.lob++
  b.stamp++
  assert.deepEqual(listen(w), [])
  const next = grid()
  press(next, next.players[0], tournis)
  assert.deepEqual(listen(next), [10, 12])
})

test('a frame spanning a bottle and a second item keeps both sounds on the affected seat', async t => {
  const { listen } = await itemMixer(t)
  const w = grid(), [a, b] = w.players
  a.reserve = 1
  press(w, a, tournis)
  step(w, [{ use: true }])
  assert.deepEqual(listen(w, [1]), [])
  assert.deepEqual(listen(w), [7, 9, 10, 12])
  coast(w, tossTicks - 1)
  press(w, b, 1)
  assert.deepEqual(listen(w), [7, 9, 10, 10, 10, 10])
  assert.deepEqual(listen(w), [])
})

test('a bot throw stays off the local item fader until impact, including for a faster recovery', async t => {
  const { listen } = await itemMixer(t)
  const w = grid(), [bot, p] = w.players
  Object.assign(bot, { bot: true, item: tournis })
  p.skin = pilots.indexOf('Corail')
  step(w, [])
  assert.equal(bot.target, p.id + 1)
  assert.deepEqual(listen(w, [1]), [])
  coast(w, tossTicks)
  press(w, p, 1)
  assert.deepEqual(listen(w, [1]), [7, 9, 10, 10, 10, 10])
  coast(w, 12)
  assert.deepEqual(listen(w, [1]), [])
})

test('the throw remains audible if a route change ends flight before the first sample', async t => {
  const { listen } = await itemMixer(t)
  const w = grid(), [a, b] = w.players
  press(w, a, tournis)
  b.route = sky
  step(w, [])
  assert.equal(a.lob, 0)
  assert.deepEqual(listen(w), [10, 12])
  assert.deepEqual(listen(w), [])
})

test('the draw is repeatable, reaches rivals on either side and filters blocked targets', () => {
  assert.equal(items[tournis], 'Tournis')
  const w = grid(6), p = w.players[2]
  const winners = new Set()
  for (let n = 0; n < 160; n++) {
    w.tick++
    const target = bottleTarget(w, p)
    assert.equal(target, bottleTarget(w, p))
    assert.notEqual(target, p)
    winners.add(target.id)
  }
  assert.deepEqual(winners, new Set([0, 1, 3, 4, 5]))
  assert.equal(bottleTarget(w, p, 7), undefined)
  const [a, b, , c, d, e] = w.players
  a.route = sky
  b.immune = 7
  c.rescue = 8
  d.dizzy = 6
  e.finish = 12
  assert.equal(bottleTarget(w, p), undefined)
  a.route = 0
  a.d = p.d - 33
  assert.equal(bottleTarget(w, p), undefined)
  a.d = p.d + 56
  assert.equal(bottleTarget(w, p), undefined)
  a.d = p.d - 32
  assert.equal(bottleTarget(w, p), a)
  d.target = a.id + 1
  d.lob = tossTicks
  assert.equal(bottleTarget(w, p), undefined)
  Object.assign(p, { reserve: 2, spare: 1 })
  press(w, p, tournis)
  assert.ok(p.boost && !p.lob)
  assert.deepEqual([p.item, p.reserve, p.spare], [2, 1, 0])
})

test('the WebGL camera sways continuously through centre at both focal lengths', () => {
  for (const lens of [600, 634]) for (const sign of [-1, 1]) {
    const f = chaseFrame(undefined, 1280, lens, 9.2, 249, 310, { sway: sign })
    assert.ok(f.orbit && f.yaw * sign > 0 && Math.abs(f.yaw) < .08)
  }
})

test('a held second bottle cannot replace a flight and the target receives only one effect', () => {
  const w = grid(), [a, b] = w.players
  Object.assign(a, { reserve: tournis, spare: 1 })
  press(w, a, tournis)
  assert.deepEqual([a.lob, a.target, a.item, a.reserve, a.spare, a.fx], [tossTicks, 2, tournis, 1, 0, 'lob'])
  press(w, a, tournis)
  assert.deepEqual([a.lob, a.item, a.reserve], [tossTicks - 1, tournis, 1])
  coast(w, tossTicks - 2)
  assert.deepEqual([a.lob, b.dizzy], [1, 0])
  step(w, [])
  assert.deepEqual([a.lob, a.target, b.dizzy, b.stun, b.fx], [0, 0, 3 * hz, 0, 'fizz'])
  const steering = []
  while (b.dizzy) {
    assert.ok(Math.abs(sway(b, w.tick)) <= 1)
    step(w, [])
    steering.push(b.steer)
  }
  assert.ok(Math.max(...steering) > .25 && Math.min(...steering) < -.25)
  assert.equal(steering.length, 3 * hz)
  assert.equal(fizzStrength(b), 0)
  assert.equal(a.steer, 0)
  assert.equal(a.dizzy, 0)
  assert.equal(b.v, 0)
})

test('expired protection is sampled consistently, and simultaneous throws share priority', () => {
  for (const field of ['dizzy', 'immune']) for (const seat of [0, 1]) {
    const w = grid(), [a, b] = seat ? [...w.players].reverse() : w.players
    b[field] = 1
    press(w, a, tournis)
    assert.equal(a.target, b.id + 1)
  }
  const w = grid(3), winners = new Set()
  for (let tick = 0; tick < 30; tick++) {
    const shot = structuredClone(w)
    shot.tick += tick
    const [a, b, rival] = shot.players
    a.d = 10
    b.d = 85
    rival.d = 62
    a.item = b.item = tournis
    step(shot, [{ use: true }, { use: true }])
    assert.equal(a.target + b.target, 3)
    winners.add(a.target ? 0 : 1)
  }
  assert.equal(winners.size, 2)
})

test('unrelated throwers cannot give adjacent seats a 3-to-1 priority advantage', () => {
  const w = grid(5)
  const distances = [10, 85, 200, 310, 62]
  const commands = distances.map((_, i) => ({ use: i < 4 }))
  const trials = 128
  let wins = 0
  for (let i = 0; i < trials; i++) {
    const shot = structuredClone(w)
    shot.tick += i
    for (const p of shot.players) {
      p.d = distances[p.id]
      if (commands[p.id].use) p.item = tournis
    }
    step(shot, commands)
    const [a, b] = shot.players
    assert.equal(a.target + b.target, 5)
    if (a.target) wins++
  }
  assert.ok(Math.abs(wins - trials / 2) < trials / 8, 'Seat 1 won ' + wins + ' of ' + trials)
})

test('the crossing packet cannot show an incoming bottle targeting a finisher', () => {
  const w = grid(), [a, b] = w.players
  press(w, a, tournis)
  w.end = b.d + .05
  b.v = 25
  step(w, [])
  assert.ok(b.finish)
  assert.equal(a.lob, 0)
  assert.equal(a.target, 0)
})

test('same-tick shield and jump work regardless of the firing seat', () => {
  for (const id of [0, 1]) for (const defence of [2, 5]) {
    const w = grid(), a = w.players[id], b = w.players[1 - id]
    press(w, a, tournis)
    coast(w, tossTicks - 1)
    press(w, b, defence)
    assert.equal(b.dizzy, 0)
    assert.equal(a.target, 0)
    if (defence === 2) assert.ok(b.immune && !b.shield && b.fx === 'guard')
    else assert.ok(b.jump)
  }
})

test('branches, falls and the finish cancel flights and remove stale counters', () => {
  for (const interrupt of ['branch', 'rescue', 'finish']) {
    const w = grid(), [a, b] = w.players
    press(w, a, tournis)
    if (interrupt === 'branch') b.route = sky
    if (interrupt === 'rescue') wreck(a, w.tick)
    if (interrupt === 'finish') {
      w.end = b.d + .05
      a.d = w.end - .01
      a.x = .8
      a.v = 12
      a.dizzy = 42
    }
    step(w, [])
    assert.deepEqual([a.target, a.lob, a.dizzy, b.dizzy], [0, 0, 0, 0])
  }
})

test('bots and human drivers receive identical steering, countersteer and recovery', () => {
  const w = grid(), [a, b] = w.players
  b.skin = pilots.indexOf('Corail')
  press(w, a, tournis)
  coast(w, tossTicks)
  assert.equal(b.dizzy, 1.5 * hz)
  b.bot = true
  const { advance } = mirrorPilot(w, b)
  while (b.dizzy) advance()
  b.bot = false
  const lock = Object.freeze({ ...gas, steer: -1 })
  b.dizzy = dizzyTicks(b)
  for (let n = 0; n < 36; n++) {
    step(w, [idle, lock])
    assert.ok(b.steer >= -1)
    if (n > 10) assert.ok(b.steer < -.65)
  }
})

test('a mid-flight network restore rejoins through impact, and subframes never change authoritative state', () => {
  const w = grid(), copy = grid(), [a, b] = w.players
  press(w, a, tournis)
  coast(w, 7)
  restore(copy, JSON.parse(JSON.stringify(snapshot(w))))
  const present = createInterpolation()
  for (let n = 0; n < tossTicks + 6; n++) {
    const frame = present(w, .4)
    for (const [p, key] of [[a, 'lob'], [b, 'dizzy']]) {
      const shown = frame.players[p.id]
      assert.equal(shown[key], p[key] ? p[key] - .4 : 0)
    }
    step(w, [])
    step(copy, [])
    assert.deepEqual(snapshot(w), snapshot(copy))
  }
})
