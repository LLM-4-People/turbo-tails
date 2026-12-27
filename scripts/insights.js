import { createReadStream, readFileSync } from 'node:fs'
import { nameGame } from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import {
  frameGroups, frameStages, frameTimeLabel, reportBytes, reportSchema, slowMs, stallMs, validBuild, validReport,
} from '../public/race-report.js'
import { raceFormats } from '../public/race-rules.js'
import { cars, pilots } from '../public/track.js'
import { english, englishCircuits } from './english.js'
import { isEntry } from './runtime.js'

const buildLimit = 16
const launchTargetMs = 1000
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
  circuit: ['Circuit', englishCircuits],
  mode: ['Mode', { solo: 'Solo', split: 'Split screen', online: 'Online', tutorial: 'Tutorial' }],
  format: ['Race format', Object.fromEntries(Object.entries(raceFormats).map(([id, [name]]) => [id, name[english]]))],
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
function histogram() {
  return { samples: 0, frameTimes: new Float64Array(reportSchema.frameMs95 + 1) }
}

function addTime(group, ms) {
  group.frameTimes[ms]++
  group.samples++
}

function bucket() {
  return {
    count: 0, finished: 0, exits: 0, trouble: 0, stalls: 0, rescues: 0, ...histogram(),
  }
}

function record(group, report, trouble) {
  group.count++
  if (report.outcome === 'finish') group.finished++
  if (report.outcome === 'left' || report.outcome === 'close') group.exits++
  if (trouble) group.trouble++
  if (report.stalls) group.stalls++
  if (report.rescues) group.rescues++
  if (report.frames && report.frameMs95) addTime(group, report.frameMs95)
}

function percentile(group, fraction) {
  if (!group.samples) return '—'
  let remaining = Math.ceil(group.samples * fraction)
  for (let ms = 1; ms < group.frameTimes.length; ms++) {
    remaining -= group.frameTimes[ms]
    if (remaining <= 0) return frameTimeLabel(ms) + ' ms'
  }
}

// A small, bounded intersection catches problems that disappear when modes
// and renderers are averaged separately. Keep all timings as additive counts.
const stageTimes = frameStages.flatMap(key => ['total' + key + 'Ms', 'worst' + key + 'Ms'])
const stageFields = [
  'measuredFrames', 'catchupFrames', 'reducedFrames', 'canvasFrames',
  ...stageTimes,
  ...frameGroups.flatMap(key => ['slow' + key, 'stall' + key]),
]
function timings() {
  return {
    count: 0, loads: 0, loadMs: 0, longLoads: 0, timed: 0, stalled: 0, frames: 0, slowFrames: 0,
    paired: 0, highP50: 0, uneven: 0, measured: 0, loadCapped: 0,
    ...Object.fromEntries(stageFields.map(key => [key, 0])),
    ...Object.fromEntries(stageTimes.map(key => [key + 'Capped', 0])),
  }
}

function measure(contexts, r) {
  const labels = groups.renderer[1]
  const renderer = !r.measuredFrames ? labels[r.renderer] + ' (end only)'
    : r.canvasFrames === r.measuredFrames ? labels.canvas
    : r.canvasFrames ? 'Mixed renderers' : labels.webgl
  const label = groups.mode[1][r.mode] + ' · ' + renderer
  if (!contexts.has(label)) contexts.set(label, timings())
  const group = contexts.get(label)
  group.count++
  if (r.loadMs) {
    group.loads++
    group.loadMs += r.loadMs
    if (r.loadMs > launchTargetMs) group.longLoads++
    if (r.loadMs === reportSchema.loadMs) group.loadCapped++
  }
  if (!r.frames) return
  if (r.slowFrames <= r.frames) {
    group.frames += r.frames
    group.slowFrames += r.slowFrames
    if (r.stalls <= r.slowFrames) {
      group.timed++
      if (r.stalls) group.stalled++
    }
  }
  if (r.frameMs50 && r.frameMs50 <= r.frameMs95) {
    group.paired++
    if (r.frameMs50 > slowMs) group.highP50++
    else if (r.frameMs95 > slowMs) group.uneven++
  }
  // Keep both columns on exactly the same sample. The headline P95 can
  // still use an older or partial report that lacks a usable P99.
  if (r.frameMs95 && r.frameMs99 >= r.frameMs95) {
    addTime(group.p95 ??= histogram(), r.frameMs95)
    addTime(group.p99 ??= histogram(), r.frameMs99)
  }
  if (r.measuredFrames) {
    group.measured++
    for (const key of stageFields) group[key] += r[key]
    // Detect clipping before summing. Two uncapped attempts can also add
    // up to a field limit without losing any recorded time.
    for (const key of stageTimes) if (r[key] === reportSchema[key]) group[key + 'Capped']++
  }
}

