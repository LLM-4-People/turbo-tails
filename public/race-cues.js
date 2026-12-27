import { hz } from './chassis.js'
import { sectionAt } from './math.js'
import { firstSite, nearSite, siteOwner, siteState } from './world-state.js'
import { shortcutClosedAt, shortcutStatus } from './shortcut.js'
import { damage, mutationCue } from './impact.js'
import { clockRate, polarity } from './play-space.js'
import { pageLift, paintCoverage, platterBaseRPM, platterRPM } from './play-craft.js'
import { ridePose } from './play-park.js'
import { housePhase } from './house-scale.js'
import { lastAtRisk } from './contest.js'

// Use the same sampled motion as the road. Only a real record changes the
// clock by its full ratio. The time rifts leave room to hear the fast notes.
export function scoreMotion(w, p, scene) {
  const { track } = w
  if (track.house) scene.room = housePhase(track, p.d)
  else if (track.world === 'time') {
    const rate = clockRate(w, p)
    scene.pulseRate = 1 + 0.5 * (rate - 1)
    scene.reverse = rate < 0.8
  } else if (track.world === 'paint') scene.response = paintCoverage(w)
  else {
    const s = nearSite(track, p.d)
    if (!s) return
    switch (track.world) {
      case 'vinyl':
        scene.pulseRate = platterRPM(w, s) / platterBaseRPM
        if (scene.pulseRate > 1) scene.response = 1
        break
      case 'atlas':
        scene.response = pageLift(w, s)
        break
      case 'magnetic':
        scene.reverse = polarity(w, s) < 0
        break
      case 'orbit':
        if (s.kind === 'core' && p.jump) scene.response = 1
        break
      case 'clock':
      case 'park':
        scene.response = ridePose(w, s).charged
        break
    }
  }
}

const reaches = 32
const recent = (w, stamp) => stamp > 0 && stamp <= w.tick && w.tick - stamp < hz / 5

// Sites share a physical switch across laps. Pan to the activating seat,
// or to one nearby listener if a rival pressed it. A delayed network update
// can still play a fresh strike without echoing the last one every frame.
function roadside(w, local, seat, p, state, cue) {
  const { sites, forks, length } = w.track
  if (!sites || p.finish) return
  if (!state.closed && recent(w, shortcutClosedAt(w))) {
    const fork = sectionAt(forks, length, p.d, 42)
    if (fork && Math.abs(fork.start - p.d) <= 42 && shortcutStatus(w, fork)?.closed) {
      state.closed = true
      cue('collapse', 0.85, seat)
    }
  }
  if (p.route) return
  for (let i = firstSite(sites, p.d - reaches); i < sites.length; i++) {
    const s = sites[i]
    if (s.d > p.d + reaches) break
    const at = siteState(w, s)
    if (!recent(w, at) || at <= (state.sites[s.slot] ?? 0)) continue
    const owner = siteOwner(w, s)
    if (owner !== p.id && local.length === 2) {
      const other = w.players[local[1 - seat]]
      if (other.id === owner || (!other.route && !other.finish && Math.abs(s.d - other.d) < Math.abs(s.d - p.d))) continue
    }
    state.sites[s.slot] = at
    const level = owner === p.id ? 1 : 0.54 * (1 - Math.abs(s.d - p.d) / reaches)
    if (level > 0.08) cue('site.' + s.kind, level, seat)
  }
}

const forms = { giant: 'grow', tiny: 'shrink', weightless: 'sling', magnetic: 'coil', amphibious: 'aquarium' }

function field(w, local, state, live, cue) {
  const form = mutationCue(w)
  const change = form?.warning ? 'change' : form?.kind
  if (live && change && change !== state.form)
    cue(form.warning ? 'change' : 'site.' + forms[change], 0.85)
  state.form = change
  const c = w.contest
  if (!c) return
  if (live && c.rule && c.rule !== state.rule) cue('shuffle')
  state.rule = c.rule
  if (!c.next) return
  const count = Math.ceil((c.next - w.tick) / hz)
  if (count > 0 && count <= 3 && count !== state.count) {
    const risk = w.format === 'potato' ? c.carrier : lastAtRisk(w)?.id
    const seat = local.indexOf(risk)
    if (risk !== undefined && risk >= 0) cue('clock', (seat < 0 ? 0.39 : 1) * (1.15 - 0.15 * count), seat)
  }
  state.count = count
}

function driver(w, p, seat, prev, live, cue, local) {
  const part = damage(w, p)
  if (live && part !== prev.part && !p.finish)
    cue(part ? 'crack' : 'mend', part === 'panel' ? 0.7 : 1, seat)
  prev.part = part
  const { contest: c, format } = w
  if (!c) return
  const id = p.id
  const earned = c.earned[id]
  if (recent(w, earned) && earned > prev.earned) {
    prev.earned = earned
    // Drafting, passing and pulses already carry their corresponding FX.
    if (format === 'echo') cue('echo', 1, seat)
    else if (format === 'potato') cue('detonate', 1, seat)
  }
  if (!prev.out && recent(w, c.out[id])) cue('out', 1, seat)
  prev.out = c.out[id]
  const held = id === c.carrier
  if (live && c.carrier >= 0 && held !== prev.held && !p.finish) {
    const hot = format === 'potato'
    if (held) cue(hot ? 'fuse' : 'steal', 1, seat)
    else if (!hot || !recent(w, earned)) cue(hot ? 'toss' : 'lost', 1, seat)
  }
  prev.held = held
  if (live && c.score[id] > prev.score) {
    const shared = format === 'leapfrog' && local.length === 2 && c.team[local[0]] === c.team[local[1]]
    if (!shared || seat === 0) cue(format === 'heist' ? 'cash' : 'team', 1, shared ? -1 : seat)
  }
  prev.score = c.score[id]
}

export function createRaceCues(cue) {
  const grids = new WeakMap()
  return function raceCues(w, local) {
    if (w.tick < 1 || (!w.living && !w.contest)) return
    let state = grids.get(w.players[0])
    if (!state) {
      state = { tick: 0, players: [], sites: [] }
      grids.set(w.players[0], state)
    }
    if (w.tick <= state.tick) return
    const last = state.tick
    const live = w.tick - last < hz / 2
    state.tick = w.tick
    field(w, local, state, live, cue)
    for (let seat = 0; seat < local.length; seat++) {
      const p = w.players[local[seat]]
      const prev = state.players[p.id] ??= { held: false, earned: 0, score: 0, tick: 0 }
      // Watching a new racer does not win their points or damage their kart.
      driver(w, p, seat, prev, live && prev.tick === last, cue, local)
      prev.tick = w.tick
      if (w.track.world) roadside(w, local, seat, p, state, cue)
    }
  }
}
