import { createAssist } from '../public/assists.js'
import { getEventListeners } from 'node:events'
import { createPairing } from '../public/pairing.js'
import { createPadcheck } from '../public/padcheck.js'
import { sonyInput } from '../public/sony-output.js'
import { input as sonyPacket } from './sony-fixture.js'
import { createGame, idle } from '../public/game.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buttonLabel, defaultBindings, remap } from '../public/bindings.js'
import { captureHoldMs } from '../public/controls.js'
import { touchBonus } from '../public/bonus.js'
import { createOrbitInput } from '../public/orbit-input.js'
import { createChaseView } from '../public/orbit.js'
import { hz } from '../public/track.js'
import { inputSession, pointerSurface, touchKey } from './input-session.js'

function pad(index, id = 'Twin') {
  return {
    index,
    id,
    connected: true,
    axes: [0, 0],
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
  }
}

test('seat mapping survives replacement, held reconnect and short drift taps', (t) => {
  const first = pad(1),
    second = pad(3),
    spare = pad(4)
  const devices = [null, first, null, second, spare]
  const { root, controls: { bind, connected, read, reset, padLegend } } = inputSession(t, { devices })
  const changes = [],
    moves = []
  let menu = true,
    pause = 0,
    now = 1
  const poll = bind({
    menu: () => menu,
    nav: (action, slot) => {
      moves.push([action, slot])
      if (action === 'ok') menu = false
    },
    pause: () => pause++,
    changed: (n, lost) => changes.push([n, lost]),
    unlock: () => {},
  })
  const frame = () => poll((now += 200))
  frame()
  assert.deepEqual(changes, [[2, false]])
  assert.equal(connected(0), first)
  assert.equal(connected(1), second)

  first.buttons[6].value = 0.28
  second.buttons[7].value = 0.73
  assert.equal(read(0, true, frame()).brake, 0.28)
  assert.equal(read(0, true, frame()).gas, 0)
  assert.equal(read(1, true, frame()).gas, 0.73)
  assert.equal(read(1, true, frame()).brake, false)
  // A noisy analogue value can coexist with the digital "pressed" flag.
  for (const trigger of [first.buttons[6], second.buttons[7]]) {
    trigger.value = 0.012
    trigger.pressed = true
  }
  assert.equal(read(0, true, frame()).brake, false)
  assert.equal(read(1, true, frame()).gas, 0)
  first.buttons[6].value = second.buttons[7].value = 0
  assert.equal(Number(read(0, true, frame()).brake), 1)
  assert.equal(read(1, true, frame()).gas, 1)
  first.buttons[6].pressed = second.buttons[7].pressed = false

  first.buttons[0].pressed = true
  assert.equal(read(0, true, frame()).gas, 0)
  assert.deepEqual(moves, [['ok', 0]])
  assert.equal(read(0, true, frame()).gas, 0)
  first.buttons[0].pressed = false
  frame()
  first.buttons[0].pressed = true
  assert.equal(read(0, true, frame()).gas, 1)

  // A third connected controller takes the vacant seat. Report loss even
  // though the total is unchanged, and wait for held controls to release.
  menu = true
  devices[1] = null
  spare.buttons[0].pressed = spare.buttons[9].pressed = true
  frame()
  frame()
  assert.equal(connected(0), spare)
  assert.equal(connected(1), second)
  assert.deepEqual(changes.at(-1), [2, true])
  assert.equal(pause, 0)
  assert.equal(moves.length, 1)
  spare.buttons[0].pressed = spare.buttons[9].pressed = false
  frame()
  spare.buttons[9].pressed = true
  frame()
  assert.equal(pause, 1)

  const replacement = (devices[4] = pad(4, 'Xbox Controller (XInput STANDARD GAMEPAD)'))
  frame()
  assert.deepEqual(changes, [
    [2, false],
    [2, true],
    [2, true],
  ])
  assert.equal(padLegend(true).heading, 'PS · Xbox')
  assert.equal(padLegend(false).heading, 'Xbox')
  assert.equal(buttonLabel(7, replacement), 'RT')
  assert.equal(buttonLabel(7, second), 'R2')
  replacement.buttons[10].pressed = true
  frame()
  assert.deepEqual(moves.at(-1), ['testPad', 0])
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: replacement }))
  frame()
  assert.equal(changes.length, 4)
  assert.deepEqual(changes.at(-1), [2, true])
  assert.equal(moves.length, 2)
  devices[4] = null
  const pads = frame()
  assert.equal(connected(0, pads), undefined)
  assert.equal(connected(1, pads), second)
  assert.equal(connected(0, pads, false), second)

  menu = false
  const tap = (code) => {
    for (const type of ['keydown', 'keyup'])
      root.dispatchEvent(Object.assign(new Event(type), { code }))
  }
  tap('ShiftRight')
  tap('Space')
  assert.equal(read(0, true, pads, true).drift, true)
  assert.equal(read(1, true, pads, true).use, true)
  assert.equal(read(1, true, pads).drift, false)
  assert.equal(read(0, true, pads, true).drift, true)
  assert.equal(read(0, true, pads).drift, true)
  assert.equal(read(0, true, pads).drift, false)
  second.buttons[5].pressed = true
  assert.equal(read(1, true, pads, true).drift, true)
  second.buttons[5].pressed = false
  assert.equal(read(1, true, pads).drift, true)
  assert.equal(read(1, true, pads).drift, false)
  second.buttons[5].pressed = true
  assert.equal(read(1, true, pads).drift, true)
  assert.equal(read(1, true, pads, true).drift, true)
  second.buttons[5].pressed = false
  assert.equal(read(1, true, pads).drift, false)
  // Sample 24 ms taps across the phase of a display frame. Key events
  // can both arrive between polls, or when no simulation tick is due.
  for (const rate of [30, 60, 120, 144]) {
    for (let start = 1; start <= 34; start++) {
      reset()
      let time = 0,
        acc = 0,
        down = false,
        up = false,
        seen = false
      while (time < 120) {
        time += 1000 / rate
        acc += 1 / rate
        if (!down && time >= start) {
          root.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyE' }))
          down = true
        }
        if (!up && time >= start + 24) {
          root.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyE' }))
          up = true
        }
        const controls = read(0, false, pads, acc < 1 / 60)
        while (acc >= 1 / 60) {
          acc -= 1 / 60
          seen ||= controls.drift
        }
      }
      assert.ok(seen, rate + ' Hz, start at ' + start + ' ms')
      assert.equal(read(0, false, pads).drift, false)
    }
  }
  tap('KeyE')
  reset()
  assert.equal(read(0, false, pads).drift, false)
  devices.length = 0
  frame()
})

function menuControls(t, canvas) {
  const ps = pad(0, 'DualSense')
  const xbox = pad(2, 'Xbox Series')
  const devices = [ps, null, xbox]
  const session = inputSession(t, { devices })
  const { controls: { bind, connected } } = session
  let now = 0
  const lifecycle = []
  const state = { screen: 'home', changes: [], events: [], moves: [], cameras: [] }
  const poll = bind({
    canvas,
    menu: () => state.screen !== 'race',
    menuOwner: () => state.owner,
    players: () => state.split ? 2 : Number(state.live || state.screen === 'race' || state.screen === 'pause'),
    camera: (seat) => state.cameras.push(seat),
    suspend: (reason, first) => lifecycle.push([reason, first]),
    resume: () => lifecycle.push('resume'),
    testing: () => state.screen === 'test',
    view: () => state.screen,
    device: (slot, p) => state.events.push([slot, p.id]),
    nav: (action, slot) => {
      if (slot !== undefined) assert.deepEqual(state.events.at(-1), [slot, connected(slot).id])
      state.events.push(action)
      state.moves.push(action)
      state.navigate?.()
    },
    pause: () => state.moves.push('pause'),
    changed: (...args) => state.changes.push(args),
    unlock: () => {},
  })
  const frame = (ms = 16) => poll((now += ms))
  return { ...session, ps, xbox, state, frame, devices, lifecycle }
}

test('a parked controller does not claim keyboard driving in the race report', t => {
  const { controls, root, ps, frame, state } = menuControls(t)
  state.screen = 'race'
  frame()
  const key = keyboard(root)
  key('ArrowUp')
  assert.equal(controls.read(0, false, frame()).gas, 1)
  assert.equal(controls.padDriving, false)
  key('ArrowUp', {}, 'keyup')
  ps.buttons[7].value = .81
  assert.equal(controls.read(0, false, frame()).gas, .81)
  ps.buttons[7].value = 0
  controls.read(0, false, frame())
  assert.equal(controls.padDriving, true)
  key('ArrowLeft')
  controls.read(0, false, frame())
  assert.equal(controls.padDriving, false)
})

test('camera keys respect seats, menu focus, shortcuts and key repeat', (t) => {
  const { state, root, controls: { read, padActions } } = menuControls(t)
  const key = (code, flags) => root.dispatchEvent(Object.assign(new Event('keydown'), { code }, flags))
  key('KeyC')
  state.screen = 'race'
  key('KeyC', { ctrlKey: true })
  key('KeyV')
  key('KeyC')
  key('KeyC', { repeat: true })
  assert.deepEqual(state.cameras, [0])
  state.split = true
  key('KeyV')
  key('KeyV', { repeat: true })
  key('KeyC')
  state.screen = 'pause'
  key('KeyV')
  assert.deepEqual(state.cameras, [0, 1, 0])
  assert.deepEqual(state.moves, [])
  assert.deepEqual(read(1, true, []), padActions())
})

test('camera clicks follow both split seats and the confirming controller in solo', (t) => {
  const { ps, xbox, state, frame, controls: { connected, read, padLegend, padActions } } = menuControls(t)
  state.screen = 'test'
  frame()
  ps.buttons[11].pressed = true
  frame()
  assert.deepEqual(state.cameras, [])
  state.screen = 'guide'
  xbox.buttons[0].pressed = true
  frame()
  state.screen = 'race'
  xbox.buttons[0].pressed = false
  assert.equal(connected(0, frame(), false), xbox)
  assert.equal(padLegend(false).keys.at(-2), 'RS')
  assert.equal(padLegend(true).keys.at(-2), 'R3 · RS')
  ps.buttons[11].pressed = false
  xbox.axes = [0, 0, -0.91, 0.76]
  frame()
  ps.buttons[11].pressed = true
  frame()
  assert.deepEqual(state.cameras, [])
  xbox.buttons[11].pressed = true
  frame()
  frame(1800)
  assert.deepEqual(state.cameras, [0])
  assert.deepEqual(read(0, false, frame()), padActions(xbox))

  state.split = true
  ps.buttons[11].pressed = xbox.buttons[11].pressed = false
  frame()
  ps.buttons[11].pressed = xbox.buttons[11].pressed = true
  frame()
  frame()
  assert.deepEqual(state.cameras, [0, 0, 1])
  xbox.buttons[11].pressed = false
  frame()
  ps.buttons[9].pressed = xbox.buttons[11].pressed = true
  frame()
  assert.deepEqual(state.moves, ['ok', 'pause'])
  assert.deepEqual(state.cameras, [0, 0, 1])
})

test('connecting wakes the menu without selecting, then reacts to every separate press', (t) => {
  const { ps, xbox, state, frame, controls: { read, padActions } } = menuControls(t)
  ps.buttons[0].pressed = true
  xbox.buttons[9].pressed = true
  frame()
  assert.deepEqual(state.changes, [[2, false, [ps, xbox], false]])
  assert.deepEqual(state.events, [
    [0, ps.id],
    [1, xbox.id],
  ])
  frame(1100)
  assert.deepEqual(state.moves, [])
  assert.equal(read(0, true, frame()).gas, 0)
  assert.equal(padActions(ps).gas, 1)
  ps.buttons[0].pressed = xbox.buttons[9].pressed = false
  frame()
  ps.buttons[13].pressed = true
  frame()
  ps.buttons[0].pressed = true
  frame()
  ps.buttons[0].pressed = false
  frame()
  ps.buttons[0].pressed = xbox.buttons[0].pressed = true
  frame()
  frame(1500)
  assert.deepEqual(state.moves, ['down', 'ok', 'ok'])
  xbox.buttons[1].pressed = true
  frame()
  assert.deepEqual(state.events.slice(-2), [[1, xbox.id], 'back'])
})

test('only the current setup seat can take focus, move or confirm, even against a higher priority press', t => {
  const { ps, xbox, devices, frame, state } = menuControls(t)
  const spare = devices[3] = pad(3)
  state.screen = 'setup'
  state.owner = 1
  frame()
  assert.deepEqual(state.events, [[1, xbox.id]])
  ps.buttons[1].pressed = spare.buttons[9].pressed = xbox.buttons[15].pressed = true
  frame()
  assert.deepEqual(state.events.slice(1), [[1, xbox.id], 'right'])
  ps.buttons[0].pressed = xbox.buttons[3].pressed = true
  frame()
  assert.deepEqual(state.events.slice(3), [[1, xbox.id], 'random'])
  state.screen = 'guide'
  state.owner = 0
  xbox.buttons[9].pressed = true
  frame()
  ps.buttons[9].pressed = true
  frame()
  assert.deepEqual(state.events.slice(5), [[0, ps.id], 'proceed'])
})

test('a setup handoff uses the same announced seats as its poll, even across a missing sample', t => {
  const { controls, root, navigator, ps, xbox, state, devices, frame } = menuControls(t)
  state.screen = 'setup'
  state.owner = 0
  root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: xbox }))
  frame()
  let reads = 0, prompt
  navigator.getGamepads = () => {
    reads++
    return devices
  }
  state.navigate = () => {
    state.owner = 1
    prompt = controls.connected(1)
  }
  devices[2] = null
  ps.buttons[9].pressed = true
  frame()
  assert.equal(prompt?.id, xbox.id)
  assert.equal(prompt.awaitingInput, true)
  assert.equal(reads, 1)
  assert.equal(controls.connected(1), undefined)
  devices[2] = xbox
  ps.buttons[9].pressed = false
  frame()
  xbox.buttons[15].pressed = true
  frame()
  assert.deepEqual(state.moves, ['proceed', 'right'])
})

