import { channel, junction, samePath } from './branches.js'
import { dizzyTicks, tossTicks } from './fizz.js'
import { racePlace, standings } from './game.js'
import { copyContest, tracksWholeField as byScore } from './contest.js'
import { crossing } from './contest-results.js'
import * as words from './dictionary.js'
import { decimal, ordinal, tr } from './i18n.js'
import { medianShift } from './channels.js'
import { mix, smooth, tau } from './math.js'
import { clamp, hz, circuits, forwardSpeed, hoverHeight, roadHalfWidth } from './track.js'

const windowTicks = 2 * hz
const blend =
  'x d v lateral steer slide brake pitch roll heave pitchRate rollRate heaveRate charge altitude climb exposure'.split(
    ' '
  )
export const showLength = 3.45
// Match the range input's decimal endpoint exactly at the finish line.
export const motionLength = 2.98

// Retain poses only on the finishing straight. Each seat closes its own clip
// at the line, even when the second player finishes many seconds later.
// Network races record confirmed states before applying client smoothing.
export function cameraRoll(world, local) {
  const rolls = local.map((id) => ({ id, frames: [], finish: 0 }))
  return {
    capture() {
      const { tick, players, traps, ball, event, end } = world
      let frame
      for (const roll of rolls) {
        const racer = players[roll.id]
        if (roll.finish || end - racer.d > 300 || world.contest?.out[roll.id]) continue
        const tape = roll.frames
        const age = tick - (tape.at(-1)?.tick ?? -Infinity)
        if (age < (racer.finish ? 1 : 2)) continue
        // Keep the sample on either side of the opening frame. Network
        // arrivals may be irregular and the crossing can be between ticks.
        const first = (racer.finish || tick) - windowTicks
        while (tape.length > 1 && tape[1].tick <= first) tape.shift()
        frame ??= {
          tick,
          format: world.format,
          contest: copyContest(world),
          living: world.living?.slice(),
          players: players.map((r) => ({ ...r })),
          event,
          traps: traps.slice(),
          ball: ball && { ...ball },
        }
        tape.push(frame)
        roll.finish = racer.finish
      }
    },
    cut() {
      const order = byScore(world) ? null : standings(world)
      return rolls
        .filter((r) => r.finish && r.frames.length > 1 && r.finish - r.frames[0].tick > hz * 0.4)
        .map((roll) => {
          const { id, finish } = roll
          // Clock gaps cannot decide a points race.
          if (!order) return { ...roll, place: racePlace(world, id) }
          const rank = order.findIndex((p) => p.id === id)
          let duel
          for (const r of [order[rank - 1], order[rank + 1]]) {
            if (!r || !crossing(world, r)) continue
            const gap = (r.finish - finish) / hz
            if (Math.abs(gap) < (duel ? Math.abs(duel.gap) : 0.25)) duel = { id: r.id, gap }
          }
          return { ...roll, place: rank + 1, duel }
        })
    },
  }
}

// Live and replayed finishers coast past the timing beam. The official
// distance stays clamped to the line in every simulation and packet.
export function finishCoast(r, tick) {
  if (!r.finish) return 0
  const seconds = clamp((tick - r.finish) / hz, 0, 2)
  return forwardSpeed(r) * seconds * (1 - 0.14 * seconds)
}

// Each sample carries a countdown. A later throw or impact only belongs
// to the clip from its exact start, even if two throws share an interval.
function itemClock(r, a, b, tick, key, duration) {
  const next = b.players[r.id]
  const sample = next[key] && b.tick + next[key] - tick <= duration ? b : a
  const source = sample.players[r.id]
  const cut = r.rescue || (next.finish && next.finish <= tick) || (sample === a && tick >= b.tick)
  r[key] = cut ? 0 : Math.max(0, sample.tick + source[key] - tick)
  if (key === 'lob') r.target = r.lob ? source.target : 0
}

