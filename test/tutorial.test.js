import { test } from 'node:test'
import assert from 'node:assert/strict'
import { practice, coach, lessonPause } from '../public/tutorial.js'
import { createBindings, defaultBindings, remap } from '../public/bindings.js'
import { createGame, idle } from '../public/game.js'
import { sky, water, jet, express, scenic, pathCurve, rescueTicks } from '../public/branches.js'
import { clamp, curve, driftThreshold, hz, sight } from '../public/track.js'
import { trickCue } from '../public/tricks.js'
import { inputSession, touchKey } from './input-session.js'

function lesson(profile, controls = createBindings()) {
  const game = createGame(...practice(profile))
  coach(game, controls)
  return game
}

test('practice isolates the selected kart and does not modify profiles or ordinary races', () => {
  const profile = Object.freeze({ car: 3, skin: 5, name: 'Max' })
  const w = lesson(profile)
  const plain = createGame(...practice(profile))
  assert.equal(w.players.length, 1)
  assert.ok(plain.players.length > 1 && plain.track.schedule.length)
  assert.equal(plain.lesson, undefined)
  const [p] = w.players
  assert.equal(p.car, profile.car)
  assert.equal(p.skin, profile.skin)
  assert.equal(p.name, profile.name)
  for (let i = 0; i < 120; i++) w.lesson.step(idle)
  assert.equal(w.lesson.index, 0)
  assert.equal(w.lesson.earned.some(Boolean), false)
  assert.equal(p.d, 0)
})

const gas = { gas: 1 }
const stepTo = (w, predicate, input = gas, auto = false) => {
  for (let i = 0; i < hz * 14 && !predicate() && !w.done; i++) w.lesson.step(input, undefined, auto)
  assert.ok(predicate(), 'Expected lesson checkpoint before ' + w.players[0].d + ' m')
}

function readPrompt(w, touch = false) {
  const pen = () => {}
  const canvas = { save: pen, restore: pen, scale: pen, translate: pen }
  const lines = []
  w.lesson.draw(canvas, 680, 1190, touch, {
    plate: pen,
    stripe: pen,
    gradient: pen,
    glint: pen,
    label: (_, text) => lines.push(text),
  })
  return lines.join(' ')
}

function stays(w, index, input = gas, auto = false) {
  stepTo(w, () => w.lesson.waiting, input, auto)
  const tick = w.tick
  const position = w.players[0].d
  for (let i = 0; i < 5 * 60 * hz; i++) w.lesson.step(input, undefined, auto)
  assert.equal(w.lesson.index, index)
  assert.equal(w.tick, tick)
  assert.equal(w.players[0].d, position)
  assert.equal(w.done, false)
}

test('steering and braking each wait for their own input, including on an analogue trigger', () => {
  const w = lesson({})
  const [p] = w.players
  assert.doesNotMatch(
    lessonPause((name) => name),
    /skip/
  )
  w.lesson.control('skip')
  stays(w, 0)
  assert.ok(p.v > 10)
  assert.equal(w.lesson.earned[0], false)
  // A tiny amount of stick drift or trigger noise cannot clear a goal.
  stays(w, 0, { gas: 1, steer: 0.05, brake: 0.04 })
  w.lesson.step({ gas: 1, steer: -0.62 })
  stays(w, 0)
  assert.equal(w.lesson.earned[0], false)
  const before = p.v
  w.lesson.step({ gas: 1, brake: 0.8 })
  assert.ok(p.v < before)
  assert.equal(w.lesson.earned[0], true)
  stepTo(w, () => w.lesson.index === 1)
})

test('mobile throttle starts the kart, gives way to braking and leaves steering and braking to the learner', () => {
  const w = lesson({})
  const [p] = w.players
  const handsOff = Object.freeze({ ...idle })
  w.lesson.step(handsOff, undefined, false)
  assert.equal(p.v, 0)
  w.lesson.step(handsOff, undefined, true)
  assert.ok(p.v > 0)
  assert.match(readPrompt(w, true), /accélère tout seul.*Pause/)
  stays(w, 0, handsOff, true)
  assert.match(readPrompt(w, true), /Tourne avec les flèches/)
  const tick = w.tick
  w.lesson.step(handsOff, undefined, true, true)
  assert.equal(w.tick, tick)
  assert.match(readPrompt(w, true), /Incline.*flèches/)
  w.lesson.step({ steer: -0.6 }, undefined, true, true)
  stays(w, 0, handsOff, true)
  assert.match(readPrompt(w, true), /Freine avec Frein/)
  assert.equal(w.lesson.earned[0], false)
  w.lesson.step(Object.freeze({ gas: 1, brake: 0.8 }), undefined, true)
  assert.equal(w.lesson.earned[0], true)

  w.lesson.control('retry')
  p.v = 8
  w.lesson.step(Object.freeze({ gas: 1, brake: 0.3 }), undefined, true)
  const speed = p.v
  assert.match(readPrompt(w, true), /Relâche Frein pour accélérer/)
  w.lesson.control('retry')
  p.v = 8
  w.lesson.step({ brake: 0.3 })
  assert.equal(p.v, speed)
})

