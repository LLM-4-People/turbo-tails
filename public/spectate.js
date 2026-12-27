import { rigs } from './camera.js'
import * as words from './dictionary.js'
import { hz } from './chassis.js'
import { instance } from './instance.js'

// The prediction display confirms finish independently of the speculative
// contest counters. Wait for both before cutting away from the local kart.
export function watching(w, id) {
  return w.format === 'elimination' && !w.done && !!w.players[id].finish && !!w.contest.out[id]
}

const focus = Symbol('spectator cameras')
const initial = () => ({ feeds: [], single: [] })
const cutDelay = 0.3 * hz

// Physics, controls and replays always use the original grid IDs. Keep a
// camera on the same racer through overtakes and network corrections.
// Both the sound mix and the interpolated frame use the same local seats.
export function spectatorFeeds(w, local) {
  if (w.format !== 'elimination' || w.done || !local.some(id => watching(w, id))) return local
  const view = instance(local, focus, initial)
  const { feeds } = view
  const { players, track } = w
  if (view.track !== track) {
    view.track = track
    feeds.length = 0
  }
  for (let i = 0; i < local.length; i++) {
    const id = local[i]
    if (!watching(w, id) || w.tick - w.contest.out[id] < cutDelay) {
      // Let the elimination banner and its sound finish before cutting.
      feeds[i] = id
      continue
    }
    const partner = players[local[1 - i]]
    if (partner && !partner.finish) {
      feeds[i] = partner.id
      continue
    }
    const second = players[feeds[1 - i]]
    const other = second && !second.finish ? second.id : undefined
    const held = players[feeds[i]]
    if (held && !held.finish && held.id !== other) continue
    let lead
    for (const p of players) {
      if (p.finish || p.id === other) continue
      if (!lead || p.d > lead.d) lead = p
    }
    feeds[i] = lead?.id ?? other ?? id
  }
  return feeds
}

export function spectatorMix(w, local) {
  const feeds = spectatorFeeds(w, local)
  if (feeds.length !== 2 || feeds[0] !== feeds[1]) return feeds
  const { single } = instance(local, focus, initial)
  single[0] = feeds[0]
  return single
}

// A neutral chase returns no rig. Resolve both inputs before assigning
// the wider broadcast lens so a manual orbit always takes precedence.
const wide = { mix: rigs.find(rig => rig[0] === words.gameCameraWide), field: 1 }
export function spectatorViews(local, id, read) {
  const pair = [read(0), read(1)]
  if (!pair[0] && !pair[1]) pair[local[0] === id ? 1 : 0] = wide
  return pair
}
