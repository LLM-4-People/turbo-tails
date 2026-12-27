import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { botInput, planLine } from '../public/pilot.js'
import { contestTuning, gateAhead } from '../public/contest.js'
import { damageKart } from '../public/impact.js'
import { siteRole, siteX } from '../public/worlds.js'
import { hz } from '../public/chassis.js'
import { mirrorPilot } from './race-fixture.js'
import { routes } from '../public/catalog.js'
import { enterShortcut, shortcutStatus } from '../public/shortcut.js'
import { paint } from '../public/play-craft.js'
import { spaceLine } from '../public/play-space.js'

function practice(format, world, keepForks = false) {
  const circuit = world ? routes.findIndex(r => r.world === world) : 0
  const w = createGame(777, { format, circuit, racers: 4, level: 1, laps: 2 }, [{}])
  w.tick = 96
  w.nextBall = Infinity
  for (const key of ['objects','zones','schedule','weather','perils','voyages','tunnels','gaps']) w.track[key] = []
  if (!keepForks) w.track.forks = []
  w.track.bend.fill(0)
  const [r,p] = w.players
  Object.assign(p, { d: 140, v: 46, x: 0, style: 0, car: 0, skin: 0 })
  const pick = (range = 80) => planLine(w,p,{ wind: 0, range })
  const seat = () => botInput(w,p)
  return { w, p, r, c: w.contest, pick, seat }
}

for (const format of ['potato','heist']) {
  test(format + ' drivers seek or evade contact only when they spot the other kart', () => {
    const { w, p, r, c, pick } = practice(format)
    const seek = format === 'potato' ? p : r, escape = seek === p ? r : p
    c.carrier = seek.id
    Object.assign(r, { d: p.d + 7, x: .52, v: p.v })
    assert.ok(pick() > .4)
    assert.equal(pick(6), 0)
    r.route = 1
    assert.equal(pick(), 0)
    r.route = 0
    r.x = 0
    c.carrier = escape.id
    assert.ok(Math.abs(pick()) > .4)
    c.carrier = seek.id
    Object.assign(r, { d: p.d + 4, x: .18, v: p.v - 6 })
    const { advance, replay } = mirrorPilot(w,p)
    for (let i = 0; i < hz / 2; i++) advance()
    assert.ok(p.contact)
    assert.equal(c.carrier, escape.id)
    assert.deepEqual(c, replay.contest)
  })
}

test('the elimination clock starts a passing attempt with ordinary throttle', () => {
  const { w, p, r, c, pick, seat } = practice('elimination')
  Object.assign(r, { d: p.d + 7, x: 0, v: p.v })
  const steady = seat().gas
  assert.equal(pick(), 0)
  c.next = w.tick + hz
  assert.ok(Math.abs(pick()) > .4)
  assert.ok(seat().gas > steady && seat().gas <= 1)
  const { advance } = mirrorPilot(w,p)
  for (let i = 0; i < hz; i++) advance()
  assert.ok(c.out.some(Boolean))
})

test('a teammate is a draft partner and a reason to hold fire', () => {
  const { w, p, r, pick, seat } = practice('leapfrog')
  Object.assign(r, { d: p.d + 25, x: .57, v: p.v })
  assert.ok(pick() > .3)
  assert.equal(pick(20), 0)
  Object.assign(w.players[2], { d: p.d + 10, x: -.55, v: p.v })
  for (const item of [3,8,13]) {
    p.item = item
    r.route = 0
    assert.equal(seat().use, false)
    r.route = 1
    assert.equal(seat().use, true)
  }
  p.item = 0
  const steady = seat().gas
  p.d = gateAhead(w,p) - 18
  assert.ok(seat().gas > steady)
})

test('an echo invites a tow only until the charge is ready or spent', () => {
  const { p, c, pick, seat } = practice('echo')
  const steady = seat().gas
  const ghost = c.echoes[p.id] = { d: p.d + 12, x: .57, route: 0 }
  assert.ok(pick() > .3)
  assert.equal(pick(10), 0)
  ghost.route = 1
  assert.equal(pick(), 0)
  ghost.route = 0
  c.tow[p.id] = contestTuning.echoTicks
  assert.equal(pick(), 0)
  assert.ok(seat().gas > steady)
  c.tow[p.id] = -1
  assert.equal(pick(), 0)
  assert.equal(seat().gas, steady)
})

