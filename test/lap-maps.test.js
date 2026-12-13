import { test } from 'node:test'
import assert from 'node:assert/strict'
import { circuits, makeTrack, maxLaps, powerScale } from '../public/track.js'
import { cutBridge, cutRamp, express, glacier, routeLength, scenic, scenicPads, sky, water } from '../public/branches.js'
import { radar } from '../public/minimap.js'
import { sectionsOnLap } from '../public/math.js'
import { calmForecast, weatherTypes } from '../public/weather.js'
import { chartHeight, chartWidth, courseMapDetails, lapDiagram, prepareMap, routeMap } from '../public/map-preview.js'
import { passages, routeChoices, routeColor, routeTone, tones } from '../public/route-map.js'

const gap = ([x, y], [u, v]) => Math.hypot(u - x, v - y)
const position = (point) => point.map((v) => v.toFixed(1)).join(',')

test('every lap plots each shortcut, detour, passage, jump, tunnel and forecast', () => {
  for (const id of circuits.keys()) {
    const track = makeTrack(137, id, maxLaps, id % powerScale.length)
    const { length } = track
    const paths = new Set()
    for (let lap = 0; lap < maxLaps; lap++) {
      const map = lapDiagram(track, lap)
      assert.equal(lapDiagram(track, lap), map)
      assert.equal(map.laps, maxLaps)
      paths.add(map.lane)
      assert.equal(map.start, position(map.point(lap * length)))
      assert.equal(map.start, position(map.point((lap + 1) * length)))
      assert.equal(map.title, circuits[id] + ' · Tour ' + (lap + 1))
      const forks = sectionsOnLap(track.forks, length, lap)
      const voyages = sectionsOnLap(track.voyages, length, lap)
      const gaps = sectionsOnLap(track.gaps, length, lap)
      const tunnels = sectionsOnLap(track.tunnels, length, lap)
      const front = track.weather[lap]
      assert.equal(map.splits.length, forks.length)
      assert.equal(map.passages.length, voyages.length)
      assert.equal(map.jumps.length, gaps.length)
      for (const [i, voyage] of voyages.entries()) {
        const { icon, names } = passages[voyage.kind]
        const passage = map.passages[i]
        assert.equal(passage.tone, routeTone(voyage.kind))
        assert.equal(passage.name, names[id])
        assert.equal(passage.icon, icon)
        assert.deepEqual(passage.center, map.point((voyage.start + voyage.end) / 2))
      }
      assert.equal(map.weather.label, weatherTypes[front.type].title)
      const check = (path, { start, end }) => {
        assert.ok(path.startsWith('M' + position(map.point(start))))
        assert.ok(path.endsWith(position(map.point(end))))
        assert.doesNotMatch(path, /NaN|Infinity|undefined/)
      }
      const reference = [...forks, ...voyages, ...gaps, front]
      const marks = [...map.marks, map.weather]
      assert.equal(marks.length, reference.length)
      for (const [i, { path, color, tone }] of marks.entries()) {
        assert.equal(color, tones[tone][1])
        check(path, reference[i])
      }
      for (const [path, sections] of [[map.detour, forks], [map.tunnel, tunnels]]) {
        const parts = path.split(/(?=M)/)
        assert.equal(parts.length, sections.length)
        sections.forEach((section, i) => check(parts[i], section))
      }
      for (const [i, fork] of forks.entries()) {
        const d = (fork.start + fork.end) / 2
        assert.equal(map.splits[i].tone, routeTone(express))
        assert.ok(gap(map.point(d, express), map.point(d, scenic)) > 22)
        assert.deepEqual(map.point(d - length, scenic), map.point(d, scenic))
      }
      // Keep the rotated player arrow, including its halo, inside the chart.
      for (let z = lap * length; z <= (lap + 1) * length; z += 9.5) {
        for (const route of [express, scenic]) {
          const [x, y] = map.point(z, route)
          assert.ok(x >= 27 && x <= chartWidth - 27 && y >= 27 && y <= chartHeight - 27)
        }
      }
    }
    assert.equal(paths.size, maxLaps)
  }
})