test('the sole inactive controller cannot claim setup, and a keyboard can still navigate', t => {
  const { ps, xbox, root, devices, state, frame, controls } = menuControls(t)
  state.screen = 'browse'
  state.owner = 1
  devices[2] = null
  frame()
  ps.buttons[9].pressed = true
  ps.axes[0] = 1
  frame()
  frame(500)
  assert.deepEqual(state.events, [])
  const key = keyboard(root)
  key('ArrowLeft')
  key('Enter')
  assert.deepEqual(state.moves, ['left', 'ok'])
  devices[2] = xbox
  xbox.buttons[0].pressed = true
  frame()
  frame(500)
  assert.equal(controls.connected(1), xbox)
  assert.deepEqual(state.events, ['left', 'ok', [1, xbox.id]])
  xbox.buttons[0].pressed = false
  frame()
  xbox.buttons[0].pressed = true
  frame()
  assert.deepEqual(state.moves, ['left', 'ok', 'ok'])
})

test('changing ownership on the same screen cancels repeats and waits for held inputs to release', t => {
  const { ps, xbox, frame, state } = menuControls(t)
  state.screen = 'setup'
  state.owner = 0
  frame()
  ps.buttons[15].pressed = true
  xbox.buttons[0].pressed = xbox.buttons[12].pressed = xbox.buttons[14].pressed = true
  xbox.axes[0] = 1
  frame()
  state.owner = 1
  frame(400)
  xbox.buttons[12].pressed = false
  frame(400)
  xbox.buttons[14].pressed = false
  xbox.axes[0] = -1
  frame(400)
  state.owner = 0
  frame(400)
  assert.deepEqual(state.events, [[0, ps.id], [0, ps.id], 'right'])
  ps.buttons[15].pressed = xbox.buttons[0].pressed = false
  xbox.axes[0] = 0
  frame()
  state.owner = 1
  xbox.buttons[14].pressed = true
  frame()
  frame(400)
  xbox.buttons[0].pressed = true
  frame()
  assert.deepEqual(state.moves, ['right', 'left', 'left', 'ok'])
})

test('releasing one side of a held D-pad chord cannot become a fresh command for the next owner', t => {
  const { ps, xbox, frame, state } = menuControls(t)
  state.screen = 'setup'
  state.owner = 0
  frame()
  xbox.buttons[14].pressed = xbox.buttons[15].pressed = true
  frame()
  state.owner = 1
  xbox.buttons[14].pressed = false
  frame()
  frame(800)
  assert.deepEqual(state.events, [[0, ps.id]])
  xbox.buttons[15].pressed = false
  frame()
  xbox.buttons[15].pressed = true
  frame()
  assert.deepEqual(state.moves, ['right'])
})

test('a solo driver on the second pad returns to J2 in split and cannot carry setup input into the race', t => {
  const { ps, xbox, frame, state, controls: { read, reset, connected } } = menuControls(t)
  state.screen = 'guide'
  frame()
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), xbox)
  state.screen = 'guide'
  state.owner = 0
  xbox.axes[0] = -1
  xbox.buttons[7].value = .28
  xbox.buttons[2].pressed = xbox.buttons[5].pressed = true
  frame()
  reset()
  state.screen = 'race'
  state.split = true
  const start = frame()
  assert.deepEqual(read(1, true, start), idle)
  assert.equal(connected(0, start), ps)
  xbox.axes[0] = xbox.buttons[7].value = 0
  xbox.buttons[2].pressed = xbox.buttons[5].pressed = false
  frame()
  xbox.axes[0] = -1
  xbox.buttons[7].value = .75
  xbox.buttons[11].pressed = true
  const live = frame()
  assert.deepEqual(read(0, true, live), idle)
  assert.deepEqual(read(1, true, live), { ...idle, steer: -1, gas: .75 })
  assert.deepEqual(state.cameras, [1])
})

for (const screen of ['setup', 'race']) {
  test('split ' + screen + ' keeps J2 on a reverse reconnect and prefers known seats to spares', t => {
    for (const twin of [false, true]) {
      const { root, controls, ps, xbox, state, frame, devices } = menuControls(t)
      if (twin) xbox.id = ps.id
      state.screen = screen
      if (screen === 'race') state.split = true
      else state.owner = 1
      frame()
      const drop = p => {
        root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: p }))
        devices[p.index] = null
      }
      drop(ps)
      drop(xbox)
      frame()
      const index = twin ? xbox.index : 3
      const second = devices[index] = pad(index, xbox.id)
      second.axes[0] = 1
      const alone = frame()
      assert.equal(controls.connected(0, alone), undefined)
      assert.equal(controls.connected(1, alone), second)
      assert.deepEqual(controls.read(1, true, alone), idle)
      second.axes[0] = 0
      const first = devices[0] = pad(0, ps.id)
      frame()
      second.buttons[screen === 'race' ? 11 : 0].pressed = true
      frame()
      if (screen === 'race') assert.deepEqual(state.cameras, [1])
      else assert.deepEqual(state.moves, ['ok'])
      drop(second)
      devices[1] = pad(1, xbox.id)
      const returned = devices[index] = pad(index, xbox.id)
      const trio = frame()
      assert.equal(controls.connected(0, trio), first)
      assert.equal(controls.connected(1, trio), returned)
    }
  })
}

test('a new second pad joining as the first drops leaves the first seat free to return', t => {
  const { state, devices, ps, xbox, controls, frame } = menuControls(t)
  state.screen = 'setup'
  state.owner = 0
  devices[2] = null
  frame()
  devices[0] = null
  devices[2] = xbox
  frame()
  assert.equal(controls.connected(0), undefined)
  assert.equal(controls.connected(1), xbox)
  devices[0] = ps
  frame()
  assert.equal(controls.connected(0), ps)
  assert.equal(controls.connected(1), xbox)
})

test('diagonals stay stable, holds repeat on time and a slow frame never skips options', (t) => {
  const { ps, xbox, state, frame } = menuControls(t)
  frame()
  ps.axes = [0.45, 0.3]
  frame()
  assert.deepEqual(state.moves, [])
  ps.axes = [0.68, -0.74]
  frame()
  ps.axes = [0.72, -0.69]
  frame(150)
  ps.axes = [0.4, -0.47]
  frame(210)
  assert.deepEqual(state.moves, ['up'])
  frame(10)
  frame(110)
  frame(12)
  assert.deepEqual(state.moves, ['up', 'up', 'up'])
  frame(2500)
  frame()
  assert.equal(state.moves.length, 4)
  ps.axes = [0.96, -0.23]
  frame()
  ps.axes = [0, 0]
  frame(500)
  assert.deepEqual(state.moves.slice(4), ['right'])
  xbox.buttons[14].pressed = true
  frame()
  frame(400)
  frame(125)
  state.screen = 'setup'
  frame(500)
  assert.deepEqual(state.moves.slice(5), ['left', 'left', 'left'])
  ps.buttons[1].pressed = true
  xbox.buttons[15].pressed = true
  frame()
  assert.deepEqual(state.moves.slice(8), ['back'])
})

test('diagnostics leave sticks and Options free while keeping D-pad, L3, confirm and back', (t) => {
  const { ps, xbox, state, frame } = menuControls(t)
  state.screen = 'test'
  frame()
  ps.axes = [0.8, -0.9, 1, 0]
  ps.buttons[9].pressed = true
  frame()
  frame(800)
  assert.deepEqual(state.moves, [])
  ps.buttons[14].pressed = true
  frame()
  ps.buttons[14].pressed = false
  xbox.buttons[10].pressed = true
  frame()
  xbox.buttons[0].pressed = true
  frame()
  ps.buttons[1].pressed = true
  frame()
  state.screen = 'home'
  frame(1200)
  assert.deepEqual(state.moves, ['left', 'testPad', 'ok', 'back'])
  ps.axes = [0, 0]
  frame()
  ps.axes = [0.8, -0.9]
  frame()
  assert.equal(state.moves.at(-1), 'up')
})

test('race steering never leaks into pause and pointer use cancels a held direction', (t) => {
  const { ps, root, state, frame, document, controls: { read, padActions } } = menuControls(t)
  state.screen = 'race'
  frame()
  ps.axes = [-0.95, 0]
  ps.buttons[0].pressed = true
  const race = read(0, false, frame())
  assert.equal(race.gas, 1)
  assert.ok(race.steer < -0.8)
  assert.deepEqual(race, padActions(ps))
  ps.buttons[9].pressed = true
  frame()
  state.screen = 'pause'
  frame(1400)
  assert.deepEqual(state.moves, ['pause'])
  ps.axes = [0, 1]
  frame()
  root.dispatchEvent(new Event('pointerdown'))
  frame(600)
  assert.deepEqual(state.moves, ['pause', 'down'])
  ps.axes = [0, 0]
  frame()
  document.hidden = true
  ps.buttons[1].pressed = true
  frame()
  document.hidden = false
  frame()
  assert.deepEqual(state.moves, ['pause', 'down'])
})

test('raw diagnostics use the same curves as racing without keyboard or drift history', (t) => {
  const { ps, state, frame, controls: { read, padActions, trigger } } = menuControls(t)
  state.screen = 'race'
  frame()
  for (const value of [0, 0.013, 0.025, 0.08, 0.77, 1]) {
    ps.axes = [value, -value]
    ps.buttons[6] = ps.buttons[7] = { value, pressed: true }
    ps.buttons[5].pressed = value > 0.5
    ps.buttons[4].pressed = value === 0.08
    ps.buttons[2].pressed = value === 1
    assert.equal(trigger(ps, 6), !value ? 1 : value <= 0.025 ? 0 : value)
    assert.deepEqual(padActions(ps), read(0, true, frame()))
  }
})

function tester(session, sony) {
  function node() {
    const classes = new Set()
    return {
      dataset: {}, hasAttribute: () => false, setAttribute() {}, removeAttribute() {},
      classList: { contains: key => classes.has(key), toggle: key => classes.add(key), remove: key => classes.delete(key) },
      style: { setProperty() {} }, querySelector: node, querySelectorAll: () => [],
    }
  }
  function status() {
    let value = ''
    return {
      writes: 0,
      get textContent() { return value },
      set textContent(text) { value = text; this.writes++ },
    }
  }
  function panel() {
    const gas = { ...node(), dataset: { action: 'gas' }, previousElementSibling: {} }
    const gauge = { ...node(), dataset: { trigger: '6' }, firstChild: {}, lastChild: status() }
    const steering = { ...node(), firstElementChild: {}, lastElementChild: {} }
    const model = {}, motor = node(), source = status(), access = node()
    return {
      ...node(), hidden: true, source, gas, gauge, steering, model, motor, access,
      querySelector: key => ({ 'h3 span': model, '.pad-source': source, '.pad-steering': steering })[key] ?? node(),
      querySelectorAll: key => ({ button: [motor, access], '[data-action]': [gas], '[data-trigger]': [gauge] })[key],
    }
  }
  const cards = [panel(), panel()], history = status()
  for (const card of cards) card.access.closest = () => card
  const recover = { ...node(), hidden: true }
  const strip = { ...node(), append() { recover.parentNode = this } }
  const wait = { ...strip, querySelector: () => recover }
  wait.append()
  const host = {
    ...node(), querySelector: key => ({ '.pad-issues': history, '.pad-wait': wait, '.test-strip': strip })[key] ?? node(),
    querySelectorAll: key => key === '.padcheck' ? cards : cards.map(card => card.access),
  }
  session.document.querySelector = () => host
  const { controllerTest, showPads } = createPadcheck({ ...session, connectionIssue: () => '' })
  controllerTest({
    dialog(screen, title, html) {
      assert.equal(html.match(/class="pad-source"/g)?.length, 2)
      assert.match(html, /class="pad-issues"/)
    },
    sony, settings: { rumble: 1 }, rumbleControl: () => '', button: key => key,
  })
  return { cards, history, showPads, recover, strip, wait }
}

test('a second Sony pad can be recovered while the first still has its own access button', t => {
  const session = menuControls(t)
  session.devices[2] = null
  session.frame()
  const { cards, recover, strip, wait, showPads } = tester(session, pad => pad ? 'Sony actif' : 'Connecter Sony')
  assert.equal(cards[0].access.hidden, false)
  assert.equal(recover.parentNode, strip)
  assert.equal(recover.hidden, false)
  session.devices[2] = session.xbox
  showPads(session.frame())
  assert.equal(recover.parentNode, wait)
  assert.equal(wait.hidden, true)
})

test('the tester reports each input path and remembers interruptions when a card disappears', t => {
  const session = menuControls(t)
  const { frame, ps, xbox, navigator } = session
  const issues = []
  session.controls.lastPadIssue = seat => issues[seat]
  ps.sony = true
  const pads = frame()
  const { cards, history, showPads } = tester(session)
  const [one, two] = cards.map(card => card.source)
  assert.deepEqual([one.textContent, two.textContent, history.textContent], ['Sony direct', 'Gamepad', ''])
  let polls = 0
  navigator.getGamepads = () => { polls++; return [] }
  ps.awaitingInput = true
  issues[0] = 'sony-gap'
  for (let i = 0; i < 10; i++) showPads(pads)
  assert.equal(one.textContent, 'En attente')
  assert.deepEqual([one.writes, two.writes, history.writes], [2, 1, 1])
  issues[1] = 'disconnected'
  showPads([])
  assert.ok(cards.every(card => card.hidden))
  assert.match(history.textContent, /J1 .*signal Sony interrompu.*J2 .*déconnexion signalée/)
  delete ps.awaitingInput
  showPads([ps, xbox])
  assert.equal(one.textContent, 'Sony direct')
  assert.equal(history.writes, 2)
  for (const [reason, text] of [
    ['missing', 'manette non détectée'],
    ['replaced', 'manette remplacée'],
    ['unavailable', 'lecture des manettes impossible'],
  ]) {
    issues[0] = reason
    showPads([])
    assert.ok(history.textContent.includes(text))
  }
  assert.equal(polls, 0)
  assert.equal(tester(session).history.textContent, history.textContent)
})

