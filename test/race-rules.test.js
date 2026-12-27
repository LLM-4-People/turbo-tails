import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cupRules } from '../public/cup.js'
import { createGame, rules, step } from '../public/game.js'
import { courseMapDetails, lapDiagram, prepareMap } from '../public/map-preview.js'
import { canStart } from '../public/paddock.js'
import { publishedRules } from '../public/race-editor.js'
import { raceFields, raceOverrides } from '../public/race-rules.js'
import { circuits, hz, maxLaps, raceTicks, roadProfile, tournis } from '../public/track.js'
import { frontAt, roadConditions } from '../public/weather.js'
import { hostGrid, raceClock } from './grid.js'

const course = (options = {}, seed = 73) =>
  createGame(seed, { circuit: 0, laps: maxLaps, ...options }, [{}]).track
const calm = { weather: 'off', events: 'off', boxes: 'off', perils: 'off', prize: 'off' }

test('one rule catalogue validates setup and cups, dropping defaults and inapplicable settings', () => {
  for (const { key, choices } of raceFields) {
    assert.equal(new Set(choices).size, choices.length)
    for (const value of [choices[0], null, 1, {}, [choices[1]], 'unknown'])
      assert.deepEqual(rules({ [key]: value }), rules())
    for (const value of choices.slice(1)) {
      const config = { [key]: value, playlist: [0, 1] }
      assert.equal(cupRules(config)[key], value)
      assert.deepEqual(cupRules(cupRules(config)), cupRules(config))
    }
  }
  const input = { ...calm, gear: 'turbo', variety: 'skill', intensity: 'strong' }
  assert.deepEqual(raceOverrides(input), calm)
  const list = publishedRules(cupRules(input))
  assert.match(list, /Règles du salon/)
  assert.doesNotMatch(list, /<button|Intensité|Sélection|Turbo seul/)
})

test('locked layouts still draw surprise circuits and fully mirror the road and its branches', () => {
  const options = { route: 'fixed', direction: 'normal' }
  for (const circuit of circuits.keys()) {
    const base = course({ ...options, circuit })
    const mirror = course({ ...options, circuit, direction: 'mirror' })
    const repeat = course({ ...options, circuit }, 3791)
    assert.deepEqual(base, repeat)
    assert.deepEqual(base.bend, roadProfile(55, circuit, maxLaps, options).bend)
    assert.deepEqual(mirror.bend, roadProfile(55, circuit, maxLaps, { ...options, direction: 'mirror' }).bend)
    assert.deepEqual(base.height, mirror.height)
    assert.ok(base.bend.every((v, i) => v === -mirror.bend[i]))
    for (const key of ['forks', 'voyages', 'zones', 'weather', 'perils'])
      assert.ok(base[key].every((f, i) => f ? f.side === -mirror[key][i].side : !mirror[key][i]))
    for (const key of ['rings', 'objects'])
      assert.ok(base[key].every((o, i) => o.x === -mirror[key][i].x))
    assert.notDeepEqual(course({ circuit }).bend, course({ circuit }, 3791).bend)
  }
  const surprise = seed => course({ ...options, circuit: -1 }, seed)
  const ids = new Set([0, 500, 1000, 1500].map(seed => {
    const track = surprise(seed)
    return track.circuit
  }))
  assert.ok(ids.size > 1)
})

test('calm and intermittent weather agree on the road, the radar and each cached forecast', () => {
  const base = course()
  const mild = course({ weather: 'occasional', intensity: 'mild' })
  const strong = course({ intensity: 'strong' })
  const off = course(calm)
  assert.deepEqual(off.weather, [])
  assert.deepEqual(off.perils, [])
  assert.deepEqual(off.schedule, [])
  assert.deepEqual(off.gaps, base.gaps)
  assert.ok(off.objects.every(o => o.type !== 'box'))
  for (const [i, front] of base.weather.entries()) {
    const d = (front.start + front.end) / 2
    assert.equal(frontAt(off, d), undefined)
    assert.equal(roadConditions(strong, d, 0).strength >= roadConditions(base, d, 0).strength, true)
    assert.equal(strong.weather[i].power, 1)
    if (i % 2) assert.equal(frontAt(mild, d), undefined)
    else {
      const shower = frontAt(mild, d)
      assert.ok(shower.start > front.start && shower.end < front.end)
      assert.ok(shower.power < front.power)
    }
  }
  for (const modes of [{}, calm, { weather: 'occasional' }, { route: 'fixed', direction: 'mirror' }, {}]) {
    const options = { ...modes, laps: maxLaps }
    const track = course(options)
    for (let lap = 0; lap < maxLaps; lap++) {
      const preview = prepareMap(0, 73, options, lap)
      const radar = lapDiagram(track, lap)
      assert.equal(preview.lane, radar.lane)
      assert.deepEqual(preview.weather, radar.weather)
      assert.deepEqual(preview.splits, radar.splits)
      if (options.boxes === 'off')
        for (const { choices } of preview.splits) assert.ok(choices.every(c => !/bonus|boîte/i.test(c.detail)))
    }
  }
  const gallery = courseMapDetails(0, 73, calm)
  assert.match(gallery, /Temps calme/)
  assert.doesNotMatch(gallery, /undefined|NaN/)
})

