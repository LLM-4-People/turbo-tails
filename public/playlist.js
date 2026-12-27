import { circuits, fromSeed, mod, newSeed, traits } from './track.js'
import { circuitDifficulty, circuitLength, circuitRadius, turnStyle } from './catalog.js'
import { cupLimit, pointsFor, playlist } from './cup.js'
import { shuffle } from './math.js'
import { hasRaceRules } from './race-editor.js'
import { formatName } from './race-rules.js'
import { landmarkCanvas } from './map-preview.js'
import * as words from './dictionary.js'
import { decimal, tr } from './i18n.js'

export const circuitNames = Object.defineProperty([...circuits], circuits.length, {
  enumerable: true,
  get() { return tr(words.random) },
})
export const mapClass = id => id < 0 || id >= circuits.length ? 'map-random' : 'map' + id
const number = (i) => String(i + 1).padStart(2, '0')
const courseName = (id) => circuitNames.at(id)

// Whole metres convert exactly to at most three decimal places.
export function courseDistance(metres) {
  const places = metres % 10 ? 3 : metres % 100 ? 2 : metres % 1000 ? 1 : 0
  return tr(words.kilometers, decimal(metres / 1000, places))
}
export function courseFacts(id, laps) {
  const metres = circuitLength(id)
  if (!metres) return
  const lap = tr(words.mapLapDistance, courseDistance(metres))
  const total = courseDistance(metres * laps)
  const grade = tr(words.mapDifficulty, circuitDifficulty(id))
  const turns = turnStyle(id)
  const radius = tr(words.mapReferenceRadius, circuitRadius(id))
  return {
    lap,
    total,
    grade,
    turns,
    distances: tr(words.mapLapAndTotal, lap, total),
    profile: `<strong>${grade}</strong> · <span>${turns}</span> <span>· ${radius}</span>`,
  }
}

export function pointsTable(size, format) {
  const points = pointsFor(size, format)
  return `<table class="cup-points" aria-label="${tr(words.mapPointsByPosition)}">
    <tr><th scope="row">${tr(words.mapPosition)}</th>${points.map((_, i) => `<th scope="col">${i + 1}</th>`).join('')}</tr>
    <tr><th scope="row">${tr(words.mapPointsShort)}</th>${points.map((n) => `<td>${n}</td>`).join('')}</tr>
  </table>`
}

export function lineup(courses, stage = 0) {
  if (!courses?.length) return ''
  const stops = courses.map((id, i) => {
    const state = i === stage ? ' aria-current="step"' : i < stage ? ' class="past"' : ''
    return `<li${state}><b>${number(i)}</b>${courseName(id)}</li>`
  })
  return `<ol class="itinerary" aria-label="${tr(words.mapCupSchedule)}">${stops.join('')}</ol>`
}

export function courseTools(options, chart, button) {
  const count = options.playlist?.length
  const label = count ? tr(words.mapCupSize, count) : tr(words.cup)
  const custom = hasRaceRules(options)
  const title = tr(words.formatTitle)
  const format = formatName(options)
  const tool = (name, label, symbol, active, hint) => button(
    name, label, symbol, 'soft' + (active ? ' on' : ''), `aria-haspopup="dialog" aria-label="${hint}"`
  )
  return `<div class="group course-tools">${chart(options.circuit)}
    <div class="course-actions">
    ${tool('playlist', label, 'trophy', count, count ? label : tr(words.mapCreateCup))}
    ${tool('rules', tr(words.rules), 'gear-six', custom, custom ? tr(words.customRules) : tr(words.raceRules))}
    ${tool('format', `<span>${title}</span><strong>${format}</strong>`, '', options.format, title + ' · ' + format)}
    </div></div>`
}

