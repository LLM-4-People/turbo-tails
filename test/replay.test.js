import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { dizzyTicks, tossTicks } from '../public/fizz.js'
import { cameraRoll, lastPass, replayAt, showLength, motionLength } from '../public/replay.js'
import { circuits, hz, roadHalfWidth } from '../public/track.js'
import { channel, junction, leave, express, scenic, sky, water } from '../public/branches.js'

test('the replay preserves separate finishes, uses bounded storage and never mutates results', () => {
  const w = createGame(345, { circuit: 3 }, [{}, {}])
  const recorder = cameraRoll(w, [0, 1])
  const count = 620
  for (let tick = 1; tick <= count; tick++) {
    w.tick = tick
    for (const i of [0, 1]) {
      const p = w.players[i]
      const stop = i ? count : 201
      if (tick <= stop) {
        p.d = w.end - stop + tick
        p.x = 0.1 * Math.sin(tick / 32)
        if (tick === stop) p.finish = tick - 0.3
      }
    }
    recorder.capture()
  }
  const clips = recorder.cut()
  assert.equal(clips.length, 2)
  const final = structuredClone(w)
  for (const reel of clips) {
    assert.ok(reel.frames.length <= 64)
    assert.equal(reel.frames.at(-1).players[reel.id].d, w.end)
    let last = 0
    for (let j = 0; j <= 240; j++) {
      const shot = replayAt(w, reel, (showLength * j) / 240)
      const r = shot.world.players[reel.id]
      assert.ok(!r.finish && r.d >= last && r.d <= w.end)
      last = r.d
      if (j === 0) assert.ok(w.end - last > hz * 1.9)
      if (j === 240) assert.equal(shot.world.tick, reel.finish)
    }
    assert.equal(last, w.end)
  }
  assert.deepEqual(w, final)
})

test('sparse online samples interpolate at the crossing tick and an incomplete race has no replay', () => {
  const w = createGame(121, { circuit: 4 }, [{}, {}, {}])
  const p = w.players[2]
  const recorder = cameraRoll(w, [2])
  // Remote drivers still on their voyage must glide between sparse samples.
  const rivals = w.players.slice(0, 2)
  assert.deepEqual(recorder.cut(), [])
  for (w.tick = 800; w.tick <= 920; w.tick += 4) {
    for (const r of rivals) {
      const f = w.track.voyages.find((v) => v.kind === [sky, water][r.id])
      Object.assign(r, {
        route: f.kind,
        d: f.start + 80 + (w.tick - 800) * 0.5,
        altitude: (w.tick - 800) / 120,
        climb: 1 - (w.tick - 800) / 120,
      })
    }
    p.d = w.end - 920 + w.tick
    if (w.tick === 920) p.finish = 918.25
    recorder.capture()
  }
  const [clip] = recorder.cut()
  assert.equal(clip.frames.length, 31)
  const { world } = replayAt(w, clip, motionLength * 0.5)
  for (const r of world.players.slice(0, 2)) {
    assert.ok(Math.abs(r.altitude - (world.tick - 800) / 120) < 1e-9)
    assert.ok(Math.abs(r.climb - (1 - (world.tick - 800) / 120)) < 1e-9)
  }
  const frame = replayAt(w, clip, showLength)
  assert.equal(frame.id, 2)
  assert.equal(frame.world.players[2].d, w.end)
  assert.equal(frame.world.tick, p.finish)
})

