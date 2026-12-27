import { test } from 'node:test'
import assert from 'node:assert/strict'
import { podium } from '../public/ceremony.js'
import { crossing, resultBoard } from '../public/contest-results.js'
import { createCup, prepareCup, scoreCup } from '../public/cup.js'
import { createGame, standings, step } from '../public/game.js'
import { pointsTable } from '../public/playlist.js'
import { snapshot, restore } from '../public/protocol.js'
import { raceMeter } from '../public/race-meter.js'
import { newReport } from '../public/race-report.js'
import { raceFormats } from '../public/race-rules.js'
import { cameraRoll, replayAt, showLength } from '../public/replay.js'
import { roomScreens } from '../public/rooms.js'
import { gas } from './race-fixture.js'

const race = (format, racers = 4) =>
  createGame(798, { format, racers, circuit: 0 }, Array.from({ length: racers }, () => ({})))

test('every format gives the same winners and replay places offline and over sparse snapshots', () => {
  for (const format of Object.keys(raceFormats)) {
    const start = () => createGame(772, { format, circuit: 0, laps: 1, racers: 5 }, [{}])
    const host = start(), client = start()
    const local = cameraRoll(host, [0]), remote = cameraRoll(client, [0])
    while (!host.done && host.tick < host.track.limit) {
      step(host, [gas])
      local.capture()
      if (!host.done && host.tick % 6) continue
      const packet = snapshot(host)
      if (host.done) packet.order = standings(host).map(p => p.id)
      restore(client, packet)
      remote.capture()
    }
    assert.ok(client.done, format)
    const a = resultBoard(host, [0]), b = resultBoard(client, [0])
    assert.equal(b.won, a.won, format)
    assert.deepEqual(b.champions.map(p => p.id), a.champions.map(p => p.id), format)
    const clips = remote.cut()
    assert.deepEqual(clips.map(c => c.place), local.cut().map(c => c.place), format)
    for (const clip of clips) {
      const shot = replayAt(client, clip, showLength)
      assert.equal(shot.world.players[clip.id].d, host.end)
    }
  }
})

test('ordinary formats retain photo finishes and never award an unfinished leader', () => {
  for (const format of ['classic', 'echo', 'potato', 'chaos']) {
    const w = race(format)
    w.done = true
    w.players[0].d = w.end - 1
    assert.equal(resultBoard(w, [0]).decided, false)
    Object.assign(w.players[0], { d: w.end, finish: 333.01 })
    Object.assign(w.players[1], { d: w.end, finish: 333 })
    const board = resultBoard(w, [0, 1])
    assert.equal(board.won, true)
    assert.equal(board.winner.id, 1)
    assert.equal(board.runnerUp.id, 0)
    assert.equal(board.champions.length, 1)
    const card = podium(board, '', '', 'P2')
    assert.equal(card.match(/class="companion"/g).length, 2)
    assert.ok(card.includes('P2'))
  }
})

test('Heist awards points before time, then obeys the authoritative order on a rounded tie', () => {
  const w = race('heist')
  w.done = true
  Object.assign(w.players[0], { d: w.end, finish: 1100 })
  Object.assign(w.players[1], { d: w.end, finish: 1100 })
  assert.equal(resultBoard(w, [0]).won, true)
  w.contest.score[2] = 2
  const winner = resultBoard(w, [2])
  assert.equal(winner.won, true)
  assert.equal(winner.winner.finish, 0)
  assert.equal(winner.tiebreak, false)
  w.contest.score.fill(0)
  const remote = race('heist')
  restore(remote, { ...snapshot(w), order: [1, 0, 3, 2] })
  assert.equal(resultBoard(remote, [0]).won, false)
  const tied = resultBoard(remote, [1])
  assert.equal(tied.won, true)
  assert.equal(tied.tiebreak.id, 1)
})

