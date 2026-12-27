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
import { createFoley } from '../public/foley.js'

// Inspect the control signals of the same three continuous voices in
// each environment. The separate browser suite measures real audio.
test('the waterline silences spray and a rising kart unloads the pumps before a single exit', () => {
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
          set(hz) {
            voices[id] = hz
          },
        }
      },
    }),
  }
  const levels = mixLevels({ sound: true, effects: true, engineVolume: 0 })
  const mixer = raceSound(ctx, studio, levels, createFoley(fromSeed(35544)))
  function pose(route, d, altitude = 0, trim = 0, terrain = route === water ? 0 : -1) {
    ctx.currentTime += 0.7
    w.tick += 42
    Object.assign(p, {
      v: 60,
      d,
      route,
      altitude,
      terrain,
      climb: trim ? trim * envelope(route).limit : 0,
    })
    return mixer.drive(w, [0], true)
  }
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
