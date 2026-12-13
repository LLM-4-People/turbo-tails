import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, idle, step } from '../public/game.js'
import { circuits, makeTrack, maxLaps, nearby, roadHalfWidth } from '../public/track.js'
import { biomes } from '../public/catalog.js'
import { sectionsOnLap } from '../public/math.js'
import { reformTick, rescueTicks } from '../public/branches.js'
import { botInput } from '../public/pilot.js'
import { restore, snapshot } from '../public/protocol.js'
import { fire } from '../public/weather.js'
import { perilAt, perilEdge, touchPeril, warningAt, withPerils } from '../public/perils.js'
import { drawPerils, paintPeril } from '../public/hazard-art.js'
import { gas, mirrorPilot } from './race-fixture.js'

test('each biome has seeded moving hazards clear of gates, decks, landings and surprise rows', () => {
  const kinds = new Set()
  let flows = 0
  for (const circuit of circuits.keys()) {
    const positions = new Set()
    for (let i = 0; i < 12; i++) {
      const seed = Math.imul(0x9e3779b9, i) >>> 0
      const laps = 1 + i % maxLaps
      const t = makeTrack(seed, circuit, laps, i % 3)
      assert.deepEqual(t.perils, makeTrack(seed, circuit, laps, i % 3).perils)
      assert.equal(t.perils.length, laps)
      const placed = t.perils.filter(Boolean)
      assert.equal(new Set(placed.map((f) => f.shape)).size, placed.length)
      for (const [lap, f] of t.perils.entries()) {
        if (!f) continue
        const { start, end } = f
        positions.add(start % t.length)
        kinds.add(f.kind)
        assert.equal(start % 3 + end % 3, 0)
        assert.ok(start > lap * t.length + 150 && end < (lap + 1) * t.length - 60)
        assert.ok(end - start >= 39)
        assert.ok(t.objects.every((o) => o.d < start || o.d > end))
        assert.ok(t.rings.every((r) => r.d < start - 45 || r.d > end + 20))
        for (const list of [t.forks, t.voyages, t.gaps, t.tunnels]) {
          for (const g of sectionsOnLap(list, t.length, lap))
            assert.ok(start >= g.end + 54 || end <= g.start - 30)
        }
        const front = t.weather[lap]
        if (front?.type === fire && start < front.end && end > front.start) {
          assert.equal(f.side, front.side)
          assert.equal(f.kind, 'lava')
          flows++
        }
        for (const event of [1, 8, 9, 12]) {
          const w = { track:t, tick:180, event, traps:[], seed }
          nearby(w, start - 1, end - start + 1, () => assert.fail('unexpected obstacle in an escape lane'))
        }
        assert.equal(perilAt(t, start - 1, 1), f)
        assert.equal(perilAt(t, end), null)
        assert.equal(perilEdge(f, start, 13), 1)
        assert.equal(perilEdge(f, end, 53), 1)
        for (const tick of [12, 511, 1280]) {
          for (let d = start; d < end; d += 3) {
            const a = perilEdge(f, d, tick)
            const b = perilEdge(f, d + 3, tick)
            assert.ok(a >= -0.2 && a <= 1)
            assert.ok(Math.abs(perilEdge(f, d + 1.5, tick) - (a + b) / 2) < 1e-10)
          }
        }
        assert.notEqual(perilEdge(f, start + 18, 0), perilEdge(f, start + 18, 80))
      }
    }
    assert.ok(positions.size > 1)
  }
  assert.equal(kinds.size, biomes.length)
  assert.ok(flows > 0)
})

function fixture(circuit, side = 1, power = 0) {
  const w = createGame(43, { laps: 1, circuit, power }, [{}])
  w.tick = 129
  w.players.length = 1
  w.nextBall = Infinity
  const t = w.track
  t.bend.fill(0)
  t.height.fill(0)
  t.gaps = t.forks = t.voyages = t.tunnels = t.rings = t.objects = t.weather = t.schedule = t.zones = []
  const [f] = withPerils(t, w.seed, 1).perils
  Object.assign(f, { start: 321, end: 384, side })
  const p = w.players[0]
  Object.assign(p, { x: side * 0.8, d: 336, v: 52 })
  return { w, p, f }
}

test('every dangerous surface can strand a kart, then restores it to a safe lane without advancing it', () => {
  for (const circuit of circuits.keys()) {
    for (const side of [-1, 1]) {
      const { w, p, f } = fixture(circuit, side, circuit % 3)
      p.d = f.start - 97
      assert.equal(warningAt(w, p).hint, side > 0 ? 'Serre à gauche !' : 'Serre à droite !')
      p.d = f.start + 12
      step(w, [gas])
      assert.ok(p.exposure > 0 && p.exposure < 15 && !p.rescue)
      for (let i = 0; i < 36 && !p.rescue; i++) step(w, [gas])
      const stop = p.d
      assert.equal(p.rescue, rescueTicks)
      assert.equal(p.exposure + p.v, 0)
      assert.equal(p.fx, 'fall')
      assert.equal(warningAt(w, p), null)
      while (p.rescue > reformTick) step(w, [gas])
      assert.equal(p.d, stop)
      assert.ok(p.x * side < -0.2 && p.x === p.line)
      for (let i = 0; i < reformTick + 2; i++) step(w, [gas])
      assert.ok(!p.rescue && p.immune && p.exposure === 0 && p.v > 0)
    }
  }
})

