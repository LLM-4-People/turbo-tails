import * as words from './dictionary.js'
import { labels, language, tr } from './i18n.js'

// Keyboard codes are physical positions. Standard gamepad indices are shared by
// both brands, even for controllers that change transport during a session.
const drivingLabels = {
  left: words.inputSteerLeft,
  right: words.inputSteerRight,
  gas: words.accelerate,
  brake: words.brake,
  drift: words.driftAction,
  use: words.item,
}
export const drivingActions = Object.keys(drivingLabels)
const commonActions = {
  ...drivingLabels,
  camera: words.camera,
  pause: words.pause,
  recenter: words.recenter,
  zoomIn: words.inputZoomIn,
  zoomOut: words.inputZoomOut,
}
export const actions = labels({ ...commonActions })
export const keyActions = labels({
  ...commonActions,
  lookLeft: words.inputLookLeft,
  lookRight: words.inputLookRight,
  lookUp: words.inputLookUp,
  lookDown: words.inputLookDown,
})
const names = { keys: Object.keys(keyActions), buttons: Object.keys(actions) }
export const axes = labels({ 0: words.inputLeftStick, 2: words.rightStick, [-1]: words.inputButtonsOnly })
export const lookAxis = (profile) => profile.axis === 2 ? 0 : 2
export const ranges = {
  deadzone: { min: 0, max: 0.5, step: 0.01 },
  triggerZone: { min: 0, max: 0.5, step: 0.005 },
  sensitivity: { min: 0.25, max: 2, step: 0.05 },
}
// Printed symbols stay fixed. Named keys and buttons follow the active language.
const caption = value => typeof value === 'function' ? value() : value
const keyNames = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  ShiftRight: () => tr(words.inputRightShift), ShiftLeft: () => tr(words.inputLeftShift),
  Space: () => tr(words.spaceKey), Enter: () => tr(words.inputEnterKey), Backspace: () => tr(words.backspace),
  Delete: () => tr(words.inputDeleteKey), Insert: () => tr(words.inputInsertKey), Home: () => tr(words.inputHomeKey), End: () => tr(words.inputEndKey),
  PageUp: () => tr(words.inputPageUp), PageDown: () => tr(words.inputPageDown), Minus: '−', Equal: '=', Backquote: () => tr(words.inputBacktick),
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: () => tr(words.inputSemicolon),
  Quote: () => tr(words.inputApostrophe), Comma: () => tr(words.inputComma), Period: () => tr(words.inputPeriod), Slash: '/',
  IntlBackslash: () => tr(words.inputAngleBrackets),
  NumpadAdd: '+', NumpadSubtract: '−', NumpadMultiply: '×', NumpadDivide: '÷', NumpadDecimal: '.', NumpadEnter: '↵',
}
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') keyNames['Key' + letter] = letter
for (let i = 0; i < 10; i++) {
  keyNames['Digit' + i] = String(i)
  keyNames['Numpad' + i] = String(i)
}
export const supportedKeys = Object.keys(keyNames)
export const validKey = (code) => typeof code === 'string' && Object.hasOwn(keyNames, code)

