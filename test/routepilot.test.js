import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botInput } from '../public/pilot.js'
import { cleanInput, createGame, step } from '../public/game.js'
import { restore, snapshot } from '../public/protocol.js'
import { circuits, hz, tournis } from '../public/track.js'
import { jetHeight, jetLift, sky, streamGoal, water } from '../public/branches.js'
import { tossTicks } from '../public/fizz.js'
import { mirrorPilot, use } from './race-fixture.js'

function setup(kind, circuit = 0) {
  const w = createGame(1803 + circuit, { circuit, level: 2, power: 2, laps: 3 }, [{}])
  w.players.length = 2
  w.pace = 750
  w.tick = hz * 3 - 1
  w.nextBall = Infinity
  w.track.schedule = []
  const f = w.track.voyages.find(f => f.kind === kind)
  const [rival, p] = w.players
  Object.assign(p, { x: 0, d: f.start - 3, v: 68 })
  return { w, f, p, rival }
}

test('air and underwater pilots use the same controls, vertical motion and pickups as a human seat', () => {
  let climbed = false, dived = false, earned = 0
  for (const kind of [sky, water]) {
    for (const circuit of circuits.keys()) {
      const { w, p, f } = setup(kind, circuit)
      const { advance } = mirrorPilot(w, p)
      let charged = false
      for (let i = 0; p.d < f.end && i < Math.max(10, (f.end - f.start) / 45) * hz; i++) {
        const input = advance()
        assert.deepEqual(cleanInput(input), input)
        assert.ok(!input.brake || !input.drift)
        if (kind === sky && p.route === sky) {
          climbed ||= p.altitude > 0.35
          dived ||= p.altitude < -0.35
          charged ||= p.stream === streamGoal
        }
      }
      assert.ok(p.d >= f.end && !p.route && !p.rescue)
      assert.equal(p.trim, 0)
      assert.ok(p.landing && p.landing <= w.tick && !p.air && !p.jump)
      if (kind === water) assert.ok(p.boxD > f.start && p.boxD < f.end)
      if (charged) earned++
    }
  }
  assert.ok(climbed && dived && earned >= circuits.length / 2)
})

test('pilots use the visible jet height, release once charged and coast through the target', () => {
  // Short flights can end before the jet reaches both extremes.
  const responses = new Set()
  for (const circuit of circuits.keys()) {
    const { w, p, f } = setup(sky, circuit)
    p.route = sky
    p.stream = streamGoal - 8
    p.v = 48
    for (let d = f.start + 42; d < f.end - 42; d++) {
      p.d = d
      const lift = jetLift(f, d, w.tick)
      if (Math.abs(lift) < jetHeight) continue
      const input = botInput(w, p)
      assert.equal(input.drift, lift > 0)
      assert.equal(input.brake, lift < 0)
      responses.add(Math.sign(lift))
    }
    p.stream = streamGoal
    p.altitude = 1.1
    p.climb = -7
    const input = botInput(w, p)
    assert.ok(!input.brake && !input.drift)
  }
  assert.equal(responses.size, 2)
})

test('a diving rival takes a higher or lower line to pass only a nearby slower kart', () => {
  const { w, f, p, rival } = setup(water)
  Object.assign(p, { d: f.start + 92, route: water, terrain: 0 })
  Object.assign(rival, { d: p.d + 12, route: water, x: p.x, v: p.v - 9 })
  const motion = () => {
    const { brake, drift } = botInput(w,p)
    return Number(drift) - Number(brake)
  }
  assert.equal(motion(), 1)
  // A restored client holds the committed climb until the next decision,
  // even if another kart has moved in the meantime.
  const restored = setup(water)
  restore(restored.w, JSON.parse(JSON.stringify(snapshot(w))))
  restored.rival.d += 90
  restored.w.tick++
  assert.equal(botInput(restored.w, restored.p).drift, true)
  rival.altitude = 0.6
  assert.equal(motion(), -1)
  // A faster closing time takes priority, even for a higher seat id.
  const close = { ...rival, id: 2, d: p.d + 7, altitude: 0 }
  w.players.push(close)
  assert.equal(motion(), 1)
  w.players.pop()
  rival.v = p.v + 1
  assert.equal(motion(), 0)
  rival.v = p.v - 9
  rival.d = p.d + 88
  assert.equal(motion(), 0)
  rival.d = p.d + 12
  rival.rescue = 74
  assert.equal(motion(), 0)
})

