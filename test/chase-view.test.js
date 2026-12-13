import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChaseView } from '../public/orbit.js'
import { shot } from '../public/flyover.js'
import { cameraFor, cameraNames, cameraIndex, chaseFrame, projector, raceHorizon, rigs, trailing } from '../public/camera.js'
import { channel, leave, paths, routeLength, scenic, water, rescueTicks, reformTick, wreck } from '../public/branches.js'
import { cameraCenter, chaseMotion, riderLine, routed, stabilizeChase } from '../public/channels.js'
import { diveState } from '../public/submerge.js'
import { archFloor, guardRail } from '../public/environment.js'
import { createGame, idle, step } from '../public/game.js'
import { hz, roadHalfWidth } from '../public/track.js'

const screen = () => ({ tick: 10, track: {} })
const controls = (x, y) => ({ axes: [1, -1, x, y] })
const frame = (v) => chaseFrame(v, 1280, 600, 9.2, 249, 324)

test('camera settings only accept available presets and leave the ordinary chase untouched', () => {
  const chaseView = createChaseView()
  assert.equal(new Set(cameraNames).size, cameraNames.length)
  for (const i of cameraNames.keys()) assert.equal(cameraIndex(i), i)
  const w = screen()
  for (const i of [undefined, null, '1', -1, 2.3, cameraNames.length, NaN, Infinity]) {
    assert.equal(cameraIndex(i), 0)
    assert.equal(chaseView(w, 0, { cameras: [i] }, controls(-0.15, 0.15)), undefined)
  }
})

test('the crane lands above the pack without a cut and each kart eases out after crossing the line', () => {
  const w = createGame(53, { racers: 12 }, [{}, {}], true)
  const settings = { view: [{ cameraMotion: 100 }, { cameraMotion: 0 }] }
  const p = w.players[0]
  for (const [width, lens, boom, ground] of [[405, 330, 6.7, 294], [1280, 634, 9.4, 294], [1280, 600, 9.2, 330]]) {
    const pose = (d, seat, flyover) => {
      const camera = cameraFor(w.track, { ...p, d }, settings, seat)
      camera.flyover = flyover
      return chaseFrame(undefined, width, lens, boom, flyover?.horizon ?? 249, ground, camera)
    }
    const last = shot(w, 1, 0, true)
    const grid = pose(p.d, 0)
    assert.deepEqual(pose(last.d, 0, last), grid)
    assert.deepEqual(pose(0, 0), grid)
    assert.ok(grid.eye < archFloor)
    const helmet = gap => grid.horizon + (grid.eye - 3.6) * grid.lens / (grid.rear + gap)
    assert.ok(helmet(0) - helmet(w.players[3].d - p.d) > 36)
    const still = pose(p.d, 1)
    assert.deepEqual(still, pose(p.d))
    let previous = grid
    for (let d = 1; d <= 80; d++) {
      const view = pose(d, 0) ?? { rear: boom, eye: ground * boom / lens, horizon: 249 }
      assert.ok(Math.abs(view.rear - previous.rear) < .07)
      assert.ok(Math.abs(view.eye - previous.eye) < .1)
      assert.ok(Math.abs(view.horizon - previous.horizon) < 5)
      previous = view
    }
    assert.deepEqual(pose(80, 0), still)
  }
  const camera = cameraFor(w.track, p, settings, 0)
  const manual = { mix: rigs[1], field: 1.1, x: Math.PI / 2, y: .5, zoom: .7 }
  const side = c => chaseFrame(manual, 1280, 634, 9.4, 249, 294, c)
  assert.deepEqual(side(camera), side(cameraFor(w.track, p)))
  assert.equal(cameraFor(w.track, p, settings, 1).opening, 0)
})

test('customized split cameras land on their first countdown frame without sampling orbit early', () => {
  const w = createGame(8, { circuit: 5, racers: 12 }, [{}, {}], true)
  const settings = { cameras: [1, 3], view: [{ cameraMotion: 50, fov: 120 }, { cameraMotion: 0, fov: 90 }] }
  let reads = 0
  const chase = createChaseView(() => {
    reads++
    return { x: 0, y: 0, zoom: 0, dx: 0, dy: 0, dz: 0 }
  })
  const pose = (seat, flyover) => {
    const p = w.players[seat]
    const camera = cameraFor(w.track, p, settings, seat)
    camera.flyover = flyover
    const view = chase(w, seat, settings, undefined, flyover?.grid)
    assert.equal(view.movement, settings.view[seat].cameraMotion / 100)
    const { pace } = stabilizeChase(chaseMotion(p), view.movement)
    camera.chase = view
    const horizon = flyover?.horizon ?? raceHorizon(camera, 0)
    return [
      chaseFrame(view, 1280, 634, trailing(634, pace), horizon, 294 + 30 * pace, camera),
      chaseFrame(view, 405, 318, 6.5, horizon, 330, camera),
    ]
  }
  const before = [0, 1].map(seat => pose(seat, shot(w, 1, seat, true)))
  assert.equal(reads, 0)
  w.tick = -3 * hz
  const after = [0, 1].map(seat => pose(seat))
  assert.equal(reads, 2)
  assert.deepEqual(after, before)
  w.tick += hz
  assert.notDeepEqual(pose(0), after[0])
  assert.deepEqual(pose(1), after[1])
})

