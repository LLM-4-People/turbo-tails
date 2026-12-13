import { createGame } from '../public/game.js'
import { hz } from '../public/track.js'

// Isolate item outcomes from the scenery, changes in grip and event clock.
// Use a real starting grid so every driver still has the full physics state.
export function itemRoad(seed = 73, count = 2) {
  const drivers = Array.from({ length: count }, () => ({}))
  const w = createGame(seed, { circuit: 0, laps: 1, racers: count, prize: 'off' }, drivers)
  w.players.length = count
  w.tick = 5 * hz
  w.track.bend.fill(0)
  w.track.height.fill(0)
  for (const key of ['objects', 'weather', 'schedule', 'rings', 'zones', 'gaps', 'forks', 'voyages', 'tunnels', 'perils'])
    w.track[key] = []
  return w
}

export const stack = ({ item, reserve, spare }) => [item, reserve, spare]

// Independent expectations for both racing seats and every transport.
export const effects = [
  null,
  { fx: 'turbo', self: 'boost' },
  { fx: 'shield', self: 'shield' },
  { fx: 'shock', rival: 'stun' },
  { fx: 'gum', rival: 'stun', trap: true },
  { fx: 'jump', self: 'jump' },
  { fx: 'star', self: 'shield' },
  { fx: 'magnet', self: 'magnet' },
  { fx: 'storm', rival: 'storm' },
  { fx: 'feather', self: 'jump' },
  { fx: 'frost', rival: 'frost', trap: true },
  { fx: 'spring', self: 'jump' },
  { fx: 'trail', self: 'trail', rival: 'boost' },
  { fx: 'lob', rival: 'dizzy' },
]
