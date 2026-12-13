import * as words from './dictionary.js'

const volume = (bus, label, hint) => ({
  key: bus + 'Volume',
  bus,
  label,
  hint,
  default: 100,
  min: 0,
  max: 100,
  step: 5,
  unit: words.percent,
})

export const soundOptions = [
  { key: 'sound', label: words.prefsGameSound, default: true },
  volume('master', words.prefsMasterVolume, words.prefsMasterVolumeHint),
  { key: 'music', label: words.prefsMusic, default: true },
  volume('music', words.prefsMusicVolume, words.prefsMusicVolumeHint),
  { key: 'effects', label: words.prefsSoundEffects, hint: words.prefsSoundEffectsHint, default: true },
  volume('engine', words.prefsEngines, words.prefsEnginesHint),
  volume('ambience', words.prefsAmbience, words.prefsAmbienceHint),
  volume('effects', words.prefsRaceSounds, words.prefsRaceSoundsHint),
  volume('item', words.itemSounds, words.prefsItemsHint),
  volume('menu', words.prefsMenus, words.prefsMenusHint),
]

export const soundEnabled = (settings) => settings.sound && settings.masterVolume !== 0

// Read the same defaults for older saved games and for standalone replays.
// The music switch controls the arrangement clock independently of the fader.
const sliders = soundOptions.filter(({ bus }) => bus)
export function mixLevels(settings) {
  const levels = {}
  for (const { key, bus, default: initial, max } of sliders) {
    const enabled = bus === 'master' ? settings.sound : bus === 'music' || settings.effects
    levels[bus] = enabled ? (settings[key] ?? initial) / max : 0
  }
  return levels
}
