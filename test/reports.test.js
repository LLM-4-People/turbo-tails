import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { connect, createServer } from 'node:http2'
import { test } from 'node:test'
import { newReport, reportBytes, reportPath } from '../public/race-report.js'
import { serve } from '../scripts/delivery.js'
import { localServer } from '../scripts/local-server.js'
import { runtimeLimits } from '../scripts/runtime.js'
import { raceClock } from './grid.js'

const json = 'application/json'
const body = JSON.stringify(newReport())

async function fixture(t, options = {}, factory) {
  const entries = []
  const { server, url } = await localServer({ receiveReport: entry => entries.push(entry), ...options }, factory)
  t.after(() => server.close())
  function open(headers, method = 'POST', path = reportPath) {
    return request(url + path, { method, headers: { origin: url, 'content-type': json, ...headers } })
  }
  async function status(req) {
    const [res] = await once(req, 'response')
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.equal(res.headers.location, undefined)
    for await (const chunk of res) assert.fail('Unexpected response body of ' + chunk.length + ' bytes')
    return res.statusCode
  }
  function post(data = body, headers, method, path) {
    const req = open(headers, method, path)
    const pending = status(req)
    if (Array.isArray(data)) {
      for (const part of data) req.write(part)
      req.end()
    } else req.end(data)
    return pending
  }
  return { entries, open, post, server, status, url }
}

test('only the exact report schema enters the sink, once and in canonical order', async t => {
  const { entries, post } = await fixture(t)
  const sample = { ...newReport(), mode: 'online', seconds: 92, padDrops: 1 }
  const reversed = JSON.stringify(Object.fromEntries(Object.entries(sample).reverse()))
  assert.equal(await post([reversed.slice(0, 12), reversed.slice(12).padEnd(reportBytes - 12)], {
    'content-type': json + '; charset=UTF-8', 'sec-fetch-site': 'same-origin',
  }), 204)
  assert.equal(JSON.stringify(entries), JSON.stringify([{ turboTails: sample, build: 'development' }]))
  for (const invalid of ['', '{', 'null', '[]', '{}', JSON.stringify({ ...sample, name: 'invalid' }),
    JSON.stringify({ ...sample, input: 'other' }), JSON.stringify({ ...sample, uses: -1 })])
    assert.equal(await post(invalid), 400)
  for (const type of ['text/plain', 'application/jsonp', json + ';charset=utf-16'])
    assert.equal(await post(body, { 'content-type': type }), 415)
  assert.equal(await post(body, { 'content-encoding': 'gzip' }), 415)
  assert.equal(await post(body.padEnd(reportBytes + 1)), 413)
  assert.equal(await post([body.padEnd(reportBytes), ' ']), 413)
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT']) assert.equal(await post('', {}, method), 404)
  assert.equal(await post(body, {}, 'POST', reportPath + '?extra'), 404)
  assert.equal(entries.length, 1)
})

test('reports require the browser origin and preserve the public authority through HTTPS termination', async t => {
  const siteOrigin = 'https://race.example'
  const { entries, post, url, open, status } = await fixture(t, { siteOrigin })
  const missing = open()
  missing.removeHeader('origin')
  assert.equal(await status(missing.end(body)), 403)
  for (const origin of ['null', siteOrigin, url + '/', url.replace('http:', 'https:')])
    assert.equal(await post(body, { origin }), 403)
  assert.equal(await post(body, { 'sec-fetch-site': 'same-site' }), 403)
  const proxy = { host: 'play.example', origin: 'https://play.example', 'x-forwarded-proto': 'https' }
  assert.equal(await post(body, proxy), 204)
  assert.equal(await post(body, { host: 'race.example', origin: siteOrigin }), 204)
  assert.equal(await post(body, { ...proxy, origin: 'http://play.example' }), 403)
  assert.equal(await post(body, { ...proxy, origin: siteOrigin, 'x-forwarded-host': 'race.example' }), 403)
  assert.equal(entries.length, 2)
})

test('minute slots expire independently and neither rejected uploads nor limits cross listeners', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { post } = await fixture(t, { clientReportsPerMinute: 2 })
  assert.equal(await post(), 204)
  now = 1500
  assert.equal(await post(), 204)
  now = 59999
  assert.equal(await post(), 429)
  now++
  assert.equal(await post(), 204)
  assert.equal(await post(), 429)
  now += 1500
  assert.equal(await post(), 204)
  const other = await fixture(t, { clientReportsPerMinute: 1 })
  assert.equal(await other.post('{'), 400)
  assert.equal(await other.post(), 429)
  const off = await fixture(t, { clientReportsPerMinute: 0 })
  assert.equal(await off.post(), 404)
  assert.deepEqual(off.entries, [])
  assert.match(await (await fetch(off.url)).text(), /<html [^>]*data-no-reports/)
  assert.doesNotMatch(await (await fetch(other.url)).text(), /data-no-reports/)
})

test('a slow body has one deadline and aborting an upload returns its slot', { timeout: 5000 }, async t => {
  const { advance } = raceClock(t)
  const { open, post, status, server, entries } = await fixture(t, { clientReportSlots: 1, clientReportTimeoutMs: 100 })
  const started = once(server, 'request')
  const slow = open()
  const pending = status(slow)
  slow.write('{')
  await started
  assert.equal(await post(), 429)
  advance(99)
  slow.write(' ')
  advance(1)
  assert.equal(await pending, 408)
  const opened = once(server, 'request')
  const canceled = open()
  canceled.on('error', () => {})
  canceled.write('{')
  const [incoming] = await opened
  const aborted = once(incoming, 'aborted')
  canceled.destroy()
  await aborted
  assert.equal(await post(), 204)
  assert.equal(entries.length, 1)
})

test('a saturated, failing or stalled sink returns its slot without claiming success', { timeout: 5000 }, async t => {
  const { advance } = raceClock(t)
  const stalled = Promise.withResolvers()
  let calls = 0
  const { post } = await fixture(t, {
    clientReportSlots: 1, clientReportTimeoutMs: 100,
    receiveReport() {
      if (++calls === 1) return false
      if (calls === 2) throw Error('offline')
      if (calls === 3) {
        stalled.resolve()
        return new Promise(() => {})
      }
    },
  })
  assert.equal(await post(), 503)
  assert.equal(await post(), 503)
  const pending = post()
  await stalled.promise
  assert.equal(await post(), 429)
  advance(100)
  assert.equal(await pending, 503)
  assert.equal(await post(), 204)
})

test('HTTP/2 rejects an oversized stream without closing the game connection', { timeout: 5000 }, async t => {
  const { entries, url } = await fixture(t, {}, ({ receiveReport }) =>
    createServer(serve(undefined, undefined, runtimeLimits(), receiveReport)))
  const session = connect(url)
  t.after(() => session.destroy())
  async function send(data, origin = url, partial = false) {
    const stream = session.request({ ':path': reportPath, ':method': 'POST', 'content-type': json, origin })
    const response = once(stream, 'response')
    const closed = once(stream, 'close')
    stream.resume()
    if (partial) stream.write(data)
    else stream.end(data)
    const [headers] = await response
    await closed
    return headers[':status']
  }
  assert.equal(await send(body.padEnd(reportBytes + 1), url, true), 413)
  assert.equal(await send(body, 'https://other.example'), 403)
  assert.equal(await send(body), 204)
  assert.equal(entries.length, 1)
})