test('chaos pilots change formation and drift choices with the public rule', () => {
  const { w, p, r, c, pick, seat } = practice('chaos')
  Object.assign(r, { d: p.d + 7, x: 0, v: p.v })
  c.rule = 'pass'
  assert.ok(Math.abs(pick()) > .4)
  c.rule = 'draft'
  assert.equal(pick(), 0)
  c.rule = 'pulse'
  r.x = .52
  r.v = p.v - 4
  Object.assign(w.players[2], { d: p.d + 12, x: -.6, v: p.v })
  assert.ok(pick() > .4)
  c.earned[p.id] = w.tick
  assert.ok(pick() < .4)
  w.track.bend.fill(.62)
  assert.equal(seat().drift, false)
  for (const rule of ['spring','overcharge']) {
    c.rule = rule
    assert.equal(seat().drift, true)
  }
})

test('an approaching pendulum is visible at the same range as a shield decision', () => {
  const { w, p, pick, seat } = practice(undefined,'clock')
  const s = w.track.sites.find(site => site.kind === 'pendulum')
  p.d = s.d - 20
  p.item = 2
  while (w.tick < 8 * hz && (siteRole(w,s) !== 'danger' || Math.abs(siteX(w,s)) > .05)) w.tick++
  assert.ok(w.tick < 8 * hz)
  assert.equal(pick(19), 0)
  assert.ok(Math.abs(pick(22)) > .4)
  assert.equal(botInput(w,p,{ range: 19, wind: 0 }).use, false)
  assert.equal(seat().use, true)
  const { advance } = mirrorPilot(w,p)
  assert.equal(advance().use, true)
  assert.ok(p.shield)
  for (let i = 1; i < hz / 2; i++) advance()
  assert.equal(p.stun, 0)
})

test('a damaged driver values the repair on a distant boost pad', () => {
  const { w, p, pick } = practice('chaos')
  w.level = 0
  w.track.objects.push({ type: 'boost', x: .79, d: p.d + 20 })
  assert.equal(pick(), 0)
  damageKart(w,p,'left')
  assert.ok(pick() > .4)
  assert.equal(pick(19), 0)
})

test('pilots steer around a fresh paint stroke and return as it dries', () => {
  const { w, p, r, pick } = practice(undefined,'paint')
  w.track.sites = []
  Object.assign(r, { d: p.d + 21, x: 0, v: 35 })
  assert.equal(pick(), 0)
  paint.tick(w)
  assert.ok(Math.abs(pick()) > .15)
  w.tick += 5 * hz
  assert.equal(pick(), 0)
})

test('the last shortcut crossing diverts approaching pilots to the open road', () => {
  const { w, p, pick } = practice(undefined,'tiny',true)
  w.track.sites = []
  const f = w.track.forks.find(fork => !fork.kind)
  Object.assign(p, { d: f.start - 52, style: 1, item: 2, shield: 180 })
  assert.ok(pick() * f.side > 0)
  const { capacity } = shortcutStatus(w,f)
  for (let i = 0; i < capacity; i++) enterShortcut(w,w.players.at(-1 - i),f,.7*f.side)
  assert.ok(pick() * f.side < 0)
  w.tick += hz
  assert.ok(pick() * f.side < 0)
})

test('pilots hold the visible powered line through cores, rifts and magnetic fields', () => {
  for (const [world, kind] of [['orbit','core'], ['time','rift'], ['magnetic','coil']]) {
    const { w, p, pick } = practice(undefined,world)
    const section = w.track.sites.find(s => s.kind === kind)
    p.d = section.d + 2
    const target = spaceLine(w,p.d + 18)
    assert.ok(pick(24) * target > 0, world)
  }
})

test('human controls reproduce AI decisions through a live interaction in every new world', () => {
  const formats = ['leapfrog','echo','chaos','elimination','potato','heist']
  let index = 0
  for (const course of routes) {
    if (!course.world) continue
    const { w, p } = practice(formats[index++ % formats.length],course.world)
    const site = w.track.sites[0]
    p.d = site.d - 12
    p.x = siteX(w,site)
    const { advance, replay } = mirrorPilot(w,p)
    for (let i = 0; i < hz / 2; i++) advance()
    assert.ok(p.d >= site.d, course.world)
    assert.deepEqual(w.living, replay.living)
    assert.deepEqual(w.contest, replay.contest)
  }
})

test('the visible orbit entrance calls for speed and a grounded launch', () => {
  const { w, p } = practice(undefined,'orbit')
  const core = w.track.sites.find(site => site.kind === 'core')
  w.pace = 0
  Object.assign(p, { d: core.d - 38, v: 23, x: core.x, item: 11 })
  const input = range => botInput(w,p,{ range, wind: 0 })
  const hidden = input(37), visible = input(39)
  assert.ok(visible.gas > hidden.gas && visible.gas <= 1)
  assert.equal(hidden.use, true)
  assert.equal(visible.use, false)
  w.track.tunnels = [{ start: p.d + 12, end: p.d + 22 }]
  assert.deepEqual(input(40), hidden)
})
