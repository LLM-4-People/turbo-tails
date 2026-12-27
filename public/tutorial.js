import { step } from './game.js'
import { applyThrottle } from './assists.js'
import { routeChoices } from './route-map.js'
import {
  express,
  scenic,
  sky,
  water,
  crossings,
  cutBridge,
  voyages,
  routeRows,
  streamGoal,
  rescueTicks,
} from './branches.js'
import { warningAt } from './perils.js'
import { driftThreshold, hz, clamp, items, curve, circuits, forwardSpeed } from './track.js'
import { requiredSpeed } from './gaps.js'
import { trickCue } from './tricks.js'
import { touchKeys } from './controls.js'
import { axes, buttonLabel } from './bindings.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

// Keep the live vehicle, pickup and rescue rules. Each restart point
// gives even a heavy kart enough room to accelerate from a standstill.
const stages = [
  [words.driving, 0],
  [words.item, 169],
  [words.drift, 345],
  [words.lessonJumpStage, 549],
  [words.lessonForkStage, 783],
  [words.takeoff, 1140],
  [words.dive, 1509],
]
const firstRow = 253
const jump = { start: 675, end: 696 }
const circuit = 5
const rise = 1.4,
  sink = 0.8
const speed = requiredSpeed(jump)
const driftLine = 380
const turnStart = 420
const tiltAt = 54

export function practice(profile) {
  return [12, { practice: true, circuit, level: 0, power: 0, laps: 1 }, [profile]]
}