// Browse and reorder a draft. Only the two explicit exit actions change setup.
export function cupEditor(options, chart, { modal, dialog, button, action, highlight, leave }, pad) {
  const courses = playlist(options.playlist) ?? [options.circuit]
  const step = (id, by) => mod(id + 1 + by, circuitNames.length) - 1
  let candidate = step(courses.at(-1), 1)
  let editing = -1
  const arrow = (key, dir, label) =>
    button('playlist-' + key, '', 'caret-' + dir, 'round', `aria-label="${label}"`)
  dialog(
    'playlist',
    tr(words.mapMyCup),
    `<div class="cup-builder">
      <section class="proposal">
        <div class="proposal-view" aria-live="polite"></div>
        <div class="proposal-actions" data-nav>
          ${arrow('prev', 'left', tr(words.mapPreviousTrack))}
          ${button('playlist-add', '<span></span>', 'plus', 'soft', 'data-primary')}
          ${arrow('next', 'right', tr(words.mapNextTrack))}
        </div>
      </section>
      <section class="program">
        <div class="program-head" data-nav>
          <h3>${tr(words.mapRaces)} <span aria-live="polite"></span></h3>
          ${button('playlist-shuffle', '<span></span>', 'arrow-clockwise', 'soft')}
        </div>
        <ol class="stops"></ol>
        ${pointsTable(options.racers, options.format)}
        <div class="program-actions" data-nav>
          ${button('playlist-single', tr(words.mapSingleRace), 'flag-checkered')}
          ${action('playlist-save', tr(words.confirm), 'check')}
        </div>
      </section>
    </div>`,
    true
  )

  const document = modal.ownerDocument
  const builder = modal.querySelector('.cup-builder')
  const find = (key) => builder.querySelector(`[data-go="playlist-${key}"]`)
  const stops = builder.querySelector('.stops')
  const view = builder.querySelector('.proposal-view')
  const add = find('add')
  const full = () => courses.length >= cupLimit
  const primary = () => (add.disabled ? find('save') : add)
  const control = (key, symbol, label, i, disabled) =>
    button(
      `playlist-${key}-${i}`,
      '',
      symbol,
      'adjust ' + key,
      `aria-label="${label} · ${i + 1} · ${courseName(courses[i])}" ${disabled ? 'disabled' : ''}`
    )

  let lastPreview
  function preview() {
    add.disabled = full() && editing < 0
    add.querySelector('span').textContent =
      editing >= 0 ? tr(words.mapReplace) : full() ? tr(words.mapCupFull) : tr(words.add)
    const state = candidate + '/' + editing
    if (lastPreview === state) return
    lastPreview = state
    const index = mod(candidate, circuitNames.length)
    const facts = courseFacts(candidate, options.laps)
    const landmark = landmarkCanvas(candidate)
    const map = chart(candidate)
    view.innerHTML = `<div class="gallery-view"><div class="cyclorama ${mapClass(candidate)}"></div></div>
      ${landmark ? `<div class="proposal-map">${landmark}${map}</div>` : map}
      <span>${editing < 0 ? tr(words.tracks) : tr(words.mapReplaceRace, editing + 1)} · ${number(index)} / ${number(circuitNames.length - 1)}</span>
      <strong>${courseName(candidate)}</strong>
      ${facts ? `<small class="course-grade">${facts.profile}<br>${facts.distances}</small>` : ''}
      <p>${traits.circuit[index]}</p>`
  }

  function list() {
    builder.querySelector('h3 span').textContent =
      courses.length === 1 ? tr(words.mapCupSizeRange, cupLimit) : courses.length + ' / ' + cupLimit
    find('shuffle').querySelector('span').textContent =
      courses.length === 1 ? tr(words.mapQuickCup) : tr(words.mapShuffle)
    find('save').disabled = courses.length < 2
    const top = stops.scrollTop
    stops.innerHTML = courses
      .map(
        (id, i) =>
          `<li data-nav class="${mapClass(id)}">
        ${button(
          `playlist-edit-${i}`,
          `<b>${number(i)}</b><span>${courseName(id)}</span>`,
          '',
          'stop-name',
          `aria-label="${tr(words.edit)} · ${i + 1} · ${courseName(id)}" aria-pressed="${i === editing}"`
        )}
        ${control('up', 'caret-left', tr(words.mapMoveUp), i, !i)}
        ${control('down', 'caret-right', tr(words.mapMoveDown), i, i === courses.length - 1)}
        ${control('remove', 'x', tr(words.remove), i, courses.length === 1)}
      </li>`
      )
      .join('')
    stops.scrollTop = top
  }

  function press(key, index, focus) {
    const i = Number(index)
    let target
    const added = editing >= 0 ? editing : courses.length
    if (key === 'single') return leave([courses[0]])
    if (key === 'save') return leave(courses)
    if (key === 'prev' || key === 'next') {
      candidate = step(candidate, key === 'next' ? 1 : -1)
      preview()
      if (focus) highlight(primary())
      return
    }
    if (key === 'edit') {
      editing = editing === i ? -1 : i
      candidate = courses[i]
    } else {
      if (key === 'add') {
        if (editing >= 0) courses[editing] = candidate
        else if (!full()) courses.push(candidate)
        candidate = step(candidate, 1)
      } else if (key === 'shuffle') {
        const random = fromSeed(newSeed())
        if (courses.length === 1) {
          const pool = [...circuits.keys()].filter((id) => id !== courses[0])
          courses.push(...shuffle(pool, random).slice(0, 3))
        } else {
          const old = courses.slice()
          shuffle(courses, random)
          if (courses.every((id, j) => id === old[j])) courses.push(courses.shift())
        }
        candidate = circuits.findIndex((_, id) => !courses.includes(id))
        target = 'shuffle'
      } else if (key === 'remove') {
        courses.splice(i, 1)
        if (courses.length > 1) target = 'remove-' + Math.min(i, courses.length - 1)
      } else if (key === 'up' || key === 'down') {
        const dest = i + (key === 'up' ? -1 : 1)
        ;[courses[i], courses[dest]] = [courses[dest], courses[i]]
        target = key + '-' + dest
      }
      editing = -1
    }
    list()
    if (key === 'add') stops.children[added].scrollIntoView({ block: 'nearest' })
    if (key === 'shuffle') stops.scrollTop = 0
    preview()
    if (focus) {
      const next = target && find(target)
      highlight(next?.disabled ? next.closest('li').querySelector('.stop-name') : next || primary())
    }
  }

  // Arrow keys and controller share the same rows. Left/right on the preview
  // cycles circuits, so adding several only takes one confirm press per stage.
  function navigate(direction) {
    const rows = [...builder.querySelectorAll('[data-nav]')]
    const active = builder.contains(document.activeElement) ? document.activeElement : primary()
    if (direction === 'ok') return active.click()
    const row = active.closest('[data-nav]')
    const delta = direction === 'up' || direction === 'left' ? -1 : 1
    if (direction === 'left' || direction === 'right') {
      if (row === rows[0]) return find(delta < 0 ? 'prev' : 'next').click()
      const keys = [...row.querySelectorAll('button:enabled')]
      return highlight(keys[mod(keys.indexOf(active) + delta, keys.length)])
    }
    const next = rows[mod(rows.indexOf(row) + delta, rows.length)]
    if (next === rows[0]) return highlight(add.disabled ? find('next') : add)
    if (next === rows.at(-1) && !find('save').disabled) return highlight(find('save'))
    const column = [...row.children].indexOf(active)
    const cell = row.matches('li') && next.matches('li') ? next.children[column] : null
    highlight(cell?.matches('button:enabled') ? cell : next.querySelector('button:enabled'))
  }

  preview()
  list()
  if (pad) highlight(primary())
  return { press, navigate }
}
