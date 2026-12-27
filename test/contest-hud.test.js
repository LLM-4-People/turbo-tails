import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../public/dictionary.js'
import { tr, useLanguage } from '../public/i18n.js'
import { contestCue, gateScore, highlighted, objective, raceDistance, spectatorPanel } from '../public/contest-hud.js'
import { contestTuning, passCargo, startContest } from '../public/contest.js'
import { standings } from '../public/game.js'
import { impactTokens, mutationNotice, repairNotice } from '../public/impact-hud.js'
import { createHudLayout } from '../public/hud-layout.js'
import { radar } from '../public/minimap.js'
import { spectatorFeeds, spectatorMix, spectatorViews, watching } from '../public/spectate.js'
import { pointsLabel } from '../public/rooms.js'
import { hz, makeTrack } from '../public/track.js'

function field(format, count = 4) {
  const players = Array.from({ length: count }, (_, id) => ({ id, d: 200 - 10 * id, finish: 0, route: 0 }))
  const w = { players, seed: 335, format, tick: 90, laps: 3, track: { length: 1200 }, end: 3600 }
  if (format) startContest(w)
  return w
}
const read = (w, id) => contestCue(w, w.players[id], standings(w))

test('classic stays clear, timed objectives follow the carrier in both seats', () => {
  assert.equal(read(field(), 0), undefined)
  const w = field('potato')
  const game = w.contest
  game.carrier = 1
  w.tick = game.next - hz - 1
  const holder = read(w, 1)
  const rival = read(w, 0)
  assert.equal(holder.title, tr(words.hudPotatoPass))
  assert.equal(rival.title, tr(words.hudPotatoDodge))
  assert.equal(holder.value, tr(words.seconds, 2))
  assert.equal(holder.progress, (hz + 1) / contestTuning.potatoTicks)
  assert.equal(rival.target, w.players[1])
  passCargo(w, w.players[0], w.players[1])
  w.tick++
  assert.equal(read(w, 0).value, tr(words.seconds, 1))
  assert.equal(read(w, 0).beat, 1)
  const { c, pens, lines } = drawing()
  const strips = []
  pens.stripe = (...args) => strips.push(args)
  objective(c, read(w, 0), 480, pens)
  assert.ok(lines.includes(tr(words.seconds, 1)))
  assert.equal(strips.length, 2)
  assert.equal(read(w, 0).alert, true)
  assert.equal(read(w, 1).alert, false)
  assert.ok(highlighted(game, rival, 0))
  assert.ok(!highlighted(game, holder, 1))
})

test('retirement moves the danger marker, keeps other pins stable and preserves the retired seat', () => {
  const w = field('elimination')
  w.track = makeTrack(w.seed, 0, w.laps)
  const [a, b, c, d] = w.players
  b.d = 35
  assert.equal(read(w, a.id).target, b)
  assert.equal(read(w, b.id).title, tr(words.hudPassOne))
  const previous = radar(w, a).pins[c.id]
  b.finish = w.contest.out[b.id] = w.tick = w.contest.next
  const survivor = read(w, a.id)
  assert.equal(survivor.target, d)
  assert.equal(survivor.count, 3)
  assert.equal(survivor.title, tr(words.hudCut))
  const retired = read(w, b.id)
  assert.equal(retired.out, true)
  assert.equal(retired.rank, retired.count)
  const { pins } = radar(w, a)
  assert.deepEqual(pins.map(pin => pin.id), [0, 2, 3])
  assert.equal(pins[1], previous)
  const { plan, here } = radar(w, b)
  assert.deepEqual([here.x, here.y], plan.point(b.d, b.route))
})

test('a lone finisher sees a drive to the line without a stale timer, threat or steal target', () => {
  for (const format of ['potato','elimination','heist']) {
    const w = field(format)
    w.contest.carrier = 1
    const prior = read(w,0)
    assert.ok(prior.target)
    for (const rival of w.players.slice(1)) rival.finish = w.tick
    w.contest.carrier = -1
    w.contest.next = 0
    const final = read(w,0)
    assert.equal(final.title,tr(words.hudToLine))
    assert.equal(final.progress,undefined)
    assert.equal(final.alert,false)
    assert.equal(final.gate,undefined)
    assert.ok(!final.target)
    if (format !== 'heist') assert.equal(final.value,'')
    else {
      w.contest.carrier = 0
      const holder = read(w,0)
      assert.equal(holder.title,tr(words.hudBank))
      assert.ok(holder.gate)
    }
  }
})

