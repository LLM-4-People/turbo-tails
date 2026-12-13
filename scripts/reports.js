import { newReport, reportBytes, reportPath, validReport } from '../public/race-report.js'
import { requestOrigin } from './runtime.js'

// A false return from write() means this line is already queued. Decline
// subsequent submissions until the stream drains, without a second queue.
function printReport(entry) {
  const output = process.stdout
  if (!output.writable || output.writableNeedDrain) return false
  return new Promise(resolve => {
    output.write(JSON.stringify(entry) + '\n', error => {
      // Node calls the write callback before emitting a stream error.
      // A disconnected log reader must not interrupt live races.
      if (error && !output.listenerCount('error')) output.once('error', () => {})
      resolve(!error)
    })
  })
}

function sameOrigin(req, siteOrigin) {
  const origin = requestOrigin(req)
  const site = req.headers['sec-fetch-site']
  if (!origin || (site !== undefined && site !== 'same-origin')) return false
  // HTTPS may terminate at a proxy. It must preserve Host, and either
  // advertise the browser scheme or match the configured public site.
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ||
    siteOrigin === 'https://' + origin.host
  return origin.protocol === (secure ? 'https:' : 'http:')
}

function reply(req, res, status) {
  if (!status || res.destroyed) return
  if (!req.complete) {
    // Never drain an open-ended upload. HTTP/2 shares the connection
    // with assets, so end only the rejected stream after the response.
    if (req.stream) {
      const stream = req.stream
      stream.once('finish', () => stream.close())
    } else res.shouldKeepAlive = false
  }
  res.writeHead(status, { 'Cache-Control': 'no-store' }).end()
}

// One rolling minute per listener. Reserve upload work before parsing and
// retain only expiry times, never bodies, addresses or per-player counters.
export function clientReports(limits, siteOrigin, build, receive = printReport) {
  const expiry = new Float64Array(limits.clientReportsPerMinute)
  let next = 0, active = 0
  return (req, res) => {
    if (!expiry.length || req.method !== 'POST' || req.url !== reportPath) return reply(req, res, 404)
    if (!sameOrigin(req, siteOrigin)) return reply(req, res, 403)
    if (req.headers['content-encoding'] !== undefined ||
        !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type']))
      return reply(req, res, 415)
    if (Number(req.headers['content-length']) > reportBytes) return reply(req, res, 413)
    const now = performance.now()
    if (active >= limits.clientReportSlots || expiry[next] > now) return reply(req, res, 429)
    expiry[next] = now + 60000
    next = (next + 1) % expiry.length
    active++
    let body = Buffer.allocUnsafe(reportBytes), length = 0
    const deadline = setTimeout(() => finish(req.complete ? 503 : 408), limits.clientReportTimeoutMs)
    function finish(status) {
      if (!body) return
      body = null
      active--
      clearTimeout(deadline)
      reply(req, res, status)
    }
    const cancel = () => finish(0)
    req.once('aborted', cancel)
    req.once('error', cancel)
    res.once('close', cancel)
    req.on('data', chunk => {
      if (!body) return
      if (length + chunk.length > reportBytes) return finish(413)
      length += chunk.copy(body, length)
    })
    req.once('end', async () => {
      if (!body) return
      let report
      try {
        report = JSON.parse(body.toString('utf8', 0, length))
      } catch {
        return finish(400)
      }
      if (!validReport(report)) return finish(400)
      const turboTails = Object.assign(newReport(report.version), report)
      try {
        const accepted = await receive({ turboTails, build })
        finish(accepted === false ? 503 : 204)
      } catch {
        finish(503)
      }
    })
  }
}
