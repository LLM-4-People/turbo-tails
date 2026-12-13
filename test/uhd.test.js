import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createGame } from '../public/game.js'
import { definitions, nativeDefinition } from '../public/visual-options.js'
import { shadowEdge } from '../public/lighting.js'
import { profileKey } from '../public/profile-storage.js'
import { circuits, gridSize, hz, maxLaps, maxRacers, minRacers } from '../public/track.js'
import { prepareProfile } from '../scripts/browser-session.js'
import { countViews, measureFrames } from '../scripts/frame-meter.js'
import { observeSession } from './page-session.js'
import { uhdBrowser, uhdOptions } from './uhd-browser.js'

test('UHD defaults cover all circuits and explicit choices preserve order, repeats and zero seeds', () => {
  assert.equal(uhdOptions(['--setup']), undefined)
  assert.deepEqual(uhdOptions(['--4k']), {
    seed: 12345, racers: gridSize, ms: 6500, circuits: [...circuits.keys()],
  })
  assert.deepEqual(uhdOptions(['--4k', '--seed=0', '5', '--racers=12', '--ms=10500', '9', '5']), {
    seed: 0, racers: maxRacers, ms: 10500, circuits: [5, 9, 5],
  })
  const high = uhdOptions(['--4k', '--seed=4294967295', '--racers=4', '--ms=60000', '0'])
  assert.deepEqual(high, { seed: 0xffffffff, racers: minRacers, ms: 60000, circuits: [0] })
})

test('bad UHD flags and out-of-range circuit choices fail before any browser is needed', () => {
  assert.throws(() => uhdOptions(['--setup', '--4k']))
  for (const token of [
    '', ' ', '-1', '1.1', '1e0', '0x5', 'NaN', String(circuits.length), '--4k', '--bad',
    '--seed', '--seed=', '--seed=-1', '--seed=1e6', '--seed=4294967296', '--racers=3', '--racers=13',
    '--ms=999', '--ms=60001', '--ms=10500.0',
  ]) assert.throws(() => uhdOptions(['--4k', '0', token]), token)
  for (const flag of ['--seed=0', '--racers=6', '--ms=1000'])
    assert.throws(() => uhdOptions(['--4k', flag, '1', flag]), /Only one/)
})

test('only a seeded test page supplies a repeatable race seed, and profile setup never overwrites a save', async () => {
  const saved = new Map()
  const localStorage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) }
  for (const seed of [undefined, 0, 12345]) {
    const window = {}
    const page = {
      route: path => assert.equal(path, '**/main.js'),
      addInitScript(fn, input) {
        runInNewContext('(' + fn + ')(input)', { window, input, location: { protocol: 'http:' }, localStorage })
      },
    }
    await observeSession(page, seed)
    if (seed === undefined) assert.equal(window.testSeedSource, undefined)
    else assert.deepEqual([window.testSeedSource(), window.testSeedSource()], [seed, seed])
    await prepareProfile(page, { options: { racers: maxRacers } })
    await prepareProfile(page, { options: { racers: minRacers } })
    assert.deepEqual(JSON.parse(saved.get(profileKey)), { options: { racers: maxRacers } })
  }
})

// Keep menu and keyboard actions observable and exercise the real race-state
// reader against a simulated grid. Only the frame measurement is supplied.
function fixture(change, args = ['--ms=10500', '5', '9'], definition = nativeDefinition()) {
  const options = uhdOptions(['--4k', '--seed=5', '--racers=12', ...args])
  const rows = [], actions = [], viewCount = {}
  let circuit, power, laps, session, seats, launches
  const evaluate = (fn, arg) => runInNewContext('(' + fn + ')(arg)', { arg, game: () => session })
  const p = {
    keyboard: Object.fromEntries(['down', 'up', 'press'].map(key => [key, value => actions.push(key + value)])),
    close: () => actions.push('close'),
    evaluateHandle(fn) {
      assert.equal(fn, countViews)
      return viewCount
    },
    waitForFunction(fn, ticks) {
      assert.equal(ticks, hz)
      assert.equal(evaluate(fn, ticks), true)
    },
    evaluate(fn, args) {
      if (fn !== measureFrames) return evaluate(fn, args)
      assert.deepEqual(args, { seats, ms: options.ms, viewCount })
      const count = Math.round(hz * options.ms / 1000), frames = Math.round(59 * options.ms / 1000)
      const stats = { fps: 59, frames, shadowViews: { [shadowEdge]: frames * seats }, raf: { count } }
      session.world.tick += count
      for (const id of session.local) session.world.players[id].d += count
      change?.(rows.length, stats, session)
      return stats
    },
  }
  function go(page, action) {
    actions.push(action)
    if (action === 'quit') assert.ok(!['replay', 'home'].includes(session.screen))
    if (action === 'quick' || action === 'split') {
      seats = action === 'quick' ? 1 : 2
      launches = 0
    }
    if (action === 'launch') launches++
    if (action.startsWith('pick-') || action === 'browse-circuit')
      assert.equal(launches, seats === 2 ? 2 : 0, 'Race options only on the shared step')
    if (action === 'race') assert.equal(launches, seats === 2 ? 3 : 1, 'Commands precede every start')
    if (action.startsWith('pick-power-')) power = Number(action.split('-').at(-1))
    if (action.startsWith('pick-laps-')) laps = 1 + Number(action.split('-').at(-1))
    if (action.startsWith('pick-circuit-')) circuit = Number(action.split('-').at(-1))
  }
  function wait(page, screen) {
    if (screen === 'results') {
      assert.equal(session.screen, 'replay')
      session.screen = screen
      return
    }
    const local = Array.from({ length: seats }, (_, id) => id)
    const world = createGame(options.seed, { circuit, power, laps, racers: options.racers }, local.map(() => ({})))
    world.tick = hz
    session = { screen, local, world, settings: { definition } }
  }
  const run = () => uhdBrowser({ page: () => p, go, wait, errors: [] }, options, line => rows.push(JSON.parse(line)))
  return { run, rows, actions }
}

