import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strikes } from '../public/recordings.js'
import { arrange, fanfare, fanfareSteps, reprise, replaySteps } from '../public/score.js'
import { circuits } from '../public/track.js'

test('each circuit has its own opening, two scores, reprises and scene arrangements', () => {
  const scenes = ['dark', 'tunnel', 'water', 'flight', 'storm', 'sprint', 'ice']
  const openings = new Set(),
    albums = new Set(),
    reprises = new Set()
  const themes = new Set()
  const pitched = ({ notes }) =>
    notes.filter(([voice]) => strikes[voice].pitch && voice !== 3).map(([voice, key]) => [voice, key])
  for (const id of circuits.keys()) {
    const intro = Array.from({ length: fanfareSteps }, (_, i) => fanfare(i, id))
    assert.ok(intro.flat().every((note) => note.every(Number.isFinite)))
    openings.add(JSON.stringify(intro))
    for (const seed of [0, 1]) {
      const end = Array.from({ length: replaySteps }, (_, i) => reprise(i, id, seed))
      assert.ok(end.flat().every((note) => note.every(Number.isFinite)))
      assert.deepEqual(reprise(replaySteps, id, seed), [])
      reprises.add(JSON.stringify(end))
      const album = Array.from({ length: 128 }, (_, i) => arrange(i, seed, id, 0, -1))
      albums.add(JSON.stringify(album.map(pitched)))
      const arrangements = scenes.map((flag) =>
        JSON.stringify(
          Array.from({ length: 64 }, (_, i) => arrange(i, seed, id, 1, 0, false, { [flag]: true }))
        )
      )
      assert.equal(new Set(arrangements).size, scenes.length)
    }
    const bars = new Set()
    const voices = new Set()
    const melody = []
    for (let i = 0; i < 64; i++) {
      const bar = Array.from({ length: 16 }, (_, j) => arrange(i * 16 + j, 83857, id, 1, -1))
      // Count the music itself. Swing, accents and changes to the drum
      // pattern must not disguise an identical repeated melody.
      const line = bar.map(pitched)
      bars.add(JSON.stringify(line))
      if (i < 8) melody.push(...line.map((notes) => notes.map(([, key]) => key)))
      for (const { duration, notes } of bar) {
        assert.ok(duration > 0 && duration < 0.2)
        for (const note of notes) {
          assert.ok(note.every(Number.isFinite) && note[0] >= 0 && note[0] < strikes.length)
          voices.add(note[0])
        }
      }
    }
    assert.ok(voices.has([10, 12, 6, 6, 11, 5, 10, 10, 12, 6, 11, 5, 12, 6, 5, 13, 9, 6, 11, 10, 12, 10, 5][id]), 'voice on circuit ' + id)
    assert.ok(bars.size >= 48, 'distinct melodies on circuit ' + id)
    themes.add(JSON.stringify(melody))
  }
  assert.equal(openings.size, circuits.length)
  assert.equal(themes.size, circuits.length)
  assert.equal(albums.size, circuits.length * 2)
  assert.equal(reprises.size, circuits.length * 2)
})
