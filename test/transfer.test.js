import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import { delivery, prepareFiles } from '../scripts/delivery.js'
import { previewPage } from '../scripts/preview.js'
import { runtimeLimits } from '../scripts/runtime.js'
import { localServer } from '../scripts/local-server.js'

test('only unambiguous whole-line comments can leave a delivered module', () => {
  const source = Buffer.from('const x = "a // b"\n  // A note\n\nrun(x) // trailing\n//# directive\n')
  const result = delivery('fixture.js', source)
  assert.equal(result.toString(), 'const x = "a // b"\n\n\nrun(x) // trailing\n//# directive\n')
  assert.equal(delivery('fixture.css', source), source)
  assert.deepEqual(delivery('fixture.js', result), result)
  for (const example of [
    '`a\n// string content\nb`',
    '"a\\\n// escaped string"',
    '/* start\n// end */',
    '// @license Maintained by Example',
  ]) {
    const bytes = Buffer.from(example)
    assert.equal(delivery('fixture.js', bytes), bytes)
  }
})

test('startup reuses unchanged compression and drops obsolete entries', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'turbo-tails-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const base = pathToFileURL(join(folder, 'public/'))
  mkdirSync(base)
  const cache = pathToFileURL(join(folder, 'cache', 'assets'))
  const source = new URL('sample.js', base)
  const extra = new URL('extra.css', base)
  writeFileSync(source, '// Old\nexport const lap = 1')
  writeFileSync(extra, 'body { margin: 0 }')
  const cold = prepareFiles(base, cache)
  utimesSync(cache, 1000, 1000)
  const unchanged = statSync(cache)
  writeFileSync(source, '// New\nexport const lap = 1')
  assert.deepEqual(prepareFiles(base, cache), cold)
  assert.equal(statSync(cache).mtimeMs, unchanged.mtimeMs)

  // Same path, timestamp and size. Only the delivered bytes have changed.
  const { mtime } = statSync(source)
  writeFileSync(source, '// New\nexport const lap = 2')
  utimesSync(source, mtime, mtime)
  const updated = prepareFiles(base, cache)
  for (const [i, variant] of updated.get('/sample.js').entries())
    assert.notEqual(variant.tag, cold.get('/sample.js')[i].tag)
  assert.deepEqual(updated.get('/extra.css'), cold.get('/extra.css'))
  assert.deepEqual(prepareFiles(base, cache), updated)
  rmSync(extra)
  updated.delete('/extra.css')
  assert.deepEqual(prepareFiles(base, cache), updated)
  assert.ok(statSync(cache).size < unchanged.size)

  const damaged = readFileSync(cache)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(cache, damaged)
  assert.deepEqual(prepareFiles(base, cache), updated)
  assert.notDeepEqual(readFileSync(cache), damaged)
  // A non-directory cache parent simulates an unwritable installation
  // even when running these tests with elevated permissions.
  assert.deepEqual(prepareFiles(base, new URL('no-write', cache.href + '/')), updated)
})

test('compiled assets reuse lossless variants and respect gzip settings', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'turbo-tails-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const base = pathToFileURL(join(folder, 'public/'))
  mkdirSync(new URL('art/', base), { recursive: true })
  const cache = new URL('../cache', base)
  const client = new Map(['game.js', 'style.css', 'art/icons.svg', 'art/combo.mp3'].map((name) =>
    [name, readFileSync(new URL('../public/' + name, import.meta.url))]
  ))
  const compiled = prepareFiles(base, cache, client)
  for (const [name, raw] of client) {
    const [br, gzip, identity] = compiled.get('/' + name)
    assert.deepEqual(brotliDecompressSync(br.data), raw)
    assert.deepEqual(gunzipSync(gzip.data), raw)
    assert.deepEqual(identity.data, raw)
    assert.ok(gzip.data.length < gzipSync(raw, { level: 9 }).length)
  }
  utimesSync(cache, 1000, 1000)
  const prior = statSync(cache)
  assert.deepEqual(prepareFiles(base, cache, client), compiled)
  assert.equal(statSync(cache).mtimeMs, prior.mtimeMs)

  const stored = prepareFiles(base, cache, client, runtimeLimits({ gzipLevel: 0 }))
  for (const [name, raw] of client)
    assert.deepEqual(stored.get('/' + name)[1].data, gzipSync(raw, { level: 0 }))
  assert.deepEqual(prepareFiles(base, cache, client), compiled)
})

test('compressed and cached responses preserve files and resolve only page preview URLs', async (t) => {
  const { server, url } = await localServer()
  t.after(() => server.close())
  const root = new URL('../public/', import.meta.url)
  const base = url + '/'
  const get = (file, accept, headers = {}, method = 'GET') =>
    fetch(base + file, {
      headers: { 'Accept-Encoding': accept, ...headers },
      method,
    })
  for (const entry of readdirSync(root, { recursive: true })) {
    const file = entry.replaceAll('\\', '/')
    if (!file.includes('.')) continue
    const raw = delivery(file, readFileSync(new URL(file, root)))
    const expected = file === 'index.html'
      ? Buffer.from(previewPage(raw.toString()).replaceAll('"./', '"' + base))
      : raw
    const tags = new Map()
    async function check(accept) {
      const response = await get(file, accept)
      assert.equal(response.status, 200, file)
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected, file)
      const tag = response.headers.get('etag')
      const encoding = response.headers.get('content-encoding') || 'identity'
      assert.ok(tag)
      assert.equal(response.headers.get('vary'), 'Accept-Encoding')
      if (tags.has(tag)) assert.equal(tags.get(tag), encoding)
      tags.set(tag, encoding)
      const hit = await get(file, accept, { 'If-None-Match': tag })
      assert.equal(hit.status, 304, file)
      assert.equal(hit.headers.get('etag'), tag)
      assert.equal((await hit.arrayBuffer()).byteLength, 0)
    }
    await Promise.all(['identity', 'gzip', 'gzip, br'].map(check))
  }
  for (const [accept, expected] of [
    ['br, gzip', 'br'],
    ['GZip;q=0.6, Br;q=0.1', 'gzip'],
    ['br;q=0, *;q=0.8', 'gzip'],
    ['br;q=0, gzip;q=0', null],
    ['br;q=0.4, identity;q=0.8', null],
    ['other, '.repeat(20) + 'gzip', 'gzip'],
    ['br, gzip', 'br'],
  ]) {
    const head = await get('main.js', accept, {}, 'HEAD')
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-encoding'), expected)
    assert.ok(Number(head.headers.get('content-length')) > 0)
    assert.equal((await head.arrayBuffer()).byteLength, 0)
  }
  assert.equal((await get('main.js', '*;q=0')).status, 406)
  const old = await get('main.js', 'gzip', {}, 'HEAD')
  const tag = old.headers.get('etag')
  assert.equal((await get('main.js', 'br', { 'If-None-Match': tag })).status, 200)
  const weak = await get('main.js', 'gzip', { 'If-None-Match': '"obsolete", W/' + tag })
  assert.equal(weak.status, 304)
  const query = await get('main.js?rev=2', 'gzip', { 'If-None-Match': '*' })
  assert.equal(query.status, 304)
  assert.equal(query.headers.get('etag'), tag)
  assert.equal((await get('main.js', 'gzip', {}, 'POST')).status, 404)
})
