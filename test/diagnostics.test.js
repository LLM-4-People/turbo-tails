import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { raceDiagnostics } from '../public/diagnostics.js'
import { validReport } from '../public/race-report.js'
import { inputSession } from './input-session.js'
import { itemRoad } from './item-fixture.js'
import { gas } from './race-fixture.js'

function fixture(t, local = [0]) {
  const session = inputSession(t, { settings: { aids: [{ autoGas: false }] } })
  const { window, document, signal } = session
  const world = session.world = itemRoad()
  session.local = local
  session.audio = { audioState: () => 'running' }
  const touch = { status: 'off', visible: () => false }
  document.getElementById = id => id === 'world' ? { hidden: false } : null
  const data = new Map(), posts = []
  let now = 100
  Object.assign(window, {
    innerHeight: 885, innerWidth: 400,
    performance: { now: () => now },
    AbortController, setTimeout, clearTimeout,
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    },
    fetch: async (_, { body }) => {
      posts.push(JSON.parse(body))
      return { status: 204 }
    },
  })
  const diagnostics = raceDiagnostics(window, session, touch, false, signal)
  function draw(ms, focused = true, pad = false, stalled = false) {
    now += ms
    world.tick++
    diagnostics.draw(gas, pad, stalled, focused)
  }
  function last() {
    const report = diagnostics.journal.records.at(-1).turboTails
    assert.ok(validReport(report))
    return report
  }
  return { diagnostics, draw, last, posts, session, touch, world }
}

test('only active time and the first local seat enter one report for a shared race', t => {
  const { diagnostics, draw, last, posts, session, world } = fixture(t, [0, 1])
  const { begin, count, end, journal } = diagnostics
  count('hidden')
  session.window.dispatchEvent(new Event('error'))
  begin(false, {}, 91)
  draw(35)
  draw(16)
  count('hidden')
  draw(5000, false)
  draw(4500)
  draw(20, true, true)
  world.players[1].finish = world.tick
  end('finish')
  end('close')
  assert.equal(journal.records.length, 1)
  assert.equal(posts.length, 0)
  const report = last()
  assert.equal(report.outcome, 'timeout')
  assert.equal(report.mode, 'split')
  assert.equal(report.display, 'portrait')
  assert.equal(report.input, 'pad')
  assert.equal(report.renderer, 'webgl')
  assert.equal(report.cup, 1)
  assert.equal(report.hidden, 1)
  assert.equal(report.scriptErrors, 0)
  assert.equal(report.loadMs, 44)
  assert.equal(report.frames, 2)
  assert.equal(report.worstMs, 20)
})

test('interrupted online attempts count each hold once, including the final disconnect', t => {
  const { diagnostics, draw, last, posts, world } = fixture(t, [1])
  const { begin, confirm, count, end, journal, network } = diagnostics
  assert.ok(journal.setMode(2))
  world.players[1].car = 2
  begin(true, null, 100)
  draw(0)
  count('socketDrops')
  network(true)
  network(true)
  draw(3100)
  count('reconnects')
  confirm(world, true)
  draw(16)
  network(true)
  draw(280, true, false, true)
  end('disconnect')
  end('left')
  const report = last()
  assert.deepEqual(posts, [report])
  assert.equal(report.outcome, 'disconnect')
  assert.equal(report.mode, 'online')
  assert.equal(report.car, 2)
  assert.equal(report.socketDrops, 1)
  assert.equal(report.networkStalls, 2)
  assert.equal(report.reconnects, 1)
  assert.equal(report.networkWaitMs, 3380)
  assert.equal(report.frames, 1)
  assert.equal(report.worstMs, 16)
})

test('stale motion, graphics, audio and runtime faults are counters without payloads', t => {
  const { diagnostics, draw, last, session, touch } = fixture(t)
  const { document, window, abort } = session
  const { begin, end } = diagnostics
  document.getElementById = () => null
  session.audio.samplesMissing = true
  touch.automatic = true
  begin(false, null, 100)
  for (const status of ['stale', 'stale', 'active', 'stale', 'active']) {
    touch.status = status
    draw(16)
  }
  document.dispatchEvent(new Event('webglcontextlost'))
  for (const type of ['error', 'unhandledrejection'])
    window.dispatchEvent(Object.assign(new Event(type), { message: 'private details' }))
  end('close')
  const report = last()
  assert.equal(report.outcome, 'error')
  assert.equal(report.tiltDrops, 2)
  assert.equal(report.autoGas, 1)
  assert.equal(report.input, 'tilt')
  assert.equal(report.renderer, 'canvas')
  for (const key of ['contextLosses', 'audioErrors', 'scriptErrors', 'promiseErrors']) assert.equal(report[key], 1)
  assert.doesNotMatch(JSON.stringify(report), /private details/)
  abort()
  assert.equal(getEventListeners(window, 'error').length, 0)
  assert.equal(getEventListeners(document, 'webglcontextlost').length, 0)
})

test('changing consent or clearing does not revive a previous attempt or upload local history', t => {
  const { diagnostics, last, posts, world } = fixture(t)
  const { begin, end, journal } = diagnostics
  begin(false, null, 0)
  journal.setMode(2)
  end('restart')
  assert.equal(last().outcome, 'restart')
  begin(false, null, 0)
  journal.setMode(1)
  journal.setMode(2)
  end('left')
  assert.equal(journal.records.length, 2)
  begin(false, null, 0)
  journal.setMode(0)
  journal.setMode(2)
  end('close')
  assert.equal(journal.records.length, 2)
  begin(false, null, 0)
  journal.clear()
  end('close')
  assert.equal(journal.records.length, 0)
  assert.equal(posts.length, 0)
  world.lesson = {}
  begin(false, null, 0)
  end('finish')
  assert.equal(last().outcome, 'finish')
  assert.equal(last().mode, 'tutorial')
  assert.deepEqual(posts, [last()])
})
