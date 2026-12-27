import assert from 'node:assert/strict'
import { test } from 'node:test'
import { express } from '../public/branches.js'
import { routes } from '../public/catalog.js'
import { hz } from '../public/chassis.js'
import * as words from '../public/dictionary.js'
import { createGame } from '../public/game.js'
import { tr, useLanguage } from '../public/i18n.js'
import { languages } from '../public/locale.js'
import { enterShortcut, shortcutStatus } from '../public/shortcut.js'
import { worldCue } from '../public/world-hints.js'
import { activateSite } from '../public/world-state.js'
import { siteRole, siteX, tickWorld } from '../public/worlds.js'

function race(world) {
  const circuit = routes.findIndex(route => route.world === world)
  const w = createGame(912, { circuit, racers: 4, laps: 2 }, [{}, {}])
  w.tick = 3 * hz
  for (const p of w.players) p.v = 50
  return w
}

function read(w, p = w.players[0], span, urgentOnly) {
  const box = {}
  const context = { globalAlpha: .7 }
  const y = 143
  const pens = {
    ink: 'ink', yellow: 'gold', ice: 'blue',
    label(c, text, x, top, size, hue, align, stroke, display, width) {
      assert.ok(!box.text, 'one decision per frame')
      assert.ok(c.globalAlpha > 0 && c.globalAlpha <= .7)
      assert.equal(x, 0)
      assert.ok(width <= (span ?? 280))
      assert.ok(Math.abs(top - y) + size < 46)
      box.text = text
      box.hue = hue
    },
    plate(c, x, top, width, height) {
      assert.ok(x >= -(span ?? 280) / 2)
      assert.ok(x + width + .23 * height <= (span ?? 280) / 2)
      assert.ok(top >= y - 54 && top + height <= y + 46)
    },
    stripe(c, x, top, width) {
      if (!box.track) box.track = width / 2
      else box.lane = (x + width / 2) / box.track
    },
    oval(c, hue, x) { box.kart = x / box.track },
  }
  const drawn = worldCue(context, w, p, y, span, pens, urgentOnly)
  assert.equal(context.globalAlpha, .7)
  assert.equal(drawn, Boolean(box.text))
  return box
}

test('all live sites on both laps have compact translated cues without changing the race', t => {
  globalThis.document = { documentElement: {} }
  t.after(() => { delete globalThis.document })
  for (const { world } of routes) {
    if (!world) continue
    const w = race(world)
    const before = w.living.slice()
    const p = w.players[0]
    for (const site of w.track.sites) {
      if (!siteRole(w, site)) continue
      p.d = site.d - 10
      const prompts = Object.keys(languages).map(code => {
        useLanguage(document, code)
        const { text } = read(w, p, 192)
        assert.ok(text?.length <= 24, world + ' ' + site.kind + ' ' + code)
        assert.doesNotMatch(text, /[{}]/)
        return text
      })
      assert.equal(new Set(prompts).size, prompts.length, site.kind)
    }
    assert.deepEqual(w.living, before)
  }
})

test('each seat sees its own line, while the moving actor and the lane marker agree', () => {
  const w = race('tiny')
  const jets = w.track.sites.find(site => site.kind === 'jets')
  const [a, b] = w.players
  b.d = jets.d - 12
  a.d = jets.d - 1.5 * a.v
  assert.equal(read(w, a, 210, true).text, undefined)
  a.d = b.d
  const first = read(w, a, 210, true)
  assert.equal(first.text, tr(words.worldJets))
  assert.ok(Math.abs(first.lane - siteX(w, jets)) < 1e-6)
  assert.ok(Math.abs(read(w, b, 172).kart - b.x) < 1e-6)
  assert.ok(Math.abs(first.kart - a.x) < 1e-6)
  w.tick += hz
  const second = read(w, b)
  assert.notEqual(second.lane, first.lane)
  assert.ok(Math.abs(second.lane - siteX(w, jets)) < 1e-6)
  w.perils = 'off'
  assert.notEqual(read(w, b).text, first.text)
})

test('a cat feint only marks a danger lane after the paw commits, then clears on cooldown', () => {
  const w = race('tiny')
  const p = w.players[0]
  const cat = w.track.sites.find(site => site.kind === 'cat')
  p.d = cat.d - .8 * p.v
  p.x = .41
  const lure = read(w)
  assert.equal(lure.text, tr(words.worldBait))
  assert.equal(lure.lane, undefined)
  assert.equal(read(w, p, 190, true).text, undefined)
  tickWorld(w)
  p.x = -.65
  const attack = read(w, p, 190, true)
  assert.equal(attack.text, tr(words.worldCat))
  assert.ok(Math.abs(attack.lane - .41) < 1e-6)
  assert.ok(Math.abs(attack.kart - p.x) < 1e-6)
  w.tick += 2 * hz
  assert.notEqual(read(w).text, attack.text)
})