function pose(track, a, b, p, q, tick, first) {
  const span = (q.finish && !p.finish ? q.finish : b.tick) - a.tick
  const f = clamp((tick - a.tick) / Math.max(0.001, span), 0, 1)
  const r = { ...(f < 0.5 ? p : q) }
  for (const key of blend) r[key] = mix(p[key], q[key], f)
  if (p.lob || q.lob) itemClock(r, a, b, tick, 'lob', tossTicks)
  if (p.dizzy || q.dizzy) itemClock(r, a, b, tick, 'dizzy', dizzyTicks(r))
  if (p.air === q.air && p.jump && q.jump) r.jump = mix(p.jump, q.jump, f)
  else if (p.route === q.route && !p.rescue && !q.rescue && !!p.jump !== !!q.jump) {
    // A network sample can straddle takeoff or touchdown. Interpolate
    // the jump's clock until the exact contact tick, never half a packet
    // early. Keep the takeoff geometry with its matching clock.
    const source = p.jump ? p : q
    const jump = source.jump + (p.jump ? a.tick : b.tick) - tick
    const air = jump > 0 && jump <= source.air
    const state = air ? source : p.jump ? q : p
    r.jump = air ? jump : 0
    r.air = state.air
    r.glide = state.glide
    r.takeoff = state.takeoff
  }
  if (p.route !== q.route) {
    // Transform both samples into the common coordinate system at the seam.
    // Switch back to lane coordinates exactly as the nose crosses it.
    const fork = junction(track, p.route ? p.d : q.d)
    if (fork) {
      const path = p.route || q.route
      const seam = channel(fork, p.route ? fork.end : fork.start, path)
      const offset = seam.center / roadHalfWidth
      const left = p.route ? offset + p.x * seam.scale : p.x
      const right = q.route ? offset + q.x * seam.scale : q.x
      const x = mix(left, right, f)
      r.route = junction(track, r.d) ? path : 0
      r.x = r.route ? (x - offset) / seam.scale : x
    }
  }
  // Keep crossing rivals in view as they coast clear of the chequered line.
  // This motion after the timing beam has no effect on the official result.
  if (crossing(b, q) && q.finish >= first) {
    r.d += finishCoast(q, tick)
    r.finish = 0
  }
  return r
}

function camera(world, roll, racers, t, aspect, angle) {
  const { id, frames, duel } = roll
  const racer = racers[id]
  const variant = (world.seed + id) % 3
  const side = frames.at(-1).players[id].x > 0 ? -1 : 1
  const tall = smooth((1.25 - aspect) / 0.68)
  const move = smooth(t)
  // Use the same eased clock for the arc and the dolly. Both stop with
  // the kart at the timing beam before the frame is held for the photo.
  const arc = Math.sin(move * Math.PI)
  const shoulder =
    side * (variant === 0 ? 3.1 * arc : variant === 1 ? -1.7 + 3.55 * move : 2.7 - 3.4 * move)
  const fork = racer.route && junction(world.track, racer.d)
  const lane = fork ? channel(fork, racer.d, racer.route) : null
  const width = (lane?.scale ?? 1) * roadHalfWidth
  const center = lane?.center ?? 0
  const x = center + racer.x * width
  // In a photo finish, rise to bring both cars into frame. The operator
  // tracks the local seat until both drivers merge from their route.
  const other = duel && racers[duel.id]
  const gap = other ? other.d - racer.d : 0
  const merge = world.track.forks?.at(-1)?.end ?? 0
  const pair =
    other && !other.route && !racer.route
      ? smooth((Math.min(racer.d, other.d) - merge) / 23) *
        smooth((12 - gap) / 9) *
        smooth((gap + 7) / 3.5)
      : 0
  const focus = pair ? (other.x * roadHalfWidth - x) * 0.5 * pair : 0
  // Keep the normal camera's rail clearance and duel framing. A second
  // operator looks across the line, the third looks down from above it.
  const boom = x + shoulder * (1 - pair) + focus + (angle === 1 ? -1 : angle / 2) * (2.4 - pair)
  const sweep = variant === 2 ? 0.42 : -0.67
  const wide = smooth((aspect - 0.72) / 1.18)
  const chase = 10.35 - 3.28 * move + arc * (variant === 1 ? -0.52 : 0.46)
  const widen = (Math.abs(focus) + 2.31) * (1.7 - 0.67 * wide) * Math.max(1, 0.462 / aspect) + 1.85
  // Keep the boom inside the rear draw distance on narrow screens and
  // widen the lens when opposite sides of the road have to fit in frame.
  // Ease back with the nearer kart so a close pursuer stays visible
  // behind the winner and never drives through the camera plane.
  const tail = pair * Math.max(0, -gap) * smooth(-gap)
  const follow = chase + pair * 1.66
  const rear = Math.min(12.6, tail + 0.5 * (follow + widen + Math.hypot(follow - widen, 0.38)))
  // Blend back to the whole street as the two half-width lanes merge.
  const median = medianShift(lane)
  const axis = center - median
  const limit = 0.92 * (width + Math.abs(median))
  // Coast into the rail limit so a tracking shot never stops abruptly.
  const distance = Math.abs(boom - axis)
  const edge = 1.55
  const soften = clamp(distance - limit + edge, 0, 2 * edge)
  const reach = Math.min(limit, distance - soften ** 2 / (4 * edge))
  return {
    side: axis + Math.sign(boom - axis) * reach,
    rear,
    shutter: 1 - move,
    // Keep tall ears, raised hands and the nearest wheel inside the
    // letterbox. A race camera follows 79% of a jump, a photo follows all.
    eye: 5.3 - 2.55 * move + sweep * arc + pair * 1.31 + 0.21 * hoverHeight(racer) + angle,
    horizon: 154 + 125 * move - 30 * arc - pair * 41 + tall * (82 + pair * 29) - 36 * angle,
    zoom:
      (1 + 0.061 * move - pair * (0.074 + 0.17 * tall)) * (1 - angle * 0.1) *
      Math.min(1, (rear - tail - 1.85) / (widen - 1.85)),
  }
}

