import assert from 'node:assert/strict'
import test from 'node:test'
import { express, scenic } from '../public/branches.js'
import { roadFork } from '../public/divide.js'
import { environment } from '../public/environment.js'
import { createGame, speedLimit, step } from '../public/game.js'
import { restore, snapshot } from '../public/protocol.js'
import { routeChoices } from '../public/route-map.js'
import { enterShortcut, shortcutClosedAt, shortcutStatus } from '../public/shortcut.js'
import { routeCard } from '../public/signs.js'
import { circuits, hz, nearby, powerScale, visibleObjects } from '../public/track.js'
import { mapContext } from './map-context.js'

function race(circuit = 12, options) {
  const w = createGame(4321, { circuit, laps: 3, power: 2, ...options }, [{}])
  w.tick = 500
  return w
}

function cross(w, f, x = f.side * .5) {
  const p = { x, lateral: 0, d: f.start }
  enterShortcut(w, p, f, x)
  return p.route
}

function spend(w, f, keep = 0) {
  const { remaining } = shortcutStatus(w, f)
  for (let i = keep; i < remaining; i++) assert.equal(cross(w, f), express)
  assert.equal(shortcutStatus(w, f).remaining, keep)
}

test('first bridges share wear across laps, leaving extra roads and classic races open', () => {
  let extra = 0
  for (const id of circuits.keys()) {
    const w = race(id)
    const { track } = w, [first] = track.forks
    if (!track.world) {
      assert.equal(shortcutStatus(w, first), null)
      assert.equal(cross(w, first), express)
      continue
    }
    assert.equal(shortcutStatus(w, track.voyages[0]), null)
    assert.equal(cross(w, first, -first.side * .5), scenic)
    const state = shortcutStatus(w, first)
    assert.equal(state.remaining, state.capacity)
    spend(w, first)
    w.tick = shortcutClosedAt(w)
    const seen = new Set()
    for (const f of track.forks) {
      const lap = Math.floor(f.start / track.length)
      if (seen.has(lap)) {
        assert.equal(shortcutStatus(w, f), null)
        assert.equal(cross(w, f), express)
        extra++
      } else {
        seen.add(lap)
        assert.ok(shortcutStatus(w, f).closed)
        assert.equal(cross(w, f), scenic)
      }
    }
    assert.equal(seen.size, w.laps)
  }
  assert.ok(extra)
})

test('the last crossing admits a human and CPU arriving on the same tick in either seat order', () => {
  for (const bot of [0, 1]) {
    const w = race(), [f] = w.track.forks
    spend(w, f, 1)
    for (let i = 0; i < 2; i++) Object.assign(w.players[i], {
      x: f.side * (.2 + .6 * i), d: f.start - .1, v: 34, bot: bot === i,
    })
    step(w, [{ gas: 1 }, { gas: 1 }])
    assert.ok(w.players.slice(0, 2).every(p => p.route === express))
    assert.equal(shortcutStatus(w, f).remaining, 0)
  }
})

test('closure survives a reconnect and resets on rewind or restart', () => {
  const w = race(), fresh = race(), client = race()
  const [f] = w.track.forks
  const untouched = snapshot(w)
  spend(w, f, 1)
  const last = snapshot(w)
  for (const p of w.players) {
    p.x = f.side * .6
    p.d = f.start
    enterShortcut(w, p, f, p.x)
    assert.equal(p.route, express)
  }
  const close = shortcutClosedAt(w)
  assert.ok(close > w.tick)
  assert.ok(shortcutStatus(w, f).closing)
  w.tick += 11
  const moving = snapshot(w)
  w.tick = close
  assert.equal(cross(w, f), scenic)
  assert.ok(w.players.every(p => p.route === express))
  for (const packet of [moving, snapshot(w), last, untouched]) {
    restore(client, JSON.parse(JSON.stringify(packet)))
    assert.deepEqual(snapshot(client), packet)
    assert.equal(shortcutClosedAt(client), packet === last || packet === untouched ? null : close)
  }
  assert.deepEqual(shortcutStatus(client, f), shortcutStatus(fresh, f))
})

test('a wrong-side kart at top speed is smoothly guided onto the open road, including mirrored races', () => {
  for (const direction of ['normal', 'mirror']) {
    const w = race(12, { direction }), [f] = w.track.forks, [p] = w.players
    spend(w, f)
    w.tick = shortcutClosedAt(w)
    Object.assign(p, { d: f.start - 38, v: speedLimit * powerScale[w.power], x: .93 * f.side, boost: hz })
    let x = p.x
    for (let i = 0; i < hz && !p.route; i++) {
      const before = p.d
      step(w, [{ gas: 1, steer: f.side }])
      const next = p.route ? (p.x - f.side) * .5 : p.x
      assert.ok(p.d > before && !p.rescue)
      assert.ok(Math.abs(next - x) < .14)
      x = next
    }
    assert.equal(p.route, scenic)
  }
})

