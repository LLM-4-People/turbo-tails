import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBindings } from '../public/bindings.js'
import { touchKeys } from '../public/controls.js'
import * as words from '../public/dictionary.js'
import { createGame, step } from '../public/game.js'
import { tr, useLanguage } from '../public/i18n.js'
import { createInterpolation } from '../public/interpolation.js'
import { predictRace } from '../public/prediction.js'
import { snapshot } from '../public/protocol.js'
import { cameraRoll } from '../public/replay.js'
import { hz } from '../public/track.js'
import { vaultCue, vaultPressure, vaultTiming } from '../public/vault.js'
import { vaultGauge, vaultVisible } from '../public/vault-hud.js'

function read(w, p, key, time = vaultCue(w, p)) {
  if (!vaultVisible(p, time)) return
  const result = { bars: [] }
  vaultGauge(null, p, time, key, {
    ice: 'cyan', yellow: 'gold', ink: 'navy',
    plate(_, x, y, width, height, color) { result.plate = { x, y, width, height, color } },
    poly(_, hue) { result.arrow = hue },
    label(_, text) { result.text = text },
    stripe(_, x, y, width, height) { result.bars.push({ x, y, width, height }) },
  })
  return result
}

test('the pressure, release band and cursor fit inside the drift slot and agree at both edges', () => {
  const { lead, start, end } = vaultTiming
  for (const phase of [lead, start, 0, end]) {
    for (const slide of [0, .5, 1]) {
      const p = { slide }
      const cue = read(null, p, 'R1', phase)
      if (!slide && phase <= 0) {
        assert.equal(cue, undefined)
        continue
      }
      const { plate, bars, arrow } = cue
      const [empty, pressure, band] = bars
      const pin = bars.at(-1)
      assert.equal(pressure.width / empty.width, vaultPressure(p))
      assert.equal(arrow, plate.color)
      assert.equal(arrow, slide === 1 && phase <= start ? 'gold' : 'cyan')
      const at = pin.x + pin.width / 2
      if (phase === start) assert.ok(Math.abs(at - band.x) < 1)
      if (phase === end) assert.ok(Math.abs(at - band.x - band.width) < 1)
      for (const { x, y, width, height } of bars) {
        assert.ok(x >= plate.x && x + width <= plate.x + plate.width)
        assert.ok(y >= plate.y && y + height <= plate.y + plate.height)
      }
      assert.ok(plate.y >= 47 && plate.y + plate.height <= 90)
    }
  }
})

test('each seat gets its mapped input or localized touch label and a single release action', t => {
  const previous = globalThis.document
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document })
  globalThis.document = { documentElement: {} }
  const { raceLabel } = createBindings()
  for (const code of ['fr', 'en', 'es']) {
    useLanguage(globalThis.document, code)
    const left = raceLabel(0, 'drift', undefined, true)
    const right = raceLabel(1, 'drift', { id: 'Wireless Controller' }, true)
    assert.notEqual(left, right)
    for (const key of [left, right, touchKeys.drift]) {
      const hold = read(null, { slide: .4 }, key, vaultTiming.start)
      assert.equal(hold.text, tr(words.hudVaultHold, key))
      assert.ok(hold.text.includes(key))
      const release = read(null, { slide: 1 }, key, vaultTiming.start)
      assert.equal(release.text, tr(words.hudStuntRelease))
    }
  }
})

function grid(drivers = [{}]) {
  return createGame(17, { circuit: 0, power: 0, laps: 1, events: 'off', racers: 4 }, drivers)
}

test('a subframe camera shift cannot change which local seat can launch', () => {
  for (const phase of [-.5, .5]) {
    const w = grid([{}, {}])
    w.tick = 100
    const hill = w.track.crests.find(c => c.end - c.d > 95)
    const v = 49, gate = hill.d - v * vaultTiming.start
    const [front, rear] = w.players
    Object.assign(front, { v, slide: 1, x: -.6, d: gate + .25 * v / hz })
    Object.assign(rear, { v, slide: 1, x: .6, d: gate - .25 * v / hz })
    const scene = createInterpolation()(w, phase)
    const crossed = scene.players[phase > 0 ? 1 : 0]
    assert.equal(crossed.d > gate, phase > 0, 'the visual pose crossed the boundary')
    assert.equal(read(scene, scene.players[0], 'R1').arrow, 'gold')
    assert.equal(read(scene, scene.players[1], 'R1').arrow, 'cyan')
    step(w, [{ gas: 1 }, { gas: 1 }])
    assert.ok(front.jump > 0)
    assert.equal(rear.jump, 0)
  }
})

test('releasing on the rendered prompt launches locally and through online camera correction', () => {
  const w = grid(), p = w.players[0]
  const remote = grid()
  const prediction = predictRace(remote, 0, cameraRoll(remote, [0]))
  w.tick = 100
  Object.assign(p, { x: 0, d: 893, v: 49 })
  for (const change of [{ charge: .5 }, { steer: .8 }, { route: 1 }, { stun: 2 }, { jump: 20 }, { finish: 15 }])
    assert.equal(read(w, { ...p, ...change }, 'R1'), undefined)
  let held = 0
  for (let i = 0; i < 80; i++) {
    // Let the camera ease between packets while the predicted kart drives.
    if (i % 5 === 0) prediction.sync(snapshot(w), i === 0)
    const scene = prediction.display()
    const cue = read(w, p, 'R1')
    assert.ok(cue)
    const online = read(scene, scene.players[0], 'R1')
    assert.equal(online?.text, cue.text)
    const input = { gas: 1, drift: online.text !== tr(words.hudStuntRelease) }
    step(w, [input])
    prediction.advance(input)
    if (!input.drift) {
      assert.equal(online.arrow, 'gold')
      assert.equal(read(w, scene.players[0], 'R1').arrow, 'cyan', 'the camera is still behind the window')
      assert.ok(held > 0)
      assert.ok(p.jump > 0 && remote.players[0].jump > 0)
      assert.equal(read(w, p, 'R1'), undefined)
      return
    }
    held++
  }
  assert.fail('the crest passed without a release cue')
})
