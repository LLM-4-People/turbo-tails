import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBindings } from '../public/bindings.js'
import { glacier, sky, water } from '../public/branches.js'
import { courseHint, raceBriefing } from '../public/briefing.js'
import { biomes, routes } from '../public/catalog.js'
import { touchKeys } from '../public/controls.js'
import * as words from '../public/dictionary.js'
import { createGame } from '../public/game.js'
import { frozenLane, snow } from '../public/glacier.js'
import { tr, useLanguage } from '../public/i18n.js'
import { languages } from '../public/locale.js'
import { touchPeril, warningAt } from '../public/perils.js'
import { restore, snapshot } from '../public/protocol.js'
import { raceFormats } from '../public/race-rules.js'
import { passages } from '../public/route-map.js'
import { gas, run } from './race-fixture.js'

const clear = { perils: 'off', events: 'off', boxes: 'off', weather: 'off', prize: 'off' }

test('each translated course has two concise, spoiler-free cues with optional features disabled', t => {
  globalThis.document = { documentElement: {} }
  t.after(() => { delete globalThis.document })
  assert.equal(courseHint(-1), '')
  assert.equal(courseHint(routes.length), '')
  const modes = Object.keys(raceFormats)
  const kinds = new Set()
  const seen = new Set()
  for (const circuit of routes.keys()) {
    const format = modes[circuit % modes.length]
    const w = createGame(310 + circuit, { circuit, format, laps: 3, ...clear }, [{}, {}], true)
    const state = snapshot(w)
    const { kind } = w.track.voyages[0]
    kinds.add(kind)
    for (const code of Object.keys(languages)) {
      useLanguage(document, code)
      const lines = raceBriefing(w)
      assert.equal(lines.length, 2)
      assert.equal(lines[0], courseHint(circuit))
      assert.ok(lines[1].startsWith(passages[kind].label))
      assert.ok(lines[1].includes(tr(kind === glacier ? words.briefIce : words.weatherClimbControl)))
      for (const line of lines) {
        assert.ok(line && line.length <= 45, code + ' ' + line)
        assert.doesNotMatch(line, /undefined|[{}]/)
      }
      assert.ok(!seen.has(lines[0]), lines[0])
      seen.add(lines[0])
      assert.equal(raceBriefing(w), lines)
    }
    assert.deepEqual(snapshot(w), state)
  }
  assert.deepEqual(kinds, new Set([sky, water, glacier]))
})

test('a room and a restored client use the drawn circuit and first voyage, independent of later events', () => {
  for (const circuit of [-1, 0, routes.length - 1]) {
    for (const route of ['fixed', 'varied']) {
      const options = { circuit, route, laps: 5, weather: 'occasional', direction: 'mirror', format: 'chaos' }
      const server = createGame(318, options, [{}, {}], true)
      const client = createGame(server.seed, options, [{}, {}])
      restore(client, snapshot(server))
      const lines = raceBriefing(client)
      assert.deepEqual(lines, raceBriefing(server))
      assert.ok(lines[0] && lines[1].startsWith(passages[server.track.voyages[0].kind].label))
      if (server.track.world) assert.equal(lines[0], courseHint(server.track.circuit))
      const quiet = createGame(server.seed, { ...options, events: 'off' }, [{}])
      assert.deepEqual(raceBriefing(quiet), lines)
    }
  }
})

test('the marked hazard agrees with the live warning and the safe lane stays safe after mirroring', () => {
  for (const circuit of biomes.keys()) {
    for (const direction of ['normal', 'mirror']) {
      const w = createGame(1, { circuit, direction, laps: 1 }, [{}])
      const [f] = w.track.perils
      const [line] = raceBriefing(w)
      const p = w.players[0]
      p.d = f.start - 10
      const warning = warningAt(w, p)
      assert.ok(line.includes(warning.title) && line.includes(tr(words.meters, f.start)))
      assert.ok(line.includes(warning.hint))
      const safe = line.includes(tr(words.weatherKeepLeft)) ? -.8 : .8
      p.d = f.start + 18
      for (w.tick of [25, 604, 825]) {
        for (const x of [safe, -safe]) {
          const driver = { ...p, x }
          touchPeril(w, driver, x, 1)
          assert.equal(driver.exposure > 0, x !== safe)
        }
      }
    }
  }
  const w = createGame(931, { circuit: 0, direction: 'normal', laps: 3 }, [{}])
  assert.ok(!w.track.perils[0] && w.track.perils.some(Boolean))
  assert.equal(raceBriefing(w)[0], courseHint(0))
})

test('mapped climb and dive controls match the physics and the ice line carries more speed than snow', () => {
  const { raceLabel } = createBindings()
  for (const [seed, kind] of [[1, sky], [3474068889, water], [385, glacier]]) {
    const w = createGame(seed, { circuit: 0, laps: 1, power: 2, ...clear }, [{}])
    const [f] = w.track.voyages
    assert.equal(f.kind, kind)
    for (const pad of [null, { id: 'DualShock' }, { id: 'Xbox' }, touchKeys]) {
      const label = key => pad === touchKeys ? touchKeys[key] : raceLabel(0, key, pad)
      const [drift, brake] = [label('drift'), label('brake')]
      const line = raceBriefing(w, drift, brake)[1]
      if (kind === glacier) assert.ok(line.includes(tr(words.briefIce)))
      else {
        assert.ok(line.includes(drift + ' → ' + tr(words.weatherClimbControl)))
        assert.ok(line.includes(brake + ' → ' + tr(words.weatherDiveControl)))
      }
    }
    w.tick = 130
    w.players.length = 1
    const d = f.start + 80
    const drive = (x, input) => {
      const copy = structuredClone(w)
      Object.assign(copy.players[0], { d, x, v: 74, route: kind })
      return run(copy, 12, { ...gas, ...input })
    }
    if (kind === glacier) {
      const fast = drive(frozenLane(f, d).center)
      const slow = drive(-.69)
      assert.equal(slow.terrain, snow)
      assert.ok(fast.v > slow.v)
    } else {
      assert.ok(drive(0, { drift: true }).altitude > 0)
      assert.ok(drive(0, { brake: true }).altitude < 0)
    }
  }
})
