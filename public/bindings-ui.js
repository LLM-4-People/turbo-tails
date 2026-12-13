import * as words from './dictionary.js'
import { decimal, labels, tr } from './i18n.js'
import {
  actions,
  keyActions,
  axes,
  buttonLabel,
  conflict,
  ranges,
  remap,
  resetBindings,
  supportedButtons,
  supportedKeys,
} from './bindings.js'
import { captureHoldMs, padName } from './controls.js'
import { mod } from './track.js'
import { syncRange } from './preferences.js'
import { padKey } from './navigation.js'

const pages = [
  ['keys', words.keyboard, 'keyboard'],
  ['buttons', words.controller, 'game-controller'],
  ['steering', words.inputResponse, 'steering-wheel'],
]
const adjustments = labels({
  sensitivity: words.inputSteeringSensitivity,
  deadzone: words.inputStickDeadZone,
  triggerZone: words.inputTriggerDeadZone,
})
function percent(n) {
  const tenths = Math.round(1000 * n)
  return tr(words.percent, decimal(tenths / 10, tenths % 10 ? 1 : 0)).replace(' ', '\u00a0')
}
const displayKey = (text) => /^[←→↑↓]$/.test(text) ? `<span class="bind-arrow">${text}</span>` : text
const player = (slot) => tr(words.playerTag, slot + 1)
const keyboardGroups = ['Arrow', 'Key', 'Digit', 'Numpad']
const keyGroup = (code) => keyboardGroups.findIndex((prefix) => code.startsWith(prefix))
const keyChoices = supportedKeys.slice().sort((a, b) => keyGroup(a) - keyGroup(b))

