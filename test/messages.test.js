import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messageIds } from '../scripts/messages.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles } from '../scripts/project-files.js'
import { checkCSS, checkHTML, checkMessages } from '../scripts/visible-text.js'
import * as messages from '../public/dictionary.js'
import { homePage } from '../scripts/preview.js'

test('every game message and title template has a named, complete, reachable translation', () => {
  const root = join(import.meta.dirname, '../public')
  messageIds(messages)
  const used = new Set()
  for (const file of projectFiles(root)) {
    if (!/\.(?:js|html|css)$/.test(file) || file === 'dictionary.js') continue
    try {
      const source = readFileSync(join(root, file), 'utf8')
      if (file.endsWith('.js')) checkMessages(source, messages, used)
      else if (file.endsWith('.css')) checkCSS(source)
      else {
        checkHTML(source)
        for (const [, key] of source.matchAll(/\{\{(\w+)\}\}/g)) used.add(key)
        assert.doesNotMatch(homePage(source), /\{\{|\}\}/)
      }
    } catch (cause) {
      throw Error(file + ': ' + cause.message, { cause })
    }
  }
  assert.deepEqual(used, new Set(Object.keys(messages)))
})

const dictionary = {
  back: ['Retour', 'Back', 'Volver'],
  lapNumber: ['Tour {0}', 'Lap {0}', 'Vuelta {0}'],
  progress: ['{0} sur {1} · {0}', '{1} total, {0} so far · {0}', '{0} de {1} · {0}'],
}

test('IDs follow export order and distinguish meanings even when the French is identical', () => {
  const words = { ...dictionary, returnTrip: ['Retour', 'Return trip', 'Regreso'] }
  assert.deepEqual([...messageIds(words)], Object.keys(words).map((key, i) => [key, i + 1]))
  assert.throws(() => messageIds({ ...words, alias: [...words.back] }), /alias duplicates back/)
})

test('shared names keep a single spelling outside the per-language downloads', () => {
  const mixed = { nameGame: 'A & B', ...dictionary }
  assert.deepEqual(messageIds(mixed), messageIds(dictionary))
  const used = new Set()
  checkMessages('const title = words.nameGame', mixed, used)
  assert.deepEqual([...used], ['nameGame'])
  assert.throws(() => checkMessages('tr(words.nameGame)', mixed, used), /directly/)
  for (const literal of ["'A & B'", '`A & B`'])
    assert.throws(() => checkMessages('const models = [' + literal + ']', mixed, used), /use words\.nameGame/)
  for (const nameGame of [' ', null, ['A', 'B'], 'Again {0}'])
    assert.throws(() => messageIds({ ...dictionary, nameGame }), /nameGame/)
  assert.throws(() => messageIds({ ...mixed, nameOther: mixed.nameGame }), /repeated/)
})

test('named messages require three nonblank strings and matching placeholder occurrences', () => {
  const row = dictionary.lapNumber
  for (const value of [null, [], {}, [row]]) assert.throws(() => messageIds(value), /dictionary/)
  for (const name of ['Upper', 'two-words', '1st', 'a_b']) assert.throws(() => messageIds({ [name]: row }), /name/)
  for (const bad of [null, row.slice(0, 2), [...row, 'extra'], new Array(3)])
    assert.throws(() => messageIds({ lap: bad }), /lap/)
  for (const bad of [null, 0, '', '\u00a0'])
    assert.throws(() => messageIds({ lap: [row[0], bad, row[2]] }), /lap EN.*nonempty/)
  for (const bad of ['{0} {0}', 'Vuelta', '{1} de {0}', '{01}', '{0} {2}', '{-1}', '{name}', '{{0}}', '{0', '0}'])
    assert.throws(() => messageIds({ lap: [row[0], row[1], bad] }), /lap ES.*placeholder/)
  assert.throws(() => messageIds({ lap: ['{1}', '{1}', '{1}'] }), /lap FR.*placeholder/)
})

test('direct calls and deferred keys count once, including markup and delayed getters', () => {
  const source = [
    "import * as words from './dictionary.js'",
    "import { tr, labels } from './i18n.js'",
    "// words.comment",
    'const fake = "words.string", regex = /words.ignore/',
    'const choices = labels([words.back])',
    'const html = `words.text ${tr(words.progress, n, maximum)}`',
    'const row = { unit: words.lapNumber, get name() { return tr(words.back) } }',
    'const read = title => [tr(title), tr(row.unit, n), tr(tabs.find(x => x.id === key)[1])]',
  ].join('\n')
  const used = new Set(['earlier'])
  checkMessages(source, dictionary, used)
  assert.deepEqual(used, new Set(['earlier', ...Object.keys(dictionary)]))
})

