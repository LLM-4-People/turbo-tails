import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join, leave, paths, express } from '../public/branches.js'
import {
  cameraCenter,
  chaseMotion,
  linePan,
  pivot,
  riderLine,
} from '../public/channels.js'
import { shot } from '../public/flyover.js'
import { createGame } from '../public/game.js'
import { cameraRoll, finishCoast, motionLength, replayAt, showLength } from '../public/replay.js'
import { circuits, clamp, hoverHeight, hz, roadHalfWidth } from '../public/track.js'

const same = (a, b, limit = 1e-6) => assert.ok(Math.abs(a - b) < limit, `${a} vs ${b}`)

test('both split cranes settle into their actual chase view', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(53 + circuit, { circuit }, [{}, {}], true)
    const left = shot(w, 0.68, 0, true)
    const right = shot(w, 0.68, 1, true)
    assert.ok(left.grid && right.grid && left.x < 0 && right.x > 0)
    for (const p of w.players) {
      const finale = shot(w, 1, p.id, p.id < 2)
      assert.equal(finale.seat, p.id)
      same(finale.d, p.d)
      same(finale.x, p.x)
      same(finale.land, 1)
      assert.ok(shot(w, 0.85, p.id).d < finale.d)
    }
  }
})

test('crossing either road fork or transformation keeps the chase pivot and look-ahead continuous', () => {
  for (const circuit of circuits.keys()) {
    const w = createGame(101 + circuit, { circuit }, [{}])
    const { track } = w
    const p = w.players[0]
    for (const f of [...track.forks, ...track.voyages])
      for (const route of paths(f)) {
        for (const offset of [0.13, 0.32, 0.54, 0.91]) {
          p.x = offset * (route === express ? f.side : -f.side)
          p.d = f.start
          const approach = pivot(p)
          join(p, f, p.x)
          assert.equal(p.route, route)
          same(approach, pivot(p, riderLine(track, p)))
          for (const edge of [f.start, f.end - 1e-6]) {
            p.d = edge
            const line = riderLine(track, p)
            same(linePan(line, 42), 0)
            same(line.slope, 0)
          }
          const merge = pivot(p, riderLine(track, p))
          leave(p, f)
          same(merge, pivot(p))
        }
      }
  }
})

test('a boost and a steering reversal ease in simulation time with independent histories', () => {
  const views = new WeakMap()
  const p = { v: 60, boost: 0, lateral: -1 }
  const rival = { ...p }
  const prior = { ...chaseMotion(p, views, 1) }
  Object.assign(p, { boost: 60, lateral: 1 })
  const target = chaseMotion(p)
  const attack = { ...chaseMotion(p, views, 2) }
  for (const key of ['zoom', 'pan']) {
    assert.ok(attack[key] > prior[key] && attack[key] < target[key])
    same(chaseMotion(rival, views, 2)[key], prior[key])
    same(chaseMotion(p, views, 2)[key], attack[key])
  }
  let next
  for (let i = 3; i <= 7; i++) next = chaseMotion(p, views, i)
  Object.assign(rival, p)
  const slow = chaseMotion(rival, views, 8)
  same(next.zoom, slow.zoom)
  same(next.pan, slow.pan)
})

test('a sparse replay follows the real takeoff and touchdown rather than switching midway between packets', () => {
  const w = createGame(5, { circuit: 2, laps: 1 }, [{ skin: 1 }])
  const p = w.players[0]
  const tape = cameraRoll(w, [0])
  const start = 129,
    air = 47
  for (w.tick = 100; w.tick <= 220; w.tick += 6) {
    const elapsed = w.tick - start
    Object.assign(p, {
      d: w.end - (220 - w.tick) * 0.2,
      air,
      jump: elapsed >= 0 && elapsed < air ? air - elapsed : 0,
      finish: w.tick === 220 ? 220 : 0,
    })
    tape.capture()
  }
  const [clip] = tape.cut()
  for (let i = 0; i <= 240; i++) {
    const { world } = replayAt(w, clip, (motionLength * i) / 240)
    const elapsed = world.tick - start
    same(world.players[0].jump, elapsed >= 0 && elapsed < air ? air - elapsed : 0)
  }
})