test('the pause tester keeps the second motor on J2 and uses the solo race bindings', t => {
  const session = menuControls(t)
  const { controls, frame, state, xbox } = session
  const profiles = remap(defaultBindings(), 0, 'buttons', 'gas', 0, 3)
  Object.assign(profiles[0], { axis: 2, invert: true, triggerZone: 0.3 })
  controls.setBindings(profiles)
  frame()
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  assert.equal(controls.connected(0, frame(), false), xbox)
  state.screen = 'test'
  state.live = true
  xbox.axes[2] = 1
  xbox.buttons[3].pressed = true
  xbox.buttons[6].value = 0.2
  xbox.vibrationActuator = { playEffect() {} }

  const { cards, showPads } = tester(session)
  const { model, motor, gas, gauge, steering } = cards[1]
  assert.equal(cards[0].motor.disabled, true)
  assert.equal(model.textContent, xbox.id)
  assert.equal(motor.dataset.shortcut, 'LS')
  assert.equal(motor.disabled, false)
  assert.equal(gas.previousElementSibling.textContent, 'Y / A')
  assert.ok(gas.classList.contains('active'))
  assert.equal(steering.firstElementChild.textContent, 'Stick droit inversé')
  assert.equal(steering.lastElementChild.textContent, '← 100 %')
  assert.equal(gauge.lastChild.textContent, '0 %')
  for (let i = 0; i < 8; i++) showPads(frame())
  assert.equal(gauge.lastChild.writes, 1)
  xbox.buttons[6].value = 0.75
  showPads(frame())
  assert.equal(gauge.lastChild.textContent, '75 %')
  assert.equal(gauge.lastChild.writes, 2)
})

test('simulation and camera reads each use one fresh button list per device', t => {
  const { ps, state, frame, controls } = menuControls(t)
  state.screen = 'race'
  const pads = frame()
  const { buttons } = ps
  let samples = 0
  Object.defineProperty(ps, 'buttons', { get() { samples++; return buttons } })
  buttons[0].pressed = true
  assert.equal(controls.read(0, false, pads).gas, 1)
  assert.equal(samples, 1)
  buttons[12].pressed = true
  assert.equal(controls.readOrbit(0, ps).zoom, 1)
  assert.equal(samples, 2)
})

test('releasing a D-pad direction cannot hand its auto-repeat to a held stick', (t) => {
  const { ps, root, state, frame } = menuControls(t)
  frame()
  ps.buttons[12].pressed = true
  frame()
  ps.axes = [0.1, -0.9]
  frame()
  ps.buttons[12].pressed = false
  frame(500)
  assert.deepEqual(state.moves, ['up'])
  root.dispatchEvent(new Event('blur'))
  ps.buttons[0].pressed = true
  root.dispatchEvent(new Event('focus'))
  frame(500)
  assert.deepEqual(state.moves, ['up'])
  ps.buttons[0].pressed = false
  frame()
  ps.buttons[0].pressed = true
  frame()
  assert.deepEqual(state.moves, ['up', 'ok'])
})

test('a native index can be reused while its original controller stays active over radio', (t) => {
  const first=pad(0), radio=pad(0), second=pad(0)
  const devices=[first]
  const { root, controls: { bind, connected, read } } = inputSession(t, { devices })
  let enhanced=false
  const poll=bind({
    menu:()=>false, changed:()=>{},
    alive:({index})=>index===0 && enhanced,
    transform(pads){
      if(!enhanced)return pads
      const i=pads.findIndex(p=>p.index===radio.index)
      if(i===-1)pads.push(radio)
      else pads[i]=radio
      return pads
    },
  })
  const disconnect = gamepad=>root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), {gamepad}))
  poll(0)
  enhanced=true
  radio.axes[0]=-1
  second.axes[0]=1
  const motor={}
  second.vibrationActuator=motor
  devices.pop()
  disconnect(first)
  assert.equal(connected(0,poll(16)),radio)
  devices.push(second)
  let pair=poll(32)
  assert.equal(read(0,true,pair).steer,-1)
  assert.equal(read(1,true,pair).steer,1)
  assert.equal(connected(1).vibrationActuator,motor)
  second.axes=[.5,0]
  assert.equal(connected(1,poll(48)).axes[0],.5)
  disconnect(devices.pop())
  pair=poll(64)
  assert.equal(connected(1,pair),undefined)
  assert.equal(connected(0,pair),radio)
  // The native slot can be reassigned repeatedly while J1 stays on radio.
  const third = pad(0, 'Xbox')
  devices.push(third)
  pair = poll(80)
  assert.equal(connected(0, pair), radio)
  assert.equal(connected(1, pair)?.id, third.id)
  disconnect(devices.pop())
  enhanced=false
  assert.deepEqual(poll(96),[])
})

test('blur suspends polling and each held control waits for release on return', (t) => {
  const { ps, xbox, root, frame, state, devices, navigator, controls: { connected, read, padActions } } = menuControls(t)
  state.screen = 'race'
  state.split = true
  let polls = 0
  navigator.getGamepads = () => {
    polls++
    return devices
  }
  frame()
  ps.buttons[5].pressed = true
  ps.axes[0] = -1
  const before = frame()
  assert.equal(read(0, true, before, true).drift, true)
  root.dispatchEvent(new Event('blur'))
  const count = polls
  ps.buttons[0].pressed = ps.buttons[9].pressed = ps.buttons[4].pressed = true
  ps.buttons[7].value = 0.31
  xbox.buttons[6].value = 0.2
  xbox.buttons[11].pressed = true
  assert.deepEqual(read(0, true, frame()), padActions())
  assert.deepEqual(read(1, true, before), padActions())
  assert.equal(polls, count)
  root.dispatchEvent(new Event('focus'))
  for (const elapsed of [16, 1000]) {
    const pair = frame(elapsed)
    assert.deepEqual(read(0, true, pair), padActions())
    assert.deepEqual(read(1, true, pair), padActions())
    assert.equal(connected(0, pair), ps)
    assert.equal(connected(1, pair), xbox)
  }
  assert.deepEqual(state.moves, [])
  assert.deepEqual(state.cameras, [])
  // A held trigger cannot block the other driver's controls or a fresh action.
  xbox.buttons[6].value = 0
  ps.buttons[0].pressed = ps.buttons[9].pressed = false
  frame()
  xbox.buttons[6].value = 0.75
  ps.buttons[0].pressed = ps.buttons[9].pressed = true
  const pair = frame()
  assert.equal(read(1, true, pair).brake, 0.75)
  assert.deepEqual(read(0, true, pair), { ...padActions(), gas: 1 })
  assert.deepEqual(state.moves, ['pause'])
  ps.axes[0] = ps.buttons[7].value = 0
  ps.buttons[0].pressed = ps.buttons[5].pressed = ps.buttons[4].pressed = false
  frame()
  ps.buttons[7].value = 0.42
  ps.axes[0] = -1
  ps.buttons[5].pressed = ps.buttons[4].pressed = true
  assert.deepEqual(read(0, true, frame()), padActions(ps))
})

test('page and visibility changes suspend input without losing the other seat', (t) => {
  const { ps, xbox, root, frame, state, devices, document, controls: { connected, read, padActions } } = menuControls(t)
  state.screen = 'race'
  state.split = true
  frame()
  ps.buttons[7].value = 1
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  devices[2] = null
  assert.deepEqual(read(0, true, frame()), padActions())
  assert.equal(state.changes.length, 1)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(read(0, true, frame()), padActions())
  assert.equal(state.changes.length, 2)
  assert.equal(connected(0), ps)
  assert.equal(connected(1), undefined)
  root.dispatchEvent(new Event('pagehide'))
  devices[2] = xbox
  xbox.buttons[0].pressed = true
  assert.deepEqual(read(1, true, frame()), padActions())
  assert.equal(state.changes.length, 2)
  root.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(read(1, true, frame()), padActions())
  assert.equal(connected(1), xbox)
  assert.equal(state.changes.length, 3)
})

test('hot swapping a pad mid-race cannot inherit a held trigger or deferred drift', (t) => {
  const { ps, xbox, root, frame, state, devices, controls: { connected, read, padActions } } = menuControls(t)
  state.screen = 'race'
  state.split = true
  frame()
  ps.buttons[5].pressed = true
  xbox.buttons[7].value = 0.7
  assert.equal(read(0, true, frame(), true).drift, true)
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
  const next = (devices[0] = pad(0, ps.id))
  next.buttons[7].value = 0.29
  next.buttons[2].pressed = true
  const pair = frame()
  assert.equal(connected(0, pair), next)
  assert.equal(connected(1, pair), xbox)
  assert.deepEqual(read(0, true, pair), padActions())
  assert.equal(read(1, true, pair).gas, 0.7)
  next.buttons[7].value = 0
  next.buttons[2].pressed = false
  frame()
  next.buttons[7].value = 0.54
  next.buttons[2].pressed = true
  assert.deepEqual(read(0, true, frame()), padActions(next))
})

test('a disconnect cannot close a new adapter installed before the next poll', (t) => {
  const { frame, ps, devices, root, haptics: { rumbleAdapter, setRumbleAdapter } } = menuControls(t)
  const closes = []
  const motor = (name) => ({ pulse: () => true, close: () => closes.push(name) })
  frame()
  assert.ok(setRumbleAdapter(ps, motor('first')))
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
  assert.deepEqual(closes, ['first'])
  const replacement = (devices[0] = pad(0, ps.id))
  const active = motor('replacement')
  assert.ok(setRumbleAdapter(replacement, active))
  frame()
  assert.deepEqual(closes, ['first'])
  assert.equal(rumbleAdapter(replacement), active)
  // A missing device without a disconnect event still needs a targeted stop.
  devices[0] = null
  frame()
  assert.deepEqual(closes, ['first', 'replacement'])
})

test('a brief missing browser sample neutralizes only the announced controller', t => {
  for (const failed of [false, true]) {
    const { controls, state, ps, xbox, devices, frame, root, navigator } = menuControls(t)
    state.screen = 'race'
    state.split = true
    if (failed) devices[2] = null
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: ps }))
    const seat = controls.connection(0, frame())
    const item = controls.getBindings()[0].buttons.use[0]
    ps.buttons[item].pressed = ps.buttons[5].pressed = true
    ps.buttons[7].value = 0.75
    const live = frame()
    const input = controls.read(0, true, live, true)
    controls.queueItem(0, input, controls.connection(0, live))
    assert.equal(input.use, true)
    if (failed) navigator.getGamepads = () => { throw Error('read failed') }
    else devices[0] = null
    xbox.buttons[7].value = 0.62
    for (const elapsed of [16, 150]) {
      const gap = frame(elapsed)
      const neutral = controls.read(0, true, gap)
      controls.queueItem(0, neutral, controls.connection(0, gap))
      assert.deepEqual(neutral, idle)
      assert.equal(controls.connection(0, gap), undefined)
      if (!failed) assert.equal(controls.read(1, true, gap).gas, 0.62)
    }
    devices[0] = { ...ps }
    navigator.getGamepads = () => devices
    const back = frame()
    assert.equal(controls.connection(0, back), seat)
    const held = controls.read(0, true, back)
    controls.queueItem(0, held, seat)
    assert.deepEqual(held, idle)
    assert.equal(state.changes.length, 1)
    ps.buttons[item].pressed = ps.buttons[5].pressed = false
    ps.buttons[7].value = 0
    frame()
    ps.buttons[7].value = 0.55
    assert.equal(controls.read(0, true, frame()).gas, 0.55)
  }
})

test('an announced controller cannot outlive an explicit unplug, reassignment or prolonged gap', t => {
  for (const cause of ['disconnected', 'replaced', 'missing']) {
    const { controls, state, ps, devices, frame, root } = menuControls(t)
    state.screen = 'race'
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: ps }))
    frame()
    devices[0] = null
    frame()
    assert.equal(state.changes.length, 1)
    if (cause === 'disconnected')
      root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
    if (cause === 'replaced') devices[0] = pad(0, 'Replacement')
    frame(cause === 'missing' ? 500 : 16)
    assert.equal(state.changes.length, 2)
    assert.equal(state.changes.at(-1)[3], true)
    assert.equal(controls.lastPadIssue(0), cause)
  }
})

test('fresh native steering on a new index can recover a silent solo Sony stream', t => {
  for (const index of [0, 3]) for (const early of [false, true]) {
    const id = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'
    const local = pad(0, id), radio = { ...pad(0, id), sony: true }, devices = [local]
    const { controls, root } = inputSession(t, { devices })
    const changes = []
    const poll = controls.bind({
      menu: () => false, alive: p => p.index === 0,
      transform: pads => [...pads.filter(p => p.index !== 0), radio],
      changed: (n, lost, pads, driverLost) => changes.push(driverLost),
    })
    poll(0)
    devices.length = 0
    root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: local }))
    if (!early) {
      radio.awaitingInput = true
      poll(300)
    }
    const returned = devices[index] = pad(index, id)
    if (early) poll(40)
    returned.axes[0] = 1
    if (early) {
      assert.deepEqual(controls.read(0, false, poll(80)), idle)
      radio.awaitingInput = true
    }
    returned.buttons[2].pressed = true
    for (const time of [310, 340]) assert.deepEqual(controls.read(0, false, poll(time)), idle)
    returned.buttons[2].pressed = false
    returned.axes[0] = 0
    poll(360)
    returned.axes[0] = 1
    const restored = poll(380)
    assert.equal(controls.read(0, false, restored).steer, 1)
    assert.equal(controls.connected(1, restored).axes, returned.axes)
    delete radio.awaitingInput
    radio.buttons[2].pressed = true
    assert.equal(controls.read(0, false, poll(420)).use, false)
    assert.deepEqual(changes, [false, false])
  }
})

