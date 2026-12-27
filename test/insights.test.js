import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { newReport, reportBytes, reportSchema } from '../public/race-report.js'
import { routes } from '../public/catalog.js'
import { cars, pilots } from '../public/track.js'
import { insights } from '../scripts/insights.js'

const circuits = routes.map(route => route.title[1])
const entry = (data = {}, build = 'development') =>
  JSON.stringify({ turboTails: { ...newReport(data.version), ...data }, build })
const render = lines => insights([], [Buffer.from(lines.join('\n'))])
const plain = html => html.replaceAll(/<[^>]*>/g, ' ').replaceAll(/\s+/g, ' ').trim()
const row = (html, caption, label) => plain(rowHTML(html, caption, label))
function rowHTML(html, caption, label) {
  const table = html.split('<caption>' + caption + '</caption>')[1]?.split('</table>')[0]
  const found = table?.split('<tr>').find(line => line.startsWith('<th scope="row">' + label + '<'))
  assert.ok(found, 'Missing ' + caption + ' row for ' + label)
  return found
}

function linkedStage(html, label, stage = '') {
  const context = rowHTML(html, 'Mode and renderer', label)
  const links = [...context.matchAll(/<a\b[^>]*href="#(stages-[^"]+)"[^>]*>(.*?)<\/a>/gs)]
  const target = links.find(([, , text]) => plain(text).includes(stage))?.[1]
  assert.ok(target, 'Missing stage link for ' + label)
  const id = 'id="' + target + '"'
  assert.equal(html.split(id).length, 2, 'Expected one target for ' + label)
  const detail = html.match(/<details\b[^>]*>.*?<\/details>/gs)?.find(panel => panel.includes(id))
  assert.ok(detail, 'Missing stage details for ' + label)
  assert.ok(plain(detail.match(/<summary\b[^>]*>(.*?)<\/summary>/s)?.[1] ?? '').includes(label))
  const caption = 'Frame stage timings · ' + label
  assert.ok(detail.includes('<caption>' + caption + '</caption>'))
  if (stage) return row(detail, caption, stage)
}

test('attempts, overlapping incidents and repeated events use explicit, separate denominators', async () => {
  const html = await render([
    entry({ outcome: 'finish', progress: 100, padDrops: 3, assetErrors: 2, rescues: 4, input: 'pad' }),
    entry({ outcome: 'left', progress: 25, input: 'pad', frames: 12, slowFrames: 2, stalls: 2 }),
    entry({ outcome: 'close', progress: 90, hidden: 7, renderer: 'canvas', display: 'portrait', input: 'tilt', tilt: 'active' }),
    entry({ outcome: 'restart', circuit: 1, input: 'touch', mode: 'split', locale: 'es' }),
    entry({ outcome: 'disconnect', mode: 'online', networkWaitMs: 240, socketDrops: 2, reconnects: 1 }),
    entry({ outcome: 'finish', mode: 'online', networkStalls: 2 }),
    entry({ outcome: 'timeout', mode: 'solo' }),
    entry({ outcome: 'error', mode: 'tutorial', format: null }),
  ])
  const summary = plain(html.slice(html.indexOf('<body>'), html.indexOf('<main>')))
  assert.match(summary, /8 race attempts/)
  assert.match(summary, /Finished 25% 2 \/ 8 Left or closed 25% 2 \/ 8 Incidents 50% 4 \/ 8/)
  assert.equal(row(html, 'Reported incidents', 'Controller drops'), 'Controller drops 12.5% 1 / 8 3')
  assert.equal(row(html, 'Driving events', 'Rescues'), 'Rescues 12.5% 1 / 8 4')
  assert.equal(row(html, 'How attempts ended', 'Left'), 'Left 12.5% 1 / 8 25%')
  assert.match(row(html, 'Input', 'Controller'), /2 50% 1 \/ 2 50% 1 \/ 2 50% 1 \/ 2 50% 1 \/ 2 50% 1 \/ 2/)
  assert.match(row(html, 'Mode', 'Online'), /2 50% 1 \/ 2 0% 0 \/ 2 100% 2 \/ 2/)
  assert.match(plain(html), /Mean network wait 120 ms 2 online attempts/)
  assert.match(html, /Of 2 online attempts, 1 recorded a socket drop, 1 a network stall and 1 a reconnect/)
  for (const [caption, group] of [
    ['Renderer', 'Canvas'], ['Display shape', 'Portrait'], ['Page visibility', 'Hidden at least once'],
    ['Tilt status', 'Active'], ['Language', 'Español'], ['Circuit', circuits[1]],
  ]) assert.ok(row(html, caption, group).startsWith(group + ' 1 '))
  assert.ok(row(html, 'Driver', pilots[0]).startsWith(pilots[0] + ' 8 '))
  assert.ok(row(html, 'Kart', cars[0]).startsWith(cars[0] + ' 8 '))
})

