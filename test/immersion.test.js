import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame } from '../public/game.js'
import { sky, water, glacier, express, scenic, contactDepth, jet, jetLift } from '../public/branches.js'
import { snow } from '../public/glacier.js'
import { envelope } from '../public/altitude.js'
import { inputSession } from './input-session.js'
import { raceSound } from '../public/soundscape.js'
import { mixLevels } from '../public/sound-options.js'
import { hz, fromSeed } from '../public/track.js'
import { tyreSlip } from '../public/traction.js'
import { createFoley } from '../public/foley.js'

// Inspect the control signals of the same three continuous voices in
// each environment. The separate browser suite measures real audio.
function roadProbe() {
  const w = createGame(35544, { circuit: 0 }, [{}])
  const p = w.players[0]
  const dive = w.track.voyages.find((f) => f.kind === water)
  const flight = w.track.voyages.find((f) => f.kind === sky)
  const node = {
    Q: {},
    connect() {
      return node
    },
    setTargetAtTime() {},
  }
  const ctx = { currentTime: 0, createBiquadFilter: () => node, createStereoPanner: () => node }
  const voices = [],
    signals = [],
    bursts = [],
    hits = []
  const meter = () => ({
    setTargetAtTime(value) {
      this.value = value
    },
  })
  const score = meter(),
    listeners = [meter(), meter()]
  let listener = 0
  const channel = {
    hit(id) {
      hits.push(id)
    },
    burst(from, to) {
      bursts.push(to)
    },
  }
  const studio = {
    presence: score,
    seat: () => ({
      presence: listeners[listener++],
      pan: node,
      volume: node,
      walls: node,
      ambience: channel,
      effects: channel,
      engine: channel,
      layer() {
        const id = voices.length
        voices.push(0)
        return {
          set(...values) {
            signals[id] = values
            voices[id] = values[0]
          },
        }
      },
    }),
  }
  const levels = mixLevels({ sound: true, effects: true, engineVolume: 0 })
  const mixer = raceSound(ctx, studio, levels, createFoley(fromSeed(35544)))
  function pose(route, d, altitude = 0, trim = 0, terrain = route === water ? 0 : -1, v = 60) {
    ctx.currentTime += 0.7
    w.tick += 42
    Object.assign(p, {
      v,
      d,
      route,
      altitude,
      terrain,
      climb: trim ? trim * envelope(route).limit : 0,
    })
    return mixer.drive(w, [0], true)
  }
  return { w, p, pose, signals, ctx, mixer, voices, bursts, hits, score, listeners, dive, flight }
}

function tyreVoice({ terrain, v, d = 120, ...motion } = {}) {
  const { p, pose, signals } = roadProbe()
  Object.assign(p, motion)
  const scene = pose(0, d, 0, 0, terrain, v)
  assert.equal(signals.length, 3)
  assert.ok(signals.every(layer => layer.every(Number.isFinite)))
  assert.equal(scene.scrub, tyreSlip(p))
  const [tone, q, level, pan, rate] = signals[2]
  return { tone, q, level, pan, rate }
}

test('dry tread narrows and grows with slip, speed and strut compression on the same voice', () => {
  const coast = tyreVoice()
  const turn = tyreVoice({ steer: 0.6, tire: 43 })
  const skid = { steer: 1, tire: 64 }
  const lock = tyreVoice(skid)
  assert.ok(lock.level > turn.level && turn.level > coast.level)
  assert.ok(lock.q > turn.q && turn.q > coast.q)
  assert.ok(lock.tone < coast.tone)
  const slow = tyreVoice({ ...skid, v: 8 })
  assert.ok(slow.level < turn.level && slow.rate < turn.rate)
  const light = tyreVoice({ ...skid, heave: 0.09 })
  const heavy = tyreVoice({ ...skid, heave: -0.09 })
  assert.ok(light.level < lock.level && heavy.level > lock.level)
  assert.ok(tyreVoice({ ...skid, roll: 0.09 }).pan < 0)
  assert.ok(tyreVoice({ ...skid, roll: -0.09 }).pan > 0)
  assert.equal(tyreVoice({ ...skid, jump: 24, air: 24 }).level, 0)
  assert.equal(tyreVoice({ ...skid, rescue: 24 }).level, 0)
  assert.equal(tyreVoice({ ...skid, v: 0 }).level, 0)
})