test('heist scores use standings, leapfrog teams share the last kart’s gate even on an odd grid', () => {
  const solo = field('heist')
  solo.contest.carrier = 2
  solo.contest.score[1] = 4
  solo.contest.score[2] = 1
  const bank = read(solo, 2)
  assert.equal(bank.title, tr(words.hudHold))
  assert.equal(bank.value, pointsLabel(1))
  assert.equal(bank.leader, pointsLabel(4))
  assert.equal(read(solo, 3).title, tr(words.hudSteal))

  const w = field('leapfrog', 5)
  w.contest.score.splice(2, 3, 2, 2, 2)
  w.players[2].d = 318
  w.players[4].d = 125
  const lead = read(w, 2)
  const other = read(w, 0)
  assert.equal(lead.count, 2)
  assert.equal(lead.rank, 1)
  assert.equal(other.rank, 2)
  assert.equal(lead.title, tr(words.hudTeam, 2))
  assert.equal(lead.gate, raceDistance(175))
  assert.equal(read(w, 4).gate, lead.gate)
  assert.equal(other.leader, lead.value)
  for (const p of w.players) {
    assert.equal(highlighted(w.contest, lead, p.id), p.id >= 2)
    assert.equal(highlighted(w.contest, other, p.id), p.id < 2)
  }
})

test('echo gap uses lap distance and the local driver’s record', () => {
  const w = field('echo')
  assert.equal(read(w, 0).title, tr(words.hudRecordLap))
  const p = w.players[0]
  p.d += w.track.length
  const echo = w.contest.echoes[p.id] = { d: p.d + 7, x: 0, route: 0 }
  assert.equal(read(w, 0).value, '−' + raceDistance(7))
  assert.equal(read(w, 1).echo, null)
  echo.d -= 10
  assert.equal(read(w, 0).value, '+' + raceDistance(3))
  w.contest.tow[p.id] = contestTuning.echoTicks
  assert.equal(read(w, 0).progress, 1)
  w.contest.tow[p.id] = -1
  assert.equal(read(w, 0).title, tr(words.hudEchoCaught))
  w.contest.echoes[p.id] = null
  assert.equal(read(w, 0).title, tr(words.hudEchoCaught))
  w.contest.tow[p.id] = 0
  assert.equal(read(w, 0).title, tr(words.hudEchoRacing))
})

// Exercise the same vector and text calls used on the race canvas. Keep
// translations and numeric values visible to assertions in every language.
function drawing() {
  const lines = []
  const noop = () => {}
  const pens = {
    label: (_, text) => lines.push(String(text)), stripe: noop, plate: noop, oval: noop,
    mark: noop, portrait: noop, driverBadge: noop,
  }
  const Path2D = class { constructor(d) { assert.match(d, /^M.*Z$/) } }
  const c = { save: noop, restore: noop, translate: noop, fill: noop, canvas: { ownerDocument: { defaultView: { Path2D } } } }
  return { lines, pens, c }
}

test('a lone Heist leader sees the score instead of a chase arrow to a finished rival', () => {
  const w = field('heist')
  w.contest.score.splice(0,4,3,1,0,0)
  w.contest.carrier = -1
  w.players[0].d = w.end - 70
  for (const p of w.players.slice(1)) Object.assign(p,{ d:w.end, finish:w.tick })
  const { c, pens, lines } = drawing()
  const cue = read(w,0)
  assert.equal(cue.rank,1)
  assert.equal(gateScore(c,cue,57,300,pens),true)
  assert.deepEqual(lines,['#1',pointsLabel(3)])
  assert.equal(gateScore(c,read(field('potato'),0),57,300,pens),false)
})

test('objective art, chaos perks, mutations and both repairs render in all languages', (t) => {
  const original = globalThis.document
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document })
  globalThis.document = { documentElement: {} }
  for (const code of ['en', 'es', 'fr']) {
    useLanguage(globalThis.document, code)
    const { lines, pens, c } = drawing()
    for (const mode of ['elimination', 'heist', 'potato', 'leapfrog', 'echo', 'chaos']) {
      const cue = read(field(mode), 0)
      objective(c, cue, 480, pens)
      assert.ok(lines.includes(cue.title))
      if (cue.gate) {
        gateScore(c, cue, 57, 300, pens)
        assert.ok(lines.includes(cue.gate))
      }
    }
    const w = field('chaos')
    const titles = new Set()
    for (const rule of ['pass', 'draft', 'spring', 'pulse', 'overcharge']) {
      w.contest.rule = rule
      titles.add(read(w, 1).title)
    }
    assert.equal(titles.size, 5)
    for (const kind of ['giant', 'tiny', 'magnetic', 'weightless', 'amphibious']) {
      const form = { kind, seconds: 3, warning: true }
      mutationNotice(c, form, 100, 158, pens)
      impactTokens(c, form, 'panel', 410, pens)
      form.warning = false
      impactTokens(c, form, null, 410, pens)
    }
    for (const part of ['panel', 'left']) {
      repairNotice(c, part, 100, 158, pens)
      const compact = lines.slice(-2).join(' · ')
      repairNotice(c, part, 100, undefined, pens)
      assert.equal(compact, lines.at(-1))
    }
    for (const text of lines) assert.doesNotMatch(text, /undefined|NaN|\{\d+\}/)
  }
})


