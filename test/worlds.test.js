import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes } from '../public/catalog.js'
import { createGame } from '../public/game.js'
import { maxLaps, maxRacers } from '../public/track.js'
import {
  activateSite, bridgeBase, damageBase, firstSite, nearSite, siteCount, siteOwner, siteState, siteValue, worldBase,
} from '../public/world-state.js'
import { crossWorld, packLiving, restoreLiving, siteRole, siteX, visibleWorldTargets } from '../public/worlds.js'

function race(name) {
  const circuit = routes.findIndex(route => route.world === name)
  const w = createGame(709, { circuit, laps: 2, racers: maxRacers }, [{}])
  w.tick = 71
  return w
}

test('every seeded interaction has a clear approach and appears on the mirrored driving line', () => {
  for (const [circuit, route] of routes.entries()) {
    if (!route.world) continue
    // On Tiny Trouble this seed squeezes a long domino run against
    // a wave on lap three. Both ends must stay outside the surge.
    const make = direction => createGame(4250658474, { circuit, direction, laps: maxLaps, power: 1 }, [])
    const a = make('normal'), b = make('mirror')
    a.tick = b.tick = 319
    const t = a.track
    assert.equal(t.sites.length, maxLaps * t.siteCount)
    assert.ok(Object.isFrozen(t.sites))
    const reserved = [...t.forks, ...t.voyages, ...t.tunnels, ...t.gaps, ...t.perils].filter(Boolean)
    const rows = [...t.objects, ...t.rings]
    for (const [i, s] of t.sites.entries()) {
      const twin = b.track.sites[i]
      assert.ok(Object.isFrozen(s))
      assert.equal(s.id, i)
      assert.equal(s.lap, Math.floor(s.d / t.length))
      assert.equal(s.kind, t.sites[s.slot].kind)
      assert.equal(firstSite(t.sites, s.d), i)
      assert.equal(nearSite(t, s.d + 1), s)
      assert.equal(twin.d, s.d)
      assert.equal(twin.side, -s.side)
      assert.equal(siteRole(b, twin), siteRole(a, s))
      assert.ok(Math.abs(siteX(a, s) + siteX(b, twin)) < 1e-8, s.kind)
      assert.ok(s.radius > 0 && s.span > 0)
      const length = s.run ? Math.min(s.run, s.clear) : s.span
      if (s.run) assert.ok(length >= Math.min(75, s.run))
      assert.ok(reserved.every(f => s.d + length < f.start || s.d - s.span > f.end), s.kind)
      assert.ok(rows.every(o => Math.abs(o.d - s.d) >= 9), s.kind)
      assert.ok(t.rings.every(o => s.d <= o.d - 24 || s.d >= o.d + 54), s.kind)
      assert.ok(t.rings.every(o => s.d + length < o.d || s.d - s.span >= o.d + 36), s.kind)
      if (s.follow) {
        const previous = t.sites[i - 1]
        assert.ok(s.d - previous.d <= previous.clear)
        assert.ok(Math.abs(s.d - previous.d - s.follow) <= 12)
      }
    }
  }
})

test('a switch remembers its owner on the next lap without overwriting repairs, shortcuts or paint', () => {
  const w = race('paint')
  const { sites, siteCount: stride } = w.track
  const first = sites[0], next = sites[stride]
  const p = w.players.at(-1)
  assert.ok(w.living.length > worldBase(w) && w.living.length <= 1024)
  assert.equal(packLiving(w), undefined)
  assert.equal(siteOwner(w, first), -1)
  const slots = [damageBase(w, p) + 1, bridgeBase(w), bridgeBase(w) + 1, worldBase(w)]
  slots.forEach((slot, i) => { w.living[slot] = 100 + i })
  activateSite(w, first, p, 118)
  assert.equal(siteState(w, next), w.tick)
  assert.equal(siteValue(w, next), 118)
  assert.equal(siteOwner(w, next), p.id)
  const previous = packLiving(w)
  w.players.length = 2
  w.tick++
  activateSite(w, next, w.players[0])
  assert.equal(siteCount(w, first), 2)
  assert.equal(siteCount(w, sites[1]), 0)
  assert.throws(() => restoreLiving(w, previous.slice(1)), RangeError)
  restoreLiving(w, previous)
  assert.equal(siteCount(w, next), 1)
  assert.deepEqual(slots.map(i => w.living[i]), [100, 101, 102, 103])
  restoreLiving(w)
  assert.equal(packLiving(w), undefined)
  assert.ok(previous.some(Boolean))
})

test('a fast kart crosses a moving target only once, at the swept lane rather than either endpoint', () => {
  const w = race('park')
  const p = w.players[0], s = w.track.sites[0]
  const target = siteX(w, s), offset = s.radius * 1.2
  const move = { p, previousX: target - offset }
  const signals = []
  const cross = from => crossWorld(w, move, from, (world, racer, cue) => signals.push(cue))
  p.d = s.d + 1
  p.x = target + offset
  p.route = 1
  cross(s.d - 1)
  p.route = 0
  cross(s.d)
  cross(s.d - .01)
  assert.deepEqual(signals, [])
  cross(s.d - 1)
  assert.deepEqual(signals, ['turbo'])
  assert.equal(siteCount(w, s), 1)
})

test('pilots can target visible moving hazards only in range on open road with perils enabled', () => {
  const w = race('tiny')
  const p = w.players[0], s = w.track.sites.find(site => site.kind === 'jets')
  const targets = []
  const scan = range => visibleWorldTargets(w, p, range, o => targets.push(o))
  p.d = s.d - 10
  scan(9)
  p.route = 1
  scan(11)
  p.route = 0
  w.perils = 'off'
  scan(11)
  w.perils = 'on'
  const tunnels = w.track.tunnels
  w.track.tunnels = [{ start: p.d + 2, end: s.d - 1 }]
  scan(11)
  assert.deepEqual(targets, [])
  w.track.tunnels = tunnels
  scan(10)
  assert.deepEqual(targets, [{
    type: 'site', kind: s.kind, d: s.d, x: siteX(w, s), radius: s.radius, route: 0, role: 'danger',
  }])
})