test('format breakdown excludes earlier attempts and tutorials without losing mode or circuit counts', async () => {
  const unclassified = [
    entry({ version: 1 }), entry({ version: 2, mode: 'online' }), entry({ mode: 'tutorial', format: null }),
  ]
  assert.doesNotMatch(await render(unclassified), /href="#format"|id="format"|<caption>Race format/)
  const circuit = circuits.length - 1
  const html = await render([...unclassified, entry(), entry({ circuit, format: 'heist' }),
    entry({ circuit, format: 'heist', mode: 'online' }), entry({ format: 'private' })])
  assert.match(html, /href="#format"/)
  assert.match(row(html, 'Race format', 'Classic'), /^Classic 1 /)
  assert.match(row(html, 'Race format', 'The Heist'), /^The Heist 2 /)
  assert.match(row(html, 'Mode', 'Solo'), /^Solo 3 /)
  assert.match(row(html, 'Mode', 'Tutorial'), /^Tutorial 1 /)
  assert.match(row(html, 'Mode', 'Online'), /^Online 2 /)
  assert.ok(row(html, 'Circuit', circuits[circuit]).startsWith(circuits[circuit] + ' 2 '))
})

test('frame percentiles weight each timed attempt once, slow frame shares weight individual frames', async () => {
  const timed = Array.from({ length: 20 }, (_, i) => entry({
    outcome: 'finish', frames: i === 19 ? 810 : 10, slowFrames: i === 19 ? 100 : 0,
    frameMs95: i + 1, loadMs: i + 1,
  }))
  const html = await render([...timed,
    entry({ frames: 0, frameMs95: 999, circuit: 1 }),
    entry({ version: 1, frames: 2, slowFrames: 3, frameMs95: 0, circuit: 1 }),
  ])
  const metrics = plain(html)
  assert.match(metrics, /Frame time · P95 19 ms Across attempt P95s · n = 20/)
  assert.match(metrics, /P50 of attempt P95s 10 ms n = 20/)
  assert.match(metrics, /Slow frames 10% 100 \/ 1,000 frames/)
  assert.match(metrics, /Mean load 10.5 ms 20 timed loads/)
  assert.match(row(html, 'Circuit', circuits[0]), /19 ms n = 20$/)
  assert.match(row(html, 'Circuit', circuits[1]), /— n = 0$/)
  assert.doesNotMatch(html, /NaN|Infinity|undefined/)
})

