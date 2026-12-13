import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  actions, buttonLabel, conflict, createBindings, defaultBindings, keyActions, normalizeBindings, remap,
  resetBindings, supportedButtons, supportedKeys, validButton, validKey,
} from '../public/bindings.js'
import { inputSession } from './input-session.js'

function check(profiles) {
  const keyboard = new Set()
  assert.equal(profiles.length, 2)
  for (const { keys, buttons } of profiles) {
    const pad = new Set()
    for (const [row, assigned, valid, names] of [[keys, keyboard, validKey, keyActions], [buttons, pad, validButton, actions]])
      for (const action in names) {
        assert.equal(row[action].length, 2)
        assert.ok(valid(row[action][0]))
        for (const value of row[action]) {
          if (value === null) continue
          assert.ok(valid(value))
          assert.ok(!assigned.has(value), 'duplicate ' + value)
          assigned.add(value)
        }
      }
  }
  assert.deepEqual(normalizeBindings(JSON.parse(JSON.stringify(profiles))), profiles)
}

test('fresh defaults preserve aliases and reject invalid or duplicate stored assignments', () => {
  const { keyLabel } = createBindings()
  const original = defaultBindings()
  check(original)
  const data = defaultBindings()
  data[0].keys.use = ['Escape', 'KeyC']
  data[1].keys.gas = ['ArrowUp', 'ArrowUp']
  data[0].buttons.gas = ['7', '0']
  data[0].buttons.brake = [-1, 16]
  data[1].buttons.use = [2.5, 9]
  Object.assign(data[0], { axis: '2', deadzone: -3, invert: 'true', triggerZone: 9, sensitivity: NaN })
  Object.assign(data[1], { axis: 5, sensitivity: 0.371, triggerZone: 0.031 })
  const restored = normalizeBindings(data)
  check(restored)
  assert.equal(restored[0].axis, 0)
  assert.equal(restored[0].invert, false)
  assert.equal(restored[0].deadzone, 0)
  assert.equal(restored[0].triggerZone, 0.5)
  assert.equal(restored[0].sensitivity, 1)
  assert.equal(restored[1].axis, 0)
  assert.equal(restored[1].sensitivity, 0.35)
  assert.equal(restored[1].triggerZone, 0.03)
  assert.equal(restored[0].keys.camera[0], 'KeyC')
  for (const bad of [undefined, null, {}, 'saved', [null, 42], [{ keys: 'x' }]])
    assert.deepEqual(normalizeBindings(bad), original)
  assert.deepEqual(defaultBindings(), original)
  assert.equal(keyLabel('__proto__'), '')
  assert.equal(keyLabel('Escape'), '')
  assert.equal(buttonLabel(16), '')
  assert.ok(supportedKeys.every((code) => validKey(code) && keyLabel(code)))
  assert.ok(supportedButtons.every((i) => validButton(i) && buttonLabel(i)))
})

test('adding free camera controls preserves saved racing keys and secondary buttons', () => {
  const saved = defaultBindings()
  for (const profile of saved) {
    for (const name of ['recenter', 'zoomIn', 'zoomOut', 'lookLeft', 'lookRight', 'lookUp', 'lookDown']) {
      delete profile.keys[name]
      delete profile.buttons[name]
    }
  }
  saved[0].keys.brake[1] = 'KeyI'
  saved[1].keys.drift[0] = 'KeyJ'
  saved[1].buttons.drift[1] = 12
  saved[0].buttons.pause[0] = 10
  const updated = normalizeBindings(saved)
  check(updated)
  for (const [i, profile] of saved.entries()) {
    for (const type of ['buttons', 'keys']) for (const action in profile[type])
      assert.deepEqual(updated[i][type][action], profile[type][action])
  }
  assert.equal(updated[0].keys.lookDown[0], 'KeyK')
  assert.equal(updated[1].buttons.recenter[0], 10)
})