test('a driver braking at the line can wait through the sweep and drive on without a reset', () => {
  const w = race(), [f] = w.track.forks, [p] = w.players
  spend(w, f)
  Object.assign(p, { d: f.start - 1, x: .8 * f.side, v: 0 })
  const end = shortcutClosedAt(w)
  while (w.tick < end) {
    const x = p.x
    step(w, [{ brake: true }])
    assert.ok(Math.abs(p.x - x) < .03)
    assert.equal(p.route, 0)
  }
  assert.ok(Math.abs(p.x) < .01)
  for (let i = 0; i < hz && !p.route; i++) step(w, [{ gas: 1 }])
  assert.equal(p.route, scenic)
  assert.ok(!p.rescue)
})

test('a closing shoulder clears just the sealed rewards and traps for all road users', () => {
  const w = race(), [p] = w.players, { track } = w
  const [first, next] = track.forks
  const boxes = f => [-1, 1].map(side => ({ x: side * f.side * .62, d: f.start - 17, type: 'box' }))
  const [safe, blocked] = boxes(first), [later, hidden] = boxes(next)
  const trap = { x: first.side * .82, d: first.start - 20, type: 'gum' }
  const beyond = { x: first.side * .8, d: first.start + 6, type: 'boost', route: express }
  track.objects = [safe, blocked, beyond, later, hidden]
  track.rings = []
  w.traps = [trap]
  p.d = first.start - 36
  function rows(camera) {
    const result = []
    const visit = o => result.push(o)
    if (camera) visibleObjects(w, p, visit, 56)
    else nearby(w, p.d, 56, visit)
    return result
  }
  assert.deepEqual(rows(true), [safe, blocked, beyond, trap])
  spend(w, first)
  w.tick = shortcutClosedAt(w)
  assert.deepEqual(rows(true), [safe, beyond])
  assert.deepEqual(rows(false), [safe, beyond])
  const all = []
  nearby(w, -1, w.end, o => all.push(o))
  assert.deepEqual(all, [safe, beyond, later])
})

test('the route board retires its express arrow as soon as the gate starts moving', () => {
  const w = race(), [f] = w.track.forks, [p] = w.players
  p.d = f.start - 20
  p.x = f.side * .5
  const labels = []
  const read = () => {
    labels.length = 0
    routeCard(mapContext(), w, p, 49, 720, 1280, false, {
      gradient() {}, ink: 'ink', label: (_, text) => labels.push(text),
    })
    return routeChoices(f).filter(choice => labels.includes(choice.distance)).map(choice => choice.short)
  }
  spend(w, f, 1)
  assert.equal(read().length, 2)
  spend(w, f)
  assert.deepEqual(read(), [false])
  w.tick = shortcutClosedAt(w)
  assert.deepEqual(read(), [false])
})

test('both cameras see a supported crossing until the rear of a stopped kart clears each hatch', () => {
  const w = race(), [f] = w.track.forks, [p, parked] = w.players
  const world = { at: (d, x, y) => [x, y, d], layout: environment(w.track, w.seed), sea: -5, sideLimit: 2, bankLimit: 10 }
  const faces = []
  const cells = Array(9).fill([0, 0, .09, .12])
  const draw = {
    atlas: { foliage: cells, wilds: cells, props: cells, places: cells, icons: {} },
    billboard() {},
    quad(a, b, c, d, color) {
      for (const point of [a, b, c, d]) assert.ok(point.every(Number.isFinite))
      if (color === 0x080d25) faces.push(a[2])
    },
  }
  const pits = driver => {
    faces.length = 0
    for (let i = 1; i <= 4; i++) roadFork(draw, world, w, driver, f.start + i * 3, f, w.tick)
    return faces.slice()
  }
  spend(w, f)
  w.tick = shortcutClosedAt(w) + hz
  Object.assign(parked, { d: f.start + 6, route: express })
  assert.deepEqual(pits(p), [])
  parked.d += 7
  assert.deepEqual(pits(p), [f.start + 3])
  parked.d += 35
  assert.equal(pits(parked).length, 4)
  assert.deepEqual(pits(p), pits(parked))
})