test('an existing twin or split seat cannot take the silent Sony driver over', t => {
  for (const split of [true, false]) {
    const { controls, state, ps, xbox, frame } = menuControls(t)
    state.screen = 'race'
    state.split = split
    ps.sony = true
    xbox.id = ps.id
    frame()
    ps.awaitingInput = true
    frame()
    xbox.buttons[7].value = 0.72
    const live = frame()
    assert.deepEqual(controls.read(0, split, live), idle)
    assert.equal(controls.read(1, true, live).gas, 0.72)
    assert.equal(controls.connected(0, live, false), ps)
  }
})

function waitingRadio(t, index) {
  const radio = { ...pad(index, 'DualSense'), sony: true }
  const devices = [radio]
  const { controls } = inputSession(t, { devices })
  const poll = controls.bind({ menu: () => false, changed() {} })
  poll(0)
  radio.awaitingInput = true
  return { radio, devices, controls, poll }
}

test('a restored virtual Sony seat accepts only a confirmed model match and reclaims its live reports', t => {
  for (const matched of [false, true]) {
    const { radio, devices, controls, poll } = waitingRadio(t, 1000)
    poll(300)
    const native = pad(2, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')
    if (matched) radio.nativeMatch = native.index
    devices.unshift(native)
    native.axes[0] = 1
    assert.deepEqual(controls.read(0, false, poll(1900)), idle)
    native.axes[0] = 0
    delete radio.nativeMatch
    poll(1916)
    native.buttons[7].value = 0.8
    native.buttons[2].pressed = native.buttons[5].pressed = true
    const sample = (ms, defer = false) => {
      const pads = poll(ms)
      const input = controls.read(0, false, pads, defer)
      controls.queueItem(0, input, controls.connection(0, pads, false))
      return input
    }
    const active = sample(1932, true)
    assert.equal(active.gas, matched ? 0.8 : 0)
    assert.equal(active.drift, matched)
    assert.equal(active.use, matched)
    delete radio.awaitingInput
    radio.buttons[2].pressed = true
    assert.deepEqual(sample(2000), idle)
    assert.equal(controls.connected(0, devices, false), radio)
    radio.buttons[2].pressed = false
    poll(2016)
    radio.buttons[7].value = 0.42
    assert.equal(sample(2032).gas, 0.42)
    radio.awaitingInput = true
    radio.buttons[7].value = 0
    assert.deepEqual(sample(2400), idle)
    native.buttons[2].pressed = native.buttons[5].pressed = false
    native.buttons[7].value = 0
    assert.deepEqual(sample(2416), idle)
    native.buttons[2].pressed = true
    native.buttons[7].value = 0.6
    const second = sample(2432)
    assert.equal(second.drift, false)
    assert.equal(second.gas, matched ? 0.6 : 0)
    assert.equal(second.use, matched)
  }
})

test('an idle gap preserves a proven native fallback only while both connections survive', t => {
  const { radio, devices, controls, poll } = waitingRadio(t, 0)
  const gas = ms => controls.read(0, false, poll(ms)).gas
  poll(300)
  const native = devices[1] = pad(1, radio.id)
  poll(310)
  native.buttons[7].value = 0.8
  assert.equal(gas(330), 0.8)
  native.buttons[7].value = 0
  delete radio.awaitingInput
  poll(350)
  radio.awaitingInput = true
  assert.equal(gas(650), 0)
  delete radio.awaitingInput
  poll(670)
  radio.awaitingInput = true
  poll(950)
  poll(970)
  native.buttons[7].value = 0.8
  assert.equal(gas(990), 0.8)
  delete radio.awaitingInput
  assert.equal(gas(1010), 0)
  const replacement = devices[1] = pad(1, 'Other')
  poll(1030)
  radio.awaitingInput = true
  poll(1300)
  replacement.buttons[7].value = 1
  assert.equal(gas(1320), 0)
})

test('a silent Sony stream cannot select between two new same-model controllers', t => {
  const { radio: driver, devices, controls, poll } = waitingRadio(t, 0)
  devices.push(pad(1, driver.id), pad(2, driver.id))
  poll(300)
  devices[1].buttons[7].value = 1
  assert.deepEqual(controls.read(0, false, poll(316)), idle)
})

test('a blocked first read explains the browser restriction before any pad has been seen', t => {
  const session = menuControls(t)
  const { navigator, root, frame } = session
  root.isSecureContext = true
  const { connectionIssue } = createPairing(session)
  navigator.getGamepads = () => { throw new DOMException('blocked', 'SecurityError') }
  frame()
  assert.match(connectionIssue(), /autorisations/)
  navigator.getGamepads = () => []
  frame()
  assert.equal(connectionIssue(), '')
})

for (const split of [false, true]) {
  test('a silent second radio only interrupts its own race, split ' + split, t => {
    const { controls, state, xbox, ps, frame } = menuControls(t)
    state.screen = 'race'
    state.split = split
    xbox.sony = true
    const seat = controls.connection(1, frame(), true)
    xbox.awaitingInput = true
    frame()
    frame(1000)
    assert.equal(state.changes.length, 1)
    const held = frame(1100)
    assert.deepEqual(state.changes.at(-1), [1, false, held, split])
    assert.equal(controls.connected(0, held), ps)
    assert.equal(controls.connection(1, held, true), undefined)
    frame(25000)
    assert.equal(state.changes.length, 2)
    delete xbox.awaitingInput
    const live = frame()
    assert.equal(controls.connection(1, live, true), seat)
    assert.deepEqual(state.changes.at(-1), [2, false, live, false])
  })
}

for (const polled of [false, true]) {
  test('a missed focus event cannot replay held input, polled during blur ' + polled, t => {
    const { root, document, controls, ps, state, frame, lifecycle } = menuControls(t)
    state.screen = 'race'
    let focused = true
    document.hasFocus = () => focused
    frame()
    root.dispatchEvent(new Event('blur'))
    focused = false
    if (polled) assert.deepEqual(frame(), [])
    ps.buttons[9].pressed = ps.buttons[2].pressed = true
    ps.buttons[7].value = 0.46
    focused = true
    const restored = frame()
    assert.equal(controls.connected(0, restored), ps)
    assert.deepEqual(controls.read(0, false, restored), idle)
    assert.deepEqual(state.moves, [])
    root.dispatchEvent(new Event('focus'))
    assert.deepEqual(lifecycle, [['blur', true], 'resume'])
    ps.buttons[9].pressed = ps.buttons[2].pressed = false
    ps.buttons[7].value = 0
    frame()
    ps.buttons[7].value = 0.7
    assert.equal(controls.read(0, false, frame()).gas, 0.7)
  })
}

test('a delayed native disconnect cannot dismiss a different model occupying its old index', t => {
  const { root, devices, controls, ps, state, frame, haptics } = menuControls(t)
  state.screen = 'race'
  frame()
  const replacement = devices[0] = pad(0, 'New controller')
  const seat = controls.connection(0, frame())
  const motor = { pulse: () => true }
  assert.ok(haptics.setRumbleAdapter(replacement, motor))
  const changes = state.changes.length
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
  replacement.buttons[7].value = 0.6
  const live = frame()
  assert.equal(haptics.rumbleAdapter(replacement), motor)
  assert.equal(controls.connection(0, live), seat)
  assert.equal(controls.read(0, false, live).gas, 0.6)
  assert.equal(state.changes.length, changes)
})

test('a model switch between polls releases only the adapter owned by the previous controller', t => {
  for (const notified of [true, false]) {
    const { root, devices, ps, frame, haptics } = menuControls(t)
    const closes = []
    frame()
    assert.ok(haptics.setRumbleAdapter(ps, { pulse: () => true, close: () => closes.push('old') }))
    const replacement = devices[0] = pad(0, 'New controller')
    const motor = { pulse: () => true, close: () => closes.push('replacement') }
    assert.ok(haptics.setRumbleAdapter(replacement, motor))
    if (notified) root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
    frame()
    assert.equal(haptics.rumbleAdapter(replacement), motor)
    assert.deepEqual(closes, ['old'])
    devices[0] = null
    frame()
    assert.deepEqual(closes, ['old', 'replacement'])
  }
})

test('the controller tester remembers the actual cause per seat across menus and reconnects', t => {
  const { controls, frame, navigator, root, devices, ps, xbox, state, abort } = menuControls(t)
  const issues = () => [controls.lastPadIssue(0), controls.lastPadIssue(1)]
  devices.length = 0
  frame()
  assert.deepEqual(issues(), [undefined, undefined])
  devices.push(ps, null, xbox)
  frame()
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
  devices[0] = null
  frame()
  assert.deepEqual(issues(), ['disconnected', undefined])
  devices[0] = ps
  devices[2] = pad(2, 'DualSense Edge')
  state.screen = 'test'
  frame()
  assert.deepEqual(issues(), ['disconnected', 'replaced'])
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: xbox }))
  frame()
  assert.deepEqual(issues(), ['disconnected', 'replaced'])
  devices[0] = null
  frame()
  assert.deepEqual(issues(), ['missing', 'replaced'])
  navigator.getGamepads = () => { throw Error('read failed') }
  frame()
  assert.deepEqual(issues(), ['missing', 'unavailable'])
  navigator.getGamepads = () => devices
  frame()
  frame()
  assert.deepEqual(issues(), ['missing', 'unavailable'])
  abort()
  assert.deepEqual(issues(), [undefined, undefined])
})

test('a neutral Sony sample records only a gap in a previously live foreground stream', t => {
  const { controls, ps, devices, frame, root } = menuControls(t)
  ps.sony = ps.awaitingInput = true
  frame()
  delete ps.awaitingInput
  frame()
  root.dispatchEvent(new Event('blur'))
  ps.awaitingInput = true
  root.dispatchEvent(new Event('focus'))
  frame()
  frame()
  assert.equal(controls.lastPadIssue(0), undefined)
  delete ps.awaitingInput
  frame()
  ps.awaitingInput = true
  frame()
  assert.equal(controls.lastPadIssue(0), 'sony-gap')
  devices[0] = null
  frame()
  assert.equal(controls.lastPadIssue(0), 'sony-gap')
  devices[0] = ps
  delete ps.awaitingInput
  frame()
  assert.equal(controls.lastPadIssue(0), 'sony-gap')
  assert.equal(controls.lastPadIssue(1), undefined)
})

test('a page suspension resets the race once and reports stronger cleanup stages', (t) => {
  const { frame, root, lifecycle, state, document, controls: { read, padActions } } = menuControls(t)
  state.screen = 'race'
  const key = (repeat) =>
    root.dispatchEvent(Object.assign(new Event('keydown'), { code: 'ArrowUp', repeat }))
  key(false)
  assert.equal(read(0, false, frame()).gas, 1)
  root.dispatchEvent(new Event('blur'))
  key(false)
  frame()
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  root.dispatchEvent(new Event('pagehide'))
  document.dispatchEvent(new Event('freeze'))
  frame()
  document.dispatchEvent(new Event('resume'))
  root.dispatchEvent(new Event('pageshow'))
  frame()
  assert.deepEqual(lifecycle, [
    ['blur', true], ['hidden', false], ['pagehide', false], ['freeze', false],
  ])
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  root.dispatchEvent(new Event('focus'))
  key(true)
  assert.equal(read(0, false, frame()).gas, 0)
  assert.deepEqual(lifecycle.slice(4), ['resume'])
  key(false)
  assert.equal(read(0, false, frame()).gas, 1)
  // A missed browser event must not leave live controls on another tab.
  document.hasFocus = () => false
  assert.deepEqual(read(0, false, frame()), padActions())
  document.hasFocus = () => true
  assert.deepEqual(read(0, false, frame()), padActions())
  assert.deepEqual(lifecycle.slice(5), [['blur', true], 'resume'])
})

test('a delayed radio report after resume cannot navigate or drive the first seat', (t) => {
  const { frame, ps, xbox, state, lifecycle, document, controls: { read, padActions } } = menuControls(t)
  frame()
  document.dispatchEvent(new Event('freeze'))
  frame()
  document.dispatchEvent(new Event('resume'))
  ps.awaitingInput = true
  for (let i = 0; i < 4; i++) frame()
  assert.deepEqual(lifecycle, [['freeze', true], 'resume'])
  delete ps.awaitingInput
  ps.buttons[1].pressed = true
  ps.buttons[9].pressed = true
  ps.buttons[7].value = 0.18
  ps.axes[0] = -1
  xbox.buttons[13].pressed = true
  const pair = frame()
  assert.deepEqual(state.moves, ['down'])
  assert.deepEqual(read(0, true, pair), padActions())
  xbox.buttons[13].pressed = false
  assert.deepEqual(read(0, true, frame(600)), padActions())
  assert.deepEqual(state.moves, ['down'])
  ps.buttons[1].pressed = ps.buttons[9].pressed = false
  ps.axes[0] = ps.buttons[7].value = 0
  frame()
  ps.buttons[1].pressed = true
  frame()
  assert.deepEqual(state.moves, ['down', 'back'])
})

test('a page opened in the background can resume before its first animation frame', (t) => {
  const { root, document, controls: { bind } } = inputSession(t)
  let resumes = 0
  document.hidden = true
  const poll = bind({ resume: () => resumes++ })
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  root.dispatchEvent(new Event('focus'))
  poll(16)
  assert.equal(resumes, 1)

  root.dispatchEvent(new Event('blur'))
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  document.hasFocus = () => false
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(resumes, 1)
  document.hasFocus = () => true
  poll(32)
  assert.equal(resumes, 2)
})