test('sparse replay preserves the launch, target switch, impact and target finish', () => {
  const w = createGame(818, {}, [{}, {}, {}])
  const recorder = cameraRoll(w, [0])
  const [source, first, second] = w.players
  const launch = 808, hit = launch + tossTicks, again = hit + 2, crossing = again + 12.25
  const duration = dizzyTicks(first)
  for (w.tick = 800; w.tick <= 920; w.tick += 4) {
    // One gap straddles both the first impact and a second throw.
    if (w.tick === hit) continue
    for (const p of [source, first, second]) p.d = w.end - 920 + w.tick
    source.target = w.tick >= launch && w.tick < hit ? 2 : w.tick >= again && w.tick < crossing ? 3 : 0
    source.lob = source.target ? tossTicks + (source.target === 2 ? launch : again) - w.tick : 0
    first.dizzy = w.tick >= hit ? duration + hit - w.tick : 0
    if (w.tick >= crossing) Object.assign(second, { finish: crossing, d: w.end })
    if (w.tick === 920) source.finish = w.tick
    recorder.capture()
  }
  const [clip] = recorder.cut()
  for (let n = 360; n >= 0; n--) {
    const { world } = replayAt(w, clip, motionLength * n / 360)
    const { tick } = world
    const [a, b] = world.players
    const target = tick < launch ? 0 : tick < hit ? 2 : tick < again ? 0 : tick < crossing ? 3 : 0
    assert.equal(a.target, target)
    assert.equal(a.lob, target ? (target === 2 ? hit : again + tossTicks) - tick : 0)
    assert.equal(b.dizzy, tick < hit ? 0 : hit + duration - tick)
  }
})

test('odd server snapshots keep the complete window, including sparse packets before a merge', () => {
  for (const route of [express, scenic])
    for (const laps of [1, 2, 3, 5]) {
      const w = createGame(80 + laps, { circuit: laps === 5 ? circuits.length - 1 : laps, laps }, [{}])
      const p = w.players[0]
      const fork = w.track.forks.at(-1)
      const recorder = cameraRoll(w, [0])
      const finish = 981.6
      const seam = finish - (w.end - fork.end)
      Object.assign(p, { route, v: hz, x: -0.24 })
      for (w.tick = 821; w.tick <= 985; w.tick += 4) {
        p.d = Math.min(w.end, w.end + w.tick - finish)
        if (p.route && w.tick >= seam) leave(p, fork)
        if (w.tick > finish) p.finish = finish
        recorder.capture()
        recorder.capture()
      }
      const [clip] = recorder.cut()
      assert.equal(clip.frames.length, 32)
      assert.equal(replayAt(w, clip, 0).world.tick, finish - hz * 2)
      const before = clip.frames.findLast((f) => f.tick < seam).players[0]
      const after = clip.frames.find((f) => f.tick >= seam).players[0]
      let last
      for (let i = 0; i <= 360; i++) {
        const reel = replayAt(w, clip, (i * motionLength) / 360)
        const r = reel.world.players[0]
        assert.equal(r.route, junction(w.track, r.d) ? route : 0)
        assert.ok(Math.abs(r.d - w.end + finish - reel.world.tick) < 1e-9)
        assert.ok(Math.abs(r.x - (r.route ? before.x : after.x)) < 1e-9)
        if (Math.abs(r.d - fork.end) < 2) {
          const q = channel(fork, r.d, route)
          const x = r.route ? q.center + r.x * q.scale * roadHalfWidth : r.x * roadHalfWidth
          if (last) {
            assert.ok(Math.abs(last.x - x) < 0.05)
            assert.ok(Math.abs(last.side - reel.shot.side) < 0.1)
          }
          last = { x, side: reel.shot.side }
        }
      }
      assert.ok(last)
    }
})

