import assert from 'node:assert/strict'
import test from 'node:test'
import { createGame, step } from '../public/game.js'
import { channel, express, roadHalfWidth, scenic } from '../public/branches.js'
import { advanceContest, contestTuning as tune, packMode, restoreMode } from '../public/contest.js'
import { enterShortcut, shortcutClosedAt, shortcutEdge, shortcutStatus, shortcutTaper } from '../public/shortcut.js'

function race(circuit = 12) {
  return createGame(7, { circuit, format:'echo', racers:4, power:2, level:2, laps:2,
    route:'fixed', direction:'normal' }, [{}])
}

test('a full-throttle echo takes the open road on the second lap after the bridge seals', () => {
  const w = race(), f = w.track.forks.find(f => f.start >= w.track.length)
  let count = 0
  for (let i = 0; i < 5000 && !w.done; i++) {
    step(w, [{ gas:1 }])
    const e = w.contest.echoes[0]
    if (!e || e.d < f.start || e.d >= f.end) continue
    assert.ok(shortcutStatus(w, f).closed)
    assert.equal(e.route, scenic)
    count++
  }
  assert.ok(count > 0)
})

// Record a known line at one metre per tick. Its next lap can place a
// junction over a straight, or send the old express line to a new deck.
function trace(circuit, recorded, index = 0) {
  const w = race(circuit), p = w.players[0]
  const { forks, length } = w.track
  const f = forks.filter(f => f.start >= length)[index]
  const start = f.start - shortcutTaper - 6
  w.tick = 0
  p.x = f.side * .65
  for (let d = start - tune.headStart; d <= f.end + shortcutTaper + 4; d++) {
    p.d = d - length
    p.route = d >= f.start && d < f.end ? recorded : 0
    w.tick++
    advanceContest(w)
  }
  let d = start
  const next = (offset = -3) => {
    p.d = d++ + offset
    w.tick++
    advanceContest(w)
    const e = w.contest.echoes[0]
    assert.equal(e.d, d - 1)
    return e
  }
  return { w, p, f, next }
}

function close(w) {
  const [first] = w.track.forks
  for (let i = shortcutStatus(w, first).remaining; i > 0; i--)
    enterShortcut(w, { x:first.side, lateral:0 }, first, first.side)
  assert.equal(shortcutStatus(w, first).remaining, 0)
}

test('a diverted trace follows the taper and merges without a lateral jump or a gate charge', () => {
  for (const [id, recorded] of [[12, express], [15, 0]]) {
    const { w, f, next } = trace(id, recorded)
    close(w)
    w.tick = shortcutClosedAt(w)
    const state = w.living.slice()
    let last, lane, route
    for (;;) {
      const e = next()
      let x = e.x
      if (e.d >= f.start && e.d < f.end) {
        assert.equal(e.route, scenic)
        const q = channel(f, e.d, e.route)
        x = q.center / roadHalfWidth + q.scale * e.x
      } else {
        assert.equal(e.route, 0)
        if (e.d < f.start) assert.ok(f.side * x <= shortcutEdge(1, f.start - e.d))
      }
      // Compare the physical centre across a seam. On the same road
      // allow the bridge itself to curve away beneath the driver.
      if (last !== undefined)
        assert.ok(Math.abs(route === e.route ? e.x - lane : x - last) < .1, 'jump at ' + e.d)
      last = x
      lane = e.x
      route = e.route
      if (e.d >= f.end + shortcutTaper) break
    }
    assert.deepEqual(w.living, state)
  }
})

test('a committed echo stays on express during closure and later bridges remain open', () => {
  for (const index of [0, 1]) {
    const { w, f, next } = trace(13, express, index)
    if (index) {
      close(w)
      w.tick = shortcutClosedAt(w)
    }
    const state = w.living.slice()
    let e
    do e = next()
    while (e.d < f.start)
    assert.equal(e.route, express)
    assert.deepEqual(w.living, state)
    if (!index) close(w)
    while ((e = next()).d < f.end) assert.equal(e.route, express)
    assert.ok(w.tick > shortcutClosedAt(w))
  }
})

test('only a same-road driver can draft and pass a redirected echo, once, on the authority', () => {
  for (const bot of [false, true]) {
    const { w, p, f, next } = trace(12, express)
    close(w)
    w.tick = shortcutClosedAt(w)
    while (next().d < f.start + shortcutTaper) {}
    Object.assign(p, { bot, v:30, route:express })
    for (let i = 0; i < tune.echoTicks; i++) next()
    assert.equal(w.contest.tow[0], 0)
    p.route = scenic
    for (let i = 0; i < tune.echoTicks; i++) next()
    assert.equal(w.contest.tow[0], tune.echoTicks)
    const remote = race()
    remote.tick = w.tick
    restoreMode(remote, packMode(w))
    assert.equal(remote.contest.echoes[0].route, scenic)
    remote.players[0].d = w.contest.echoes[0].d + 2
    remote.players[0].route = scenic
    advanceContest(remote)
    assert.equal(remote.players[0].boost, 0)
    next(1)
    assert.ok(p.boost > 0)
    p.boost = 0
    next(2)
    assert.equal(p.boost, 0)
  }
})

test('network extrapolation respects the closing edge without guessing a new route', () => {
  const w = race(), [f] = w.track.forks
  close(w)
  w.tick = shortcutClosedAt(w)
  for (const ahead of [shortcutTaper, shortcutTaper - 2]) {
    w.tick += 2
    w.contest.echoes[0] = { d:f.start - ahead, x:f.side * .9, route:0, altitude:0 }
    restoreMode(w, packMode(w))
  }
  w.tick += 10
  advanceContest(w)
  const e = w.contest.echoes[0]
  assert.equal(e.route, 0)
  assert.equal(e.d, f.start - shortcutTaper + 12)
  assert.equal(e.x * f.side, shortcutEdge(1, f.start - e.d))
})