test('water, sand and ice soften the narrow dry slide and keep their own resonances', () => {
  const skid = { steer: 1, tire: 64 }
  const dry = tyreVoice(skid)
  const wet = tyreVoice({ ...skid, terrain: 0 })
  const sand = tyreVoice({ ...skid, terrain: 1 })
  const ice = tyreVoice({ ...skid, terrain: 2 })
  for (const voice of [wet, sand, ice]) assert.ok(voice.q < dry.q)
  assert.ok(sand.tone < wet.tone && wet.tone < ice.tone)
  assert.ok(ice.tone < 3200)
  // Isolate the tread oscillation from the wind that also changes with distance.
  const first = dry.tone - tyreVoice().tone
  const next = tyreVoice({ ...skid, d: 123 }).tone - tyreVoice({ d: 123 }).tone
  assert.ok(Math.abs(first - next) > 20)
})

test('an uneven kerb loads the outside tyre and keeps the mixer bounded through a race', () => {
  const { w, p, pose, signals } = roadProbe()
  for (const side of [-1, 1]) {
    const edge = { x: side * 0.97 }
    const inward = tyreVoice({ ...edge, roll: 0.16 * side })
    const outward = tyreVoice({ ...edge, roll: -0.16 * side })
    assert.ok(outward.level > inward.level)
  }
  const random = fromSeed(84721)
  for (let i = 0; i < 512; i++) {
    p.steer = 2 * random() - 1
    p.slide = random()
    p.tire = 128 * p.steer
    p.heave = 0.25 * random() - 0.125
    p.pitch = 0.24 * random() - 0.12
    p.roll = 0.34 * random() - 0.17
    p.rollRate = 2 * random() - 1
    p.x = Math.sign(p.roll) * 0.97
    pose(0, random() * w.end, 0, 0, i % 4 - 1, random() * 115)
    for (const [pitch, q, level, pan, rate] of signals) {
      assert.ok(pitch > 0 && pitch < 8000 && q > 0 && q < 10)
      assert.ok(level >= 0 && level <= 1.5 && Math.abs(pan) <= 1 && rate > 0)
    }
  }
})

test('regaining grip briefly loads the low road voice without firing another impact', () => {
  function change(slide) {
    const { w, p, pose, signals, mixer, ctx, hits, bursts } = roadProbe()
    if (slide) Object.assign(p, { steer: 1, tire: 64 })
    pose(0, 120)
    Object.assign(p, { steer: 0, tire: 0 })
    const levels = []
    for (const elapsed of [3, 4, hz]) {
      w.tick += elapsed
      ctx.currentTime += elapsed / hz
      mixer.drive(w, [0], true)
      levels.push({ body: signals[0][2], road: signals[2] })
    }
    assert.equal(hits.length + bursts.length, 0)
    return levels
  }
  const dry = change(false), coast = change(true)
  assert.deepEqual(coast[0].road, dry[0].road)
  assert.ok(coast[0].body > dry[0].body)
  assert.ok(coast[1].body - dry[1].body < coast[0].body - dry[0].body)
  assert.deepEqual(coast[2], dry[2])
})

