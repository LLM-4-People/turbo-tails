import * as words from './dictionary.js'
import { labels } from './i18n.js'

export const aidOptions = [
  {
    key: 'autoGas',
    label: words.prefsAutoAccelerate,
    hint: words.prefsAutoAccelerateHint,
    default: false,
  },
  {
    key: 'steeringAssist',
    label: words.prefsSteeringAssist,
    hint: words.prefsSteeringAssistHint,
    choices: labels([words.noneFeminine, words.prefsTrackEdges, words.prefsTurnsAndEdges]),
    default: 0,
  },
  {
    key: 'autoDrift',
    label: words.prefsAutoDrift,
    hint: words.prefsAutoDriftHint,
    default: false,
  },
  {
    key: 'autoUse',
    label: words.prefsAutoUseItems,
    hint: words.prefsAutoUseItemsHint,
    default: false,
  },
]
