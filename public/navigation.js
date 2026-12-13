import { mod } from './track.js'
import { microsoft, sony } from './controls.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

// Printed names follow the last active controller. Use both legends on one
// key so switching hands never replaces a focused button or edits its label.
const keys = {
  prev: 5, next: 3, left: 2, right: 0, menu: 6,
  square: ['□', microsoft[4]], triangle: ['△', 'Y'], test: ['L3', 'LS'],
}
export function padKey(name) {
  const key = keys[name]
  const [ps, xbox] = Array.isArray(key) ? key : [sony[key], microsoft[key]]
  return `<kbd class="pad-key" aria-hidden="true" data-key="${name}" data-ps="${ps}" data-xbox="${xbox}"></kbd>`
}

const menuActions = {
  home: '#tools [data-go=settings]',
  setup: '[data-go=launch]',
  browse: '.model.inspect',
  playlist: '[data-go=playlist-save]',
  'race-rules': '[data-go=rules-save]',
  room: '.pitActions [data-primary]',
  guide: '[data-go=race]',
}
export function proceedButton(document, screen) {
  const selector = menuActions[screen]
  return selector && document.querySelector(selector)
}

const setupKeys = { rename: 'square', random: 'triangle', 'slot-0': 'left', 'slot-1': 'right' }
export function showHints(hints, screen, seat) {
  const document = hints.ownerDocument
  const label = screen === 'room' ? tr(words.resultTab) : ['setup', 'browse'].includes(screen) ? tr(words.resultCategory) : ''
  const tab = label ? `<span data-pad="tab">${padKey('prev')}${padKey('next')}<i>${label}</i></span>` : ''
  const player = screen === 'browse' && seat != null
    ? `<span data-pad="seat">${padKey('left')}${tr(words.playerTag, seat + 1)}${padKey('right')}</span>` : ''
  const extra = screen === 'home' ? `<span data-pad="settings">${padKey('menu')}${tr(words.settings)}</span>` : ''
  const move = screen === 'test' ? tr(words.resultDPad) : tr(words.navigate)
  const confirm = screen === 'browse' ? tr(words.resultChoose) : tr(words.confirm)
  hints.innerHTML = `<span data-pad="move">${move}</span>${tab}${player}${extra}<span data-pad="ok">${confirm}</span>`
  if (screen === 'setup') {
    for (const [action, key] of Object.entries(setupKeys))
      document.querySelector(`#modal [data-go="${action}"]`)?.insertAdjacentHTML('afterbegin', padKey(key))
  }
  if (screen !== 'home' && screen !== 'browse')
    proceedButton(document, screen)?.insertAdjacentHTML('afterbegin', padKey('menu'))
}

// Detect rows from painted button centers. This follows the actual layout
// when a phone rotates, the gallery wraps or a control is hidden.
function paintedRows(buttons) {
  const rows = []
  const ordered = buttons
    .map((button) => {
      const { top, left, width, height } = button.getBoundingClientRect()
      return { button, x: left + width / 2, y: top + height / 2, height }
    })
    .sort((a, b) => a.y - b.y)
  for (const cell of ordered) {
    const row = rows.at(-1)
    const first = row?.[0]
    if (first && 2 * (cell.y - first.y) < Math.min(first.height, cell.height)) row.push(cell)
    else rows.push([cell])
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x).map(({ button }) => button))
}

// Some arrangements intentionally span several rows or columns.
// Preserve their logical order even in a single-column mobile layout.
function menuRows(screen, buttons) {
  const select = (selector) => buttons.filter((b) => b.matches(selector))
  if (screen === 'home')
    return [...select('nav button').map((b) => [b]), buttons.filter((b) => !b.closest('nav'))]
  if (screen === 'multi')
    return [
      ...select('.meet > button').map((b) => [b]),
      select('.pitCode button'),
      ...paintedRows(select('#keys button')),
    ]
  if (screen === 'room') {
    // The two columns scroll independently. Never combine a vote and
    // a roster action just because their button centers happen to align.
    return [
      select('.ticket'),
      select('.pitView'),
      ...paintedRows(select('.rowPilot button')),
      select('.pitRadio button'),
      select('.pitTabs button'),
      ...paintedRows(select('#pitPane button')),
      select('footer button'),
    ].filter((row) => row.length)
  }
  if (screen === 'pair')
    return [
      ...['model', 'cable', 'system'].map((key) => select('[data-go^=pair-' + key + '-]')),
      select('footer button'),
    ].filter((row) => row.length)
  if (screen === 'setup' || screen === 'race-rules') {
    // Group the pointer arrows with their value, including when focus
    // transfers from an arrow back to the controller. Unowned seat and
    // name buttons share a top row across separate setup containers.
    const owner = screen === 'setup' ? '.group,.commit' : '.carousel,footer'
    const groups = new Map([[null, []]])
    for (const b of buttons) {
      const key = b.closest(owner)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(b)
    }
    return [...groups.values()].filter((row) => row.length)
  }
  return paintedRows(buttons)
}

function center(button) {
  const { left, width } = button.getBoundingClientRect()
  return left + width / 2
}

export function destination(screen, buttons, current, direction) {
  const step = direction === 'left' || direction === 'up' ? -1 : 1
  const horizontal = direction === 'left' || direction === 'right'
  // Traverse the entire catalogue horizontally, even if the last visual
  // row has just one card. Up/down stays aligned with the painted columns.
  if (screen === 'browse' && horizontal && current.matches('.model')) {
    const models = buttons.filter((button) => button.matches('.model'))
    return models[mod(models.indexOf(current) + step, models.length)]
  }
  const rows = menuRows(screen, buttons)
  const i = rows.findIndex((row) => row.includes(current))
  const row = rows[i]
  if (!row) return current
  if (screen === 'browse' && !horizontal && rows.length === 1) {
    const jump = Math.ceil(row.length / 3)
    return row[mod(row.indexOf(current) + step * jump, row.length)]
  }
  // Looking at another lap should never change the circuit being inspected.
  if (screen === 'browse' && !horizontal && current.closest('.lap-strip'))
    return buttons.find((b) => b.matches('.model.inspect')) || current
  if (screen === 'home' && i === 0 && direction === 'up')
    return rows.at(-1).find((b) => b.dataset.go === 'test') || rows.at(-1)[0]
  if (screen === 'multi' && direction === 'left' && current.matches('.publicTile,.privateTile'))
    return rows[0][0]
  if ((horizontal && row.length > 1) || rows.length === 1)
    return row[mod(row.indexOf(current) + step, row.length)]
  const next = rows[mod(i + step, rows.length)]
  if (screen === 'race-rules') return next.find((b) => b.matches('.action,.browse')) || next[0]
  if (screen === 'room' || screen === 'pair') {
    const chosen = next.find((b) => b.matches('.pitTab[aria-pressed=true],.pair-choice[aria-pressed=true],[data-primary]'))
    if (chosen) return chosen
  }
  if (screen === 'setup') {
    if (step > 0 && current.closest('.commit')) return buttons.find((b) => b.matches('.browse'))
    return next.find((b) => b.matches('.picked,.browse,.slots .on,[data-primary]')) || next[0]
  }
  if (screen === 'browse' && next[0]?.closest('.lap-strip'))
    return next.find((b) => b.matches('[aria-pressed=true]')) || next[0]
  if (next.length === 1 || screen === 'home') return next[0]
  const x = center(current)
  return next.reduce((best, b) => (Math.abs(center(b) - x) < Math.abs(center(best) - x) ? b : best))
}