test('the waterline silences spray and a rising kart unloads the pumps before a single exit', () => {
  const { w, p, pose, ctx, mixer, voices, bursts, hits, score, listeners, dive, flight } = roadProbe()
  pose(water, dive.start)
  const surface = pose(water, dive.start + 4)
  assert.ok(surface.spray && bursts.length)
  bursts.length = 0
  const deep = pose(water, dive.start + 105, envelope(water).low)
  const wash = voices[2]
  const rise = pose(water, dive.start + 105, envelope(water).high, 1)
  assert.equal(deep.immersion, 1)
  assert.equal(deep.spray, false)
  assert.ok(deep.pressure > rise.pressure && voices[2] > wash)
  assert.ok(listeners[0].value < -8 && score.value < -3)
  assert.ok(bursts.length > 0 && bursts.every((v) => v < 3000))
  const shore = contactDepth(water)
  assert.equal(pose(water, dive.end - shore - 0.5).rolling, false)
  assert.equal(pose(water, dive.end - shore).rolling, true)
  assert.ok(pose(0, dive.end + 3).runoff > 0.9)
  assert.ok(listeners[0].value === 0)
  assert.ok(pose(0, dive.end + 30).runoff < 0.55)
  assert.equal(pose(0, dive.end + 60).runoff, 0)
  assert.equal(hits.filter((id) => id === 9).length, 1)
  const apron = contactDepth(sky)
  assert.equal(pose(sky, flight.start + apron).rolling, true)
  const rising = pose(sky, flight.start + 30)
  const diving = pose(sky, flight.end - 30)
  assert.ok(rising.lift > 0.4 && diving.lift < -0.4)
  const d = flight.start + 114
  p.x = jet(flight, d, w.tick + 42)
  const jetLine = pose(sky, d, jetLift(flight, d, w.tick + 42))
  assert.equal(jetLine.jet, 1)
  p.x = p.x > 0 ? -0.95 : 0.95
  assert.equal(pose(sky, d).jet, 0)
  pose(sky, flight.start + 96, 0, 1)
  const climbing = voices[1]
  const down = pose(sky, flight.start + 96, 0, -1)
  assert.ok(down.flight && voices[1] > climbing)
  const ridge = w.track.voyages.find((f) => f.kind === glacier)
  const crossing = (ridge.start + ridge.end) / 2
  assert.equal(pose(glacier, ridge.start).ice, 0)
  const ice = pose(glacier, crossing, 0, 0, 2)
  assert.ok(ice.ice === 1 && ice.rolling && !ice.powder)
  const scrape = voices[2]
  const powder = pose(glacier, crossing, 0, 0, snow)
  assert.ok(powder.ice === 1 && powder.powder && voices[2] < scrape / 2)
  assert.equal(pose(0, ridge.end).ice, 0)
  p.exposure = 95
  const materials = new Set()
  for (const id of [0, 1, 2, 3, 4, 5]) {
    w.track.id = id
    pose(0, 120)
    materials.add(Math.round(voices[2] / 100))
  }
  assert.equal(materials.size, 6)
  assert.equal(voices.length, 3)
  p.exposure = 0
  pose(water, dive.start + 104)
  assert.ok(score.value < -3)
  const second = w.players[1]
  // A spectator cut from a submerged kart to dry tarmac is not a surfacing.
  const exits = hits.filter(id => id === 9).length
  w.tick += 3
  ctx.currentTime += 0.05
  mixer.drive(w, [1], true)
  assert.equal(hits.filter(id => id === 9).length, exits)
  assert.equal(voices.length, 3)
  const together = () => {
    w.tick += 3
    ctx.currentTime += 0.05
    mixer.drive(w, [0, 1], true)
    return score.value
  }
  assert.ok(together() === 0)
  assert.ok(listeners[0].value < -9 && listeners[1].value === 0)
  Object.assign(second, { d: p.d, route: water, terrain: 0 })
  assert.ok(together() < -3)
  assert.ok(listeners.every((m) => m.value < -9))
  assert.equal(voices.length, 6)
})

test('only a real dive pulses on exit, and holding a dangerous line cannot repeat its warning', (t) => {
  const { haptics: { driveRumble, stopRumble } } = inputSession(t)
  const p = createGame(514, {}, [{}]).players[0]
  const pulses = []
  const pad = {
    id: 'Simulated pad',
    index: 0,
    connected: true,
    axes: [0],
    buttons: [{ value: 1 }],
    vibrationActuator: {
      playEffect(_key, fx) {
        pulses.push(fx)
      },
    },
  }
  try {
    let tick = 40
    function sample(route, exposure = 0) {
      Object.assign(p, { route, exposure, v: 57 })
      driveRumble(pad, p, tick, 2, (tick * 1000) / hz)
      tick += 60
    }
    for (const path of [0, express, 0, scenic, 0]) sample(path)
    assert.equal(pulses.length, 0)
    sample(water)
    sample(0)
    assert.equal(pulses.length, 2)
    sample(0, 30)
    sample(0, 45)
    sample(0, 80)
    assert.equal(pulses.length, 3)
    assert.ok(pulses.at(-1).weakMagnitude > pulses.at(-1).strongMagnitude)
  } finally {
    stopRumble(pad.index)
  }
})
