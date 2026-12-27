import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudio } from '../public/audio.js'
import { createFoley } from '../public/foley.js'
import { fromSeed } from '../public/math.js'
import { strikePath, strikes } from '../public/recordings.js'
import { audioFixture } from './audio-fixture.js'
import { recording, target } from '../public/soundstage.js'

test('a warm recording decodes and prepares once, including across device changes', async () => {
  const owner = new AbortController()
  const bytes = new ArrayBuffer(8)
  let fetches = 0, decodes = 0, prepared = 0
  const window = {
    async fetch(path, { signal }) {
      assert.equal(path, strikePath)
      assert.equal(signal, owner.signal)
      fetches++
      return { ok: true, arrayBuffer: () => bytes }
    },
  }
  const context = {
    async decodeAudioData(data) {
      assert.equal(data, bytes)
      decodes++
      return 42
    },
  }
  const samples = recording(window, owner.signal, strikePath, (ctx, decoded) => {
    assert.equal(ctx, context)
    prepared++
    return decoded + 1
  })
  assert.equal(await samples.warm(), bytes)
  assert.equal(decodes, 0)
  const pending = samples.decode(context)
  assert.equal(samples.decode({}), pending)
  assert.equal(await pending, 43)
  assert.equal(await samples.decode({}), 43)
  assert.deepEqual([fetches, decodes, prepared], [1, 1, 1])
})

test('cancelled recordings discard work at either async boundary', async () => {
  for (const inflight of ['receive', 'decode']) {
    const owner = new AbortController()
    const gate = Promise.withResolvers(), started = Promise.withResolvers()
    let calls = 0
    const window = {
      async fetch() {
        return { ok: true, arrayBuffer: () => inflight === 'receive' ? gate.promise : new ArrayBuffer(1) }
      },
    }
    const context = {
      decodeAudioData() {
        calls++
        started.resolve()
        return gate.promise
      },
    }
    const bank = recording(window, owner.signal, strikePath, () => ++calls)
    const pending = bank.decode(context)
    if (inflight === 'decode') await started.promise
    owner.abort()
    gate.resolve(new ArrayBuffer(1))
    assert.equal(await pending, null)
    assert.equal(calls, Number(inflight === 'decode'))
  }
})

test('separate games can warm once each and abort before any gesture', async () => {
  const signals = []
  let created = 0, closed = 0
  const window = {
    AbortController, clearTimeout,
    AudioContext: class {
      state = 'suspended'
      constructor() {
        created++
      }
      async close() {
        this.state = 'closed'
        closed++
      }
    },
    async fetch(path, { signal }) {
      signals.push(signal)
      return { ok: false }
    },
  }
  const owner = new AbortController()
  const first = createAudio({ window, signal: owner.signal })
  const second = createAudio({ window })
  for (const audio of [first, second]) {
    audio.unlock({ sound: false }, assert.fail)
    audio.prepareAudio()
    audio.prepareAudio()
    assert.equal(audio.audioState(), 'initial')
  }
  assert.equal(created, 2)
  owner.abort()
  await first.dispose()
  const stale = createAudio({ window, signal: owner.signal })
  for (const audio of [first, stale]) {
    audio.prepareAudio()
    audio.unlock({ sound: true }, assert.fail)
    assert.equal(audio.audioState(), 'unavailable')
  }
  assert.deepEqual(signals.map(s => s.aborted), [true, false])
  assert.deepEqual([created, closed], [2, 1])
  await second.dispose()
  assert.equal(closed, 2)
  assert.equal(signals[1].aborted, true)
})

test('automation ignores sub-threshold updates on the same parameter only', () => {
  const calls = []
  const param = () => ({ setTargetAtTime: (...args) => calls.push(args) })
  const one = param(), two = param()
  target(one, 0.3, 1, 0.04)
  target(one, 0.3001, 2, 0.04)
  target(two, 0.3, 3, 0.02)
  target(one, 0.3003, 4, 0.08)
  assert.deepEqual(calls, [[0.3, 1, 0.04], [0.3, 3, 0.02], [0.3003, 4, 0.08]])
  assert.deepEqual(Object.keys(one), ['setTargetAtTime'])
})

