import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { deserialize, serialize } from 'node:v8'
import { raceUrl } from '../public/network.js'
import { newReport, reportPath } from '../public/race-report.js'
import { raceProtocol } from '../public/wire.js'
import { buildHost } from '../scripts/build.js'
import { buildClient } from '../scripts/client.js'
import { clientArchive, linkedClient, prepareFiles } from '../scripts/delivery.js'
import { loopbackHost } from '../scripts/local-server.js'
import { isEntry, runtimeLimits, tuningFrom } from '../scripts/runtime.js'

test('the build toolchain and the distroless server use the release Node major', () => {
  const major = readFileSync(new URL('../.nvmrc', import.meta.url), 'utf8').trim()
  const docker = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
  assert.match(major, /^\d+$/)
  assert.equal(docker.match(/^FROM .*\bnode:(\d+)\./m)?.[1], major)
  assert.equal(docker.match(/^FROM .*\/nodejs(\d+)-/m)?.[1], major)
})

const origin = 'https://play.example'
async function launch(cwd, args, settings, check) {
  const child = spawn(process.execPath, args, {
    cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
    env: { HOST: loopbackHost, PORT: '0', SITE_ORIGIN: origin, ...settings },
  })
  const exited = once(child, 'exit')
  try {
    const [line] = await Promise.race([
      once(child.stdout, 'data'),
      exited.then(([code]) => { throw Error('Host exited at startup with code ' + code) }),
    ])
    const url = line.toString().trim().split(' ').at(-1)
    assert.equal(new URL(url).hostname, loopbackHost)
    await check(url, child.stdout)
  } finally {
    child.kill()
    await exited
  }
}

async function compare(url, variant, maxAge) {
  const headers = { 'Accept-Encoding': variant.encoding }
  for (const expected of [200, 304]) {
    const [response] = await once(get(url, { headers }), 'response')
    assert.equal(response.statusCode, expected, url)
    const fields = { ...(expected === 200 ? variant.headers : variant.cache) }
    if (maxAge) fields['Cache-Control'] = 'public, max-age=' + maxAge + ', immutable'
    for (const [name, value] of Object.entries(fields))
      assert.equal(response.headers[name.toLowerCase()], String(value), url + ' ' + name)
    const chunks = []
    for await (const chunk of response) chunks.push(chunk)
    assert.deepEqual(Buffer.concat(chunks), expected === 200 ? variant.data : Buffer.alloc(0), url)
    headers['If-None-Match'] = variant.tag
  }
}

test('standalone host serves the same bytes, validators and lobby from a read-only release', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'turbo-tails-release-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dist = pathToFileURL(join(root, 'dist/'))
  const client = await buildClient()
  const old = linkedClient()
  const previous = Buffer.from(client.get('main.js'))
  previous[0] ^= 1
  old.files.set('main.js', previous)
  const stale = old.version('main.js')
  await buildHost(client, new URL('server.mjs', dist))
  const files = readdirSync(dist).sort()
  assert.deepEqual(files, [clientArchive, 'server.mjs'].sort())
  // Some Node versions gate listening on loopback as well as file access.
  const permissions = ['--permission', '--allow-fs-read=.']
  if (process.allowedNodeEnvironmentFlags.has('--allow-net')) permissions.push('--allow-net')
  for (const settings of [undefined, { GZIP_LEVEL: '0', BROTLI_QUALITY: '1', ASSET_MAX_AGE_SECONDS: '60' }]) {
    const limits = runtimeLimits(tuningFrom(settings ?? {}))
    const cache = settings && new URL('../variants', dist)
    const expected = prepareFiles(undefined, cache, client, limits)
    await launch(dist, [...permissions, 'server.mjs'], settings, async (url, stdout) => {
      for (const [path, asset] of expected) {
        const variants = typeof asset === 'function' ? await asset(origin) : asset
        for (const variant of variants) await compare(url + path, variant)
      }
      // A changed representation keeps the identity URL. A changed file,
      // extra parameter, or stale tag must still revalidate.
      const entry = client.get('index.html').toString().match(/src="(main\.js\?v=[\w-]+)"/)[1]
      const main = expected.get('/main.js')
      const path = url + '/' + entry
      assert.equal(entry, 'main.js' + main.revision)
      const turboTails = newReport()
      const build = new URL(path).searchParams.get('v')
      const report = () => fetch(url + reportPath, {
        method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(turboTails),
      })
      const [[line], response] = await Promise.all([
        once(stdout, 'data', { signal: AbortSignal.timeout(5000) }),
        report(),
      ])
      assert.equal(response.status, 204)
      assert.equal(line.toString(), JSON.stringify({ turboTails, build }) + '\n')
      // A log collector going away must not close the listener.
      const closed = once(stdout, 'close')
      stdout.destroy()
      await closed
      assert.equal((await report()).status, 503)
      for (const variant of main) await compare(path, variant, limits.assetMaxAgeSeconds)
      assert.notEqual(main.revision, stale)
      await compare(url + '/main.js' + stale, main[0])
      await compare(path + '&v=stale', main[0])
      const ws = new WebSocket(raceUrl(new URL(url).host), raceProtocol)
      try {
        await once(ws, 'open')
        const reply = once(ws, 'message')
        ws.send(JSON.stringify({ type: 'watch' }))
        assert.deepEqual(JSON.parse((await reply)[0].data), { type: 'rooms', list: [] })
      } finally {
        ws.close()
      }
    })
    assert.deepEqual(readdirSync(dist).sort(), files)
  }

  // A partial deployment must fail before the listener starts.
  const archive = new URL(clientArchive, dist)
  const damaged = readFileSync(archive)
  damaged[damaged.length - 1] ^= 1
  writeFileSync(archive, damaged)
  const child = spawnSync(process.execPath, ['server.mjs'], {
    cwd: dist, encoding: 'utf8', timeout: 5000, env: { HOST: loopbackHost, PORT: '0' },
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /Client archive does not match/)
})

test('a linked installation builds and starts the source and standalone hosts', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'turbo-tails-linked-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = join(import.meta.dirname, '..')
  const game = join(root, 'game')
  const link = join(root, 'play here')
  mkdirSync(game)
  for (const name of ['package.json', 'server.js', 'public', 'scripts'])
    cpSync(join(source, name), join(game, name), { recursive: true })
  // Keep the build output and the compressor cache inside the fixture.
  const { dependencies } = JSON.parse(readFileSync(join(game, 'package.json')))
  for (const name of Object.keys(dependencies)) {
    const module = join('node_modules', name)
    mkdirSync(dirname(join(game, module)), { recursive: true })
    symlinkSync(join(source, module), join(game, module), 'junction')
  }
  symlinkSync(game, link, 'junction')
  const server = join(link, 'server.js')
  const filename = realpathSync(join(game, 'server.js'))
  assert.equal(isEntry({ filename }, server), true)
  assert.equal(isEntry({ filename }, join(link, 'missing.js')), false)
  assert.equal(isEntry({ filename, main: false }, filename), false)

  const command = (entry, args = [], input) =>
    execFileSync(process.execPath, [join(link, 'scripts', entry), ...args], { cwd: root, input })
  command('build.js')
  const encoded = command('delivery.js', ['--encode'], serialize([1, []]))
  assert.deepEqual(deserialize(encoded), [])
  for (const entry of [server, join(link, 'dist', 'server.mjs')]) {
    await launch(root, [entry], {}, async (url) => {
      const [response] = await once(get(url + '/main.js'), 'response')
      response.resume()
      await once(response, 'end')
      assert.equal(response.statusCode, 200)
    })
  }
})
