import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import manifest from '../package.json' with { type: 'json' }
import { routes } from '../public/catalog.js'
import { hz } from '../public/chassis.js'
import { contestTuning } from '../public/contest.js'
import * as words from '../public/dictionary.js'
import { minimumLaps, raceFormats } from '../public/race-rules.js'
import { documents, produceDocs } from '../scripts/docs.js'

test('the README opens the Pages demo before offering the full server', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const [lead, play, , host] = render(join(import.meta.dirname, '..')).split(/^## (?:Play|Controls|Host a race|Contribute)$/m)
  const [hero, action] = lead.matchAll(/<a href="([^"]+)">(.+?)<\/a>/g)
  const [, owner, repo] = manifest.repository.url.match(/github\.com\/([^/]+)\/(.+)\.git$/)
  const demo = new URL(hero[1])
  assert.equal(demo.origin, 'https://' + owner.toLowerCase() + '.github.io')
  assert.equal(demo.pathname, '/' + repo + '/')
  assert.match(hero[2], /^<img /)
  assert.equal(action[1], demo.href)
  assert.match(action[2], /^Play/)
  assert.match(lead, /No installation/)
  assert.ok(lead.includes(words.nameTinyTrouble) && lead.includes(words.formatPotato[1]))
  assert.ok(play.includes('](' + demo.href + ')'))
  assert.match(play, /Quick race.*solo/)
  assert.match(play, /Split screen.*title screen/)
  assert.match(play, /Tutorial/)
  assert.match(play, /Garage/)
  assert.match(play, /globe.*Settings → General → Language/)
  assert.doesNotMatch(play, /Multiplayer|Docker|Node\.js/)
  assert.match(host, /Online rooms require the full server/)
  assert.match(host, /After a server update.*refresh.*multiplayer protocol/)
  assert.match(host, /Multiplayer → Split screen/)
  assert.ok(host.includes('/releases/latest/download/' + manifest.name + '.zip'))
  assert.match(host, /docker run /)
})

test('the play guide follows the race formats, timing rules and interactive circuits', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const guide = render(join(import.meta.dirname, '..')).split('### Race formats')[1].split('## Controls')[0]
  const rules = {
    elimination: contestTuning.eliminationTicks / hz,
    potato: contestTuning.potatoTicks / hz,
    echo: minimumLaps({ format: 'echo' }),
  }
  for (const [key, [[, name], [, hint]]] of Object.entries(raceFormats)) {
    const text = hint.replaceAll('{0}', rules[key])
    assert.ok(guide.includes('| ' + name + ' | ' + text), name)
  }
  assert.ok(guide.includes('Fast-forward starts ' + contestTuning.spectatorDelay / hz + ' seconds'))
  assert.ok(guide.includes(contestTuning.spectatorMax + '× speed'))
  assert.doesNotMatch(guide, /undefined|NaN|\{\d+\}/)
  for (const { name, length, tip, world } of routes) {
    if (!world) continue
    const [, english] = Object.values(words).find(row => Array.isArray(row) && row[0] === tip)
    assert.ok(guide.includes('| ' + name + ' | ' + length / 1000 + ' km | ' + english + ' |'), name)
  }
})

test('generated pages link to real files and game screenshots in this checkout', () => {
  const root = join(import.meta.dirname, '..')
  for (const [file, render] of documents) {
    const body = render(root)
    const headings = Array.from(body.matchAll(/^#+ (.+)$/gm), ([, text]) => '#' + text.toLowerCase().replaceAll(' ', '-'))
    const links = body.matchAll(/(?:\]\(|\b(?:href|src)=")([^\s")]+)/g)
    for (const [, target] of links) {
      if (target.startsWith('#')) {
        assert.ok(headings.includes(target), file + ' has a broken anchor ' + target)
      } else if (!target.startsWith('https://') && !target.startsWith('http://')) {
        const item = statSync(join(root, dirname(file), target.split('#')[0]))
        assert.ok(item.isFile() && item.size > 0, file + ' has a missing target ' + target)
      }
    }
  }
})

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'turbo-tails-docs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('a check reports missing and stale documents together without writing either', t => {
  const root = project(t)
  const current = [
    ['README.md', () => '# Race\n'],
    ['.github/help/Start here.MARKDOWN', () => 'Drive'],
  ]
  produceDocs(root, [['README.md', () => 'Old']])
  assert.throws(() => produceDocs(root, current, true), /Stale README\.md\nMissing \.github\/help\/Start here/)
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8'), 'Old\n')
  produceDocs(root, current)
  produceDocs(root, current, true)
  for (const [name, render] of current)
    assert.equal(readFileSync(join(root, name), 'utf8'), render().trimEnd() + '\n')
})

test('Git includes hidden, nested and tracked ignored Markdown while respecting local ignore rules', t => {
  const root = project(t)
  const git = (...args) => execFileSync('git', args, { cwd: root })
  git('init', '-q')
  writeFileSync(join(root, '.gitignore'), 'cache/\n')
  const docs = ['cache/kept.md', 'cache/transient.md', '.notes/.old.MD', 'nested/package/page.mdx']
    .map(name => [name, () => 'Fixture'])
  produceDocs(root, docs)
  git('add', '-f', 'cache/kept.md')
  const unmanaged = entries => produceDocs(root, entries, true)
  assert.throws(() => unmanaged([]), error => {
    for (const [name] of docs)
      assert.equal(error.message.includes('Unmanaged Markdown ' + name), name !== 'cache/transient.md')
    return true
  })
  unmanaged(docs.filter(([name]) => name !== 'cache/transient.md'))
})

test('source archives scan hidden folders and share the code audit exclusions', t => {
  const root = project(t)
  const ignored = ['dist', 'scratch', 'tools/node_modules'].map(dir => [dir + '/README.md', () => 'Build'])
  const guide = ['.help/notes.md', () => 'Guide']
  produceDocs(root, [...ignored, guide])
  assert.throws(() => produceDocs(root, []), /Unmanaged Markdown \.help\/notes\.md/)
  produceDocs(root, [guide], true)
})

test('one producer owns each Markdown path and invalid output cannot partially update the set', t => {
  const root = project(t)
  const home = ['README.md', () => 'Home']
  assert.throws(() => produceDocs(root, [home, home]), /Duplicate/)
  for (const path of ['../guide.md', '/absolute.md', 'nested\\escape.md', 'readme.txt'])
    assert.throws(() => produceDocs(root, [[path, home[1]]]), /Invalid Markdown path/)
  assert.throws(() => produceDocs(root, [home, ['blank.md', () => ' ']]), /Empty/)
  assert.throws(() => produceDocs(root, [home], true), /Missing README.md/)
})
