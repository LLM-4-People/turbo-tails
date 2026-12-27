import { hz, hoverHeight } from './chassis.js'
import { contestTuning } from './contest-tuning.js'
import { samePath } from './branches.js'
import { advanceEcho, remoteEcho } from './contest-echo.js'
import { fromSeed, mixSeed, shuffle } from './math.js'

export { contestTuning }

const modifiers = ['pass', 'spring', 'draft', 'pulse', 'overcharge']
const gates = 4

export const tracksWholeField = w => w.format === 'heist' || w.format === 'leapfrog'
export const teamsFor = size => Math.floor(size / 2)
export const teamCount = w => teamsFor(w.players.length)
export const gateAhead = (w, p) => Math.min(w.end, (gate(w, p.d) + 1) * w.track.length / gates)
const gate = (w, d) => Math.floor(gates * Math.max(d, 0) / w.track.length)

// Play each perk before a repeat. Don't repeat across bag boundaries.
export function chaosSchedule(length, random) {
  const rules = []
  while (rules.length < length) {
    const bag = shuffle([...modifiers], random)
    if (rules.at(-1) === bag[0]) bag.push(bag.shift())
    rules.push(...bag)
  }
  return rules.slice(0,length)
}

// Draw whole teams, never individual slots. The last kart scores for its
// team, so spreading a trio all over the grid would handicap it. Follow a
// serpentine path across the existing slots to keep partners together at
// row boundaries. Controllers, driver IDs and roster order stay untouched.
export function placeTeams(w, seed, round) {
  const random = fromSeed(mixSeed(seed ^ 0xbf91b742))
  const teams = Array.from({length:teamCount(w)}, () => [])
  const rows = new Map()
  for (const p of w.players) {
    teams[w.contest.team[p.id]].push(p)
    if (!rows.has(p.d)) rows.set(p.d,[])
    rows.get(p.d).push(p.x)
  }
  shuffle(teams,random)
  for (const team of teams) shuffle(team,random)
  const grid = [...rows.keys()].sort((a,b) => a-b)
  for (const [i,d] of grid.entries())
    rows.get(d).sort((a,b) => i%2 ? b-a : a-b)
  let row = 0, column = 0
  const cycle = Math.floor(round / teams.length)
  for (let i = 0; i < teams.length; i++) {
    const team = teams[(round+i) % teams.length]
    for (let j = 0; j < team.length; j++) {
      const p = team[(j+cycle) % team.length]
      p.d = grid[row]
      const lanes = rows.get(p.d)
      p.x = lanes[column++]
      if (column === lanes.length) {
        row++
        column = 0
      }
    }
  }
}

// Pair neighbouring seat IDs. An odd grid adds its last driver to the
// final pair, so no one gets a one-driver team or an idle controller.
export function startContest(w) {
  const drawGrid = !w.contest && w.format === 'leapfrog' && w.tick <= 0
  const n = w.players.length
  const zeros = () => Array(n).fill(0)
  const carrier = w.format === 'heist' || w.format === 'potato'
  const next = w.format === 'elimination' ? contestTuning.eliminationTicks
    : w.format === 'potato' ? contestTuning.potatoTicks : 0
  w.contest = {
    carrier: carrier ? mixSeed(w.seed ^ 0xea5c712a) % n : -1,
    lock: carrier ? contestTuning.transferLock : 0,
    next, stalled:0, recovering:0, bumpers:0,
    rule: w.format === 'chaos' ? modifiers[mixSeed(w.seed ^ 0x91de5ba3) % modifiers.length] : '',
    team: w.players.map(p => Math.min(teamCount(w) - 1, p.id >> 1)),
    score: zeros(), out: zeros(), earned: zeros(), tow: zeros(), gates: zeros(),
    echoes: Array(n).fill(null),
  }
  if (drawGrid) placeTeams(w,w.seed,0)
}

export function copyContest(w) {
  const c = w.contest
  if (!c) return
  return {
    ...c, team:c.team.slice(), score:c.score.slice(), out:c.out.slice(), earned:c.earned.slice(),
    tow:c.tow.slice(), gates:c.gates.slice(), echoes:c.echoes.map(e => e && { ...e }),
  }
}

function progress(a,b) {
  return a.finish && b.finish ? a.finish - b.finish : a.finish ? -1 : b.finish ? 1 : b.d - a.d
}

export function anchor(w, team) {
  const first = team * 2
  const end = team === teamCount(w) - 1 ? w.players.length : first + 2
  let last = w.players[first]
  for (let i = first + 1; i < end; i++) {
    const p = w.players[i]
    if (progress(last, p) < 0) last = p
  }
  return last
}

