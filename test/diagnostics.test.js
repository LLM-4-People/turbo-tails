import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { raceDiagnostics } from '../public/diagnostics.js'
import { startContest } from '../public/contest.js'
import { predictRace } from '../public/prediction.js'
import { snapshot } from '../public/protocol.js'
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
  document.hasFocus = () => true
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
  function mark(ms) {
    now += ms
    return diagnostics.mark()
  }
  function draw(ms, focused = true, pad = false, stalled = false, ...timing) {
    now += ms
    world.tick++
    diagnostics.draw(gas, pad, stalled, focused, ...timing)
  }
  function last() {
    const report = diagnostics.journal.records.at(-1).turboTails
    assert.ok(validReport(report))
    return report
  }
  return { diagnostics, draw, last, mark, posts, session, touch, world }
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

test('a retired driver and a sole survivor end normally while a straggler can still time out', t => {
  const { diagnostics, last, world } = fixture(t)
  world.format = 'elimination'
  for (const state of ['retired', 'survivor', 'straggler']) {
    startContest(world)
    diagnostics.begin(false, null)
    world.tick = 500
    world.done = true
    for (const p of world.players) {
      const retired = state === 'retired' ? !p.id : p.id > 0
      p.finish = world.contest.out[p.id] = retired ? world.tick - p.id : 0
    }
    if (state === 'straggler') world.contest.out[1] = 0
    diagnostics.end('finish')
    const report = last()
    assert.equal(report.outcome, state === 'straggler' ? 'timeout' : 'finish')
    assert.equal(report.finishMs, 0)
    assert.ok(report.progress < 100)
  }
})

