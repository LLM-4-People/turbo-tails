import { instance } from './instance.js'
import { hoverHeight, hz } from './chassis.js'
import { junction, express, scenic, sky, water, samePath, join, laneX, roadX } from './branches.js'
import { clamp, mix, smooth } from './math.js'
import { shortcutStatus, shortcutTaper, shortcutX } from './shortcut.js'
import { flightHeight, gapAt, requiredSpeed } from './gaps.js'

const history = Symbol('previous laps')
const interval = 4, stride = 4
// A short projection bridges successive room packets without resending
// a recording. Estimate motion from two actual packets, never predicted poses.
// The room alone resolves passes and grants the resulting turbo.
const empty = () => ({})
const horizon = hz / 5
export function remoteEcho(c,tick) {
  const state = instance(c, history, empty)
  const samples = state.samples ??= c.echoes.map(() => ({}))
  for (let id = 0; id < samples.length; id++) {
    const e = c.echoes[id], last = samples[id]
    const dt = tick - last.tick
    if (!e) {
      last.tick = undefined
      continue
    }
    const fresh = dt > 0 && dt <= horizon && e.route === last.route && e.d >= last.d
    last.forward = fresh ? Math.min(3,(e.d - last.d) / dt) : 0
    last.across = fresh ? clamp((e.x - last.x) / dt,-.04,.04) : 0
    last.rise = fresh ? clamp((e.altitude - last.altitude) / dt,-.3,.3) : 0
    last.tick = tick
    Object.assign(last,e)
  }
}

function predict(w,samples) {
  for (const p of w.players) {
    const e = w.contest.echoes[p.id]
    if (!e) continue
    const s = samples[p.id]
    const age = w.tick - s.tick
    if (age > horizon || p.finish) continue
    const d = s.d + age*s.forward
    // Freeze at a seam until the next packet confirms the chosen path.
    if (d >= w.end || junction(w.track,d) !== junction(w.track,s.d)) continue
    e.d = d
    const x = clamp(s.x + age*s.across,-1,1)
    e.x = s.route ? x : shortcutX(w,d,x)
    e.altitude = s.altitude + age*s.rise
  }
}
const recorders = c => c.echoes.map(() => ({ lap:-1, prior:[], tape:[], start:0 }))

// Replay by elapsed lap time. Only the previous and current laps are held,
// sampled at 15 Hz. The authority sends interpolated poses, never the tapes.
function record(w,p,tape,tuning) {
  const c = w.contest, length = w.track.length
  if (p.finish || p.d < 0) return null
  const lap = Math.floor(p.d / length)
  if (lap !== tape.lap) {
    const next = tape.prior
    next.length = 0
    tape.prior = tape.tape
    tape.tape = next
    tape.start = w.tick
    tape.lap = lap
    c.tow[p.id] = 0
  }
  const age = w.tick - tape.start
  if (age % interval === 0) tape.tape.push(p.d - lap*length,p.x,p.route,p.altitude + hoverHeight(p))
  const frames = tape.prior
  const phase = (age + tuning.headStart) / interval
  const i = Math.floor(phase) * stride
  const j = i + stride
  if (j >= frames.length) return null
  const t = phase % 1
  const e = c.echoes[p.id] || {}
  e.d = lap*length + mix(frames[i],frames[j],t)
  e.x = mix(frames[i+1],frames[j+1],t)
  e.route = frames[i+2]
  e.altitude = mix(frames[i+3],frames[j+3],t)
  // A new lap can move a fork or turn a straight into an undersea tunnel.
  // Keep elapsed progress and project the trace onto today's surface.
  const fork = junction(w.track,e.d)
  if (!fork || fork.kind) {
    const target = fork?.kind || 0
    if (target !== e.route && (e.route === sky || e.route === water)) e.altitude = 0
    e.route = target
    if (!fork) {
      // Ease the local deck coordinate back onto the full-width road.
      if (tape.closed) {
        const exit = e.d - tape.fork.end
        if (exit >= 0 && exit < shortcutTaper)
          e.x = mix(roadX(e.x,-tape.fork.exit),e.x,smooth(exit / shortcutTaper))
      }
      e.x = shortcutX(w,e.d,e.x)
    }
    const gap = !fork && gapAt(w.track,e.d)
    if (gap) {
      const span = gap.end - gap.start
      const lift = flightHeight(gap,e.d,span / requiredSpeed(gap),(gap.end - e.d) / span)
      e.altitude = Math.max(lift,e.altitude)
    }
  } else {
    // Pick a lane once at entry. Steering on last lap's straight must
    // never send the ghost hopping between two separated bridges.
    if (fork !== tape.fork) {
      tape.closed = shortcutStatus(w,fork)?.closed
      if (tape.closed) tape.route = scenic
      else if (e.route === express || e.route === scenic) tape.route = e.route
      else {
        const lane = { x:e.x }
        join(lane,fork,e.x)
        tape.route = lane.route
      }
      tape.fork = fork
    }
    if (e.route === sky || e.route === water) e.altitude = 0
    e.route = tape.route
    // On a forced detour, start where the barrier guided the trace.
    // Recover its recorded steering without changing elapsed progress.
    const entry = e.d - fork.start
    if (tape.closed && entry < shortcutTaper)
      e.x = mix(laneX(e.x,-fork.side),e.x,smooth(entry / shortcutTaper))
  }
  return e
}

export function advanceEcho(w,tuning,boost,signal) {
  const c = w.contest
  const tapes = instance(c,history,recorders)
  if (tapes.samples) return predict(w,tapes.samples)
  for (const p of w.players) {
    const id = p.id
    const e = c.echoes[id] = record(w,p,tapes[id],tuning)
    if (!e || c.tow[id] < 0 || p.stun || !samePath(e,p)) continue
    const gap = e.d - p.d
    if (gap <= 0 && c.tow[id] >= tuning.echoTicks) {
      c.tow[id] = -1
      boost(w,p,84,signal,'pass')
    } else if (gap > 0 && gap <= tuning.echoRange && p.v > 12 && c.tow[id] < tuning.echoTicks &&
        Math.abs(p.x - e.x) < tuning.echoLane && Math.abs(p.altitude + hoverHeight(p) - e.altitude) < 1.85) {
      c.tow[id]++
    }
  }
}
