import { readFileSync, readdirSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Snapshot both ends synchronously. A late socket update while waiting
// for the authority's memory report must not extend the measured window.
export function measureCadence(clients, firstSequence) {
  const initial = clients.map(player => player.tick)
  return (sequence, seconds) => {
    const inputs = sequence - firstSequence
    let ticks = Infinity
    for (let i = 0; i < initial.length; i++)
      ticks = Math.min(ticks, clients[i].tick - initial[i])
    return {
      inputs: inputs * initial.length,
      inputHz: +(inputs / seconds).toFixed(2),
      minTicksPerSecond: +(ticks / seconds).toFixed(2),
    }
  }
}

export function cpuReport(wallMs, { user, system }) {
  const wallUs = Math.round(wallMs * 1000)
  const cpuTotalUs = user + system
  return {
    wallUs, cpuUserUs: user, cpuSystemUs: system, cpuTotalUs,
    cpuPctOfOneCore: +(100 * cpuTotalUs / wallUs).toFixed(1),
  }
}

// Only the server's loopback WebSockets connect here. Net socket counters
// include WebSocket headers, masking and control traffic. They exclude IP
// and TCP headers and retransmits. No TLS or static downloads in this test.
export function socketBytes(sockets, baseline) {
  let receivedBytes = 0, sentBytes = 0
  for (const socket of sockets) {
    receivedBytes += socket.bytesRead
    sentBytes += socket.bytesWritten
  }
  return {
    receivedBytes: receivedBytes - (baseline?.receivedBytes ?? 0),
    sentBytes: sentBytes - (baseline?.sentBytes ?? 0),
  }
}

function counters(text) {
  const fields = {}
  for (const [, name, value] of text.matchAll(/^(\w+):\s+(\d+)/gm)) fields[name] = Number(value)
  return fields
}

// Linux storage counters omit page-cache hits. Logical syscall bytes can
// include cache hits, sockets, pipes and /proc itself. Startup I/O also
// includes reaped children. Missing counters are unavailable, never zero.
export function ioReading(pids = ['self']) {
  if (process.platform !== 'linux') return null
  try {
    let total
    for (const pid of pids) {
      const reading = counters(readFileSync('/proc/' + pid + '/io', 'utf8'))
      if (!total) total = reading
      else for (const key in total) total[key] += reading[key]
    }
    return total ?? null
  } catch {
    return null
  }
}

export function ioReport(end, start) {
  if (!end || start === null) return null
  function delta(key) {
    const before = start ? start[key] : 0
    if (!Number.isFinite(before) || !Number.isFinite(end[key])) return null
    return end[key] - before
  }
  return {
    storageReadBytes: delta('read_bytes'),
    storageWriteBytes: delta('write_bytes'),
    cancelledWriteBytes: delta('cancelled_write_bytes'),
    syscallReadBytes: delta('rchar'),
    syscallWriteBytes: delta('wchar'),
  }
}

export function memoryRollup(text) {
  const { Rss, Private_Clean, Private_Dirty } = counters(text)
  if (![Rss, Private_Clean, Private_Dirty].every(Number.isFinite)) return null
  return { rssBytes: Rss * 1024, privateBytes: (Private_Clean + Private_Dirty) * 1024 }
}

// Run the page-table walk in the load generator, outside the race process.
export async function memoryReading(pid) {
  if (process.platform !== 'linux') return null
  try {
    return memoryRollup(await readFile('/proc/' + pid + '/smaps_rollup', 'utf8'))
  } catch {
    return null
  }
}

export function memoryReport(readings, fallbackRss) {
  function summarize(values) {
    values.sort((a, b) => a - b)
    const middle = values.length >> 1
    return {
      medianBytes: (values[middle] + values[(values.length - 1) >> 1]) / 2,
      meanBytes: values.reduce((sum, value) => sum + value, 0) / values.length,
      peakBytes: values.at(-1),
    }
  }
  const valid = readings.filter(Boolean)
  return {
    samples: valid.length || fallbackRss.length,
    rss: summarize(valid.length ? valid.map((r) => r.rssBytes) : fallbackRss),
    private: valid.length ? summarize(valid.map((r) => r.privateBytes)) : null,
  }
}

export function cacheBytes(cache) {
  if (!cache) return 0
  try {
    return statSync(cache, { throwIfNoEntry: false })?.size ?? 0
  } catch {
    // The authority can run even if its cache directory is inaccessible.
    return null
  }
}

// Logical file sizes. The art directory is part of public. Compiled page,
// worker and stylesheet bytes stay in memory and are counted separately.
export function serverFiles(cache, cacheBeforeBytes, compiledBytes) {
  function tree(dir, omit) {
    let total = 0
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isFile()) total += statSync(path).size
      else if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== omit)
        total += tree(path)
    }
    return total
  }
  const nodeExecutableBytes = statSync(process.execPath).size
  const cacheAfterBytes = cacheBytes(cache)
  if (!cache) {
    const entry = fileURLToPath(import.meta.resolve('#release'))
    return {
      releaseBytes: tree(dirname(entry)), serverEntryBytes: statSync(entry).size,
      dependencyBytes: 0, nodeExecutableBytes, cacheBeforeBytes, cacheAfterBytes,
    }
  }
  const root = join(import.meta.dirname, '..')
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  let dependencyBytes = 0
  for (const [name, pkg] of Object.entries(lock.packages)) {
    if (!name || pkg.dev) continue
    const dir = join(root, name)
    if (statSync(dir, { throwIfNoEntry: false })?.isDirectory()) dependencyBytes += tree(dir)
  }
  const artBytes = tree(join(root, 'public/art'))
  return {
    publicBytes: artBytes + tree(join(root, 'public'), 'art'),
    artBytes, compiledBytes, staticBytes: compiledBytes + artBytes,
    serverEntryBytes: statSync(join(root, 'server.js')).size,
    dependencyBytes, nodeExecutableBytes, cacheBeforeBytes, cacheAfterBytes,
  }
}