test('mode and renderer reveal opposite stall patterns hidden by either dimension alone', async () => {
  const lines = []
  for (const mode of ['solo', 'split']) for (const renderer of ['webgl', 'canvas']) {
    const slow = (mode === 'solo') === (renderer === 'canvas')
    for (let i = 0; i < 10; i++) lines.push(entry({
      version: 1, mode, renderer, frames: 600, stalls: slow ? 1 : 0, slowFrames: slow ? 330 : 0,
      frameMs50: slow ? 33 : 16, frameMs95: slow ? 50 : 17, frameMs99: slow ? 70 : 18,
    }))
  }
  const html = await render(lines)
  for (const label of ['Solo', 'Split screen']) assert.match(row(html, 'Mode', label), /50% 10 \/ 20/)
  for (const label of ['WebGL', 'Canvas']) assert.match(row(html, 'Renderer', label), /50% 10 \/ 20/)
  for (const label of ['Solo · Canvas', 'Split screen · WebGL'])
    assert.match(row(html, 'Mode and renderer', label + ' (end only)'), /100% 10 \/ 10 55% 3,300 \/ 6,000 100% 10 \/ 10/)
  for (const label of ['Solo · WebGL', 'Split screen · Canvas'])
    assert.match(row(html, 'Mode and renderer', label + ' (end only)'), /0% 0 \/ 10 0% 0 \/ 6,000 0% 0 \/ 10/)
  assert.match(plain(html), /Frame stalls 50% 20 \/ 40 attempts/)
  assert.match(html, /No frame stage measurements/)
  assert.doesNotMatch(html, /Top slow stage|href="#stages|<caption>Frame stage timings/)
})

test('a renderer switch cannot move stalls into either single-renderer group', async () => {
  const frames = { frames: 2, measuredFrames: 2 }
  const html = await render([
    entry({ ...frames, renderer: 'canvas' }),
    entry({ ...frames, renderer: 'webgl', canvasFrames: 2 }),
    entry({ ...frames, renderer: 'canvas', canvasFrames: 1, stalls: 1, slowFrames: 1,
      stallGap: 1, slowGap: 1, totalGapMs: 120, worstGapMs: 110, worstMs: 110 }),
    entry({ ...frames, mode: 'split', slowFrames: 1, slowFeedback: 1, totalFeedbackMs: 32, worstFeedbackMs: 24, worstMs: 24 }),
    entry({ version: 1, renderer: 'canvas', frames: 10 }),
    entry({ renderer: 'webgl', frames: 10 }),
  ])
  for (const label of ['Canvas', 'WebGL', 'Canvas (end only)', 'WebGL (end only)'])
    assert.match(row(html, 'Mode and renderer', 'Solo · ' + label), /1 attempt 0% 0 \/ 1/)
  assert.match(row(html, 'Mode and renderer', 'Solo · Mixed renderers'), /1 attempt 100% 1 \/ 1/)
  assert.equal(html.match(/<caption>Frame stage timings · /g)?.length, 4)
  for (const label of ['Solo · Canvas', 'Solo · WebGL']) {
    linkedStage(html, label)
    assert.doesNotMatch(rowHTML(html, 'Mode and renderer', label + ' (end only)'), /href="#stages-/)
  }
  assert.match(linkedStage(html, 'Solo · Mixed renderers', 'Between callbacks'), /100% 1 \/ 1 100% 1 \/ 1 60 ms 110 ms$/)
  assert.match(linkedStage(html, 'Split screen · WebGL', 'Feedback'), /100% 1 \/ 1 — 16 ms 24 ms$/)
  assert.match(row(html, 'Renderer', 'Canvas'), /^Canvas 3 /)
  assert.match(html, /The Renderer table uses the final renderer/)
})

test('per-frame upper P50 and nearest rank across two attempts use distinct sample positions', async () => {
  // The first pair is 12 and 24 ms. Its reported P50 is 24, above the slow
  // threshold even though the usual midpoint would be 18.
  const text = plain(await render([
    entry({ frames: 2, frameMs50: 24, frameMs95: 24, slowFrames: 1 }),
    entry({ frames: 2, frameMs50: 16, frameMs95: 16 }),
  ]))
  assert.match(text, /High frame P50 50% 1 \/ 2 attempts/)
  assert.match(text, /upper middle interval/)
  assert.match(text, /P50 of attempt P95s 16 ms n = 2/)
})

test('rare spikes below the slow threshold remain visible in the paired P99', async () => {
  // One or thirty 16 ms intervals in a thousand can leave the same P95.
  const base = { frames: 1000, measuredFrames: 1000, frameMs50: 8, frameMs95: 8, worstMs: 16 }
  const one = await render([entry({ ...base, frameMs99: 8 })])
  assert.match(rowHTML(one, 'Mode and renderer', 'Solo · WebGL'), /href="#stages"[^>]*>1 attempt<\/a>/)
  assert.doesNotMatch(one, /<details>/)
  const thirty = await render([entry({ ...base, frameMs99: 16 })])
  assert.match(row(one, 'Mode and renderer', 'Solo · WebGL'), /8 ms \/ 8 ms n = 1/)
  assert.match(row(thirty, 'Mode and renderer', 'Solo · WebGL'), /8 ms \/ 16 ms n = 1/)
  assert.match(thirty, /No attempts met the ranking criteria/)
  assert.match(thirty, /120 Hz display refreshes every 8.3 ms/)
  assert.match(thirty, /do not record the actual refresh rate/)
})

test('P95 and P99 share one valid attempt sample in each context', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => entry({
    version: 1, frames: i === 19 ? 10000 : 100, frameMs95: i + 1, frameMs99: i + 4,
  }))
  const html = await render([...rows,
    entry({ frames: 10, frameMs95: 200 }), entry({ frames: 40, frameMs95: 99, frameMs99: 33 }),
    entry({ frameMs95: 100, frameMs99: 140 }), entry({ frames: 100, frameMs99: 90 }),
    entry({ mode: 'split', frames: 200, frameMs95: 16, frameMs99: 1000 }),
  ])
  assert.match(row(html, 'Mode and renderer', 'Solo · WebGL (end only)'), /19 ms \/ 22 ms n = 20/)
  assert.match(row(html, 'Mode and renderer', 'Split screen · WebGL (end only)'), /16 ms \/ 1000\+ ms n = 1/)
  assert.match(plain(html), /Across attempt P95s · n = 23/)
})