test('mobile retries wait for a new physical gas press, even when braking suppressed a held pedal', () => {
  const w = lesson({})
  const [p] = w.players
  w.lesson.control('1')
  const start = p.d
  const row = w.track.objects.find(o => o.type === 'box').d
  for (const raw of [idle, Object.freeze({ gas: 1, brake: true })]) {
    p.d = row + 4
    stays(w, 1, raw, true)
    if (raw.gas) assert.match(readPrompt(w, true), /Relâche Gaz/)
    const tick = w.tick
    stays(w, 1, idle, true)
    assert.equal(w.tick, tick)
    assert.match(readPrompt(w, true), /Touche Gaz pour réessayer/)
    w.lesson.step(gas, undefined, true)
    assert.equal(w.lesson.waiting, false)
    assert.equal(w.tick, tick + 1)
    assert.ok(p.d >= start && p.d < start + 1)
    assert.equal(w.lesson.earned[1], false)
  }
})

test('mobile throttle cannot use an item, drift, perform a trick, pick a route, fly or dive', () => {
  const w = lesson({})
  const [p] = w.players
  for (const index of [1, 2, 3, 4, 5, 6]) {
    w.lesson.control(String(index))
    if (index === 6) {
      stays(w, index, idle, true)
      assert.ok(p.d < w.track.perils[0].start)
      Object.assign(p, { d: w.track.voyages[0].start - 0.5, v: 42 })
      w.lesson.step(idle, undefined, true)
    }
    stays(w, index, index === 1 ? Object.freeze({ use: true }) : idle, true)
    assert.equal(w.lesson.earned[index], false)
    if (index === 1) assert.equal(p.item, 2)
    if (index === 2) assert.ok(p.d < 420)
    if (index === 3) assert.ok(trickCue(p)?.perfect)
    if (index === 4) assert.ok(p.d < w.track.forks[0].start)
    if (index === 5) assert.equal(p.route, sky)
  }
  assert.equal(p.route, water)
  assert.match(readPrompt(w, true), /Plonge avec Frein.*jauge/)
  const sink = Object.freeze({ brake: true })
  w.lesson.step(sink, undefined, true)
  stays(w, 6, sink, true)
  assert.ok(p.altitude < 0)
  assert.match(readPrompt(w, true), /Remonte avec Glisse.*Relâche Frein/)
  stepTo(w, () => w.lesson.earned[6], { drift: true }, true)
  assert.ok(p.altitude > 0)
})

test('holding use before a pickup cannot clear the drill, even after an earlier success', () => {
  const w = lesson({})
  const [p] = w.players
  w.lesson.control('1')
  const d = p.d
  stays(w, 1, { gas: 1, use: true })
  assert.equal(p.item, 2)
  assert.ok(p.d > d)
  assert.equal(w.lesson.earned[1], false)
  w.lesson.control('retry')
  assert.equal(w.lesson.index, 1)
  assert.equal(p.d, d)
  assert.equal(p.item, 0)
  assert.equal(p.v, 0)
  stays(w, 1)
  w.lesson.step({ use: true })
  assert.equal(w.lesson.earned[1], true)
  assert.ok(p.shield > 0)
  assert.equal(p.item, 0)
  stepTo(w, () => w.done)
  w.lesson.control('1')
  stays(w, 1)
  assert.ok(p.item)
  assert.equal(w.lesson.earned[1], true)
})

