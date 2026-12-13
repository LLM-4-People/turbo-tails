import { execFileSync, fork } from 'node:child_process'
import { on, once } from 'node:events'
import { readFileSync, readdirSync } from 'node:fs'
import { cpus } from 'node:os'
import { ioReading, ioReport, memoryRollup } from './capacity-metrics.js'

const retries = 3

// Each thread has its own list of direct children. Read only this browser
// tree. A PID alone is not a stable identity, even in one measurement.
function tree(pid, birth) {
  const entries = new Map()
  function visit(id, parent) {
    if (entries.has(id)) return
    const base = '/proc/' + id
    const stat = readFileSync(base + '/stat', 'utf8')
    // Skip the entire parenthesized comm field. It can include ')' or spaces.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    if (id === pid && (fields[0] === 'Z' || (birth && fields[19] !== birth)))
      throw Error('Benchmark root exited')
    if (parent && +fields[1] !== parent) return
    if (id === process.pid) throw Error('Sampler inside measured tree')
    const ticks = +fields[11] + +fields[12] + +fields[13] + +fields[14]
    entries.set(id, { birth: fields[19], ticks, zombie: fields[0] === 'Z' })
    for (const tid of readdirSync(base + '/task')) {
      const children = readFileSync(base + '/task/' + tid + '/children', 'utf8')
      for (const child of children.match(/\d+/g) ?? []) visit(+child, id)
    }
  }
  for (let attempt = 0; ; attempt++) {
    entries.clear()
    try {
      visit(pid)
      return entries
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error
      if (error.path === '/proc/' + pid + '/stat') throw Error('Benchmark root exited')
      if (attempt >= retries) throw Error('Unstable browser process tree', { cause: error })
    }
  }
}

function snapshot(pid, birth, phase) {
  let processes = tree(pid, birth)
  for (let attempt = 0; ; attempt++) {
    let rss = 0, privateRss = 0
    const end = phase === 'stop' && activity(processes)
    for (const [id, { zombie }] of processes) {
      if (zombie) continue
      try {
        const memory = memoryRollup(readFileSync('/proc/' + id + '/smaps_rollup', 'utf8'))
        rss += memory?.rssBytes
        privateRss += memory?.privateBytes
      } catch {
        rss = privateRss = NaN
      }
    }
    // Time the activity window inside the two expensive page-table walks.
    // Retry either boundary if a child changed during its memory sample.
    if (phase) {
      const next = tree(pid, birth)
      if (next.size !== processes.size || [...next].some(([id, p]) => processes.get(id)?.birth !== p.birth)) {
        if (attempt >= retries) throw Error('Unstable browser process tree')
        processes = next
        continue
      }
      return { processes, rss, privateRss, ...(end || activity(next)) }
    }
    return { processes, rss, privateRss, time: performance.now() }
  }
}

// Both I/O and CPU (utime + stime + cutime + cstime) include reaped
// children. Difference whole-tree totals at stable endpoints, never
// accumulate a child's counters again after its parent has reaped it.
function activity(processes) {
  const time = performance.now()
  let ticks = 0
  for (const info of processes.values()) ticks += info.ticks
  return { time, ticks, io: ioReading(processes.keys()) }
}

