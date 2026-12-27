import { glacier } from './branches.js'
import { routes } from './catalog.js'
import * as words from './dictionary.js'
import { language, tr } from './i18n.js'
import { instanceBy } from './instance.js'
import { Warning } from './perils.js'
import { passages } from './route-map.js'

// Before the draw, only describe each course's permanent features.
export const courseHint = circuit => routes[circuit]?.tip ?? ''

const notes = Symbol()
function brief(track, _version, drift, brake) {
  const { circuit, voyages, perils } = track
  // The original circuits each introduce a hazard. Their remixes and
  // interactive worlds have more distinctive mechanics to demonstrate.
  let cue = courseHint(circuit)
  if (circuit === track.id && perils[0]) {
    const hazard = new Warning(perils[0], 0)
    cue = tr(words.weatherHazardDistance, hazard.title, hazard.distance) + ' · ' + hazard.hint
  }
  const { kind } = voyages[0]
  const controls = kind === glacier ? tr(words.briefIce)
    : drift + ' → ' + tr(words.weatherClimbControl) + '\u2003' + brake + ' → ' + tr(words.weatherDiveControl)
  return [cue, passages[kind].label + ' · ' + controls]
}

// Follow the opening flyover, including on long tracks with several
// transformations. The driver can switch input devices during the shot.
export function raceBriefing(w, drift = tr(words.driftAction), brake = tr(words.brake)) {
  return instanceBy(w.track, notes, language() + drift + '\0' + brake, brief, drift, brake)
}