function keyboard(root) {
  return (code, flags, type = 'keydown') =>
    root.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }, flags))
}

test('keyboard capture ignores repeat and system shortcuts and cannot navigate on completion', (t) => {
  const { root, frame, state, ps, controls: { startCapture } } = menuControls(t)
  const key = keyboard(root)
  const results = [], invalid = []
  state.screen = 'bindings'
  frame()
  const listen = () => startCapture(0, 'keys', (v) => results.push(v), (v) => invalid.push(v))
  const cancel = listen()
  key('Enter', { repeat: true })
  key('KeyL', { ctrlKey: true })
  key('Tab')
  assert.deepEqual(invalid, ['KeyL', 'Tab'])
  assert.equal(key('ArrowRight'), false)
  key('ArrowRight', { repeat: true })
  cancel()
  assert.deepEqual(results, ['ArrowRight'])
  assert.deepEqual(state.moves, [])
  key('ArrowRight', {}, 'keyup')
  key('ArrowRight')
  assert.deepEqual(state.moves, ['right'])
  listen()
  key('Escape')
  listen()
  ps.buttons[1].pressed = true
  frame()
  const done = listen()
  done()
  done()
  listen()
  root.dispatchEvent(new Event('blur'))
  listen()
  state.screen = 'results'
  frame()
  assert.deepEqual(results, ['ArrowRight', null, null, null, null, null])
  assert.deepEqual(state.moves, ['right'])
})

test('controller capture isolates seats, waits for release and distinguishes tapping from holding B', (t) => {
  const { ps, xbox, state, frame, devices, controls: { startCapture, capturePad } } = menuControls(t)
  const results = [], invalid = []
  const listen = () => startCapture(1, 'buttons', (v) => results.push(v), (v) => invalid.push(v))
  state.screen = 'bindings'
  frame()
  xbox.buttons[0].pressed = true
  listen()
  ps.buttons[7].pressed = true
  frame()
  frame(1500)
  assert.deepEqual(results, [])
  xbox.buttons[0].pressed = false
  xbox.buttons[16].pressed = true
  frame()
  assert.deepEqual(invalid, [16])
  xbox.buttons[0].pressed = true
  frame()
  frame()
  assert.deepEqual(results, [0])
  listen()
  xbox.buttons[1].pressed = true
  frame()
  xbox.buttons[1].pressed = false
  frame(90)
  assert.deepEqual(results, [0, 1])
  listen()
  xbox.buttons[1].pressed = true
  frame()
  frame(captureHoldMs)
  frame()
  xbox.buttons[1].pressed = false
  frame()
  assert.deepEqual(results, [0, 1, null])
  listen()
  xbox.buttons[6].value = 0.91
  frame()
  assert.deepEqual(results, [0, 1, null, 6])
  assert.deepEqual(state.moves, [])
  listen()
  devices[2] = null
  frame()
  assert.equal(results.at(-1), null)
  assert.equal(capturePad(1), ps)
  listen()
  ps.buttons[5].pressed = true
  frame()
  assert.equal(results.at(-1), 5)
  assert.deepEqual(state.moves, [])
})

test('remapped split keyboards route all actions including quick taps, camera and pause', (t) => {
  const { root, state, frame, controls: { read, padActions, setBindings } } = menuControls(t)
  const key = keyboard(root)
  const up = (code) => key(code, {}, 'keyup')
  let profiles = defaultBindings()
  for (const [slot, codes] of ['GHIJKLMN', 'RTUXYBOP'].entries()) {
    for (const [n, name] of ['left', 'right', 'gas', 'brake', 'drift', 'use', 'camera', 'pause'].entries()) {
      profiles = remap(profiles, slot, 'keys', name, 0, 'Key' + codes[n])
      profiles[slot].keys[name][1] = null
    }
  }
  setBindings(profiles)
  state.screen = 'race'
  state.split = true
  const pads = frame()
  const first = (defer) => read(0, true, pads, defer)
  const second = () => read(1, true, pads)
  for (const code of ['ArrowUp', 'ArrowLeft', 'KeyE', 'Enter', 'KeyC', 'KeyV', 'KeyW']) key(code)
  assert.deepEqual(first(), padActions())
  assert.deepEqual(second(), padActions())
  for (const code of ['KeyG', 'KeyI', 'KeyK', 'KeyT', 'KeyX', 'KeyB']) key(code)
  up('KeyK')
  up('KeyB')
  assert.deepEqual(first(true), { steer: -1, gas: 1, brake: false, drift: true, use: false })
  assert.deepEqual(second(), { steer: 1, gas: 0, brake: true, drift: false, use: true })
  assert.equal(first().drift, true)
  assert.equal(first().drift, false)
  assert.equal(second().use, false)
  for (const code of ['KeyM', 'KeyO', 'KeyN', 'KeyP', 'Escape']) {
    key(code)
    key(code, { repeat: true })
  }
  assert.deepEqual(state.cameras, [0, 1])
  assert.deepEqual(state.moves, ['pause', 'pause', 'pause'])
})

test('remapped pedals remain analog and independent of stick choice, inversion and steering buttons', (t) => {
  const { ps, xbox, state, frame, controls: { read, padLegend, padActions, setBindings } } = menuControls(t)
  state.screen = 'race'
  state.split = true
  let config = remap(defaultBindings(), 0, 'buttons', 'gas', 0, 6)
  config = remap(config, 0, 'buttons', 'left', 0, 12)
  config = remap(config, 1, 'buttons', 'right', 0, 8)
  Object.assign(config[0], { axis: 2, invert: true, deadzone: 0.2, sensitivity: 2, triggerZone: 0.15 })
  Object.assign(config[1], { axis: -1, sensitivity: 0.25, triggerZone: 0.01 })
  setBindings(config)
  frame()
  ps.axes = [1, 0, 0.2, 0]
  xbox.axes = [-1, 0, 0.91, 0]
  ps.buttons[6].value = 0.14
  ps.buttons[7].value = 0.64
  xbox.buttons[7].value = 0.14
  const both = () => {
    const devices = frame()
    const first = read(0, true, devices)
    const second = read(1, true, devices)
    assert.deepEqual(first, padActions(ps))
    assert.deepEqual(second, padActions(xbox))
    return [first, second]
  }
  const [first, second] = both()
  assert.equal(first.gas, 0)
  assert.equal(first.brake, 0.64)
  assert.equal(second.gas, 0.14)
  assert.equal(first.steer, 0)
  assert.equal(second.steer, 0)
  ps.buttons[6].value = 0.42
  ps.axes[2] = 0.6
  assert.ok(Math.abs(both()[0].steer + 2 / 3) < 1e-10)
  assert.equal(both()[0].gas, 0.42)
  ps.axes[2] = -1
  assert.equal(both()[0].steer, 1)
  ps.buttons[12].pressed = true
  xbox.buttons[8].pressed = true
  assert.deepEqual(both().map((v) => v.steer), [-1, 1])
  ps.buttons[15].pressed = true
  assert.equal(both()[0].steer, 0)
  assert.match(padLegend(true).steer, /J1 · Stick droit.*J2/)
})

test('mixed gamepads follow remapped action edges for the assigned seat and ignore held menu input', (t) => {
  const { ps, xbox, state, frame, controls: { connected, read, padLegend, setBindings } } = menuControls(t)
  let config = remap(defaultBindings(), 0, 'buttons', 'camera', 0, 1)
  config = remap(config, 0, 'buttons', 'pause', 0, 3)
  config = remap(config, 0, 'buttons', 'use', 0, 0)
  config = remap(config, 1, 'buttons', 'camera', 0, 2)
  config = remap(config, 1, 'buttons', 'drift', 0, 13)
  setBindings(config)
  state.screen = 'guide'
  frame()
  xbox.buttons[0].pressed = true
  frame()
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), xbox)
  assert.equal(read(0, false, frame()).use, false)
  xbox.buttons[0].pressed = false
  frame()
  xbox.buttons[0].pressed = true
  xbox.buttons[1].pressed = true
  assert.equal(read(0, false, frame()).use, true)
  ps.buttons[3].pressed = true
  frame()
  frame(650)
  assert.deepEqual(state.moves, ['ok'])
  assert.deepEqual(state.cameras, [0])
  state.split = true
  ps.buttons[1].pressed = true
  xbox.buttons[2].pressed = true
  xbox.buttons[13].pressed = true
  assert.equal(read(1, true, frame(), true).drift, true)
  xbox.buttons[13].pressed = false
  assert.equal(read(1, true, frame()).drift, true)
  assert.equal(read(1, true, frame()).drift, false)
  assert.deepEqual(state.cameras, [0, 0, 1])
  ps.buttons[3].pressed = false
  frame()
  ps.buttons[3].pressed = true
  frame()
  frame()
  assert.deepEqual(state.moves, ['ok', 'pause'])
  assert.equal(padLegend(true).keys[4], 'J1 · Rond|J2 · X')
})

test('menu shortcuts stay contextual and opening a race with Options cannot replay a held trigger', (t) => {
  const { ps, xbox, root, state, frame, controls: { connected, read } } = menuControls(t)
  const key = keyboard(root)
  frame()
  const press = (i) => {
    ps.buttons[i].pressed = true
    frame()
    ps.buttons[i].pressed = false
    frame()
  }
  for (const name of ['home', 'setup', 'browse', 'room', 'guide', 'playlist', 'race-rules']) {
    state.screen = name
    press(9)
    assert.equal(state.moves.pop(), 'proceed')
  }
  state.screen = 'settings'
  key('PageDown')
  key('PageUp')
  state.screen = 'setup'
  for (const i of [2, 3, 4, 5, 6, 7]) press(i)
  state.screen = 'browse'
  press(6)
  press(7)
  assert.deepEqual(state.moves, ['tabNext', 'tabPrev', 'name', 'random', 'tabPrev', 'tabNext'])
  for (const screen of ['bindings', 'settings']) {
    state.screen = screen
    press(6)
    press(7)
    assert.deepEqual(state.moves.slice(-2), ['seatPrev', 'seatNext'])
  }
  state.screen = 'setup'
  xbox.buttons[7].value = 1
  frame()
  state.screen = 'guide'
  xbox.buttons[9].pressed = true
  frame()
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), xbox)
  assert.equal(read(0, false, frame()).gas, 0)
  xbox.buttons[7].value = 0.27
  assert.equal(read(0, false, frame()).gas, 0)
  xbox.buttons[7].value = 0
  frame()
  xbox.buttons[7].value = 0.39
  assert.equal(read(0, false, frame()).gas, 0.39)
})


test('returning to a solo race respects the active profile on a second controller', (t) => {
  const { xbox, root, frame, state, controls: { read, padActions, setBindings } } = menuControls(t)
  const settings = remap(defaultBindings(), 0, 'buttons', 'gas', 0, 3)
  Object.assign(settings[0], { axis: 2, deadzone: 0.2, triggerZone: 0.06 })
  settings[1].triggerZone = 0.4
  setBindings(settings)
  state.screen = 'guide'
  frame()
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  frame()
  root.dispatchEvent(new Event('blur'))
  xbox.buttons[3].value = 0.2
  xbox.axes = [0, 0, -0.7, 0]
  root.dispatchEvent(new Event('focus'))
  const readSolo = () => read(0, false, frame())
  assert.deepEqual(readSolo(), padActions())
  assert.deepEqual(readSolo(), padActions())
  xbox.buttons[3].value = 0.05
  xbox.axes[2] = 0.18
  readSolo()
  xbox.buttons[3].value = 0.3
  xbox.axes[2] = 1
  assert.deepEqual(readSolo(), { ...padActions(), gas: 0.3, steer: 1 })
})

test('solo profiles and capture follow the confirmed pad while other menus keep physical seats', t => {
  const { ps, xbox, devices, state, frame, controls } = menuControls(t)
  const { profileSlot, capturePad, connected, read, reset, setBindings } = controls
  const seats = () => [profileSlot(1), capturePad(0), capturePad(1)]
  frame()
  assert.deepEqual(seats(), [1, ps, xbox])
  state.screen = 'guide'
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.live = true
  state.screen = 'bindings'
  frame()
  assert.deepEqual(seats(), [0, xbox, ps])
  assert.equal(connected(0), ps)
  assert.equal(connected(1), xbox)
  state.split = true
  assert.deepEqual(seats(), [1, ps, xbox])
  state.split = false
  setBindings(remap(defaultBindings(), 0, 'buttons', 'gas', 0, 3))
  state.screen = 'race'
  xbox.buttons[3].pressed = true
  assert.equal(read(0, false, frame()).gas, 1)
  devices[0] = null
  frame()
  reset(true)
  assert.equal(read(0, false, frame()).gas, 1)
  assert.equal(capturePad(0), xbox)
})

test('a spare disconnect cannot interrupt the solo driver or hide a fresh camera press', t => {
  const { ps, xbox, devices, frame, state, controls: { connected, read } } = menuControls(t)
  frame()
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  xbox.buttons[7].value = 0.67
  frame()
  xbox.buttons[11].pressed = true
  devices[0] = null
  const live = frame()
  assert.deepEqual(state.changes.at(-1), [1, true, live, false])
  assert.equal(read(0, false, live).gas, 0.67)
  assert.deepEqual(state.cameras, [0])
  devices[0] = ps
  assert.equal(connected(0, frame(), false), xbox)
  state.split = true
  devices[0] = null
  const split = frame()
  assert.deepEqual(state.changes.at(-1), [1, true, split, true])
  assert.equal(read(1, true, split).gas, 0.67)
})

