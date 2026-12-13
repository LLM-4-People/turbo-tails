import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutBridge, cutEdgeDepth, express, glacier, jet, jetLift, jetRadius, rescueTicks, routeLength, scenic, sky, water } from '../public/branches.js'
import { createBindings, remap } from '../public/bindings.js'
import { weatherFollowGold, weatherRespawnTimer } from '../public/dictionary.js'
import { decimal, tr, useLanguage } from '../public/i18n.js'
import { languages } from '../public/locale.js'
import { frozenLane, snow } from '../public/glacier.js'
import { createGame, speedLimit } from '../public/game.js'
import { passages, routeChoices, routeColor } from '../public/route-map.js'
import { routeCard } from '../public/signs.js'
import { mapContext } from './map-context.js'
import { circuits, hz, maxLaps, powerScale } from '../public/track.js'

// Record the text and position actually painted for this seat. Other
// drivers, controller type and animation do not own the lane selection.
function readSign(w, p, { raceLabel } = createBindings()) {
  const noop = () => {}
  return ({ touch = false, slot, pad, c = mapContext(), stripe = noop, oval = noop } = {}) => {
    const labels = []
    const pens = {
      raceLabel, plate: noop, stripe, oval, gradient: noop, ink: 'ink',
      label(_, text, x, y, size, color, align = 'center', stroke, display, maxWidth) {
        labels.push({ text, x, color, align, maxWidth })
      },
    }
    routeCard(c, w, p, 49, 720, 1280, touch, pens, slot, pad)
    return labels
  }
}

test('flight and respawn text clear the badge, steering chevron and gauge in every language', (t) => {
  globalThis.document = { documentElement: {} }
  t.after(() => { delete globalThis.document })
  const w = createGame(385, { circuit: 0, laps: 3 }, [{}])
  const p = w.players[0]
  const read = readSign(w, p)
  const f = w.track.voyages.find((v) => v.kind === sky)
  p.d = (f.start + f.end) / 2
  p.route = sky
  p.altitude = jetLift(f, p.d, w.tick)
  function check(expected, steering = false) {
    const c = mapContext()
    let origin, arrow, gauge, badge = -Infinity
    c.translate = (x) => { origin = x }
    c.rotate = () => { arrow = origin }
    const [{ text, x, align, maxWidth: width }] = read({
      c,
      oval(_, color, x, y, r) { badge = Math.max(badge, origin + x + r) },
      stripe(_, start) { gauge = start },
    })
    assert.equal(text, expected)
    assert.ok(width > 0, `Unbounded meter label: ${text}`)
    const left = align === 'left' ? x : x - width / 2
    assert.ok(badge < left && left + width < gauge, `Badge or gauge overlaps ${text}`)
    // Allow a full rotation of the scaled pointer.
    if (steering) assert.ok(left + width < arrow - 15 && arrow + 15 < gauge, `Chevron crowds ${text} or gauge`)
    else assert.equal(arrow, undefined)
  }
  for (const code of Object.keys(languages)) {
    useLanguage(document, code)
    p.rescue = 0
    p.x = jet(f, p.d, w.tick)
    check(tr(weatherFollowGold))
    p.x += 2 * jetRadius
    check(tr(weatherFollowGold), true)
    p.rescue = rescueTicks
    check(tr(weatherRespawnTimer, decimal(rescueTicks / hz)))
  }
})

test('the glacier uses each seat’s real controls and keeps altitude commands exclusive to wings and fins', () => {
  const w = createGame(385, { circuit: 0, laps: 3 }, [{}])
  const p = w.players[0]
  const bindings = createBindings()
  const read = readSign(w, p, bindings)
  const other = readSign(w, p)
  const text = (options) => read(options).map((entry) => entry.text)
  const voyage = w.track.voyages[0]
  assert.equal(voyage.kind, glacier)
  p.d = voyage.start - 34
  const dual = { id: 'DualSense' }
  assert.equal(text({ slot: 1, pad: dual })[3], 'Maj D / R1')
  assert.equal(text({ slot: 2, pad: dual })[3], 'Maj G / R1')
  const drift = remap(bindings.getBindings(), 1, 'keys', 'drift', 0, 'KeyJ')
  const brake = remap(drift, 1, 'keys', 'brake', 0, 'KeyK')
  bindings.setBindings(remap(brake, 1, 'buttons', 'drift', 0, 3))
  assert.equal(other({ slot: 2, pad: dual })[3].text, 'Maj G / R1')
  const pad = { id: 'Xbox' }
  assert.deepEqual(text(), ['GLACIER', 'Dans 34 m', 'DÉRAPER', 'Maj D', 'ADHÉRENCE', '↓'])
  assert.deepEqual(text({ touch: true }).slice(2), ['DÉRAPER', 'Glisse', 'ADHÉRENCE', 'Frein'])
  assert.deepEqual(text({ slot: 2, pad }).slice(2), ['DÉRAPER', 'J / Y', 'ADHÉRENCE', 'K / LT'])
  for (const kind of [sky, water]) {
    voyage.kind = kind
    assert.deepEqual(text({ slot: 2, pad }).slice(2), ['MONTER', 'J / Y', 'PLONGER', 'K / LT'])
  }
  voyage.noBoxes = true
  p.d = voyage.start
  assert.equal(text()[1], 'Vise le turbo')
})