test('UHD launches both modes per circuit, reports actual settings and preserves frame callbacks', async () => {
  const { run, rows, actions } = fixture()
  await run()
  assert.deepEqual(rows.slice(0, -1).map(row => [row.actual.circuit, row.actual.seats]), [[5, 1], [5, 2], [9, 1], [9, 2]])
  for (const row of rows.slice(0, -1)) {
    assert.equal(row.kind, 'sample')
    assert.equal(row.mode, 'gate')
    assert.equal(row.edge, shadowEdge)
    assert.equal(row.passed, true)
    assert.equal(row.stats.raf.count, 630)
    assert.equal(row.actual.racers, maxRacers)
    assert.equal(row.actual.seed, 5)
    assert.equal(row.actual.power, 2)
    assert.equal(definitions[row.actual.definition].floor, 0)
    assert.ok(row.after.tick > row.actual.tick)
  }
  assert.equal(rows.at(-1).kind, 'summary')
  assert.equal(rows.at(-1).config.mode, 'gate')
  assert.equal(rows.at(-1).passed, true)
  assert.deepEqual(actions.slice(0, 10), ['quick', 'pick-power-2', 'browse-circuit', 'pick-circuit-5',
    'launch', 'race', 'downArrowUp', 'upArrowUp', 'pressEscape', 'quit'])
  assert.deepEqual(actions.slice(10, 19), ['multi', 'split', 'launch', 'launch', 'pick-power-2',
    'browse-circuit', 'pick-circuit-5', 'launch', 'race'])
  assert.equal(actions.at(-1), 'close')
})

test('an adaptive resolution profile fails even when every draw fits', async () => {
  const { run, rows } = fixture(undefined, ['5'], definitions.findIndex(mode => mode.floor > 0))
  await assert.rejects(run(), /2 of 2/)
  for (const row of rows.slice(0, 2)) assert.deepEqual(row.failures, ['Unexpected definition'])
})

test('a missed frame rate, a compact split seat or a meter error fail after the final race', async () => {
  const { run, rows, actions } = fixture((i, stats) => {
    if (i === 0) stats.fps = 58.99
    if (i === 1) stats.shadowViews[shadowEdge]--
    if (i === 2) throw Error('Unexpected surface size')
  })
  await assert.rejects(run(), /3 of 4 UHD samples failed/)
  assert.deepEqual(rows.map(row => row.passed), [false, false, false, true, false])
  assert.deepEqual(rows.at(-1).failures, rows.slice(0, 3).map(({ circuit, seats, passed, failures }) =>
    ({ circuit, seats, passed, failures })))
  assert.equal(rows[2].failures[0], 'Unexpected surface size')
  assert.equal(actions.filter(action => action === 'upArrowUp').length, 4)
  assert.equal(actions.filter(action => action === 'upw').length, 2)
  assert.equal(actions.at(-1), 'close')
})

test('only long samples extend the sprint, for both solo and split screen', async () => {
  for (const [ms, laps] of [[30000, 3], [30001, maxLaps], [60000, maxLaps]]) {
    const { run, rows } = fixture(undefined, ['--ms=' + ms, '0'])
    await run()
    assert.deepEqual(rows.slice(0, 2).map(row => row.actual.laps), [laps, laps])
    assert.equal(rows.at(-1).config.laps, laps)
  }
})

test('an early podium, replay or return home fails that sample and still runs the next race', async () => {
  const { run, rows, actions } = fixture((i, stats, session) => {
    if (i === 3) return
    session.world.done = true
    session.screen = ['results', 'replay', 'home'][i]
    if (i) throw Error('Race ended during sample')
  })
  await assert.rejects(run(), /3 of 4/)
  assert.deepEqual(rows.map(row => row.passed), [false, false, false, true, false])
  assert.equal(actions.filter(action => action === 'pressEscape').length, 1)
  assert.equal(actions.filter(action => action === 'quit').length, 3)
})

test('a fast display still requires real-time simulation and movement on both seats', async () => {
  const { run, rows } = fixture((i, stats, { world }) => {
    if (i === 0) world.tick = hz + 1
    if (i === 1) world.players[1].d -= stats.raf.count
  }, ['--ms=60000', '0'])
  await assert.rejects(run(), /2 of 2/)
  assert.deepEqual(rows[0].failures, ['Simulation stalled'])
  assert.deepEqual(rows[1].failures, ['Local kart did not advance'])
})

test('passing draw rates cannot hide a different grid, seed, course or stalled simulation', async () => {
  const { run, rows } = fixture((i, stats, { world, settings }) => {
    if (i === 0) {
      world.players.pop()
      settings.definition++
    }
    if (i === 1) world.seed++
    if (i === 2) world.track.circuit++
    if (i === 3) world.tick = hz
  })
  await assert.rejects(run(), /4 of 4/)
  assert.deepEqual(rows.at(-1).failures.flatMap(row => row.failures),
    ['Unexpected racers', 'Unexpected definition', 'Unexpected seed', 'Unexpected circuit', 'Simulation stalled'])
})