test('red lava interrupts a turbo, while a quick escape, a shield or a jump can save the kart', () => {
  const { w, p } = fixture(4)
  w.track.weather = [{ type:fire, side:1, start:140, end:480, phase:1, power:1 }]
  p.d = 270
  step(w, [gas])
  assert.ok(p.boost > 0 && p.exposure === 0)
  p.d = 336
  for (let i = 0; i < 8; i++) step(w, [gas])
  assert.equal(p.boost, 0)
  assert.ok(p.exposure > 0 && !p.rescue)
  const restored = fixture(4)
  restore(restored.w, JSON.parse(JSON.stringify(snapshot(w))))
  assert.equal(restored.p.exposure, p.exposure)
  p.x = -0.66
  for (let i = 0; i < 12; i++) step(w, [gas])
  assert.equal(p.exposure + p.rescue, 0)
  for (const guard of [{ shield: 200 }, { jump: 72, air: 72 }]) {
    const { w, p } = fixture(4)
    Object.assign(p, guard)
    for (let i = 0; i < 14; i++) step(w, [gas])
    assert.equal(p.exposure + p.rescue, 0)
    if (guard.shield) assert.ok(!p.shield && p.immune && p.fx === 'guard')
  }
})

test('wall impact cooldown cannot convert the dangerous shoulder into a safe Hyper shortcut', () => {
  for (const side of [-1, 1]) {
    const { w, p, f } = fixture(4, side, 2)
    w.tick = 96
    Object.assign(p, { d:f.start - 21, x:0.82 * side, v:110 })
    for (let i = 0; i < 90 && !p.rescue && p.d < f.end; i++) step(w, [{ ...gas, steer:side }])
    assert.ok(p.contact > 0)
    assert.equal(p.rescue, rescueTicks)
  }
})

test('a later kart collision cannot disguise a rail cooldown as environmental protection', () => {
  const { w, p } = fixture(4)
  Object.assign(p, { item: 2, exposure: 48, immune: -6, contact: w.tick, activeSince: 1 })
  assert.equal(botInput(w, p).use, true)
  touchPeril(w, p, p.x, 1)
  assert.ok(p.exposure > 48)
  // A recent shield really does protect, even if its timer happens to
  // reach 32 ticks on the same frame as the second contact.
  Object.assign(p, { immune: 32, exposure: 48 })
  assert.equal(botInput(w, p).use, false)
  touchPeril(w, p, p.x, 1)
  assert.equal(p.exposure, 42)
})

test('stopping in a deep hazard is unsafe but skimming its moving rim gives time to correct', () => {
  const { w, p, f } = fixture(0)
  p.v = 0
  p.x = perilEdge(f, p.d, w.tick) + 0.03
  touchPeril(w, p, p.x, 0)
  assert.equal(p.exposure, 1)
  p.x = 0.82
  for (let i = 0; i < 30 && !p.rescue; i++) step(w, [idle])
  assert.equal(p.rescue, rescueTicks)
})

test('computer drivers use the shared warning and suffer the same knockout as identical human input', () => {
  for (const forced of [false, true]) {
    const { w, p, f } = fixture(4)
    Object.assign(p, { bot: true, d: forced ? 337 : f.start - 110, exposure: forced ? 99 : 0 })
    w.players.push({ ...p, id:1, d:0, v:0, bot:false, exposure:0 })
    const { advance } = mirrorPilot(w, p)
    for (let i = 0; i < 460 && p.d < f.end && !p.rescue; i++) {
      advance()
    }
    if (forced) assert.equal(p.rescue, rescueTicks)
    else assert.ok(p.d >= f.end && !p.exposure && !p.rescue)
  }
})

test('both renderers follow the live collision edge at launch and across banked road strips', () => {
  for (const circuit of circuits.keys()) {
    const { w, p, f } = fixture(circuit, circuit % 2 ? 1 : -1)
    p.d = f.start - 60
    const at = (d, x, h = 0) => [x + 0.04 * d, h + 0.13 * x + Math.sin(d * 0.1), d - p.d - 0.02 * x]
    for (const t of [0, w.tick]) {
      const faces = []
      let count = 0
      const draw = {
        distance: () => true,
        billboard(pt, width, height) {
          count++
          assert.ok([...pt,width,height].every(Number.isFinite))
        },
        quad(a,b,c,d,color,m,uv) {
          count++
          assert.ok([...a,...b,...c,...d].every(Number.isFinite))
          if (uv?.length === 6 && uv[2] === 7.98 + 18) faces.push([a,d])
        },
      }
      drawPerils(draw, { at }, w, p, t)
      assert.ok(count < 1000)
      assert.equal(faces.length, (f.end - f.start) / 3)
      const edge = d => f.side * perilEdge(f,d,w.tick) * roadHalfWidth
      for (const [index, [a,b]] of faces.entries()) {
        const d = f.start + index * 3
        assert.deepEqual(a, at(d, edge(d), 0.065))
        assert.deepEqual(b, at(d + 3, edge(d + 3), 0.065))
      }
      const d = f.start + 21
      let x
      const c = { beginPath(){}, moveTo(u){x=u}, lineTo(){}, fill(){} }
      paintPeril(c, { d, x:0, y:2, s:2 }, { d:d+3, x:0, y:0, s:1 }, w.track, w.tick)
      assert.equal(x, edge(d) * 2)
    }
  }
})

test('the next lap fades into sight while the kart is still leaving an earlier surge', () => {
  const { w, p, f } = fixture(4)
  w.track.length = 1200
  Object.assign(f, { start:1086, end:1131 })
  w.track.perils.push({ ...f, start:1365, end:1410 })
  p.d = 1128
  const tiles = []
  const draw = {
    billboard() {},
    distance: (d, limit = 312) => d < limit,
    quad(a,b,c,d,tint,m) { if (m === 11) tiles.push(a[2]) },
  }
  drawPerils(draw, { at:(d,x,h) => [x,h,d] }, w, p, w.tick)
  assert.ok(tiles.includes(1128) && tiles.includes(1365))
})
