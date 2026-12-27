import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decimal, labels, language, ordinal, suffix, tr, useLanguage } from '../public/i18n.js'
import * as words from '../public/dictionary.js'
import { languages, readLanguage } from '../public/locale.js'
import { prepareLanguage } from '../public/languages.js'
import { itemTip } from '../public/bonus.js'
import { touchKeys } from '../public/controls.js'
import { createMobile } from '../public/mobile.js'
import { reactions, roomErrors } from '../public/paddock.js'
import { reactionText, roomError } from '../public/rooms.js'
import { createGame, step, idle } from '../public/game.js'
import { items, hz, traits } from '../public/track.js'
import { biomes, circuits, routes } from '../public/catalog.js'
import { circuitNames, lineup } from '../public/playlist.js'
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
    // A server keeps its original French message for older tabs. Current
    // browsers must show the reload prompt in the driver's own language.
    assert.equal(roomError({ code: 'version', error: words.roomVersionMismatch[0] }), tr(words.roomVersionMismatch))
    for (const code of ['unknown', '__proto__', undefined])
      assert.equal(roomError({ code, error: 'original' }), tr(words.menuServerChanged))
    samples.push({
      messages: [
        ...Object.keys(roomErrors).map(code => roomError({ code, error: 'original' })),
        ...reactions.map((_, i) => reactionText(i)),
        ...traits.skin, ...traits.car, ...items.slice(1).map((_, i) => itemTip(i + 1)),
        items[2], touchKeys.drift, touchKeys.brake, touchKeys.use,
      ],
      state: JSON.stringify(world.players),
    })
  }
  for (const [i, message] of samples[0].messages.entries()) {
    assert.ok(samples.every(x => x.messages[i]))
    assert.equal(new Set(samples.map(x => x.messages[i])).size, samples.length, message)
  }
  assert.equal(new Set(samples.map(x => x.state)).size, 1)
})

test('live touch controls relabel a held item, tilt permission and auto-gas without a state change', t => {
  const window = browser()
  globalThis.document = window.document
  t.after(() => { delete globalThis.document })
  const nodes = new Map()
  function find(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      querySelector: find, dataset: {}, classList: { add() {}, toggle() {} },
      setAttribute(key, value) { this[key] = value },
    })
    return nodes.get(selector)
  }
  Object.assign(document, { hasFocus: () => true, querySelector: find })
  window.isSecureContext = true
  window.DeviceMotionEvent = { requestPermission() { assert.fail('Translation must not request permission') } }
  const session = {
    world: {}, controls: { touchDriving: true }, settings: { touchTilt: true, touchGas: true, touchMode: 1 },
  }
  const mobile = createMobile(window, session, (_, label) => label, () => '')
  const driver = { item: 2 }
  const use = find('[data-action="use"]')
  const gas = find('[data-action="gas"]')
  for (const code of Object.keys(languages)) {
    useLanguage(document, code)
    mobile.translate()
    mobile.show(true)
    mobile.bonus(driver)
    assert.ok(mobile.guide().includes(tr(words.touchEnable)))
    assert.equal(find('[data-go=tilt]')['aria-label'], tr(words.touchEnable))
    assert.equal(gas['aria-label'], tr(words.touchAutoGas))
    assert.equal(gas.dataset.auto, tr(words.prefsAutomatic))
    assert.equal(use.title, tr(words.gameShieldTip))
    assert.equal(use['aria-label'], tr(words.gameUseItem, tr(words.shield)))
  }
})

test('course names follow the active pack in the picker, cup, race and preview text', t => {
  globalThis.document = browser().document
  t.after(() => { delete globalThis.document })
  const codes = Object.keys(languages)
  for (const { title } of routes) {
    assert.ok(Array.isArray(title))
    assert.equal(new Set(title).size, codes.length, title[0])
  }
  const all = [...routes.keys(), -1]
  for (const [index, code] of codes.entries()) {
    useLanguage(document, code)
    const titles = routes.map(route => route.title[index])
    assert.equal(new Set(titles).size, routes.length)
    assert.deepEqual([...circuits], titles)
    assert.deepEqual([...biomes], titles.slice(0, biomes.length))
    assert.deepEqual(routes.map(route => route.name), titles)
    assert.deepEqual([...circuitNames], [...titles, words.random[index]])
    const cup = lineup(all)
    for (const title of circuitNames) assert.ok(cup.includes('</b>' + title + '</li>'), title)
    assert.ok(tr(words.homeSocialImageAlt).includes(titles[0]))
  }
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