test('the returning solo driver can resume on a new index without inheriting spare inputs', t => {
  const { ps, xbox, devices, frame, state, controls: { connected, read, padActions, reset } } = menuControls(t)
  // Start with a spare on J1 and the selected controller on J2.
  xbox.index = 0
  ps.index = 2
  devices[0] = xbox
  devices[2] = ps
  frame()
  ps.buttons[0].pressed = true
  frame()
  ps.buttons[0].pressed = false
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), ps)
  xbox.buttons[7].value = 0.28
  xbox.axes[0] = 1
  frame()
  devices[2] = null
  const lost = frame()
  assert.deepEqual(state.changes.at(-1), [1, true, lost, true])
  reset(true)
  state.screen = 'pause'
  assert.deepEqual(read(0, false, frame()), padActions())
  const returned = devices[3] = pad(3, ps.id)
  returned.buttons[0].pressed = true
  frame()
  assert.deepEqual(state.moves, ['ok'])
  returned.buttons[0].pressed = false
  frame()
  returned.buttons[0].pressed = true
  frame()
  assert.deepEqual(state.moves, ['ok', 'ok'])
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), returned)
  assert.deepEqual(read(0, false, frame()), padActions())
  returned.buttons[0].pressed = false
  returned.buttons[7].value = 0.6
  assert.equal(read(0, false, frame()).gas, 0.6)
})

test('a paused solo race only accepts a change of driver after the current driver disconnects', t => {
  const { xbox, ps, devices, state, frame, controls: { connected } } = menuControls(t)
  state.screen = 'race'
  frame()
  state.screen = 'pause'
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), ps)
  devices[0] = null
  state.screen = 'pause'
  frame()
  devices[0] = ps
  frame()
  xbox.buttons[9].pressed = true
  frame()
  state.screen = 'race'
  assert.equal(connected(0, frame(), false), xbox)
  assert.equal(connected(0), ps)
  assert.equal(connected(1), xbox)
})

for (const slot of [0, 1]) {
  test('solo J' + (slot + 1) + ' keeps the driver when both pads reconnect in either order', t => {
    for (const sameModel of [false, true]) for (const first of [0, 1, null]) {
      const { ps, xbox, devices, frame, state, controls } = menuControls(t)
      if (sameModel) xbox.id = ps.id
      const pads = [ps, xbox]
      frame()
      pads[slot].buttons[0].pressed = true
      frame()
      pads[slot].buttons[0].pressed = false
      state.screen = 'race'
      const previous = controls.connection(0, frame(), false)
      devices.length = 0
      frame()
      // Different models can trade browser indices. Identical models
      // need their original indices to distinguish the two controllers.
      const pair = pads.map(({ id }, i) => pad(pads[sameModel ? i : 1 - i].index, id))
      if (first !== null) {
        devices[pair[first].index] = pair[first]
        frame()
        frame()
      }
      for (const p of pair) devices[p.index] = p
      const live = frame()
      assert.equal(controls.connected(0, live, false), pair[slot])
      assert.equal(controls.connected(slot, live), pair[slot])
      assert.notEqual(controls.connection(0, live, false), previous)
      pair[slot].buttons[7].value = 0.55
      assert.equal(controls.read(0, false, frame()).gas, 0.55)
    }
  })

  for (const takeover of [false, true]) {
    test('an interrupted solo race on J' + (slot + 1) + (takeover
      ? ' keeps the spare after fresh driving input' : ' restores the original driver over an idle spare'), t => {
      const { ps, xbox, devices, frame, state, root, controls: { connected, read, padActions } } = menuControls(t)
      const [driver, spare] = slot ? [xbox, ps] : [ps, xbox]
      frame()
      driver.buttons[0].pressed = true
      frame()
      state.screen = 'race'
      driver.buttons[0].pressed = false
      spare.buttons[7].value = 0.32
      spare.axes[0] = 0.9
      assert.equal(connected(0, frame(), false), driver)
      devices[driver.index] = null
      for (let i = 0; i < 4; i++) assert.deepEqual(read(0, false, frame()), padActions())
      // A keyboard action must not transfer ownership to an idle controller.
      keyboard(root)('ArrowLeft')
      assert.equal(read(0, false, frame()).steer, -1)
      keyboard(root)('ArrowLeft', {}, 'keyup')
      spare.buttons[7].value = spare.axes[0] = 0
      frame()
      if (takeover) {
        spare.buttons[7].value = 0.2
        assert.equal(read(0, false, frame()).gas, 0.2)
      }
      const returned = devices[3] = pad(3, driver.id)
      returned.buttons[7].value = 0.9
      assert.equal(read(0, false, frame()).gas, takeover ? 0.2 : 0)
      returned.buttons[7].value = 0
      frame()
      returned.buttons[7].value = 0.67
      const pair = frame()
      assert.equal(connected(slot, pair), returned)
      assert.equal(connected(0, pair, false), takeover ? spare : returned)
      assert.equal(read(0, false, pair).gas, takeover ? 0.2 : 0.67)
    })
  }
}

test('a live spare can explicitly resume solo after a sustained radio gap', t => {
  const { frame, ps, xbox, state, controls } = menuControls(t)
  state.screen = 'race'
  ps.sony = true
  frame()
  ps.awaitingInput = true
  frame(300)
  frame(2000)
  assert.equal(state.changes.at(-1)[3], true)
  assert.equal(controls.driverWaiting(), true)
  xbox.buttons[7].value = .7
  assert.equal(controls.read(0, false, frame()).gas, 0)
  xbox.buttons[7].value = 0
  state.screen = 'pause'
  xbox.buttons[0].pressed = true
  frame()
  assert.equal(controls.driverWaiting(), false)
  assert.deepEqual(state.moves, ['ok'])
  xbox.buttons[0].pressed = false
  state.screen = 'race'
  frame()
  xbox.buttons[7].value = .85
  assert.equal(controls.read(0, false, frame()).gas, .85)
  delete ps.awaitingInput
  assert.equal(controls.connected(0, frame(), false), xbox)
})

test('an explicit disconnect or changed native ID cannot transfer a seat to a radio mirror', t => {
  for (const stopped of [true, false]) {
    const native = pad(0, 'DualSense'), radio = pad(1000, 'DualSense')
    const { root, controls } = inputSession(t, { devices: [native] })
    const changes = []
    const poll = controls.bind({
      menu: () => false, transform: list => radio.mirror ? [radio] : list,
      changed: (n, lost) => changes.push([n, lost]),
    })
    const seat = controls.connection(0, poll(0))
    if (stopped) root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: native }))
    radio.mirror = stopped ? native : pad(0, 'Other')
    assert.notEqual(controls.connection(0, poll(16)), seat)
    assert.deepEqual(changes, [[1, false], [1, true]])
  }
})

function mirroredSeat(t) {
  const fixture = menuControls(t)
  const { state, devices, frame, controls } = fixture
  state.screen = 'race'
  state.split = true
  const mirror = pad(3, 'DualSense Wireless Controller')
  const radio = devices[0] = { ...pad(1000, 'DualSense'), sony: true, mirror }
  devices[2] = null
  function driveFirst(active) {
    active.buttons[7].value = .82
    active.buttons[11].pressed = true
    const live = frame()
    assert.equal(controls.read(0, true, live).gas, .82)
    assert.deepEqual(controls.read(1, true, live), idle)
    assert.deepEqual(state.cameras, [0])
  }
  return { ...fixture, mirror, radio, driveFirst }
}

test('a full disconnect then browser-first reconnect returns the radio driver to J1 on either index', t => {
  for (const index of [3, 4]) {
    const { root, controls, devices, state, radio, mirror, frame, driveFirst } = mirroredSeat(t)
    radio.confirmedMirror = mirror
    const before = controls.connection(0, frame())
    mirror.connected = false
    devices.length = 0
    root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: mirror }))
    frame()
    assert.equal(state.changes.at(-1)[3], true)
    const back = devices[0] = pad(index, mirror.id)
    root.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: back }))
    back.axes[0] = 1
    const raw = frame()
    const seat = controls.connection(0, raw)
    assert.ok(seat && seat !== before)
    assert.deepEqual(controls.read(0, true, raw), idle)
    const enhanced = devices[0] = { ...pad(1001, radio.id), mirror: back, sony: true }
    assert.equal(controls.connection(0, frame()), seat)
    driveFirst(enhanced)
    assert.equal(state.changes.length, 3)
  }
})

test('an exact confirmed browser alias recovers J2 ahead of model guesses but behind a direct match', t => {
  for (const role of ['confirmed', 'incoming', 'both', 'direct', 'provisional', 'moved', 'replaced']) {
    const { controls, devices, radio, mirror, frame } = mirroredSeat(t)
    const browser = pad(mirror.index, mirror.id)
    if (role !== 'provisional') radio.confirmedMirror = mirror
    devices[0] = pad(role === 'direct' ? mirror.index : 0, mirror.id)
    devices[2] = role === 'incoming' ? mirror : radio
    frame()
    devices.length = 0
    frame()
    if (role === 'moved') browser.index++
    if (role === 'replaced') browser.id = 'Different model'
    const incoming = role === 'incoming' || role === 'both'
      ? { ...pad(1001, 'New radio'), sony: true, mirror: browser, confirmedMirror: browser }
      : browser
    devices[0] = incoming
    const pair = frame()
    const slot = ['confirmed', 'incoming', 'both'].includes(role) ? 1 : 0
    assert.equal(controls.connected(slot, pair), incoming, role)
    assert.equal(controls.connected(1 - slot, pair), undefined, role)
  }
})

test('a virtual Sony seat hands back to its current mirror without an interruption or held input', t => {
  for (const source of ['radio', 'waiting', 'native']) {
    const { state, devices, mirror, radio, controls, frame, driveFirst } = mirroredSeat(t)
    const seat = controls.connection(0, frame())
    radio.buttons[5].pressed = radio.buttons[2].pressed = true
    const queued = controls.read(0, true, frame(), true)
    controls.queueItem(0, queued, seat)
    assert.ok(queued.use && queued.drift)
    if (source !== 'radio') {
      const waiting = source === 'waiting'
      devices[0] = { ...pad(radio.index, radio.id), mirror, sony: waiting, awaitingInput: waiting }
      frame()
    }
    const raw = devices[0] = pad(mirror.index, mirror.id)
    raw.axes[0] = 1
    raw.buttons[7].value = .28
    raw.buttons[11].pressed = raw.buttons[9].pressed = true
    const live = frame()
    assert.equal(controls.connection(0, live), seat)
    assert.equal(controls.connected(1, live), undefined)
    assert.equal(state.changes.length, 1)
    const first = controls.read(0, true, live)
    controls.queueItem(0, first, seat)
    assert.deepEqual(first, idle)
    assert.deepEqual(state.cameras, [])
    assert.deepEqual(state.moves, [])
    raw.axes[0] = raw.buttons[7].value = 0
    raw.buttons[11].pressed = raw.buttons[9].pressed = false
    frame()
    driveFirst(raw)
  }
})

test('release cannot claim a stale, unplugged, replaced or separately seated native controller', t => {
  for (const reason of ['stale', 'gone', 'unplugged', 'replaced', 'occupied']) {
    const { root, state, devices, mirror, controls, frame } = mirroredSeat(t)
    if (reason === 'occupied') devices[2] = mirror
    const before = frame()
    const seat = controls.connection(0, before)
    const other = controls.connection(1, before)
    if (reason === 'stale') {
      delete devices[0].mirror
      frame()
    }
    if (reason === 'gone') mirror.connected = false
    if (reason === 'unplugged') root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: mirror }))
    devices[0] = other ? null : pad(mirror.index, reason === 'replaced' ? 'Xbox' : mirror.id)
    const live = frame()
    assert.notEqual(controls.connection(0, live), seat)
    assert.notEqual(controls.connection(1, live), seat)
    if (other) assert.equal(controls.connection(1, live), other)
    assert.deepEqual(state.changes.at(-1), [1, true, live, true])
  }
})

test('only the proven mirror can return during its brief browser sampling gap', t => {
  for (const reason of ['live', 'expired', 'unplugged', 'ambiguous']) {
    const { root, devices, mirror, radio, controls, frame } = mirroredSeat(t)
    const seat = controls.connection(0, frame())
    delete radio.mirror
    radio.mirrorGap = { pad: mirror, until: 96 }
    frame()
    if (reason === 'unplugged') root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: mirror }))
    devices[0] = mirror
    if (reason === 'ambiguous') devices[2] = pad(2, mirror.id)
    const live = frame(reason === 'expired' ? 64 : 16)
    assert.equal(controls.connection(0, live) === seat, reason === 'live')
  }
})

test('a delayed mirror match keeps the earlier seat, regardless of which stream arrived first', t => {
  for (const radioFirst of [true, false]) {
    const { state, devices, mirror, radio, controls, frame, driveFirst } = mirroredSeat(t)
    delete radio.mirror
    devices[0] = radioFirst ? radio : mirror
    devices[2] = radioFirst ? mirror : radio
    const first = controls.connection(0, frame())
    radio.mirror = mirror
    devices[radioFirst ? 2 : 0] = null
    const merged = frame()
    assert.equal(controls.connection(0, merged), first)
    assert.equal(controls.connected(1, merged), undefined)
    assert.deepEqual(state.changes.at(-1), [1, false, merged, false])
    driveFirst(radio)
    devices.splice(0, devices.length, mirror)
    assert.equal(controls.connection(0, frame()), first)
    assert.equal(state.changes.length, 2)
  }
})

test('neutral radio samples discard deferred drift and cancel an unfinished button capture', t => {
  const ps = pad(0, 'DualSense')
  const { controls } = inputSession(t, { devices: [ps] })
  let view = 'race'
  const poll = controls.bind({
    menu: () => view !== 'race', view: () => view, changed: () => {},
  })
  poll(0)
  ps.buttons[5].pressed = true
  assert.equal(controls.read(0, false, poll(8), true).drift, true)
  ps.buttons[5].pressed = false
  ps.awaitingInput = true
  assert.deepEqual(controls.read(0, false, poll(300)), idle)
  view = 'bindings'
  delete ps.awaitingInput
  poll(320)
  const captured = []
  controls.startCapture(0, 'buttons', code => captured.push(code))
  ps.buttons[1].pressed = true
  poll(340)
  ps.buttons[1].pressed = false
  ps.awaitingInput = true
  poll(630)
  assert.deepEqual(captured, [null])
})