test('a new race approaches the selected view continuously after the shared flyover', () => {
  const chaseView = createChaseView()
  const w = screen(),
    settings = { cameras: [3] }
  w.tick = -3 * hz
  let end
  for (let d = 0; d <= hz; d++) {
    const f = frame(chaseView(w, 0, settings))
    if (!d) {
      assert.equal(f.rear, 9.2)
      assert.equal(f.horizon, 249)
      assert.equal(f.lens, 600)
    } else {
      assert.ok(f.horizon <= end.horizon + 0.01)
      assert.ok(f.rear >= end.rear)
    }
    assert.deepEqual(frame(chaseView(w, 0, settings)), f)
    end = f
    w.tick++
  }
  assert.ok(end.horizon < 190)
  settings.cameras[0] = 1
  assert.deepEqual(frame(chaseView(w, 0, settings)), end)
  w.tick += 7
  const between = frame(chaseView(w, 0, settings))
  assert.ok(between.horizon > end.horizon)
  settings.cameras[0] = 2
  assert.deepEqual(frame(chaseView(w, 0, settings)), between)
  w.tick += hz
  assert.ok(frame(chaseView(w, 0, settings)).lens < 500)
})

const pose = (x, y = 0, zoom = 0, index = 0) => ({ x, y, zoom, mix: rigs[index], field: 1 })
const near = (a, b, error = 1e-7) => assert.ok(Math.abs(a - b) < error, [a, b].join(' vs '))

test('a full orbit rotates the road, the kart and the reflection plane around a common pivot', () => {
  const w = createGame(324, { circuit: 0 }, [{}])
  const p = Object.assign(w.players[0], { x: .46, d: 103.5 })
  w.track.bend.fill(0)
  const camera = { pitch: .1, heightAt: d => d * .1 }
  const axle = p.x * roadHalfWidth
  for (const yaw of [-Math.PI, -1.71, -Math.PI / 2, 0, .78, Math.PI / 2, Math.PI]) {
    const rig = frame(pose(yaw, .2, .8))
    const world = projector(w, p, camera, rig.lens, 1280, 0, undefined, rig)
    const q = world.frame(p.d)
    near(q.s, -Math.sin(yaw))
    near(q.c, Math.cos(yaw))
    near(world.rear, rig.rear * Math.cos(yaw))
    for (const [x, d] of [[0, 0], [4, 0], [0, -17], [2, 18]]) {
      const [u, h, z] = world.at(p.d + d, axle + x)
      near(u, x * Math.cos(yaw) - d * Math.sin(yaw))
      near(z, rig.rear + x * Math.sin(yaw) + d * Math.cos(yaw))
      const [a, b, c] = world.plane
      near(h, a + b * u + c * z)
    }
    if (Math.abs(yaw) === Math.PI) {
      assert.ok(world.at(p.d - 95, axle)[2] > 90)
      assert.ok(world.at(p.d + 19, axle)[2] < 0)
    }
  }
})

test('both visible forks keep their own shoulder projection across a merge and in rear view', () => {
  const w = createGame(19, { circuit: 11, laps: 3 }, [{}])
  const p = w.players[0]
  for (const forks of [w.track.forks, structuredClone(w.track.forks)]) {
    w.track.forks = forks
    const index = forks.findIndex((f, i) => i && f.start - forks[i - 1].end < 150)
    assert.ok(index > 0)
    const a = forks[index - 1], b = forks[index]
    const survey = rig => projector(w, p, cameraFor(w.track, p), 600, 1280, 0, undefined, rig)
    Object.assign(p, { x: 0, d: a.end - .0001, v: 57, route: scenic })
    const d = b.start + 120
    const { center, y } = channel(b, d, scenic)
    const before = survey().at(d, center, y)
    leave(p, a)
    p.d = a.end + .0001
    const after = survey().at(d, center, y)
    before.forEach((v, i) => near(v, after[i], .001))

    Object.assign(p, { x: 0, d: b.start + 60, route: scenic })
    const rear = survey(frame(pose(Math.PI)))
    assert.equal(rear.frame(b.start + 42).spread, 1)
    assert.equal(rear.frame(a.end - 42).spread, 1)
    assert.equal(rear.frame(a.end + 42).spread, 0)
  }
})

