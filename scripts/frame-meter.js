// Capture only draws to the browser surface, excluding off-screen passes.
// The same meter enforces native resolution in the acceptance test and the
// end-to-end browser benchmark. Install it before launching a race.
export const uhdView = { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5 }

export function countViews(proto = WebGL2RenderingContext.prototype) {
  const { drawArrays, bindFramebuffer, viewport } = proto
  const counts = {}
  let target, shadow, trace
  proto.bindFramebuffer = function (type, next) {
    if (this.canvas.id === 'world') target = next
    return bindFramebuffer.call(this, type, next)
  }
  // Each view starts with a square shadow pass. Its size distinguishes
  // compact shading from full shading even on a small native surface.
  proto.viewport = function (x, y, width, height) {
    if (!shadow && target && this.canvas.id === 'world')
      shadow = width === height ? width : 'unknown'
    return viewport.call(this, x, y, width, height)
  }
  proto.drawArrays = function () {
    if (!target && this.canvas.id === 'world') {
      const key = shadow || 'unknown'
      counts[key] = (counts[key] ?? 0) + 1
      if (trace) trace.push(performance.now())
      shadow = undefined
    }
    return drawArrays.apply(this, arguments)
  }
  return submissions => {
    trace = submissions
    return { ...counts }
  }
}

export async function measureFrames({ seats, ms, viewCount, width = 3840, height = 2160 }) {
  if (!Number.isSafeInteger(seats) || seats < 1) throw Error('Invalid seat count')
  const canvas = document.querySelector('#world')
  const gl = canvas.getContext('webgl2')
  const hud = document.getElementById('race')
  // The race consumes the RAF timestamp. Wall time also includes callback
  // scheduling jitter. Final draws record CPU submission to the WebGL API.
  const times = [], stamps = [], submissions = []
  let previous = await new Promise(requestAnimationFrame)
  const before = viewCount(submissions)
  const start = performance.now()
  let last = start, seen = 0, idle = 0, after
  try {
    while (last - start < ms) {
      const stamp = await new Promise(requestAnimationFrame)
      const now = performance.now()
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height ||
          hud.width !== width || hud.height !== height)
        throw Error('Unexpected surface size ' + canvas.width + '×' + canvas.height + ', expected ' + width + '×' + height)
      if (!canvas.isConnected || !document.body.classList.contains('playing'))
        throw Error('Race ended during sample')
      const draws = submissions.length - seen
      if (draws % seats) throw Error('Incomplete draw sample in animation frame')
      if (!draws) idle++
      seen = submissions.length
      stamps.push(stamp - previous)
      previous = stamp
      times.push(now - last)
      last = now
    }
  } finally {
    after = viewCount()
  }
  if (gl.isContextLost() || gl.getError()) throw Error('GPU failure')
  const shadowViews = {}
  let views = 0
  for (const [edge, value] of Object.entries(after)) {
    const count = value - (before[edge] ?? 0)
    if (count) shadowViews[edge] = count
    views += count
  }
  const frames = views / seats
  if (!(frames > 0)) throw Error('No rendered views')
  if (shadowViews.unknown) throw Error('Unable to identify rendering pass')
  if (frames % 1 || submissions.length !== views) throw Error('Incomplete draw sample')
  const intervals = []
  for (let i = 2 * seats - 1; i < views; i += seats) intervals.push(submissions[i] - submissions[i - seats])
  function cadence(samples) {
    if (!samples.length) return null
    samples.sort((a, b) => a - b)
    const percentile = fraction => +samples[Math.floor(samples.length * fraction)].toFixed(2)
    return {
      p50ms: percentile(0.5), p95ms: percentile(0.95), p99ms: percentile(0.99),
      over25ms: samples.filter(t => t > 25).length,
      over50ms: samples.filter(t => t > 50).length,
    }
  }
  return {
    width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, frames, shadowViews,
    seconds: (last - start) / 1000,
    fps: +((frames * 1000) / (last - start)).toFixed(2),
    ...cadence(times),
    raf: {
      count: stamps.length, withoutDraw: idle, nonAdvancing: stamps.filter(t => t <= 0).length,
      ...cadence(stamps),
    },
    submissions: cadence(intervals),
  }
}