test('long races keep every split and passage on the right lap for both seats', () => {
  const track = makeTrack(172, circuits.length - 1, maxLaps)
  const players = [express, scenic].map((route, id) => ({ route, id }))
  const world = { track, players, laps: maxLaps }
  for (let lap = 0; lap < maxLaps; lap++) {
    const map = lapDiagram(track, lap)
    assert.ok(map.splits.length > 1 && map.passages.length > 1)
    for (const { start, end } of sectionsOnLap(track.forks, track.length, lap)) {
      for (const seat of players) seat.d = (start + end) / 2
      for (const seat of players) {
        const { plan, here } = radar(world, seat)
        assert.equal(plan, map)
        assert.deepEqual([here.x, here.y], map.point(seat.d, seat.route))
      }
    }
    const badges = [map.point(0), ...map.passages.map(({ center }) => center)]
    for (const [i, center] of badges.entries())
      for (let j = 0; j < i; j++) assert.ok(gap(center, badges[j]) >= 38)
  }
})

test('a camera preview can omit tunnels and weather on a later multi-fork lap', () => {
  const track = makeTrack(13428, circuits.length - 1, 3, 2)
  track.tunnels = []
  track.weather = []
  const map = lapDiagram(track, 2)
  assert.equal(map.tunnel, '')
  assert.equal(map.weather, undefined)
  assert.equal(map.laps, 3)
  assert.ok(map.splits.length > 1)
})

test('the map preserves the measured distance ratio for left and right shortcuts', () => {
  // These include tight inside bends and long detours outside the lap.
  for (const [seed, id] of [[1, 0], [9, 2], [25, 2], [44, 1], [78, 2], [54, circuits.length - 1]]) {
    const track = makeTrack(seed, id, maxLaps, 2)
    for (const fork of track.forks) {
      const lap = Math.floor(fork.start / track.length)
      const map = lapDiagram(track, lap)
      const index = sectionsOnLap(track.forks, track.length, lap).indexOf(fork)
      const { choices } = map.splits[index]
      assert.equal(choices, routeChoices(fork))
      assert.deepEqual(choices.map((choice) => choice.side), [-1, 1])
      for (const { short, side, distance, color, detail } of choices) {
        const arm = side === fork.side ? express : scenic
        assert.equal(short, arm === express)
        assert.equal(distance, Math.round(routeLength(fork, arm)) + ' m')
        assert.equal(color, routeColor(arm))
        if (!short) assert.ok(detail.includes(scenicPads + ' turbos'))
        else assert.match(detail, cutBridge(fork) ? /chute/ : cutRamp(fork) ? /saut/ : /étroit/)
      }
      const mid = (fork.start + fork.end) / 2
      assert.ok(gap(map.point(mid, scenic), map.point(mid, express)) > 22)
      const plotted = (arm) => {
        let total = 0
        let last = map.point(fork.start)
        for (let d = fork.start + 3; d <= fork.end; d += 3) {
          const next = map.point(d, arm)
          total += gap(last, next)
          last = next
        }
        return total
      }
      const ratio = routeLength(fork, scenic) / routeLength(fork, express)
      assert.ok(Math.abs(plotted(scenic) / plotted(express) - ratio) < 0.02)
    }
  }
})

test('gallery and cup thumbnails use the same seeded forecast and geometry as the radar', () => {
  const seed = 21358
  for (let laps = 1; laps <= maxLaps; laps++) {
    const id = circuits.length - laps
    const power = laps % powerScale.length
    const gallery = courseMapDetails(id, seed, { laps, power })
    const thumbnail = routeMap(id, seed, { laps, power })
    const map = lapDiagram(makeTrack(seed, id, laps, power))
    for (const view of [gallery, thumbnail]) {
      assert.ok(view.includes(map.lane))
      assert.ok(view.includes(map.detour))
      assert.ok(view.includes(map.weather.path))
      assert.ok(view.includes(map.weather.label))
      for (const { icon, label, name } of map.passages) {
        assert.ok(view.includes(icon))
        assert.ok(view.includes(label + ' · ' + name))
      }
      for (const { choices } of map.splits) {
        for (const { distance, detail } of choices) {
          assert.ok(view.includes(distance))
          assert.ok(view.includes(detail))
        }
      }
    }
    assert.equal(gallery.match(/class="lap-fork"/g).length, map.splits.length)
    assert.equal(gallery.match(/<text /g)?.length ?? 0, map.splits.length > 1 ? map.splits.length : 0)
    assert.equal(gallery.match(/<button /g)?.length ?? 0, laps === 1 ? 0 : laps)
    assert.doesNotMatch(thumbnail, /<button /)
  }
  assert.doesNotMatch(courseMapDetails(-1, seed, { laps: maxLaps }), /<button |forecast|Tour/)
})

