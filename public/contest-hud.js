import { hz } from './chassis.js'
import { anchor, contestTuning, gateAhead, lastAtRisk, lootRetired, spectatorPace, teamCount, teamPlace } from './contest.js'
import { contestColors } from './contest-colors.js'
import * as words from './dictionary.js'
import { driverLabel } from './game.js'
import { decimal, tr } from './i18n.js'
import { instance } from './instance.js'
import { clamp } from './math.js'
import { pointsLabel } from './rooms.js'
import { fillSymbol } from './route-map.js'

const colors = Object.fromEntries(Object.entries(contestColors).map(([k, rgb]) => [k, '#' + rgb.toString(16).padStart(6, '0')]))
const marks = {
  elimination: 'M-10-6L-6-10L0-4L6-10L10-6L4 0L10 6L6 10L0 4L-6 10L-10 6L-4 0Z',
  potato: 'M-1-6L3-10L7-6L4-3A8 8 0 1 1-1-6M7-9L10-12L11-9L9-7Z',
  heist: 'M-12-3L-6-9H6L12-3L0 10ZM-7-3H7L4-6H-4Z',
  leapfrog: 'M-11-6L0-12L11-6V0L0-6L-11 0ZM-11 4L0-2L11 4V10L0 4L-11 10Z',
  echo: 'M-10 9V0A10 10 0 1 1 10 0V9L5 5L0 10L-5 5ZM-6 1H-2V-4H-6ZM2 1H6V-4H2Z',
  chaos: 'M1-12L-10 2H-2L-5 12L10-4H2L6-12Z',
}
const rules = {
  pass: words.hudChaosPass, spring: words.hudChaosSpring, draft: words.kartSuperDraft,
  pulse: words.hudChaosPulse, overcharge: words.hudChaosOvercharge,
}

export function raceDistance(gap) {
  return gap < 1 ? tr(words.hudCloseGap)
    : gap > 999 ? tr(words.kilometers, decimal(gap / 1000)) : tr(words.meters, Math.round(gap))
}

const seat = Symbol('contest readout')
const newSeat = () => ({})

// Compute the objective once per seat. The map, nameplates and status
// ribbon must agree even when local drivers are on different teams.
export function contestCue(w, p, order) {
  const { format, contest: game, tick } = w
  if (!game || !colors[format]) return
  const cue = instance(p, seat, newSeat)
  cue.format = format
  cue.color = colors[format]
  cue.rank = order.indexOf(p) + 1
  cue.count = order.length
  cue.target = undefined
  cue.team = undefined
  cue.echo = undefined
  cue.progress = undefined
  cue.gate = undefined
  cue.leader = undefined
  cue.value = ''
  cue.alert = false
  cue.beat = 0
  cue.out = !!game.out[p.id]

  if (format === 'elimination' || format === 'potato') {
    const cut = format === 'elimination'
    cue.target = cut ? lastAtRisk(w) : w.players[game.carrier]
    if (cut && !cue.out) for (const retired of game.out) if (retired) cue.count--
    if (!cue.target) {
      cue.title = p.finish ? tr(words.hudFinish) : tr(words.hudToLine)
      return cue
    }
    const span = cut ? contestTuning.eliminationTicks : contestTuning.potatoTicks
    const left = clamp(game.next - tick, 0, span)
    const seconds = Math.ceil(left / hz)
    cue.progress = left / span
    cue.value = tr(words.seconds, seconds)
    cue.beat = Math.max(0, 1 - 4 * (seconds - left / hz))
    cue.alert = cue.target.id === p.id
    if (cut) cue.title = cue.alert ? tr(words.hudPassOne) : tr(words.hudCut)
    else cue.title = cue.alert ? tr(words.hudPotatoPass) : tr(words.hudPotatoDodge)
  } else if (format === 'heist' || format === 'leapfrog') {
    cue.leader = pointsLabel(game.score[order[0].id])
    cue.value = pointsLabel(game.score[p.id])
    if (format === 'leapfrog') {
      cue.team = game.team[p.id]
      cue.count = teamCount(w)
      cue.rank = teamPlace(w, p)
      cue.title = tr(words.hudTeam, cue.team + 1)
    } else {
      cue.target = w.players[game.carrier]
      if (p.finish) cue.title = tr(words.hudFinish)
      else if (!cue.target) cue.title = tr(words.hudToLine)
      else if (cue.target.id === p.id) cue.title = lastAtRisk(w) ? tr(words.hudHold) : tr(words.hudBank)
      else cue.title = tr(words.hudSteal)
      if (lootRetired(w)) return cue
    }
    const scorer = cue.team === undefined ? p : anchor(w, cue.team)
    cue.gate = raceDistance(Math.max(0, gateAhead(w, scorer) - scorer.d))
  } else if (format === 'echo') {
    cue.echo = game.echoes[p.id]
    const tow = game.tow[p.id]
    if (tow < 0) cue.title = tr(words.hudEchoCaught)
    else if (cue.echo) {
      cue.title = tr(words.hudEcho)
      const gap = p.d - cue.echo.d
      cue.value = (Math.abs(gap) < 1 ? '' : gap > 0 ? '+' : '−') + raceDistance(Math.abs(gap))
      cue.progress = tow / contestTuning.echoTicks
    } else cue.title = p.d < w.track.length ? tr(words.hudRecordLap) : tr(words.hudEchoRacing)
  } else cue.title = tr(rules[game.rule])
  if (format === 'leapfrog' || game.rule === 'draft') cue.progress = game.tow[p.id] / contestTuning.towTicks
  return cue
}