const slowMotion = t => t * (1.46 + t * (0.08 - 0.54 * t))
const opening = ({ frames, finish }) => Math.max(frames[0].tick, finish - windowTicks)

// Scan only when the driver opens the editor. A ranking change can also
// mean a gate award or elimination, so require a physical pass on tape.
export function lastPass(roll) {
  const { id, frames, finish } = roll
  const first = opening(roll)
  let mark = -Infinity
  for (const rival of frames[0].players) {
    let behind, tick, d
    for (const frame of frames) {
      const p = frame.players[id], q = frame.players[rival.id]
      if (frame.contest?.out[q.id]) break
      if (!samePath(p, q)) {
        behind = undefined
        continue
      }
      // A final network packet can contain two clamped distances. Compare
      // the rival's interpolated position at our finish, as pose() does.
      const end = q.finish || frame.tick
      const gap = (behind !== undefined && p.finish && end > finish
        ? mix(d, q.d, (finish - tick) / (end - tick))
        : q.d) - p.d
      if (behind !== undefined && gap < 0) {
        mark = Math.max(mark, mix(tick, p.finish || frame.tick, behind / (behind - gap)))
        behind = undefined
      } else if (gap > 0 || behind !== undefined) {
        tick = frame.tick
        d = q.d
        behind = gap
      }
    }
  }
  if (mark < first) return
  // Invert the camera's easing so seeking never changes its trajectory.
  let lo = 0, hi = 1
  for (let i = 0; i < 16; i++) {
    const t = (lo + hi) / 2
    if (mix(first, finish, slowMotion(t)) < mark) lo = t
    else hi = t
  }
  return hi * motionLength
}

export function replayAt(world, roll, elapsed, aspect = 16 / 9, angle = 0) {
  const { id, frames, finish } = roll
  const progress = clamp(elapsed / showLength, 0, 1)
  const t = clamp(elapsed / motionLength, 0, 1)
  // Start at race speed and arrive at the finish with zero playback velocity.
  const first = opening(roll)
  const tick = t === 1 ? finish : mix(first, finish, slowMotion(t))
  let i = 1
  while (i < frames.length - 1 && frames[i].tick < tick) i++
  const a = frames[i - 1],
    b = frames[i]
  const players = a.players.map((p, index) =>
    pose(world.track, a, b, p, b.players[index], tick, first)
  )
  for (const r of players) if (r.lob) {
    const target = players[r.target - 1]
    const crossing = b.players[r.target - 1]?.finish
    if (!target || !samePath(r, target) || (crossing && crossing <= tick)) r.lob = r.target = 0
  }
  const racer = players[id]
  racer.finish = 0
  racer.photo = smooth((t - 0.71) / 0.27)
  racer.place = roll.place
  if (roll.place === 1 && t > 0.82) racer.salute = smooth((t - 0.82) / 0.18)
  if (t === 1) racer.d = world.end
  return {
    world: { ...world, ...(tick < (a.tick + b.tick) * 0.5 ? a : b), tick, players, done: false },
    id,
    shot: camera(world, roll, players, t, aspect, angle),
    progress,
    finish,
    hold: Math.max(0, elapsed - motionLength),
    roll,
    first,
  }
}

const yellow = '#ffdc28',
  ice = '#71f5ff',
  ink = '#04102a'

function speedTrace(c, reel, x, y) {
  const { roll, world, id, first, finish } = reel
  const point = (tick, v) => [
    x + 106 * clamp((tick - first) / (finish - first), 0, 1),
    y + 14 - v * 0.23,
  ]
  c.lineWidth = 2
  c.lineJoin = 'round'
  const end = point(world.tick, world.players[id].v)
  c.beginPath()
  c.strokeStyle = ice
  let ahead = false
  for (const frame of roll.frames) {
    if (!ahead && frame.tick > world.tick) {
      c.lineTo(...end)
      c.stroke()
      c.beginPath()
      c.moveTo(...end)
      c.strokeStyle = '#365677'
      ahead = true
    }
    c.lineTo(...point(frame.tick, frame.players[id].v))
  }
  c.stroke()
  c.beginPath()
  c.arc(...end, 3.7, 0, tau)
  c.fillStyle = ice
  c.fill()
}

