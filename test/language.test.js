import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decimal, labels, language, ordinal, suffix, tr, useLanguage } from '../public/i18n.js'
import * as words from '../public/dictionary.js'
import { languages, readLanguage } from '../public/locale.js'
import { prepareLanguage } from '../public/languages.js'
import { reactionText, roomError } from '../public/rooms.js'
import { createGame, step, idle } from '../public/game.js'
import { items, hz } from '../public/track.js'
import { routes } from '../public/catalog.js'
import { contestTuning } from '../public/contest.js'
import { formatName, formatTip, minimumLaps, raceFields } from '../public/race-rules.js'

function browser(language = 'es-MX') {
  const saved = new Map()
  return {
    document: { documentElement: { dataset: {} } },
    navigator: { languages: [language] },
    localStorage: {
      getItem: key => saved.get(key),
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
  }
}

test('a later choice or leaving the picker wins even if an older request rejects', async () => {
  const window = browser()
  let pending = Promise.withResolvers()
  const locale = await prepareLanguage(window, code => code === 'en' ? pending.promise : undefined)
  assert.equal(locale.active, 'es')
  const older = locale.select('en', true)
  assert.equal(await locale.select('fr', true), true)
  pending.reject(Error('stale'))
  assert.equal(await older, undefined)
  assert.equal(readLanguage(window), 'fr')
  pending = Promise.withResolvers()
  const canceled = locale.select('en', true)
  locale.cancel()
  pending.resolve()
  assert.equal(await canceled, undefined)
  assert.equal(locale.active, 'fr')
  assert.equal(await locale.select('auto', true), true)
  assert.equal(readLanguage(window), 'auto')
  assert.equal(locale.active, 'es')
})

test('a browser language change cannot cancel the language being picked', async () => {
  const window = browser()
  const pending = Promise.withResolvers()
  const locale = await prepareLanguage(window, code => code === 'en' ? pending.promise : undefined)
  const selecting = locale.select('en', true)
  window.navigator.languages = ['fr-CA']
  assert.equal(await locale.select('auto'), undefined)
  assert.equal(locale.active, 'es')
  pending.resolve()
  assert.equal(await selecting, true)
  assert.equal(locale.active, 'en')
  assert.equal(readLanguage(window), 'en')
  assert.equal(await locale.select('auto', true), true)
  assert.equal(locale.active, 'fr')
})

test('automatic selection rechecks the browser after fetching and keeps following after fallback', async () => {
  const window = browser('en-AU')
  const pending = Promise.withResolvers()
  const load = code => {
    if (code === 'en') throw Error('offline')
    if (code === 'es') return pending.promise
  }
  const locale = await prepareLanguage(window, load)
  assert.equal(locale.mode, 'auto')
  assert.equal(locale.active, 'fr')
  assert.equal(locale.wanted, 'en')
  assert.equal(window.document.documentElement.dataset.language, 'auto')
  window.navigator.languages = ['es-419']
  const changing = locale.select('auto')
  window.navigator.languages = ['fr-CA']
  pending.resolve()
  await changing
  assert.equal(locale.active, 'fr')
  await assert.rejects(locale.select('en', true), /offline/)
  assert.equal(locale.mode, 'auto')
  assert.equal(await locale.select('unknown', true), undefined)
  assert.equal(locale.active, 'fr')
  await assert.rejects(prepareLanguage(window, () => { throw Error('offline') }), /offline/)
})

test('switching while storage is blocked still updates the active language', async () => {
  const window = browser()
  Object.defineProperty(window, 'localStorage', { get() { throw Error('blocked') } })
  const locale = await prepareLanguage(window)
  assert.equal(await locale.select('en', true), false)
  assert.equal(locale.active, 'en')
  assert.equal(window.document.documentElement.lang, 'en')
})

test('the controller keyboard keeps one usable key per slot on every page', () => {
  for (const [i, letters] of words.inputAccentKeys.entries()) {
    const extended = words.nameNumberKeys + letters
    assert.equal(extended.length, words.nameLetterKeys.length)
    assert.equal(new Set(extended.toLowerCase()).size, extended.length)
    assert.ok(letters.includes(words.inputAccentPage[i][0]))
  }
})

test('every named message resolves identically from source and from a single packed column', t => {
  globalThis.document = browser().document
  t.after(() => { delete globalThis.document })
  const dynamic = labels([words.quickRace, '', words.back])
  const record = labels({ back: words.backspace })
  const rows = Object.values(words).filter(Array.isArray)
  const values = ['{1} $&', 'García', '3', '4', '5']
  for (const [index, code] of Object.keys(languages).entries()) {
    useLanguage(document, code)
    assert.equal(language(), code)
    assert.deepEqual([...dynamic], [words.quickRace[index], '', words.back[index]])
    assert.equal(record.back, words.backspace[index])
    assert.equal(decimal(1.25, 2), code === 'en' ? '1.25' : '1,25')
    assert.equal(ordinal(1), ['1er', '1st', '1.º'][index])
    assert.equal(suffix(2, true), ['ᵉ', 'ⁿᵈ', '.º'][index])
    const phrases = rows.map(row => tr(row, ...values))
    assert.equal(tr(words.playerTag, '{1} $&'), (code === 'en' ? 'P' : 'J') + '{1} $&')
    useLanguage(document, code, [null, ...rows.map(row => row[index])])
    assert.deepEqual(rows.map((_, i) => tr(i + 1, ...values)), phrases)
  }
  useLanguage(document, 'en')
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st'])
})

test('all three locales see their own item and room messages and simulate the same race', t => {
  globalThis.document = browser().document
  t.after(() => { delete globalThis.document })
  const samples = []
  for (const code of Object.keys(languages)) {
    useLanguage(document, code)
    const world = createGame(912, { circuit: 3, racers: 8 }, [{ name: 'Retour' }])
    for (let i = 0; i < 420; i++) step(world, [idle])
    assert.equal(world.players[0].name, 'Retour')
    for (const code of ['unknown', '__proto__', undefined])
      assert.equal(roomError({ code, error: 'original' }), tr(words.menuServerChanged))
    samples.push({
      messages: [roomError({ code: 'roomFull', error: 'original' }), reactionText(0), items[2]],
      state: JSON.stringify(world.players),
    })
  }
  for (let i = 0; i < 3; i++) assert.equal(new Set(samples.map(x => x.messages[i])).size, 3)
  assert.equal(new Set(samples.map(x => x.state)).size, 1)
})

test('format descriptions and circuit guidance follow a live language switch and the race rules', t => {
  globalThis.document = browser().document
  t.after(() => { delete globalThis.document })
  const formats = raceFields.find(field => field.key === 'format')
  const circuits = routes.filter(route => route.world)
  const params = {
    echo: minimumLaps({ format: 'echo' }),
    potato: contestTuning.potatoTicks / hz,
    elimination: contestTuning.eliminationTicks / hz,
  }
  const samples = Object.keys(languages).map(code => {
    useLanguage(document, code)
    assert.equal(formats.title, tr(words.formatTitle))
    assert.equal(new Set(formats.choices.map(format => formatName({ format }))).size, formats.choices.length)
    const tips = formats.choices.map(format => {
      const tip = formatTip({ format })
      assert.ok(tip && tip.length <= 120, code + ' ' + format)
      assert.doesNotMatch(tip, /[{}]/)
      if (format in params) assert.ok(tip.includes(String(params[format])))
      return tip
    })
    const action = tr(words.driftAction)
    const touch = tr(words.inputTouchDrift)
    const hint = tr(words.menuVaultTip, action)
    const hold = tr(words.hudVaultHold, touch)
    assert.ok(hint.includes(action) && hold.includes(touch))
    tips.push(hint, hold)
    for (const route of circuits) {
      assert.equal(new Set(Object.values(route.passages)).size, 3)
      assert.ok(route.signature.card[0])
      tips.push(route.tip, route.signature.card[1])
    }
    assert.ok(tips.every(Boolean))
    return tips
  })
  for (const [i, tip] of samples[0].entries()) {
    assert.equal(new Set(samples.map(tips => tips[i])).size, samples.length, tip)
  }
})
