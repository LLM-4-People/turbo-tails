import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import manifest from '../package.json' with { type: 'json' }
import { itemTip } from '../public/bonus.js'
import { routes } from '../public/catalog.js'
import { hz } from '../public/chassis.js'
import { contestTuning } from '../public/contest.js'
import * as words from '../public/dictionary.js'
import { courseApproved } from '../public/ground-approval.js'
import { reconnectMs } from '../public/network.js'
import { items } from '../public/track.js'
import { visualDefaults } from '../public/visual-options.js'
import { minimumLaps, raceFormats } from '../public/race-rules.js'
import { raceProtocol } from '../public/wire.js'
import { gallery, scenes } from '../scripts/gallery-scenes.js'
import { documents, produceDocs } from '../scripts/docs.js'
import { shadingCoverage } from '../scripts/readme.js'

const english = text => Object.values(words).find(row => Array.isArray(row) && row[0] === text)[1]

test('the README opens the Pages demo before offering the full server', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const [lead, play, , host] = render(join(import.meta.dirname, '..')).split(/^## (?:Play|Controls|Host a race|Contribute)$/m)
  const [hero, action] = lead.matchAll(/<a href="([^"]+)">(.+?)<\/a>/g)
  const [, owner, repo] = manifest.repository.url.match(/github\.com\/([^/]+)\/(.+)\.git$/)
  const demo = new URL(hero[1])
  assert.equal(demo.origin, 'https://' + owner.toLowerCase() + '.github.io')
  assert.equal(demo.pathname, '/' + repo + '/')
  assert.equal(hero[2], words.nameGame)
  assert.equal(action[1], demo.href)
  assert.match(action[2], /^Play/)
  assert.match(lead, /No installation/)
  assert.ok(lead.includes(words.courseTinyTrouble[1]) && lead.includes(words.formatPotato[1]))
  assert.ok(play.includes('](' + demo.href + ')'))
  assert.match(play, /Quick race.*solo/)
  assert.match(play, /Split screen.*title screen/)
  assert.match(play, /Tutorial/)
  assert.match(play, /Garage/)
  assert.match(play, /globe.*Settings → General → Language/)
  assert.doesNotMatch(play, /Multiplayer|Docker|Node\.js/)
  assert.match(host, /Online rooms require the full server/)
  assert.ok(host.includes('reserves your seat for ' + reconnectMs / 1000 + ' seconds'))
  assert.match(host, /After a server update.*refresh.*multiplayer protocol/)
  assert.ok(host.includes(raceProtocol))
  assert.match(host, /Multiplayer → Split screen/)
  assert.ok(host.includes('/releases/latest/download/' + manifest.name + '.zip'))
  assert.match(host, /docker run /)
})

test('the first media is a standalone GitHub gameplay upload with an accessible direct video link', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const lead = render(join(import.meta.dirname, '..')).split('## Play')[0]
  const videos = [...lead.matchAll(/\n\n(https:\/\/github\.com\/user-attachments\/assets\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\n\n/g)]
  assert.equal(videos.length, 1, 'GitHub requires the uploaded video URL in its own paragraph')
  const [{ 1: video, index }] = videos
  assert.doesNotMatch(lead.slice(0, index), /<img\b|!\[|<video\b|user-attachments\//i)
  assert.doesNotMatch(lead, /social\.jpg|<video\b/i)
  const [, description, href] = lead.slice(index).match(/\[([^\]]+)\]\((https?:[^)]+)\)/)
  assert.equal(href, video)
  assert.ok(description.includes(words.nameGame))
  assert.match(description, /gameplay.*MP4/i)
  assert.equal(lead.split(video).length, 3)
  for (const { file, circuit } of scenes) {
    const shot = lead.indexOf('<img src="' + gallery + file + '"')
    assert.ok(shot > lead.lastIndexOf(video))
    assert.ok(lead.slice(shot).split('>')[0].includes(routes[circuit].title[1]))
  }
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
  assert.ok(guide.includes(contestTuning.dropTicks / hz + ' seconds below ' + contestTuning.minPace * 3.6 + ' km/h'))
  assert.ok(guide.includes(contestTuning.dropGates + ' gates behind'))
  assert.doesNotMatch(guide, /undefined|NaN|\{\d+\}/)
  for (const { title: [, name], length, difficulty, tip } of routes) {
    assert.ok(guide.includes('| ' + name + ' | ' + length / 1000 + ' km | ' + difficulty + '/5 | ' + english(tip) + ' |'), name)
  }
})

test('the guide reflects current pickups, vault and replay controls', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const body = render(join(import.meta.dirname, '..')).split('## Host a race')[0]
  assert.doesNotMatch(body, /undefined|NaN|\{\d+\}/)
  for (const [i, item] of items.entries()) if (item)
    assert.ok(body.includes('| ' + english(item) + ' | ' + english(itemTip(i)) + ' |'), item)
  for (const message of [words.menuItemReserveTip, words.replayPass, words.replayPhoto, words.menuAltitudeTip,
    words.menuCameraTip, words.hudStuntRelease, words.prefsTrackShading, words.prefsResolutionHint,
    words.menuRestart, words.prefsConfigureInputs, words.testControllers])
    assert.ok(body.includes(message[1]), message[1])
  assert.ok(body.includes(words.menuVaultTip[1].split(' · ')[1].replace('{0}', '**' + words.drift[1] + '**')))
})

test('track shading describes the live release and distinguishes partial, full and reset approvals', () => {
  const [, render] = documents.find(([file]) => file === 'README.md')
  const trial = render(join(import.meta.dirname, '..')).split('### Track shading')[1].split('## Host a race')[0]
  assert.equal(visualDefaults.optimizedShading, false)
  assert.match(trial, /off by default/)
  assert.match(trial, /WebGL 2.*parallel shader compilation.*test draw.*standard shading/)
  function check(text, approved) {
    const all = approved.length === routes.length
    const list = text.match(/<summary>Approved circuits<\/summary>\s+(.+)\n/)
    assert.deepEqual(list ? list[1].split(' · ') : [], all ? [] : approved)
    assert.equal(text.includes('No circuits are approved'), !approved.length)
    assert.equal(text.includes('All ' + routes.length + ' circuits support this option'), all)
    if (approved.length && !all) assert.ok(text.includes(approved.length + ' of ' + routes.length + ' circuits'))
  }
  const names = routes.map(course => course.title[1])
  check(trial, names.filter((_, i) => courseApproved(i)))
  check(shadingCoverage(() => false), [])
  check(shadingCoverage(i => i === 0 || i === names.length - 1), [names[0], names.at(-1)])
  check(shadingCoverage(() => true), names)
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