test('a left-only approach turbo cannot satisfy the right-hand drift on a lap or a replay', () => {
  for (const replay of [false, true]) {
    const w = lesson({})
    const [p] = w.players
    if (replay) w.lesson.control('2')
    else {
      stepTo(w, () => w.lesson.waiting)
      w.lesson.step({ gas: 1, steer: 1 })
      stepTo(w, () => w.lesson.waiting)
      w.lesson.step({ gas: 1, brake: true })
      stepTo(w, () => p.item)
      w.lesson.step({ gas: 1, use: true })
      stepTo(w, () => w.lesson.index === 2)
    }
    const left = { gas: 1, steer: -1, drift: true }
    stepTo(w, () => p.v >= 25)
    stepTo(w, () => p.charge >= driftThreshold, left)
    assert.ok(p.d < 380)
    assert.match(readPrompt(w), /Place-toi à gauche/)
    if (replay) {
      w.lesson.step(gas)
      assert.equal(p.fx, 'drift')
      assert.equal(w.lesson.earned[2], false)
    }
    stays(w, 2, left)
    assert.ok(p.d >= 420 && p.d < 529 && p.x <= -0.25)
    assert.match(readPrompt(w), /Maj \+ tourne à droite/)
    assert.equal(w.lesson.earned[2], false)
    if (!replay) assert.equal(p.charge, 1)
    w.lesson.step(gas)
    assert.equal(w.lesson.earned[2], false)
    stays(w, 2)
    assert.match(readPrompt(w), /Maj \+ tourne à droite/)
    const right = { gas: 1, steer: 1, drift: true }
    w.lesson.step(right)
    stays(w, 2, right)
    assert.match(readPrompt(w), /Déclenche le turbo/)
    w.lesson.step(gas)
    assert.equal(w.lesson.earned[2], true)
  }
})

function chargedDrill(controls) {
  const w = lesson({}, controls)
  const [p] = w.players
  const inside = Math.sign(curve(w.track, 460))
  w.lesson.control('2')
  stays(w, 2)
  assert.ok(p.d < 420)
  stepTo(w, () => p.x * inside < -0.52, { gas: 1, steer: -inside })
  stays(w, 2)
  assert.ok(p.d >= 420 && p.d < 529)
  const slide = { gas: 1, drift: true, steer: inside }
  w.lesson.step(slide)
  stays(w, 2, slide)
  assert.ok(p.charge >= driftThreshold)
  assert.equal(w.lesson.earned[2], false)
  return w
}

test('the drift drill waits for the outside line, the slide, then the actual turbo release', () => {
  const w = chargedDrill()
  w.lesson.step(gas)
  assert.ok(w.players[0].boost)
  assert.equal(w.lesson.earned[2], true)
})

test('interrupting a charged drift waits for a new press and release on the current device', () => {
  const controls = createBindings()
  controls.setBindings(remap(defaultBindings(), 0, 'keys', 'drift', 0, 'KeyX'))
  for (const [pad, touch, key] of [[undefined, false, 'X'], [{ id: 'DualSense' }, false, 'R1'], [undefined, true, 'Glisse']]) {
    const w = chargedDrill(controls)
    const [p] = w.players
    const before = [w.tick, p.charge, p.d]
    for (let pause = 0; pause < 2; pause++) {
      w.lesson.interrupt()
      for (const input of [idle, gas, { brake: 1 }, { steer: 1 }, { use: true }])
        w.lesson.step(input, pad, touch)
      assert.ok(readPrompt(w, touch).includes('Appuie sur ' + key))
      w.lesson.step({ drift: true }, pad, touch)
      assert.ok(readPrompt(w, touch).includes('Relâche ' + key))
      assert.deepEqual([w.tick, p.charge, p.d], before)
      assert.ok(w.lesson.waiting && !w.lesson.earned[2] && !p.boost)
    }
    w.lesson.step(idle, pad, touch)
    assert.ok(w.lesson.earned[2] && p.boost)
  }
})

test('the drift drill requires a real finger release after cancellation or capture loss', t => {
  for (const end of ['pointercancel', 'lostpointercapture']) {
    const { controls, document } = inputSession(t)
    const { send } = touchKey(document, 'drift')
    const w = chargedDrill(controls)
    const [p] = w.players
    const charge = p.charge
    controls.bind({ menu: () => false, interrupt: w.lesson.interrupt })
    const step = () => w.lesson.step(controls.read(0, false, []))
    send('pointerdown')
    step()
    send(end)
    step()
    assert.equal(p.charge, charge)
    assert.ok(w.lesson.waiting && !p.boost && !w.lesson.earned[2])
    send('pointerdown')
    step()
    send('pointerup')
    send('lostpointercapture')
    step()
    assert.ok(p.boost && w.lesson.earned[2])
  }
})

