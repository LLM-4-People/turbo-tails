import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { hz, roadHalfWidth } from '../public/chassis.js'
import { ridePose, rideSpec } from '../public/play-park.js'
import { activateSite } from '../public/world-state.js'
import { siteRole } from '../public/worlds.js'
import { course, mesh } from './world-mesh.js'

const close = (a,b) => Math.abs(a-b) < 1e-6
const vertices = faces => faces.filter(f => f.alpha === 1).flatMap(f => f.vertices)
const averageX = points => points.reduce((sum,v) => sum+v[0],0)/points.length
const span = (points,axis) => {
  const values = points.map(p => p[axis])
  return Math.max(...values)-Math.min(...values)
}
const flatAt = (faces,h) => faces.filter(f => f.vertices.every(p => close(p[1],h)))

test('the six moving roadside rides stay grounded inside their reserved plots', () => {
  for (const name of ['park','clock']) {
    const w = course(name)
    for (let i = 0; i < 3; i++) {
      const label = name+' '+i
      const ride = mesh(w,i), points = vertices(ride)
      assert.ok(ride.length <= 300 && mesh(w,i,180).length <= 85,label)
      assert.ok(points.some(v => v[1] <= 0) && span(points,1) > 12,label)
      assert.ok(points.every(([x,,z]) => Math.abs(x-24) <= 12 && Math.abs(z) <= 22),label)
      w.tick += 37
      assert.ok(!isDeepStrictEqual(mesh(w,i),ride),label)
    }
    for (const s of w.track.sites) {
      const near = mesh(w,s), far = mesh(w,s,180)
      assert.ok(near.length <= 400 && far.length <= 135 && far.length > 0,s.kind)
      assert.ok(isDeepStrictEqual(near,mesh(w,s)),s.kind)
    }
  }
})

test('every boarding floor is at the takeoff point through a full Ferris handoff', () => {
  const w = course('park')
  const [,wheel,relay] = w.track.sites
  let previous, positions, changes = 0
  for (w.tick = 1; w.tick <= 4*hz; w.tick += 7) {
    for (const s of [wheel,relay]) {
      const pose = ridePose(w,s), x = pose.x*roadHalfWidth
      const faces = mesh(w,s)
      const deck = flatAt(faces,pose.y).find(f =>
        span(f.vertices,0) > 1.7*s.radius*roadHalfWidth && span(f.vertices,2) > 2)
      assert.ok(deck && close(averageX(deck.vertices),x),s.kind)
      if (s === wheel) {
        if (previous && Math.abs(previous-x) > roadHalfWidth) changes++
        previous = x
        // All cabins remain level, even at the instant the next
        // carriage becomes the closest one to the road.
        const floors = faces.filter(f => f.alpha === 1 && span(f.vertices,0) >= 2*wheel.radius*roadHalfWidth &&
          close(span(f.vertices,1),0) && span(f.vertices,2) > 3)
        assert.equal(floors.length,2*rideSpec.cabins)
        const now = floors.map(f => [averageX(f.vertices),f.vertices[0][1]])
        if (positions) for (const [a,b] of positions)
          assert.ok(now.some(([u,v]) => Math.hypot(a-u,b-v) < 1))
        positions = now
      }
    }
  }
  assert.ok(changes > 0)
})

test('the coaster belt rails carry the exact moving, yawed grip corridor', () => {
  const w = course('park')
  const [s] = w.track.sites
  for (const tick of [1,37,64,135]) {
    w.tick = tick
    const pose = ridePose(w,s), points = vertices(mesh(w,s))
    const edges = points.filter(p => close(Math.abs(p[2]),s.span))
    assert.ok(edges.length >= 8)
    for (const z of [-s.span,s.span]) {
      const row = edges.filter(p => close(p[2],z))
      const center = pose.x*roadHalfWidth + z*Math.tan(pose.angle)
      assert.ok(close(span(row,0),2*s.radius*roadHalfWidth))
      assert.ok(close(averageX(row),center))
    }
    assert.ok(points.every(([x,y]) => Math.abs(x) > roadHalfWidth || y < .4 || y > 7))
  }
})

test('the shortcut folds into its own lane and stays broken on the next approach', () => {
  const w = course('park')
  const s = w.track.sites[3]
  const inside = () => vertices(mesh(w,s)).filter(([x,y]) =>
    Math.abs(x) < roadHalfWidth && y < 9.4)
  const peak = () => Math.max(...vertices(mesh(w,s)).map(v => v[1]))
  const intact = inside(), tower = peak()
  activateSite(w,s,w.players[0],hz)
  w.tick += hz
  assert.deepEqual(inside(),intact)
  w.tick += Math.round(.6*hz)
  assert.ok(ridePose(w,s).progress > 0 && mesh(w,s).length <= 400)
  w.tick += hz
  const rubble = inside()
  assert.ok(peak() < tower - 3)
  assert.equal(siteRole(w,s),'danger')
  assert.ok(span(rubble,1) < 2 && span(intact,1) > 7)
  assert.ok(rubble.every(([x]) => Math.abs(x-s.x*roadHalfWidth) <= s.radius*roadHalfWidth+.5))
  w.tick += 90*hz
  assert.deepEqual(inside(),rubble)
})

test('the pendulum lifts out of the lane when the rotating gear switch powers it', () => {
  const w = course('clock')
  const [gear,bob] = w.track.sites
  const art = mesh(w,gear)
  const disk = vertices(art).filter(([x]) => Math.abs(x) < 6)
  assert.ok(span(disk,0) > 2*rideSpec.gearRadius)
  const upper = Math.max(...disk.map(v => v[1]))
  const pads = vertices(flatAt(art,upper))
  assert.ok(close(averageX(pads),ridePose(w,gear).x*roadHalfWidth))
  const housing = () => {
    const pose = ridePose(w,bob)
    const button = vertices(mesh(w,bob)).filter(([x,y,z]) =>
      Math.abs(x) < roadHalfWidth && y < 7 && z < -1)
    assert.ok(button.length > 0 && close(averageX(button),pose.x*roadHalfWidth))
    const heights = button.map(v => v[1])
    const y = (Math.min(...heights) + Math.max(...heights))/2
    assert.ok(close(y,pose.y))
    return y
  }
  const base = housing()
  activateSite(w,gear,w.players[0],w.tick)
  w.tick += hz
  assert.ok(housing() > base)
  assert.equal(siteRole(w,bob),null)
})

test('both moving ramps meet the physical launch lip throughout a stroke', () => {
  const w = course('clock')
  for (const s of w.track.sites.slice(2,4)) {
    for (const tick of [17,41,93,161]) {
      w.tick = tick
      const faces = mesh(w,s)
      const top = ridePose(w,s).y+rideSpec.platformTop
      const plate = vertices(flatAt(faces,top))
      assert.ok(span(plate,0) > 1.7*s.radius*roadHalfWidth,s.kind)
      const ramp = faces.find(f => span(f.vertices,2) > 4 &&
        span(f.vertices,0) > 2 && f.vertices.some(v => close(v[1],top)))
      assert.ok(ramp && ramp.vertices.some(v => v[1] < .25),s.kind)
    }
  }
})