export function overlay(c, reel, width, height, time) {
  const { world, id, hold, progress, roll } = reel
  const { duel } = roll
  const racer = world.players[id]
  const place = hold ? roll.place : racePlace(world, id)
  const unit = Math.min(width / 550, height / 540)
  const W = width / unit,
    H = height / unit
  c.save()
  c.scale(unit, unit)
  const h = H * 0.088
  const top = h / 2,
    bottom = H - top
  const edge = Math.max(18, W * 0.032)
  const wide = W > 790
  const stack = h > 70 && !wide
  const base = stack ? bottom - h * 0.18 : bottom
  const data = stack ? bottom + h * 0.18 : bottom
  const title = 'italic 900 23px Kanit'
  const caption = '700 20px Outfit'
  c.textBaseline = 'middle'
  function text(str, x, y, color, font, max, align = 'left') {
    c.textAlign = align
    c.fillStyle = color
    c.font = font
    if (str.length > 8 && c.measureText(str).width > max * 1.17) {
      const glyphs = Array.from(str)
      do {
        glyphs.pop()
      } while (glyphs.length && c.measureText(glyphs.join('') + '…').width > max * 1.09)
      str = glyphs.join('') + '…'
    }
    c.fillText(str, x, y, max)
  }

  // The tape jumps back two seconds. Open on a short iris reveal which
  // settles into the permanent picture bars, leaving the kart visible.
  if (!reel.still && progress < 0.085) {
    const open = 1 - smooth(progress / 0.085)
    c.save()
    c.fillStyle = ink
    c.globalAlpha = open * 0.38
    c.fillRect(0, h, W, H - 2 * h)
    c.globalAlpha = 0.8
    const blade = (H / 2 - h) * open ** 1.7
    c.fillRect(0, h, W, blade)
    c.fillRect(0, H - h - blade, W, blade)
    c.restore()
  }

  const stripe = c.createLinearGradient(0, 0, W, 0)
  stripe.addColorStop(0, '#0e234b')
  stripe.addColorStop(0.38, '#050d23')
  stripe.addColorStop(1, ink)
  c.fillStyle = stripe
  c.fillRect(0, 0, W, h)
  c.fillRect(0, H - h, W, h)
  c.fillStyle = '#385177'
  c.fillRect(0, H - h, W, 2)
  c.fillStyle = yellow
  c.fillRect(0, H - h, W * progress, 2)

  // Slanted broadcaster mark and a circuit title clear of the skip control.
  c.save()
  c.translate(edge + 3, top)
  c.transform(1, 0, -0.22, 1, 0, 0)
  for (let i = 0; i < 2; i++) {
    c.fillStyle = i ? yellow : '#bb8729'
    c.fillRect(i * 8, -8, 5, 16)
  }
  c.restore()
  text(tr(words.resultSlowMotion), edge + 24, top, yellow, title, 112)
  text(circuits[world.track.circuit], edge + 142, top, 'white', caption, Math.min(210, W * 0.35))

  c.save()
  c.translate(edge + 26, base)
  c.transform(1, 0, -0.2, 1, 0, 0)
  c.fillStyle = place === 1 ? yellow : ice
  c.beginPath()
  c.roundRect(-25, -15, 50, 30, 6)
  c.fill()
  c.restore()
  text(ordinal(place), edge + 26, base, ink, title, 42, 'center')
  text(racer.name, edge + 66, base, 'white', caption, stack ? W * 0.56 : W * 0.31 - 70)
  text(time, W - edge, base, 'white', title, 116, 'right')
  if (duel && progress > 0.65) {
    const gap = Math.abs(duel.gap)
    const amount = gap < 0.0005 ? '< ' + tr(words.menuGapMilliseconds, 1) : tr(words.seconds, decimal(gap, 3))
    const opponent = world.players[duel.id].name
    let result
    if (!stack && !wide) result = gap ? tr(words.resultTimeGap, amount) : tr(words.resultTie)
    else if (!gap) result = tr(words.resultTiedWith, opponent)
    else if (duel.gap > 0) result = tr(words.resultAheadOf, amount, opponent)
    else result = tr(words.resultBehind, amount, opponent)
    c.globalAlpha = smooth((progress - 0.65) * 13)
    text(result, W * (stack ? 0.5 : 0.54), data, ice, caption, W * (stack ? 0.83 : 0.34), 'center')
    c.globalAlpha = 1
  } else {
    const speedX = W * 0.52 + (wide ? 37 : 0)
    if (wide) speedTrace(c, reel, speedX - 164, data)
    text(Math.round(racer.v * 3.6), speedX, data, ice, title, 54, 'right')
    text(tr(words.hudSpeedUnit), speedX + 7, data, '#b5cbec', '800 15px Outfit', 52)
  }
  if (hold > 0 && hold < 0.25) {
    c.fillStyle = 'rgba(255,249,230,' + 0.36 * (1 - hold / 0.25) ** 2 + ')'
    c.fillRect(0, h, W, H - 2 * h)
  }
  c.restore()
}