test('a missed pad sample cannot spend tutorial drift before a fresh release', t => {
  for (const sony of [false, true]) {
    const r1 = { pressed: false }
    const pad = { index: 0, id: 'DualSense', connected: true, axes: [0, 0], buttons: [,,,,, r1], sony }
    const devices = [pad]
    const { controls, root } = inputSession(t, { devices })
    const w = chargedDrill(controls)
    const [p] = w.players
    const charge = p.charge
    const poll = controls.bind({
      menu: () => false, interrupt: w.lesson.interrupt, changed() {}, unlock() {},
    })
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
    poll(0)
    const advance = ms => w.lesson.step(controls.read(0, false, poll(ms)))
    r1.pressed = true
    advance(17)
    if (sony) devices[0] = { ...pad, awaitingInput: true, buttons: [] }
    else devices[0] = null
    advance(34)
    devices[0] = pad
    advance(51)
    r1.pressed = false
    advance(68)
    assert.equal(p.charge, charge)
    assert.ok(w.lesson.waiting && !p.boost && !w.lesson.earned[2])
    r1.pressed = true
    advance(85)
    r1.pressed = false
    advance(102)
    assert.ok(p.boost && w.lesson.earned[2])
  }
})

test('retry clears the interrupted drift without spending it or advancing the lesson', () => {
  const w = chargedDrill()
  w.lesson.interrupt()
  w.lesson.control('retry')
  const [p] = w.players
  stays(w, 2)
  assert.ok(p.d < 420 && !p.charge && !p.boost && !w.lesson.earned[2])
  assert.match(readPrompt(w), /Place-toi à gauche/)
})

test('a trick waits at the apex for a fresh tap and awards only on landing', () => {
  for (const held of [false, true]) {
    const w = lesson({})
    const [p] = w.players
    w.lesson.control('3')
    stays(w, 3, { gas: 1, drift: held })
    assert.ok(trickCue(p)?.perfect)
    if (held) w.lesson.step(gas)
    stays(w, 3)
    assert.ok(trickCue(p)?.perfect)
    w.lesson.step({ gas: 1, drift: true })
    assert.ok(p.twist)
    assert.equal(w.lesson.earned[3], false)
    stepTo(w, () => p.landing)
    assert.equal(w.lesson.earned[3], true)
  }
})

test('autopilot cannot choose a fork, earn lift, skip the dive, or finish without resurfacing', () => {
  for (const index of [4, 5, 6]) {
    const w = lesson({})
    const [p] = w.players
    w.lesson.control(String(index))
    if (index === 5 || index === 6) {
      const f = w.track.voyages[0]
      Object.assign(p, { d: f.start - 0.5, v: 42 })
    }
    stays(w, index)
    assert.equal(w.lesson.earned[index], false)
    if (index === 4) {
      assert.ok(p.d < w.track.forks[0].start)
      w.lesson.step({ gas: 1, steer: 0.8 })
      assert.equal(w.lesson.waiting, false)
    } else if (index === 5) {
      assert.equal(p.route, sky)
      stays(w, index, { gas: 1, brake: true })
      stepTo(w, () => w.lesson.earned[index], { gas: 1, drift: true })
      assert.ok(p.altitude > 0)
    } else {
      assert.equal(p.route, water)
      stays(w, index, { gas: 1, drift: true })
      stays(w, index, { gas: 1, brake: 0.15 })
      const sink = { gas: 1, brake: true }
      w.lesson.step(sink)
      stays(w, index, sink)
      assert.ok(p.altitude < 0)
      assert.equal(w.lesson.earned[index], false)
      stepTo(w, () => w.lesson.earned[index], { gas: 1, drift: true })
      assert.ok(p.altitude > 0)
      stepTo(w, () => w.done)
      assert.ok(p.finish)
    }
  }
})

test('steer away from the hazard before attempting the water section', () => {
  const w = lesson({})
  const [danger] = w.track.perils
  const [p] = w.players
  w.lesson.control('6')
  Object.assign(p, { x: 0.56 * danger.side, d: danger.start - 60, v: 42 })
  stays(w, 6, { gas: 1, steer: danger.side })
  assert.ok(p.d < danger.start)
  w.lesson.step({ gas: 1, steer: -danger.side })
  assert.equal(w.lesson.waiting, false)
  assert.equal(w.lesson.earned[6], false)
})