export function coach(w, controls) {
  const { getBindings, raceLabel } = controls
  const { track } = w
  const fork = { ...track.forks[0], start: 864, end: 1140 }
  const templates = voyages(track.length, w.seed, crossings(track.length, w.seed, 3))
  const flight = { ...templates.find((v) => v.kind === sky), start: 1230, end: 1464 }
  const dive = { ...templates.find((v) => v.kind === water), start: 1830, end: 2067 }
  const danger = { ...track.perils[0], start: 1602, end: 1662 }
  // Teach a visible shield. A jump or a speed boost can carry the learner
  // past the setup for the next corner. Later rows keep their normal draw.
  const boxes = [-0.63, 0, 0.63].map((x) => ({ type: 'box', x, d: firstRow, reward: 2 }))
  w.players.length = 1
  const pilot = w.players[0]
  const original = { ...pilot, x: 0 }
  Object.assign(track, {
    weather: [],
    schedule: [],
    zones: [],
    tunnels: [],
    rings: [],
    gaps: [jump],
    forks: [fork],
    perils: [danger],
    objects: routeRows([fork], [dive], boxes, w.seed),
  })
  const lastCone = track.objects.findLast((o) => o.route === express && o.type === 'cone')
  const star = track.objects.find((o) => o.route === scenic && o.type === 'star')
  w.nextBall = Infinity

  const earned = stages.map(() => false)
  const right = curve(track, 460) > 0
  const inside = right ? 1 : -1
  let index = 0,
    solo = false,
    device,
    automatic,
    tilting,
    braking,
    part,
    action,
    awardItem,
    at,
    waiting,
    failed,
    release,
    missed,
    regrip,
    useHeld

  function load(n) {
    index = n
    part = 0
    action = failed = ''
    waiting = missed = regrip = false
    at = -Infinity
    // A race has one voyage per lap. Switch after touchdown while
    // the dive is beyond sight so the student can learn both.
    track.voyages = [n === 6 ? dive : flight]
  }
  function control(key) {
    if (key !== 'retry') {
      if (!/^\d+$/.test(key) || !stages[key]) return
      solo = true
      index = Number(key)
    }
    load(index)
    Object.assign(pilot, original, { d: stages[index][1] })
    w.done = false
    w.deadline = 0
    w.traps = []
    // Keep the audio and controller event clocks moving across retries.
    w.tick = Math.max(0, w.tick)
  }
  control('retry')

  // Pause, blur and disconnect clear held inputs. Keep the charged kart
  // frozen until the learner takes hold again and deliberately lets go.
  const charged = () => index === 2 && part === 2 && pilot.charge >= driftThreshold
  function interrupt() {
    if (charged()) regrip = true
  }

  function award(note, item) {
    action = note
    awardItem = item
    earned[index] = true
    at = w.tick
  }
  function retry(note, input) {
    failed = note
    release = input.gas > 0.1
    waiting = true
    w.done = false
  }

  // Hold the real simulation at a teachable instant. Poll controls even
  // while held, then feed the student's actual input to the race rules.
  // Releasing a charged drift or tapping at the apex is never automated.
  function hold(input, freshUse) {
    const { d, v, x, charge, item, route } = pilot
    if (action || pilot.rescue) return false
    if (index === 0) {
      if (part === 1 && d >= 57 && v >= 10) return !(Math.abs(input.steer) > 0.2)
      if (part === 2 && d >= 113 && v >= 10) return !(input.brake > 0.15)
    } else if (index === 1) {
      return item && d >= firstRow + 12 && !freshUse
    } else if (index === 2) {
      if (charged()) {
        if (input.drift) regrip = false
        return input.drift || regrip
      }
      if (!part && d >= driftLine && v >= 10 && x * inside > -0.25)
        return !(input.steer * inside < -0.2)
      if (part === 1 && d >= 434 && v > 25) {
        // Let the player spend a turbo banked on the approach. A full
        // gauge must be emptied before this bend can add any charge.
        if (charge && !input.drift) return false
        return !(input.drift && input.steer * inside > 0.2 && charge < 1)
      }
    } else if (index === 3) {
      const cue = trickCue(pilot)
      return cue?.perfect && cue.held === !!input.drift && d + (v * pilot.jump) / hz >= jump.end
    } else if (index === 4) {
      return !part && v >= 10 && d >= fork.start - 42 && !(Math.abs(input.steer) > 0.2)
    } else if (index === 5) {
      return route === sky && d >= flight.start + tiltAt && (!input.drift || input.brake > 0.15)
    } else if (d >= danger.start - 63 && d < danger.start && v >= 10 && x * danger.side > -0.27) {
      return !(input.steer * danger.side < -0.2)
    } else if (route === water) {
      if (!part) return d >= dive.start + tiltAt && (!(input.brake >= 0.5) || input.drift)
      return d >= dive.start + 118 && (!input.drift || input.brake > 0.15)
    }
    return false
  }

  function drive(input = {}, pad, auto = false, tilt = false) {
    if (w.done) return
    device = pad?.awaitingInput ? undefined : pad
    automatic = auto
    tilting = tilt
    braking = !!input.brake
    if (failed) {
      if (!(input.gas > 0.1)) release = false
      if (release || !(input.gas > 0.1)) return
      control('retry')
    }
    // A button held before collection cannot count as learning to use a
    // bonus. Waiting for a fresh press also protects repeated input frames.
    const freshUse = input.use && !useHeld
    useHeld = !!input.use
    waiting = !!hold(input, freshUse)
    if (waiting) return
    // Throttle moves the kart, but only a real gas press can restart a drill.
    const command = auto || input.use ? { ...input, use: freshUse } : input
    if (auto) applyThrottle(command)
    const { item, v: before, charge } = pilot
    step(w, [command])
    const { d, fx, stamp, v, rescue, landing, route, altitude, trim } = pilot
    if (rescue) {
      missed = true
      return
    }
    if (!action) {
      if (index === 0) {
        if (!part && command.gas > 0.1 && v >= 12) part = 1
        else if (part === 1 && v >= 10 && Math.abs(input.steer) > 0.2) part = 2
        else if (part === 2 && input.brake > 0.15 && v < before) award(words.lessonBrakingSuccess)
      } else if (index === 1) {
        if (freshUse && item && !pilot.item) award(words.lessonItemUsed, item)
        else if (!pilot.item && d > firstRow + 3) retry(words.lessonMissedBubble, input)
      } else if (index === 2) {
        // The approach curves the other way. Its charge and boost are
        // real, but only a slide that gains charge in this bend qualifies.
        if (!part && d >= driftLine && pilot.x * inside <= -0.25) part = 1
        else if (part === 1 && d >= turnStart && input.steer * inside > 0.2 && pilot.charge > charge)
          part = 2
        if (part === 2 && stamp === w.tick && fx === 'drift') award(words.lessonDriftBoost)
        else if (part === 2 && !pilot.charge) part = 1
        if (!action && d >= 529) retry(words.lessonRetryDrift, input)
      } else if (index === 3) {
        if (missed) retry(words.lessonNeedsSpeed, input)
        else if (d >= jump.end && landing === w.tick) {
          if (fx === 'perfect' || fx === 'stunt')
            award(fx === 'perfect' ? words.lessonPerfectTrick : words.lessonTrickLanded)
          else retry(words.lessonRetryTrick, input)
        }
      } else if (index === 4) {
        if (v >= 10 && Math.abs(input.steer) > 0.2) part = 1
        if (pilot.stun) retry(words.lessonConeHit, input)
        else if (part && route === express && d > lastCone.d) award(words.lessonCleanShortcut)
        else if (part && route === scenic && pilot.boxD > fork.start) award(words.lessonItemCollected)
      } else if (index === 5) {
        if (route === sky && trim > 0 && altitude >= rise) award(words.lessonClimbSuccess)
        else if (d >= flight.end) retry(words.lessonRetryClimb, input)
      } else if (missed) retry(words.lessonDodgeThorns, input)
      else if (route === water) {
        if (!part && trim < 0 && altitude <= -sink) part = 1
        if (part && trim > 0 && altitude >= sink) award(words.lessonDiveSuccess)
      } else if (d >= dive.end) retry(words.lessonRetryDive, input)
    }

    // Crossing a checkpoint alone never unlocks a lesson, even on a
    // replay where the player has already earned that medal.
    const next = stages[index + 1]
    if (next && d >= next[1]) {
      if (!action) retry(words.lessonTryAgain, input)
      else if (solo) w.done = true
      else load(index + 1)
    }
  }

  function lane({ short, title, distance }) {
    return (short ? title : tr(words.item)) + ' ' + distance
  }

  function instruction(touch) {
    const p = pilot
    const { buttons, axis } = getBindings()[0]
    const control = (action) => device ? buttonLabel(buttons[action][0], device)
      : touch ? touchKeys[action] : raceLabel(0, action)
    const gas = control('gas')
    if (failed)
      return [
        tr(failed),
        release ? tr(words.lessonReleaseToRetry, gas)
          : automatic && touch && !device ? tr(words.lessonTapToRetry, gas) : tr(words.lessonRestartAtMarker, gas),
      ]
    if (p.rescue)
      return [tr(words.lessonReturningToTrack), tr(words.lessonRescuePenalty), 1 - p.rescue / rescueTicks]
    const warning = index === 6 && warningAt(w, p)
    if (warning && p.exposure)
      return [warning.hint, tr(words.lessonLeaveDanger), p.exposure / 100]
    if (w.tick - at < hz)
      return [awardItem ? tr(action, items[awardItem]) : tr(action), tr(words.lessonWellDone), 1]
    const accelerate = (manual) => !automatic ? tr(manual, gas)
      : braking ? tr(words.lessonReleaseToAccelerate, control('brake')) : tr(words.lessonAutoAccelerate)
    if (p.v < 10 && !p.jump && !waiting && !(index === 1 && p.item)) {
      const pause = device ? tr(words.lessonControllerPause, control('pause'))
        : touch ? tr(words.lessonTouchPause)
        : tr(words.lessonKeyboardPause, control('pause'))
      return [accelerate(words.lessonHoldToAccelerate), pause]
    }
    if (index === 0) {
      if (action) return [tr(words.lessonRegainSpeed), accelerate(words.lessonAccelerateHint)]
      if (part === 2) return [tr(words.lessonBrakeControl, control('brake')), tr(words.lessonSlowBeforeTurn)]
      if (part === 1) {
        const steer = device && axis !== -1 ? tr(words.lessonSteerWithStick, axes[axis].toLowerCase())
          : !device && tilting ? tr(words.lessonSteerWithTilt)
          : !device && touch ? tr(words.lessonSteerWithArrows)
          : tr(words.lessonSteerWithButtons, control('left'), control('right'))
        return [tr(words.lessonTrySteering), steer]
      }
      return [accelerate(words.lessonHoldGas), tr(words.lessonBuildSpeed), p.v / 12]
    }
    if (index === 1) {
      if (action) return [tr(words.lessonKeepMomentum), tr(words.lessonItemCapacity)]
      if (p.item) {
        const use = control('use')
        return [useHeld ? tr(words.lessonReleaseControl, use) : tr(words.lessonPressControl, use), tr(words.lessonUseItem, items[p.item])]
      }
      return [tr(words.lessonAimForBubble), tr(words.lessonCollectBubble)]
    }
    const slide = control('drift')
    if (index === 2) {
      if (action) return [tr(words.lessonNextStage), tr(words.lessonJumpApproach)]
      if (regrip) return [tr(words.lessonPressControl, slide), tr(words.lessonRestartDrift, slide), 1]
      if (charged())
        return [tr(words.lessonReleaseDrift, slide), tr(words.lessonTriggerBoost), 1]
      if (!part) return right
        ? [tr(words.lessonRightTurn), tr(words.lessonMoveLeft)]
        : [tr(words.lessonLeftTurn), tr(words.lessonMoveRight)]
      if (p.v <= 25) return [accelerate(words.lessonAccelerateControl), tr(words.lessonDriftSpeed), p.v / 25]
      if (p.d < turnStart) return [tr(words.lessonHoldLine), tr(words.lessonPrepareDrift, slide)]
      const prompt = right ? tr(words.lessonDriftRight, slide) : tr(words.lessonDriftLeft, slide)
      if (part === 1 && p.charge >= 1) return [prompt, tr(words.lessonRestartDrift, slide)]
      return [prompt, tr(words.lessonChargeDrift), part === 2 ? p.charge / driftThreshold : 0]
    }
    if (index === 3) {
      if (p.jump) {
        const cue = trickCue(p)
        if (cue)
          return [
            cue.held
              ? tr(words.lessonReleaseControl, slide)
              : cue.perfect
                ? tr(words.lessonTrickNow, slide)
                : tr(words.lessonAimForTrickZone),
            tr(words.lessonTapAtApex, slide),
            cue.progress,
            cue,
          ]
        return [p.twist ? tr(words.barrelRoll) : tr(words.lessonPrepareLanding), tr(words.lessonHoldCourse)]
      }
      if (action) return [tr(words.lessonPickLine), tr(words.lessonForkAhead)]
      const tip =
        Math.abs(p.x) > 0.87
          ? tr(words.lessonCenterRamp)
          : tr(words.lessonTrickHint, slide)
      return [tr(words.lessonJumpSpeed, Math.ceil(speed * 3.6)), tip, forwardSpeed(p) / speed]
    }
    if (index === 4) {
      if (p.route === scenic) {
        if (!action) return [tr(words.lessonAimForBubbles), tr(words.lessonChainBoosts)]
        if (p.d < star?.d) return [tr(words.lessonAimForStar), tr(words.lessonStarEffect)]
        return [tr(words.lessonSaveItems), tr(words.lessonFullInventory)]
      }
      if (action) return [tr(words.lessonRoadsMerge), tr(words.lessonTakeoffAhead)]
      if (p.route === express) {
        const tip = cutBridge(fork) && !p.tether ? tr(words.lessonAvoidConesAndEdge) : tr(words.lessonAvoidCones)
        return [tr(words.shortcut), tip]
      }
      const [leftLane, rightLane] = routeChoices(fork)
      return [tr(words.lessonPickRoute), '← ' + lane(leftLane) + '     ' + lane(rightLane) + ' →']
    }
    const brake = control('brake')
    const flying = index === 5
    if (flying && p.d >= flight.end) return [tr(words.lessonBackOnGround), tr(words.lessonThornWarning)]
    if (warning) return [warning.title, tr(words.lessonFollowChevrons, warning.hint)]
    if (!flying && p.d >= dive.end) return [tr(words.lessonFinalStretch), tr(words.lessonRaceToFlag)]
    if (p.route !== (flying ? sky : water))
      return [
        flying ? tr(words.lessonPrepareTakeoff) : tr(words.lessonPrepareDive),
        tr(words.lessonVerticalControls, slide, brake),
      ]
    if (flying) {
      if (!action) return [tr(words.lessonClimbControl, slide), tr(words.lessonAvoidEdges), p.altitude / rise]
      if (p.stream >= streamGoal) return [tr(words.airBoost), tr(words.lessonLandingHint)]
      return [tr(words.lessonAltitudeReached), tr(words.lessonGoldRibbon), p.stream / streamGoal]
    }
    if (action) return [tr(words.lessonDivePraise), tr(words.lessonHeadToSurface)]
    if (!part)
      return [
        tr(words.lessonDiveControl, brake),
        device && waiting ? tr(words.lessonFullTrigger, brake)
          : automatic ? tr(words.lessonHoldToDive) : tr(words.lessonKeepGasHeld, gas),
        -p.altitude / sink,
      ]
    return [
      tr(words.lessonRiseControl, slide),
      tr(words.lessonReleaseToRise, brake),
      (p.altitude + sink) / (2 * sink),
    ]
  }

  function draw(c, width, height, touch, pens) {
    const now = w.tick
    const [message, tip, value, target] = instruction(touch && controls.touchDriving !== false)
    const { label, plate, gradient, stripe, glint, yellow: gold, ice } = pens
    const mint = '#59ffce'
    const tint =
      pilot.exposure || failed
        ? '#ff6677'
        : action
          ? mint
          : waiting || value >= 1 || target?.perfect
            ? gold
            : ice
    const pop = now - at < 24 ? 1 + 0.043 * Math.sin((Math.PI * (now - at)) / 24) : 1
    c.save()
    // Leave the pause control clear even in a narrow portrait viewport.
    const compact = width < 780
    c.translate(width / 2 - (compact ? 36 : 0), Math.max(16, height * 0.032))
    c.scale(pop, pop)
    const span = Math.min(590, width - 182)
    const half = span * 0.5
    const start = -half + 35
    const marks = half - 26 - 25 * stages.length
    plate(c, -half - 12, 0, span, 121, tint)
    for (let i = 0; i < stages.length; i++) {
      const color = i === index && !action ? gold : earned[i] ? mint : '#526f9e'
      stripe(c, marks + 25 * i, 18, 21, 9, color)
    }
    const stage = tr(stages[index][0]).toUpperCase()
    label(
      c,
      waiting ? tr(words.lessonYourTurn, stage) : index + 1 + '  /  ' + stages.length + '    ' + stage,
      start,
      23,
      compact ? 23 : 21,
      tint,
      'left',
      0,
      true,
      marks - start - 10
    )
    if (action && now - at < hz) glint(c, -half + 13, 22, 10)
    label(c, message, 0, 59, 30, 'white', 'center', 0, true, span - 40)
    label(c, tip, -5, 91, compact ? 23 : 21, 'white', 'center', 0, false, span - 40)
    if (value !== undefined) {
      const len = span - 40
      const x = -len / 2 - 12
      stripe(c, x, 106, len, 8, '#465c85')
      stripe(c, x, 106, len * clamp(value, 0, 1), 8, gradient(c, 106, 8, 'white', tint))
      if (target) {
        stripe(c, x + len * target.start, 106, len * (target.end - target.start), 8, gold)
        stripe(c, x + len * value - 3, 100, 5, 20, 'white')
      }
    }
    c.restore()
  }
  w.lesson = {
    step: drive,
    control,
    interrupt,
    draw,
    earned,
    get waiting() {
      return waiting
    },
    get index() {
      return index
    },
  }
}