test('a crossing between packets keeps both karts in shot with the confirmed photo margin', () => {
  const w = createGame(5, { circuit: 0 }, [{}, {}])
  const recorder = cameraRoll(w, [0, 1])
  const times = [723.201, 723.812]
  for (w.tick = 600; w.tick <= 724; w.tick += 4) {
    times.forEach((finish, id) => {
      Object.assign(w.players[id], {
        v: hz,
        x: id ? 0.86 : -0.86,
        finish: w.tick >= finish ? finish : 0,
        d: Math.min(w.end, w.end + w.tick - finish),
      })
    })
    recorder.capture()
  }
  const [ahead, behind] = recorder.cut()
  assert.equal(ahead.place, 1)
  assert.equal(ahead.duel.id, 1)
  assert.equal(behind.duel.id, 0)
  assert.equal(behind.duel.gap, -ahead.duel.gap)
  assert.ok(Math.abs(ahead.duel.gap - (times[1] - times[0]) / hz) < 1e-9)
  const crossing = replayAt(w, ahead, motionLength)
  assert.ok(crossing.world.players[1].d < w.end)
  assert.equal(crossing.world.players[0].salute, 1)
  assert.equal(replayAt(w, ahead, 0).world.players[0].salute, undefined)
  assert.equal(w.players[0].salute, undefined)
  const final = replayAt(w, behind, showLength, 390 / 844)
  const [first, second] = final.world.players
  assert.equal(first.finish, 0)
  assert.ok(first.d > w.end && first.d < w.end + 1)
  assert.equal(second.d, w.end)
  assert.equal(second.salute, undefined)
  assert.equal(final.world.tick, times[1])
  assert.equal(final.shot.side, 0)
  assert.equal(final.shot.shutter, 0)
  assert.equal(replayAt(w, behind, 0).shot.shutter, 1)
  assert.ok(final.shot.rear <= 12.6)
  assert.deepEqual(final.shot, replayAt(w, behind, motionLength, 390 / 844).shot)
  assert.equal(w.players[0].d, w.end)
})

test('a nearby kart short of the line never gets a guessed finish time', () => {
  const w = createGame(72, { circuit: 4 }, [{}])
  const recorder = cameraRoll(w, [0])
  for (w.tick = 600; w.tick <= 726; w.tick++) {
    w.players[0].d = w.end + w.tick - 726
    w.players[1].d = w.players[0].d - 0.01
    if (w.tick === 726) w.players[0].finish = w.tick
    recorder.capture()
  }
  const [clip] = recorder.cut()
  assert.equal(clip.duel, undefined)
  assert.equal(clip.place, 1)
})

test('the director seeks the last visible pass under the eased clock, excluding rescues and retirements', () => {
  const w = createGame(21, { circuit: 1, format: 'elimination' }, [{}])
  const film = cameraRoll(w, [0])
  for (w.tick = 0; w.tick <= 124; w.tick += 4) {
    const [p, q, r, s] = w.players
    p.d = w.end + w.tick - 124
    q.d = p.d + (30 - w.tick) / 2
    r.d = p.d + (89 - w.tick) / 2
    s.d = p.d + (110 - w.tick) / 2
    if (w.tick >= 108) w.contest.out[s.id] = s.finish = 108
    if (w.tick === 124) p.finish = 124
    film.capture()
  }
  const [clip] = film.cut()
  const pose = () => replayAt(w, clip, lastPass(clip)).world
  assert.ok(Math.abs(pose().tick - 89) < 0.004)
  for (const frame of clip.frames) frame.players[2].rescue = 1
  assert.ok(Math.abs(pose().tick - 30) < 0.004)
  for (const frame of clip.frames) frame.players[1].route = water
  assert.equal(lastPass(clip), undefined)
})

test('a pass inside the last network packet and both duel cameras preserve the actual crossing', () => {
  const w = createGame(12, { circuit: 7 }, [{}, {}])
  const film = cameraRoll(w, [0])
  for (w.tick = 80; w.tick <= 124; w.tick += 4) {
    for (const p of w.players.slice(0, 2)) {
      const finish = 122 + p.id
      p.d = w.end - Math.max(0, finish - w.tick) * (p.id ? 0.5 : 1)
      if (w.tick >= finish) p.finish = finish
    }
    film.capture()
  }
  const [clip] = film.cut()
  const initial = structuredClone(clip)
  const moment = lastPass(clip)
  assert.ok(Math.abs(replayAt(w, clip, moment).world.tick - 121) < 0.002)
  for (const aspect of [390 / 844, 16 / 9]) {
    const original = replayAt(w, clip, motionLength, aspect)
    for (const angle of [1, 2]) {
      const reel = replayAt(w, clip, motionLength, aspect, angle)
      assert.deepEqual(reel.world.players, original.world.players)
      assert.notEqual(reel.shot.side, original.shot.side)
      assert.ok(reel.shot.eye > original.shot.eye && reel.shot.zoom < original.shot.zoom)
      assert.ok(Object.values(reel.shot).every(Number.isFinite))
    }
  }
  assert.deepEqual(clip, initial)
})
