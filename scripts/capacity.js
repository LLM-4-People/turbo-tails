// node scripts/capacity.js [rooms] [online seats per room] [sample seconds] [warmup seconds] [racers per room] [--json] [--seed=N] [--release]
// Each run starts an isolated loopback authority. Clients use its real lobby,
// input and race protocols, outside the process whose CPU and RSS we report.
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import {
  cacheBytes, cpuReport, ioReading, ioReport, measureCadence, memoryReading, memoryReport, serverFiles, socketBytes,
} from './capacity-metrics.js'

const mb = (bytes) => +(bytes / 1e6).toFixed(1)

async function runAuthority({ seed, release, tuning }) {
  const { localServer } = await import('./local-server.js')
  let makeServer, client
  if (release) makeServer = (await import('#release')).makeServer
  else client = await (await import('./client.js')).buildClient()
  let next = seed
  const seedSource = seed === undefined ? undefined : () => next++ >>> 0
  const { host, server } = await localServer({ ...tuning, client, seedSource }, makeServer)
  const sockets = []
  server.on('connection', (socket) => sockets.push(socket))
  process.on('disconnect', () => process.exit())
  // Cumulative Node process CPU and elapsed time through listening. Compiler
  // child CPU is excluded. The race window excludes startup and warmup.
  const startup = {
    ...cpuReport(performance.now(), process.cpuUsage()),
    io: ioReport(ioReading()),
    rssBytes: process.memoryUsage.rss(),
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
  }
  let compiledBytes = 0
  if (client) for (const bytes of client.values()) compiledBytes += bytes.byteLength
  process.send({ host, startup, compiledBytes })
  const [{ sampleMs }] = await once(process, 'message')
  const rss = [process.memoryUsage.rss()]
  const samples = sampleMs && setInterval(() => rss.push(process.memoryUsage.rss()), sampleMs)
  const before = socketBytes(sockets)
  const io = ioReading()
  const cpu = process.cpuUsage()
  const loop = performance.eventLoopUtilization()
  const start = performance.now()
  await once(process, 'message')
  const wallMs = performance.now() - start
  const delta = process.cpuUsage(cpu)
  const { utilization } = performance.eventLoopUtilization(loop)
  const traffic = socketBytes(sockets, before)
  clearInterval(samples)
  rss.push(process.memoryUsage.rss())
  process.send({
    ...cpuReport(wallMs, delta),
    eventLoopBusyPct: +(100 * utilization).toFixed(1),
    io: ioReport(ioReading(), io),
    socket: { count: sockets.length, ...traffic },
    socketBeforeSample: before,
    rss,
  })
}