export function lessonMenu({ dialog, action, button, stack, localPlay, mobileGuide = '' }) {
  const hint = localPlay ? words.lessonSplitHint : words.lessonMultiplayerHint
  const mode = localPlay ? tr(words.splitScreen) : tr(words.multiplayer)
  dialog(
    'tutorial',
    tr(words.tutorial),
    '<div class="race-line map' +
      circuit +
      '"><div><b>' +
      circuits[circuit] +
      '</b><span>' +
      tr(words.lessonOverview, stages.length) +
      '</span></div></div>' +
      stack(
        '<p>' + tr(words.lessonIntroduction) + '</p>' + mobileGuide +
          action('learn', tr(words.lessonStart), 'steering-wheel', 'data-primary') +
          button('pair', tr(words.lessonConnectController), 'link-simple') +
          button('test', tr(words.testControllers), 'game-controller') +
          '<p>' + tr(hint, '<strong>' + mode + '</strong>') + '</p>'
      )
  )
}
export function lessonPause(button) {
  return button('lesson-retry', tr(words.lessonRetryStage), 'arrow-clockwise')
}
export function graduate(w, { dialog, action, button, stack }) {
  const { earned } = w.lesson
  dialog(
    'graduated',
    tr(words.lessonProgress),
    stack(
      '<p><strong>' +
        earned.filter(Boolean).length +
        ' / ' +
        earned.length +
        '</strong> · ' + tr(words.lessonChooseReplay) + '</p>' +
        '<div class="stack" style="grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))">' +
        stages
          .map(([name], i) =>
            button(
              'lesson-' + i,
              tr(name),
              earned[i] ? 'check' : 'arrow-clockwise',
              earned[i] ? 'soft on' : 'soft'
            )
          )
          .join('') +
        button('learn', tr(words.lessonFullLap), 'arrow-clockwise') +
        '</div><div class="row">' +
        action('lesson-race', tr(words.quickRace), 'flag-checkered', 'data-primary') +
        button('quit', tr(words.menu)) +
        '</div>'
    )
  )
}