test('rear bends come from the previous lap and pass continuously through the yaw seam', () => {
  const w = createGame(53, { circuit: 1 }, [{}])
  const p = Object.assign(w.players[0], { x: 0, d: w.track.length + .5 })
  w.track.bend.fill(0)
  w.track.bend.fill(.8, w.track.length - 80, w.track.length - 4)
  const camera = cameraFor(w.track, p)
  const sample = yaw => {
    const rig = frame(pose(yaw))
    const world = projector(w, p, camera, rig.lens, 1280, 0, undefined, rig)
    return world.at(p.d - 68, 0)
  }
  const a = sample(Math.PI), b = sample(-Math.PI)
  assert.ok(a[0] < -9 && a[2] > 60)
  a.forEach((v, i) => near(v, b[i]))
})

test('a side view retracts its arm before a rail while keeping a kart length in front of the lens', () => {
  const w = createGame(112, { circuit: 2 }, [{}])
  const p = w.players[0]
  for (const side of [-1, 1]) {
    const at = x => {
      p.x = side * x
      const camera = cameraFor(w.track, p)
      return chaseFrame(pose(-side * Math.PI / 2), 1280, 600, 9.2, 249, 324, camera)
    }
    const inner = at(-.9), middle = at(.2), edge = at(.985)
    assert.ok(inner.rear > middle.rear && middle.rear > edge.rear)
    assert.ok(middle.rear + .2 * roadHalfWidth < guardRail)
    assert.ok(edge.rear > 5)
    assert.ok(edge.lens < middle.lens)
  }
})

test('tilt and zoom keep the head and tyres in frame on narrow, wide and split screens', () => {
  const w = createGame(324, { circuit: 0 }, [{}])
  const p = Object.assign(w.players[0], { x: 0, v: 0, d: 5 })
  const camera = { pitch: 0, heightAt: () => 0 }
  const points = [
    [-1.7, 0, -.94], [1.7, 0, -.94], [-1.55, 0, 1.4], [1.55, 0, 1.4],
    [0, 0, 2.1], [-.82, 4, -.78], [.82, 4, .5],
    [-1.44, .44, 1.83], [1.44, .44, 1.83],
  ]
  for (const [width, focal, boom] of [
    [260, 330, 6.4], [320, 318, 6.5], [480, 350, 6.5],
    [720, 510, 8.4], [1280, 634, 9.9], [2170, 560, 9.2],
  ]) for (const i of cameraNames.keys()) {
    for (const x of [-Math.PI, -1.87, -.7, 0, Math.PI / 2, 2.47]) {
      for (const y of [-1, 0, 1]) for (const zoom of [-1, 0, 1]) {
        const rig = chaseFrame(pose(x, y, zoom, i), width, focal, boom, 249, 324)
        assert.ok(rig.eye < archFloor && rig.eye > 1.8)
        const world = projector(w, p, camera, rig.lens, width, 0, undefined, rig)
        near(world.at(p.d, 0)[2], rig.rear)
        for (const [u, h, v] of points) {
          const [a, b, z] = world.at(p.d + v, u, h)
          const top = rig.horizon - b * rig.lens / z
          assert.ok(z > 1.1 && top > 0 && top < 720)
          assert.ok(Math.abs(a * rig.lens / z) < width / 2)
        }
      }
    }
  }
})

test('zoom never shrinks the kart as the lens nears its framing limit', () => {
  for (const [width, focal, boom] of [[260, 330, 6.4], [320, 318, 6.5], [1280, 600, 9.2]]) {
    for (const i of cameraNames.keys()) for (const x of [0, .71, Math.PI]) for (const y of [-1, 0, 1]) {
      let far, last = 0
      for (let j = -10; j <= 10; j++) {
        const rig = chaseFrame(pose(x, y, j / 10, i), width, focal, boom, 249, 324)
        const scale = rig.lens / rig.rear
        far ??= scale
        assert.ok(scale >= last - 1e-8)
        last = scale
      }
      assert.ok(last > far * 1.2)
    }
  }
})

