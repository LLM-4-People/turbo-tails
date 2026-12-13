import * as words from './dictionary.js'
import { tr, labels, language } from './i18n.js'
import { languages } from './locale.js'
import { cameraIndex, cameraNames } from './camera.js'
import { rumbleLevels } from './haptics.js'
import { sonyFilters } from './sony-output.js'
import { soundEnabled, soundOptions } from './sound-options.js'
import { aidOptions } from './aid-options.js'
import { visualOptions } from './visual-options.js'
import { padKey } from './navigation.js'
import { clamp, mod } from './math.js'

const replay = {
  key: 'autoReplay', label: words.prefsAutoReplay,
  hint: words.prefsAutoReplayHint, default: true,
}
const rumble = {
  key: 'rumble', go: 'strength', label: words.vibration,
  choices: rumbleLevels, default: 2,
}
const touch = [
  {
    key: 'touchMode', label: words.prefsTouchControls, default: 0,
    hint: words.prefsTouchControlsHint,
    choices: labels([words.prefsAutomatic, words.prefsAlways, words.prefsNever]),
  },
  {
    key: 'touchGas', label: words.touchAutoGas, hint: words.prefsAutoAccelerateHint, default: true,
  },
  {
    key: 'touchTilt', label: words.touchSteer, hint: words.touchSteerHelp, default: true,
  },
  {
    key: 'touchGain', label: words.touchGain, min: 50, max: 150, step: 5, unit: words.percent, default: 100,
  },
  {
    key: 'touchSwap', label: words.prefsSteerRight,
    hint: words.prefsSteerRightHint, default: false,
  },
  {
    key: 'touchOpacity', label: words.prefsButtonOpacity, default: 100,
    min: 30, max: 100, step: 5, unit: words.percent,
  },
]
const section = (name) => visualOptions.filter((option) => option.section === name)
const camera = section('camera')
const hud = section('hud')
const effects = section('effects')
const shared = [replay, rumble, ...soundOptions, ...touch, ...hud, ...effects]
const seats = [0, 1]
const master = soundOptions.find((option) => option.key === 'masterVolume')

// Keep the home speaker, the preview and the master switch in agreement
// even when a saved mix has its master fader all the way down.
export function enableSound(settings, enabled) {
  settings.sound = enabled
  if (enabled && !settings.masterVolume) settings.masterVolume = master.default
}

function valid(option, value) {
  if (typeof option.default === 'boolean') return typeof value === 'boolean'
  if (!Number.isInteger(value)) return false
  if (option.choices) return value >= 0 && value < option.choices.length
  return value >= option.min && value <= option.max && (value - option.min) % option.step === 0
}

function restore(options, saved) {
  const clean = {}
  for (const option of options) {
    const value = saved?.[option.key]
    clean[option.key] = valid(option, value) ? value : option.default
  }
  return clean
}

export function loadPreferences(saved) {
  return {
    ...restore(shared, saved),
    cameras: seats.map((i) => cameraIndex(saved?.cameras?.[i])),
    view: seats.map((i) => restore(camera, saved?.view?.[i])),
    aids: seats.map((i) => restore(aidOptions, saved?.aids?.[i])),
    sony: sonyFilters.map((f) => f.productId)
      .filter((id) => Array.isArray(saved?.sony) && saved.sony.includes(id)),
  }
}

const tabs = [
  ['general', words.general, 'star'],
  ['audio', words.prefsAudioTab, 'speaker-high'],
  ['controls', words.controls, 'game-controller'],
  ['driving', words.driving, 'steering-wheel'],
  ['camera', words.camera, 'camera-rotate'],
  ['hud', words.display, 'arrows-out'],
]

export function syncRange(input, value, text) {
  input.value = value
  input.style.setProperty('--fill', (value - input.min) / (input.max - input.min) * 100 + '%')
  input.setAttribute('aria-valuetext', text)
}

