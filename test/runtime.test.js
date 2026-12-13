import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { makeServer } from '../server.js'
import { capacityOptions, runtimeLimits, serverOptions, tuningFrom } from '../scripts/runtime.js'
import {
  closeCode,
  inputPeriodMs,
  inputThresholdMs,
  predictionTicks,
  raceUrl,
  stalledInputMs,
} from '../public/network.js'
import { gridSize, hz, maxRacers } from '../public/track.js'
import { hostGrid, raceClock } from './grid.js'

test('listener, benchmark and server resolve the same tuning without sharing listener settings', () => {
  const defaults = runtimeLimits()
  assert.ok(Object.isFrozen(defaults))
  assert.equal(defaults.clientReportsPerMinute, 60)
  const env = {
    PORT: '0',
    HOST: '::1',
    INVITE_ORIGIN: 'http://192.168.1.5',
    SITE_ORIGIN: 'https://kart.example',
    MAX_ROOMS: '2',
    CLIENT_REPORTS_PER_MINUTE: '0',
    GZIP_LEVEL: '0',
    UNRELATED: 'ignored',
  }
  const { host, port, inviteOrigin, siteOrigin, ...options } = serverOptions(env)
  assert.equal(host, env.HOST)
  assert.equal(port, 0)
  assert.equal(inviteOrigin, env.INVITE_ORIGIN)
  assert.equal(siteOrigin, env.SITE_ORIGIN)
  assert.deepEqual(tuningFrom({ ...env, TLS_KEY: 'unused' }), options)
  assert.deepEqual(runtimeLimits(options), { ...defaults, maxRooms: 2, gzipLevel: 0, clientReportsPerMinute: 0 })
  assert.equal(serverOptions({}).port, 3000)
  assert.equal(serverOptions({}).host, '0.0.0.0')
  assert.equal(raceUrl('localhost:3000'), 'ws://localhost:3000/race')
  assert.equal(raceUrl('[::1]:443', 'https:'), 'wss://[::1]:443/race')
  assert.equal(inputThresholdMs, 32)
  assert.equal(Math.ceil(inputPeriodMs), 34)
})

test('invalid settings fail before creating sockets, timers or loading a partial TLS pair', () => {
  for (const PORT of ['', ' ', '-1', '1.5', '1e3', '65536'])
    assert.throws(() => serverOptions({ PORT }), /PORT/)
  for (const HOST of ['', ' ', 'http://localhost', 'localhost:1234', '127.0.0.256'])
    assert.throws(() => serverOptions({ HOST }), /HOST/)
  assert.throws(() => serverOptions({ TLS_KEY: 'unused' }), /TLS_KEY and TLS_CERT/)
  assert.throws(() => makeServer({ cert: 'unused' }), /TLS_KEY and TLS_CERT/)
  assert.throws(() => makeServer({ maxRoom: 1 }), /maxRoom/)
  for (const [name, value] of [
    ['MAX_ROOMS', 0],
    ['MAX_PAYLOAD_BYTES', '1.5'],
    ['MESSAGE_BURST', NaN],
    ['CLIENT_REPORTS_PER_MINUTE', -1],
    ['CLIENT_REPORT_SLOTS', 0],
    ['CLIENT_REPORT_TIMEOUT_MS', 0],
    ['PING_MS', 2 ** 31],
    ['STALE_INPUT_MS', stalledInputMs],
    ['SNAPSHOT_TICKS', predictionTicks],
    ['GZIP_LEVEL', 10],
    ['BROTLI_QUALITY', 12],
    ['PREVIEW_CACHE_ENTRIES', 0],
  ])
    assert.throws(() => makeServer(tuningFrom({ [name]: value })), new RegExp(name))
  assert.throws(() => makeServer({ skipUpdateBytes: 2, maxBufferedBytes: 1 }), /SKIP_UPDATE_BYTES/)
})

test('capacity arguments preserve both transports and enforce the shared grid and timer bounds', () => {
  assert.deepEqual(capacityOptions([]), {
    compact: true, rooms: 4, seats: 2, racers: gridSize, seconds: 15, warmup: 5, timeoutMs: 80000,
  })
  const largest = String(maxRacers)
  const run = capacityOptions(['2', largest, '2', '0', largest, '--json'])
  assert.equal(run.compact, false)
  assert.equal(run.seats, maxRacers)
  for (const args of [['1', '5', '2', '0', '4'], ['1', '1', '1'], ['0'], ['1', '1', '2147484']])
    assert.throws(() => capacityOptions(args))
})

test('concurrent authorities isolate room limits, message budgets and tick cadence', { timeout: 5000 }, async (t) => {
  const { advance } = raceClock(t)
  const single = await hostGrid(t, { maxRooms: 1, messageBurst: 1 })
  const open = await hostGrid(t, { maxRooms: 2, snapshotTicks: 1 })
  const first = await single.add({ type: 'host' })
  const second = await open.add({ type: 'host' })
  for (const driver of [first, second]) assert.equal((await driver.next('identity')).id, 1)
  const denied = await single.add({ type: 'host' })
  assert.equal((await denied.next('error')).error, 'Serveur complet')
  const admitted = await open.add({ type: 'host' })
  assert.equal((await admitted.next('identity')).id, 2)
  const closed = once(first.ws, 'close')
  first.send({ type: 'start' })
  assert.equal((await closed)[0], closeCode.policy)
  second.send({ type: 'start' })
  await second.next('start')
  const stepMs = Math.ceil(1000 / hz)
  advance(stepMs)
  const a = await second.next('state')
  advance(stepMs)
  assert.equal((await second.next('state')).tick, a.tick + 1)
})