test('spectator cameras switch only for confirmed knockouts and hold their subjects through overtakes', () => {
  const local = [2]
  const w = field('elimination', 6)
  const owner = w.players[2]
  w.tick = w.contest.next
  w.contest.out[2] = w.tick
  assert.equal(watching(w, 2), false)
  assert.equal(spectatorFeeds(w, local), local)
  owner.finish = w.tick
  assert.equal(watching(w, 2), true)
  assert.deepEqual(spectatorMix(w, local), [2])
  w.tick += hz
  w.players[0].finish = 1
  assert.deepEqual(spectatorFeeds(w, local), [1])
  w.players[3].d += 100
  const snapshot = structuredClone(w)
  assert.deepEqual(spectatorMix(w, local), [1])
  assert.deepEqual(spectatorFeeds({ ...w, players: snapshot.players }, local), [1])
  assert.deepEqual(w, snapshot)
  w.players[1].finish = w.tick
  assert.deepEqual(spectatorMix(w, local), [3])
  w.done = true
  assert.equal(spectatorFeeds(w, local), local)
  assert.deepEqual(local, [2])
  assert.equal(spectatorMix(field(), local), local)
})

test('eliminated seats share the surviving local player’s audio and then watch separate active racers', () => {
  for (const id of [0, 1]) {
    const local = [0, 1]
    const w = field('elimination', 6)
    const other = 1 - id
    w.players[id].finish = w.contest.out[id] = w.tick
    w.tick += hz
    assert.deepEqual(spectatorFeeds(w, local), [other, other])
    assert.deepEqual(spectatorMix(w, local), [other])
    assert.deepEqual(local, [0, 1])
    w.players[other].finish = w.contest.out[other] = w.tick
    w.tick += hz
    assert.deepEqual(spectatorFeeds(w, local), [2, 3])
    assert.deepEqual(spectatorMix(w, local), [2, 3])
    w.players[2].finish = w.contest.out[2] = w.tick
    assert.deepEqual(spectatorFeeds(w, local), [4, 3])
    w.players[3].finish = w.contest.out[3] = w.tick
    w.players[4].finish = w.tick
    assert.deepEqual(spectatorFeeds(w, local), [5, 5])
    assert.deepEqual(spectatorMix(w, local), [5])
  }
})

test('the broadcast shows the watched racer and actual accelerated pace without a driving instruction', () => {
  const w = field('elimination')
  const [viewer, racer] = w.players
  racer.name = 'Rio'
  for (const p of w.players) p.bot = p !== viewer
  viewer.finish = w.contest.out[0] = w.tick
  w.tick += contestTuning.spectatorDelay + contestTuning.spectatorRamp
  const { lines, c, pens } = drawing()
  const layout = { edge: 400, W: 600, bottom: 414 }
  const draw = () => spectatorPanel(c, w, racer, viewer, [0], layout, read(w, racer.id), 1, pens)
  draw()
  assert.ok(lines.includes(tr(words.hudEliminated)))
  assert.ok(lines.includes(tr(words.hudWatching, racer.name)))
  assert.ok(!lines.includes(tr(words.hudPassOne)))
  const speed = contestTuning.spectatorMax + '×'
  assert.ok(lines.includes(speed))
  lines.length = 0
  w.contest.recovering = 1
  draw()
  assert.ok(!lines.includes(speed))
})

test('a mobile spectator keeps the camera button clear and releases space for hidden pedals', () => {
  const panel = { hidden: false, getBoundingClientRect: () => ({ top: 730 }) }
  const button = left => ({ hidden: false, getBoundingClientRect: () => ({ left, bottom: 56, width: 44 }) })
  const camera = button(282), pause = button(334)
  const window = {
    innerWidth: 390, innerHeight: 844,
    getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
    document: {
      getElementById: () => panel,
      querySelector: selector => selector.includes('camera') ? camera : pause,
    },
  }
  const layout = createHudLayout(window)
  const view = touch => layout(390 * 720 / 844, 0, touch, {})
  const racing = view(true)
  panel.hidden = true
  const watching = view(true)
  assert.equal(watching.edge, racing.edge)
  assert.ok(watching.bottom > racing.bottom)
  camera.hidden = true
  assert.ok(view(true).edge > watching.edge)
  camera.hidden = false
  assert.equal(view(true).edge, watching.edge)
  assert.ok(view(false).edge > watching.edge)
})


test('a shared target widens only a neutral spectator lens and never overrides either camera', () => {
  const local = [0, 1]
  const custom = { index: 1, x: 0.3 }
  for (const target of local) {
    const cameras = spectatorViews(local, target, () => undefined)
    assert.equal(cameras[target], undefined)
    assert.equal(cameras[1 - target].mix[0], words.gameCameraWide)
    for (const control of local) {
      const manual = spectatorViews(local, target, i => i === control ? custom : undefined)
      assert.equal(manual[control], custom)
      assert.equal(manual[1 - control], undefined)
    }
  }
})