test('event pacing reaches the finish, respects selected themes and never adds a disabled item', () => {
  for (const circuit of circuits.keys()) {
    const base = course({ circuit })
    assert.deepEqual(course({ circuit, ...calm }).schedule, [])
    for (const [variety, allowed] of [[undefined], ['skill', [1, 9, 10, 12]], ['speed', [0, 2, 4, 6, 7, 11]]]) {
      for (const events of ['rapid', 'rare']) {
        const track = course({ circuit, variety, events, boxes: 'off' })
        assert.deepEqual(track.rings, base.rings)
        const schedule = track.schedule
        assert.ok(schedule.at(-1).end >= raceTicks(maxLaps, track.length) - 12 * hz)
        for (const [i, e] of schedule.entries()) {
          if (allowed) assert.ok(allowed.includes(e.type))
          assert.ok(![3, 8, 13].includes(e.type))
          assert.deepEqual(e.card, base.schedule.find(o => o.type === e.type).card)
          if (!i) continue
          assert.notEqual(e.type, schedule[i - 1].type)
          const rest = e.start - schedule[i - 1].end
          assert.ok(events === 'rapid' ? rest === hz : rest >= 10 * hz && rest <= 12 * hz)
        }
      }
    }
  }
})

test('double boxes fill the shared inventory, friendly draws never attack and quiet races stay quiet', () => {
  const w = createGame(73, { boxes: 'double', gear: 'turbo', circuit: 0 }, [{}, {}])
  w.tick = 0
  w.players.length = 2
  for (const p of w.players) Object.assign(p, { x: p.id * 1.26 - .63, d: w.track.objects[0].d - 0.1, v: 50 })
  step(w, [])
  for (const p of w.players) assert.deepEqual([p.item, p.reserve, p.spare], [1, 1, 0])
  for (let seed = 0; seed < 24; seed++) {
    const team = createGame(seed, { gear: 'friendly' }, [{}])
    team.tick = 0
    team.track.schedule = [{ type: 3, start: 1, end: 5 }]
    step(team, [])
    for (const p of team.players) assert.ok(p.item && ![3, 4, 8, 10, tournis].includes(p.item))
  }
  const quiet = createGame(83, { ...calm, laps: 1, circuit: 0 }, [{}])
  quiet.tick = 0
  for (let i = 0; i < 900; i++) {
    step(quiet, [{ gas: 1 }])
    assert.equal(quiet.ball, null)
    assert.ok(quiet.players.every(p => !p.item && !p.reserve && !p.spare))
  }
})

test('only the host publishes rules, and the whole cup uses the approved settings', { timeout: 24000 }, async t => {
  const { finish } = raceClock(t)
  const { add } = await hostGrid(t)
  const options = { laps: 1, power: 2, playlist: [0, 1], direction: 'mirror', route: 'fixed' }
  const host = await add({ type: 'host', options })
  const { code } = await host.next('lobby')
  const guest = await add({ type: 'join', code, options: calm })
  assert.deepEqual((await guest.next('lobby')).options, cupRules(options))
  guest.send({ type: 'setup', options: calm, profile: { name: 'Ada' } })
  const before = await host.next('lobby', m => m.members[1]?.name === 'Ada')
  assert.deepEqual(before.options, cupRules(options))
  host.send({ type: 'setup', options: { ...options, ...calm } })
  const changed = await guest.next('lobby', m => m.revision === 1)
  assert.equal(canStart(changed), false)
  const approved = cupRules({ ...options, ...calm })
  assert.deepEqual(changed.options, approved)
  for (const [round, circuit] of options.playlist.entries()) {
    guest.send({ type: 'ready', value: true, revision: changed.revision })
    await host.next('lobby', m => m.revision === 1 && m.round === round + 1 && canStart(m))
    host.send({ type: 'start', revision: changed.revision })
    const start = await host.next('start')
    const other = await guest.next('start')
    assert.deepEqual(start.options, { ...approved, circuit })
    assert.deepEqual(start.options, other.options)
    assert.equal(start.seed, other.seed)
    if (!round) {
      await finish(host)
      await host.next('lobby', m => m.cup?.played === 1)
      host.send({ type: 'setup', options })
    }
  }
})