test('interleaved games have independent seeded voicings with no immediate repeats', () => {
  function play(seed) {
    const { perform } = createFoley(fromSeed(seed))
    return () => {
      const pitches = []
      perform('pick', { hit: (voice, pitch) => pitches.push(pitch) }, 1, 0, 4)
      return pitches
    }
  }
  const left = play(448), right = play(448)
  let previous
  for (let i = 0; i < 50; i++) {
    const phrase = left()
    assert.deepEqual(phrase, right())
    assert.notDeepEqual(phrase, previous)
    previous = phrase
  }
})

test('bottle cues vary the cork and bubbles with short unpitched percussion', () => {
  const { perform } = createFoley(fromSeed(777))
  for (const key of ['lob', 'fizz']) {
    let previous
    for (let i = 0; i < 24; i++) {
      const hits = []
      const spray = []
      perform(key, { hit: (...args) => hits.push(args), burst: (...args) => spray.push(args) }, 1, 0, 4)
      assert.equal(spray.length, 1)
      assert.ok(spray[0][2] + spray[0][4] < 0.5)
      assert.equal(hits.length, key === 'lob' ? 2 : 4)
      for (const [id, pitch, volume, delay, gate, bend] of hits) {
        assert.equal(strikes[id].pitch, 0)
        assert.ok(Number.isFinite(pitch) && bend > 0 && volume > 0 && delay + gate < 0.4)
      }
      const pitches = hits.map(hit => hit[1])
      assert.notDeepEqual(pitches, previous)
      previous = pitches
      if (key === 'fizz') {
        for (let j = 1; j < hits.length; j++) {
          assert.ok(hits[j][2] < hits[j - 1][2])
          assert.ok(hits[j][3] > hits[j - 1][3])
        }
      }
    }
  }
})

test('a scene change cancels the sound test while waiting for samples or a browser gesture', async t => {
  for (const wait of ['decode', 'activation']) {
    const gate = Promise.withResolvers()
    const { audio, unlock, notes, settle, timers } = audioFixture(t, { [wait]: gate.promise })
    unlock({}, true)
    await settle()
    assert.equal(notes.length, 0)
    audio.silence()
    assert.equal(timers.size, 0)
    gate.resolve()
    await settle()
    assert.equal(notes.length, 0)
    unlock({}, true)
    assert.deepEqual(notes.map(n => n.slot), [5, 5, 0, 6])
  }
})

test('hiding cuts off scheduled previews and victory cues and suppresses late online results', async t => {
  const { audio, unlock, notes, settle, document } = audioFixture(t)
  unlock()
  await settle()
  for (const key of ['finish', 'place', 'preview']) {
    document.hidden = false
    if (key === 'preview') unlock({}, true)
    else audio.cue(key)
    assert.ok(notes.some(note => note.time > .1))
    document.hidden = true
    audio.silence()
    assert.ok(notes.splice(0).every(note => note.source.stopped <= .05))
    audio.cue('finish')
    assert.equal(notes.length, 0)
  }
})

test('a late browser resume releases a muted device and a new gesture cancels a pending release', async t => {
  const gate = Promise.withResolvers()
  const { audio, unlock, notes, settle, expire, timers } = audioFixture(t, { activation: gate.promise })
  unlock({}, true)
  unlock({ sound: false })
  gate.resolve()
  await settle()
  assert.equal(timers.size, 1)
  await expire()
  assert.equal(audio.audioState(), 'suspended')
  assert.equal(notes.length, 0)
  unlock()
  await settle()
  assert.equal(audio.audioState(), 'running')
  unlock({ masterVolume: 0 })
  assert.equal(timers.size, 1)
  unlock({ masterVolume: 75 })
  assert.equal(timers.size, 0)
  await expire()
  assert.equal(audio.audioState(), 'running')
})