test('interrupted online attempts count each hold once, including the final disconnect', t => {
  const { diagnostics, draw, last, mark, posts, world } = fixture(t, [1])
  const { begin, confirm, count, end, journal, network } = diagnostics
  assert.ok(journal.setMode(2))
  world.players[1].car = 2
  begin(true, null, 100)
  draw(0)
  count('socketDrops')
  network(true)
  network(true)
  mark(3100)
  count('reconnects')
  confirm(world, true, mark(0))
  draw(0)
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

test('interrupted departures never report the time spent away as startup work', t => {
  for (const when of ['request', 'loading', 'before paint', 'focus', 'stalled', 'active']) {
    const { diagnostics, draw, last, mark, session, world } = fixture(t)
    const { begin, confirm, end, interrupt, request } = diagnostics
    session.document.hidden = when === 'request'
    request()
    session.document.hidden = false
    mark(8)
    if (when === 'loading') interrupt()
    begin(true, null)
    if (when === 'before paint') interrupt()
    mark(59992)
    draw(16, when !== 'focus', false, when === 'stalled')
    confirm(world, false, mark(0))
    draw(10)
    end('left')
    assert.equal(last().loadMs, when === 'active' ? 60016 : 0, when)
  }
})

test('a prediction wait ends on the accepted arrival before a late or hidden next paint', t => {
  const { diagnostics, draw, last, mark, world } = fixture(t)
  const { begin, confirm, end, interrupt } = diagnostics
  begin(true, null, 100)
  const race = predictRace(world, 0, { capture() {} }, undefined, (w, reset) => confirm(w, reset, mark(0)))
  const stale = snapshot(world)
  draw(10)
  draw(13)
  draw(17, true, false, true)
  mark(5)
  race.receive(stale)
  mark(20)
  race.receive(snapshot(world))
  draw(175)
  interrupt()
  draw(60000)
  end('left')
  assert.equal(last().networkStalls, 1)
  assert.equal(last().networkWaitMs, 25)
  assert.equal(last().frames, 1)
  assert.equal(last().stateGaps, 0)
})

test('one wait spans submission and visible segments without counting hidden time twice', t => {
  const { diagnostics, draw, last, mark, world } = fixture(t)
  const { begin, confirm, end, interrupt, network } = diagnostics
  begin(true, null, 100)
  draw(10)
  network(true)
  draw(17, true, false, true)
  mark(3)
  interrupt()
  network(true)
  draw(60000, false, false, true)
  draw(5, true, false, true)
  confirm(world, false, mark(25))
  interrupt()
  network(true)
  confirm(world, true, mark(10000))
  end('left')
  assert.equal(last().networkStalls, 1)
  assert.equal(last().networkWaitMs, 45)
})

test('a reconnect resumes timing on focus without waiting for a paint or counting a retry', t => {
  const { diagnostics, draw, last, mark, session, world } = fixture(t)
  const { begin, confirm, end, interrupt, network, resume } = diagnostics
  session.screen = 'race'
  begin(true, null, 100)
  draw(10)
  network(true)
  session.paused = true
  mark(20)
  interrupt()
  session.document.hidden = true
  resume(true)
  mark(100)
  session.document.hidden = false
  resume(true)
  mark(400)
  resume(true)
  network(true)
  mark(500)
  session.paused = false
  confirm(world, true, mark(0))
  draw(200)
  draw(16)
  end('left')
  assert.equal(last().networkStalls, 1)
  assert.equal(last().networkWaitMs, 920)
  assert.equal(last().frames, 1)
  assert.equal(last().worstMs, 16)
})

test('a loss while away is timed only after returning to the visible race', t => {
  for (const outcome of ['recovered', 'disconnect', 'manual']) {
    const { diagnostics, draw, last, mark, session, world } = fixture(t)
    const { begin, confirm, end, interrupt, network, resume } = diagnostics
    begin(true, null, 100)
    draw(10)
    interrupt()
    const lost = outcome !== 'manual'
    session.paused = lost
    session.screen = 'pause'
    if (lost) network(true)
    mark(500)
    resume(lost)
    mark(500)
    if (outcome === 'recovered') {
      session.paused = false
      confirm(world, true, mark(0))
    }
    session.screen = 'race'
    session.document.hasFocus = () => false
    resume(session.paused)
    mark(150)
    session.document.hasFocus = () => true
    resume(session.paused)
    mark(900)
    if (!session.paused) draw(20)
    end(session.paused ? 'disconnect' : 'left')
    assert.equal(last().networkStalls, outcome === 'disconnect' ? 1 : 0, outcome)
    assert.equal(last().networkWaitMs, outcome === 'disconnect' ? 900 : 0, outcome)
    assert.equal(last().frames, 0)
  }
})

test('only visible active attempts time each stage and accepted online update', t => {
  const { diagnostics, draw, last, mark, posts, world } = fixture(t)
  const { begin, confirm, end, journal } = diagnostics
  assert.equal(mark(10), undefined)
  journal.setMode(2)
  begin(true, null, 100)
  draw(2)
  function frame(focused, stalled, surface) {
    draw(40, focused, false, stalled, mark(1), mark(2), mark(3), 2, surface)
    confirm(world, false, mark(0))
  }
  frame(true, false, 'reduced')
  frame(true, false, 'canvas')
  frame(false, false, 'canvas')
  mark(60000)
  frame(true, false, 'canvas')
  frame(true, true, 'reduced')
  mark(3000)
  frame(true, false, 'reduced')
  frame(true, false, 'full')
  end('left')
  const result = last()
  assert.deepEqual(posts, [result])
  assert.equal(result.frames, 3)
  assert.equal(result.measuredFrames, 3)
  assert.equal(result.catchupFrames, 3)
  assert.equal(result.reducedFrames, 1)
  assert.equal(result.canvasFrames, 1)
  assert.equal(result.totalGapMs, 3)
  assert.equal(result.totalUpdateMs, 6)
  assert.equal(result.totalFeedbackMs, 9)
  assert.equal(result.totalRenderMs, 120)
  assert.equal(result.slowRender, 3)
  assert.equal(result.stateGaps, 2)
  assert.equal(result.maxStateGapMs, 46)
  assert.equal(mark(10), undefined)
  journal.setMode(0)
  begin(true, null, 0)
  assert.equal(mark(10), undefined)
  frame(true, false, 'full')
  end('finish')
  assert.deepEqual(posts, [result])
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
  assert.equal(last().format, null)
  assert.deepEqual(posts, [last()])
})
