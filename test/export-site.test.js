import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { serialize } from 'node:v8'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { exportSite } from '../scripts/export-site.js'
import { homePage, metaFields } from '../scripts/preview.js'

const template = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  .replace('<body>', '<body><p><b>{{multiplayer}}</b> {{homePageDescription}}</p>')
  .replace('src="main.js"', 'src="main.js?v=abc"')
const game = Buffer.from('export const title = "Écran"')
const entries = [
  ['index.html', Buffer.from(homePage(template))],
  ['main.js', { br: brotliCompressSync(game), gzip: gzipSync(game) }],
  ['style.css', Buffer.from('body{}')],
  ['art/social.jpg', Buffer.from([255, 216, 255, 0])],
]
const archive = serialize(entries)
const origin = 'https://play.example'

function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'turbo-tails-site-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('a static export reuses client bytes and scopes local play to the authored slots', (t) => {
  const directory = temporary(t)
  const base = 'http://127.0.0.1:3000/games/karts/'
  exportSite(base, directory, archive)
  for (const [name, data] of entries.slice(1))
    assert.deepEqual(readFileSync(join(directory, name)), name === 'main.js' ? game : data)
  assert.deepEqual(readdirSync(directory).sort(), ['art', 'index.html', 'main.js', 'style.css'])
  const page = readFileSync(join(directory, 'index.html'), 'utf8')
  assert.ok(page.includes('<html lang="fr" data-local-play>'))
  assert.ok(page.includes(homePage('<p><b>{{multiplayer}}</b> {{homePageDescription}}</p>')))
  assert.ok(page.split('data-go="multi"')[1].split('</button>')[0].includes(homePage('<b>{{splitScreen}}</b>')))
  assert.ok(page.includes('src="main.js?v=abc"'))
  assert.ok(page.includes('rel="canonical" href="' + base + '"'))
  const fields = metaFields(page)
  assert.equal(fields['og:url'], base)
  for (const key of ['og:image', 'twitter:image']) assert.equal(fields[key], base + 'art/social.jpg')
  for (const key of ['description', 'og:description', 'twitter:description'])
    assert.equal(fields[key], homePage('{{demoPageDescription}}'))
})

test('export from disk normalizes the base directory and never overwrites a previous site', (t) => {
  const root = temporary(t)
  const file = join(root, 'client.bin')
  const directory = join(root, 'site')
  writeFileSync(file, archive)
  exportSite(origin + '/a&b', directory, file)
  assert.throws(() => exportSite(origin, directory, file), /empty site directory/)
  const page = readFileSync(join(directory, 'index.html'), 'utf8')
  assert.equal(metaFields(page)['og:url'], origin + '/a&amp;b/')
  assert.deepEqual(readFileSync(file), archive)
})

test('invalid URLs and malformed archives fail before any site files are written', (t) => {
  const root = temporary(t)
  const site = join(root, 'site')
  for (const url of [undefined, '/games/', 'ftp://play.example', 'https://user@play.example', origin + '/?x', origin + '/#x'])
    assert.throws(() => exportSite(url, site, archive), /site URL/)
  for (const name of ['main.js', '../game.js', 'art/../file.js', 'art\\file.js', '/game.js', '.hidden'])
    assert.throws(() => exportSite(origin, site, serialize([...entries, [name, game]])), /Invalid site file/)
  assert.throws(() => exportSite(origin, site, serialize(entries.slice(1))), /Missing site file/)
  assert.throws(() => exportSite(origin, site, serialize([['index.html', game], ...entries.slice(1)])), /slot/)
  assert.deepEqual(readdirSync(root), [])
})