test('keyboard swaps span seats, pad swaps stay local and an alternate cannot strand an action', () => {
  const defaults = defaultBindings()
  assert.deepEqual(conflict(defaults, 0, 'keys', 'use', 0, 'KeyS'),
    { slot: 1, action: 'brake', index: 0 })
  const swapped = remap(defaults, 0, 'keys', 'use', 0, 'KeyS')
  assert.equal(swapped[1].keys.brake[0], 'Enter')
  assert.equal(defaults[1].keys.brake[0], 'KeyS')
  assert.deepEqual(remap(swapped, 0, 'keys', 'left', 1, 'Enter'), swapped)
  assert.deepEqual(remap(swapped, 0, 'keys', 'left', 0, null), swapped)
  assert.deepEqual(remap(swapped, 0, 'keys', 'pause', 0, 'Escape'), swapped)
  const promoted = remap(swapped, 1, 'keys', 'brake', 1, 'KeyS')
  assert.deepEqual(promoted[0].keys.use, ['KeyF', null])
  assert.deepEqual(promoted[1].keys.brake, ['Enter', 'KeyS'])
  const cleared = remap(promoted, 1, 'keys', 'brake', 1, null)
  assert.deepEqual(cleared[1].keys.brake, ['Enter', null])
  const local = remap(defaults, 1, 'buttons', 'pause', 0, 0)
  assert.deepEqual(local[1].buttons.gas, [7, 9])
  assert.deepEqual(local[0].buttons.gas, [7, 0])
  assert.deepEqual(resetBindings(swapped, 0, 'keys'), defaults)
  assert.deepEqual(resetBindings(local, 1, 'buttons'), defaults)
  check(local)
  check(cleared)
})

test('all selectable codes stay valid through repeated edits, resets and storage round trips', () => {
  let current = defaultBindings()
  const names = { keys: Object.keys(keyActions), buttons: Object.keys(actions) }
  let random = 3245
  const choose = (list) => list[(random = random * 16807 % 2147483647) % list.length]
  for (let i = 0; i < 500; i++) {
    const type = choose(['keys', 'buttons'])
    const slot = choose([0, 1])
    const code = choose(type === 'keys' ? supportedKeys : supportedButtons)
    current = remap(current, slot, type, choose(names[type]), choose([0, 1]), code)
    if (i % 19 === 0) current = resetBindings(current, slot, type)
    check(current)
  }
})

test('guide, HUD and camera names read the active profile with the correct brand', (t) => {
  const { cameraKeys, keyboardLegend, getBindings, setBindings, raceLabel, actionLabel } = inputSession(t).controls
  const xbox = { id: 'Xbox Wireless Controller' }
  const ps = { id: 'DualSense' }
  let current = remap(defaultBindings(), 0, 'keys', 'camera', 0, 'KeyY')
  current = remap(current, 1, 'keys', 'gas', 0, 'KeyI')
  current = remap(current, 1, 'buttons', 'gas', 0, 3)
  setBindings(current)
  assert.equal(cameraKeys[0], 'Y')
  assert.equal(getBindings()[1].keys.gas[0], 'KeyI')
  assert.equal(keyboardLegend(0, true)[5], 'Y')
  assert.equal(keyboardLegend(1, true)[1], 'I|Z')
  assert.equal(keyboardLegend(0, false)[1], '↑|I|Z')
  assert.equal(raceLabel(1, 'gas', xbox), 'I / Y')
  assert.equal(raceLabel(1, 'gas', ps), 'I / Triangle')
  assert.equal(raceLabel(0, 'drift', null, true), 'Maj D')
  assert.equal(raceLabel(1, 'drift', null, true), 'Maj G')
  assert.equal(actionLabel(1, 'buttons', 'gas', xbox), 'Y / A')
  assert.equal(buttonLabel(4, 'mixed'), 'L1 · LB')
  assert.equal(buttonLabel(15, 'mixed'), '→')
})

