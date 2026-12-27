import * as words from './dictionary.js'
import { labels } from './i18n.js'

const percent = (min, max, step = 5) => ({ min, max, step, default: 100, unit: words.percent })

// Use measured frame times on every WebGL device. A zero floor locks
// the scene to the requested native dimensions within hardware limits.
export const definitions = [
  { label: words.prefsAutomatic, floor: 34, recover: 48 },
  { label: words.prefsQualityResolution, floor: 26, recover: 29 },
  { label: words.prefsNativeResolution, floor: 0 },
]

// Benchmarks and gallery shots keep the requested resolution for the
// entire scene, including the first frames after a new course loads.
export function nativeDefinition() {
  return definitions.findIndex(mode => mode.floor === 0)
}

export const visualOptions = [
  {
    section: 'camera', key: 'fov', label: words.prefsFieldOfView,
    hint: words.prefsFieldOfViewHint,
    ...percent(90, 120),
  },
  {
    section: 'camera', key: 'cameraMotion', label: words.prefsCameraMotion,
    hint: words.prefsCameraMotionHint,
    ...percent(0, 100),
  },
  {
    section: 'camera', key: 'orbitSpeed', label: words.prefsOrbitSpeed,
    hint: words.prefsOrbitSpeedHint,
    ...percent(25, 200),
  },
  {
    section: 'camera', key: 'invertLook', label: words.prefsInvertLook,
    hint: words.prefsInvertLookHint, default: false,
  },
  {
    section: 'hud', key: 'hudScale', label: words.prefsInterfaceSize,
    hint: words.prefsInterfaceSizeHint,
    ...percent(80, 125),
  },
  { section: 'hud', key: 'minimap', label: words.prefsMinimap, default: true },
  { section: 'hud', key: 'mapScale', label: words.prefsMapSize, ...percent(60, 140, 10) },
  {
    section: 'hud', key: 'nameplates', label: words.prefsOpponentNames,
    choices: labels([words.none, words.prefsBadges, words.prefsPlayers, words.all]), default: 3,
  },
  { section: 'hud', key: 'rivalGap', label: words.prefsRivalGap, default: true },
  {
    section: 'hud', key: 'speedometer', label: words.prefsSpeedometer,
    choices: labels([words.prefsSpeedHidden, words.prefsSpeedDigital, words.prefsSpeedDial]), default: 2,
  },
  {
    section: 'hud', key: 'definition', label: words.prefsResolution,
    hint: words.prefsResolutionHint,
    choices: labels(definitions.map(mode => mode.label)), default: 1,
  },
  {
    section: 'hud', key: 'optimizedShading', label: words.prefsTrackShading,
    hint: words.prefsTrackShadingHint, default: false,
  },
  {
    section: 'effects', key: 'speedEffects', label: words.prefsSpeedEffects,
    hint: words.prefsSpeedEffectsHint,
    ...percent(0, 100),
  },
  {
    section: 'effects', key: 'flashes', label: words.prefsFlashes,
    hint: words.prefsFlashesHint,
    default: true,
  },
  {
    section: 'effects', key: 'visor', label: words.prefsVisorSplashes,
    hint: words.prefsVisorSplashesHint,
    default: true,
  },
]

// A renderer can also be opened directly by a course preview or a test.
export const visualDefaults = Object.fromEntries(visualOptions.map(({ key, default: value }) => [key, value]))