function summary() {
  const total = bucket()
  const results = Object.fromEntries(reportSchema.outcome.map(key => [key, { count: 0, progress: 0 }]))
  const fields = Object.keys({ ...incidents, ...activity })
  const events = Object.fromEntries(fields.map(key => [key, { count: 0, hits: 0 }]))
  const dimensions = Object.keys(groups).map(key => ({ key, rows: new Map() }))
  const contexts = new Map()
  const network = { count: 0, waitMs: 0, waitCapped: false, drops: 0, stalls: 0, reconnected: 0, gaps: 0, sampled: 0, longest: 0 }
  let skipped = 0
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
    measure(contexts, r)
    if (r.mode === 'online') {
      network.count++
      network.waitMs += r.networkWaitMs
      if (r.networkWaitMs === reportSchema.networkWaitMs) network.waitCapped = true
      if (r.socketDrops) network.drops++
      if (r.networkStalls) network.stalls++
      if (r.reconnects) network.reconnected++
      if (r.stateGaps) {
        network.sampled++
        network.gaps += r.stateGaps
        network.longest = Math.max(network.longest, r.maxStateGapMs)
      }
    }
    for (const { key, rows } of dimensions) {
      let value = key === 'build' ? build : key === 'hidden' ? Number(r.hidden > 0) : r[key]
      if (value == null) continue
      if (key === 'build' && rows.size >= buildLimit && !rows.has(value)) value = 'Other builds'
      if (!rows.has(value)) rows.set(value, bucket())
      record(rows.get(value), r, trouble)
    }
  }
  return {
    consume,
    render: () => dashboard({
      total, results, events, dimensions: dimensions.filter(({ rows }) => rows.size), skipped, contexts, network,
    }),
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
function meanMs(ms, n, capped) {
  if (!n) return '—'
  if (capped) return '≥' + number(Math.floor(10 * ms / n) / 10) + ' ms'
  return (ms && ms / n < .1 ? '&lt;0.1' : number(ms / n)) + ' ms'
}
const rate = (n, d) => d ? `<td>${ratio(n, d)}<small>${sample(n, d)}</small></td>` : '<td>—</td>'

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
    const values = [group.finished, group.exits, group.trouble, group.stalls, group.rescues]
    return `<tr><th scope="row">${safeText(label)}</th><td>${number(group.count)}</td>
      ${values.map(value => rate(value, group.count)).join('')}
      <td>${percentile(group, .95)}<small>n = ${number(group.samples)}</small></td></tr>`
  })
  const note = rows.has('Other builds') ? `<p>Additional builds after the first ${buildLimit} are grouped together.</p>` : ''
  const columns = [title, 'Attempts', 'Finish', 'Exit', 'Incidents', 'Frame stall', 'Rescue', 'Frame P95']
  return '<div id="' + key + '">' + table(title, columns, lines) + note + '</div>'
}

const phases = {
  Gap: ['Between callbacks', 'Check browser scheduling and other work outside the measured callback.'],
  Update: ['Input and simulation', 'Repeat the same circuit with a smaller grid.'],
  Feedback: ['Feedback', 'Check audio, vibration and display preparation.'],
  Render: ['Render submission', 'Compare scene and HUD work on the same circuit in solo and split screen.'],
  Mixed: ['Mixed', 'No single stage took more than half of the interval.'],
}

function leadingPhase(group, target = '') {
  const headline = !target
  const n = key => group['slow' + key]
  const [first, next] = [...frameGroups].sort((a, b) => n(b) - n(a))
  if (!n(first)) return headline ? '' : '—'
  const tied = n(first) === n(next)
  const share = sample(n(first), frameGroups.reduce((sum, key) => sum + n(key), 0))
  const [name, check] = phases[first]
  const link = `<a href="#${target || 'stages'}">${tied ? 'Tie' : name}</a>`
  if (!headline) return link + '<small>' + share + (tied ? ' each' : '') + '</small>'
  if (tied) return '<p>Several categories tied for the most slow frames. <a href="#stages">Compare stage timings</a>.</p>'
  const label = first === 'Mixed' ? 'had no single dominant stage' : 'spent over half their time in ' + link
  return `<p class="lead"><strong>${share} measured slow frames</strong> ${label}.
    ${first === 'Mixed' ? '<a href="#stages">Review all stages</a>.' : check}</p>`
}

