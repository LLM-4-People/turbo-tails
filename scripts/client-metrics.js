import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createPacketReader } from '../public/wire.js'
import { socketBytes } from './capacity-metrics.js'

// CDP may list a CPU rasterizer as the active graphics device. Keep its
// renderer string visible without advertising it as a physical GPU.
export function graphics(info) {
  const devices = info?.devices
  const renderer = info?.auxAttributes?.glRenderer || devices?.[0]?.deviceString || null
  const software = /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(renderer)
  return {
    renderer, gpu: !software && devices?.length ? devices : null,
    webgl: info?.featureStatus?.webgl2 ?? null,
  }
}

// Logical sizes of regular files in the fresh profile. HTTP cache bytes
// are a subset. Chromium's singleton symlinks and sockets are not files.
export function footprint(profile) {
  let profileBytes = 0, cacheBytes = 0
  function scan(dir, cache) {
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, file.name)
      if (file.isDirectory()) {
        try { scan(path, cache || file.name === 'Cache') }
        catch (err) {
          if (err.code !== 'ENOENT') throw err
        }
      } else if (file.isFile()) {
        const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0
        profileBytes += size
        if (cache) cacheBytes += size
      }
    }
  }
  try { scan(profile, false) }
  catch (err) {
    if (!['EBUSY', 'EACCES', 'EPERM', 'ENOENT'].includes(err.code)) throw err
    return { profileBytes: null, cacheBytes: null }
  }
  return { profileBytes, cacheBytes }
}

export function transfers(server) {
  const sockets = [], requests = [], http = new Set(), upgrades = new Set()
  server.on('upgrade', (req, socket) => upgrades.add(socket))
  server.on('connection', socket => sockets.push(socket))
  // The static handler passes headers directly to writeHead, so getHeader
  // after finish would miss bytes. Read them once before Node serializes.
  server.prependListener('request', (req, res) => {
    http.add(req.socket)
    const write = res.writeHead
    res.writeHead = function (status, reason, extra) {
      const headers = extra ?? reason ?? {}
      requests.push({
        path: req.url, status, encoding: headers['Content-Encoding'],
        bytes: status === 200 ? Number(headers['Content-Length'] || 0) : 0,
      })
      return write.apply(this, arguments)
    }
  })
  function observe(group) {
    let prior
    return () => {
      const next = socketBytes(group)
      const totals = {
        uploadBytes: next.receivedBytes - (prior?.receivedBytes ?? 0),
        downloadBytes: next.sentBytes - (prior?.sentBytes ?? 0),
      }
      prior = next
      return totals
    }
  }
  const all = observe(sockets), assets = observe(http)
  return () => {
    for (const socket of upgrades)
      if (http.has(socket)) throw Error('Cannot split mixed game and HTTP traffic on this socket')
    return {
      ...all(), httpSocket: assets(),
      httpBodyBytes: requests.reduce((n, r) => n + r.bytes, 0), http: requests.splice(0),
    }
  }
}

// Generation numbers isolate a race even if Chrome dispatches events from
// an earlier page after a navigation, or the lobby starts another round.
export function telemetry(page) {
  const errors = []
  let start, frame, active, generation = 0, count = 0
  function reset(message) {
    start = message
    count = 0
    frame = undefined
  }
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
  })
  page.on('websocket', ws => {
    active = ws
    reset()
    const readPacket = createPacketReader()
    ws.on('framereceived', ({ payload }) => {
      if (ws !== active) return
      try {
        const m = readPacket(payload)
        if (m.type === 'start') {
          reset(m)
          generation++
        } else if (start && m.type === 'state') {
          count++
          frame = m
        }
      } catch (err) {
        errors.push(err.message)
      }
    })
  })
  return () => {
    if (errors.length) throw Error(errors.join('\n'))
    return {
      generation, seed: start?.seed, options: start?.options, racers: frame?.cars.length,
      count, tick: frame?.tick, done: frame?.done, ack: frame?.ack?.[start?.slot],
    }
  }
}
