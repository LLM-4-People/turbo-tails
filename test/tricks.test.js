import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { restore, snapshot } from '../public/protocol.js'
import { cars, hoverHeight, hz } from '../public/track.js'
import { clearTrick, trickCue, trickPose } from '../public/tricks.js'
import { gas, run, mirrorPilot } from './race-fixture.js'

const tap = { ...gas, drift: true }
const still = { pitch: 0, roll: 0, yaw: 0, rise: 0, side: 0 }

function runway({ type = 'ramp', car = 0, skin = 0, lunar = false } = {}) {
  const w = createGame(473, { circuit: 0, power: 1 }, [{ car, skin }])
  w.tick = 10
  w.players.length = 1
  w.track.bend.fill(0)
  w.track.height.fill(0)
  w.track.weather = w.track.perils = w.track.voyages = w.track.forks = w.track.zones = w.track.rings = w.track.gaps = w.track.tunnels = []
  w.track.schedule = lunar ? [{ start: 0, end: 300, type: 2 }] : []
  w.track.objects = type ? [{ type, d: 100.1, x: 0 }] : []
  w.nextBall = 999
  Object.assign(w.players[0], { d: 100, x: 0, v: 56 })
  return w
}

test('fresh drift press earns one landing turbo, with a larger reward at the apex', () => {
  for (const skin of [0, 1, 6]) {
    const launch = runway({ skin })
    const start = run(launch, 1)
    const base = run(structuredClone(launch), start.air)
    for (const fraction of [0.12, 0.45, 0.78]) {
      const w = structuredClone(launch)
      const p = run(w, Math.round(fraction * start.air) - 1)
      const cue = trickCue(p)
      if (fraction === 0.78) assert.equal(cue, null)
      else {
        assert.ok(cue.progress < 1 && !cue.held)
        assert.equal(cue.perfect, fraction === 0.45)
      }
      run(w, 1, tap)
      if (cue) assert.equal(p.fx, 'trick')
      assert.equal(trickCue(p), null)
      while (p.jump > 1) run(w, 1, p.jump % 2 ? gas : tap)
      assert.equal(p.boost, 21)
      run(w, 1)
      assert.equal(p.landing, w.tick)
      assert.equal(p.boost, base.boost + (cue ? (cue.perfect ? hz : hz / 2) : 0))
      assert.equal(p.fx, cue ? (cue.perfect ? 'perfect' : 'stunt') : base.fx)
      assert.equal(p.trick, 0)
      const value = p.boost
      assert.equal(run(w, 1).boost, value - 1)
    }
  }
})

test('holding drift through takeoff never auto-triggers a roll and releasing re-arms the tap', () => {
  const w = runway({ type: 'geyser' })
  const p = run(w, 12, tap)
  assert.ok(trickCue(p).held)
  const clone = structuredClone(w)
  const noTap = run(clone, p.jump, tap)
  assert.equal(noTap.fx, 'jump')
  run(w, 8)
  assert.ok(trickCue(p).perfect && !trickCue(p).held)
  run(w, 1, tap)
  run(w, p.jump)
  assert.equal(p.fx, 'perfect')
  assert.equal(p.boost, noTap.boost + hz)
})

test('flat roads, item jumps and gliders do not offer a ramp trick', () => {
  for (const item of [0, 5, 9, 11]) {
    const w = runway({ type: null })
    w.players[0].item = item
    const p = run(w, 1, { ...gas, use: true })
    assert.equal(trickCue(p), null)
    run(w, 12, tap)
    assert.ok(!p.twist && !p.trick)
    assert.equal(Boolean(p.jump), Boolean(item))
  }
  const w = runway()
  const p = run(w, 1)
  assert.ok(trickCue(p))
  w.track.rings = [{ type: 'ring', index: 0, d: p.d + 0.2, x: 0 }]
  run(w, 1)
  assert.equal(p.rings, 1)
  assert.equal(trickCue(p), null)
  run(w, 14, tap)
  assert.ok(p.glide >= 0 && !p.twist && !p.trick)
})

test('a mid-roll jump item catches the current height and pays the trick only at touchdown', () => {
  for (const item of [5, 9, 11]) {
    const w = runway()
    const p = run(w, 20)
    run(w, 1, tap)
    run(w, 7)
    const expected = structuredClone(w)
    run(expected, 1)
    p.item = item
    run(w, 1, { ...gas, use: true })
    const other = expected.players[0]
    assert.ok(!p.item && p.jump >= other.jump)
    assert.ok(Math.abs(hoverHeight(p) - hoverHeight(other)) < 0.12)
    assert.deepEqual(trickPose(p, w.tick), trickPose(other, expected.tick))
    assert.equal(trickCue(p), null)
    run(w, p.jump - 1, tap)
    assert.equal(p.boost, 21)
    run(w, 1)
    assert.equal(p.fx, 'perfect')
    assert.equal(p.boost, 20 + hz)
  }
})