test('practice can switch among three distinct passages on the same calm lap', () => {
  const track = makeTrack(231, 0, 2)
  track.weather.length = 0
  const features = [sky, water, glacier].map((kind) => {
    track.voyages[0] = { ...track.voyages[0], kind }
    const map = lapDiagram(track)
    assert.equal(map.weather, undefined)
    assert.equal(passages[kind].names.length, circuits.length)
    return map.passages[0]
  })
  assert.deepEqual(features.map((f) => f.label), ['Envol', 'Plongée', 'Glacier'])
  assert.equal(new Set(features.map((f) => f.icon)).size, 3)
  assert.equal(new Set(tones.map((pair) => pair[1])).size, tones.length)
})

test('preview cache follows route direction, fixed layouts, intermittent weather and disabled boxes', () => {
  const id = circuits.length - 1
  const options = { laps: 3, direction: 'normal', route: 'fixed', weather: 'occasional' }
  const original = prepareMap(id, 1, options)
  assert.equal(original, prepareMap(id, 2, options))
  assert.ok(original.weather)
  assert.equal(prepareMap(id, 1, options, 1).weather, undefined)
  const mirror = prepareMap(id, 1, { ...options, direction: 'mirror' })
  for (const [i, { choices }] of original.splits.entries()) {
    assert.notEqual(mirror.splits[i].choices[0].short, choices[0].short)
    assert.match(choices.find((c) => !c.short).detail, /boîtes/)
  }
  const bare = courseMapDetails(id, 1, { ...options, weather: 'off', boxes: 'off' })
  assert.ok(bare.includes(calmForecast.title))
  for (const { name } of original.passages) assert.ok(bare.includes(name))
  assert.doesNotMatch(bare, /boîtes|undefined|null|NaN/)
})

test('previews reuse the active draft and leave independent setups and serialized races clean', () => {
  const id = circuits.length - 1
  const seed = 1054
  const first = { laps: 2, power: 1 }
  const second = structuredClone(first)
  const plan = prepareMap(id, seed, first)
  const svg = routeMap(id, seed, first)
  assert.equal(prepareMap(id, seed, first), plan)
  assert.notEqual(prepareMap(id, seed, second), plan)
  assert.equal(routeMap(id, seed, second), svg)
  assert.notEqual(routeMap(id, seed, first), svg)
  assert.deepEqual(structuredClone(first), { laps: 2, power: 1 })
  assert.equal(prepareMap(id, seed, Object.freeze({ ...first })).lane, plan.lane)
  first.weather = 'off'
  assert.equal(prepareMap(id, seed, first).weather, undefined)
  assert.ok(prepareMap(id, seed, second).weather)

  const track = makeTrack(seed, id, first.laps, first.power)
  const { start, end } = track.forks[0]
  const players = [express, scenic].map((route, id) => ({ route, id, d: (start + end) / 2 }))
  const world = { track, players, laps: first.laps }
  const before = structuredClone(world)
  const view = radar(world, players[0])
  assert.equal(view, radar(world, players[0]))
  assert.deepEqual(structuredClone(world), before)
  const replay = radar(before, before.players[0])
  assert.notEqual(replay.plan, view.plan)
  assert.equal(replay.plan.lane, view.plan.lane)
  assert.deepEqual(replay.plan.splits, view.plan.splits)
  const sameTrack = radar({ ...before, track }, before.players[0])
  assert.equal(sameTrack.plan, view.plan)
  assert.notEqual(sameTrack.pins, view.pins)
})