function itemInput(t) {
  const { controls, state, ps, root, frame, devices, document } = menuControls(t)
  const key = keyboard(root)
  state.screen = 'race'
  const button = controls.getBindings()[0].buttons.use[0]
  const sample = (assist = false, pads = frame()) => {
    const input = controls.read(0, false, pads)
    if (assist) input.use = true
    controls.queueItem(0, input, controls.connection(0, pads, false))
    return input.use
  }
  assert.equal(sample(), false)
  return { controls, key, sample, ps, button, devices, document, frame }
}

test('pressing either bonus button while holding the other spends one item per step', t => {
  const { controls, ps, sample, frame } = itemInput(t)
  const [a, b] = controls.getBindings()[0].buttons.use.map(i => ps.buttons[i])
  const press = (first, second, expected) => {
    const pads = frame()
    a.pressed = first
    b.pressed = second
    assert.equal(sample(false, pads), expected)
    assert.equal(sample(false, pads), expected)
    controls.consumeItems()
    assert.equal(sample(false, pads), false)
    assert.equal(sample(), false)
  }
  press(true, false, true)
  press(true, true, true)
  press(false, true, false)
  press(true, true, true)
  press(true, false, false)
  press(false, true, true)
  press(false, false, false)
  press(true, true, true)
})

test('held bonus buttons stay consumed across a reset, radio recovery or replacement', t => {
  for (const cause of ['reset', 'radio', 'replacement']) {
    const { controls, ps, sample, devices } = itemInput(t)
    const [first, second] = controls.getBindings()[0].buttons.use
    ps.buttons[first].pressed = ps.buttons[second].pressed = true
    assert.equal(sample(), true)
    if (cause === 'reset') controls.reset()
    else if (cause === 'radio') {
      ps.buttons[first].pressed = ps.buttons[second].pressed = false
      ps.awaitingInput = true
      assert.equal(sample(), false)
      delete ps.awaitingInput
    } else devices[0] = pad(0, 'Other')
    const { buttons } = devices[0]
    buttons[first].pressed = buttons[second].pressed = true
    assert.equal(sample(), false)
    buttons[first].pressed = false
    assert.equal(sample(), false)
    buttons[first].pressed = true
    assert.equal(sample(), true)
    controls.consumeItems()
    assert.equal(sample(), false)
  }
})

function queuedItem(t) {
  const input = itemInput(t)
  input.ps.buttons[input.button].pressed = true
  assert.equal(input.sample(), true)
  return input
}

test('a new key tap survives losing a queued or already delivered pad press in the same poll', t => {
  for (const delivered of [false, true]) {
    const { controls, key, sample, ps, button } = queuedItem(t)
    if (delivered) controls.consumeItems()
    ps.buttons[button].pressed = false
    ps.awaitingInput = true
    key('KeyF')
    key('KeyF', {}, 'keyup')
    assert.equal(sample(), true)
    assert.equal(sample(), true)
    controls.consumeItems()
    assert.equal(sample(), false)
  }
})

test('only the pad that tapped an item can deliver it after a frame without a physics step', t => {
  const { controls, key, sample, ps, button, devices } = queuedItem(t)
  ps.buttons[button].pressed = false
  ps.awaitingInput = true
  assert.equal(sample(), false)
  key('KeyF')
  key('KeyF', {}, 'keyup')
  assert.equal(sample(), true)
  assert.equal(sample(), true)
  controls.consumeItems()
  assert.equal(sample(), false)
  delete ps.awaitingInput
  sample()
  ps.buttons[button].pressed = true
  assert.equal(sample(), true)
  devices[0] = pad(0, 'Other')
  assert.equal(sample(), false)
  devices[0].buttons[button].pressed = true
  assert.equal(sample(), true)
  controls.consumeItems()
  assert.equal(sample(), false)
  devices[0].buttons[button].pressed = false
  assert.equal(sample(), false)
  devices[0].buttons[button].pressed = true
  assert.equal(sample(), true)
  controls.reset()
  assert.equal(sample(), false)
})

test('a radio placeholder suspends assisted throttle until live controls return', t => {
  const { ps, state, frame, controls: { connection, read } } = menuControls(t)
  state.screen = 'race'
  const world = createGame(45, { circuit: 0 }, [{}])
  world.tick = 30
  const assist = createAssist()
  function drive() {
    const pads = frame()
    const input = read(0, false, pads)
    assist(world, world.players[0], input, { autoGas: true }, connection(0, pads, false), true)
    return input
  }
  assert.equal(drive().gas, 1)
  ps.awaitingInput = true
  assert.deepEqual(drive(), idle)
  assert.equal(state.changes.length, 1)
  delete ps.awaitingInput
  ps.buttons[7].value = 0.9
  assert.deepEqual(drive(), idle)
  ps.buttons[7].value = 0
  assert.deepEqual(drive(), idle)
  ps.buttons[7].value = 0.6
  assert.equal(drive().gas, 0.6)
  ps.buttons[7].value = 0
  assert.equal(drive().gas, 1)
})

test('both Sony center values restore steering at zero dead zone', t => {
  const { ps, state, frame, root, controls: { read, setBindings } } = menuControls(t)
  state.screen = 'race'
  const profiles = defaultBindings()
  profiles[0].deadzone = 0
  setBindings(profiles)
  frame()
  for (const [center, edge] of [[127, 0], [128, 255]]) {
    root.dispatchEvent(new Event('blur'))
    root.dispatchEvent(new Event('focus'))
    Object.assign(ps, sonyInput(0x31, sonyPacket({1: center})))
    assert.equal(read(0,false,frame()).steer, 0)
    Object.assign(ps, sonyInput(0x31, sonyPacket({1: edge})))
    assert.equal(read(0,false,frame()).steer, edge ? 1 : -1)
  }
})

test('a split disconnect preserves only held keyboard pedals until release, blur, remap or normal pause', t => {
  const { state, root, frame, controls: { read, reset, setBindings } } = menuControls(t)
  state.split = true
  state.screen = 'race'
  const key = keyboard(root)
  const custom = remap(defaultBindings(), 1, 'keys', 'gas', 1, 'KeyF')
  setBindings(custom)
  const drive = () => read(1, true, frame())
  for (const code of ['KeyF', 'KeyD', 'ShiftLeft', 'Space']) key(code)
  reset(true)
  state.screen = 'pause'
  key('ArrowDown')
  state.screen = 'race'
  assert.deepEqual(drive(), { ...idle, gas: 1 })
  assert.deepEqual(read(0, true, frame()), idle)
  reset(true)
  state.screen = 'pause'
  key('KeyF', {}, 'keyup')
  key('KeyW')
  state.screen = 'race'
  assert.deepEqual(drive(), idle)
  key('KeyS')
  reset(true)
  assert.deepEqual(drive(), { ...idle, brake: true })
  root.dispatchEvent(new Event('blur'))
  root.dispatchEvent(new Event('focus'))
  assert.deepEqual(drive(), idle)
  key('KeyF')
  reset(true)
  setBindings(remap(custom, 1, 'keys', 'left', 0, 'KeyF'))
  assert.deepEqual(drive(), idle)
  key('KeyW')
  reset()
  assert.deepEqual(drive(), idle)
  state.split = false
  key('ArrowUp')
  reset(true)
  assert.deepEqual(read(0, false, frame()), idle)
})

test('a deflected replacement cannot restart assisted gas or take the other pedal away', t => {
  const { ps, xbox, state, frame, root, devices, controls: { connection, read, reset } } = menuControls(t)
  state.screen = 'race'
  state.split = true
  const world = createGame(45, {circuit: 0}, [{}, {}])
  world.tick = 30
  const assist = createAssist()
  function drive() {
    const pair = frame()
    const actions = read(0, true, pair)
    assist(world, world.players[0], actions, {autoGas:true}, connection(0,pair), true)
    return actions
  }
  assert.equal(drive().gas, 1)
  xbox.buttons[7].value = 1
  frame()
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), {gamepad:ps}))
  const spare = devices[0] = pad(0, ps.id)
  spare.axes[0] = .8
  assert.deepEqual(drive(), idle)
  reset(true)
  state.screen = 'pause'
  for (const button of [9, 1, 0]) {
    xbox.buttons[button].pressed = true
    frame()
    xbox.buttons[button].pressed = false
    assert.equal(read(1, true, frame()).gas, 1)
  }
  state.screen = 'race'
  assert.equal(read(1, true, frame()).gas, 1)
  // A later pause does require releasing the pedal.
  reset()
  assert.equal(read(1, true, frame()).gas, 0)
  xbox.buttons[7].value = 0
  frame()
  xbox.buttons[7].value = 1
  assert.equal(read(1, true, frame()).gas, 1)
  spare.axes[0] = 0
  assert.deepEqual(drive(),idle)
  spare.axes[0] = .6
  assert.equal(drive().gas,1)
})

function recentered(w, view, seat) {
  const state = view(seat)
  assert.deepEqual([state.yaw, state.lift, state.dolly], [0, 0, 0])
  w.tick += hz
  view(seat)
  assert.equal(view(seat), undefined)
}

test('camera controls follow remaps and release after menus, suspension and replacement', (t) => {
  const { ps, xbox, devices, root, state, frame, controls: { connected, read, padActions, setBindings, readOrbit } } = menuControls(t)
  const chaseView = createChaseView(readOrbit)
  const key = keyboard(root)
  const w = { tick: 0, track: {} }
  let profiles = remap(defaultBindings(), 1, 'keys', 'lookRight', 0, 'KeyH')
  profiles = remap(profiles, 0, 'buttons', 'zoomOut', 0, 3)
  profiles = remap(profiles, 1, 'buttons', 'recenter', 0, 1)
  profiles[0].axis = 2
  const settings = { bindings: setBindings(profiles) }
  state.split = true
  const view = (slot) => {
    w.tick++
    return chaseView(w, slot, settings, connected(slot, frame()))
  }
  ps.axes = [1, 0, 0, 0]
  frame()
  state.screen = 'race'
  assert.equal(view(0), undefined)
  ps.axes[0] = 0
  frame()
  ps.axes[0] = 0.8
  ps.buttons[3].pressed = true
  const a = view(0)
  assert.ok(a.x > 0 && a.zoom < 0)
  assert.deepEqual(read(0, true, frame()), padActions())
  assert.equal(view(1), undefined)
  key('KeyY')
  assert.equal(view(1), undefined)
  key('KeyH')
  key('KeyT')
  key('Digit5')
  const b = view(1)
  assert.ok(b.x > 0 && b.y > 0 && b.zoom > 0)
  assert.deepEqual(read(1, true, frame()), padActions())
  xbox.buttons[1].pressed = true
  recentered(w, view, 1)
  assert.deepEqual(state.moves, [])
  assert.deepEqual(state.cameras, [])
  const pose = [a.yaw, a.dolly]
  root.dispatchEvent(new Event('blur'))
  root.dispatchEvent(new Event('focus'))
  assert.deepEqual([view(0).yaw, a.dolly], pose)
  assert.equal(view(1), undefined)
  const spare = devices[0] = pad(0, 'Fresh')
  spare.axes = [-1, 1, 0, 0]
  spare.buttons[12].pressed = true
  assert.deepEqual([view(0).yaw, a.dolly], pose)
  spare.axes = [0, 0, 0, 0]
  spare.buttons[12].pressed = false
  frame()
  key('KeyU')
  key('KeyU', {}, 'keyup')
  recentered(w, view, 0)
  spare.axes[0] = -1
  assert.ok(view(0).x < 0)
})

test('a menu can close between polls without carrying over the newly held camera controls', (t) => {
  const { frame, state, xbox, controls: { connected, reset, setBindings, readOrbit } } = menuControls(t)
  const chaseView = createChaseView(readOrbit)
  const profiles = defaultBindings()
  profiles[0].axis = 2
  setBindings(profiles)
  frame()
  xbox.buttons[0].pressed = true
  frame()
  xbox.buttons[0].pressed = false
  const w = { track: {}, tick: 0 }
  const view = () => {
    w.tick++
    return chaseView(w, 0, {}, connected(0, frame(), false))
  }
  state.screen = 'race'
  assert.equal(view(), undefined)
  reset()
  state.screen = 'pause'
  frame()
  xbox.axes = [1, 0, 0, 0]
  xbox.buttons[12].pressed = true
  state.screen = 'race'
  assert.equal(view(), undefined)
  xbox.axes[0] = 0
  assert.equal(view(), undefined)
  xbox.buttons[12].pressed = false
  assert.equal(view(), undefined)
  xbox.axes[0] = 1
  xbox.buttons[12].pressed = true
  const result = view()
  assert.ok(result.x > 0 && result.zoom > 0)
})

