import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { raceUrl } from '../public/network.js'
import { raceProtocol } from '../public/wire.js'
import {
  cpuReport, ioReport, measureCadence, memoryReading, memoryReport, socketBytes,
} from '../scripts/capacity-metrics.js'
import { localServer } from '../scripts/local-server.js'
import { capacityOptions, tuningFrom } from '../scripts/runtime.js'
import { hostGrid } from './grid.js'

test('the capacity seed is an optional uint32 independent of transport and live tuning', () => {
  const base = capacityOptions([])
  assert.ok(!Object.hasOwn(base, 'seed'))
  assert.deepEqual(capacityOptions(['--seed=0']), { ...base, seed: 0 })
  const expected = { ...base, compact: false, seed: 0xffffffff }
  const args = ['--json', '--seed=4294967295']
  assert.deepEqual(capacityOptions(args), expected)
  assert.deepEqual(capacityOptions(args.toReversed()), expected)
  assert.deepEqual(capacityOptions(['--release', ...args]), { ...expected, release: true })
  assert.deepEqual(capacityOptions([...args, '--release']), { ...expected, release: true })
  assert.throws(() => capacityOptions(['--release', '--release']), /--release/)
  for (const value of ['', '-1', '1.1', '4294967296', '1e6', '0xff'])
    assert.throws(() => capacityOptions(['--seed=' + value]), /SEED/)
  assert.throws(() => capacityOptions(['--seed=0', '--seed=1']), /--seed/)
  assert.deepEqual(tuningFrom({ SEED: '1', SEED_SOURCE: '1' }), {})
})

test('each local authority owns its race seeds, even when clients supply their own', async (t) => {
  let seed = 0
  const a = await hostGrid(t, { seedSource: () => seed++ })
  const b = await hostGrid(t, { seedSource: () => 43 })
  for (const [server, expected] of [[a, 0], [b, 43], [a, 1]]) {
    const host = await server.add({ type: 'host', options: { seed: 11 } })
    await host.next('lobby')
    host.send({ type: 'start', seed: 12 })
    assert.equal((await host.next('start')).seed, expected)
  }
})

test('sampling freezes the last input and each seat tick before delayed reports', async () => {
  const seats = [{ tick: 420 }, { tick: 299 }]
  const close = measureCadence(seats, 77)
  seats[0].tick += 122
  seats[1].tick += 119
  let sequence = 136
  const late = Promise.resolve().then(() => {
    sequence++
    for (const seat of seats) seat.tick += 4
  })
  const report = close(sequence, 2)
  await late
  assert.deepEqual(report, { inputs: 118, inputHz: 29.5, minTicksPerSecond: 59.5 })
  assert.deepEqual(Object.keys(seats[0]), ['tick'])
})

test('CPU and storage deltas preserve microseconds, cache activity and missing data', () => {
  assert.deepEqual(cpuReport(1.25, { user: 1500, system: 25 }), {
    wallUs: 1250, cpuUserUs: 1500, cpuSystemUs: 25, cpuTotalUs: 1525, cpuPctOfOneCore: 122,
  })
  const before = { read_bytes: 8192, write_bytes: 4096, cancelled_write_bytes: 0, rchar: 500, wchar: 10 }
  const end = { ...before, write_bytes: 8192, cancelled_write_bytes: 4096, rchar: 590 }
  assert.equal(ioReport(before).storageReadBytes, 8192)
  assert.deepEqual(ioReport(end, before), {
    storageReadBytes: 0, storageWriteBytes: 4096, cancelledWriteBytes: 4096,
    syscallReadBytes: 90, syscallWriteBytes: 0,
  })
  assert.equal(ioReport(null), null)
  assert.equal(ioReport(end, null), null)
  assert.equal(ioReport(end, {}).storageReadBytes, null)
  assert.equal(ioReport({}, before).storageWriteBytes, null)
})

test('RSS and private memory have independent distributions and a portable RSS fallback', async () => {
  const readings = [
    { rssBytes: 18, privateBytes: 4 }, null, { rssBytes: 10, privateBytes: 2 },
    { rssBytes: 11, privateBytes: 9 }, { rssBytes: 21, privateBytes: 3 },
  ]
  assert.deepEqual(memoryReport(readings, [99]), {
    samples: 4,
    rss: { medianBytes: 14.5, meanBytes: 15, peakBytes: 21 },
    private: { medianBytes: 3.5, meanBytes: 4.5, peakBytes: 9 },
  })
  assert.deepEqual(memoryReport([null], [14, 18, 10]), {
    samples: 3, rss: { medianBytes: 14, meanBytes: 14, peakBytes: 18 }, private: null,
  })
  assert.equal(await memoryReading(0), null)
})

test('server socket totals exclude the upgrade and include masking and control frames', async (t) => {
  const { server, host } = await localServer()
  const sockets = []
  server.on('connection', (socket) => sockets.push(socket))
  const ws = new WebSocket(raceUrl(host), raceProtocol)
  t.after(async () => {
    ws.terminate()
    server.close()
    await once(server, 'close')
  })
  await once(ws, 'open')
  const before = socketBytes(sockets)
  assert.ok(before.receivedBytes > 0 && before.sentBytes > 0)
  const pong = once(ws, 'pong')
  ws.ping('ping')
  await pong
  // Four payload bytes, two header bytes, and a four-byte client mask.
  assert.deepEqual(socketBytes(sockets, before), { receivedBytes: 10, sentBytes: 6 })
})
