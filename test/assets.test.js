import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { common, scenery } from '../public/artwork.js'
import { reactions } from '../public/paddock.js'
import { assets } from '../scripts/assets.js'
import { glyphs } from './glyphs.js'

const root = join(import.meta.dirname, '../public')
const art = join(root, 'art')

test('originals, encoded products, glyphs, fonts and supplier licenses verify offline', async () => {
  await assets(['--check'])
})

test('every shipped asset and sprite symbol has a consumer', () => {
  const source = readdirSync(root)
    .filter((name) => /\.(?:html|css|js)$/.test(name))
    .map((name) => readFileSync(join(root, name), 'utf8'))
    // A browser may request a standard URL such as /favicon.ico directly.
    .concat(readFileSync(join(root, '../scripts/delivery.js'), 'utf8'))
    .join('\n')
  const names = new Set([...common, ...scenery.flat()].map((name) => name + '.avif'))
  for (const [, name] of source.matchAll(/\bart\/([\w-]+\.\w+)/g)) names.add(name)
  assert.deepEqual([...names].sort(), readdirSync(art).filter((name) => !name.endsWith('.LICENSE')).sort())

  const symbols = new Set(glyphs)
  assert.equal(symbols.size, glyphs.length)
  // Some buttons pass a symbol through a menu descriptor. Require each
  // name to appear in markup or a literal, including those indirect uses.
  const literals = new Set(Array.from(source.matchAll(/['"#]([\w-]+)['"]/g), (m) => m[1]))
  for (const name of symbols) assert.ok(literals.has(name), 'Unused glyph ' + name)
  const direct = source.matchAll(/(?:icons\.svg#|\bicon\(['"])([\w-]+)['"]\s*(?!\s*\+)/g)
  for (const [, name] of [...direct, ...reactions]) assert.ok(symbols.has(name), 'Missing glyph ' + name)
})

test('missing, modified and unowned products fail verification without repairs', async (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'turbo-tails-fixture-'))
  t.after(() => rmSync(fixture, { recursive: true, force: true }))
  cpSync(art, fixture, { recursive: true })
  const verify = () => assets(['--check'], fixture)
  const extra = join(fixture, 'unused.svg')
  writeFileSync(extra, 'unused')
  await assert.rejects(verify, /unused\.svg/)
  rmSync(extra)
  const license = join(fixture, 'phosphor.LICENSE')
  rmSync(license)
  await assert.rejects(verify, /phosphor\.LICENSE/)
  writeFileSync(license, 'changed')
  await assert.rejects(verify, /phosphor\.LICENSE/)
  assert.equal(readFileSync(license, 'utf8'), 'changed')
})

test('a changed recording is rejected before invoking a codec', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'turbo-tails-source-'))
  const prior = process.env.ASSET_SAMPLES
  t.after(() => {
    if (prior === undefined) delete process.env.ASSET_SAMPLES
    else process.env.ASSET_SAMPLES = prior
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.ASSET_SAMPLES = dir
  await assert.rejects(assets(['--check', 'bank']), /ENOENT.*0\.wav/)
  writeFileSync(join(dir, '0.wav'), 'changed')
  await assert.rejects(assets(['--check', 'bank']), /Source recording changed for 0\.wav/)
})