test('the glacier meter matches ice boundaries and grip without leaking into jumps or exits', () => {
  const w = createGame(385, { circuit: 0, laps: 3 }, [{}])
  const p = w.players[0]
  const read = readSign(w, p)
  const f = w.track.voyages[0]
  p.d = (f.start + f.end) / 2
  p.route = glacier
  const { center, radius } = frozenLane(f, p.d)
  const bands = []
  const stripe = (_, x, y, width, h, color) => bands.push({ middle: x + width / 2, width, color })
  Object.assign(p, { x: center, terrain: 2 })
  assert.deepEqual(read({ stripe }).map((entry) => entry.text), ['GLACE', 'Vitesse'])
  const [, shoulders, ice] = bands
  assert.equal(ice.color, routeColor(glacier))
  assert.ok(Math.abs(ice.width / shoulders.width - radius) < 1e-8)
  assert.ok(Math.abs(2 * (ice.middle - shoulders.middle) / shoulders.width - center) < 1e-8)
  Object.assign(p, { x: center - radius - 0.05, terrain: snow })
  assert.deepEqual(read().map((entry) => entry.text), ['NEIGE', 'Adhérence'])
  p.frost = 30
  assert.deepEqual(read().map((entry) => entry.text), ['NEIGE', 'Glissante'])
  p.frost = 0
  p.jump = 4
  assert.deepEqual(read(), [])
  p.jump = 0
  p.d = f.end
  assert.ok(!read().some(({ text }) => text === 'GLACE' || text === 'NEIGE'))
})

test('each crossing has its own lead-in when a long lap repeats the same kind of feature', () => {
  const w = createGame(385, { circuit: circuits.length - 1, laps: 3, power: 1 }, [{}])
  const p = w.players[0]
  const read = readSign(w, p)
  const { track } = w
  track.weather = track.perils = []
  const first = (list) => list.filter((f) => f.start < track.length)
  const forks = first(track.forks), voyages = first(track.voyages), jumps = first(track.gaps)
  assert.ok(forks.length > 1 && voyages.length > 1 && jumps.length > 1)
  for (const f of forks) {
    p.d = f.start - 20
    const texts = read().map(({ text }) => text)
    for (const choice of routeChoices(f)) assert.ok(texts.includes(choice.distance))
  }
  for (const v of voyages) {
    p.d = v.start - 20
    assert.equal(read()[0].text, passages[v.kind].label.toUpperCase())
  }
  for (const gap of jumps) {
    p.d = gap.start - 20
    assert.ok(read().some(({ text }) => text === '20 m'))
  }
})

test('both measured routes appear at full turbo, retaining priority for hazards, jumps and recovery', () => {
  const w = createGame(1, { circuit: 0, power: 2, laps: maxLaps }, [{}])
  const p = w.players[0]
  const read = readSign(w, p)
  const { track } = w
  track.weather = track.perils = track.voyages = track.gaps = []
  p.v = speedLimit * powerScale[w.power]
  for (const fork of track.forks) {
    // Start the cue at the line when an early fork has a short run-up.
    p.d = Math.max(Math.floor(fork.start / track.length) * track.length, fork.start - 2 * p.v)
    for (const x of [-0.4, 0, 0.4]) {
      p.x = x
      const sign = read()
      for (const { side, short, distance, detail } of routeChoices(fork)) {
        const label = sign.find((item) => item.text === distance)
        assert.equal(Math.sign(label.x), side)
        assert.equal(label.color === 'ink', x ? Math.sign(x) === side : !short)
        assert.ok(sign.some((item) => item.text === detail && Math.sign(item.x) === side))
      }
    }
    p.d = fork.start
    assert.deepEqual(read(), [])
  }
  p.d = track.forks[0].start - 75
  track.perils = [{ start: p.d + 28, end: p.d + 62, title: 'Ronces', kind: 'roots', side: 1 }]
  const warning = read()
  assert.match(warning[0].text, /RONCES/)
  for (const { distance, side } of routeChoices(track.forks[0])) {
    const cue = warning.find((item) => item.text.includes(distance))
    assert.equal(Math.sign(cue.x), side)
  }
  track.gaps = [{ start: p.d + 24, end: p.d + 54 }]
  assert.equal(read()[0].text, 'SAUT')
  assert.ok(read().some((item) => item.text.includes('Bonus')))
  p.rescue = rescueTicks
  assert.match(read()[0].text, /Retour/)
  assert.ok(read().every((item) => !item.text.includes('Bonus')))
})

test('only a vulnerable driver on the exposed half gets the red edge warning', () => {
  const w = createGame(1, { circuit: 0, power: 2, laps: maxLaps }, [{}])
  const p = w.players[0]
  const read = readSign(w, p)
  for (const f of w.track.forks.filter(cutBridge)) {
    const start = f.start + cutEdgeDepth
    Object.assign(p, { d: start - 35, route: express, x: f.side * 0.8 })
    const metres = Math.ceil(routeLength(f, express, p.d, start))
    assert.equal(read()[0].text, 'BORD OUVERT · ' + metres + ' m')
    p.d = start
    assert.equal(read()[0].text, 'BORD OUVERT')
    for (const field of ['shield', 'immune', 'jump', 'tether']) {
      p[field] = 1
      assert.deepEqual(read(), [])
      p[field] = 0
    }
    p.x *= -1
    assert.deepEqual(read(), [])
    p.x *= -1
    p.route = scenic
    assert.deepEqual(read(), [])
    p.route = express
    p.d = f.end - cutEdgeDepth + 1
    assert.deepEqual(read(), [])
  }
})
