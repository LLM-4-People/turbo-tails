import { createReadStream, readFileSync } from 'node:fs'
import { nameGame } from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { frameTimeLabel, reportBytes, reportSchema, slowMs, stallMs, validBuild, validReport } from '../public/race-report.js'
import { cars, circuits, pilots } from '../public/track.js'
import { isEntry } from './runtime.js'

const buildLimit = 16
const incidents = {
  scriptErrors: 'Script errors', promiseErrors: 'Promise errors', assetErrors: 'Asset errors',
  audioErrors: 'Audio errors', contextLosses: 'Graphics context losses', padDrops: 'Controller drops',
  tiltDrops: 'Tilt drops', socketDrops: 'Socket drops', networkStalls: 'Network stalls',
}
const activity = {
  rescues: 'Rescues', collisions: 'Collisions', stuns: 'Stuns', pickups: 'Item pickups', uses: 'Items used',
  drifts: 'Drifts', boosts: 'Boosts', jumps: 'Jumps', shortcuts: 'Shortcuts', detours: 'Detours',
  flights: 'Flights', dives: 'Dives', iceRuns: 'Ice runs',
}
const outcomes = {
  finish: 'Finished', left: 'Left', close: 'Closed', restart: 'Restarted', timeout: 'Timed out',
  disconnect: 'Disconnected', error: 'Error',
}
const groups = {
  circuit: ['Circuit', circuits],
  mode: ['Mode', { solo: 'Solo', split: 'Split screen', online: 'Online', tutorial: 'Tutorial' }],
  input: ['Input', { keys: 'Keyboard', pad: 'Controller', touch: 'Touch', tilt: 'Tilt' }],
  hidden: ['Page visibility', ['No hide events', 'Hidden at least once']],
  renderer: ['Renderer', { webgl: 'WebGL', canvas: 'Canvas' }],
  display: ['Display shape'],
  tilt: ['Tilt status'],
  locale: ['Language', languages],
  build: ['Build'],
  driver: ['Driver', pilots],
  car: ['Kart', cars],
}

// Read bounded byte slices. A stray log entry can span many chunks without
// a newline. Discard that whole line, then start fresh at the next boundary.
async function readLines(stream, consume) {
  const line = Buffer.alloc(reportBytes + 128)
  let used = 0
  function flush() {
    if (used) consume(used > line.length ? null : line.toString('utf8', 0, used).trim())
    used = 0
  }
  for await (const chunk of stream) {
    let start = 0
    while (start < chunk.length) {
      const next = chunk.indexOf(10, start)
      const end = next < 0 ? chunk.length : next
      if (used + end - start <= line.length) chunk.copy(line, used, start, end)
      used += end - start
      if (next < 0) break
      flush()
      start = next + 1
    }
  }
  flush()
}

function envelope(line) {
  if (!line || line[0] !== '{') return
  let entry
  try { entry = JSON.parse(line) } catch { return }
  if (Object.keys(entry).length === 2 && validBuild(entry.build) && validReport(entry.turboTails))
    return entry
}

// Histograms retain exact integer timings without keeping one row per race.
function bucket() {
  return {
    count: 0, finished: 0, exits: 0, trouble: 0, stalls: 0, rescues: 0, samples: 0,
    frameTimes: new Float64Array(reportSchema.frameMs95 + 1),
  }
}

function record(group, report, trouble) {
  group.count++
  if (report.outcome === 'finish') group.finished++
  if (report.outcome === 'left' || report.outcome === 'close') group.exits++
  if (trouble) group.trouble++
  if (report.stalls) group.stalls++
  if (report.rescues) group.rescues++
  if (report.frames && report.frameMs95) {
    group.frameTimes[report.frameMs95]++
    group.samples++
  }
}

function percentile(group, fraction) {
  if (!group.samples) return '—'
  let remaining = Math.ceil(group.samples * fraction)
  for (let ms = 1; ms < group.frameTimes.length; ms++) {
    remaining -= group.frameTimes[ms]
    if (remaining <= 0) return frameTimeLabel(ms) + ' ms'
  }
}

