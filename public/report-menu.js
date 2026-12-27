import { circuits } from './track.js'
import { frameTimeLabel, reportHistory, reportSchema } from './race-report.js'
import { formatName } from './race-rules.js'
import { tr } from './i18n.js'
import * as words from './dictionary.js'

const choices = [
  ['off', words.reportsOff],
  ['local', words.reportsLocal],
  ['share', words.reportsShare],
]

function latest(report) {
  if (!report) return '<p class="report-empty">' + tr(words.reportsEmpty) + '</p>'
  const format = report.format ? ' · ' + formatName(report) : ''
  const stat = (name, value) => `<div><dt>${tr(name)}</dt><dd>${value}</dd></div>`
  return `<section class="report-latest map${report.circuit}">
    <div class="report-landmark">
      <h3><small>${tr(words.reportsLatest)}${format}</small>${circuits[report.circuit]}</h3>
      <b>${tr(words.percent, report.progress)}</b>
    </div>
    <progress value="${report.progress}" max="${reportSchema.progress}" aria-label="${tr(words.lessonProgress)}"></progress>
    <dl>${stat(words.reportsPickups, report.pickups)}${stat(words.reportsRescues, report.rescues)}
      ${stat(words.reportsStalls, report.stalls)}
      ${stat(words.reportsFrame, report.frames ? tr(words.menuGapMilliseconds, frameTimeLabel(report.frameMs95)) : '—')}</dl>
  </section>`
}

export function reportMenu({ modal, dialog, button, notice, journal }) {
  let pending
  const document = modal.ownerDocument

  // Storage changes can affect both the choice and the latest result.
  // A late upload result should only update the existing live region.
  journal.changed = part => {
    if (!modal.open || modal.dataset.screen !== 'reports' || pending) return
    if (part === 'status') {
      modal.querySelector('.report-status').textContent = feedback(journal.mode)
      return
    }
    const go = document.activeElement?.dataset.go
    open(go?.startsWith('reports-') ? go.slice('reports-'.length) : go === 'back' ? go : undefined)
  }

  function feedback(mode) {
    const messages = []
    if (journal.storageWarning) messages.push(tr(words.reportsStorageWarning))
    if (mode === 2) {
      if (journal.status === 'sending') messages.push(tr(words.reportsSending))
      if (journal.status === 'sent') messages.push(tr(words.reportsSent))
      if (journal.status === 'failed') messages.push(tr(words.reportsSendError))
    }
    return messages.join(' ')
  }

  function show(html) {
    dialog('reports', tr(words.reportsTitle), html)
    if (!document.body.dataset.device) modal.querySelector('[data-primary]').focus()
  }

  function open(focus) {
    pending = undefined
    const { mode, shared, records } = journal
    const disabled = records.length ? '' : 'disabled'
    if (!focus || disabled && (focus === 'clear' || focus === 'download')) focus = choices[mode][0]
    const primary = key => focus === key ? ' data-primary' : ''
    const option = ([key, label], index) => {
      if (!shared && key === 'share') return ''
      const checked = mode === index
      return button('reports-' + key, tr(label), checked ? 'check' : '', checked ? 'soft on' : 'soft',
        `aria-pressed="${checked}"${primary(key)}`)
    }
    const hint = journal.tabOnly ? tr(words.reportsTemporaryHint)
      : mode === 0 ? tr(words.reportsOffHint)
      : mode === 1 ? tr(words.reportsLocalHint, reportHistory) : tr(words.reportsShareHint, reportHistory)
    show(`<div class="report-modes" role="group" aria-labelledby="heading" aria-describedby="report-help">${choices.map(option).join('')}</div>
      <p class="report-hint" id="report-help">${hint}</p>
      <p class="report-privacy">${tr(words.reportsPrivacy)}</p>
      <div class="report-count">${tr(words.reportsStored, records.length, reportHistory)}</div>
      ${latest(records.at(-1)?.turboTails)}
      <p class="report-status" role="status" aria-atomic="true">${feedback(mode)}</p>
      <footer>${button('reports-download', tr(words.reportsDownload), '', 'soft', disabled + primary('download'))}
        ${button('reports-clear', tr(words.reportsClear), '', 'soft', disabled + primary('clear'))}
        ${button('back', tr(words.done), 'check', 'action', primary('back'))}</footer>`)
  }

  function ask(key) {
    pending = key
    const share = key === 'share'
    const question = share ? tr(words.reportsOptIn) : tr(words.reportsConfirmClear)
    const detail = [
      share && tr(words.reportsShareHint, reportHistory),
      journal.shared && tr(words.reportsSentCopies),
    ].filter(Boolean).join(' ')
    show(`<div id="report-prompt"><h3>${question}</h3>
      ${detail ? '<p class="report-hint">' + detail + '</p>' : ''}
      ${share ? '<p class="report-privacy">' + tr(words.reportsPrivacy) + '</p>' : ''}</div>
      <footer>${button('reports-cancel', tr(words.cancel), 'x', 'soft', 'data-primary aria-describedby="report-prompt"')}
        ${button('reports-confirm', share ? tr(words.reportsShare) : tr(words.reportsClear), 'check', 'action',
          'aria-describedby="report-prompt"')}</footer>`)
  }

  function cancel() {
    if (!pending) return false
    open(pending)
    return true
  }

  function press(key) {
    if (key === 'cancel') return cancel()
    if (pending) {
      if (key !== 'confirm') return
      if (pending === 'clear') {
        const cleared = journal.clear()
        open()
        if (!cleared) notice(tr(words.reportsClearError))
        return
      }
      key = pending
    } else if (key === 'download') {
      if (!journal.download()) notice(tr(words.reportsDownloadError))
      return
    } else if (key === 'clear') {
      if (journal.records.length) ask(key)
      return
    } else if (key === 'share') {
      if (journal.shared && journal.mode !== 2) ask(key)
      return
    }
    const mode = choices.findIndex(([name]) => name === key)
    if (mode < 0) return
    const saved = journal.setMode(mode)
    open()
    if (!saved) notice(tr(words.menuSavingUnavailable))
  }

  return { open, press, cancel }
}