// Only a completed assignment changes the shared race controls. The same
// preview and conflict resolution apply to physical input and the picker.
export function bindingEditor({ window, signal, controls, dialog, button, action, icon, highlight, settings, save }) {
  const { document } = window
  const { capturePad, startCapture, keyLabel, setBindings } = controls
  const keyName = (code) => keyLabel(code).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
  let host, slot, tab, pad, edit, cancelCapture
  const type = () => tab === 'keys' ? 'keys' : 'buttons'
  const profile = () => settings.bindings[slot]
  const label = (value) => type() === 'keys' ? keyName(value) : buttonLabel(value, pad || 'mixed')
  const find = (go) => host.querySelector('[data-go="' + go + '"]')
  const control = (id, text, attrs = '', cls = 'bind-key') => button('bind-' + id, text, '', cls, attrs)

  document.addEventListener('input', ({ target }) => {
    if (target.type === 'range' && host?.contains(target)) adjust(target.name, target.valueAsNumber)
  }, { signal })

  function open(profileSlot) {
    cancelCapture?.()
    slot = profileSlot
    tab = document.body.dataset.device ? 'buttons' : 'keys'
    edit = null
    dialog('bindings', tr(words.controls), '<div class="bind-editor"></div>', true)
    host = document.querySelector('.bind-editor')
    refresh()
  }

  function show(html, go) {
    host.innerHTML = html
    if (!go) return
    const next = find(go) || host.querySelector('[data-primary]')
    if (next) highlight(next)
  }

  function selectors() {
    const option = (id, text, selected) =>
      control(id, text, 'aria-pressed="' + selected + '"', 'bind-choice')
    return `<div class="bind-tools">
      <div role="group" aria-label="${tr(words.player)}">
        ${padKey('left')}${[0, 1].map((i) => option('seat-' + i, player(i), i === slot)).join('')}${padKey('right')}
      </div>
      <div class="bind-tabs" role="group" aria-label="${tr(words.inputDrivingSettings)}">
        ${padKey('prev')}${pages.map(([id, title, symbol]) =>
          option('tab-' + id, icon(symbol) + tr(title), tab === id)).join('')}${padKey('next')}
      </div>
    </div>`
  }

  function bindings() {
    const rows = Object.entries(tab === 'keys' ? keyActions : actions).map(([id, name], row) => {
      const [first, other] = profile()[tab][id]
      const cell = (value, i) => {
        const text = value == null ? tr(words.add) : label(value)
        const position = i ? tr(words.inputAlternateBinding) : tr(words.inputPrimaryBinding)
        return control('capture-' + id + '-' + i, value == null ? icon('plus') : displayKey(text),
          `aria-label="${player(slot)} · ${name} · ${position} · ${text}"` +
          (!i && !row ? ' data-primary' : ''), 'bind-key' + (value == null ? ' empty' : ''))
      }
      return `<div class="bind-row"><b>${name}</b>${cell(first, 0)}${cell(other, 1)}
        ${other == null ? '' : control('clear-' + id, icon('x'),
          `aria-label="${tr(words.inputRemoveBindingLabel, label(other), name, player(slot))}"`, 'bind-remove')}</div>`
    })
    const heading = `<div class="bind-row bind-head">
      <span>${tr(words.action)}</span><span>${tr(words.inputPrimary)}</span><span>${tr(words.inputAlternate)}</span></div>`
    const mid = Math.ceil(rows.length / 2)
    return `<div class="bind-grid" style="--rows:${mid}">
      ${heading}${rows.slice(0, mid).join('')}
      ${heading}${rows.slice(mid).join('')}
    </div>`
  }

  function steering() {
    const current = profile()
    const sliders = Object.entries(adjustments).map(([key, title]) => {
      const { min, max, step } = ranges[key]
      const stepper = (id, symbol) => control('step-' + key + '-' + id, icon('caret-' + symbol),
        `aria-label="${id === 'more' ? tr(words.inputIncrease) : tr(words.inputDecrease)} · ${title}"`)
      return `<div class="bind-scale" data-adjust="${key}">
          <label for="bind-${key}">${title}</label>
          <output for="bind-${key}">${percent(current[key])}</output>
          ${stepper('less', 'left')}
          <input type="range" class="pref-range" name="${key}" id="bind-${key}"
            min="${min}" max="${max}" step="${step}">
          ${stepper('more', 'right')}
        </div>`
    })
    const direction = tr(words.inputSteering), invert = tr(words.inputInvertStick)
    return `<div class="bind-steer">
      <div class="row"><b>${direction}</b>${control('axis', axes[current.axis] + icon('caret-right'),
        `aria-label="${direction} · ${axes[current.axis]}" data-primary`)}</div>
      <div class="row"><b>${invert}</b>${control('invert', current.invert ? tr(words.yes) : tr(words.no),
        `aria-label="${invert}" aria-pressed="${current.invert}"`, 'pref-switch')}</div>
      ${sliders.join('')}
      <p>${current.axis === -1 ? tr(words.inputChooseStickHint) :
        tr(words.inputDeadZoneHint)}</p>
    </div>`
  }

  function render(go) {
    const keys = tab === 'keys'
    const tip = keys
      ? tr(words.inputPauseKeyHint)
      : tab === 'steering' ? tr(words.inputRaceControllerHint) : tr(words.inputNoControllerHint)
    show(`${selectors()}
      <p class="bind-hint">${tip}</p>
      ${tab === 'steering' ? steering() : bindings()}
      <footer>
        ${button('bind-reset', tr(words.defaults), 'arrow-clockwise')}
        ${action('back', tr(words.done), 'check')}
      </footer>`, go)
    for (const input of host.querySelectorAll('input')) {
      const value = profile()[input.name]
      syncRange(input, value, percent(value))
    }
    if (pad && !keys) {
      const model = host.querySelector('.bind-hint')
      model.textContent = slot ? tr(words.inputSoloProfileHint, player(0), padName(pad)) : padName(pad)
      model.title = model.textContent
    }
  }

  function refresh() {
    const previous = pad
    pad = capturePad(slot)
    if (edit) {
      if (type() === 'buttons' && (previous?.index !== pad?.index || previous?.id !== pad?.id)) back()
      return
    }
    const current = document.activeElement
    render(host.contains(current) ? current.dataset.go : null)
  }

  function commit(next) {
    setBindings(next)
    save()
  }

  function adjust(key, value) {
    const input = host.querySelector('#bind-' + key)
    input.value = value
    commit(settings.bindings.map((p, i) => i === slot ? { ...p, [key]: input.valueAsNumber } : p))
    const text = percent(profile()[key])
    syncRange(input, profile()[key], text)
    input.closest('.bind-scale').querySelector('output').textContent = text
  }

  function finish(next) {
    const go = edit.go
    edit = null
    if (next) commit(next)
    render(go)
  }

  function prompt(title, text, choices, capture = false) {
    show(`<section class="bind-prompt" role="group" aria-labelledby="bind-title">
      <h3 id="bind-title">${player(slot)} · ${title}</h3>
      <div role="status" tabindex="-1">${text}</div>
      <footer>${button('bind-cancel', tr(words.cancel), 'arrow-left', 'soft', 'data-primary')}${choices}</footer>
    </section>`, capture ? null : 'bind-cancel')
    // During capture, pressing confirm is itself an assignment. Keep focus
    // on the instructions so the cancel button never suggests otherwise.
    if (capture) host.querySelector('[role=status]').focus()
  }

  function confirm(title, text, next, verb) {
    edit.next = next
    prompt(title, text, next ? action('bind-apply', verb, 'check') : '')
  }

  function restore() {
    const next = resetBindings(settings.bindings, slot, type())
    const keys = type() === 'keys'
    const other = 1 - slot
    const affected = keys ? Object.entries(next[other].keys).filter(([id, cells]) =>
      cells.some((cell, i) => cell !== settings.bindings[other].keys[id][i])) : []
    const details = affected.length
      ? `<p>${tr(words.inputAffectedKeys, player(other))}</p>${affected.map(([id, cells]) =>
        `<p>${keyActions[id]} · <strong>${cells.filter(Boolean).map(keyName).join(' / ')}</strong></p>`).join('')}`
      : ''
    const question = keys ? tr(words.inputResetKeyboardPrompt, player(slot))
      : tr(words.inputResetControllerPrompt, player(slot))
    confirm(tr(words.inputResetTitle), `<p>${question}</p>${details}`, next, tr(words.reset))
  }

  function assign(value) {
    const { name, index } = edit
    const bindings = settings.bindings
    const old = profile()[tab][name][index]
    if (old === value) return finish()
    const other = conflict(bindings, slot, tab, name, index, value)
    const next = remap(bindings, slot, tab, name, index, value)
    if (!other) return finish(next)
    const title = player(other.slot) + ' · ' + keyActions[other.action]
    const taken = `<p>${tr(words.inputBindingConflict, `<strong>${label(value)}</strong>`, `<b>${title}</b>`)}</p>`
    if (next[slot][tab][name][index] !== value)
      return confirm(tr(words.inputConflictTitle), taken + (other.slot === slot && other.action === name
        ? `<p>${tr(words.inputChooseAnotherControl)}</p>`
        : `<p>${tr(words.inputSwapHint)}</p>`))
    const updated = next[other.slot][tab][other.action].filter((v) => v != null).map(label).join(' / ')
    confirm(keyActions[name], taken + `<p>${tr(words.inputReplacementBinding, title, `<strong>${updated}</strong>`)}</p>`,
      next, old == null ? tr(words.inputMove) : tr(words.inputSwap))
  }

  function picker() {
    const keys = tab === 'keys'
    const choices = keys ? keyChoices : supportedButtons
    const { name, index } = edit
    const current = profile()[tab][name][index]
    const cells = choices.map((v, i) => control('pick-' + i, displayKey(label(v)),
      `aria-pressed="${v === current}"${v === current ? ' data-primary' : ''}`))
    show(`<section class="bind-picker">
      <h3>${player(slot)} · ${keyActions[name]}</h3>
      <div class="${keys ? 'bind-letters' : 'bind-buttons'}">${cells.join('')}</div>
      <footer>${button('bind-cancel', tr(words.cancel), 'arrow-left')}</footer>
    </section>`, 'bind-pick-' + Math.max(0, choices.indexOf(current)))
  }

  function listen() {
    const keys = tab === 'keys'
    if ((!keys && !pad) || (keys && document.body.dataset.device)) return picker()
    const message = keys ? tr(words.inputPressKey) : tr(words.inputPressButton)
    const cancel = keys ? tr(words.inputEscapeToCancel)
      : tr(words.inputHoldToCancel, buttonLabel(1, pad), decimal(captureHoldMs / 1000))
    const current = profile()[tab][edit.name][edit.index]
    prompt(keyActions[edit.name],
      `<b>${current == null ? tr(words.inputAlternateBinding) : tr(words.inputReplaceBinding, label(current))}</b>
      <p>${message}</p><p class="bind-device"></p><p>${cancel}</p><p class="bind-invalid"></p>`,
      button('bind-list', tr(words.inputChooseFromList), keys ? 'keyboard' : 'game-controller'), true)
    if (!keys) host.querySelector('.bind-device').textContent = padName(pad)
    const request = edit
    cancelCapture = startCapture(slot, tab, (value) => {
      if (edit !== request) return
      cancelCapture = null
      if (signal.aborted || !host?.isConnected) return
      if (value == null) finish()
      else assign(value)
    }, () => {
      host.querySelector('.bind-invalid').textContent = keys
        ? tr(words.inputKeyUnavailable)
        : tr(words.inputButtonUnavailable)
    })
  }

  function back() {
    if (!edit) {
      host = pad = null
      return false
    }
    if (cancelCapture) cancelCapture()
    else finish()
    return true
  }

  function press(go) {
    const [, command, key, position] = go.split('-')
    if (command === 'cancel') return back()
    if (edit) {
      if (command === 'list') {
        // Detach this callback before cancelling, then reuse the same draft.
        edit = { ...edit }
        cancelCapture()
        cancelCapture = null
        picker()
      } else if (command === 'pick') assign((tab === 'keys' ? keyChoices : supportedButtons)[key])
      else if (command === 'apply' && edit.next) finish(edit.next)
      return
    }
    if (command === 'capture' || command === 'reset' || command === 'clear') {
      edit = { go, name: key, index: Number(position) }
      if (command === 'capture') return listen()
      if (command === 'reset') return restore()
      edit.go = 'bind-capture-' + key + '-1'
      const other = `<strong>${label(profile()[tab][key][1])}</strong>`
      return confirm(keyActions[key], `<p>${tr(words.inputRemoveBindingPrompt, other, player(slot))}</p>`,
        remap(settings.bindings, slot, tab, key, 1, null), tr(words.remove))
    }
    if (command === 'step') {
      const delta = position === 'more' ? 1 : -1
      return adjust(key, profile()[key] + delta * ranges[key].step)
    }
    if (command === 'seat') slot = Number(key)
    else if (command === 'tab') tab = key
    else if (command === 'axis' || command === 'invert') return cycle(command)
    pad = capturePad(slot)
    render(go)
  }

  function cycle(command, step) {
    const values = Object.keys(axes).map(Number)
    const next = command === 'axis'
      ? values[mod(values.indexOf(profile().axis) + (step || 1), values.length)]
      : step ? step > 0 : !profile().invert
    commit(settings.bindings.map((p, i) => i === slot ? { ...p, [command]: next } : p))
    render('bind-' + command)
  }

  function navigate(direction) {
    if (cancelCapture) return true
    if (direction === 'seatPrev' || direction === 'seatNext') {
      const next = direction === 'seatPrev' ? 0 : 1
      if (!edit && slot !== next) {
        slot = next
        pad = capturePad(slot)
        const go = document.activeElement.dataset.go
        render(go?.startsWith('bind-seat-') ? 'bind-seat-' + slot : go)
      }
      return true
    }
    if (direction === 'tabPrev' || direction === 'tabNext') {
      if (!edit) {
        const i = pages.findIndex(([id]) => id === tab)
        tab = pages[mod(i + (direction === 'tabPrev' ? -1 : 1), pages.length)][0]
        render('bind-' + (tab === 'steering' ? 'axis' : 'capture-left-0'))
      }
      return true
    }
    const current = document.activeElement
    const horizontal = direction === 'left' || direction === 'right'
    if (horizontal && current.matches('[data-go=bind-axis],[data-go=bind-invert]')) {
      cycle(current.dataset.go.slice(5), direction === 'left' ? -1 : 1)
      return true
    }
    const key = current.closest('[data-adjust]')?.dataset.adjust
    if (key && horizontal) {
      const step = find('bind-step-' + key + (direction === 'left' ? '-less' : '-more'))
      step.click()
      highlight(step)
      return true
    }
    if (key && current.matches('input')) {
      highlight(find('bind-step-' + key + '-more'))
      if (direction === 'ok') return true
    }
    // A capture or confirmation can replace the entire list. Its chosen
    // focus target must survive the menu's usual post-click restoration.
    if (direction === 'ok') {
      const target = host.contains(current) ? current : host.querySelector('[data-primary]')
      target?.click()
      return true
    }
    return false
  }

  return { open, press, navigate, back, refresh }
}
