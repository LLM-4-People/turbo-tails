import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { serialize, deserialize } from 'node:v8'
import { brotliCompress, brotliCompressSync, constants, gunzipSync, gzip, gzipSync } from 'node:zlib'
import { promisify } from 'node:util'
import { hash, randomBytes } from 'node:crypto'
import { isEntry, runtimeLimits, webOrigin } from './runtime.js'
import { homePage, previewPage, previewLinks } from './preview.js'
import { reportPath } from '../public/race-report.js'
import { clientReports } from './reports.js'

// Keep executable text and line numbers intact in stack traces. Skip any
// file where a comment-looking line could contain a literal or block data.
// Preserve directives, trailing comments and third-party notices verbatim.
export function delivery(name, bytes) {
  if (name === 'index.html') return Buffer.from(homePage(bytes.toString()))
  if (!name.endsWith('.js')) return bytes
  const source = bytes.toString()
  if (/`|\/\*|\\[\r\n\u2028\u2029]|copyright|@license|@preserve|sourceMappingURL/i.test(source))
    return bytes
  const output = source.replace(/^[ \t]*\/\/ .+$/gm, '')
  return output === source ? bytes : Buffer.from(output)
}

const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  css: 'text/css',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  jpg: 'image/jpeg',
  png: 'image/png',
  woff2: 'font/woff2',
  webp: 'image/webp',
  LICENSE: 'text/plain',
}
// Keep one reusable, content-keyed set of compressed assets beside the
// installed dependencies. Nothing in this cache is needed to run the game.
function loadVariants(file) {
  try {
    const packed = readFileSync(file)
    const bytes = packed.subarray(32)
    if (hash('sha256', bytes, 'buffer').equals(packed.subarray(0, 32))) {
      const cache = deserialize(bytes)
      if (
        cache instanceof Map &&
        [...cache.values()].every((pair) => Buffer.isBuffer(pair?.br) && Buffer.isBuffer(pair?.gzip))
      )
        return cache
    }
  } catch {
    // First launch, incompatible cache, or a read-only installation.
  }
  return new Map()
}
function saveVariants(file, cache) {
  const temp = new URL(file.href + '.' + randomBytes(8).toString('hex'))
  try {
    const data = serialize(cache)
    mkdirSync(new URL('.', file), { recursive: true })
    writeFileSync(temp, Buffer.concat([hash('sha256', data, 'buffer'), data]), { flag: 'wx' })
    renameSync(temp, file)
  } catch (error) {
    // A failed cache write cannot prevent startup.
    if (error.code === 'EEXIST') return
    try {
      rmSync(temp, { force: true })
    } catch {}
  }
}

// Small modules otherwise retain an entire output chunk per encoding.
const chunkSize = 2048
function brotliOptions(type, raw, quality) {
  return {
    chunkSize,
    params: {
      [constants.BROTLI_PARAM_MODE]: type.startsWith('audio')
        ? constants.BROTLI_MODE_GENERIC
        : constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_QUALITY]: quality,
      [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
    },
  }
}
function format(type, encoding, data) {
  const tag = '"' + hash('sha256', data, 'base64url') + '"'
  const cache = { ETag: tag, Vary: 'Accept-Encoding', 'Cache-Control': 'no-cache' }
  const headers = {
    ...cache,
    'Content-Type': type,
    'Content-Length': data.length,
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'gamepad=(self)',
  }
  if (encoding !== 'identity') headers['Content-Encoding'] = encoding
  return { encoding, data, tag, cache, headers }
}
function compressed(type, identity, pair) {
  return [format(type, 'br', pair.br), format(type, 'gzip', pair.gzip), identity]
}

const encodeBr = promisify(brotliCompress)
const encodeGzip = promisify(gzip)

// Build all changed assets together, then release the compressor and its
// working memory before the race server starts. Overlap Brotli with gzip.
if (!import.meta.clientHash && process.argv[2] === '--encode' && isEntry(import.meta)) {
  const { init, gzip } = await import('libdeflate-wasm')
  await init()
  const [quality, jobs] = deserialize(readFileSync(0))
  const output = await Promise.all(
    [...jobs].map(async ([key, { type, raw }]) => {
      const br = encodeBr(raw, brotliOptions(type, raw, quality))
      const packed = Buffer.from(gzip(raw).buffer)
      return [key, { br: await br, gzip: packed }]
    })
  )
  process.stdout.write(serialize(output))
}

function encodeClient(jobs, quality) {
  const input = serialize([quality, jobs])
  const output = execFileSync(process.execPath, [import.meta.filename, '--encode'], {
    input,
    // Two encoded representations plus framing, even for incompressible input.
    maxBuffer: input.length * 3,
    windowsHide: true,
  })
  return deserialize(output)
}

const gzipOptions = (limits) => ({ level: limits.gzipLevel, chunkSize })
function previews(template, limits) {
  const cache = new Map()
  async function render(origin) {
    const raw = previewLinks(template, origin + '/')
    const [br, gzip] = await Promise.all([
      encodeBr(raw, brotliOptions(types.html, raw, limits.brotliQuality)),
      encodeGzip(raw, gzipOptions(limits)),
    ])
    return compressed(types.html, format(types.html, 'identity', raw), { br, gzip })
  }
  // Share work across simultaneous joins. Never retain unbounded Host values
  // or compress a new origin's page on the simulation thread.
  return (origin) => {
    if (!cache.has(origin)) {
      if (cache.size >= limits.previewCacheEntries) cache.delete(cache.keys().next().value)
      const page = render(origin)
      cache.set(origin, page)
      page.catch(() => {
        if (cache.get(origin) === page) cache.delete(origin)
      })
    }
    return cache.get(origin)
  }
}

function variants(type, raw, limits, br, gzip) {
  return {
    br: br ?? brotliCompressSync(raw, brotliOptions(type, raw, limits.brotliQuality)),
    gzip: gzip ?? gzipSync(raw, gzipOptions(limits)),
  }
}
const mediaType = (name) => types[name.split('.').at(-1)]
function asset(name, raw, type = mediaType(name)) {
  return { name, type, identity: format(type, 'identity', raw) }
}

function readAsset(base, name, bytes) {
  const type = mediaType(name)
  if (type && name.includes('.'))
    return asset(name, bytes ?? delivery(name, readFileSync(new URL(name, base))), type)
}

// All encodings share a URL based on the identity bytes. Keep the complete
// ETag of each representation on the wire for conditional requests.
const fingerprint = identity => identity.tag.slice(1, 13)
const revision = identity => '?v=' + fingerprint(identity)
const chunkSuffix = (identity, extension) => '-' + fingerprint(identity) + '.' + extension
const lifetime = limits => 'public, max-age=' + limits.assetMaxAgeSeconds + ', immutable'

// Pass the artwork and compiler output to the packer without reading or
// hashing them twice. The URL and response must refer to the same bytes,
// even if a file changes while the build runs.
export function linkedClient(base) {
  const files = new Map()
  files.linked = new Map()
  function version(name) {
    let item = files.linked.get(name)
    if (!item) {
      item = readAsset(base, name, files.get(name))
      files.linked.set(name, item)
    }
    return revision(item.identity)
  }
  function chunk(role, bytes, extension = 'js') {
    const item = asset(role, bytes, types[extension])
    item.name += chunkSuffix(item.identity, extension)
    if (files.has(item.name)) throw Error('Duplicate chunk ' + item.name)
    files.set(item.name, bytes)
    files.linked.set(item.name, item)
    return item.name
  }
  return { files, version, chunk }
}

export function deliveryCache(client) {
  return new URL('../node_modules/.cache/turbo-tails-' + (client ? 'client' : 'source'), import.meta.url)
}

// Tests and editor tools can still instrument individual source modules.
// The production server only retains the compiled graph and shared art.
function collect(
  client,
  limits,
  base = new URL('../public/', import.meta.url),
  file = deliveryCache(client)
) {
  const previous = loadVariants(file)
  const current = new Map()
  const pending = new Map()
  const assets = []
  const add = (name, bytes) => {
    const linked = client?.linked?.get(name)
    const item = linked && (!bytes || bytes === linked.identity.data)
      ? { ...linked }
      : readAsset(base, name, bytes)
    if (!item) return
    const { type, identity: { data: raw } } = item
    if (name !== 'index.html' && /text|svg|audio|json/.test(type)) {
      const dense = client && limits.gzipLevel === constants.Z_BEST_COMPRESSION
      const codec = dense ? 'libdeflate' : limits.gzipLevel
      const key = [limits.brotliQuality, codec, type, item.identity.tag].join('/')
      const cached = current.get(key) ?? previous.get(key)
      if (dense && !cached) pending.set(key, { type, raw })
      else current.set(key, cached ?? variants(type, raw, limits))
      item.key = key
    }
    assets.push(item)
  }
  if (client) for (const [name, bytes] of client) add(name, bytes)
  const prefix = client ? 'art/' : ''
  for (const entry of readdirSync(new URL(prefix || './', base), { recursive: true }).sort())
    add(prefix + entry.replaceAll('\\', '/'))
  if (pending.size)
    for (const [key, pair] of encodeClient(pending, limits.brotliQuality)) current.set(key, pair)
  for (const item of assets) item.pair = current.get(item.key)
  if (current.size !== previous.size || [...current.keys()].some((key) => !previous.has(key)))
    saveVariants(file, current)
  return assets
}

// Keep both wire encodings on disk. Restore identity from gzip before
// listening, sharing the archive's buffer for media and compressed replies.
export const clientArchive = 'client.bin'
export function packClient(client) {
  const assets = collect(client, runtimeLimits())
  return serialize(assets.map(({ name, identity, pair }) => [name, pair ?? identity.data]))
}

// Both the server and static exporter consume the same verified archive.
// Only the server needs the original compressed pair for HTTP negotiation.
export function* clientFiles(bytes) {
  for (const [name, data] of deserialize(bytes)) {
    if (Buffer.isBuffer(data)) {
      yield [name, data]
      continue
    }
    // Each verified member stores its original byte length in the gzip
    // trailer. One spare byte lets zlib finish in the same output buffer.
    const size = data.gzip.readUInt32LE(data.gzip.length - 4)
    const raw = gunzipSync(data.gzip, { chunkSize: Math.max(constants.Z_MIN_CHUNK, size + 1) })
    yield [name, raw, data]
  }
}

function unpackClient(limits) {
  const bytes = readFileSync(new URL(clientArchive, import.meta.url))
  if (hash('sha256', bytes) !== import.meta.clientHash)
    throw Error('Client archive does not match this server build')
  const defaults = runtimeLimits()
  return Array.from(clientFiles(bytes), ([name, raw, data]) => {
    const item = asset(name, raw)
    if (data) item.pair = variants(
      item.type, raw, limits,
      limits.brotliQuality === defaults.brotliQuality ? data.br : undefined,
      limits.gzipLevel === defaults.gzipLevel ? data.gzip : undefined
    )
    return item
  })
}

// Static representations are ready before accepting connections.
export function prepareFiles(base, file, client, limits = runtimeLimits()) {
  const files = new Map()
  const assets = import.meta.clientHash ? unpackClient(limits) : collect(client, limits, base, file)
  for (const { name, type, identity, pair } of assets) {
    if (name === 'index.html') {
      const page = previewPage(identity.data.toString())
      const template = limits.clientReportsPerMinute ? page : page.replace('<html ', '<html data-no-reports ')
      files.set('/index.html', previews(template, limits))
      continue
    }
    const formats = pair ? compressed(type, identity, pair) : [identity]
    if (name.endsWith(chunkSuffix(identity, name.split('.').at(-1))))
      for (const variant of formats) {
        variant.headers['Cache-Control'] = variant.cache['Cache-Control'] = lifetime(limits)
      }
    else formats.revision = revision(identity)
    files.set('/' + name, formats)
  }
  return files
}
// Module requests repeat the same few preferences. Bound both the
// number and size of browser-supplied strings held after each request.
function preferences(encodings, limits, accept = '') {
  const known = encodings.get(accept)
  if (known) return known
  const weight = Object.create(null)
  for (const pair of accept.toLowerCase().split(',')) {
    const [name, parameter] = pair.split(';')
    const q = parameter?.trim().match(/^q\s*=\s*(\d*(?:\.\d+)?)$/)
    weight[name.trim()] = parameter === undefined ? 1 : Number(q?.[1] ?? 0)
  }
  if (accept.length <= limits.encodingCacheChars) {
    if (encodings.size >= limits.encodingCacheEntries) encodings.clear()
    encodings.set(accept, weight)
  }
  return weight
}
function negotiate(file, weight) {
  let best, score = 0
  for (const v of file) {
    const quality = weight[v.encoding] ?? weight['*']
    // The original is a fallback unless the client excludes it.
    if (!best && v.encoding === 'identity' && quality === undefined) best = v
    if (quality > score && quality <= 1) {
      best = v
      score = quality
    }
  }
  return best
}
export function serve(client, siteOrigin, limits = runtimeLimits(), receiveReport) {
  const encodings = new Map()
  const immutable = lifetime(limits)
  function prepare() {
    const files = prepareFiles(undefined, undefined, client, limits)
    files.set('/', files.get('/index.html'))
    files.set('/favicon.ico', files.get('/art/favicon.ico'))
    return files
  }
  // Production builds are ready before listening. Socket-only fixtures
  // never need the unbundled source graph.
  let files = import.meta.clientHash || client ? prepare() : undefined
  const main = files?.get('/main.js')?.at(-1)
  const report = clientReports(limits, siteOrigin, main ? fingerprint(main) : 'development', receiveReport)
  return async (req, res) => {
    const query = req.url.indexOf('?')
    const path = query < 0 ? req.url : req.url.slice(0, query)
    if (path === reportPath) return report(req, res)
    files ??= prepare()
    let file = files.get(path)
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return res.writeHead(404).end()
    // A previous build or a direct URL must continue to revalidate.
    const pinned = query >= 0 && req.url.slice(query) === file.revision
    if (typeof file === 'function') {
      const host = req.authority ?? req.headers.host ?? ''
      const scheme = req.socket.encrypted ? 'https://' : 'http://'
      const origin = siteOrigin ?? webOrigin(scheme + host)?.origin
      if (!origin) return res.writeHead(400).end()
      try {
        file = await file(origin)
      } catch {
        return res.writeHead(500).end()
      }
    }
    const match = negotiate(file, preferences(encodings, limits, req.headers['accept-encoding']))
    if (!match) return res.writeHead(406, { Vary: 'Accept-Encoding' }).end()
    const prior = req.headers['if-none-match']
    const unchanged = prior === match.tag ||
      prior?.split(',').some((v) => ['*', match.tag].includes(v.trim().replace(/^W\//, '')))
    const headers = unchanged ? match.cache : match.headers
    res.writeHead(unchanged ? 304 : 200, pinned ? { ...headers, 'Cache-Control': immutable } : headers)
    res.end(unchanged ? undefined : match.data)
  }
}