export function preferenceMenu({ modal, dialog, button, icon, highlight, settings, cameraKeys, change }) {
  const document = modal.ownerDocument
  let tab, seat, rows, last, scroll
  const find = (selector) => modal.querySelector(selector)
  const target = (go) => find('[data-go="' + go + '"]')
  const cameras = seats.map((i) => ({
    key: i, store: settings.cameras, go: 'camera-' + i,
    default: 0, choices: cameraNames,
  }))
  const current = (row) => row.key === 'sound' ? soundEnabled(settings) : row.store[row.key]

  function rowHTML(option, store = settings) {
    const { key, hint, choices, min, max, step, go = 'set-' + key } = option
    const preset = option.store === settings.cameras
    const label = preset ? tr(words.prefsPlayerCamera, key + 1) : tr(option.label)
    const primary = !rows.size && tab !== 'controls' ? ' data-primary' : ''
    const help = hint && tab !== 'general'
    const attrs = `id="pref-${go}" aria-label="${label}"` + primary +
      (help ? ` aria-describedby="hint-${go}"` : '')
    rows.set(go, { store, ...option, label, go })
    let control
    if (step) {
      control = `<input type="range" class="pref-range" data-go="${go}" ${attrs} min="${min}" max="${max}" step="${step}"><span></span>`
    } else if (choices) {
      const arrow = (dir, text) => button(
        dir + '-' + go, '', 'caret-' + dir, 'pref-arrow',
        `tabindex="-1" aria-label="${text}"`
      )
      control = arrow('left', tr(words.prefsPreviousChoice, label)) + button(go, '', '', 'pref-choice', attrs) +
        arrow('right', tr(words.prefsNextChoice, label))
    } else control = button(go, '', '', 'pref-switch', attrs)
    const shortcut = preset ? '<kbd></kbd>' : ''
    return `<div class="pref-line">
      <label for="pref-${go}">${label}${shortcut}${help ? '<small id="hint-' + go + '">' + tr(hint) + '</small>' : ''}</label>
      <div class="pref-value">${control}</div></div>`
  }
  const fields = (options, store) => options.map((option) => rowHTML(option, store)).join('')
  const link = (go, label, mark) =>
    button(go, label + icon('caret-right'), mark, 'pref-link', go === 'bindings' && tab === 'controls' ? 'data-link data-primary' : 'data-link')
  const bindings = () => link('bindings', tr(words.prefsConfigureInputs), 'keyboard')
  const player = () => '<div class="pref-seats" role="group" aria-label="' + tr(words.player) + '">' + seats.map((i) =>
    button('seat-' + i, padKey(i ? 'right' : 'left') + tr(words.prefsPlayerNumber, i + 1), '', 'pref-seat',
      `aria-pressed="${seat === i}"`)
  ).join('') + '</div>'

  function content() {
    switch (tab) {
      case 'general':
        return fields(soundOptions.filter((o) => !o.step)) + fields([rumble, ...cameras]) + bindings() +
          link('language', tr(words.languageName, languages[language()]), 'globe') +
          link('reports', tr(words.reportsTitle), 'flag-checkered')
      case 'audio': return fields(soundOptions)
      case 'controls':
        return bindings() + rowHTML(rumble) + link('test', tr(words.testControllers), 'game-controller') +
          link('pair', tr(words.prefsPairController), 'link-simple') + link('help', tr(words.prefsViewControls), 'hand-tap') +
          fields(touch)
      case 'driving':
        return player() + fields(aidOptions, settings.aids[seat]) +
          '<p class="pref-note">' + tr(words.prefsRaceRulesHint) + '</p>'
      case 'camera':
        return player() + rowHTML(cameras[seat]) + fields(camera, settings.view[seat]) +
          '<h3>' + tr(words.prefsSharedEffects) + '</h3>' + fields([...effects, replay])
      case 'hud': return fields(hud)
    }
  }

  // Update the existing elements so a drag, a held D-pad direction or a
  // screen reader's virtual cursor can stay on the same control.
  function sync() {
    for (const row of rows.values()) {
      const el = target(row.go)
      const value = current(row)
      if (row.step) {
        const text = tr(row.unit, value)
        syncRange(el, value, text)
        el.nextElementSibling.textContent = text
      } else if (row.choices) {
        const choice = row.choices[value]
        el.textContent = row.choices === rumbleLevels ? choice[0] : choice
        el.setAttribute('aria-label', row.label + ', ' + el.textContent)
      } else {
        el.textContent = value ? tr(words.yes) : tr(words.no)
        el.setAttribute('aria-pressed', value)
      }
      const inactive = (row.key === 'mapScale' && !settings.minimap) ||
        (row.bus && row.bus !== 'master' && !(row.bus === 'music' ? settings.music : settings.effects))
      el.closest('.pref-line').classList.toggle('pref-muted', !!inactive)
    }
    const preview = target('preview')
    if (preview) preview.lastChild.textContent = soundEnabled(settings) ? tr(words.prefsTestSound) : tr(words.prefsEnableAndTest)
  }

  function render(selected, focus) {
    tab = selected
    rows = new Map()
    for (const [key] of tabs) target('tab-' + key).setAttribute('aria-pressed', key === tab)
    const list = find('.pref-list')
    list.dataset.tab = tab
    list.innerHTML = content()
    for (const { key, go } of cameras) {
      const label = find('[for="pref-' + go + '"] kbd')
      if (label) label.textContent = cameraKeys[key]
    }
    list.scrollTop = 0
    const audio = tab === 'general' || tab === 'audio'
    target('preview').hidden = !audio
    find('#audio-info').hidden = !audio
    sync()
    if (focus) highlight(focus === 'first' ? find('[data-primary]') : target(focus))
  }

  function open(slot = 0, resume = false) {
    if (!resume) seat = slot
    const nav = tabs.map(([id, label, mark]) => button('tab-' + id, tr(label), mark, 'pref-tab')).join('')
    dialog('settings', tr(words.settings),
      '<nav class="pref-tabs" aria-label="' + tr(words.prefsCategories) + '">' + padKey('prev') + nav + padKey('next') + '</nav>' +
      '<div class="pref-list"></div><small id="audio-info" role="status"></small>' +
      '<footer class="pref-actions">' +
      button('defaults', tr(words.defaults), 'arrow-clockwise') +
      button('preview', tr(words.prefsTestSound), 'speaker-high') +
      button('back', tr(words.done), 'check', 'action') + '</footer>' +
      '<footer class="pref-confirm" hidden><p></p>' +
      button('cancelReset', tr(words.cancel), 'x') + button('resetTab', tr(words.reset), 'check', 'action') +
      '</footer>', true)
    render(resume ? tab : 'general')
    if (resume) find('.pref-list').scrollTop = scroll
    const first = (resume && target(last)) || find('[data-primary]')
    if (document.body.dataset.device) highlight(first)
    else first.focus({ preventScroll: true })
  }

  function confirm(ask) {
    const prompt = find('.pref-confirm')
    prompt.hidden = !ask
    find('.pref-actions').hidden = ask
    find('.pref-list').inert = find('.pref-tabs').inert = ask
    const name = tr(tabs.find(([key]) => key === tab)[1])
    prompt.querySelector('p').textContent = tab === 'camera'
      ? tr(words.prefsConfirmCameraReset, seat + 1)
      : tab === 'driving' ? tr(words.prefsConfirmPlayerReset, name, seat + 1)
        : tr(words.prefsConfirmTabReset, name)
    highlight(target(ask ? 'cancelReset' : 'defaults'))
  }

  function update(row, value) {
    if (current(row) === value) return
    if (row.key === 'sound') enableSound(settings, value)
    else row.store[row.key] = value
    change(row.store === settings.cameras ? 'cameras' : row.key)
    sync()
  }

  function adjust(row, dir) {
    const value = current(row)
    if (row.choices) update(row, mod(value + (dir || 1), row.choices.length))
    else if (row.step) update(row, clamp(value + dir * row.step, row.min, row.max))
    else update(row, dir ? dir > 0 : !value)
  }

  function press(go) {
    const [act, key] = go.split('-')
    if (act === 'tab') render(key)
    else if (act === 'seat') renderSeat(Number(key))
    else if (act === 'left' || act === 'right') {
      const row = rows.get(go.slice(act.length + 1))
      adjust(row, act === 'left' ? -1 : 1)
      target(row.go).focus({ preventScroll: true })
    } else if (rows.has(go)) adjust(rows.get(go), 0)
    else if (go === 'defaults') confirm(true)
    else if (go === 'cancelReset') confirm(false)
    else if (go === 'resetTab') {
      for (const row of rows.values()) row.store[row.key] = row.default
      if (rows.has('set-sound')) enableSound(settings, settings.sound)
      change()
      sync()
      confirm(false)
    } else {
      last = go
      scroll = find('.pref-list').scrollTop
      return false
    }
    return true
  }

  function renderSeat(i) {
    seat = i
    render(tab, 'seat-' + seat)
  }

  function navigate(direction) {
    const el = document.activeElement
    const go = el.dataset.go
    const ask = !find('.pref-confirm').hidden
    const horizontal = direction === 'left' || direction === 'right'
    const step = ['left', 'up', 'tabPrev'].includes(direction) ? -1 : 1
    if (direction === 'ok') {
      if (!ask && el.matches('.pref-tab')) render(go.slice(4), 'first')
      else if (rows.get(go)?.step) navigate('down')
      else el.click()
      return
    }
    if (direction === 'seatPrev' || direction === 'seatNext') {
      if (!ask && find('.pref-seats')) renderSeat(Number(direction === 'seatNext'))
      return
    }
    if (ask) return highlight(target(go === 'cancelReset' ? 'resetTab' : 'cancelReset'))
    if (direction.startsWith('tab') || (horizontal && el.matches('.pref-tab'))) {
      const index = tabs.findIndex(([id]) => id === (horizontal ? go.slice(4) : tab))
      const next = tabs[mod(index + step, tabs.length)][0]
      return render(next, horizontal ? 'tab-' + next : 'first')
    }
    if (horizontal && el.matches('.pref-seat')) return renderSeat(1 - seat)
    if (horizontal && rows.has(go)) {
      // A touch handoff or manual scroll may have stopped following this row.
      highlight(el)
      return adjust(rows.get(go), step)
    }
    const list = [...modal.querySelectorAll(
      '.pref-tabs [aria-pressed=true], .pref-seats [aria-pressed=true], .pref-value [id], [data-link], .pref-actions button:not([hidden])'
    )]
    if (horizontal) {
      if (!el.closest('footer')) return
      const actions = list.filter((b) => b.closest('footer'))
      return highlight(actions[mod(actions.indexOf(el) + step, actions.length)])
    }
    const index = list.indexOf(el)
    if (index === -1) return highlight(find('[data-primary]'))
    const next = el.closest('footer')
      ? step < 0 ? list.findIndex((b) => b.closest('footer')) - 1 : 0
      : mod(index + step, list.length)
    highlight(list[next])
  }

  return {
    open, press, navigate, sync,
    input(el) { update(rows.get(el.dataset.go), el.valueAsNumber) },
    cancel() {
      if (find('.pref-confirm').hidden) return false
      confirm(false)
      return true
    },
  }
}