function teamOrder(w, a, b) {
  if (w.done && w.order) return w.order.indexOf(a*2) - w.order.indexOf(b*2)
  const score = w.contest.score
  return score[b*2] - score[a*2] || progress(anchor(w,a), anchor(w,b)) || a - b
}

export function teamPlace(w, p) {
  const id = w.contest.team[p.id]
  let place = 1
  for (let team = 0; team < teamCount(w); team++) {
    if (team !== id && teamOrder(w, team, id) < 0) place++
  }
  return place
}

export function raceOrder(w, a, b) {
  const c = w.contest
  if (c) {
    if (w.format === 'elimination') {
      const x = c.out[a.id], y = c.out[b.id]
      if (x || y) return x && y ? y - x : x ? 1 : -1
    }
    if (w.format === 'heist' && c.score[b.id] !== c.score[a.id]) return c.score[b.id] - c.score[a.id]
    if (w.format === 'leapfrog' && c.team[a.id] !== c.team[b.id])
      return teamOrder(w, c.team[a.id], c.team[b.id])
  }
  return progress(a,b)
}

export function roomPoints(w, p, ranking) {
  if (w.format === 'leapfrog') return teamCount(w) - teamPlace(w, p) + 1
  return p.finish || w.format === 'heist' || w.format === 'elimination' ? ranking.length - ranking.indexOf(p) : 0
}

export function winnerDecided(w, winner) {
  return !!winner.finish || (w.done && (
    w.format === 'elimination' || tracksWholeField(w)
  ))
}

// Hosts can spend more steps per frame after everyone is spectating.
// Keep the actual tick, physics and elimination intervals unchanged.
export function spectatorPace(w) {
  if (w.format !== 'elimination' || w.done || w.contest.recovering) return 1
  let last = 0
  for (const p of w.players) if (!p.bot) {
    const out = w.contest.out[p.id]
    if (!out) return 1
    last = Math.max(out,last)
  }
  const { spectatorDelay, spectatorMax, spectatorRamp } = contestTuning
  const age = w.tick - last - spectatorDelay
  if (!last || age <= 0) return 1
  return 1 + Math.floor((spectatorMax - 1) * Math.min(1,age / spectatorRamp))
}

export function lastAtRisk(w) {
  let last = null, active = 0
  for (const p of w.players) if (!p.finish) {
    active++
    if (!last || p.d <= last.d) last = p
  }
  return active > 1 ? last : null
}

// A paused handoff can resume when traffic moves. Only retire the scoring
// lights once there is neither a holder nor a contested field.
export const lootRetired = w => w.format === 'heist' && w.contest.carrier < 0 && !lastAtRisk(w)

function bank(w,p,d) {
  const c = w.contest
  const next = gate(w,d)
  if (next <= c.gates[p.id]) return
  if (p.id === c.carrier) c.score[p.id] += next - c.gates[p.id]
  c.gates[p.id] = next
}

export function passCargo(w, a, b, da = a.d, db = b.d) {
  const c = w.contest
  if (!c || c.carrier < 0 || w.tick < c.lock) return
  const next = c.carrier === a.id ? b : c.carrier === b.id ? a : null
  if (next) {
    // A contact and a checkpoint can occupy the same tick. Bank anything
    // reached before impact for the old carrier, not the new one.
    if (w.format === 'heist') {
      bank(w,a,da)
      bank(w,b,db)
      c.stalled = 0
    }
    c.carrier = next.id
    c.lock = w.tick + contestTuning.transferLock
  }
}

// Bumpers generate the pulse together. Neither kart is a target, and
// simultaneous waves cannot consume a shield and hit the driver twice.
export function pulse(w, hit, signal) {
  const { earned, bumpers } = w.contest
  if (!bumpers) return
  w.contest.bumpers = 0
  let covered = bumpers
  for (const p of w.players) {
    if (!(bumpers & (1 << p.id)) || (earned[p.id] && w.tick - earned[p.id] < contestTuning.pulseTicks)) continue
    earned[p.id] = w.tick
    signal(w,p,'shock')
    for (const r of w.players) {
      if ((covered & (1 << r.id)) || !samePath(r,p) || Math.abs(r.d - p.d) >= contestTuning.pulseRange) continue
      covered |= 1 << r.id
      hit(w,r)
    }
  }
}