function byContext(contexts, combined) {
  const { measured } = combined
  const details = []
  const lines = [...contexts].sort(([, a], [, b]) => b.stalled - a.stalled || b.slowFrames - a.slowFrames)
    .map(([label, group]) => {
      const attempts = counted(group.count, 'attempt')
      // A single measured group already has the exact same timings in the overview.
      const separate = group.measured > 0 && group.measured < measured
      const target = separate ? 'stages-' + label.toLowerCase().replace(/[^a-z]+/g, '-') : 'stages'
      if (separate) details.push(stageTable(group, target, label))
      const count = group.measured ? `<a href="#${target}" aria-label="Stage timings for ${label}, ${attempts}">${attempts}</a>` : attempts
      return `<tr><th scope="row">${label}<small>${count}</small></th>
      ${rate(group.stalled, group.timed)}${rate(group.slowFrames, group.frames)}
      ${rate(group.highP50, group.paired)}${rate(group.uneven, group.paired)}
      <td>${group.p99 ? `${percentile(group.p95, .95)} / ${percentile(group.p99, .95)}<small>n = ${number(group.p99.samples)}</small>` : '—'}</td>
      <td>${meanMs(group.loadMs, group.loads, group.loadCapped)}<small>n = ${number(group.loads)}</small></td>
      ${measured ? '<td>' + leadingPhase(group, target) + '</td>' : ''}</tr>`
    })
  const columns = ['Mode · renderer', 'With stalls', 'Slow frames', 'High P50', 'Uneven', 'P95 / P99', 'First draw']
  if (measured) columns.push('Top slow stage')
  return `<div id="contexts" tabindex="-1">${table('Mode and renderer', columns, lines)}
    ${measured ? '<p>Choose a linked attempt count or a slow stage to inspect that row’s timings.</p>' : ''}
    <p>Rows start with the most attempts that stalled, then the most slow frames. Stalls exceed ${stallMs} ms.
    Slow frames exceed ${slowMs} ms. High P50 means the reported frame P50 exceeds ${slowMs} ms.
    In even samples the game picks the upper middle interval. Uneven means P50 stayed at or below the threshold while P95 exceeded it.
    Both use paired, rounded timings. First draw averages positive launch times.</p>
    <p>P95 / P99 shows the 95th percentile of each measure across attempts reporting both.
    Watch for spikes in P99 even below ${slowMs} ms. A 120 Hz display refreshes every 8.3 ms, so a 16 ms frame can skip a refresh.
    Reports do not record the actual refresh rate or count missed refreshes.</p>
    <p>“Mixed renderers” includes attempts with both WebGL and Canvas. The report cannot identify which renderer was active during a stall.
    “End only” shows the final renderer when frame samples lack that detail, including version 1.
    The symbol ≥ marks a lower bound when a recorded duration reached its limit.</p></div>
    ${stageTable(combined, 'stages')}
    ${details.length ? '<div class="breakdowns"><h3>Stage timings by mode and renderer</h3>' + details.join('') + '</div>' : ''}`
}

function stageTable(group, target, label = '') {
  const { measuredFrames: frames, measured, reducedFrames, canvasFrames, catchupFrames } = group
  if (!frames) return '<p>No frame stage measurements were available. Earlier clients report frame intervals only.</p>'
  const sum = prefix => frameGroups.reduce((n, key) => n + group[prefix + key], 0)
  const slow = sum('slow'), stalls = sum('stall')
  const mean = (field, n) => meanMs(group[field], n, group[field + 'Capped'])
  const rows = frameGroups.map(key => {
    const [name, hint] = phases[key]
    const means = key === 'Mixed' ? '<td>—</td><td>—</td>'
      : `<td>${mean('total' + key + 'Ms', frames)}</td><td>${mean('worst' + key + 'Ms', measured)}</td>`
    return `<tr><th scope="row">${name}<small>${hint}</small></th>
      ${rate(group['slow' + key], slow)}${rate(group['stall' + key], stalls)}${means}</tr>`
  })
  const sampleSize = counted(frames, 'measured frame') + ' from ' + counted(measured, 'attempt')
  const caption = 'Frame stage timings' + (label ? ' · ' + label : '')
  const intro = label ? '' : `<h3>Frame timing across measured attempts</h3>
    <p>${sampleSize}. Each slow frame or stall counts once in its column, under the stage that took over half the interval or Mixed.
    Stalls are also slow frames. Render time covers browser calls. GPU time is unknown.</p>`
  const section = `<div id="${target}" tabindex="-1">${intro}
    ${table(caption, ['Stage', 'Slow frames', 'Stalls', 'Mean per frame', 'Mean on worst frame'], rows)}
    <p>The last column averages the components of each attempt’s longest measured interval.
    Multiple simulation steps were due on ${ratio(catchupFrames, frames)} of measured frames.
    ${ratio(reducedFrames, frames)} used a reduced scene resolution and ${ratio(canvasFrames, frames)} used Canvas.</p>
    ${label ? '<a href="#contexts">Back to modes and renderers</a>' : ''}</div>`
  if (!label) return section
  return `<details><summary>${label}<small>${sampleSize}</small></summary>${section}</details>`
}

