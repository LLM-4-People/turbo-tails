import { test } from 'node:test'
import assert from 'node:assert/strict'
import { circuits, flyoverTicks, hz, makeTrack, maxRacers } from '../public/track.js'
import { cameraFor, raceView } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { environment } from '../public/environment.js'
import { landmarks } from '../public/wildways.js'
import { express, scenic, glacier } from '../public/branches.js'
import { frozenLane } from '../public/glacier.js'
import { flyover, shot } from '../public/flyover.js'
import { mapContext } from './map-context.js'
import { calmForecast } from '../public/weather.js'
import { fillSymbol, gapTone, passages, profile, routeTone, weatherTone } from '../public/route-map.js'

test('the glacier flyover descends from the snowy shoulder onto the actual ice lane', () => {
  const track = makeTrack(385, 0)
  const voyage = track.voyages[0]
  assert.equal(voyage.kind, glacier)
  const beat = Number(voyage.start > track.forks[0].start)
  let previous
  for (const t of [0, 0.5, 0.999]) {
    const view = shot({ track }, (beat + t) / 3)
    const { center, radius } = frozenLane(voyage, view.d)
    assert.equal(view.route, glacier)
    assert.ok(view.eye > 2 && view.eye < 7 && Math.abs(view.x) < 1)
    assert.equal(Math.abs(view.x - center) < radius, t > 0)
    if (previous) assert.ok(view.d > previous.d && view.eye < previous.eye)
    previous = view
  }
})

test('the grid crane clears all landmarks in solo and both split views', () => {
  const seed = 71
  for (const circuit of circuits.keys()) {
    const w = createGame(seed, { circuit, racers: maxRacers }, [{}, {}], true)
    const { track } = w
    const { route } = landmarks(track, environment(track, seed))
    let end = 0
    for (const [d, span] of route) {
      assert.ok(d >= end && span > 0)
      end = d + span
    }
    for (const [seat, width, split] of [[0, 1280, false], [0, 640, true], [1, 390, true]]) {
      // The opening, the gallery shot and the last frame before the lights.
      for (const tick of [-3 * hz - flyoverTicks / 3, -252, -3 * hz - 1]) {
        w.tick = tick
        const fly = shot(w, 1 + (tick + 3 * hz) / flyoverTicks, seat, split)
        assert.ok(fly.grid)
        const p = { d: fly.d, x: fly.x, v: 0, route: 0, lateral: 0, boost: 0 }
        const camera = cameraFor(track, p, undefined, seat)
        camera.flyover = fly
        const world = raceView(w, p, camera, width, 0)
        assert.ok(end - track.length <= world.start, circuits[circuit] + ' at ' + tick)
      }
    }
  }
})

test('the opening strip paints every road and slalom on the current lap, including repeated crossings', () => {
  const c = mapContext()
  const labels = [], strokes = new Set()
  let circles = 0
  c.fillText = text => labels.push(text)
  c.stroke = path => strokes.add(path)
  c.arc = () => circles++
  const track = makeTrack(385, circuits.length - 1, 3, 2, { weather: 'off' })
  const first = (list) => list.filter((f) => f.start < track.length)
  const { ownerDocument } = c.canvas
  const map = profile(track, ownerDocument)
  const { paths, forks, voyages, gaps } = map
  assert.equal(profile(track, ownerDocument), map)
  const copy = profile(structuredClone(track), ownerDocument)
  assert.notEqual(copy.paths, paths)
  assert.deepEqual(copy.paths, paths)
  assert.deepEqual(forks, first(track.forks))
  assert.deepEqual(voyages, first(track.voyages))
  assert.deepEqual(gaps, first(track.gaps))
  assert.ok(forks.length > 1 && voyages.length > 1 && gaps.length > 1)
  assert.equal(paths[0].count, forks.length + 1)
  for (const route of [express, scenic]) assert.equal(paths[routeTone(route)].count, forks.length)
  assert.equal(paths[gapTone].count, gaps.length)
  assert.equal(paths.gates.count, first(track.tunnels).length)
  assert.equal(paths[weatherTone], undefined)
  flyover(c, { track, laps: 3 }, 1280, 720, 0.5, false, true, false)
  assert.ok(labels.includes(circuits[track.circuit].toUpperCase()))
  assert.ok(labels.includes(calmForecast.title))
  assert.ok(labels.includes(gaps.length + ' SAUTS'))
  for (const { kind } of voyages) {
    assert.ok(labels.includes(passages[kind].label.toUpperCase()))
    assert.ok(strokes.has(paths[routeTone(kind)]))
  }
  // Three concentric circles form the camera cursor.
  assert.equal(circles, 3 + track.rings.filter((ring) => ring.d < track.length).length)
})

test('the HUD and flyover reuse a symbol only within the same document', () => {
  const first = mapContext()
  const second = mapContext()
  const paths = []
  first.fill = second.fill = path => paths.push(path)
  const { icon } = passages[glacier]
  fillSymbol(first, icon, 'red')
  fillSymbol(second, icon, 'red')
  fillSymbol(first, icon, 'blue')
  assert.equal(paths[0], paths[2])
  assert.notEqual(paths[0], paths[1])
  assert.ok(paths[1] instanceof second.canvas.ownerDocument.defaultView.Path2D)
})
