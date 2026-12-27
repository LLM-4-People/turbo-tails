import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'
import { get } from 'node:http'
import { raceUrl } from '../public/network.js'
import { previewPage } from '../scripts/preview.js'
import { checkPreviewText } from './page-session.js'
import { makeServer } from '../server.js'
import { localServer } from '../scripts/local-server.js'
import { buildClient } from '../scripts/client.js'
import {scenery} from '../public/artwork.js'
import { gridSize } from '../public/track.js'
import { languages } from '../public/locale.js'
import * as messages from '../public/dictionary.js'
import { raceProtocol, textProtocol, readPacket } from '../public/wire.js'
import { createInputEncoder } from '../public/command.js'

async function listen(t, options) {
  const { server, host } = await localServer(options)
  t.after(() => server.close())
  return host
}
test('playing any one circuit stays below 1.5 MB with all drivers, karts, effects and music', async t=>{
  const client = await buildClient()
  const host=await listen(t, { client })
  const art = readdirSync(new URL('../public/art/',import.meta.url),{recursive:true})
  const files = [...client.keys(), ...art.map((name) => 'art/' + name)]
  const worker = [...client.keys()].find(key => key.startsWith('sculptor-'))
  assert.ok(worker && client.get('main.js').includes('./' + worker))
  assert.ok(client.has('style.css') && client.has('index.html'))
  const packs = [...client.keys()].filter(name => name.endsWith('.json'))
  assert.equal(packs.length, Object.keys(languages).length)
  assert.ok(client.size - packs.length + 1 <= 10, 'critical browser requests including one language')
  const html = await (await fetch('http://' + host)).text()
  const base = 'http://' + host + '/'
  assert.equal(html.replaceAll(base, './'), previewPage(client.get('index.html').toString()))
  assert.ok(html.includes('<link rel="canonical" href="' + base + '"'))
  assert.match(html, /<html [^>]*lang="en"/)
  const meta = checkPreviewText(html, 'en')
  assert.equal(meta['og:url'], base)
  assert.equal(meta['og:title'], 'Turbo Tails')
  assert.match(meta.description, /kart/)
  assert.equal(meta['og:type'], 'website')
  assert.equal(meta['og:image'], base + 'art/social.jpg')
  assert.equal(meta['og:image:type'], 'image/jpeg')
  assert.equal(meta['og:image:width'], '1200')
  assert.equal(meta['og:image:height'], '630')
  assert.match(meta['og:image:alt'], /Roxy.*Azure Bay/)
  assert.equal(meta['twitter:card'], 'summary_large_image')
  for (const key of ['title', 'image'])
    assert.equal(meta['twitter:' + key], meta['og:' + key], key)
  assert.match(html, /rel="icon" href="art\/mark\.svg\?v=[\w-]+" type="image\/svg\+xml" sizes="any"/)
  assert.equal((html.match(/rel="icon"/g) ?? []).length, 1)
  assert.match(html, /rel="apple-touch-icon" href="art\/apple-touch-icon\.png\?v=[\w-]+" sizes="180x180"/)
  const alias = await fetch(base + 'favicon.ico')
  assert.equal(alias.status, 200)
  assert.equal(alias.headers.get('content-type'), 'image/x-icon')
  const icon = await fetch(base + 'art/favicon.ico')
  assert.deepEqual(await alias.arrayBuffer(), await icon.arrayBuffer())
  assert.equal((html.match(/rel="stylesheet"/g) ?? []).length, 1)
  assert.match(html, /rel="modulepreload"/)
  const bundles = [...client.keys()].filter((key) => key === worker || key.startsWith('shared-'))
  const links = new Set()
  for (const file of ['main.js', 'index.html', ...bundles])
    for (const [name] of client.get(file).toString().matchAll(/(?:sculptor|shared)-[\w-]+\.js/g)) {
      links.add(name)
      if (file === worker)
        assert.ok(html.includes('rel="modulepreload" href="' + name + '"'), 'Avoid a second fetch for the first kart: ' + name)
    }
  assert.deepEqual(links, new Set(bundles), 'All static and dynamic module URLs must resolve')
  for (const part of bundles) {
    const reply = await fetch('http://' + host + '/' + part)
    assert.match(reply.headers.get('cache-control'),/immutable/)
    assert.deepEqual(Buffer.from(await reply.arrayBuffer()),client.get(part))
  }
  assert.equal((await fetch('http://' + host + '/game.js')).status, 404)
  for (const retired of ['sculptor.js', 'sculptor.js?v=previous', 'sculptor-RETIRED1.js'])
    assert.equal((await fetch(base + retired)).status, 404, retired)
  for (const [index, code] of Object.keys(languages).entries()) {
    const name = packs.find(file => file.startsWith('words-' + code + '-'))
    assert.ok(name && ['main.js', ...bundles].some(file => client.get(file).includes(name)))
    const response = await fetch(base + name)
    assert.match(response.headers.get('cache-control'), /immutable/)
    assert.match(response.headers.get('content-type'), /application\/json/)
    assert.deepEqual(await response.json(), [null, ...Object.values(messages).filter(Array.isArray).map(row => row[index])])
  }
  const lengths=new Map()
  const imageTypes = new Map([
    ['art/favicon.ico', 'image/x-icon'],
    ['art/mark.svg', 'image/svg+xml'],
    ['art/apple-touch-icon.png', 'image/png'],
    ['art/social.jpg', meta['og:image:type']],
  ])
  for(const name of files){
    const path=name.replaceAll('\\','/')
    if(!path.includes('.') || path.endsWith('.LICENSE'))continue
    const response=await fetch('http://'+host+'/'+path,{method:'HEAD',headers:{'Accept-Encoding':'gzip'}})
    assert.equal(response.status,200,path)
    if (imageTypes.has(path)) assert.equal(response.headers.get('content-type'), imageTypes.get(path))
    const size=Number(response.headers.get('content-length'))
    assert.ok(size>0,path)
    lengths.set(path,size)
  }
  for (const name of imageTypes.keys()) assert.ok(lengths.has(name), name)
  // Browsers can fetch all three icons. The browser suite checks that
  // gameplay never downloads the separate social preview.
  const preview = lengths.get('art/social.jpg')
  const sizes = packs.map(name => lengths.get(name))
  const total = [...lengths.values()].reduce((a, b) => a + b, 0) - preview
  // Charge the largest complete translation, even on English systems.
  const all = total - sizes.reduce((a, b) => a + b, 0) + Math.max(...sizes)
  const sets=scenery.map(names=>names.reduce((sum,n)=>sum+lengths.get('art/'+n+'.avif'),0))
  const core=all-sets.reduce((a,b)=>a+b,0)
  const largest=core+Math.max(...sets)
  console.log('Shared, largest circuit, full game and separate social image (gzip)', core, largest, all, preview)
  assert.ok(largest<1_500_000)
  assert.ok(all<1_750_000)
  assert.ok(total < 1_770_000, 'all circuits and all installed languages')
  const hidden = await fetch('http://' + host + '/server.js')
  assert.equal(hidden.status, 404)
})