test('changing the camera at a waterline follows the lens through the last frame of the transition', () => {
  const chaseView = createChaseView()
  const w = createGame(429, { circuit: 0, laps: 3 }, [{}])
  const p = w.players[0]
  // Keep this lens just above the waterline regardless of the generated approach grade.
  const f = w.track.voyages.find((v) => v.kind === water)
  Object.assign(f, { peak: 6, rise: 60, relief: 0 })
  Object.assign(p, { d: f.start + 31, route: water, altitude: 2.4, v: 0 })
  const camera = { pitch: 0, heightAt: () => 0, line: riderLine(w.track, p) }
  const base = projector(w, p, camera, 330, 320, 0)
  const settings = { cameras: [1] }
  w.tick = hz
  chaseView(w, 0, settings)
  settings.cameras[0] = 0
  let previous
  for (let i = 0; i < hz; i++) {
    w.tick++
    const v = chaseView(w, 0, settings)
    const rig = v && chaseFrame(v, 320, 330, base.rear, 249, 294)
    const world = projector(w, p, camera, rig?.lens ?? 330, 320, 0, undefined, rig)
    const wet = (d) => diveState(w.track, d, world.rear, 0, world.eye)[0]
    assert.equal(wet(f.start + 60), 1)
    const immersion = wet(p.d)
    assert.ok(Number.isFinite(immersion))
    if (i) assert.ok(Math.abs(immersion - previous) < 0.06)
    else assert.ok(immersion > 0.2)
    previous = immersion
  }
  assert.ok(previous > 0 && previous < 0.1)
  assert.equal(previous, diveState(w.track, p.d, base.rear, 0, base.eye)[0])
})

test('a driver at either guardrail keeps both rear tyres on a tall portrait screen', () => {
  const w = createGame(104, { circuit: 2 }, [{}])
  const p = w.players[0]
  const camera = { pitch: 0, heightAt: () => 0 }
  const width = 320
  const focal = 330
  w.tick = hz
  for (const side of [-1, 1]) {
    Object.assign(p, { d: 97, x: 0.985 * side })
    const base = projector(w, p, camera, focal, width, 0)
    for (const i of cameraNames.keys()) {
      const rig = chaseFrame(pose(0, 0, 0, i), width, focal, base.rear, 249, 294)
      const world = projector(w, p, camera, rig?.lens ?? focal, width, 0, undefined, rig)
      const [x, , z] = world.at(p.d - 1, p.x * roadHalfWidth + side * 1.73)
      assert.ok((Math.abs(x) * world.lens) / z < width / 2)
    }
  }
})

test('a fall from an outside edge eases the camera back to centre on a phone', () => {
  const p = { x: 1, rescue: 0 }
  const center = () => cameraCenter(p, null, null, null, 330, 320, 6.45)
  let previous = center()
  assert.ok(previous > 7)
  for (let rescue = rescueTicks; rescue >= reformTick; rescue--) {
    p.rescue = rescue
    const x = center()
    assert.ok(x <= previous && previous - x < 0.3)
    previous = x
  }
  assert.equal(previous, 0)
})

test('an off-centre rescue settles onto the safe lane without a final camera snap', () => {
  const w = createGame(1234, { circuit: 2, laps: 5 }, [{}])
  const f = w.track.perils[0]
  const p = Object.assign(w.players[0], { d: (f.start + f.end) / 2, x: .95 * f.side })
  w.players.length = 1
  w.tick = hz
  wreck(p, w.tick)
  const views = rigs.flatMap((_, i) => [0, .65].map(yaw => frame(pose(yaw, 0, 0, i))))
  const last = []
  while (p.rescue) {
    step(w, [idle])
    if (p.rescue > reformTick) continue
    assert.equal(p.x, -.52 * f.side)
    const camera = cameraFor(w.track, p)
    for (const [i, rig] of views.entries()) {
      const world = projector(w, p, camera, rig.lens, 1280, 0, undefined, rig)
      const [x, , z] = world.at(p.d, p.x * roadHalfWidth)
      const axis = x * world.lens / z
      if (last[i] !== undefined) {
        const distance = Math.abs(axis - last[i])
        assert.ok(distance < (p.rescue ? 18 : 1), 'view ' + i + ' moved ' + distance + ' px')
      }
      last[i] = axis
    }
  }
})