function priorities(group, network, events) {
  const findings = [
    ['Frame stalls', group.stalled, group.timed, 'contexts', 'Compare affected modes and renderers.'],
    ['High frame P50', group.highP50, group.paired, 'contexts', 'Repeat the same grid and circuit across renderers.'],
    ['Uneven frame times', group.uneven, group.paired, 'contexts', 'Look for spikes on an otherwise smooth run.'],
    [`First draw over ${launchTargetMs / 1000} s`, group.longLoads, group.loads, 'contexts', 'Compare the first launch with a repeat on the same circuit.'],
    ['Network holds', network.stalls, network.count, 'timings', 'Check online waits separately from frame timing.'],
  ]
  for (const [key, label] of Object.entries(incidents)) {
    if (key !== 'networkStalls') findings.push([label, events[key].count, group.count, 'outcomes', 'Check how often this incident repeated.'])
  }
  const top = findings.filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 3)
  if (!top.length) return '<p>No attempts met the ranking criteria. Check the slow-frame breakdown and sample sizes before comparing groups.</p>'
  return `<p>Up to three signals ranked by affected attempts. Samples may overlap. Check small groups against another run.</p>
    <ol class="signals">${top.map(([name, n, d, id, check]) => `<li>
      <a href="#${id}">${name}</a><span>${ratio(n, d)}<small>${sample(n, d)} attempts</small></span><p>${check}</p>
    </li>`).join('')}</ol>`
}

function dashboard(stats) {
  const { total, results, events, dimensions, skipped, contexts, network } = stats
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

  const combined = timings()
  for (const row of contexts.values()) for (const key in combined) combined[key] += row[key]
  const { loadMs, loads, frames, slowFrames } = combined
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
    ${metric('Incidents', ratio(trouble, count), sample(trouble, count))}
    ${metric('Frame time · P95', percentile(total, .95), 'Across attempt P95s · ' + measured)}
  </dl></div></header>
<main>
  <nav aria-label="Report sections"><a href="#hotspots">Bottlenecks</a><a href="#outcomes">Outcomes</a><a href="#timings">Performance</a><a href="#groups">Breakdowns</a><a href="#driving">Driving</a></nav>
  <section id="hotspots"><h2>Where to look first</h2>
    ${leadingPhase(combined)}
    ${priorities(combined, network, events)}
    <p class="scroll-hint">Scroll sideways in wide tables to compare every column.</p>
    ${byContext(contexts, combined)}
  </section>
  <section id="outcomes"><h2>Outcomes and reliability</h2>
    <p>Exits include attempts marked left or closed. The incident rate counts each attempt once for an error, a disconnect or any of the events below. Slow frames appear separately under Performance.</p>
    <div class="pair">
      ${table('How attempts ended', ['Outcome', 'Attempts', 'Mean progress'], lines)}
      ${eventTable('Reported incidents', incidents, events, count)}
    </div>
  </section>
  <section id="timings"><h2>Performance</h2>
    <p>Each timed attempt supplies its own 95th percentile frame time. The headline and tables show the 95th percentile of those values across attempts. Both P95 and P50 across attempts use nearest rank and exclude missing or zero timings. For two attempts, this P50 picks the lower P95.</p>
    <dl>
      ${metric('P50 of attempt P95s', percentile(total, .5), measured)}
      ${metric('Slow frames', ratio(slowFrames, frames), sample(slowFrames, frames) + ' frames')}
      ${metric('Mean load', meanMs(loadMs, loads, combined.loadCapped), counted(loads, 'timed load'))}
      ${metric('Mean network wait', meanMs(network.waitMs, network.count, network.waitCapped), counted(network.count, 'online attempt'))}
    </dl>
    <p>Slow frames exceed ${slowMs} ms. Stalls exceed ${stallMs} ms. Slow frame share pools reported frames, skipping attempts with more slow frames than total frames. Mean load includes positive durations. Network wait includes online attempts with zero wait.</p>
    ${network.count ? `<p>Of ${counted(network.count, 'online attempt')}, ${number(network.drops)} recorded a socket drop, ${number(network.stalls)} a network stall and ${number(network.reconnected)} a reconnect.</p>` : ''}
    ${network.gaps ? `<p>Longest gap between accepted updates was ${number(network.longest)}${network.longest === reportSchema.maxStateGapMs ? '+' : ''} ms
      across ${counted(network.gaps, 'gap')} in ${counted(network.sampled, 'online attempt')}.
      These intervals include browser scheduling and exclude interruptions. Network latency alone is unknown.</p>` : ''}
  </section>
  <section id="groups"><h2>Compare attempts</h2>
    <p>Logs show the server build at upload. Downloads show the client build. Mode shows how players joined. Race format compares the rules used in races. It excludes tutorials and earlier reports without a format. Input shows the last active control type. The Renderer table uses the final renderer. Each row uses its own attempt count. Frame stall and rescue rates count attempts with at least one such event. Compare samples of similar size and check for differences in mode or visibility.</p>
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