// Save physical codes, but show the symbols printed on the player's keyboard.
// Only a single safe glyph can enter the command table or its keycap markup.
function glyph(code, key) {
  if (validKey(code) && !code.startsWith('Numpad') && typeof key === 'string' &&
      /^[\p{L}\p{N}.,;:'!?\-+=()]$/u.test(key)) return key.toUpperCase()
}
const ps = labels([
  () => tr(words.inputCrossButton), () => tr(words.inputCircleButton), () => tr(words.inputSquareButton), () => tr(words.inputTriangleButton),
  'L1', 'R1', 'L2', 'R2', () => tr(words.inputCreateButton), () => tr(words.inputOptionsButton), 'L3', 'R3', '↑', '↓', '←', '→',
], caption)
const ms = labels([
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', () => tr(words.viewButton), () => tr(words.menu), 'LS', 'RS', '↑', '↓', '←', '→',
], caption)
// Compact captions belong to the race HUD. Keep the full names for setup.
const keyCaps = {
  get ShiftRight() { return tr(words.inputShortRightShift) },
  get ShiftLeft() { return tr(words.inputShortLeftShift) },
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', IntlBackslash: '<>',
}
const faces = ['×', '○', '□', '△']
function pairLabel([first, other], label, join = ' / ') {
  const primary = label(first)
  if (other === null) return primary
  const alternate = label(other)
  return alternate === primary ? primary : primary + join + alternate
}
export const supportedButtons = [...ps.keys()]
export const validButton = (index) => Number.isInteger(index) && index >= 0 && index < ps.length
export const xbox = (pad) => /xbox|xinput|vendor: 045e/i.test(pad?.id)
export const buttonDown = (button) => button?.pressed || button?.value > 0.5
export function pressure(button, zone) {
  const value = button?.value
  if (!value) return button?.pressed ? 1 : 0
  return Number.isFinite(value) && value > zone ? Math.min(1, value) : 0
}
export function pairDown(buttons, pair, consumed = 0) {
  if (!buttons) return false
  const a = pair[0], b = pair[1]
  return (!(consumed & (1 << a)) && buttonDown(buttons[a])) ||
    (b !== null && !(consumed & (1 << b)) && buttonDown(buttons[b]))
}
export function pedal(buttons, pair, zone, consumed = 0) {
  const a = pair[0], b = pair[1]
  const primary = consumed & (1 << a) ? 0 : pressure(buttons?.[a], zone)
  if (b === null || consumed & (1 << b)) return primary
  return Math.max(primary, pressure(buttons?.[b], zone))
}

// An 8-bit stick encodes its midpoint as either 127 or 128. Even with
// the user dead zone at zero, those two samples must count as released.
const centerTolerance = 1 / 255 + Number.EPSILON
export function steeringInput(pad, axis, deadzone) {
  const value = axis === -1 ? 0 : pad?.axes?.[axis] || 0
  return Math.abs(value) <= Math.max(centerTolerance, deadzone) ? 0 : value
}
// A camera movement, menu button or noisy pedal on a spare pad should not
// enable feedback when a driver uses the keyboard.
export function driving(pad, { axis, deadzone, triggerZone, buttons }) {
  if (steeringInput(pad, axis, deadzone)) return true
  const physical = pad.buttons
  for (const action of drivingActions) {
    const pair = buttons[action]
    if (action === 'gas' || action === 'brake'
      ? pedal(physical, pair, triggerZone)
      : pairDown(physical, pair)) return true
  }
  return false
}

export function buttonLabel(index, pad) {
  if (!validButton(index)) return ''
  if (pad === 'mixed') {
    const sony = ps[index], microsoft = ms[index]
    return sony === microsoft ? sony : sony + ' · ' + microsoft
  }
  return (xbox(pad) ? ms : ps)[index]
}

export const defaultDeadzone = 0.13
// Allow transient input loss, then a longer recovery attempt for a paired controller.
export const padGapMs = 250
export const padGraceMs = 1500
export function defaultBindings() {
  return [0, 1].map((slot) => ({
    keys: slot === 0 ? {
      left: ['ArrowLeft', null], right: ['ArrowRight', null],
      gas: ['ArrowUp', null], brake: ['ArrowDown', null],
      drift: ['ShiftRight', 'KeyE'], use: ['Enter', 'KeyF'],
      camera: ['KeyC', null], pause: ['KeyP', null],
      recenter: ['KeyU', null], zoomIn: ['Equal', 'NumpadAdd'], zoomOut: ['Minus', 'NumpadSubtract'],
      lookLeft: ['KeyJ', null], lookRight: ['KeyL', null],
      lookUp: ['KeyI', null], lookDown: ['KeyK', null],
    } : {
      left: ['KeyA', 'KeyQ'], right: ['KeyD', null],
      gas: ['KeyW', 'KeyZ'], brake: ['KeyS', null],
      drift: ['ShiftLeft', null], use: ['Space', null],
      camera: ['KeyV', null], pause: ['KeyO', null],
      recenter: ['KeyB', null], zoomIn: ['Digit5', null], zoomOut: ['Digit4', null],
      lookLeft: ['KeyR', null], lookRight: ['KeyY', null],
      lookUp: ['KeyT', null], lookDown: ['KeyG', null],
    },
    buttons: {
      left: [14, null], right: [15, null], gas: [7, 0], brake: [6, null],
      drift: [5, null], use: [2, 4], camera: [11, null], pause: [9, null],
      recenter: [10, null], zoomIn: [12, null], zoomOut: [13, null],
    },
    axis: 0,
    deadzone: defaultDeadzone,
    triggerZone: 0.025,
    invert: false,
    sensitivity: 1,
  }))
}

function positions(slot, type) {
  const list = []
  for (const seat of type === 'keys' ? [0, 1] : [slot])
    for (const action of names[type]) list.push({ slot: seat, action })
  return list
}
const isValid = (type, value) => type === 'keys' ? validKey(value) : validButton(value)

// A new action must not take over a saved alternate. Reserve the player's
// choices before assigning unused defaults to rows missing from older saves.
function restore(result, saved, type, slot) {
  const rows = positions(slot, type)
  const assigned = new Set()
  const defaults = rows.map(({ slot, action }) => result[slot][type][action][0])
  const available = type === 'keys' ? supportedKeys : supportedButtons
  const reserved = new Set(rows.map(({ slot, action }) => saved[slot]?.[type]?.[action]?.[1]))
  for (const index of [0, 1]) {
    const missing = []
    for (const { slot, action } of rows) {
      const pair = saved[slot]?.[type]?.[action]
      const value = Array.isArray(pair) ? pair[index] : undefined
      const row = result[slot][type][action]
      if (index && value === null) row[index] = null
      else if (!isValid(type, value) || assigned.has(value)) missing.push(row)
      else {
        row[index] = value
        assigned.add(value)
      }
    }
    const unassigned = []
    for (const row of missing) {
      if (assigned.has(row[index]) || (!index && reserved.has(row[index]))) {
        if (index) row[index] = null
        else unassigned.push(row)
        continue
      }
      assigned.add(row[index])
    }
    const free = (v) => !assigned.has(v) && !reserved.has(v)
    for (const row of unassigned) {
      row[0] = defaults.find(free) ?? available.find(free) ?? available.find((v) => !assigned.has(v))
      assigned.add(row[0])
    }
  }
}
export function normalizeBindings(saved) {
  const result = defaultBindings()
  if (!Array.isArray(saved)) return result
  restore(result, saved, 'keys')
  for (const [slot, profile] of result.entries()) {
    restore(result, saved, 'buttons', slot)
    const source = saved[slot]
    if (Number.isInteger(source?.axis) && Object.hasOwn(axes, source.axis)) profile.axis = source.axis
    profile.invert = source?.invert === true
    for (const [key, { min, max, step }] of Object.entries(ranges)) {
      const value = source?.[key]
      if (Number.isFinite(value))
        profile[key] = Number((Math.round(Math.max(min, Math.min(max, value)) / step) * step).toFixed(3))
    }
  }
  return result
}
export function conflict(bindings, slot, type, action, index, value) {
  if (value == null) return null
  for (const entry of positions(slot, type)) {
    const i = bindings[entry.slot][type][entry.action].indexOf(value)
    if (i >= 0 && (slot !== entry.slot || action !== entry.action || index !== i))
      return { ...entry, index: i }
  }
  return null
}
export function remap(bindings, slot, type, action, index, value) {
  const next = normalizeBindings(bindings)
  if (![0, 1].includes(slot) || !['keys', 'buttons'].includes(type) || !names[type].includes(action) ||
      ![0, 1].includes(index) || (!(index && value === null) && !isValid(type, value))) return next
  const target = next[slot][type][action]
  const hit = conflict(next, slot, type, action, index, value)
  if (hit) {
    const from = next[hit.slot][type][hit.action]
    if (hit.index === 0 && target[index] === null) {
      if (from[1] === null) return next
      from[0] = from[1]
      from[1] = null
    } else from[hit.index] = target[index]
  }
  target[index] = value
  return next
}
export function resetBindings(bindings, slot, type) {
  const result = normalizeBindings(bindings)
  if (![0, 1].includes(slot) || !['keys', 'buttons'].includes(type)) return result
  const defaults = defaultBindings()
  if (type === 'buttons') {
    result[slot] = { ...defaults[slot], keys: result[slot].keys }
    return result
  }
  // Give displaced bindings the keys released by the reset. A driver with
  // no alternates may free fewer keys than the restored layout needs.
  const restored = defaults[slot].keys
  const previous = result[slot].keys
  const reserved = new Set(Object.values(restored).flat().filter(Boolean))
  const other = result[1 - slot].keys
  const used = new Set([null, ...reserved, ...Object.values(other).flat()])
  const available = [
    ...Object.values(previous).flat(),
    ...Object.values(defaults[1 - slot].keys).flat(),
    ...supportedKeys,
  ]
  for (const action of names.keys) {
    const pair = other[action]
    for (const index of [0, 1]) {
      if (!reserved.has(pair[index])) continue
      const hit = conflict(defaults, 1 - slot, 'keys', action, index, pair[index])
      const freed = previous[hit.action][hit.index]
      pair[index] = !used.has(freed) ? freed : available.find((v) => !used.has(v))
      used.add(pair[index])
    }
  }
  result[slot].keys = restored
  return result
}

// The profile saved by the menu is also the profile sampled by the race.
// Keyboard glyphs and outstanding layout requests belong to this session.
export function createBindings(settings = {}, signal) {
  let layoutRequest = 0
  const glyphs = new Map()
  function keyLabel(code, caps) {
    if (!validKey(code)) return ''
    if (code.startsWith('Numpad')) return tr(words.inputNumpadKey, keyNames[code])
    const key = glyphs.get(code)
    if (typeof key === 'string') return key
    const source = key?.code ?? code
    return caps?.[source] ?? caption(keyNames[source])
  }
  async function loadKeyLabels(keyboard) {
    const request = ++layoutRequest
    try {
      const layout = await keyboard?.getLayoutMap?.()
      if (!layout || request !== layoutRequest || signal?.aborted) return
      glyphs.clear()
      for (const code of supportedKeys) {
        const label = glyph(code, layout.get(code))
        if (label) glyphs.set(code, label)
      }
      itemLanguage = undefined
    } catch {
      // A browser may deny keyboard layout access even on a secure origin.
    }
  }
  function observeKey({ code, key, shiftKey }) {
    const label = !shiftKey && glyph(code, key)
    if (!label || label === keyLabel(code)) return
    // Without a layout map, an observed AZERTY letter also resolves its
    // corresponding QWERTY position. Keep the picker unambiguous.
    const other = supportedKeys.find((candidate) => keyLabel(candidate) === label)
    // Keep the displaced physical key so its name and compact HUD glyph
    // still follow language changes on layouts that swap letters and punctuation.
    if (other) glyphs.set(other, glyphs.get(code) ?? { code })
    glyphs.set(code, label)
    itemLanguage = undefined
  }

  const getBindings = () => settings.bindings
  const cameraKeys = labels([0, 1], slot => keyLabel(settings.bindings[slot].keys.camera[0]))
  const items = []
  let itemLanguage
  setBindings(settings.bindings)
  // Resolve the first captions only after the document has its language.
  // Reuse them until a remap, keyboard layout change or language switch.
  function refreshLabels() {
    itemLanguage = language()
    settings.bindings.forEach(({ keys, buttons }, slot) => {
      items[slot] = {
        keyboard: pairLabel(keys.use, code => keyLabel(code, keyCaps)).toUpperCase(),
        sony: pairLabel(buttons.use, i => faces[i] ?? ps[i]).toUpperCase(),
        xbox: pairLabel(buttons.use, i => i === 8 ? tr(words.inputShortViewButton) : ms[i]).toUpperCase(),
      }
    })
  }
  function itemLabel(slot, pad) {
    if (itemLanguage !== language()) refreshLabels()
    const item = items[slot]
    if (!pad || pad.awaitingInput) return item.keyboard
    return xbox(pad) ? item.xbox : item.sony
  }
  function setBindings(value) {
    settings.bindings = normalizeBindings(value)
    itemLanguage = undefined
    return settings.bindings
  }
  const sharedShift = action => settings.bindings.every(p => p.keys[action][0].startsWith('Shift'))
  function actionLabel(slot, type, action, pad, join, merged = false) {
    const label = type === 'buttons' ? value => buttonLabel(value, pad) : merged && sharedShift(action)
      ? code => code.startsWith('Shift') ? tr(words.inputShift) : keyLabel(code)
      : keyLabel
    return pairLabel(settings.bindings[slot][type][action], label, join)
  }
  function raceLabel(slot, action, pad, split = false) {
    const { keys, buttons } = settings.bindings[slot]
    const code = keys[action][0]
    let key = keyLabel(code)
    if (code.startsWith('Shift')) {
      if (!split && sharedShift(action)) key = tr(words.inputShift)
      else key = keyCaps[code]
    }
    return pad ? key + ' / ' + buttonLabel(buttons[action][0], pad) : key
  }

  return { getBindings, setBindings, cameraKeys, keyLabel, loadKeyLabels, observeKey, actionLabel, raceLabel, itemLabel }
}
