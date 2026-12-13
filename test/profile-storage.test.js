import assert from 'node:assert/strict'
import { test } from 'node:test'
import { profileStorage } from '../public/profile-storage.js'
import { defaultBindings } from '../public/bindings.js'
import { loadPreferences } from '../public/preferences.js'

function browser(raw) {
  let writes = 0
  const localStorage = {
    getItem: () => raw,
    setItem(key, value) { writes++; raw = value },
  }
  function tab() {
    const store = profileStorage({ localStorage })
    const state = store.saved
    const save = store.writer(() => state)
    return { state, save, sync: () => store.syncSony(state.settings) }
  }
  return { tab, localStorage, writes: () => writes }
}

test('edits in independent tabs preserve other seats and unrelated changes on the same seat', () => {
  const initial = { settings: { ...loadPreferences(), bindings: defaultBindings() } }
  const { tab, writes } = browser(JSON.stringify(initial))
  const a = tab(), b = tab()
  a.state.settings.view[1].invertLook = true
  a.state.settings.bindings[0].keys.camera[0] = 'KeyX'
  a.save()
  b.save()
  assert.equal(writes(), 1)
  b.state.settings.cameras[0] = 2
  b.state.settings.view[1].orbitSpeed = 125
  b.save()
  b.state.settings.cameras[0] = 3
  b.save()
  assert.equal(b.state.settings.view[1].invertLook, false)
  assert.equal(a.state.settings.cameras[0], 0)
  a.state.settings.cameras[1] = 1
  a.save()
  const { settings } = tab().state
  assert.deepEqual(settings.cameras, [3, 1])
  assert.equal(settings.view[1].invertLook, true)
  assert.equal(settings.view[1].orbitSpeed, 125)
  assert.equal(settings.bindings[0].keys.camera[0], 'KeyX')
  a.state.settings.cameras[0] = 1
  a.save()
  assert.deepEqual(tab().state.settings.cameras, [1, 1])
})

test('saving a normalized profile drops obsolete options without disturbing either seat', () => {
  const settings = loadPreferences({ musicVolume: 45, cameras: [2, 3], view: [{ cameraMotion: 75 }] })
  const profile = { settings, first: { name: 'Ada' }, second: { name: 'Max' } }
  const old = { ...profile, settings: { ...settings, obsolete: false } }
  const { tab, writes } = browser(JSON.stringify(old))
  const { state, save } = tab()
  state.settings = loadPreferences(state.settings)
  assert.deepEqual(state, profile)
  save()
  save()
  assert.equal(writes(), 1)
  assert.deepEqual(tab().state, profile)
})

test('a stale page cannot revive removed rules, itinerary entries or Sony permissions', () => {
  const { tab } = browser(JSON.stringify({
    settings: { sony: [1, 2], sound: true },
    options: { circuit: 1, playlist: [1, 4, 5], weather: 'off', laps: 2 },
  }))
  const a = tab(), b = tab()
  a.state.settings.sony = []
  a.state.options.playlist = [1, 2]
  delete a.state.options.weather
  a.save()
  b.state.options.laps++
  b.save()
  b.sync()
  assert.deepEqual(b.state.settings.sony, [])
  assert.deepEqual(tab().state.options, { circuit: 1, playlist: [1, 2], laps: 3 })
  delete b.state.options.playlist
  b.save()
  a.state.settings.sound = false
  a.save()
  assert.deepEqual(tab().state, {
    settings: { sony: [], sound: false },
    options: { circuit: 1, laps: 3 },
  })
})

test('malformed records recover and a failed write keeps unsaved edits for retry', () => {
  for (const value of [null, '[', 'null', '5', '[]']) {
    const { tab, localStorage, writes } = browser(value)
    const { save, state } = tab()
    assert.deepEqual(state, {})
    state.named = [true, false]
    const write = localStorage.setItem
    localStorage.setItem = () => { throw Error('full') }
    assert.throws(save, /full/)
    localStorage.setItem = write
    save()
    save()
    assert.equal(writes(), 1)
    assert.deepEqual(tab().state, state)
  }
})

test('synchronizing an opt-in then releasing it wins even when the initial list was empty', () => {
  const { tab } = browser('{"settings":{"sony":[],"visor":true}}')
  const a = tab(), b = tab()
  a.state.settings.sony = [1]
  a.save()
  b.sync()
  b.state.settings.sony = []
  b.save()
  assert.deepEqual(tab().state.settings.sony, [])
  a.state.settings.visor = false
  a.save()
  assert.deepEqual(tab().state.settings, { sony: [], visor: false })
})

test('clearing browser storage does not restore unrelated profile data on the next edit', () => {
  const { tab, localStorage } = browser('{"settings":{"sony":[1],"visor":true},"first":{"name":"Ada"}}')
  const a = tab()
  localStorage.setItem('', null)
  a.state.settings.visor = false
  a.save()
  assert.deepEqual(tab().state, { settings: { visor: false } })
})
