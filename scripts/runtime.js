import { readFileSync, realpathSync } from 'node:fs'
import { codeSize, roomSymbols } from '../public/paddock.js'
import { circuits, gridSize, hz, minRacers, maxRacers } from '../public/track.js'
import { predictionTicks, stalledInputMs } from '../public/network.js'

// Older Node releases lack import.meta.main. Their argv keeps the launch
// path while the module filename normally resolves all directory links.
export function isEntry({ main, filename }, entry = process.argv[1]) {
  if (main !== undefined) return main
  if (!entry) return false
  if (entry === filename) return true
  try {
    return realpathSync(entry) === filename
  } catch {
    return false
  }
}

// Each field declares its default and optional integer bounds. The CLI uses
// the same keys in upper snake case, e.g. maxRooms becomes MAX_ROOMS.
const fields = {
  maxRooms: [128, 1, roomSymbols.length ** codeSize],
  maxPayloadBytes: [1024],
  maxInviteLinks: [4],
  maxBufferedBytes: [512 * 1024],
  skipUpdateBytes: [48 * 1024],
  messagesPerSecond: [60],
  messageBurst: [90],
  clientReportsPerMinute: [60, 0, 60000],
  clientReportSlots: [2 * maxRacers, 1, 256],
  clientReportTimeoutMs: [5000, 1, 60000],
  staleInputMs: [800, stalledInputMs + 1],
  pingMs: [15000],
  directoryRefreshMs: [240],
  reactionCooldownMs: [900],
  slotsPerTick: [3, 1, Math.floor(1000 / hz)],
  snapshotTicks: [4, 1, predictionTicks - 1],
  brotliQuality: [10, 0, 11],
  gzipLevel: [9, 0, 9],
  encodingCacheEntries: [8],
  encodingCacheChars: [128],
  previewCacheEntries: [8],
  assetMaxAgeSeconds: [31536000],
}

const variable = (name) => name.replace(/[A-Z]/g, '_$&').toUpperCase()
function integer(name, value, min = 1, max = 0x7fffffff) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new RangeError(variable(name) + ' must be an integer between ' + min + ' and ' + max)
  return value
}

// Only explicit server options reach the authority. A capacity run inherits
// its tuning without opening the production listener or reading TLS files.
export function tuningFrom(env) {
  const options = {}
  for (const name of Object.keys(fields)) {
    const value = env[variable(name)]
    if (value !== undefined) options[name] = value
  }
  return options
}

export function runtimeLimits(options = {}) {
  for (const name of Object.keys(options))
    if (!Object.hasOwn(fields, name)) throw Error('Unknown server option ' + name)
  const limits = {}
  for (const [name, [fallback, min, max]] of Object.entries(fields)) {
    const value = options[name] === undefined ? fallback : options[name]
    limits[name] = integer(name, value, min, max)
  }
  if (limits.skipUpdateBytes > limits.maxBufferedBytes)
    throw Error('SKIP_UPDATE_BYTES must not exceed MAX_BUFFERED_BYTES')
  return Object.freeze(limits)
}

export function checkTls(key, cert) {
  if (!!key !== !!cert) throw Error('TLS_KEY and TLS_CERT must be set together')
}

// Only normalized HTTP origins with a DNS name or IP literal can enter HTML.
// Refuse credentials, paths, escapes and markup before the URL parser can
// normalize them away. URL.parse also validates IPv6 and the port range.
export function webOrigin(value) {
  if (!/^https?:\/\/(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i.test(value)) return
  const url = URL.parse(value)
  if (!url || url.hostname.length > 254) return
  if (!url.hostname.startsWith('[')) {
    const labels = url.hostname.replace(/\.$/, '').split('.')
    if (!labels.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return
  }
  return url
}

// Compare the browser's origin to the actual HTTP authority, never to a
// forwarded host or the optional public address used in invitation links.
export function requestOrigin(req, origin = req.headers.origin) {
  const url = webOrigin(origin)
  if (url && url.origin === origin && url.host === (req.authority ?? req.headers.host)) return url
}

// Node listens on bare IPv6 literals. URLs require brackets around them.
export const urlHost = (host) => host.includes(':') ? '[' + host + ']' : host

export function serverOptions(env) {
  const { HOST = '0.0.0.0', PORT = 3000, TLS_KEY, TLS_CERT, INVITE_ORIGIN, SITE_ORIGIN } = env
  if (typeof HOST !== 'string' || !webOrigin('http://' + urlHost(HOST)))
    throw Error('HOST must be a hostname or IP address')
  checkTls(TLS_KEY, TLS_CERT)
  return {
    host: HOST,
    port: integer('port', PORT, 0, 65535),
    inviteOrigin: INVITE_ORIGIN,
    siteOrigin: SITE_ORIGIN,
    ...(TLS_KEY ? { key: readFileSync(TLS_KEY), cert: readFileSync(TLS_CERT) } : {}),
    ...tuningFrom(env),
  }
}

export const memorySampleMs = 250

// Browser benchmarks share their race defaults. The server capacity test
// keeps its random seed unless the caller explicitly supplies one.
export const raceRanges = {
  circuit: [5, 0, circuits.length - 1],
  racers: [gridSize, minRacers, maxRacers],
  seed: [12345, 0, 0xffffffff],
}

export function benchmarkInteger(name, value, [fallback, min, max] = raceRanges[name]) {
  return integer(name, value === undefined ? fallback : value, min, max)
}

export function capacityOptions(argv) {
  const args = []
  let seed, release
  for (const arg of argv) {
    if (arg === '--release') {
      if (release) throw Error('Only one --release is allowed')
      release = true
    } else if (typeof arg !== 'string' || !arg.startsWith('--seed=')) args.push(arg)
    else {
      if (seed !== undefined) throw Error('Only one --seed is allowed')
      seed = benchmarkInteger('seed', arg.slice(7))
    }
  }
  const compact = args.at(-1) !== '--json'
  if (!compact) args.pop()
  if (args.length > 5) throw Error('Expected rooms, seats, sample seconds, warmup seconds and racers')
  const racers = benchmarkInteger('racers', args[4])
  const seats = integer('seats', args[1] ?? 2, 1, racers)
  const rooms = integer('rooms', args[0] ?? 4)
  const seconds = integer('seconds', args[2] ?? 15, 2)
  const warmup = integer('warmup', args[3] ?? 5, 0)
  const timeoutMs = integer('timeoutMs', (seconds + warmup + 60) * 1000)
  const options = { compact, rooms, seats, seconds, warmup, racers, timeoutMs }
  if (seed !== undefined) options.seed = seed
  if (release) options.release = true
  return options
}