test('drags stay in their starting pane, pinch zooms only that pane and double taps recenter', (t) => {
  const { canvas, captures } = pointerSurface()
  const { state, root, controls: { readOrbit } } = menuControls(t, canvas)
  const chaseView = createChaseView(readOrbit)
  const w = { track: {}, tick: 3 }
  const view = (slot) => {
    w.tick++
    return chaseView(w, slot, {})
  }
  function event(type, pointerId, clientX, clientY, extra) {
    if (['pointerup', 'pointercancel', 'lostpointercapture'].includes(type)) captures.delete(pointerId)
    return canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
      button: 0, pointerType: 'touch', pointerId, clientX, clientY, ...extra,
    }))
  }
  state.split = true
  event('pointerdown', 1, 200, 280)
  assert.equal(captures.size, 0)
  state.screen = 'race'
  event('pointerdown', 1, 450, 280)
  event('pointerdown', 2, 670, 220)
  event('pointerdown', 3, 740, 220)
  event('pointermove', 1, 570, 230)
  event('pointermove', 3, 800, 220)
  const a = view(0), b = view(1)
  const angle = a.yaw
  assert.ok(a.x > 0 && a.x < angle)
  assert.ok(Math.abs(angle - Math.PI / 2) < 1e-8)
  assert.ok(a.y > 0)
  assert.equal(a.zoom, 0)
  assert.equal(b.x, 0)
  assert.equal(b.y, 0)
  assert.ok(b.zoom > 0)
  event('lostpointercapture', 1)
  event('pointermove', 1, 670, 325)
  event('pointerup', 2, 670, 220)
  event('pointerup', 3, 800, 220)
  assert.equal(view(0).yaw, angle)
  for (let i = 0; i < 2; i++) {
    event('pointerdown', 4, 610, 200)
    event('pointerup', 4, 610, 200)
  }
  recentered(w, view, 1)
  canvas.width = 540
  canvas.height = 960
  event('pointerdown', 5, 220, 680, { pointerType: 'mouse' })
  event('pointermove', 5, 145, 730, { pointerType: 'mouse' })
  event('pointercancel', 5, 145, 730)
  assert.ok(view(1).x < 0 && b.y < 0)
  assert.equal(event('wheel', 0, 25, 600, { deltaMode: 1, deltaY: 3 }), false)
  assert.ok(view(1).zoom < 0)
  assert.equal(event('wheel', 0, 25, 100, { ctrlKey: true, deltaY: -80 }), true)
  assert.equal(view(0).zoom, 0)
  event('pointerdown', 6, 80, 180)
  event('pointermove', 6, 165, 210)
  root.dispatchEvent(new Event('blur'))
  root.dispatchEvent(new Event('focus'))
  assert.equal(captures.size, 0)
  assert.equal(view(0).x, angle)
})

test('independent sessions keep seat assignments, camera input, captures and live bindings local', (t) => {
  const a = menuControls(t), b = menuControls(t)
  const track = { track: {}, tick: 10 }
  const view = (session) => createChaseView(session.controls.readOrbit)
  const first = view(a), second = view(b)
  for (const session of [a, b]) {
    session.state.screen = 'race'
    session.frame()
  }
  a.controls.setBindings(remap(a.settings.bindings, 0, 'keys', 'gas', 0, 'KeyH'))
  assert.equal(a.controls.getBindings(), a.settings.bindings)
  assert.equal(a.controls.raceLabel(0, 'gas'), 'H')
  assert.equal(b.controls.raceLabel(0, 'gas'), '↑')
  for (const code of ['KeyH', 'KeyL']) keyboard(a.root)(code)
  assert.equal(a.controls.read(0, false, a.frame()).gas, 1)
  assert.deepEqual(b.controls.read(0, false, b.frame()), idle)
  assert.ok(first(track, 0, a.settings).x > 0)
  assert.equal(second(track, 0, b.settings), undefined)
  assert.equal(a.controls.connected(0), a.ps)
  assert.equal(b.controls.connected(0), b.ps)
  const captured = []
  for (const session of [a, b]) {
    session.state.screen = 'bindings'
    session.controls.startCapture(0, 'keys', value => captured.push(value))
  }
  a.abort()
  assert.ok(keyboard(a.root)('ArrowRight'))
  assert.deepEqual(a.state.moves, [])
  assert.equal(keyboard(b.root)('KeyG'), false)
  assert.deepEqual(captured, [null, 'KeyG'])
  assert.deepEqual(a.frame(), [])
  assert.deepEqual(a.controls.read(0, false, [a.ps]), idle)
  assert.equal(a.controls.connected(0, [a.ps], false), undefined)
  assert.equal(b.controls.connected(0), b.ps)
})

test('a new browser snapshot preserves the connection but a same-model hot swap cancels capture', (t) => {
  const { devices, ps, state, root, frame, controls } = menuControls(t)
  state.screen = 'bindings'
  const seat = controls.connection(0, frame())
  const captured = []
  controls.startCapture(0, 'buttons', value => captured.push(value))
  devices[0] = { ...ps }
  assert.equal(controls.connection(0, frame()), seat)
  assert.deepEqual(captured, [])
  root.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: ps }))
  devices[0] = pad(ps.index, ps.id)
  assert.notEqual(controls.connection(0, frame()), seat)
  assert.deepEqual(captured, [null])
})

test('a brief gas tap reaches one driving step and remains with the touch seat', t => {
  const { document, controls, frame } = itemInput(t)
  const { send } = touchKey(document, 'gas')
  const gas = (i = 0, defer = false) => !!controls.read(i, true, frame(), defer).gas
  send('pointerdown')
  send('pointerup')
  assert.ok(gas(0, true))
  assert.equal(gas(1), false)
  assert.ok(gas())
  assert.equal(gas(), false)
  for (const event of ['pointercancel', 'lostpointercapture']) {
    send('pointerdown')
    send(event)
    assert.equal(gas(), false)
  }
  send('pointerdown')
  send('pointerup')
  controls.reset()
  assert.equal(gas(), false)
})

test('a canceled drift loses its deferred press but keeps completed taps and other fingers', t => {
  const { document, controls } = inputSession(t)
  const { send } = touchKey(document, 'drift')
  let interruptions = 0
  controls.bind({ menu: () => false, interrupt: () => interruptions++ })
  const drift = defer => controls.read(0, false, [], defer).drift
  for (const end of ['pointercancel', 'lostpointercapture']) {
    const count = interruptions
    send('pointerdown')
    assert.ok(drift(true))
    send(end)
    assert.equal(drift(), false)
    assert.equal(interruptions, count + 1)
    send('pointerdown')
    send('pointerdown', 2)
    send(end)
    assert.ok(drift(true))
    send('pointerup', 2)
    send('lostpointercapture', 2)
    send('pointerdown', 3)
    send(end, 3)
    assert.equal(interruptions, count + 1)
    assert.ok(drift())
    assert.equal(drift(), false)
  }
})

test('hiding the touch panel releases captures and deferred actions without losing keyboard input', t => {
  const { document, controls, frame, key } = itemInput(t)
  const read = defer => controls.read(0, true, frame(), defer)
  key('ArrowRight')
  for (const action of ['brake', 'drift', 'gas', 'use']) {
    const { send, fingers, classes } = touchKey(document, action)
    send('pointerdown')
    assert.ok(read(true)[action])
    assert.equal(controls.releaseTouch(), action === 'drift')
    assert.equal(fingers.size, 0)
    assert.equal(classes.has('down'), false)
    assert.deepEqual(read(), { ...idle, steer: 1 })
  }
})

test('the touch bonus ignores inactive presses and accepts a release and re-press between polls', t => {
  const { document, sample, controls } = itemInput(t)
  const { button, send, classes, fingers } = touchKey(document, 'use')
  const update = touchBonus(button)
  for (const p of [{ item: 0 }, { item: 1, stun: 1 }]) {
    update(p)
    send('pointerdown')
    assert.equal(classes.has('down'), false)
    assert.equal(fingers.size, 0)
    update({ item: 1 })
    assert.equal(sample(), false)
    send('pointerup')
  }
  send('pointerdown')
  assert.equal(sample(), true)
  controls.consumeItems()
  update({ item: 2 })
  assert.ok(fingers.has(1) && classes.has('down'))
  assert.equal(sample(), false)
  send('pointerup')
  send('pointerdown', 2)
  send('pointerup', 2)
  assert.equal(sample(), true)
  assert.equal(sample(), true)
  controls.consumeItems()
  assert.equal(sample(), false)
  assert.equal(classes.has('down'), false)
})

test('touch cancellation drops only the unfinished press, even across a deferred tick', t => {
  const { document, sample, controls } = itemInput(t)
  const { send, classes } = touchKey(document, 'use')
  for (const end of ['pointercancel', 'lostpointercapture']) {
    send('pointerdown')
    send('pointerdown', 2)
    assert.equal(sample(), true)
    send(end)
    assert.ok(classes.has('down'))
    send(end, 2)
    assert.equal(classes.has('down'), false)
    assert.equal(sample(), false)
    send('pointerdown')
    send('pointerdown', 2)
    send('pointerup')
    send(end, 2)
    assert.equal(sample(), true)
    controls.consumeItems()
    assert.equal(sample(), false)
  }
  send('pointerdown')
  send('pointerup')
  send('pointerdown')
  send('pointercancel')
  assert.equal(sample(), true)
  controls.reset()
  assert.equal(sample(), false)
})

test('sending neutral online keeps unsampled taps without replaying held keys or fingers', t => {
  const { document, sample, controls, key } = itemInput(t)
  const { send } = touchKey(document, 'use')
  const neutral = () => {
    controls.consumeItems(true)
    controls.consumeItems()
  }
  for (const released of [true, false]) {
    send('pointerdown')
    if (released) send('pointerup')
    neutral()
    assert.equal(sample(), true)
    controls.consumeItems()
    neutral()
    assert.equal(sample(), false)
    if (!released) send('pointerup')
  }
  key('KeyF')
  neutral()
  assert.equal(sample(), true)
  controls.consumeItems()
  neutral()
  assert.equal(sample(), false)
  send('pointerdown')
  controls.reset()
  assert.equal(sample(), false)
  assert.equal(sample(true), true)
  controls.consumeItems()
  assert.equal(sample(true), false)
})

test('overlapping bonus sources coalesce per step and a held source cannot mask a new press', t => {
  const { document, sample, controls, key, ps, button } = itemInput(t)
  const { send } = touchKey(document, 'use')
  key('KeyF')
  ps.buttons[button].pressed = true
  send('pointerdown')
  assert.equal(sample(), true)
  send('pointercancel')
  ps.awaitingInput = true
  assert.equal(sample(), true)
  controls.consumeItems()
  ps.buttons[button].pressed = false
  delete ps.awaitingInput
  assert.equal(sample(), false)
  send('pointerdown')
  assert.equal(sample(), true)
  controls.consumeItems()
  assert.equal(sample(), false)
  ps.buttons[button].pressed = true
  assert.equal(sample(), true)
  controls.consumeItems()
  key('KeyF', {}, 'keyup')
  key('KeyF')
  key('KeyF', {}, 'keyup')
  assert.equal(sample(), true)
  controls.consumeItems()
  send('pointerup')
  assert.equal(sample(), false)
  ps.buttons[button].pressed = false
  assert.equal(sample(), false)
})

test('aborting removes input listeners and releases canvas and pedal pointers synchronously', (t) => {
  const { canvas, captures } = pointerSurface()
  const { root, state, document, abort, controls, frame } = menuControls(t, canvas)
  state.screen = 'race'
  const { touch, fingers, classes } = touchKey(document, 'gas')
  const listeners = [
    [root, 'blur focus pagehide pageshow keydown keyup pointerdown pointerup touchend click gamepadconnected gamepaddisconnected'],
    [document, 'visibilitychange freeze resume'],
    [canvas, 'pointerdown pointermove pointerup pointercancel lostpointercapture wheel'],
    [touch, 'pointerdown pointerup pointercancel lostpointercapture contextmenu'],
  ]
  function check(expected) {
    for (const [target, events] of listeners)
      for (const event of events.split(' ')) assert.equal(!!getEventListeners(target, event).length, expected, event)
  }
  check(true)
  for (const target of [touch, canvas])
    target.dispatchEvent(Object.assign(new Event('pointerdown'), {
      button: 0, pointerId: 1, clientX: 12, clientY: 23, pointerType: 'touch',
    }))
  assert.equal(controls.read(0, false, frame()).gas, 1)
  assert.equal(captures.size, 1)
  assert.equal(fingers.size, 1)
  assert.ok(classes.has('down'))
  abort()
  abort()
  check(false)
  assert.equal(captures.size + fingers.size + classes.size, 0)
})

test('an isolated camera releases captured gestures when its view closes', t => {
  const { canvas, captures } = pointerSurface()
  const { abort, controls, signal } = inputSession(t)
  const { bindOrbit, readOrbit } = createOrbitInput(controls.getBindings, signal)
  bindOrbit(canvas, () => false, { active: () => true, down: () => false })
  canvas.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 9 }))
  assert.ok(captures.has(9))
  abort()
  assert.equal(captures.size, 0)
  assert.equal(readOrbit(0, { axes: [0, 0, 1, 0] }).x, 0)
})

test('pairing choices and live indicators belong to the page that opened them', t => {
  const phone = menuControls(t), desktop = menuControls(t)
  function setup(session, userAgent) {
    const seat = { dataset: {}, querySelector: () => ({}) }
    session.navigator.userAgent = userAgent
    session.root.isSecureContext = true
    session.document.querySelectorAll = () => [seat]
    const { pairing, showPairing } = createPairing(session)
    const open = (key, index) => {
      const selected = []
      const button = (id, label, icon, cls, attrs) => {
        if (attrs === 'aria-pressed="true"') selected.push(id)
        return ''
      }
      pairing(() => {}, button, button, key, index)
      return selected
    }
    return { seat, open, refresh: () => showPairing(session.frame()) }
  }
  const a = setup(phone, 'Android')
  const b = setup(desktop, 'Desktop')
  a.open('model', 2)
  assert.deepEqual(b.open(), ['pair-model-0', 'pair-cable-0', 'pair-system-0'])
  assert.deepEqual(a.open(), ['pair-model-2', 'pair-cable-0', 'pair-system-2'])
  phone.ps.buttons[10].pressed = true
  b.refresh()
  a.refresh()
  assert.equal(a.seat.dataset.pad, 'check')
  assert.equal(b.seat.dataset.pad, 'ready')
})