test('stage bounds follow each capped report, even when averages fall below that limit', async () => {
  const base = { mode: 'online', frames: 120000, measuredFrames: 120000, worstGapMs: 5000,
    slowFrames: 120000, stalls: 1, networkStalls: 1 }
  const html = await render([
    entry({ ...base, loadMs: reportSchema.loadMs, networkWaitMs: reportSchema.networkWaitMs,
      slowRender: 120000, stallRender: 1, worstMs: reportSchema.worstMs,
      totalGapMs: 1000000, totalRenderMs: reportSchema.totalRenderMs, worstRenderMs: reportSchema.worstRenderMs }),
    entry({ ...base, loadMs: 1200, slowGap: 120000, stallGap: 1, worstMs: 5040,
      totalGapMs: 2600000, totalRenderMs: 1200000, worstRenderMs: 40 }),
  ])
  assert.match(row(html, 'Frame stage timings', 'Render submission'), /≥20 ms ≥5,020 ms$/)
  const gap = row(html, 'Frame stage timings', 'Between callbacks')
  assert.match(gap, /15 ms 5,000 ms$/)
  assert.doesNotMatch(gap, /≥/)
  assert.match(plain(html), /Mean load ≥1,800,600 ms.*Mean network wait ≥1,800,000 ms/)
})

test('stage timings pool measured frames and average one longest interval per measured attempt', async () => {
  const html = await render([
    entry({ version: 1, frames: 1000, slowFrames: 550, stalls: 7, frameMs50: 30, frameMs95: 55 }),
    entry({ frames: 20, measuredFrames: 10, slowFrames: 6, stalls: 2, catchupFrames: 5, reducedFrames: 10,
      slowUpdate: 4, stallUpdate: 1, slowGap: 1, slowMixed: 1, stallMixed: 1,
      totalGapMs: 120, totalUpdateMs: 240, totalFeedbackMs: 20, totalRenderMs: 78,
      worstGapMs: 18, worstUpdateMs: 76, worstFeedbackMs: 2, worstRenderMs: 18, worstMs: 114 }),
    entry({ mode: 'split', frames: 30, measuredFrames: 30, renderer: 'canvas', slowFrames: 3, stalls: 1,
      canvasFrames: 30, slowRender: 3, stallRender: 1, totalGapMs: 250, totalUpdateMs: 60,
      totalFeedbackMs: 35, totalRenderMs: 310, worstGapMs: 10, worstUpdateMs: 8, worstFeedbackMs: 2,
      worstRenderMs: 89, worstMs: 109 }),
  ])
  const text = plain(html)
  assert.match(text, /4 \/ 9 measured slow frames spent over half their time in Input and simulation/)
  assert.match(text, /40 measured frames from 2 attempts/)
  assert.match(text, /12.5% of measured frames. 25% used a reduced scene resolution and 75% used Canvas/)
  assert.match(text, /GPU time is unknown/)
  assert.match(row(html, 'Frame stage timings', 'Input and simulation'), /44.4% 4 \/ 9 33.3% 1 \/ 3 7.5 ms 42 ms$/)
  assert.match(row(html, 'Frame stage timings', 'Mixed'), /11.1% 1 \/ 9 33.3% 1 \/ 3 — —$/)
  assert.match(linkedStage(html, 'Split screen · Canvas', 'Render submission'), /100% 3 \/ 3 100% 1 \/ 1 10.3 ms 89 ms$/)
  assert.match(linkedStage(html, 'Solo · WebGL', 'Input and simulation'), /66.7% 4 \/ 6 50% 1 \/ 2 24 ms 76 ms$/)
  assert.equal(html.split('id="stages"').length, 2)
  assert.match(html, /href="#stages"/)
})

