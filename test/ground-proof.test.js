import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { routes } from '../public/catalog.js'
import { recipeFor } from '../public/ground-recipe.js'
import { courseApproved } from '../public/ground-approval.js'
import { approvedSource, eligibility, exactCourses, groundJob, recipeSource } from '../scripts/ground-proof.js'

test('release evidence names the current programs, fixture and generated gate', async () => {
  const job = await groundJob()
  const code = job.emit()
  const data = inflateSync(Buffer.from(code.match(/b64decode\('([A-Za-z0-9+/=]+)'/)[1], 'base64'))
  assert.equal(hash('sha256', data), job.id)
  const probe = JSON.parse(data)
  assert.equal(probe.courses.length, routes.length)
  assert.equal(readFileSync(new URL('../public/ground-recipe.js',import.meta.url),'utf8'), recipeSource())
  for (const [course,r] of probe.courses.entries()) {
    assert.equal(r.recipe, recipeFor(course))
    assert.ok(Number.isInteger(r.recipe) && r.recipe >= 1 && r.recipe <= 7)
  }
  assert.equal(probe.forms.length, 2)
  assert.deepEqual(probe.poses.map(p => [p.width,p.height]), [[224,128],[224,128],[997,559]])
  assert.equal(Buffer.from(probe.vertices, 'base64').length, 64*40)
  const record = JSON.parse(readFileSync(new URL('../scripts/ground-record.json',import.meta.url),'utf8'))
  const mask = eligibility(record, job.id)
  assert.equal(readFileSync(new URL('../public/ground-approval.js',import.meta.url),'utf8'), approvedSource(mask))
  for (const course of routes.keys()) assert.equal(courseApproved(course), !!(mask & (1 << course)))
  for (const invalid of [-1,0.5,null,'0',routes.length,32,NaN]) assert.equal(courseApproved(invalid), false)
})

const id = 'a'.repeat(64)
const bad = 'c'.repeat(64)
function receipt() {
  const rows = routes.map((_,course) => {
    const good = hash('sha256', String(course))
    return [0,1].map(form => ({
      course, form, draws:9, pixels:614667, reference:good, control:good, trial:good, changed:0,
    }))
  })
  return { native:{ id, rows, renderer:'NVIDIA RTX GLES3' },
    browser:{ id, rows:structuredClone(rows), renderer:'WebGL2' } }
}

test('a one-pixel mismatch in either form disqualifies exactly that course', () => {
  assert.equal(eligibility(null,id), 0)
  const report = receipt()
  const all = 2 ** routes.length - 1
  assert.equal(exactCourses(report.browser,id,'WebGL2'), all)
  assert.equal(eligibility(report,id), all)
  Object.assign(report.native.rows[0][0], { trial:bad, changed:1 })
  Object.assign(report.browser.rows.at(-1)[1], { trial:bad, changed:1 })
  assert.equal(eligibility(report,id), all - 1 - 2 ** (routes.length-1))
  report.browser.rows[1][0].control = bad
  assert.equal(eligibility(report,id), all - 3 - 2 ** (routes.length-1))
})

test('reject stale, reordered, duplicated or incomplete evidence', () => {
  assert.throws(() => eligibility({ native:receipt().native },id))
  assert.throws(() => eligibility({ browser:receipt().browser },id))
  for (const change of [
    r => r.id = bad, r => r.renderer = 'software', r => r.rows.pop(),
    r => r.rows.reverse(), r => r.rows[0].reverse(), r => r.rows[1].pop(),
    r => r.rows[0][1] = r.rows[0][0],
    r => r.rows[0][1].changed = 1, r => r.rows[0][0].trial = bad,
    r => r.rows[0][0].draws--, r => r.rows[0][1].pixels--, r => r.extra = true,
  ]) {
    for (const key of ['native','browser']) {
      const report = receipt()
      change(report[key])
      assert.throws(() => eligibility(report,id))
    }
  }
})

test('native release worker pauses on load and aborts on unsafe samples', t => {
  const result = spawnSync('python3', ['-I','-B','-S','ground-idle.py'], {
    cwd:import.meta.dirname, encoding:'utf8', timeout:5000,
  })
  if (result.error?.code === 'ENOENT') return t.skip('Optional native probe needs Python 3')
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
})

test('selector trials propose the first exact alternative without granting approval', () => {
  const name = routes[0].name
  const trials = { [name]:[[7,0,1],[5,7,0],[6,0,0],[4,0,0]] }
  assert.match(recipeSource(trials), /const recipes = '67+'/)
  assert.equal(recipeSource({ [name]:[[5,1,0]] }), recipeSource({}))
  for (const invalid of [0,8,-1,1.2,'7']) assert.throws(() => recipeSource({ [name]:[[invalid,0,0]] }))
  for (const rows of [[[1,0]],[[1,-2,0]],[[1,0,0],[1,0,0]]]) assert.throws(() => recipeSource({ [name]:rows }))
  assert.throws(() => recipeSource({ missing:[[1,0,0]] }))
  for (const invalid of [null,'1',-1,2.5,NaN,routes.length]) assert.equal(recipeFor(invalid),0)
  assert.equal(eligibility(null,id),0)
})

test('raw and compacted comparisons use matching controls unique to each course', () => {
  const report = receipt()
  const row = report.browser.rows[0]
  Object.assign(row[1], { reference:bad, control:bad, trial:bad })
  assert.equal(eligibility(report,id), 2 ** routes.length - 2)
  Object.assign(row[0], report.browser.rows[1][0], {course:0})
  assert.throws(() => eligibility(report,id), /Duplicate course reference/)
})
