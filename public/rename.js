import { cleanName } from './game.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { padKey } from './navigation.js'

// Keep the same buttons while changing case or layout, so the next
// controller press stays on the same key. Commit only through setup.
export function renameEditor({ dialog, button, input, avatar, save }) {
  const document = input.ownerDocument
  const layouts = [words.nameLetterKeys, words.nameNumberKeys + tr(words.inputAccentKeys)]
  const alphabet = layouts[0].slice(0, 3)
  const limit = input.maxLength
  const name = [...cleanName(input.value)]
  let selected = name.length > 0
  let edited = false
  let shift, undo
  let page = 0
  let keys = ''
  const key = (id, text, type = 'keycap', attrs = '') => button('rename-' + id, text, '', type, attrs)
  const command = (id, text, symbol) =>
    key(
      id,
      `${padKey(symbol)}<span>${text}</span>`,
      id === 'save' ? 'action' : 'keycap'
    )
  dialog(
    'rename',
    tr(words.driverName),
    `<div class="name-deck">
      ${key('select', avatar + '<b dir="auto" aria-live="polite" aria-atomic="true"></b><small></small><span></span>', 'name-preview')}
      <div class="name-keys">
        ${[...layouts[0]].map((letter, i) => key(i, letter, 'keycap', i ? '' : 'data-primary')).join('')}
        ${command('erase', tr(words.erase), 'square')}
        ${command('shift', '', 'triangle')}
        ${command('layout', '', 'next')}
        ${command('space', tr(words.spaceKey), 'prev')}
        ${command('save', tr(words.confirm), 'menu')}
      </div>
    </div>`
  )
  const deck = document.querySelector('.name-deck')
  const find = (id) => deck.querySelector('[data-go="rename-' + id + '"]')
  const preview = find('select')
  const letters = deck.querySelectorAll('.name-keys .keycap')
  const upper = () => shift ?? (selected || !name.length || /[ ._-]/.test(name.at(-1)))
  const repaint = () => {
    preview.disabled = !name.length && !undo
    preview.classList.toggle('empty', !name.length)
    const value = name.join('') || tr(words.resultDefaultName)
    preview.setAttribute(
      'aria-label',
      name.length
        ? selected
          ? tr(words.resultEditNameEnd, value)
          : tr(words.resultSelectName, value)
        : undo ? tr(words.resultRestoreName, undo.value) : value
    )
    preview.classList.toggle('selected', selected)
    preview.classList.toggle('full', name.length === limit)
    const output = preview.querySelector('b')
    if (output.textContent !== value) output.textContent = value
    preview.querySelector('small').textContent = name.length + ' / ' + limit
    preview.querySelector('span').textContent = !name.length
      ? undo
        ? tr(words.restoreName)
        : ''
      : selected
        ? tr(words.edit)
        : tr(words.resultSelectAll)
    const next = upper() ? layouts[page] : layouts[page].toLowerCase()
    if (next === keys) return
    keys = next
    for (let i = 0; i < keys.length; i++) letters[i].textContent = keys[i]
    find('shift').lastElementChild.textContent = upper() ? alphabet.toLowerCase() : alphabet
    find('layout').lastElementChild.textContent = page ? words.nameLetters : tr(words.inputAccentPage)
  }
  repaint()

  return (id) => {
    if (id === 'save') return save(name.join(''), edited)
    find(id)?.animate([{ transform: 'translateY(2px) scale(.91)' }, { transform: 'none' }], {
      duration: 145,
    })
    if (id === 'select' && !name.length && undo) {
      name.push(...undo.value)
      edited = undo.edited
      selected = true
    } else if (id === 'select') selected = !selected
    else if (id === 'shift') shift = !upper()
    else if (id === 'layout') page = 1 - page
    else {
      if (id === 'erase') {
        // Square can clear the name while its preview holds focus. Give
        // that button a useful undo action instead of disabling it.
        if (selected || name.length === 1) undo = { value: name.join(''), edited }
        if (selected) name.length = 0
        else name.pop()
      } else {
        const letter = id === 'space' ? ' ' : keys[Number(id)]
        if (!letter || (letter === ' ' && (selected || !name.length || name.at(-1) === ' '))) return
        if (selected) name.length = 0
        if (name.length >= limit) return
        name.push(letter)
        if (page && /\p{L}/u.test(letter)) page = 0
      }
      edited = true
      selected = false
    }
    repaint()
  }
}