test('equal slow-frame counts remain ties and mixed intervals stay unattributed', async () => {
  const partial = { frames: 600, measuredFrames: 300, slowFrames: 25 }
  const tied = await render([
    entry({ ...partial, slowUpdate: 5 }), entry({ ...partial, slowRender: 5 }),
    entry({ mode: 'split' }), entry({ version: 1, mode: 'online' }),
  ])
  assert.match(row(tied, 'Mode and renderer', 'Solo · WebGL'), /Tie 5 \/ 10 each/)
  assert.match(rowHTML(tied, 'Mode and renderer', 'Solo · WebGL'), /href="#stages"/)
  assert.doesNotMatch(tied, /href="#stages-|<caption>Frame stage timings · /)
  assert.match(tied, /Several categories tied/)
  const mixed = await render([entry({ ...partial, slowMixed: 10 })])
  assert.match(plain(mixed), /10 \/ 10 measured slow frames had no single dominant stage/)
  assert.doesNotMatch(mixed, /NaN|Infinity|undefined/)
})

test('first draw, cadence and online holds use their own eligible attempts and stable links', async () => {
  const html = await render([
    entry({ version: 1, mode: 'online', networkStalls: 1, networkWaitMs: 900, loadMs: 1000 }),
    entry({ mode: 'online', stateGaps: 4, maxStateGapMs: reportSchema.maxStateGapMs }),
    entry({ frames: 40, frameMs50: 20, frameMs95: 21, slowFrames: 5, loadMs: 1100 }),
    entry({ frames: 40, frameMs50: 16, frameMs95: 40, slowFrames: 3 }),
    entry({ frames: 40, frameMs95: 30, slowFrames: 10 }),
  ])
  const text = plain(html)
  assert.match(text, /Uneven frame times 100% 2 \/ 2 attempts.*First draw over 1 s 50% 1 \/ 2 attempts.*Network holds 50% 1 \/ 2 attempts/)
  assert.match(text, /Longest gap between accepted updates was 10,000\+ ms across 4 gaps in 1 online attempt/)
  assert.match(text, /Mean network wait 450 ms 2 online attempts/)
  assert.doesNotMatch(html, /NaN|Infinity|undefined/)
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes('id="' + id + '"'), id)
})

test('rare events remain distinguishable from zero or universal rates after rounding', async () => {
  for (const [slowFrames, share] of [[0, '0%'], [1, '&lt;0.1%'], [9999, '&gt;99.9%'], [10000, '100%']]) {
    const html = await render([entry({ frames: 10000, slowFrames })])
    assert.ok(html.includes('<dt>Slow frames</dt><dd>' + share + '<small>'))
  }
})

test('chunk boundaries, oversized records and invalid fields never expose raw log content', async () => {
  const secret = '<img src="https://example.invalid/">'
  const bad = [
    'diagnostic ' + secret, 'null', '{}', '{', JSON.stringify(newReport()),
    entry({ driver: reportSchema.driver + 1 }), entry({ outcome: secret }), entry({ extra: secret }),
    entry({}, secret), JSON.stringify({ ...JSON.parse(entry()), extra: secret }),
    'x'.repeat(reportBytes * 50) + entry(),
  ]
  const body = Buffer.from([...bad, '   ', entry({ outcome: 'finish' }, 'aB3deFG_9H-j')].join('\r\n'))
  function* chunks() {
    for (let i = 0; i < body.length; i += 61) yield body.subarray(i, i + 61)
  }
  const html = await insights([], chunks())
  assert.equal(html, await render([body.toString()]))
  assert.ok(html.includes(numberOfSkipped(bad.length)))
  assert.match(html, /<h1>1 race attempt<\/h1>/)
  assert.match(html, /aB3deFG_9H-j/)
  assert.match(html, /default-src 'none'/)
  assert.match(html, /<style>.*@media/s)
  assert.doesNotMatch(html, /https?:|src=|<script|<img|<iframe|example\.invalid|turboTails|diagnostic/i)
})

function numberOfSkipped(n) {
  return 'Ignored lines · ' + n + ' invalid or unrelated'
}

test('an empty input has instructions and no invented timing samples', async () => {
  const html = await render(['garbage', '', ' '])
  assert.ok(html.includes(numberOfSkipped(1)))
  assert.match(html, /No race data/)
  assert.doesNotMatch(html, /<table>|NaN|Infinity|undefined/)
})

test('the overflow timing bucket is a lower bound', async () => {
  const html = await render([entry({ frames: 4, frameMs95: 1000, worstMs: 1228 })])
  assert.match(html, /1000\+ ms/)
})

test('build cardinality stays bounded without discarding later attempts', async () => {
  const html = await render(Array.from({ length: 200 }, (_, i) => entry({}, String(i).padStart(12, '0'))))
  assert.match(html, /200 race attempts/)
  assert.match(row(html, 'Build', 'Other builds'), /^Other builds 184 /)
  assert.doesNotMatch(html, /000000000199/)
})

test('CLI merges files without a trailing newline identically to piped JSON lines', t => {
  const path = mkdtempSync(join(tmpdir(), 'race-report-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  const lines = [entry({ mode: 'split' }), entry({ outcome: 'restart' })]
  const files = lines.map((line, i) => {
    const file = join(path, String(i))
    writeFileSync(file, line)
    return file
  })
  const script = join(import.meta.dirname, '../scripts/insights.js')
  const direct = execFileSync(process.execPath, [script, ...files], { encoding: 'utf8' })
  const piped = execFileSync(process.execPath, [script], { input: lines.join('\n'), encoding: 'utf8' })
  assert.equal(direct, piped)
  assert.match(direct, /^<!doctype html>/)
  assert.match(direct, /2 race attempts/)
})