test('a failed jump shows the normal recovery and never earns the jump mark', () => {
  const w = lesson({})
  w.lesson.control('3')
  const [p] = w.players
  const [gap] = w.track.gaps
  Object.assign(p, { d: gap.start - 0.05, v: 9 })
  for (let i = 0; i < hz && !p.rescue; i++) w.lesson.step(idle)
  assert.ok(p.rescue)
  for (let i = 0; i < 8 * hz && !w.done; i++) w.lesson.step({ gas: 1 })
  assert.equal(w.done, false)
  assert.equal(w.lesson.earned[3], false)
  stays(w, 3)
  w.lesson.step(idle)
  w.lesson.step(gas)
  assert.equal(p.rescue, 0)
  assert.equal(w.done, false)
  assert.ok(p.d < gap.start)
})

test('a guided lap teaches either road, then flight and a full dive at separate locations', () => {
  for (const [path, auto] of [[express, false], [scenic, false], [scenic, true]]) {
    const w = lesson({ car: path === express ? 1 : 0, skin: path === express ? 1 : 0 })
    const [p] = w.players
    const [fork] = w.track.forks
    const [danger] = w.track.perils
    const [flight] = w.track.voyages
    const cones = w.track.objects.filter((o) => o.route === express)
    const crossed = new Set()
    let diving = false,
      airborne = false,
      perfect = false,
      turned = false
    for (let i = 0; i < 60 * hz && !w.done; i++) {
      const s = w.lesson.index
      let target = 0
      if (s === 0 && p.d > 16 && p.d < 75) target = 0.33
      const side = Math.sign(curve(w.track, 460))
      if (s === 2) target = -0.55 * side
      if (s === 4 && !p.route) target = Math.sign(path) * fork.side * 0.46
      if (p.route === express) target = -2 * (cones.find((o) => o.d > p.d)?.x ?? 0)
      if (p.route === sky) target = jet(flight, p.d + 9, w.tick)
      if (s === 6 && p.d < danger.end) target = -0.55 * danger.side
      const bend = pathCurve(w.track, p.d, p.route, curve(w.track, p.d))
      const hold = clamp((target - p.x) * 2 - 0.06 * p.lateral + 0.35 * bend, -1, 1)
      if (p.charge >= driftThreshold) turned = true
      const slide = s === 2 && p.d >= 425 && !turned
      if (p.route === water && p.altitude <= -0.8) diving = true
      const drift =
        slide ||
        trickCue(p)?.perfect ||
        (p.route === sky && !w.lesson.earned[5]) ||
        (p.route === water && diving && !w.lesson.earned[6])
      const brake = (s === 0 && p.d > 64 && p.d < 70) || (p.route === water && !diving)
      const input = { steer: slide ? side : hold, gas: auto ? 0 : 1, use: !!p.item && s === 1, drift, brake }
      w.lesson.step(input, undefined, auto, auto)
      airborne ||= !!p.jump
      perfect ||= p.fx === 'perfect'
      if (p.route) crossed.add(p.route)
      assert.equal(p.rescue, 0)
      if (s === 5 && w.lesson.index === 6) {
        assert.ok(flight.end < p.d)
        assert.ok(w.track.voyages[0].start > p.d + sight)
      }
    }
    assert.ok(w.done && p.finish && airborne && perfect && turned)
    assert.deepEqual([...crossed], [path, sky, water])
    assert.deepEqual(w.lesson.earned, Array(7).fill(true))
  }
})

test('a crash in the warning lane costs time and restores the kart to the safe side', () => {
  const w = lesson({})
  const [p] = w.players
  w.lesson.control('6')
  const [danger] = w.track.perils
  assert.equal(danger.kind, 'roots')
  Object.assign(p, { d: danger.start + 15, x: danger.side * 0.77 })
  for (let i = 0; i < hz && !p.rescue; i++) w.lesson.step(idle)
  assert.equal(p.rescue, rescueTicks)
  const d = p.d
  for (let i = 0; i < rescueTicks - 1; i++) w.lesson.step({ gas: 1 })
  assert.equal(p.rescue, 1)
  assert.equal(p.d, d)
  assert.ok(p.x * danger.side < 0)
  w.lesson.step(idle)
  assert.equal(p.rescue, 0)
  assert.equal(w.lesson.earned[6], false)
  w.lesson.control('retry')
  assert.ok(p.d < danger.start)
  assert.equal(p.exposure, 0)
})