function summary() {
  const total = bucket()
  const results = Object.fromEntries(reportSchema.outcome.map(key => [key, { count: 0, progress: 0 }]))
  const fields = Object.keys({ ...incidents, ...activity })
  const events = Object.fromEntries(fields.map(key => [key, { count: 0, hits: 0 }]))
  const dimensions = Object.keys(groups).map(key => ({ key, rows: new Map() }))
  const network = { count: 0, waitMs: 0, drops: 0, stalls: 0, reconnected: 0 }
  let skipped = 0, loadMs = 0, loads = 0, frames = 0, slowFrames = 0
  function consume(line) {
    if (line === '') return
    const entry = envelope(line)
    if (!entry) {
      skipped++
      return
    }
    const { turboTails: r, build } = entry
    const outcome = results[r.outcome]
    outcome.count++
    outcome.progress += r.progress
    let trouble = r.outcome === 'error' || r.outcome === 'disconnect'
    for (const key of fields) {
      if (!r[key]) continue
      if (Object.hasOwn(incidents, key)) trouble = true
      events[key].count++
      events[key].hits += r[key]
    }
    record(total, r, trouble)
    if (r.mode === 'online') {
      network.count++
      network.waitMs += r.networkWaitMs
      if (r.socketDrops) network.drops++
      if (r.networkStalls) network.stalls++
      if (r.reconnects) network.reconnected++
    }
    if (r.loadMs) {
      loads++
      loadMs += r.loadMs
    }
    if (r.slowFrames <= r.frames) {
      frames += r.frames
      slowFrames += r.slowFrames
    }
    for (const { key, rows } of dimensions) {
      let value = key === 'build' ? build : key === 'hidden' ? Number(r.hidden > 0) : r[key]
      if (key === 'build' && rows.size >= buildLimit && !rows.has(value)) value = 'Other builds'
      if (!rows.has(value)) rows.set(value, bucket())
      record(rows.get(value), r, trouble)
    }
  }
  return {
    consume,
    render: () => dashboard({ total, results, events, dimensions, skipped, loadMs, loads, frames, slowFrames, network }),
  }
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format
const counted = (n, noun) => number(n) + ' ' + noun + (n === 1 ? '' : 's')
function ratio(n, d) {
  if (!d) return '—'
  const share = 100 * n / d
  if (n && share < .1) return '&lt;0.1%'
  if (n < d && share > 99.9) return '&gt;99.9%'
  return number(share) + '%'
}
const sample = (n, d) => number(n) + ' / ' + number(d)
const safeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function metric(title, value, note) {
  return `<div><dt>${title}</dt><dd>${value}<small>${note}</small></dd></div>`
}

function bar(n, d) {
  return `<i aria-hidden="true"><b style="width:${100 * n / d}%"></b></i>`
}

function table(caption, columns, lines) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="${caption}">
    <table><caption>${caption}</caption><thead><tr>${columns.map(title => '<th scope="col">' + title + '</th>').join('')}</tr></thead>
    <tbody>${lines.join('')}</tbody></table></div>`
}

function eventTable(title, names, events, count) {
  const lines = Object.keys(names).sort((a, b) => events[b].count - events[a].count).map(key => {
    const event = events[key]
    return `<tr><th scope="row">${names[key]}${bar(event.count, count)}</th>
      <td>${ratio(event.count, count)}<small>${sample(event.count, count)}</small></td><td>${number(event.hits)}</td></tr>`
  })
  return table(title, ['Event', 'Attempts', 'Total events'], lines)
}

function breakdown({ key, rows }) {
  const [title, labels] = groups[key]
  const lines = [...rows].sort(([a, x], [b, y]) => y.count - x.count || (a < b ? -1 : 1)).map(([id, group]) => {
    const label = labels?.[id] ?? (key === 'build' ? id : id[0].toUpperCase() + id.slice(1))
    const rate = value => `<td>${ratio(value, group.count)}<small>${sample(value, group.count)}</small></td>`
    return `<tr><th scope="row">${safeText(label)}</th><td>${number(group.count)}</td>
      ${rate(group.finished)}${rate(group.exits)}${rate(group.trouble)}${rate(group.stalls)}${rate(group.rescues)}
      <td>${percentile(group, .95)}<small>n = ${number(group.samples)}</small></td></tr>`
  })
  const note = rows.has('Other builds') ? `<p>Additional builds after the first ${buildLimit} are grouped together.</p>` : ''
  const columns = [title, 'Attempts', 'Finish', 'Exit', 'Trouble', 'Frame stall', 'Rescue', 'Frame P95']
  return '<div id="' + key + '">' + table(title, columns, lines) + note + '</div>'
}

function dashboard(stats) {
  const { total, results, events, dimensions, skipped, loadMs, loads, frames, slowFrames, network } = stats
  const { count, finished, exits, trouble } = total
  const title = safeText(nameGame) + ' · Race analysis'
  const header = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>${readFileSync(new URL('./insights.css', import.meta.url), 'utf8')}</style></head>
<body><header id="top"><div class="inner"><div class="brand">${title}</div>
<h1>${counted(count, 'race attempt')}</h1>
<p>Each accepted report counts once for the first local driver. Multiple clients can report the same race.</p>
<p>Ignored lines · ${number(skipped)} invalid or unrelated</p>`
  const end = '</main></body></html>\n'
  if (!count) return header + '</div></header><main><h2>No race data</h2><p>Supply one exported report per line or pipe server logs into this command.</p>' + end

  const lines = Object.entries(results).map(([key, result]) => {
    const n = result.count
    return `<tr><th scope="row">${outcomes[key]}${bar(n, count)}</th>
      <td>${ratio(n, count)}<small>${sample(n, count)}</small></td>
      <td>${n ? number(result.progress / n) + '%' : '—'}</td></tr>`
  })
  const measured = 'n = ' + number(total.samples)
  const links = dimensions.map(({ key }) => '<a href="#' + key + '">' + groups[key][0] + '</a>')
  return header + `<dl>
    ${metric('Finished', ratio(finished, count), sample(finished, count))}
    ${metric('Left or closed', ratio(exits, count), sample(exits, count))}
    ${metric('Trouble', ratio(trouble, count), sample(trouble, count))}
    ${metric('Frame time · P95', percentile(total, .95), 'Across attempt P95s · ' + measured)}
  </dl></div></header>
<main>
  <nav aria-label="Report sections"><a href="#outcomes">Outcomes</a><a href="#timings">Performance</a><a href="#groups">Breakdowns</a><a href="#driving">Driving</a></nav>
  <section id="outcomes"><h2>Outcomes and reliability</h2>
    <p>Exit counts attempts marked left or closed. Trouble counts each attempt once if it ended in an error or disconnect, or recorded any incident below. Incidents can overlap.</p>
    <div class="pair">
      ${table('How attempts ended', ['Outcome', 'Attempts', 'Mean progress'], lines)}
      ${eventTable('Reported incidents', incidents, events, count)}
    </div>
  </section>
  <section id="timings"><h2>Performance</h2>
    <p>Each timed attempt supplies its own 95th percentile frame time. The headline and tables show the 95th percentile of those values across attempts. The median uses the same samples. Both use nearest rank and exclude missing or zero timings.</p>
    <dl>
      ${metric('Median frame P95', percentile(total, .5), measured)}
      ${metric('Slow frames', ratio(slowFrames, frames), sample(slowFrames, frames) + ' frames')}
      ${metric('Mean load', loads ? number(loadMs / loads) + ' ms' : '—', counted(loads, 'timed load'))}
      ${metric('Mean network wait', network.count ? number(network.waitMs / network.count) + ' ms' : '—', counted(network.count, 'online attempt'))}
    </dl>
    <p>Slow frames exceed ${slowMs} ms. Stalls exceed ${stallMs} ms. Slow frame share pools reported frames, skipping attempts with more slow frames than total frames. Mean load includes positive durations. Network wait includes online attempts with zero wait.</p>
    ${network.count ? `<p>Of ${counted(network.count, 'online attempt')}, ${number(network.drops)} recorded a socket drop, ${number(network.stalls)} a network stall and ${number(network.reconnected)} a reconnect.</p>` : ''}
  </section>
  <section id="groups"><h2>Compare attempts</h2>
    <p>Logs show the server build at upload. Downloads show the client build. Input shows the last active control type. Each row uses its own attempt count. Frame stall and rescue rates count attempts with at least one such event. Compare samples of similar size and check for differences in mode or visibility.</p>
    <nav aria-label="Comparison tables">${links.join('')}</nav>
    ${dimensions.map(breakdown).join('')}
  </section>
  <section id="driving"><h2>Driving activity</h2><p>Compare how many attempts included each action with the total event count. Attempts vary in duration and route.</p>
    ${eventTable('Driving events', activity, events, count)}
  </section>
  <footer><a href="#top">Back to summary</a> · No individual reports or session identifiers included</footer>` + end
}

export async function insights(files = [], stdin = process.stdin) {
  const report = summary()
  if (files.length) {
    for (const path of files) await readLines(createReadStream(path), report.consume)
  } else await readLines(stdin, report.consume)
  return report.render()
}

if (isEntry(import.meta)) process.stdout.write(await insights(process.argv.slice(2)))
