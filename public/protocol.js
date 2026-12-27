import { updateEvent } from './track.js'
import { pack, unpack } from './kart.js'
import { packMode, restoreMode } from './contest.js'
import { packLiving, restoreLiving } from './worlds.js'

// A room may reuse the prior frame's rows once its transports own the bytes.
// Retained snapshots need their own ball position and trap list.
export function snapshot(w, prior) {
  const cars = prior?.cars ?? []
  for (let i = 0; i < w.players.length; i++) cars[i] = pack(w.players[i], cars[i])
  cars.length = w.players.length
  const state = {
    type: 'state',
    tick: w.tick,
    pace: w.pace,
    ball: prior ? w.ball : w.ball && { ...w.ball },
    nextBall: w.nextBall,
    traps: prior ? w.traps : w.traps.slice(),
    deadline: w.deadline,
    done: w.done,
    cars,
  }
  // The room retains these detached vectors as the next delta base.
  const living = packLiving(w)
  const mode = packMode(w)
  if (living) state.living = living
  if (mode) state.mode = mode
  return state
}

export function restore(w, msg) {
  // Kart distances are quantized. Use the authority's exact final ranking,
  // including the just-completed race of a cup, for photo finishes.
  const order = msg.done ? msg.order ?? msg.cup?.results?.at(-1) : undefined
  if (order !== undefined) {
    if (!Array.isArray(order) || order.length !== w.players.length || w.players.some(p => !order.includes(p.id)))
      throw new RangeError('Invalid finishing order')
    w.order = order.slice()
  } else if (w.order) delete w.order
  w.tick = msg.tick
  w.pace = msg.pace
  w.ball = msg.ball && { ...msg.ball }
  w.nextBall = msg.nextBall
  w.traps = msg.traps.slice()
  w.deadline = msg.deadline
  w.done = msg.done
  for (let i = 0; i < msg.cars.length; i++) unpack(w.players[i], msg.cars[i])
  restoreMode(w, msg.mode)
  restoreLiving(w, msg.living)
  updateEvent(w)
}
