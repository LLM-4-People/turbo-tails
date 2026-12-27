import { circuits } from './track.js'
import { cupActive } from './cup.js'
import * as words from './dictionary.js'
import { labels } from './i18n.js'

// The lobby and the race authority use one ballot, including ties and abstentions.
export const roomSymbols = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const codeSize = 5
export const reactions = [
  [words.roomReactHello, 'hand-tap'],
  [words.roomReactPraise, 'trophy'],
  [words.roomReactThrottle, 'fire'],
  [words.roomReactRematch, 'arrow-clockwise'],
]
// The server sends the stable code and retains the original French text
// for existing clients. Only the receiving browser resolves a language.
export const roomErrors = labels({
  invalidMessage: words.roomInvalidMessage,
  version: words.roomVersionMismatch,
  serverFull: words.roomServerFull,
  roomMissing: words.roomNotFound,
  raceActive: words.roomRaceInProgress,
  cupActive: words.roomCupInProgress,
  recovering: words.roomReconnectInProgress,
  roomFull: words.roomFull,
  seatLost: words.roomSeatUnavailable,
})
export function roomCode(input) {
  if (typeof input !== 'string') return ''
  const value = input.trim().toUpperCase()
  return value.length === codeSize && [...value].every((c) => roomSymbols.includes(c)) ? value : ''
}
export function ballot({ members, options, heldVotes }) {
  const counts = circuits.map(() => 0)
  if (options.playlist) return { counts, leaders: [], circuit: options.circuit }
  for (const { vote } of members)
    if (Number.isInteger(vote) && vote >= 0 && vote < counts.length) counts[vote]++
  if (heldVotes) for (const vote of heldVotes) counts[vote]++
  const best = Math.max(...counts)
  const leaders = best ? counts.flatMap((n, i) => (n === best ? [i] : [])) : []
  const circuit = leaders.length > 1 ? -1 : (leaders[0] ?? options.circuit)
  return { counts, leaders, circuit }
}
export const cupLocked = ({ cup, recovering }) => cupActive(cup) || !!recovering
export const roomHost = ({ members, hostHeld }) => hostHeld ? undefined : members[0]
export function canStart({ members, recovering }) {
  // The host starts explicitly. Vacant seats become bots, but a guest
  // who paused or is reconnecting must have a chance to return first.
  return !recovering && members.length > 0 && members.every((p, i) => i === 0 || p.ready)
}
export const loopback = (host) =>
  ['localhost', '127.0.0.1', '::ffff:127.0.0.1', '::1', '[::1]'].includes(host)