async function measure(argv) {
  // The load generator owns client dependencies. Loading these in the
  // child would charge a second copy of the game to the standalone host.
  const { WebSocket } = await import('ws')
  const { cars, circuits, hz, pilots } = await import('../public/track.js')
  const { raceProtocol, textProtocol, createPacketReader } = await import('../public/wire.js')
  const { createInputEncoder } = await import('../public/command.js')
  const { inputPeriodMs, raceUrl } = await import('../public/network.js')
  const { capacityOptions, memorySampleMs, tuningFrom } = await import('./runtime.js')
  const { deliveryCache } = await import('./delivery.js')
  const { compact, rooms, seats, seconds, warmup, racers, timeoutMs, seed, release } = capacityOptions(argv)
  const cache = release ? null : deliveryCache(true)
  const cacheBefore = cacheBytes(cache)
  const options = { seed, release, tuning: tuningFrom(process.env) }
  const child = fork(new URL(import.meta.url), ['--authority', JSON.stringify(options)])
  const clients = [],
    gaps = [],
    ages = [],
    sent = []
  let timer, sampleTimer,
    measuring = false,
    seq = 0,
    bytes = 0,
    inputBytes = 0
  const failure = Promise.withResolvers()
  child.once('exit', () => failure.reject(Error('Benchmark server exited')))
  const timeout = setTimeout(
    () => failure.reject(Error('Timed out waiting for race traffic')),
    timeoutMs
  )

  async function run() {
    const [{ host, startup, compiledBytes }] = await once(child, 'message')
    const idle = await memoryReading(child.pid)
    const readings = []
    const sample = () => readings.push(memoryReading(child.pid))
    const roomSeeds = []
    const url = raceUrl(host)
    const protocol = compact ? raceProtocol : textProtocol
    const encodeInput = createInputEncoder()
    const underway = Promise.withResolvers()
    let warming = 0
    function join(room, index, code) {
      const ws = new WebSocket(url, protocol)
      const readPacket = createPacketReader()
      const state = { ws, phase: room + index, ready: false }
      clients.push(state)
      ws.on('error', failure.reject)
      ws.on('close', () => failure.reject(Error('Unexpected player disconnect')))
      ws.on('open', () => {
        const message = code
          ? { type: 'join', code }
          : { type: 'host', options: { circuit: room % circuits.length, power: 1, laps: 3, racers } }
        message.linked = compact
        message.profile = { skin: index % pilots.length, car: (room + index) % cars.length }
        ws.send(JSON.stringify(message))
      })
      ws.on('message', (data, binary) => {
        const now = performance.now()
        const m = readPacket(data, binary)
        if (m.type === 'error' || m.done) {
          failure.reject(Error(m.error || 'Race finished. Shorten the sample.'))
          return
        }
        if (m.type === 'lobby' && !index) {
          if (m.members.length === 1) {
            // Pace room creation by server admission, including its actual
            // room limit. A typo cannot open thousands of sockets at once.
            if (seed === undefined && room + 1 < rooms) join(room + 1, 0)
            for (let i = 1; i < seats; i++) join(room, i, m.code)
          }
          if (m.members.length === seats) ws.send(JSON.stringify({ type: 'start' }))
        }
        if (m.type === 'start') {
          state.slot = m.slot
          if (!index) {
            roomSeeds[room] = m.seed
            // Seed order must follow room order even when joins race.
            if (seed !== undefined && room + 1 < rooms) join(room + 1, 0)
          }
        }
        if (m.type !== 'state') return
        if (binary !== compact) return failure.reject(Error('Unexpected race update format'))
        if (m.cars.length !== racers) {
          failure.reject(Error('Expected ' + racers + ' racers but got ' + m.cars.length))
          return
        }
        if (!state.ready && m.tick >= warmup * hz) {
          state.ready = true
          if (++warming === rooms * seats) underway.resolve()
        }
        state.tick = m.tick
        if (measuring) {
          bytes += data.byteLength
          gaps.push(now - state.last)
          // Age of the latest acknowledged input when the update arrives.
          // Includes scheduling and transport in both directions.
          const ack = m.ack?.[state.slot]
          if (sent[ack] !== undefined) ages.push(now - sent[ack])
        }
        state.last = now
      })
    }
    join(0, 0)
    timer = setInterval(
      () => {
        sent[++seq] = performance.now()
        for (const { ws, phase, slot } of clients) {
          if (slot === undefined) continue
          const steer = Math.sin(seq / 18 + phase) * 0.44
          const input = {
            steer,
            gas: 1,
            brake: false,
            drift: steer > 0.4,
            use: (seq + phase) % 41 === 0,
          }
          const message = encodeInput(seq, input, compact)
          if (measuring) inputBytes += message.length
          ws.send(message)
        }
      },
      Math.ceil(inputPeriodMs)
    )
    await underway.promise
    const cadence = measureCadence(clients, seq)
    child.send({ sampleMs: idle ? 0 : memorySampleMs })
    if (idle) {
      sample()
      sampleTimer = setInterval(sample, memorySampleMs)
    }
    const start = performance.now()
    measuring = true
    await wait(seconds * 1000, undefined, { ref: false })
    measuring = false
    const elapsed = (performance.now() - start) / 1000
    clearInterval(timer)
    const { inputs, inputHz, minTicksPerSecond } = cadence(seq, elapsed)
    child.send('stop')
    clearInterval(sampleTimer)
    const [{ rss, ...usage }] = await once(child, 'message')
    const memory = memoryReport(await Promise.all(readings), rss)
    const p95 = (values) => {
      if (!values.length) throw Error('No acknowledged updates')
      values.sort((a, b) => a - b)
      return +values[Math.ceil(values.length * 0.95) - 1].toFixed(1)
    }
    return {
      protocol: compact ? raceProtocol : 'json',
      rooms,
      seats,
      racers,
      botsPerRoom: racers - seats,
      seconds: +elapsed.toFixed(2),
      warmup,
      seed, roomSeeds, release: !!release,
      platform: process.platform,
      node: process.version,
      gpu: { applicable: false, reason: 'CPU-only Node.js authority' },
      startup: { ...startup, idle },
      files: serverFiles(cache, cacheBefore, compiledBytes),
      idleMB: mb(startup.rssBytes),
      memory: { intervalMs: memorySampleMs, ...memory },
      peakMB: mb(memory.rss.peakBytes),
      ...usage,
      inputHz,
      minTicksPerSecond,
      updatesPerSecond: +(gaps.length / clients.length / elapsed).toFixed(2),
      p95GapMs: p95(gaps),
      p95AckAgeMs: p95(ages),
      // Client-observed payloads and server socket deltas have independent
      // boundaries. An in-flight packet can land in only one window.
      payload: { inputs, inputBytes, updates: gaps.length, stateBytes: bytes },
      inputMbpsTotal: +((8 * inputBytes) / elapsed / 1e6).toFixed(3),
      payloadKbpsEach: +((8 * bytes) / clients.length / elapsed / 1e3).toFixed(1),
      payloadMbpsTotal: +((8 * bytes) / elapsed / 1e6).toFixed(3),
    }
  }
  try {
    console.log(JSON.stringify(await Promise.race([run(), failure.promise])))
  } finally {
    clearTimeout(timeout)
    clearInterval(timer)
    clearInterval(sampleTimer)
    for (const { ws } of clients) ws.terminate()
    child.kill()
  }
}

if (process.argv[2] === '--authority' && process.send)
  await runAuthority(JSON.parse(process.argv[3]))
else await measure(process.argv.slice(2))