function windowSampler(pid, birth, intervalMs, tickRate, logicalCpus) {
  const start = process.cpuUsage()
  const seen = new Set()
  let first, last, samples = 0, peakProcesses = 0, observerElapsedMs = 0
  let rss = 0, privateRss = 0, peakRssBytes = 0, peakPrivateRssBytes = 0
  function sample(phase) {
    const before = performance.now()
    const row = snapshot(pid, birth, phase)
    first ??= row
    for (const [id, p] of row.processes) seen.add(id + '/' + p.birth)
    peakProcesses = Math.max(peakProcesses, row.processes.size)
    peakRssBytes = Math.max(peakRssBytes, row.rss)
    peakPrivateRssBytes = Math.max(peakPrivateRssBytes, row.privateRss)
    if (last) {
      const half = (row.time - last.time) / 2
      rss += half * (row.rss + last.rss)
      privateRss += half * (row.privateRss + last.privateRss)
    }
    last = row
    samples++
    observerElapsedMs += performance.now() - before
  }
  sample('start')
  let failure
  const timer = setInterval(() => {
    try { sample() } catch (error) {
      clearInterval(timer)
      failure = error
    }
  }, intervalMs)
  return () => {
    clearInterval(timer)
    if (failure) throw failure
    sample('stop')
    const elapsed = last.time - first.time
    const cpuMs = (last.ticks - first.ticks) * 1000 / tickRate
    if (!(cpuMs >= 0 && elapsed > 0)) throw Error('Inconsistent process accounting')
    const cpuPctOfOneCore = 100 * cpuMs / elapsed
    const io = ioReport(last.io, first.io) ?? {}
    if (Object.values(io).some(n => n < 0)) throw Error('Inconsistent process I/O')
    const { user, system } = process.cpuUsage(start)
    return {
      event: 'result', seconds: elapsed / 1000, samples, intervalMs, logicalCpus,
      observerCpuMs: (user + system) / 1000, observerElapsedMs, server: null,
      client: {
        pid, processesSeen: seen.size, peakProcesses, finalProcesses: last.processes.size,
        cpuMs, cpuPctOfOneCore, cpuPctOfMachine: cpuPctOfOneCore / logicalCpus,
        avgRssBytes: Number.isFinite(rss) ? Math.round(rss / elapsed) : null,
        avgPrivateRssBytes: Number.isFinite(privateRss) ? Math.round(privateRss / elapsed) : null,
        peakRssBytes: Number.isFinite(peakRssBytes) ? peakRssBytes : null,
        peakPrivateRssBytes: Number.isFinite(peakPrivateRssBytes) ? peakPrivateRssBytes : null,
        ioReadBytes: io.syscallReadBytes ?? null, ioWriteBytes: io.syscallWriteBytes ?? null,
        diskReadBytes: io.storageReadBytes ?? null, diskWriteBytes: io.storageWriteBytes ?? null,
        // procfs has no portable per-process commit, physical I/O count or
        // GPU usage. A software WebGL renderer still consumes measured CPU.
        avgPrivateBytes: null, peakPrivateBytes: null, diskReadOps: null, diskWriteOps: null,
        gpuPctByEngine: null, gpuPctSum: null,
        avgGpuSharedBytes: null, peakGpuSharedBytes: null,
        avgGpuDedicatedBytes: null, peakGpuDedicatedBytes: null,
        avgGpuCommittedBytes: null, peakGpuCommittedBytes: null,
      },
    }
  }
}

// Walking memory maps is relatively costly. Isolate it from both Chrome and
// the loopback server, and leave this process idle between sampling windows.
function observer(pid, intervalMs) {
  process.on('disconnect', () => process.exit())
  // Resolve the host user-space tick rate once, outside every measurement.
  const tickRate = Number(execFileSync('getconf', ['CLK_TCK']))
  const logicalCpus = cpus().length
  if (!(tickRate > 0 && logicalCpus > 0)) throw Error('Missing Linux CPU clock information')
  const birth = tree(pid).get(pid).birth
  let stop
  process.on('message', command => {
    try {
      if (command === 'start') {
        stop = windowSampler(pid, birth, intervalMs, tickRate, logicalCpus)
        process.send({ event: 'started' })
      } else process.send(stop())
    } catch (error) {
      process.send({ error: error.message })
    }
  })
  process.send({ event: 'ready' })
}

export async function linuxMeter(pid, intervalMs = 1000) {
  if (process.platform !== 'linux') throw Error('Linux telemetry requires procfs')
  if (!Number.isSafeInteger(pid) || pid <= 0) throw RangeError('Invalid ClientPid')
  if (!Number.isInteger(intervalMs) || intervalMs < 100 || intervalMs > 60000)
    throw RangeError('Invalid IntervalMs')
  if (pid === process.pid) throw Error('Sampler inside measured tree')
  const child = fork(new URL(import.meta.url), ['--observer', pid, intervalMs], { execArgv: [] })
  const replies = on(child, 'message', { close: ['exit'] })
  let measuring = false, closing
  function close() {
    if (closing) return closing
    closing = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'exit')
    if (child.connected) child.kill()
    return closing
  }
  async function receive(action) {
    if (closing) throw Error('Linux sampler closed')
    if (action === 'start' && measuring) throw Error('Linux sampler already started')
    if (action === 'stop' && !measuring) throw Error('Linux sampler not started')
    measuring = action === 'start'
    try {
      if (action) child.send(action)
      const { value, done } = await replies.next()
      if (done) throw Error('Linux sampler exited')
      if (value[0].error) throw Error(value[0].error)
      return value[0]
    } catch (error) {
      await close()
      throw error
    }
  }
  await receive()
  return { start: () => receive('start'), stop: () => receive('stop'), close }
}

if (process.send && process.argv[2] === '--observer') {
  try { observer(+process.argv[3], +process.argv[4]) }
  catch (error) { process.send({ error: error.message }) }
}
