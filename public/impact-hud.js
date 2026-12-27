import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { fillSymbol } from './route-map.js'

const titles = {
  giant: words.mutationGiant,
  tiny: words.mutationTiny,
  magnetic: words.mutationMagnetic,
  amphibious: words.mutationAmphibious,
  weightless: words.mutationWeightless,
}
const symbols = {
  giant: 'M1-11H11V-1L7-4L3 0L0-3L4-7ZM-1 11H-11V1L-7 4L-3 0L0 3L-4 7Z',
  tiny: 'M1-1V-10L4-7L9-12L12-9L7-4L10-1ZM-1 1V10L-4 7L-9 12L-12 9L-7 4L-10 1Z',
  magnetic: 'M-10-3H-4V2A4 4 0 0 0 4 2V-3H10V2A10 10 0 0 1-10 2ZM-10-10H-4V-5H-10ZM4-10H10V-5H4Z',
  amphibious: 'M0-12Q16 5 3 11Q-10 14-8 1Q-7-3 0-12ZM-5 1Q-7 7 0 8V5Q-3 5-3 1Z',
  weightless: 'M-10 12L-12 10L5-6L-8 3Q-9-12 12-12Q12 5 4 5L4 2L0 7H-5Z',
  wrench: 'M3-10Q6-12 8-11L4-7L7-4L11-8Q13 0 4 1L-6 11Q-11 12-11 6L-1-4Q-2-8 3-10Z',
}

function token(c, x, kind, color, sec, { ink, label, oval }) {
  c.save()
  c.translate(x, 0)
  oval(c, ink, 0, 0, 23)
  oval(c, color, 0, 0, 21)
  oval(c, ink, 0, 0, 18)
  fillSymbol(c, symbols[kind], color)
  if (sec) {
    oval(c, color, 11, 16, 10)
    label(c, sec, 11, 16, 16, ink, 'center', 0, false)
  }
  c.restore()
}

// Persistent tokens live between the gauge and minimap. A stunt,
// collision or route warning can borrow the text lane at any moment.
export function impactTokens(c, form, part, bottom, pens) {
  c.save()
  c.translate(0, bottom - 32)
  if (form) token(c, 0, form.kind, form.warning ? pens.yellow : pens.ice, form.seconds, pens)
  if (part) token(c, form ? -49 : 0, 'wrench', '#ff9573', 0, pens)
  c.restore()
}

export function mutationNotice(c, form, y, span, { yellow, label, plate }) {
  const title = tr(titles[form.kind])
  const text = tr(words.hudEventCountdown, title, form.seconds)
  const width = Math.min(span ?? 258, 258) - 10
  plate(c, -width / 2 - 5, y - 21, width, 42, yellow)
  label(c, text, 0, y, 23, yellow, 'center', 0, false, width - 20)
}

export function repairNotice(c, part, y, span, { label }) {
  const text = part === 'panel' ? tr(words.loosePanelRepair) : tr(words.bentWheelRepair)
  if (span && span < 328) {
    const [issue, fix] = text.split(' · ')
    label(c, issue, 0, y - 11, 21, '#ffb093', 'center', 5, false, span)
    if (fix) label(c, fix, 0, y + 12, 19, 'white', 'center', 5, false, span)
  } else label(c, text, 0, y, 20, 'white', 'center', 5, false, span)
}
