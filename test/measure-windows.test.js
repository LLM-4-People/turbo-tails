import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { linuxMeter } from '../scripts/linux-meter.js'
import { windowsMeter } from '../scripts/windows-meter.js'

const file = new URL(import.meta.url)
const spawnWorker = (role) => fork(file, ['--meter-worker', role], { windowsHide: true, execArgv: [] })

// Both roots have a child. The client delegates to its child and the server
// works directly. Counting either tree incorrectly changes the measured RSS.
async function worker(role) {
  process.on('disconnect', () => process.exit())
  if (process.platform === 'linux') process.title = 'meter ) ' + role
  if (role !== 'leaf') {
    const leaf = spawnWorker('leaf')
    await once(leaf, 'message')
    if (role === 'client') {
      process.on('message', (request) => {
        if (request !== 'retire') return leaf.send(request)
        leaf.once('exit', () => process.send('retired'))
        leaf.kill()
      })
      leaf.on('message', (result) => {
        process.send({ ...result, rss: result.rss + process.memoryUsage.rss() })
      })
    }
  }
  if (role !== 'client') process.on('message', work)
  process.send('ready')
}

function work() {
  const start = process.cpuUsage()
  const bytes = readFileSync(file)
  let cpuMs, checksum = 0
  do {
    for (const byte of bytes) checksum = (checksum + byte) & 65535
    const { user, system } = process.cpuUsage(start)
    cpuMs = (user + system) / 1000
  } while (cpuMs < 80)
  process.send({ rss: process.memoryUsage.rss(), cpuMs, read: bytes.length, checksum })
}

function checkTarget(report, target, worker, count) {
  assert.equal(target.processesSeen, count)
  assert.equal(target.finalProcesses, count)
  assert.equal(target.peakProcesses, count)
  // Both platforms report CPU times in scheduler ticks. Allow for IPC and rounding.
  assert.ok(Math.abs(target.cpuMs - worker.cpuMs) < 50)
  assert.ok(Math.abs(target.cpuPctOfOneCore - target.cpuMs / (10 * report.seconds)) < 1e-6)
  assert.equal(target.cpuPctOfMachine, target.cpuPctOfOneCore / report.logicalCpus)
  assert.ok(Math.abs(target.peakRssBytes - worker.rss) < 8 * 1024 * 1024)
  assert.ok(target.avgPrivateRssBytes > 0 && target.avgPrivateRssBytes <= target.avgRssBytes)
  const linux = process.platform === 'linux'
  for (const key of ['Rss', 'PrivateRss', 'Private']) {
    const avg = target['avg' + key + 'Bytes']
    const peak = target['peak' + key + 'Bytes']
    if (linux && key === 'Private') assert.deepEqual([avg, peak], [null, null])
    else assert.ok(avg > 0 && avg <= peak)
  }
  assert.ok(target.ioReadBytes >= worker.read && target.ioWriteBytes > 0)
  for (const key of ['diskReadBytes', 'diskWriteBytes', 'diskReadOps', 'diskWriteOps'])
    if (linux && key.endsWith('Ops')) assert.equal(target[key], null)
    else assert.ok(Number.isInteger(target[key]) && target[key] >= 0)
  if (linux) assert.equal(target.gpuPctSum, null)
  if (target.gpuPctSum === null) assert.equal(target.gpuPctByEngine, null)
  else assert.equal(Object.values(target.gpuPctByEngine).reduce((a, b) => a + b, 0), target.gpuPctSum)
  for (const key of ['GpuShared', 'GpuDedicated', 'GpuCommitted']) {
    const avg = target['avg' + key + 'Bytes']
    const peak = target['peak' + key + 'Bytes']
    if (avg === null) assert.equal(peak, null)
    else assert.ok(avg >= 0 && avg <= peak)
  }
}

async function verify(t) {
  const linux = process.platform === 'linux'
  const children = [spawnWorker('client')]
  if (!linux) children.push(spawnWorker('server'))
  t.after(() => children.forEach((child) => child.kill()))
  await Promise.all(children.map((child) => once(child, 'message')))
  const [client, server] = children
  const factory = linux ? linuxMeter : windowsMeter
  await assert.rejects(factory(String(client.pid)), /Invalid ClientPid/)
  if (linux) {
    await assert.rejects(linuxMeter(client.pid, 0), /Invalid IntervalMs/)
    await assert.rejects(linuxMeter(process.pid), /inside measured tree/)
  } else await assert.rejects(windowsMeter(client.pid, client.pid), /distinct/)
  const meter = linux ? await linuxMeter(client.pid, 200) : await windowsMeter(client.pid, server.pid, 200)
  t.after(() => meter.close())
  await assert.rejects(meter.stop(), /not started/)
  await meter.start()
  await assert.rejects(meter.start(), /already started/)
  const replies = await Promise.all(children.map(async (child) => {
    const response = once(child, 'message')
    child.send('run')
    return (await response)[0]
  }))
  await wait(300)
  const report = await meter.stop()
  assert.equal(report.intervalMs, 200)
  assert.ok(report.seconds >= 0.3 && report.samples >= 3)
  assert.ok(report.observerCpuMs >= 0 && report.observerElapsedMs > 0)
  checkTarget(report, report.client, replies[0], 2)
  if (linux) assert.equal(report.server, null)
  else checkTarget(report, report.server, replies[1], 1)
  await meter.start()
  const idle = await meter.stop()
  for (const key of linux ? ['client'] : ['client', 'server']) {
    assert.equal(idle[key].pid, report[key].pid)
    assert.ok(idle[key].ioReadBytes < report[key].ioReadBytes)
  }
  await meter.start()
  if (linux) {
    // Before reaping, the leaf is counted directly. After reaping, only
    // its parent's totals include that activity. It must count once.
    const work = once(client, 'message')
    client.send('run')
    const [leaf] = await work
    const retired = once(client, 'message')
    client.send('retire')
    await retired
    const last = (await meter.stop()).client
    assert.equal(last.processesSeen, 2)
    assert.equal(last.finalProcesses, 1)
    assert.ok(Math.abs(last.cpuMs - leaf.cpuMs) < 50)
    assert.ok(last.ioReadBytes >= leaf.read && last.ioReadBytes < leaf.read * 2)
    await meter.start()
  }
  const gone = once(client, 'exit')
  client.kill()
  await gone
  await assert.rejects(meter.stop(), /Benchmark root exited/)
  await meter.close()
  await assert.rejects(meter.start(), /closed/)
}

if (process.argv[2] === '--meter-worker' && process.send) await worker(process.argv[3])
else test('client sampling isolates benchmark PIDs and resets each window', {
  skip: process.platform !== 'linux' && (process.platform !== 'win32' || process.arch !== 'x64'),
  timeout: 30000,
}, verify)
