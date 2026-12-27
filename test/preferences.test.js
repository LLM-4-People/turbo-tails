import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enableSound, loadPreferences } from '../public/preferences.js'
import { sonyFilters } from '../public/sony-output.js'
import { soundEnabled, soundOptions } from '../public/sound-options.js'
import { visualDefaults, visualOptions } from '../public/visual-options.js'

test('local options retain the existing mix, camera slots and controller opt-ins', () => {
  const defaults = loadPreferences()
  const sony = [sonyFilters[0].productId]
  const old = { sound: false, music: false, effects: true, cameras: [2, 1], rumble: 0, sony }
  const saved = loadPreferences(old)
  assert.deepEqual(saved, { ...defaults, ...old })
  saved.view[0].fov = 115
  saved.aids[1].autoGas = true
  assert.deepEqual(saved.view[1], defaults.view[1])
  assert.deepEqual(saved.aids[0], defaults.aids[0])
  assert.deepEqual(loadPreferences(JSON.parse(JSON.stringify(saved))), saved)
})

test('mobile throttle and tilt settings do not change either player’s driving assists', () => {
  const defaults = loadPreferences()
  assert.equal(defaults.touchGas, true)
  assert.equal(defaults.touchTilt, true)
  assert.equal(defaults.touchGain, 100)
  assert.ok(defaults.aids.every(seat => !seat.autoGas))
  const touch = { touchGas: false, touchTilt: false }
  for (const gain of [50, 80, 115, 150]) {
    const saved = { ...defaults, ...touch, touchGain: gain }
    assert.deepEqual(loadPreferences(JSON.parse(JSON.stringify(saved))), saved)
  }
  for (const gain of [45, 108, 155, '50'])
    assert.deepEqual(loadPreferences({ touchGain: gain, touchTilt: 0, touchGas: 1 }), defaults)
})

test('invalid data falls back field by field and cannot inject unknown settings', () => {
  const defaults = loadPreferences()
  const saved = loadPreferences({
    junk: 1, sound: 'false', music: false, rumble: 0.5,
    masterVolume: -5, musicVolume: 1, effectsVolume: 105, menuVolume: 0,
    cameras: [-1, 3, 1], view: [null, { fov: 110, cameraMotion: '50' }],
    sony: ['bad', 1920], aids: [{ steeringAssist: -1, autoUse: true }, 42],
  })
  defaults.music = false
  defaults.menuVolume = 0
  defaults.cameras[1] = 3
  defaults.view[1].fov = 110
  defaults.aids[0].autoUse = true
  assert.deepEqual(saved, defaults)
  for (const malformed of ['bad', null, false, []])
    assert.deepEqual(loadPreferences(malformed), loadPreferences())
})

test('course-specific shading is opt-in and leaves the selected resolution alone', () => {
  assert.equal(visualDefaults.optimizedShading, false)
  for (const value of [undefined, null, 1, 'true', {}, false, true]) {
    const saved = loadPreferences({ definition: 2, optimizedShading: value })
    assert.equal(saved.optimizedShading, value === true)
    assert.equal(saved.definition, 2)
    assert.deepEqual(loadPreferences(JSON.parse(JSON.stringify(saved))), saved)
  }
})

test('every audio and display slider accepts the complete declared range', () => {
  for (const option of [...soundOptions, ...visualOptions]) {
    if (!option.step) continue
    const { min, max, step, key } = option
    for (let n = min; n <= max; n += step) {
      const value = { [key]: n }
      if (option.section === 'camera')
        assert.equal(loadPreferences({ view: [value] }).view[0][key], n, key)
      else assert.equal(loadPreferences(value)[key], n, key)
    }
  }
})

test('explicit unmute recovers a zero master and preserves manually lowered volumes', () => {
  const saved = loadPreferences({ masterVolume: 0, musicVolume: 45 })
  assert.equal(soundEnabled(saved), false)
  enableSound(saved, true)
  assert.equal(soundEnabled(saved), true)
  assert.equal(saved.musicVolume, 45)
  saved.masterVolume = 60
  enableSound(saved, false)
  enableSound(saved, true)
  assert.equal(saved.masterVolume, 60)
})

test('each camera, the shared effects and automatic replay restore independently', () => {
  const saved = loadPreferences({
    view: [{ cameraMotion: 0 }, { cameraMotion: 70 }],
    speedEffects: 35, flashes: false, visor: true,
  })
  assert.deepEqual(saved.view.map(({ cameraMotion }) => cameraMotion), [0, 70])
  assert.equal(saved.speedEffects, 35)
  assert.equal(saved.flashes, false)
  assert.equal(saved.visor, true)
  assert.equal(saved.autoReplay, true)
  assert.deepEqual(loadPreferences({ ...saved, autoReplay: false }), { ...saved, autoReplay: false })
})
