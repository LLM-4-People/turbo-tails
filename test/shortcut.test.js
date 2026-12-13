import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, step } from '../public/game.js'
import { botInput } from '../public/pilot.js'
import { restore, snapshot } from '../public/protocol.js'
import { hz, jumpTicks, maxLaps, rampTicks } from '../public/track.js'
import { trickCue } from '../public/tricks.js'
import {
  cutBridge, cutEdge, cutEdgeDepth, cutRamp, depth, express, rescueTicks, scenic, scenicPads,
} from '../public/branches.js'
import { gas } from './race-fixture.js'

function race() {
  const w = createGame(45, { circuit: 2, laps: maxLaps, power: 2, level: 2 }, [{}])
  w.players.length = 1
  w.tick = 100
  w.pace = 950
  w.track.schedule = []
  w.nextBall = w.end
  return w
}

test('only the exposed shoulder of an elevated shortcut drops a kart', () => {
  const base = race()
  for (const f of base.track.forks) {
    const middle = (f.start + f.end) / 2
    const edge = cutBridge(f) ? f.side : 0
    assert.equal(cutEdge(f, middle), edge)
    for (const route of [express, scenic])
      for (const side of [-1, 1]) {
        const w = structuredClone(base), p = w.players[0]
        Object.assign(p, { route, d: middle, x: side * 0.99, lateral: side * 1.7, v: 74 })
        step(w, [gas])
        assert.equal(!!p.rescue, route === express && side === edge)
      }
    if (!edge) continue
    // The edge crossing comes just after the first or last guardrail
    // post. The position at the beginning of the tick is on the other side.
    for (const post of [f.start + cutEdgeDepth, f.end - cutEdgeDepth]) {
      const w = structuredClone(base), p = w.players[0]
      Object.assign(p, { route: express, d: post - 0.1, x: edge * 0.99, lateral: edge * 1.7, v: 74 })
      step(w, [gas])
      assert.equal(!!p.rescue, post < middle)
    }
  }
})

test('a shield, a jump and the recovery tether protect the bridge crossing', () => {
  const base = race(), f = base.track.forks.find(cutBridge)
  const edge = { route: express, d: (f.start + f.end) / 2, x: f.side * 0.99, lateral: f.side * 1.7, v: 74 }
  for (const protection of [{ shield: 90 }, { jump: 30, air: rampTicks }, { immune: 12 }]) {
    const w = structuredClone(base), p = w.players[0]
    Object.assign(p, edge, protection)
    step(w, [gas])
    assert.ok(!p.rescue && !p.tether && !p.shield)
    if (protection.shield) assert.equal(p.fx, 'guard')
  }
  const w = structuredClone(base), p = w.players[0]
  Object.assign(p, edge, { immune: -32, item: 3 })
  step(w, [gas])
  assert.equal(p.rescue, rescueTicks)
  restore(base, JSON.parse(JSON.stringify(snapshot(w))))
  for (let i = 0; i < rescueTicks; i++) step(base, [gas])
  const q = base.players[0]
  assert.ok(q.tether && !q.rescue && !q.x && q.item === 3)
  Object.assign(q, edge, { immune: 0 })
  step(base, [gas])
  assert.ok(!q.rescue && q.tether)
  Object.assign(q, { d: f.end - 0.1, x: 0, lateral: 0 })
  step(base, [gas])
  assert.ok(!q.route && !q.tether)
})

test('the shortcut springboard clears the cone gate and accepts an apex trick', () => {
  const base = race()
  for (const f of base.track.forks.filter(cutRamp)) {
    const rows = base.track.objects.filter((o) => o.route === express && depth(f, o.d) > 0)
    const ramp = rows.find((o) => o.type === 'ramp')
    const gate = rows.find((o) => o.type === 'boost')
    assert.ok(rows.some((o) => o.type === 'cone' && o.d === gate.d && Math.abs(o.x - ramp.x) < 0.2))
    const w = structuredClone(base), p = w.players[0]
    Object.assign(p, { route: express, d: ramp.d - 0.2, x: ramp.x, v: 72 })
    step(w, [gas])
    assert.equal(p.jump, jumpTicks(w, p))
    let cleared = false
    for (let i = 0; i < p.air; i++) {
      step(w, [{ ...gas, drift: !!trickCue(p)?.perfect }])
      if (p.d >= gate.d && p.jump) cleared = true
      assert.ok(!p.rescue && !p.stun)
    }
    assert.ok(cleared && p.landing === w.tick && p.boost >= hz)
    assert.equal(p.fx, 'perfect')
  }
})

test('following the scenic pads earns real time, two items and a protected merge', () => {
  const base = race()
  let complete = 0
  for (const f of base.track.forks) {
    function drive(rewards) {
      const w = structuredClone(base), p = w.players[0]
      if (!rewards) w.track.objects = []
      Object.assign(p, { route: scenic, d: f.start, v: 74, x: 0 })
      let pads = 0
      while (p.d < f.end && w.tick < base.tick + 8 * hz) {
        const { steer } = botInput({ ...w, tick: w.tick + 1 }, p)
        step(w, [{ ...gas, steer }])
        if (p.stamp === w.tick && p.fx === 'turbo') pads++
      }
      assert.ok(!p.route && p.d >= f.end)
      return { p, pads, tick: w.tick }
    }
    const clear = drive(false), line = drive(true)
    assert.ok(line.tick < clear.tick && line.p.item && line.p.reserve && !line.p.spare)
    if (line.pads === scenicPads && line.p.shield && line.p.boost && line.p.v > clear.p.v) complete++
  }
  assert.ok(complete > maxLaps / 2)
})
