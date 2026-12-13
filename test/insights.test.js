import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { newReport, reportBytes, reportSchema } from '../public/race-report.js'
import { cars, circuits, pilots } from '../public/track.js'
import { insights } from '../scripts/insights.js'

const entry = (data = {}, build = 'development') => JSON.stringify({ turboTails: { ...newReport(), ...data }, build })
const render = lines => insights([], [Buffer.from(lines.join('\n'))])
const plain = html => html.replaceAll(/<[^>]*>/g, ' ').replaceAll(/\s+/g, ' ').trim()
function row(html, caption, label) {
  const table = html.split('<caption>' + caption + '</caption>')[1]?.split('</table>')[0]
  const found = table?.split('<tr>').find(line => line.startsWith('<th scope="row">' + label + '<'))
  assert.ok(found, 'Missing ' + caption + ' row for ' + label)
  return plain(found)
}

test('attempts, overlapping incidents and repeated events use explicit, separate denominators', async () => {
  const html = await render([
    entry({ outcome: 'finish', progress: 100, padDrops: 3, assetErrors: 2, rescues: 4, input: 'pad' }),
    entry({ outcome: 'left', progress: 25, input: 'pad', stalls: 2 }),
    entry({ outcome: 'close', progress: 90, hidden: 7, renderer: 'canvas', display: 'portrait', input: 'tilt', tilt: 'active' }),
    entry({ outcome: 'restart', circuit: 1, input: 'touch', mode: 'split', locale: 'es' }),
    entry({ outcome: 'disconnect', mode: 'online', networkWaitMs: 240, socketDrops: 2, reconnects: 1 }),
    entry({ outcome: 'finish', mode: 'online', networkStalls: 2 }),
    entry({ outcome: 'timeout', mode: 'solo' }),
    entry({ outcome: 'error', mode: 'tutorial' }),
  ])
  const summary = plain(html.slice(html.indexOf('<body>'), html.indexOf('<main>')))
  assert.match(summary, /8 race attempts/)
  assert.match(summary, /Finished 25% 2 \/ 8 Left or closed 25% 2 \/ 8 Trouble 50% 4 \/ 8/)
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

test('frame percentiles weight each timed attempt once, slow frame shares weight individual frames', async () => {
  const timed = Array.from({ length: 20 }, (_, i) => entry({
    outcome: 'finish', frames: i === 19 ? 810 : 10, slowFrames: i === 19 ? 100 : 0,
    frameMs95: i + 1, loadMs: i + 1,
  }))
  const html = await render([...timed,
    entry({ frames: 0, frameMs95: 999, circuit: 1 }),
    entry({ frames: 2, slowFrames: 3, frameMs95: 0, circuit: 1 }),
  ])
  const metrics = plain(html)
  assert.match(metrics, /Frame time · P95 19 ms Across attempt P95s · n = 20/)
  assert.match(metrics, /Median frame P95 10 ms n = 20/)
  assert.match(metrics, /Slow frames 10% 100 \/ 1,000 frames/)
  assert.match(metrics, /Mean load 10.5 ms 20 timed loads/)
  assert.match(row(html, 'Circuit', circuits[0]), /19 ms n = 20$/)
  assert.match(row(html, 'Circuit', circuits[1]), /— n = 0$/)
  assert.doesNotMatch(html, /NaN|Infinity|undefined/)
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
