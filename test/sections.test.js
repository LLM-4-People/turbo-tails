import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes, skyRoutesPerLap } from '../public/branches.js'
import { indexSections, sectionAt, sectionsOnLap } from '../public/math.js'

test('distance lookup handles multiple entrances, empty laps, sight lines and cloned races', () => {
  const features = [
    { start: 87, end: 318 },
    { start: 429, end: 537 },
    { start: 660, end: 948 },
    null,
    { start: 2040, end: 2127 },
    { start: 2172, end: 2322 },
    { start: 2901, end: 2988 },
    { start: 3024, end: 3210 },
  ]
  const encoded = JSON.stringify(features)
  const index = indexSections(features, 1000)
  assert.equal(JSON.stringify(index), encoded)
  assert.equal(index, features)
  for (const list of [index, structuredClone(index)]) {
    assert.deepEqual(sectionsOnLap(list, 1000, 0), list.slice(0, 3))
    assert.deepEqual(sectionsOnLap(list, 1000, 1), [])
    assert.deepEqual(sectionsOnLap(list, 1000, 2), list.slice(4, 7))
    assert.deepEqual(sectionsOnLap(list, 1000, 3), list.slice(7))
    assert.deepEqual(sectionsOnLap(list, 1000, 4), [])
    for (const f of list.filter(Boolean)) {
      assert.equal(sectionAt(list, 1000, f.start - 0.01), null)
      assert.equal(sectionAt(list, 1000, f.start), f)
      assert.equal(sectionAt(list, 1000, f.end - 0.01), f)
      assert.equal(sectionAt(list, 1000, f.end), null)
      assert.equal(sectionAt(list, 1000, f.end, 0, 10), f)
      assert.equal(sectionAt(list, 1000, f.end + 10, 0, 10), null)
    }
    assert.equal(sectionAt(list, 1000, -13, 100), list[0])
    assert.equal(sectionAt(list, 1000, 999, 1041), list[4])
    assert.equal(sectionAt(list, 1000, 1001, 0, 54), list[2])
    assert.equal(sectionAt(list, 1000, 3000, 24), list[7])
    assert.equal(sectionAt(list, 1000, 3024, 0, 90), list[7])
    assert.equal(sectionAt(list, 1000, 4200, 100, 100), null)
  }
})

test('long courses shuffle distinct branches while reserving uninterrupted glider approaches', () => {
  const seeds = [1535769220, 973888418, ...Array.from({ length: 32 }, (_, i) => Math.imul(i, 0x9e3779b9))]
  for (const [length, count] of [[3400, 3], [4200, 4], [4800, 5], [5600, 6]]) {
    const plans = new Set()
    for (const seed of seeds) {
      const { forks, voyages } = routes(length, seed, 5)
      assert.equal(forks.length + voyages.length, count * 5)
      const sprint = 5 * length - forks.at(-1).end
      assert.ok(sprint > 30 && sprint < 60)
      for (const list of [forks, voyages]) {
        for (const [i, f] of list.entries()) {
          if (i) assert.ok(f.start > list[i - 1].end)
          if (f.kind) assert.notEqual(f.kind, list[i - 1]?.kind)
          for (const previous of list.slice(0, i)) {
            if (previous.kind === f.kind)
              assert.ok(Math.abs(previous.start % length - f.start % length) >= (f.kind ? 180 : 24))
          }
        }
      }
      for (let lap = 0; lap < 5; lap++) {
        const cuts = sectionsOnLap(forks, length, lap)
        const legs = sectionsOnLap(voyages, length, lap)
        assert.ok(cuts.length >= 2 && legs.length >= 1)
        assert.equal(new Set(legs.map(f => f.kind)).size, legs.length)
        for (const list of [cuts, legs]) assert.equal(new Set(list.map(f => f.shape)).size, list.length)
        const ordered = [...cuts, ...legs].sort((a, b) => a.start - b.start)
        assert.equal(ordered.length, count)
        plans.add(ordered.map(f => f.kind).join(','))
        let runs = 0
        for (let i = 1; i < count; i++) {
          const distance = ordered[i].start - ordered[i - 1].end
          assert.ok(distance >= 120)
          if (distance >= 519) runs++
        }
        assert.ok(runs >= skyRoutesPerLap(length))
      }
    }
    assert.ok(plans.size >= count * 2)
  }
})
