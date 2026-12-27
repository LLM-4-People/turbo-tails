import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glacier } from '../public/branches.js'
import { createGame } from '../public/game.js'
import { hudLayout, nameRoom } from '../public/hud-layout.js'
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