test('a switch opened by a rival changes the instruction on this and later laps', () => {
  const w = race('tiny')
  const [a, b] = w.players
  const [domino, next] = w.track.sites.filter(site => site.kind === 'domino')
  a.d = domino.d - 12
  assert.equal(read(w).text, tr(words.worldDomino))
  activateSite(w, domino, b)
  w.tick += hz
  assert.equal(read(w).text, tr(words.worldDominoPath))
  a.d = next.d - 12
  assert.equal(read(w).text, tr(words.worldDominoPath))
})

test('the last crossing and closure interrupt race notices until the kart commits', () => {
  const w = race('clock')
  const fork = w.track.forks[0]
  const [a, b, c] = w.players
  const pendulum = w.track.sites.find(site => site.kind === 'pendulum')
  a.d = pendulum.d - 18
  assert.equal(read(w).text, tr(words.worldPendulum))
  assert.equal(read(w, a, 210, true).text, tr(words.worldPendulum))
  a.d = fork.start - 16
  const { capacity } = shortcutStatus(w, fork)
  assert.equal(read(w).text, tr(words.worldOpen, capacity))
  assert.equal(read(w, a, 210, true).text, undefined)
  enterShortcut(w, b, fork, fork.side)
  assert.equal(read(w).text, tr(words.worldLast))
  assert.equal(read(w, a, 210, true).text, tr(words.worldLast))
  enterShortcut(w, c, fork, fork.side)
  assert.equal(read(w, a, 210, true).text, tr(words.worldClosing))
  w.tick += 2 * hz
  assert.equal(read(w, a, 210, true).text, tr(words.worldClosed))
  a.d = fork.start + 1
  a.route = express
  assert.equal(read(w).text, undefined)
})

test('cues stay clear of the grid, distant sites, narrow overlays, rescues and retired drivers', () => {
  const w = race('tiny')
  const p = w.players[0]
  assert.equal(read(w).text, undefined)
  const first = w.track.sites[0]
  p.d = first.d - 1.5 * p.v
  assert.equal(read(w).text, tr(words.worldSpoon))
  assert.equal(read(w, p, 190, true).text, undefined)
  assert.equal(read(w, p, 105).text, undefined)
  assert.equal(read(w, { ...p, rescue: 30 }).text, undefined)
  assert.equal(read(w, { ...p, finish: 1 }).text, undefined)
  p.d = first.d
  assert.notEqual(read(w).text, tr(words.worldSpoon))
  assert.equal(read(race(undefined)).text, undefined)
})

test('routine jump prompts take less screen time on repeat laps and stay off side roads', () => {
  const w = race('tiny')
  const p = w.players[0]
  const [first, second] = w.track.sites.filter(site => site.kind === 'spoon')
  p.d = first.d - 1.7 * p.v
  assert.equal(read(w).text, tr(words.worldSpoon))
  p.d = second.d - 1.7 * p.v
  assert.notEqual(read(w).text, tr(words.worldSpoon))
  p.d = second.d - p.v
  assert.equal(read(w).text, tr(words.worldSpoon))
  p.route = express
  const merge = w.track.forks[0].end
  p.d = merge - p.v
  assert.equal(read(w).text, undefined)
  p.d = merge - 8
  const upcoming = read(w)
  assert.equal(upcoming.text, tr(words.worldOrange))
  assert.equal(upcoming.lane, undefined)
  p.d = merge
  p.route = 0
  assert.ok(Number.isFinite(read(w).lane))
})

test('ruins can open and rides can collapse while a rival approaches', () => {
  for (const [world, obstacle, trigger, before, after] of [
    ['time', 'ruins', 'rewind', words.worldRuins, words.worldRuinsPath],
    ['park', 'haunt', 'haunt', words.worldHauntPath, words.worldHaunt],
  ]) {
    const w = race(world)
    const [p, rival] = w.players
    const find = kind => w.track.sites.find(site => site.kind === kind)
    p.d = find(obstacle).d - 14
    const initial = read(w)
    assert.equal(initial.text, tr(before))
    activateSite(w, find(trigger), rival)
    w.tick += 3 * hz
    const changed = read(w)
    assert.equal(changed.text, tr(after))
    assert.notEqual(changed.hue, initial.hue)
  }
})