test('a visible damage gauge can trigger a held defence after the usual reaction delay', () => {
  const { w, p } = setup(water)
  Object.assign(p, { d: 0, x:0, item:2, exposure:20 })
  w.track.schedule = w.track.objects = []
  w.level = 0
  assert.equal(botInput(w,p).use, false)
  w.level = 2
  assert.equal(botInput(w,p).use, true)
  p.activeSince = w.tick - 1
  assert.equal(botInput(w,p).use, false)
  p.activeSince = 0
  p.exposure = 0
  assert.equal(botInput(w,p).use, false)
})

test('cautious pilots prefer level flight until a partial charge is worth pursuing', () => {
  const { w, f, p } = setup(sky)
  w.level = 0
  w.pace = 500
  Object.assign(p, { style: -1, route: sky, v: 47 })
  p.d = f.start + 42
  while (Math.abs(jetLift(f,p.d,w.tick)) < jetHeight && p.d < f.end-65) p.d++
  assert.ok(p.d < f.end-65)
  const first = botInput(w,p)
  assert.ok(!first.brake && !first.drift)
  p.stream = streamGoal * .93
  const second = botInput(w,p)
  assert.ok(second.brake || second.drift)
})

test('pilots notice an incoming bottle from either direction after a delay and use the same shield as a human', () => {
  for (const side of [-1, 1]) for (const [level, delay] of [30, 18, 12].entries()) {
    const { w, p, rival } = setup(water)
    w.level = level
    // Finish the flight before human driving changes the adaptive pace.
    w.tick = 3 * hz - tossTicks - 2
    w.track.objects = []
    w.track.height.fill(0)
    Object.assign(p, { d: 80, v: 0, item: 2 })
    Object.assign(rival, { d: p.d + side * 31, v: side > 0 ? 50 : 0, item: tournis })
    step(w, [use])
    assert.equal(rival.lob, tossTicks)
    const { advance } = mirrorPilot(w, p)
    for (let i = 0; i < tossTicks; i++) assert.equal(advance().use, i === delay)
    assert.ok(p.immune && !p.shield && !p.item && !p.dizzy)
  }
})

test('a bottle warning cannot bypass item readiness, waste cover or trigger an unsafe jump', () => {
  const { w, p, rival } = setup(water)
  w.track.objects = []
  Object.assign(p, { d: 80, item: 2, boost: 45 })
  Object.assign(rival, { d: 40, lob: 10 })
  const reacts = () => botInput(w, p).use
  assert.equal(reacts(), false)
  rival.target = p.id + 1
  assert.ok(reacts())
  for (const [key, value] of [['activeSince', w.tick - 1], ['stun', 3], ['jump', 11], ['shield', 11], ['immune', -11]]) {
    p[key] = value
    assert.equal(reacts(), false)
    p[key] = 0
  }
  p.item = 6
  assert.ok(reacts())
  w.track.bend.fill(.9)
  for (const item of [5, 9, 11]) {
    p.item = item
    assert.ok(reacts())
    w.track.gaps = [{ start: 93, end: 126 }]
    assert.equal(reacts(), false)
    w.track.gaps = []
  }
  p.item = 5
  for (const route of [sky, water]) {
    p.route = rival.route = route
    p.d = w.track.voyages.find(f => f.kind === route).start + 90
    rival.d = p.d - 40
    assert.equal(reacts(), false)
  }
})
