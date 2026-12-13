import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { nativeDefinition } from '../public/visual-options.js'
import { shadowEdge } from '../public/lighting.js'
import { circuits, hz, maxLaps } from '../public/track.js'
import { countViews, measureFrames } from '../scripts/frame-meter.js'
import { benchmarkInteger } from '../scripts/runtime.js'
import { advanceToRaceSetup } from './page-session.js'

// Resolve the complete run before opening a listener or launching Chrome.
export function uhdOptions(args) {
  if (!args.includes('--4k')) return
  if (args[0] !== '--4k') throw Error('Expected --4k first')
  const number = { type: 'string', multiple: true }
  const { values, positionals } = parseArgs({
    args: args.slice(1), options: { seed: number, racers: number, ms: number }, allowPositionals: true,
  })
  function read(key, range) {
    if (values[key]?.length > 1) throw Error('Only one --' + key + ' is allowed')
    return benchmarkInteger(key, values[key]?.[0], range)
  }
  const selected = positionals.length ? positionals.map(id => benchmarkInteger('circuit', id)) : [...circuits.keys()]
  for (const id of selected) assert.ok(circuits[id], 'Missing circuit ' + id)
  return { seed: read('seed'), racers: read('racers'), ms: read('ms', [6500, 1000, 60000]), circuits: selected }
}

// Read the actual local grid, including bots added by the game. Keep names
// and the rest of the player profile out of the result.
function raceState() {
  const { world, local, settings, screen, paused } = game()
  const { seed, track, players, level, power, laps, tick, done } = world
  return {
    seed, circuit: track.circuit, tick, power, level, laps, definition: settings.definition,
    racers: players.length, seats: local.length, humans: players.filter(p => !p.bot).length,
    distances: local.map(id => players[id].d), active: screen === 'race' && !paused && !done,
  }
}

const mode = 'gate', power = 2, minFps = hz - 1

// Use the same page across the run. Every requested race gets its own
// result, even if an earlier one missed the target or lost resolution.
export async function uhdBrowser({ page, go, wait, errors }, options, log = console.log) {
  const { seed, racers, ms } = options
  // A one-minute sample can outlast a three-lap sprint. Changing laps also
  // moves weather and routes, so preserve the usual setup for shorter runs.
  const requestedLaps = ms > 30000 ? maxLaps : undefined
  const p = await page()
  const failed = []
  let samples = 0, baseline
  try {
    const viewCount = await p.evaluateHandle(countViews)
    for (const circuit of options.circuits) for (const seats of [1, 2]) {
      if (seats === 2) {
        await go(p, 'multi')
        await go(p, 'split')
        await advanceToRaceSetup(p, go)
      } else await go(p, 'quick')
      await go(p, 'pick-power-' + power)
      if (requestedLaps) await go(p, 'pick-laps-' + (requestedLaps - 1))
      await go(p, 'browse-circuit')
      await go(p, 'pick-circuit-' + circuit)
      await go(p, 'launch')
      await go(p, 'race')
      await wait(p, 'race')
      const failures = []
      const expected = { seed, circuit, racers, seats, power }
      const row = { kind: 'sample', mode, ...expected, name: circuits[circuit], edge: shadowEdge, ms, failures }
      const keys = seats === 2 ? ['ArrowUp', 'w'] : ['ArrowUp']
      for (const key of keys) await p.keyboard.down(key)
      try {
        await p.waitForFunction(ticks => game().world.tick >= ticks, hz)
        row.actual = await p.evaluate(raceState)
        const { level, laps } = row.actual
        baseline ??= { level, laps: requestedLaps ?? laps, definition: nativeDefinition() }
        row.stats = await p.evaluate(measureFrames, { seats, ms, viewCount })
        row.after = await p.evaluate(raceState)
        const criteria = { ...expected, ...baseline, humans: seats, active: true }
        for (const [key, value] of Object.entries(criteria))
          if (row.actual[key] !== value || row.after[key] !== value) failures.push('Unexpected ' + key)
        if (!(row.actual.tick >= hz)) failures.push('Incomplete warmup')
        // A high draw rate alone can hide a frozen simulation or a missing
        // throttle binding on one side of the split screen.
        if (!(row.after.tick - row.actual.tick >= Math.floor(minFps * ms / 1000))) failures.push('Simulation stalled')
        if (row.actual.distances.some((d, i) => !(row.after.distances[i] > d))) failures.push('Local kart did not advance')
        const { stats } = row
        if (stats.shadowViews[shadowEdge] !== stats.frames * seats) failures.push('Compact shading at UHD')
        if (!(stats.fps >= minFps)) failures.push('Below the 60 Hz target')
      } catch (error) {
        failures.push(String(error?.message ?? error).split('\n')[0])
      } finally {
        for (const key of keys) await p.keyboard.up(key)
      }
      const passed = !failures.length
      log(JSON.stringify({ ...row, passed }))
      if (!passed) failed.push({ circuit, seats, passed, failures })
      samples++
      // A failed measurement can already be in the replay or results.
      // Escape on the podium closes the dialog containing the quit button.
      const screen = row.after?.active ? 'race' : await p.evaluate(() => game().screen)
      if (screen === 'home') continue
      if (screen === 'race') await p.keyboard.press('Escape')
      if (screen === 'replay') await wait(p, 'results')
      await go(p, 'quit')
    }
  } finally {
    await p.close()
  }
  const passed = !failed.length && !errors.length
  const config = { ...options, ...baseline, mode, power, minFps, shadowEdge, warmupTicks: hz }
  log(JSON.stringify({ kind: 'summary', config, samples, passed, failures: failed, pageErrors: errors.length }))
  // The browser runner checks the shared page errors for all test modes.
  assert.ok(!failed.length, failed.length + ' of ' + samples + ' UHD samples failed')
}
