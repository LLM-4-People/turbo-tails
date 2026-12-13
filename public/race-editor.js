import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { mod } from './math.js'
import { raceFields } from './race-rules.js'

const selected = (field, options) => options[field.key] ?? field.choices[0]
const inactive = (field, options) => options[field.depends] === 'off'

export function hasRaceRules(options) {
  return raceFields.some(({ key }) => options[key] !== undefined)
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
  return `<h3>${tr(words.rulesRoomTitle)}</h3><dl class="race-summary">${rows.join('')}</dl>`
}

export function raceEditor(options, { modal, dialog, button, action, leave }, editing) {
  const draft = { ...options }
  const row = ({ key, title }, i) => {
    const arrow = (step, icon, label) =>
      button(`rules-${key}-${step}`, '', 'caret-' + icon, 'step', `aria-label="${label}"`)
    return `<section class="carousel" aria-label="${title}">
      ${arrow('prev', 'left', tr(words.rulesPreviousOption, title))}
      ${button('rules-' + key, `<span><b>${title}</b><small></small></span><strong></strong>`,
        '', 'browse', 'aria-live="polite" aria-atomic="true"' + (i ? '' : ' data-primary'))}
      ${arrow('next', 'right', tr(words.rulesNextOption, title))}
    </section>`
  }
  const scope = editing ? tr(words.rulesPublishHint)
    : options.playlist ? tr(words.rulesCupScope)
    : tr(words.rulesRaceScope)
  dialog(
    'race-rules',
    tr(words.raceRules),
    `<p>${scope}</p><div class="race-tuning">${raceFields.map(row).join('')}</div>
     <footer>${button('rules-reset', tr(words.defaults), 'arrow-clockwise')}
       ${action('rules-save', tr(words.confirm), 'check')}</footer>`,
    true
  )
  const rows = modal.querySelectorAll('.race-tuning section')
  function refresh() {
    for (const [i, field] of raceFields.entries()) {
      const row = rows[i]
      const disabled = inactive(field, draft)
      const value = selected(field, draft)
      const [text, tip] = field.values[value]
      const choice = row.querySelector('strong')
      const detail = row.querySelector('small')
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
    press(key, dir) {
      if (key === 'save') return leave(draft)
      if (key === 'reset') {
        for (const field of raceFields) delete draft[field.key]
      } else {
        const field = raceFields.find(f => f.key === key)
        if (!field || inactive(field, draft)) return
        const index = field.choices.indexOf(selected(field, draft))
        draft[key] = field.choices[mod(index + (dir === 'prev' ? -1 : 1), field.choices.length)]
      }
      refresh()
    },
  }
}