test('an opening wing catches a barrel roll without snapping it upright or granting a second tap', () => {
  const w = runway()
  const p = run(w, 20)
  run(w, 4, tap)
  const noGate = structuredClone(w)
  w.track.rings = [
    { type: 'ring', index: 0, d: p.d + 0.1, x: 0 },
    { type: 'ring', index: 1, d: p.d + 45, x: 0.95 },
  ]
  run(w, 1)
  run(noGate, 1)
  assert.equal(p.rings, 1)
  assert.ok(p.glide > 0)
  assert.deepEqual(trickPose(p, w.tick), trickPose(noGate.players[0], noGate.tick))
  run(w, 29)
  assert.ok(p.jump > 0 && !trickCue(p))
  assert.deepEqual(trickPose(p, w.tick), still)
  while (p.jump) run(w, 1, p.jump % 2 ? gas : tap)
  assert.equal(p.fx, 'perfect')
  assert.equal(p.boost, hz)
})

test('a cancelled flight does not bank a reward or a rotation for the next jump', () => {
  const w = runway()
  const p = run(w, 21)
  run(w, 5, tap)
  assert.notDeepEqual(trickPose(p, w.tick), still)
  clearTrick(p)
  assert.deepEqual(trickPose(p, w.tick), still)
  run(w, p.jump)
  assert.equal(p.boost, 20)
  p.item = 5
  run(w, 1, { ...gas, use: true })
  assert.equal(trickCue(p), null)
})

test('the timing cue agrees with every possible tap and survives a network update', () => {
  for (const lunar of [false, true]) {
    const w = runway({ lunar })
    const p = run(w, 1)
    while (p.jump > 1) {
      const cue = trickCue(p)
      const copy = structuredClone(w)
      const q = run(copy, 1, tap)
      assert.equal(q.fx === 'trick', Boolean(cue))
      if (cue) {
        assert.equal(cue.perfect, cue.progress >= cue.start && cue.progress <= cue.end)
        assert.equal(run(copy, q.jump).fx, cue.perfect ? 'perfect' : 'stunt')
      }
      run(w, 1)
    }
    const flip = runway({ lunar })
    const racer = run(flip, 1)
    run(flip, Math.floor(racer.air / 2))
    run(flip, 1, tap)
    run(flip, 5)
    const peer = runway({ lunar })
    restore(peer, snapshot(flip))
    const mirror = peer.players[0]
    assert.deepEqual(trickPose(mirror, peer.tick), trickPose(racer, flip.tick))
    run(peer, mirror.jump)
    run(flip, racer.jump)
    assert.equal(mirror.fx, 'perfect')
    assert.equal(mirror.boost, racer.boost)
  }
})

test('all karts roll in the tapped direction and level out before touchdown, even on double rolls', () => {
  const signatures = new Set()
  for (const car of cars.keys())
    for (const steer of [-1, 1])
      for (const lunar of [false, true]) {
        const w = runway({ car, lunar, skin: lunar ? 1 : 0 })
        const p = run(w, 1)
        run(w, Math.floor(p.air * 0.4))
        run(w, 1, { ...tap, steer })
        assert.deepEqual(trickPose(p, w.tick), still)
        let angle = 0
        while (p.jump > 0) {
          run(w, 1)
          const pose = trickPose(p, w.tick)
          if (p.jump <= 2) assert.deepEqual(pose, still)
          else {
            assert.equal(Math.sign(pose.roll), -steer)
            assert.ok(Math.abs(pose.roll) > angle && pose.rise > 0)
            angle = Math.abs(pose.roll)
          }
          if (w.tick - p.spinAt === 6 && steer > 0 && !lunar) {
            assert.deepEqual(trickPose({ ...p, spinAt: -6 }, 0), pose)
            signatures.add(angle)
          }
        }
        assert.ok(Math.abs(angle - (lunar ? 4 : 2) * Math.PI) < 0.16)
      }
  assert.equal(signatures.size, cars.length)
})

test('rivals earn tricks using exactly the inputs available to the other seat', () => {
  const outcomes = new Set()
  for (let seed = 1; seed <= 24; seed++) {
    const w = runway()
    w.seed = seed
    w.pace = 850
    w.level = seed % 3
    const p = w.players[0]
    p.bot = true
    w.players.push({ ...p, id: 1, d: -20, v: 0, bot: false })
    const { advance } = mirrorPilot(w, p)
    do {
      advance()
    } while (p.jump)
    outcomes.add(p.fx)
  }
  assert.deepEqual(outcomes, new Set(['jump', 'stunt', 'perfect']))
})