test('the fork panorama and the distance to the horizon rejoin the main road continuously', () => {
  const { track, players: [p] } = createGame(82, { circuit: 1, laps: 5 }, [{}])
  for (const f of track.forks) for (const route of paths(f)) {
    for (const d of [f.start + .000001, f.end - .000001]) {
      const main = cameraFor(track, { ...p, d })
      const arm = cameraFor(track, { ...p, route, d })
      assert.ok(Math.abs(arm.turn - main.turn) < .00001)
      assert.ok(Math.abs(arm.pitch - main.pitch) < .00001)
      assert.ok(Math.abs(arm.line.extra(d + 100)) < .00001)
    }
    const d = f.start + (f.end - f.start) * .25
    const { line } = cameraFor(track, { ...p, route, d })
    assert.ok(Math.abs(line.extra(d + 30) + 30 - routeLength(f, route, d, d + 30)) < 1e-6)
  }
})

test('fixed markers keep approaching through a fork and recede steadily behind the kart', () => {
  const w = createGame(3, { circuit: 4, laps: 3 }, [{}])
  const p = w.players[0]
  for (const f of w.track.forks) for (const route of paths(f)) {
    // Follow the same markers throughout the approach, both mouths and
    // the entire arm. Check course depth before the camera turns.
    const markers = [f.start - 30, f.start + 12, f.start + 90, f.start + 150, f.end - 54, f.end + 30]
    const last = markers.map(() => Infinity)
    for (let d = f.start - 3; d <= f.end + 3; d += .5) {
      p.d = d
      p.route = d >= f.start && d < f.end ? route : 0
      const line = riderLine(w.track, p)
      let previous = -Infinity
      for (const [i, u] of markers.entries()) {
        const z = u - d + (line?.extra(u) ?? 0)
        assert.ok(z > previous && z < last[i])
        previous = last[i] = z
      }
    }
  }
})

test('a fork marker approaches on entry and recedes in the rear view at the merge', () => {
  const w = createGame(3, { circuit: 4, laps: 3 }, [{}])
  const p = Object.assign(w.players[0], { x: 0, v: 60 })
  const f = w.track.forks[0]
  for (const route of paths(f)) for (const sign of [1, -1]) {
    const rig = sign < 0 ? frame(pose(Math.PI)) : undefined
    const mouth = sign > 0 ? f.start : f.end
    const u = mouth + sign * 150
    const point = channel(f, u, route)
    let last = sign * Infinity
    p.route = route
    for (let i = 0; i < 60; i++) {
      p.d = mouth + (sign > 0 ? i : i - 60)
      const camera = cameraFor(w.track, p)
      const world = projector(w, p, camera, rig?.lens ?? 600, 1280, 0, undefined, rig)
      const z = world.at(u, point.center, point.y)[2]
      assert.ok(z > 0 && sign * (last - z) > 0)
      last = z
    }
  }
})

test('both fork decks advance through tight turns and keep the kart in every view', () => {
  const w = createGame(541, { circuit: 0, laps: 5 }, [{}])
  // Place the long arm on the inside of a turn tighter than its offset.
  for (const f of w.track.forks) w.track.bend.fill(-f.side * 1.32, f.start, f.end)
  const p = w.players[0]
  w.tick = hz
  for (const f of w.track.forks) for (const route of paths(f)) {
    for (const fraction of [.25, .5, .75]) {
      const d = f.start + (f.end - f.start) * fraction
      for (const side of [-1, 1]) {
        Object.assign(p, { d, route, x: side * .985, v: 64 })
        const camera = cameraFor(w.track, p)
        const skyline = 249 + camera.pitch * 156
        for (const [width, focal, boom] of [[320, 330, 6.4], [640, 460, 8], [1280, 600, 9.2]]) {
          for (const index of cameraNames.keys()) {
            const rig = chaseFrame(pose(0, 0, 0, index), width, focal, boom, skyline, 324)
            const world = projector(w, p, camera, rig?.lens ?? focal, width, 0, undefined, rig)
            const { space, actor } = routed(world, w.track, p)
            const step = space.at(d + 1, 0)[2] - space.at(d - 1, 0)[2]
            assert.ok(Math.abs(step - 2) < .05)
            assert.ok(Math.abs(space.frame(d).s) < .1)
            for (const edge of [-1.7, 1.7]) {
              const [x, y, z] = space.at(d - 1, actor.x * roadHalfWidth + edge)
              assert.ok(Math.abs(x * world.lens / z) < width / 2)
              assert.ok((rig?.horizon ?? skyline) - y * world.lens / z < 720)
            }
            let last = world.rear
            for (let u = d + 3; u < Math.min(f.end, d + 90); u += 3) {
              const q = channel(f, u, route)
              const z = world.at(u, q.center, q.y)[2]
              assert.ok(z > last)
              last = z
            }
          }
        }
      }
    }
  }
})
