import assert from 'node:assert/strict'
import { createGame } from '../public/game.js'
import { courseOfName } from '../public/world-material.js'
import { roadHalfWidth } from '../public/chassis.js'
import { worldModel } from '../public/world-model.js'
import * as space from '../public/world-orbit.js'
import * as craft from '../public/world-craft.js'
import * as park from '../public/world-park.js'
import * as house from '../public/world-house.js'
import { siteState } from '../public/world-state.js'
import { siteRole, siteX } from '../public/worlds.js'

const art = { ...space, ...craft, ...park, ...house }

export function course(name) {
  const circuit = courseOfName(name)
  const w = createGame(34, { circuit, laps: 1 }, [{}])
  w.tick = 47
  return w
}

// Use the real mesher and course state. Project onto a straight local
// stretch so the bounds of each emitted face are in road metres.
export function mesh(w, index, distance = 50) {
  const action = typeof index !== 'number'
  const d = action ? index.d : 100
  const p = w.players[0]
  const previous = p.d
  p.d = d - distance
  const world = {
    start: p.d - 12, end: p.d + 320,
    frame: () => ({ s: 0, c: 1 }),
    at: (along, x, y) => [x, y, along - d],
  }
  const faces = []
  function quad(a,b,c,e,color,material,uv,alpha = 1) {
    const vertices = [a,b,c,e].map(v => [...v])
    assert.ok(vertices.every(v => v.every(Number.isFinite)))
    assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff)
    faces.push({ vertices, color, material, alpha })
  }
  const x = action ? siteX(w,index)*roadHalfWidth : 24
  const m = worldModel({ quad },world,w,p,w.tick).place(d,x)
  m.i = action ? index.id : index
  m.seed = action ? index.seed : 145
  m.side = action ? index.side : 1
  if (action) {
    m.role = siteRole(w,index)
    art[w.track.world + 'Action'](m,index,siteState(w,index))
  } else art[w.track.world](m)
  p.d = previous
  return faces
}