test('a sole survivor wins without a crossing and retirement is never a photo or a completed distance', () => {
  const w = race('elimination')
  const reel = cameraRoll(w, [0, 1])
  const report = raceMeter(newReport(), w)
  for (const tick of [900, 930, 960]) {
    w.tick = tick
    for (const p of w.players) p.d = w.end - 970 + tick
    if (tick === 960) for (const id of [0, 2, 3]) {
      w.players[id].finish = w.contest.out[id] = tick - id
    }
    reel.capture()
  }
  w.done = true
  assert.equal(resultBoard(w, [1]).won, true)
  assert.equal(resultBoard(w, [0]).won, false)
  assert.equal(crossing(w, w.players[0]), 0)
  assert.deepEqual(reel.cut(), [])
  const result = report.finish(w)
  assert.ok(result.progress < 100)
  assert.equal(result.finishMs, 0)
  // Crossing beside a just-retired kart must not turn it into a photo rival.
  w.players[1].finish = ++w.tick
  w.players[1].d = w.end
  reel.capture()
  const clips = reel.cut()
  assert.equal(clips.length, 1)
  assert.equal(clips[0].id, 1)
  assert.equal(clips[0].duel, undefined)
})

test('two partners crossing together share a replay place and keep historical scores and scenery', () => {
  const w = race('leapfrog')
  const reel = cameraRoll(w, [0, 1])
  w.living = [4, 7]
  for (let tick = 500; tick <= 560; tick += 2) {
    w.tick = tick
    w.living[0] = tick
    w.contest.score[0] = w.contest.score[1] = tick - 500
    for (const p of w.players) {
      p.d = w.end - 560 + tick
      if (tick === 560) p.finish = tick
    }
    reel.capture()
  }
  w.done = true
  const clips = reel.cut()
  assert.deepEqual(clips.map(c => [c.place, c.duel]), [[1, undefined], [1, undefined]])
  const { world } = replayAt(w, clips[0], 0)
  assert.deepEqual(world.living, [500, 7])
  assert.deepEqual(world.contest.score, [0, 0, 0, 0])
  assert.equal(world.format, 'leapfrog')
  assert.equal(w.contest.score[0], 60)
})

test('a zero-score tie breaks by team progress, with one equal trophy for every winning partner', () => {
  const w = race('leapfrog', 5)
  w.done = true
  for (const p of w.players) p.d = 300
  assert.equal(resultBoard(w, [1]).won, true)
  w.players[0].d += 20
  assert.equal(resultBoard(w, [0]).tiebreak.id, 1)
  w.players[1].d--
  const board = resultBoard(w, [4])
  assert.equal(board.won, true)
  assert.equal(board.runnerUp.id, 0)
  assert.deepEqual(board.champions.map(p => p.id), [2, 3, 4])
  const card = podium(board, '', '', 'P3')
  assert.equal(card.match(/class="champion winner"/g).length, 3)
  assert.ok(!card.includes('P3'))
  assert.ok(card.includes('Équipe 2'))
  w.players[4].bot = true
  assert.equal(resultBoard(w, [4]).won, false)
})

test('a tied team cup uses last-round countback and preserves the original rewards in the lobby', () => {
  const cup = createCup({ playlist: [0, 0], format: 'leapfrog' }, 456)
  let board
  for (const firstTeam of [true, false]) {
    const w = race('leapfrog', 5)
    prepareCup(cup, w)
    w.done = true
    w.order = firstTeam ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0]
    assert.ok(scoreCup(cup, w))
    board = resultBoard(w, [3], cup)
    assert.equal(board.won, !firstTeam)
  }
  assert.equal(board.winner.points, board.runnerUp.points)
  assert.deepEqual(board.overall.map(p => p.place), [1, 1, 1, 2, 2])
  const ui = roomScreens(Object.fromEntries(
    ['button', 'action', 'icon', 'avatar', 'course', 'details'].map(key => [key, () => ''])
  ))
  const room = {
    code: 'TEST5', round: 3, cup, options: { racers: 8, circuit: 0 },
    members: [{ id: 21, slot: 3, name: 'A' }],
  }
  const lobby = ui.lobby({ room, me: 21, panel: 'vote' })
  assert.match(lobby, /<b>Équipe 2<\/b>/)
  assert.equal(lobby.match(/data-rank="1"/g).length, 3)
  const rewards = pointsTable(5, 'leapfrog')
  assert.equal(rewards.match(/<td>/g).length, 2)
  assert.ok(lobby.includes(rewards))
})