test('item captions follow each seat, pad family, remaps and the active keyboard layout', async (t) => {
  const { getBindings, setBindings, itemLabel, loadKeyLabels, observeKey } = inputSession(t).controls
  const ps = { id: 'DualSense' }, xbox = { id: 'XInput' }
  const assign = (type, index, value) => setBindings(remap(getBindings(), 1, type, 'use', index, value))
  assert.equal(itemLabel(0), 'ENTRÉE / F')
  assert.equal(itemLabel(1), 'ESPACE')
  assert.equal(itemLabel(0, ps), '□ / L1')
  assert.equal(itemLabel(1, xbox), 'X / LB')
  assign('buttons', 0, 0)
  assign('buttons', 1, 3)
  assert.equal(itemLabel(1, ps), '× / △')
  assert.equal(itemLabel(1, xbox), 'A / Y')
  assert.equal(itemLabel(0, xbox), 'X / LB')
  assign('buttons', 0, 1)
  assign('buttons', 1, null)
  assert.equal(itemLabel(1, ps), '○')
  assert.equal(itemLabel(1, xbox), 'B')
  assign('keys', 0, 'Semicolon')
  assign('keys', 1, 'ShiftRight')
  assert.equal(itemLabel(1, { ...ps, awaitingInput: true }), '; / MAJ D')
  assign('keys', 1, 'Digit2')
  await loadKeyLabels({ getLayoutMap: () => new Map([['Semicolon', 'é'], ['Digit2', 'é']]) })
  assert.equal(itemLabel(1), 'É')
  observeKey({ code: 'Semicolon', key: 'm' })
  assert.equal(itemLabel(1), 'M / É')
})

test('AZERTY labels follow the active keyboard while saved physical codes stay unchanged', async (t) => {
  const layout = new Map([['KeyW', 'z'], ['KeyZ', 'w'], ['KeyA', 'q'], ['KeyQ', 'a'],
    ['KeyC', 'ç'], ['Digit1', '<'], ['Digit2', '|'], ['Digit3', '<b>'], ['Numpad1', '1']])
  const { cameraKeys, keyboardLegend, getBindings, keyLabel, loadKeyLabels, observeKey, raceLabel } = inputSession(t).controls
  await loadKeyLabels({ getLayoutMap: async () => layout })
  assert.equal(cameraKeys[0], 'Ç')
  assert.equal(keyLabel('Digit1'), '1')
  assert.equal(keyLabel('Digit2'), '2')
  assert.equal(keyLabel('Digit3'), '3')
  assert.equal(keyLabel('Numpad1'), 'Pavé 1')
  assert.equal(keyboardLegend(1, true)[0], 'Q D|A D')
  assert.equal(raceLabel(1, 'gas'), 'Z')
  assert.equal(getBindings()[1].keys.gas[0], 'KeyW')
  await loadKeyLabels({ async getLayoutMap() { throw Error('denied') } })
  observeKey({ code: 'KeyW', key: 'w' })
  assert.equal(keyLabel('KeyW'), 'W')
  assert.equal(keyLabel('KeyZ'), 'Z')
})

test('late keyboard layouts cannot overwrite a newer request or a disposed session', async t => {
  const { controls, abort } = inputSession(t)
  const other = inputSession(t).controls
  const glyph = label => new Map([['KeyC', label]])
  const old = Promise.withResolvers()
  const pending = controls.loadKeyLabels({ getLayoutMap: () => old.promise })
  await controls.loadKeyLabels({ getLayoutMap: () => glyph('ç') })
  old.resolve(glyph('b'))
  await pending
  assert.equal(controls.cameraKeys[0], 'Ç')
  const last = controls.loadKeyLabels({ getLayoutMap: () => glyph('d') })
  abort()
  await last
  assert.equal(controls.cameraKeys[0], 'Ç')
  assert.equal(other.cameraKeys[0], 'C')
})