// The fuse can go to any unfinished rival. Automatic loot handoffs
// require a moving recipient in the race leader's quarter-lap sector.
const moving = p => !p.rescue && !p.stun && p.v >= contestTuning.minPace
function deal(w, previous, sector) {
  const c = w.contest
  const eligible = p => !p.finish && p !== previous &&
    (sector === undefined || (c.gates[p.id] >= sector && moving(p)))
  let count = 0
  for (const p of w.players) if (eligible(p)) count++
  // A temporary stun at the front cannot grant the stalled carrier
  // another grace period. Keep the loot on track until the next try.
  if (!count && previous && !previous.finish) return
  c.stalled = 0
  c.carrier = -1
  if (!count) return
  let draw = mixSeed(w.seed ^ Math.imul(w.tick, 0x691b3823)) % count
  for (const p of w.players) if (eligible(p) && draw-- === 0) {
    c.carrier = p.id
    c.lock = w.tick + contestTuning.transferLock
    return
  }
}

function cargo(w, signal) {
  const c = w.contest
  const p = w.players[c.carrier]
  if (w.format === 'heist') {
    // Gate counts span the entire race. After the first finisher, only
    // racers on the last approach may inherit the loot for the final point.
    let lead = 0
    for (const r of w.players) {
      bank(w,r,r.d)
      lead = Math.max(lead,c.gates[r.id])
    }
    const sector = Math.min(lead,w.laps * gates - 1)
    if (!p || p.finish) {
      if (lastAtRisk(w)) deal(w,p,sector)
      else c.carrier = -1
      return
    }
    // Crawling just above the parking threshold can leave the prize a
    // lap behind. Give a trailing holder the same chance to catch up.
    if (p.rescue || p.stun) return
    if (moving(p) && lead - c.gates[p.id] < contestTuning.dropGates)
      c.stalled = Math.max(0,c.stalled - 3)
    else {
      c.stalled = Math.min(c.stalled + 1,contestTuning.dropTicks)
      if (c.stalled === contestTuning.dropTicks) deal(w,p,sector)
    }
    return
  }
  // The last rival can cross on the detonation tick. Resolve the finish
  // before a blast that the remaining driver could no longer pass on.
  if (!lastAtRisk(w)) {
    c.carrier = -1
    c.next = 0
    return
  }
  if (w.tick >= c.next) {
    c.next += contestTuning.potatoTicks
    if (!p.finish) {
      c.earned[p.id] = w.tick
      p.v *= 0.35
      p.stun = Math.max(p.stun, contestTuning.stunTicks)
      p.charge = p.boost = 0
      signal?.(w,p,'hit')
      deal(w,p)
      return
    }
  }
  if (p.finish) deal(w,p)
}

// At a simultaneous gate, compare fractions of the actual crossing tick.
// A member safely past on an earlier frame contributes zero delay. A team
// earns nothing until its last kart reaches the same gate.
function arrival(w, team, mark, moves) {
  let time = 0
  for (const p of w.players) if (w.contest.team[p.id] === team) {
    if (p.d < mark) return Infinity
    if (p.finish) {
      if (mark === w.end) time = Math.max(time, p.finish)
      continue
    }
    for (const m of moves) if (m.p === p && m.distance > p.d - mark) {
      time = Math.max(time, w.tick - (p.d - mark) / m.distance)
      break
    }
  }
  return time || (w.contest.gates[team*2] < gate(w,mark) ? w.tick : 0)
}

function teamGates(w, moves) {
  const c = w.contest, n = teamCount(w)
  for (let team = 0; team < n; team++) {
    const through = gate(w,anchor(w,team).d)
    for (let gateId = c.gates[team*2] + 1; gateId <= through; gateId++) {
      const mark = gateId * w.track.length / gates
      const t = arrival(w,team,mark,moves)
      let award = n
      for (let r = 0; r < n; r++) if (r !== team) {
        const other = arrival(w,r,mark,moves)
        if (other < t || (other === t && r < team)) award--
      }
      for (const p of w.players) if (c.team[p.id] === team) {
        c.gates[p.id] = gateId
        c.score[p.id] += award
      }
    }
  }
}

function boost(w, p, ticks, signal, fx) {
  p.boost = Math.max(p.boost, ticks)
  p.draft = p.wake = 0
  w.contest.earned[p.id] = w.tick
  signal?.(w,p,fx)
}

function towing(w,p) {
  if (p.finish || p.rescue || p.boost || p.stun || p.v <= 12) return false
  const { team } = w.contest
  for (const r of w.players) {
    const gap = r.d - p.d
    if (gap < contestTuning.towMin || gap > contestTuning.towRange || r.finish ||
        (w.format === 'leapfrog' && team[r.id] !== team[p.id])) continue
    if (Math.abs(p.x-r.x) < contestTuning.towLane && samePath(p,r) &&
        Math.abs(hoverHeight(r) + r.altitude - hoverHeight(p) - p.altitude) < 1.85) return true
  }
  return false
}