test('a side-by-side finish with a three metre gap stays framed in portrait on both renderers', () => {
  const w = createGame(56, { circuit: 5, laps: 1 }, [{ skin: 1 }, {}])
  const tape = cameraRoll(w, [0, 1])
  for (w.tick = 600; w.tick <= 724; w.tick++) {
    for (const p of w.players.slice(0, 2)) {
      const finish = 720 + 3 * p.id
      Object.assign(p, {
        v: hz,
        x: p.id ? 0.91 : -0.91,
        d: Math.min(w.end, w.end + w.tick - finish),
        finish: w.tick >= finish ? finish : 0,
      })
    }
    tape.capture()
  }
  const [clip] = tape.cut()
  const viewport = (720 * 390) / 844
  const { shot, world } = replayAt(w, clip, motionLength, viewport / 720)
  assert.equal(shot.side, 0)
  for (const lens of [318, 330]) {
    const focal = lens * shot.zoom
    const center = cameraCenter(world.players[0], null, null, shot, focal, viewport)
    for (const p of world.players.slice(0, 2)) {
      const edge =
        ((Math.abs(center - p.x * roadHalfWidth) + 2.24) * focal) / (shot.rear + p.d - w.end - 1.8)
      assert.ok(edge < viewport / 2)
    }
  }
  const p = w.players[0]
  same(finishCoast(p, p.finish), 0)
  same(finishCoast(p, p.finish + hz * 0.5), hz * 0.5 * (1 - 0.14 * 0.5))
  same(finishCoast(p, p.finish + 3 * hz), finishCoast(p, p.finish + 2 * hz))
  assert.equal(p.d, w.end)
})

test('the photo framing holds tall ears and rear tyres inside the picture on the ground and in the air', () => {
  const margin = 720 * 0.088
  for (const seed of [11, 12, 13]) {
    const w = createGame(seed, { circuit: seed % 6, laps: 1 }, [{ skin: 1 }])
    const p = w.players[0]
    const tape = cameraRoll(w, [0])
    const finish = 240
    for (w.tick = finish - 2 * hz; w.tick <= finish; w.tick += 2) {
      Object.assign(p, {
        x: 0.38,
        v: 16,
        d: w.end - (finish - w.tick) * 0.25,
        finish: w.tick === finish ? finish : 0,
        air: 210,
        jump: finish - w.tick <= 105 ? 105 + finish - w.tick : 0,
      })
      tape.capture()
    }
    const [clip] = tape.cut()
    for (const aspect of [9 / 16, 1, 16 / 9, 2.3]) {
      const opening = replayAt(w, clip, 0, aspect).shot
      assert.notDeepEqual(opening, replayAt(w, clip, motionLength, aspect).shot)
      let before
      for (let i = 0; i <= 180; i++) {
        const { world, shot } = replayAt(w, clip, (motionLength * i) / 180, aspect)
        const kart = world.players[0]
        const eye = shot.eye - 0.21 * hoverHeight(kart)
        const focal = clamp(aspect * 720 * 0.73, 330, 634) * shot.zoom
        assert.ok(shot.horizon + ((eye - 4.15) * focal) / (shot.rear - 0.36) > margin)
        assert.ok(shot.horizon + ((eye + 0.1) * focal) / (shot.rear - 1.46) < 720 - margin)
        if (i === 180) {
          same(shot.horizon, before.horizon, 0.03)
          same(shot.eye, before.eye, 0.001)
          assert.deepEqual(shot, replayAt(w, clip, showLength, aspect).shot)
        }
        before = shot
      }
    }
  }
})