test('page validators follow the normalized host and never include room parameters', async (t) => {
  const host = await listen(t)
  const request = async (authority, prior) => {
    const headers = {
      Host: authority,
      'X-Forwarded-Host': 'elsewhere.example',
      'X-Forwarded-Proto': 'https',
    }
    if (prior) headers['If-None-Match'] = prior
    const [res] = await once(get('http://' + host + '/?salon=ABCDE', { headers }), 'response')
    res.setEncoding('utf8')
    let html = ''
    for await (const chunk of res) html += chunk
    return { html, status: res.statusCode, tag: res.headers.etag }
  }
  const first = await request('Play.Example:8080')
  assert.equal(first.status, 200)
  assert.ok(first.tag)
  assert.match(first.html, /property="og:url" content="http:\/\/play\.example:8080\/"/)
  assert.doesNotMatch(first.html, /elsewhere|salon=|ABCDE/)
  const next = await request('[::1]:8080', first.tag)
  assert.equal(next.status, 200)
  assert.notEqual(first.tag, next.tag)
  assert.ok(next.html.includes('content="http://[::1]:8080/art/social.jpg"'))
  assert.equal((await request('play.example:8080', first.tag)).status, 304)
  for (const bad of ['a"b.example', 'a&b.example', 'a@b.example', 'a/b', 'a:65536', '-a.example'])
    assert.equal((await request(bad)).status, 400, bad)
})

