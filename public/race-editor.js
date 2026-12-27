import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { mod } from './math.js'
import { formatField, formatTip, raceFields } from './race-rules.js'
import { contestColors } from './contest-colors.js'

const selected = (field, options) => options[field.key] ?? field.choices[0]
const inactive = (field, options) => options[field.depends] === 'off'
const settings = raceFields.filter(field => field !== formatField)
const symbols = {
  classic: 'flag-checkered', elimination: 'x', potato: 'fire', heist: 'trophy',
  leapfrog: 'users', echo: 'copy', chaos: 'lightning',
}

export function hasRaceRules(options) {
  return settings.some(({ key }) => options[key] !== undefined)
}

function formatList(button) {
  const items = formatField.choices.map(key => {
    const tone = contestColors[key]
    return button('rules-format-' + key, formatField.values[key][0], symbols[key], 'format-option',
      tone ? `style="--marker:#${tone.toString(16).padStart(6, '0')}"` : '')
  })
  return `<div class="format-list" role="group" aria-label="${formatField.title}">${items.join('')}</div>`
}

// Read directly from the published lobby, even for the host. A pending
// edit only belongs to setup until the host confirms the whole screen.
export function publishedRules(options) {
  const rows = raceFields
    .filter(field => !inactive(field, options))
    .map(field => {
      const value = selected(field, options)
      const [text] = field.values[value]
      const changed = value !== field.choices[0]
      return `<div${changed ? ' class="changed"' : ''}><dt>${field.title}</dt><dd>${text}</dd></div>`
    })
  const goal = options.format ? `<p>${formatTip(options)}</p>` : ''
  return `<h3>${tr(words.rulesRoomTitle)}</h3>${goal}<dl class="race-summary">${rows.join('')}</dl>`
}

export function raceEditor(options, { modal, dialog, button, action, leave }, editing, origin) {
  const draft = { ...options }
  const picker = origin === 'format'
  const fields = picker ? [formatField] : settings
  const row = ({ key, title }, index) => {
    const arrow = (step, icon, label) =>
      button(`rules-${key}-${step}`, '', 'caret-' + icon, 'step', `aria-label="${label}"`)
    const content = picker ? '<i></i><b></b><strong></strong><small></small>'
      : `<span><b>${title}</b><small></small></span><strong></strong>`
    return `<section class="carousel" aria-label="${title}">
      ${arrow('prev', 'left', tr(words.rulesPreviousOption, title))}
      ${button('rules-' + key, content,
        '', 'browse', 'aria-live="polite" aria-atomic="true"' + (index ? '' : ' data-primary'))}
      ${arrow('next', 'right', tr(words.rulesNextOption, title))}
    </section>`
  }
  const scope = editing ? tr(words.rulesPublishHint)
    : options.playlist ? tr(words.rulesCupScope)
    : tr(words.rulesRaceScope)
  const secondary = picker ? button('back', tr(words.back), 'arrow-left')
    : button('rules-reset', tr(words.defaults), 'arrow-clockwise')
  dialog(
    'race-rules',
    picker ? formatField.title : tr(words.raceRules),
    `<p>${scope}</p><div class="race-tuning${picker ? ' format-picker' : ''}">
       ${fields.map(row).join('')}${picker ? formatList(button) : ''}
     </div><footer>${secondary}${action('rules-save', tr(words.confirm), 'check')}</footer>`,
    true
  )
  const rows = modal.querySelectorAll('.race-tuning section')
  const modes = modal.querySelectorAll('.format-option')
  function refresh() {
    for (const [i, field] of fields.entries()) {
      const row = rows[i]
      const disabled = inactive(field, draft)
      const value = selected(field, draft)
      const [text, tip] = field.values[value]
      const choice = row.querySelector('strong')
      const detail = row.querySelector('small')
      if (picker) {
        const index = field.choices.indexOf(value)
        const active = modes[index]
        modes.forEach((control, i) => control.setAttribute('aria-pressed', i === index))
        row.style.setProperty('--marker', active.style.getPropertyValue('--marker'))
        row.querySelector('i').replaceChildren(active.querySelector('.icon').cloneNode(true))
        row.querySelector('b').textContent = (index + 1) + ' / ' + modes.length
      }
      const label = disabled ? '—' : text
      const note = disabled ? tr(words.rulesUnavailable) : tip
      if (choice.textContent !== label) choice.textContent = label
      if (detail.textContent !== note) detail.textContent = note
      row.classList.toggle('changed', !disabled && value !== field.choices[0])
      for (const b of row.querySelectorAll('button')) b.disabled = disabled
    }
  }
  refresh()
  return {
    origin,
    press(key, dir) {
      if (key === 'save') return leave(draft)
      if (key === 'reset') {
        for (const field of fields) delete draft[field.key]
      } else {
        const field = fields.find(f => f.key === key)
        if (!field || inactive(field, draft)) return
        const index = field.choices.indexOf(selected(field, draft))
        draft[key] = field.choices.includes(dir) ? dir :
          field.choices[mod(index + (dir === 'prev' ? -1 : 1), field.choices.length)]
      }
      refresh()
    },
  }
}
