import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromSeed } from '../public/math.js'
import { createFoley } from '../public/foley.js'
import { arrange } from '../public/score.js'
import { circuits } from '../public/track.js'

test('ice reflections follow the lead across both books without moving the bass or drums', () => {
  const pulse = ({ notes }) => notes.filter(([voice]) => voice === 3 || voice === 7 || voice === 8)
  for (const id of circuits.keys()) {
    for (const seed of [0, 1]) {
      let echoes = 0
      for (let i = 0; i < 128; i++) {
        const play = (ice, powder = false) => arrange(i, seed, id, 0, -1, false, { ice, powder })
        const dry = play(0)
        const glass = play(1)
        const snow = play(1, true)
        assert.equal(glass.duration, dry.duration)
        assert.deepEqual(pulse(glass), pulse(dry))
        assert.deepEqual(pulse(snow), pulse(dry))
        assert.equal(glass.notes.length, snow.notes.length)
        for (const [j, [voice, key, level]] of glass.notes.entries()) {
          if (snow.notes[j][0] === voice) continue
          assert.equal(voice, 6)
          assert.deepEqual(snow.notes[j].slice(0, 3), [5, key, level])
          assert.equal(play(0.5).notes[j][2], level / 2)
          echoes++
        }
      }
      assert.ok(echoes > 0 && echoes < 48, 'sparse echoes on circuit ' + id)
    }
  }
})

test('a glacier entrance, polished ice, packed snow and a bank each have a distinct short cue', () => {
  const { perform } = createFoley(fromSeed(122038))
  const signatures = new Set()
  for (const key of ['glacier', 'ice', 'snow', 'bank']) {
    const samples = []
    const bursts = []
    const output = {
      hit: (...args) => samples.push(args),
      burst: (...args) => bursts.push(args),
    }
    // The highest modulated chord must keep its open fifth intact.
    perform(key, output, 0.8, 8, 3)
    assert.ok(samples.length && bursts.length)
    assert.ok([...samples, ...bursts].every((args) => args.every(Number.isFinite)))
    assert.ok(bursts.every(([, , duration, , delay = 0]) => duration + delay < 0.7))
    if (key === 'glacier') {
      for (const [, pitch] of samples) assert.ok([0, 7].includes((pitch - 8) % 12))
    }
    signatures.add(samples.map(([voice]) => voice).join(','))
  }
  assert.equal(signatures.size, 4)
})