test('foreign helpers, methods and local shadows do not register message references', () => {
  const source = `import * as words from './dictionary.js'
    import { tr } from './i18n.js'
    function run(tr, words) { return tr('local') + words.unknown }
    api.tr('method')
    const label = tr(words.back)`
  const used = new Set()
  checkMessages(source, dictionary, used)
  checkMessages("import { tr, words } from './transport.js'; tr(words[0])", dictionary, used)
  assert.deepEqual([...used], ['back'])
})

test('unknown, dynamic and renamed dictionary access is rejected at its source', () => {
  for (const code of ['words.none', 'words.toString', 'tr(words.none)', 'labels([words.none])'])
    assert.throws(() => checkMessages(code, dictionary, new Set()), /unknown words\./)
  for (const code of ['tr(words[key])', "words['back']", 'words?.back', 'const alias = words', 'const { back } = words'])
    assert.throws(() => checkMessages(code, dictionary, new Set()), /static words\.key/)
  for (const spec of ['{ back }', '* as messages'])
    assert.throws(() => checkMessages("import " + spec + " from './dictionary.js'", dictionary, new Set()), /as words/)
  assert.throws(() => checkMessages("import { tr as t } from './i18n.js'", dictionary, new Set()), /import tr/)
})

test('direct translations enforce arity and invalid calls never register a partial module', () => {
  const used = new Set()
  checkMessages('tr(words.progress, lap, total)', dictionary, used)
  for (const call of [
    'tr()', 'tr(32)', 'tr("Pilote")', 'tr(`Tour ${n}`)', "tr('Tour ' + n)", 'tr(makeKey())',
    'tr(tag ? a : b)', "msg('Pilote')", 'tr(words.lapNumber)', 'tr(words.back, n)', 'tr(words.progress, n)',
    'tr(words.lapNumber, ...args)', 'tr(words.lapNumber, tr(words.back))', 'tr?.(words.back)', 'tr`Pilote`',
  ]) assert.throws(() => checkMessages('tr(words.back)\n  ' + call, dictionary, used), /2:\d+/, call)
  assert.deepEqual([...used], ['progress'])
})

test('visible JS literals cannot bypass the dictionary through markup or caption helpers', () => {
  for (const source of [
    "button('back', 'Retour')", "action('go', 'Play')", "notice('Listo')",
    "const title = 'Race'; el.textContent = title + n", "el.lastChild.data = 'Race'",
    "advice('Race', value)", "advice(value, 'Lap')", "line('Race', data)", "el.nodeValue = 'Kart'",
    "const title = 'Race'; el.textContent = title", "el.innerText = active ? tr(words.back) : 'Leave'",
    'el.innerHTML = `<b>Tour ${count}</b>`', 'const html = `<i class="${kind}">${go ? "Run" : ""}</i>`',
    "el.setAttribute('aria-label', 'Confirm')", "el.ariaValueText = 'On'", "el.placeholder = 'Your name'",
    'const attrs = `aria-label="Lap ${i}"`', "const row = { label: 'Manual' }",
    "ctx.fillText('Finish', 1, 2)", "label(c, 'Start', x, y)", "node['title'] = 'New race'",
  ]) assert.throws(() => checkMessages(source, dictionary, new Set()), /use the dictionary/, source)
})

test('visible labels must resolve translated rows before display', () => {
  for (const source of [
    'el.textContent = words.back', 'el.innerHTML = `<b>${words.back}</b>`', 'notice(words.back)',
    'ctx.fillText(words.back, 10, 20)', 'const title = words.back; button("back", title)',
  ]) assert.throws(() => checkMessages(source, dictionary, new Set()), /translate words.back/, source)
})

test('internal IDs, diagnostics, class names, translated labels and user data stay independent', () => {
  checkMessages([
    'const html = `<label class="${ok ? "active" : "waiting"}">${tr(words.back)}</label>`',
    "el.setAttribute('aria-labelledby', 'title-id')", "const key = 'race'",
    "volume('menu', words.back, words.back)",
    "el.dataset.go = 'start'", "button('back', tr(words.back), 'arrow-left')",
    "const title = 'debug'; function draw(title) { el.textContent = title }",
    "ctx.fillText(name, x, y)", "throw Error('Internal diagnostic')",
  ].join('\n'), dictionary, new Set())
})

test('home page text, accessible attributes, preview descriptions and CSS captions require translations', () => {
  for (const tag of [
    '<button>Rejouer</button>', '<img alt="New kart">', '<input placeholder="Name">',
    '<div aria-description="Choose your kart">', '<i data-back="Return">',
    '<meta content="Kart racing" name="description">', '<meta property="og:image:alt" content="Driver">',
  ]) assert.throws(() => checkHTML(tag), /use the dictionary/, tag)
  checkHTML('<!-- draft --><i class="start" aria-label="{{back}}">{{back}}&nbsp;!</i>')
  checkCSS('/* content: "Example"; */ b::after { content: attr(data-back) } i::before { content: "A" }')
  assert.throws(() => checkCSS('.x::after { content: "Volver; ahora"; }'), /use the dictionary/)
})
