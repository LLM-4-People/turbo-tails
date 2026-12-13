import { once } from 'node:events'

export const loopbackHost = '127.0.0.1'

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
