import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectLanguage, languages, readLanguage, writeLanguage } from '../public/locale.js'

const system = locale => ({ DateTimeFormat: () => ({ resolvedOptions: () => ({ locale }) }) })

test('browser order selects the first supported primary language across regions and scripts', () => {
  assert.deepEqual(languages, { en: 'English', fr: 'Français', es: 'Español' })
  const nav = { languages: ['de-DE', 'ES-419', 'fr-CA'], language: 'en-GB' }
  assert.equal(detectLanguage(nav), 'es')
  nav.languages = ['fr-Latn-CA', 'es-MX']
  assert.equal(detectLanguage(nav), 'fr')
  nav.languages = ['EN-us', 'es']
  assert.equal(detectLanguage(nav), 'en')
})

test('invalid entries are skipped and the single browser language is the next choice', () => {
  const invalid = [null, 0, {}, ['es'], '', 'es-', 'fr_CA', 'en-abc', 'fr-FR-FR']
  assert.equal(detectLanguage({ languages: [...invalid, 'es-MX'] }), 'es')
  for (const languages of [undefined, [], 'es', invalid, ['zh-Hant', 'it']])
    assert.equal(detectLanguage({ languages, language: 'fr-CA' }), 'fr')
})

test('only missing or unusable browser preferences defer to the system locale', () => {
  const spanish = system('es-ES')
  assert.equal(detectLanguage(undefined, spanish), 'es')
  assert.equal(detectLanguage({ languages: [null], language: 'fr-' }, spanish), 'es')
  assert.equal(detectLanguage({ languages: ['pt-BR'] }, spanish), 'en')
  assert.equal(detectLanguage({ language: 'de' }, spanish), 'en')
  for (const intl of [system('de'), system('es-'), null, { DateTimeFormat() { throw Error() } }])
    assert.equal(detectLanguage({}, intl), 'en')
})

test('manual choices own one key and automatic selection removes it', () => {
  const key = 'turbo-tails-language'
  const store = new Map([['turbo-tails-settings', 'profile']])
  const window = { localStorage: {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k),
  } }
  assert.equal(readLanguage(window), 'auto')
  for (const mode of Object.keys(languages)) {
    assert.equal(writeLanguage(window, mode), true)
    assert.equal(store.get(key), mode)
    assert.equal(readLanguage(window), mode)
  }
  for (const invalid of [undefined, null, ['fr'], 'fr-CA', 'ES', 'de', 'constructor', '__proto__']) {
    assert.equal(writeLanguage(window, invalid), false)
    assert.equal(store.get(key), 'es')
  }
  assert.equal(writeLanguage(window, 'auto'), true)
  assert.deepEqual([...store], [['turbo-tails-settings', 'profile']])
  for (const value of ['FR', 'en-GB', 'constructor', '__proto__', 'auto', '']) {
    store.set(key, value)
    assert.equal(readLanguage(window), 'auto')
  }
})

test('denied storage defaults to automatic and reports failed writes', () => {
  const deny = () => { throw Error('blocked') }
  for (const window of [
    { get localStorage() { return deny() } },
    { localStorage: { getItem: deny, setItem: deny, removeItem: deny } },
  ]) {
    assert.equal(readLanguage(window), 'auto')
    assert.equal(writeLanguage(window, 'fr'), false)
    assert.equal(writeLanguage(window, 'auto'), false)
  }
})