test('replaying a flight or dive resets altitude and calls for an actual height change', () => {
  const w = lesson({})
  const [p] = w.players
  for (const stage of [6, 5, 6]) {
    w.lesson.control(String(stage))
    const [voyage] = w.track.voyages
    assert.equal(voyage.kind, stage === 5 ? sky : water)
    assert.ok(voyage.start > p.d && voyage.end < w.end)
    Object.assign(p, { d: voyage.start - 0.5, v: 44 })
    for (let n = 0; n < hz; n++) w.lesson.step({ gas: 1 })
    assert.equal(p.route, voyage.kind)
    assert.equal(w.lesson.earned[stage], false)
    for (let n = 0; n < hz; n++) w.lesson.step({ gas: 1, drift: stage === 6, brake: stage === 5 })
    assert.equal(w.lesson.earned[stage], false)
    w.lesson.control('retry')
    assert.equal(p.route, 0)
    assert.equal(p.altitude, 0)
    assert.equal(p.climb, 0)
  }
})

test('hybrid input prompts follow the driver through keyboard and touch handoffs', () => {
  const controls = createBindings()
  const w = lesson({}, controls)
  controls.touchDriving = false
  w.lesson.step(idle)
  assert.match(readPrompt(w, true), /↑.*Échap/)
  controls.touchDriving = true
  w.lesson.step(idle, { id: 'DualSense', awaitingInput: true })
  assert.match(readPrompt(w, true), /Gaz.*Pause/)
  w.lesson.step(idle, { id: 'DualSense' })
  assert.match(readPrompt(w, true), /R2.*Options/)
})

test('prompts switch between keyboard, connected controllers and touch while driving', () => {
  const w = lesson({})
  function prompts(pad, touch) {
    w.lesson.step(idle, pad)
    return readPrompt(w, touch)
  }
  assert.match(prompts(undefined, false), /↑.*Échap/)
  assert.match(prompts({ id: 'DualSense' }, false), /R2.*Options/)
  assert.match(prompts({ id: 'Xbox Wireless Controller' }, false), /RT.*Menu/)
  assert.match(prompts(undefined, true), /Gaz.*Pause/)
  assert.match(prompts(undefined, false), /↑.*Échap/)
  for (const stage of ['5', '6']) {
    w.lesson.control(stage)
    Object.assign(w.players[0], { d: w.track.voyages[0].start - 45, v: 36 })
    assert.match(prompts(undefined, false), /Maj pour monter.*↓ pour plonger/)
    assert.match(prompts({ id: 'DualSense' }, false), /R1 pour monter.*L2 pour plonger/)
    assert.match(prompts({ id: 'Xbox Wireless Controller' }, false), /RB pour monter.*LT pour plonger/)
    assert.match(prompts(undefined, true), /Glisse pour monter.*Frein pour plonger/)
  }
})

test('lessons name the chosen keyboard keys, stick, gamepad buttons and pause shortcut', () => {
  const controls = createBindings()
  let bindings = remap(defaultBindings(), 0, 'keys', 'gas', 0, 'KeyI')
  bindings = remap(bindings, 0, 'keys', 'pause', 0, 'KeyJ')
  bindings = remap(bindings, 0, 'buttons', 'gas', 0, 3)
  bindings = remap(bindings, 0, 'buttons', 'pause', 0, 8)
  bindings[0].axis = 2
  controls.setBindings(bindings)
  const w = lesson({}, controls)
  const pad = { id: 'Xbox Series' }
  w.lesson.step(idle)
  assert.match(readPrompt(w), /Maintiens I.*Échap ou J/)
  w.lesson.step(idle, pad)
  assert.match(readPrompt(w), /Maintiens Y.*Affichage/)
  Object.assign(w.players[0], { d: 51, v: 24 })
  for (let i = 0; i < hz; i++) w.lesson.step({ gas: 1 }, pad)
  assert.match(readPrompt(w), /le stick droit/)
  bindings[0].axis = -1
  controls.setBindings(remap(bindings, 0, 'buttons', 'left', 0, 12))
  assert.match(readPrompt(w), /↑ ou →/)
})
