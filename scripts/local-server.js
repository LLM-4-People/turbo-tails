import { once } from 'node:events'

export const loopbackHost = '127.0.0.1'

// Compress server time for browser journeys that wait on authoritative
// simulations. Real timers still drive the loop; only elapsed time and
// scheduled delays scale.
export function scaledClock(scale) {
  if (!Number.isFinite(scale) || scale <= 0) throw RangeError('Clock scale must be a positive number')
  const origin = performance.now()
  return {
    now: () => (performance.now() - origin) * scale,
    setTimeout: (callback, delay = 0, ...args) => setTimeout(callback, delay / scale, ...args),
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (callback, delay = 0, ...args) => setInterval(callback, delay / scale, ...args),
    clearInterval: (id) => clearInterval(id),
  }
}

// Allocate a fresh ephemeral listener for each test or benchmark so that
// concurrent runs never affect a live game or depend on a fixed port.
export async function localServer(options, makeServer) {
  makeServer ??= (await import('../server.js')).makeServer
  const server = makeServer(options)
  server.listen(0, loopbackHost)
  await once(server, 'listening')
  const host = loopbackHost + ':' + server.address().port
  const url = (options?.key ? 'https://' : 'http://') + host
  return { server, host, url }
}