function turboDraft(w, signal) {
  const { tow } = w.contest
  for (const p of w.players) {
    if (!towing(w,p)) tow[p.id] = 0
    else if (++tow[p.id] >= contestTuning.towTicks) {
      tow[p.id] = 0
      boost(w,p,hz,signal,'draft')
    }
  }
}

function overtakes(w, moves, signal) {
  // contacts() puts moves in pre-step track order. Check the actual
  // crossing to distinguish a pass from starting side by side.
  for (let i = 1; i < moves.length; i++) {
    const {p, distance} = moves[i]
    const last = w.contest.earned[p.id]
    if (p.d < 0 || p.stun || p.finish || (last && w.tick - last < contestTuning.passTicks)) continue
    for (let j = i - 1; j >= 0; j--) {
      const r = moves[j].p
      if (r.d - moves[j].distance > p.d) break
      if (p.d > r.d && p.d - distance < r.d - moves[j].distance && samePath(p,r)) {
        boost(w,p,45,signal,'pass')
        break
      }
    }
  }
}

export function advanceContest(w, moves = [], signal) {
  const c = w.contest
  // A predicted last-place tie can differ by a few centimetres. Only the
  // host can retire a seat and hand its controls over to the spectator UI.
  if (!w.predicting && w.format === 'elimination' && w.tick >= c.next) {
    c.next += contestTuning.eliminationTicks
    const p = lastAtRisk(w)
    if (p) {
      p.finish = c.out[p.id] = w.tick
      p.v = p.lateral = p.dizzy = p.target = p.lob = 0
    }
    // A physical finisher is already safe. Let the last active player
    // finish then, subject to the ordinary end-of-race grace period.
    return !lastAtRisk(w) && !w.players.some(r => r.finish && !c.out[r.id])
  }
  if (c.carrier >= 0 || w.format === 'heist') cargo(w,signal)
  else if (w.format === 'leapfrog') teamGates(w,moves)
  else if (w.format === 'echo') advanceEcho(w,contestTuning,boost,signal)
  else if (c.rule === 'pass') overtakes(w,moves,signal)
  if (w.format === 'leapfrog' || c.rule === 'draft') turboDraft(w,signal)
  return false
}

// Only changing counters travel on the wire. The seed and grid reproduce
// teams. Chaos also transmits its perk because a cup shuffles all five.
const vectors = {
  elimination: ['next','recovering','out'],
  potato: ['carrier','lock','next','earned'],
  heist: ['carrier','lock','stalled','score','gates'],
  leapfrog: ['score','gates','tow','earned'],
  echo: ['tow','earned'],
  chaos: ['earned','tow'],
}

export function packMode(w) {
  const c = w.contest
  if (!c) return
  const values = []
  for (const field of vectors[w.format]) {
    if (Array.isArray(c[field])) values.push(...c[field])
    else values.push(c[field])
  }
  if (w.format === 'chaos') values.push(modifiers.indexOf(c.rule))
  if (w.format === 'echo') for (const e of c.echoes) {
    if (e) values.push(Math.round(e.d * 100), Math.round(e.x * 1000), e.route, Math.round(e.altitude * 100))
    else values.push(-1,0,0,0)
  }
  return values
}

export function restoreMode(w, values) {
  const c = w.contest
  if (!c) return
  if (!values && w.tick <= 0) {
    startContest(w)
    return
  }
  let n = w.format === 'echo' ? c.echoes.length * 4 : Number(w.format === 'chaos')
  for (const field of vectors[w.format]) n += Array.isArray(c[field]) ? c[field].length : 1
  if (!Array.isArray(values) || n !== values.length || !values.every(Number.isSafeInteger))
    throw new RangeError('Invalid contest data')
  let i = 0
  for (const field of vectors[w.format]) {
    const target = c[field]
    if (Array.isArray(target)) {
      for (let j = 0; j < target.length; j++) target[j] = values[i++]
    } else c[field] = values[i++]
  }
  if (w.format === 'chaos') {
    c.rule = modifiers[values[i++]]
    if (!c.rule) throw new RangeError('Invalid race perk')
  }
  if (w.format === 'echo') {
    for (let id = 0; id < c.echoes.length; id++, i += 4) {
      c.echoes[id] = values[i] < 0 ? null : {
        d:values[i]/100, x:values[i+1]/1000, route:values[i+2], altitude:values[i+3]/100,
      }
    }
    remoteEcho(c,w.tick)
  }
}