test('a configured public site overrides direct URLs without exposing LAN invitations', async (t) => {
  const inviteOrigin = 'https://race.example'
  const siteOrigin = 'https://play.example:9443'
  for (const [settings, canonical] of [
    [{ inviteOrigin }, inviteOrigin],
    [{ inviteOrigin, siteOrigin: siteOrigin + '/' }, siteOrigin],
    [{ inviteOrigin: 'http://192.168.1.8:8080' }, null],
    [{ inviteOrigin: 'https://kart.local' }, null],
    [{ inviteOrigin: 'http://kart.localhost.:3000' }, null],
  ]) {
    const host = await listen(t, settings)
    const base = 'http://' + host
    const response = await fetch(base + '/index.html?salon=ABCDE')
    const html = await response.text()
    const expected = canonical ?? base
    assert.ok(html.includes('property="og:url" content="' + expected + '/"'))
    assert.ok(html.includes('name="twitter:image" content="' + expected + '/art/social.jpg"'))
    assert.doesNotMatch(html, /192\.168|kart\.local|salon=/)
    const head = await fetch(base, { method: 'HEAD' })
    assert.equal(head.headers.get('etag'), response.headers.get('etag'))
    assert.equal(head.headers.get('content-length'), response.headers.get('content-length'))
  }
  for (const bad of ['https://user@play.example', 'https://play.example/kart', 'https://a"b'])
    assert.throws(() => makeServer({ siteOrigin: bad }), /SITE_ORIGIN/)
})
test('an outdated simulation is asked to reload before it can join a room', async (t) => {
  const host = await listen(t)
  const version = Number(raceProtocol.match(/^turbo-tails\.v(\d+)$/)?.[1])
  assert.ok(version >= 8, 'v7 predicts different Heist handoffs and fork pickups')
  assert.equal(textProtocol, raceProtocol + '.json')
  assert.match(messages.roomVersionMismatch[0], /Recharge la page/)
  const retired = Array.from({ length: version - 1 }, (_, i) => 'turbo-tails.v' + (i + 1))
    .flatMap(id => [id, id + '.json'])
  for (const protocol of [[], ...retired, 'turbo-tails.retired']) {
    const ws = new WebSocket(raceUrl(host), protocol)
    t.after(() => ws.close())
    await once(ws, 'open')
    for (const type of ['watch', 'host', 'join', 'resume']) {
      const reply = once(ws, 'message')
      ws.send(JSON.stringify({ type, code: 'ABCD' }))
      const [event] = await reply
      const message = JSON.parse(event.data)
      assert.equal(message.type, 'error')
      assert.equal(message.code, 'version')
      assert.equal(message.error, messages.roomVersionMismatch[0])
    }
  }
})

test(
  'a private room defaults to six, rejects overflow and gives binary and JSON clients identical starts',
  { timeout: 7000 },
  async (t) => {
    const host = await listen(t)
    const clients = []
    t.after(() => clients.forEach((s) => s.ws.close()))
    async function add(message, compact = true) {
      const ws = new WebSocket(raceUrl(host), compact ? raceProtocol : textProtocol)
      ws.binaryType = 'arraybuffer'
      const messages = []
      const send = (m) => ws.send(JSON.stringify(m))
      const client = { get, send, ws, messages }
      ws.onmessage = ({ data }) => {
        const packet = readPacket(data)
        if (packet.type === 'state') client.binary ??= data instanceof ArrayBuffer
        messages.push(packet)
      }
      async function get(type, match = () => true) {
        for (let i = 0; i < 150; i++) {
          const m = messages.find((m) => m.type === type && match(m))
          if (m) return m
          await new Promise((resolve) => setTimeout(resolve, 12))
        }
        throw Error(type + ' timed out')
      }
      await once(ws, 'open')
      clients.push(client)
      send(message)
      return client
    }
    const hostClient = await add({
      type: 'host',
      profile: { name: 'First' },
      options: { laps: 5, power: 2, circuit: 5 },
    })
    assert.equal((await hostClient.get('identity')).simulation, raceProtocol)
    const { code } = await hostClient.get('lobby')
    for (let i = 1; i < gridSize; i++) {
      // The last guest uses the same simulation with text packets.
      const guest = await add({ type: 'join', code }, i !== gridSize - 1)
      assert.equal((await guest.get('identity')).simulation, raceProtocol)
      assert.equal((await guest.get('lobby')).members.length, i + 1)
    }
    const extra = await add({ type: 'join', code })
    assert.equal((await extra.get('error')).error, 'Salon complet')
    clients[1].send({ type: 'start' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.ok(!hostClient.messages.some((m) => m.type === 'start'))
    hostClient.send({ type: 'setup', profile: { name: 'Updated' } })
    hostClient.send({ type: 'start' })
    const seats = clients.slice(0, gridSize)
    const starts = await Promise.all(seats.map((c) => c.get('start')))
    assert.equal(new Set(starts.map((m) => m.seed)).size, 1)
    assert.deepEqual(
      starts.map((m) => m.slot),
      [0, 1, 2, 3, 4, 5]
    )
    assert.equal(starts[0].drivers[0].name, 'Updated')
    assert.deepEqual(starts[0].options, { laps: 5, power: 2, circuit: 5, level: 1, racers: gridSize })
    const snapshots = await Promise.all(seats.map((c) => c.get('state')))
    assert.deepEqual(seats.map((c) => c.binary), [true, true, true, true, true, false])
    for (const state of snapshots) assert.deepEqual(state, snapshots[0])
    const encodeInput = createInputEncoder()
    const input = { gas: 1, steer: 0.25 }
    for (const [i, c] of seats.entries()) c.ws.send(encodeInput(i + 1, input, c.binary))
    const accepted = await hostClient.get('state', (m) => m.ack?.every(Boolean))
    assert.deepEqual(accepted.ack, [1, 2, 3, 4, 5, 6])
  }
)
