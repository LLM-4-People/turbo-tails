import { updateEvent } from './track.js'
import { pack, unpack } from './kart.js'

// A room may reuse the prior frame's rows once its transports own the bytes.
// Retained snapshots need their own ball position and trap list.
export function snapshot(w, prior) {
  const cars = prior?.cars ?? []
  for (let i = 0; i < w.players.length; i++) cars[i] = pack(w.players[i], cars[i])
  cars.length = w.players.length
  return {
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
}

export function restore(w, msg) {
  w.tick = msg.tick
  w.pace = msg.pace
  w.ball = msg.ball && { ...msg.ball }
  w.nextBall = msg.nextBall
  w.traps = msg.traps.slice()
  w.deadline = msg.deadline
  w.done = msg.done
  updateEvent(w)
  for (let i = 0; i < msg.cars.length; i++) unpack(w.players[i], msg.cars[i])
}
