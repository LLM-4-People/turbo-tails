import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glacier, sky } from '../public/branches.js'
import { createGame } from '../public/game.js'
import { cueBounds, hudLayout, nameRoom } from '../public/hud-layout.js'
import { planRoute } from '../public/signs.js'

test('stacked Glacier instructions leave room for a compact identity at either edge', () => {
  // Tiny Trouble, top half of a 720 × 1280 split, at the 82 m reminder.
  const w = createGame(691, { circuit: 12, racers: 6, laps: 3, power: 2 }, [{}, {}], true)
  w.tick = 180
  const [p, other] = w.players
  const ice = w.track.voyages.find(v => v.kind === glacier)
  p.d = ice.start - 82
  const layout = hudLayout(810, 640, 0, 0, {})
  const card = planRoute(w, p, 150, layout)
  assert.ok(card.learn)
  const x = 192, y = 178, r = 15
  for (const side of [-1, 1]) {
    const plate = { x: side < 0 ? x : 810 - x, y, r }
    const room = nameRoom(plate, 810, 18, card)
    assert.ok(room > 18 && room < 44)
    assert.ok(side * (plate.x - card.center) - 18 > card.half)
  }
  const clear = { x, y: card.bottom + 2 * r + 4, r }
  assert.equal(nameRoom(clear, 810, 18, card), x - 2)
  assert.equal(clear.x, x)
  const absent = planRoute(w, other, 150, layout)
  assert.equal(absent, null)
  const normal = { x, y, r }
  assert.equal(nameRoom(normal, 810, 18, absent), x - 2)
  assert.equal(normal.x, x)
})

test('stage offsets and increased HUD scale do not move a hidden tag onto the neighbouring kart', () => {
  const w = createGame(385, { circuit: 0, laps: 3 }, [{}])
  const p = w.players[0]
  p.d = w.track.voyages[0].start - 34
  const layout = { ...hudLayout(1140, 680, 0, 0, { hudScale: 125 }), x: 46, y: 29 }
  const card = planRoute(w, p, 150, layout)
  const x = layout.x + layout.scale * (layout.W / 2 + card.x)
  const center = { x, y: layout.y + layout.scale * card.y + 15, r: 15 }
  assert.equal(nameRoom(center, 1200, 18, card), 0)
  assert.equal(center.x, x)
})

test('split warnings keep a compact rival badge beside the cue and leave room for names below it', () => {
  const w = createGame(8, { circuit: 0, racers: 12, laps: 3, format: 'heist' }, [{}, {}])
  const p = w.players[0]
  w.tick = 300
  p.d = 126
  const width = 720 * 422 / 390
  const layout = hudLayout(width, 390, 0, 0, { hudScale: 125 })
  const card = planRoute(w, p, 150, layout)
  assert.equal(card.height, 71)
  const cue = cueBounds({}, layout, 150, card.height, 123, 31)
  const r = 15
  for (const side of [-1, 1]) {
    const x = cue.center + side * cue.half
    const y = cue.bottom - r
    const plate = { x, y, r }
    assert.ok(nameRoom(plate, width, 18, card) > 72)
    const room = nameRoom(plate, width, 18, card, cue)
    assert.ok(room > 18 && room < 44)
    assert.ok((plate.x - cue.center) * side - 18 > cue.half)
  }
  const center = { x: cue.center, y: cue.bottom, r }
  assert.equal(nameRoom(center, width, 18, card, cue), 0)
  center.y += 2 * r + 3
  assert.equal(nameRoom(center, width, 18, card, cue), width / 2 - 2)
})

test('secondary cues follow compact flight meters and stacked fork signs through HUD scaling and insets', () => {
  const layout = { ...hudLayout(1140, 680, 0, 0, { hudScale: 125 }), x: 45, y: 16 }
  const box = {}
  for (const [seed, height] of [[385, 65], [2, 107]]) {
    const w = createGame(seed, { circuit: 0, laps: 3 }, [{}])
    const p = w.players[0]
    if (seed === 385) {
      const flight = w.track.voyages.find(v => v.kind === sky)
      p.d = (flight.start + flight.end) / 2
      p.route = sky
    } else p.d = 85
    const card = planRoute(w, p, 150, layout)
    assert.equal(card.height, height * card.scale)
    const cue = cueBounds(box, layout, 150, card.height, 130, 17)
    assert.equal(cue, box)
    assert.equal(cue.center, layout.x + layout.W / 2 * layout.scale)
    assert.equal(cue.bottom, layout.y + (150 + card.height + 17) * layout.scale)
    const center = { x: cue.center, y: cue.bottom, r: 15 }
    assert.equal(nameRoom(center, 1200, 18, card, cue), 0)
  }
})