export function highlighted(game, cue, id) {
  return cue.team === undefined ? cue.target?.id === id : game.team[id] === cue.team
}

// Use the stopwatch slot. Keep both the action and the score legible
// without adding another row beneath the map or covering a fork sign.
export function objective(c, cue, edge, { ink, plate, stripe, label }) {
  const { color, title, value, progress, format } = cue
  const urgent = cue.alert && progress <= 0.25
  const width = format === 'echo' ? 79 : 52
  const right = value ? -20 - width : -21
  c.save()
  c.translate(edge, 88)
  plate(c, -174, -16, 160, 34, progress === undefined ? color : '#536280')
  if (progress !== undefined) stripe(c, -174, 14, 160 * progress, 4, urgent ? 'white' : color)
  c.save()
  c.translate(-151, 0)
  fillSymbol(c, marks[format], color)
  c.restore()
  label(c, title, (right - 135) / 2, 0, 18, 'white', 'center', 0, false, right + 135)
  if (urgent) {
    // A solid timer signals personal danger even in bright scenery.
    // Pop the digits once per second, keeping the plate itself still.
    stripe(c, -70, -13, 52, 25, color)
    label(c, value, -41, 0, 21 + 4 * cue.beat, ink, 'center', 0, true, 42)
  } else if (value) label(c, value, -18, 0, 21, color, 'right', 0, true, width - 2)
  c.restore()
}

// In a points race the next driver in the standings can already be across
// the line. Keep showing the leader's score even after the gates retire.
export function gateScore(c, cue, x, y, { mark, plate, label }) {
  if (!cue?.leader) return false
  const { color, gate } = cue
  const row = gate ? y - 9 : y
  mark(x - 25, y - 24, 153, 62)
  plate(c, x - 24, row - 13, 135, gate ? 51 : 30, color)
  label(c, '#1', x, row, 19, color)
  label(c, cue.leader, x + 65, row, 18, 'white', 'center', 0, false, 88)
  if (gate) {
    label(c, tr(words.hudGate), x - 12, y + 13, 16, color, 'left', 0, false, 50)
    label(c, gate, x + 104, y + 13, 17, 'white', 'right', 0, false, 61)
  }
  return true
}

// Keep the viewing seat visible even when both panes follow the same
// kart. The broadcast uses the actual target's portrait and live place.
export function spectatorPanel(c, w, p, viewer, local, layout, mode, lap, pens) {
  const { plate, label, portrait, stripe, driverBadge, mark, finishSeconds, ice, yellow, silver } = pens
  const { edge, W, bottom } = layout
  const { color, count, rank } = mode
  mark(16, 18, 222, 60)
  plate(c, 23, 24, 199, 45, color)
  driverBadge(c, 57, 46, driverLabel(viewer, local), color)
  label(c, tr(words.hudEliminated), 149, 47, 22, 'white', 'center', 0, true, 136)

  if (w.deadline || mode.target) {
    mark(edge - 162, 18, 170, 60)
    plate(c, edge - 156, 24, 144, 45, color)
    const title = w.deadline ? tr(words.hudFinishCountdown, finishSeconds(w))
      : tr(words.hudCut) + ' ' + mode.value
    label(c, title, edge - 79, 46, 20, 'white', 'center', 0, false, 130)
  }

  mark(12, bottom - 92, 416, 109)
  plate(c, 46, bottom - 73, 354, 65, ice)
  portrait(c, p.skin, 65, bottom - 44, 41)
  driverBadge(c, 65, bottom - 8, driverLabel(p, local), p.bot ? silver : ice)
  label(c, tr(words.hudWatching, p.name), 119, bottom - 51, 24, 'white', 'left', 0, false, 274)
  label(c, '#' + rank + ' / ' + count, 119, bottom - 24, 20, yellow, 'left')
  label(c, tr(words.mapLapNumber, lap) + ' / ' + w.laps, 226, bottom - 24, 18, ice, 'left', 0, false, 164)

  const speed = spectatorPace(w)
  if (speed > 1) {
    mark(W - 148, bottom - 64, 140, 62)
    plate(c, W - 141, bottom - 56, 107, 47, yellow)
    stripe(c, W - 131, bottom - 47, 6, 25, yellow)
    stripe(c, W - 121, bottom - 47, 6, 25, ice)
    label(c, speed + '×', W - 75, bottom - 32, 30, yellow, 'center', 2, true, 60)
  }
}
