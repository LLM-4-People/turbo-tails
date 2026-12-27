// Release-only proof. The live browser receives the resulting eligibility
// bits. Neither Node nor a GPU service participates in the frame loop.
import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { atmosphereField } from '../public/atmosphere.js'
import { biomeFor, routes } from '../public/catalog.js'
import { ink, rgb, stride, surfaceStream } from '../public/stream.js'
import { daylight } from '../public/vista.js'
import { groundPairs } from './ground-pairs.js'
import { isEntry } from './runtime.js'

const record = new URL('./ground-record.json', import.meta.url)
const gate = new URL('../public/ground-approval.js', import.meta.url)
const digest = value => hash('sha256', value)
const encode = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength).toString('base64')

// One tessellated viewport exercises the actual packed vertex layout,
// distance fades, reflected surfaces, ice, rail, wall and gravel edges.
function panels() {
  const stream = surfaceStream(64)
  const materials = [0,1,2,3,4,5,6,7,8,9,10,11,12,-11,-48,-49]
  for (const [i, material] of materials.entries()) {
    for (const [j, [u, v]] of [[0,0],[1,0],[1,1],[0,1]].entries()) {
      const z = v ? 86 : 4
      const x = ((i%4 + u) / 2 - 1) * z
      const y = ((Math.floor(i/4) + v) / 2 - 1) * z
      const axis = material === 12 || material === -49 ? [.8,.6,1] : [2,1,i%2]
      stream.point((4*i+j)*stride, [x,y,z], ink(material,0xdac2ab),
        material < 0 ? u : 28*u-14, 112+117*v, 1, axis)
    }
  }
  return encode(stream.data)
}

const poses = [
  { width:224, height:128, clock:[17], front:[0,0,0,0], passage:[0,0,0,0], dive:[0,0,0,0] },
  { width:224, height:128, clock:[1033], front:[0,0,0,0], passage:[135,217,107,1], dive:[0,0,0,0] },
  { width:997, height:559, clock:[602], front:[1,.93,.81,.17], passage:[0,0,0,0], dive:[0,0,0,0] },
]
const pixels = poses.reduce((sum, p) => sum + p.width*p.height, 0)

function palette(index) {
  const p = daylight[index]
  return {
    haze:rgb(p.haze), sun:rgb(p.sun), trimLight:rgb(p.trim), roadTone:rgb(p.road),
    vergeTone:rgb(p.verge), skyTone:p.skyTone, scatter:p.scatter, flora:p.flora,
    lens:[1,1,0,0], beam:[-.6,.4,3,.85], trackForward:[0,1,0], lightDir:[.48,.8,.36],
    band:[62,264,.92,.87], mistColor:[.4,.51,.72], paper:[0], skyOffset:[.039],
  }
}

export async function groundJob() {
  const source = file => readFileSync(new URL(file,import.meta.url), 'utf8').replaceAll('\r\n','\n')
  const worker = source('./ground-egl.py')
  const pairs = await groundPairs()
  assert.equal(pairs.length, routes.length)
  assert.ok(routes.length > 0 && routes.length <= 23, 'Review the native work limit before adding courses')
  const forms = pairs[0].map(({baseline}) => baseline)
  assert.equal(forms.length, 2)
  const courses = routes.map(({world, name}, course) => {
    const sources = pairs[course].map(({baseline, candidate}, i) => {
      assert.deepEqual(baseline, forms[i])
      assert.equal(candidate[0], baseline[0])
      assert.notEqual(candidate[1], baseline[1])
      return candidate[1]
    })
    assert.equal(sources.length, forms.length)
    return { name, world, circuit:biomeFor(course), vectors:palette(course), sources }
  })
  const data = { worker:digest(worker), browser:digest(source('./ground-browser.js')), poses, vertices:panels(), weather:encode(atmosphereField().pixels), forms, courses }
  const bytes = JSON.stringify(data)
  return {
    id:digest(bytes),
    emit:() => worker.replace('INPUT_PAYLOAD', deflateSync(bytes).toString('base64')),
    data:JSON.parse(bytes),
  }
}

const hex = /^[0-9a-f]{64}$/
function fields(object, keys) {
  assert.deepEqual(Object.keys(object).sort(), keys.split(' ').sort())
}

// Reject incomplete and stale reports. Mismatch or unstable readback
// disqualifies the affected course, including either form of its source.
export function exactCourses(report, id, renderer) {
  fields(report, 'id renderer rows')
  assert.equal(report.id, id, 'Stale ground shader evidence')
  assert.equal(report.renderer, renderer)
  assert.equal(report.rows.length, routes.length)
  let mask = 0
  for (const [i, row] of report.rows.entries()) {
    assert.equal(row.length, 2)
    let exact = true
    for (const [index,form] of row.entries()) {
      fields(form, 'course form draws pixels reference control trial changed')
      assert.equal(form.course, i)
      assert.equal(form.form, index)
      assert.equal(form.draws, 3 * poses.length)
      assert.equal(form.pixels, pixels)
      for (const key of ['reference','control','trial'])
        assert.ok(typeof form[key] === 'string' && hex.test(form[key]))
      if (form.reference !== form.control) exact = false
      assert.ok(Number.isInteger(form.changed) && form.changed >= 0 && form.changed <= pixels)
      assert.equal(form.reference === form.trial, form.changed === 0)
      if (form.changed) exact = false
    }
    if (exact) mask |= 1 << i
  }
  return mask
}

export function eligibility(report, id) {
  if (report === null) return 0
  fields(report, 'native browser')
  return exactCourses(report.native, id, 'NVIDIA RTX GLES3') & exactCourses(report.browser, id, 'WebGL2')
}

export function approvedSource(mask) {
  return `// Generated by npm run verify:ground. A missing course always uses the common shader.
const mask = ${mask}
export const courseApproved = course =>
  Number.isInteger(course) && course >= 0 && course < ${routes.length} && !!(mask & (1 << course))
`
}

async function command([action = 'check', ...rest]) {
  if (action === '--help') {
    console.log(`Optional release verification for ground programs

Normal builds and game sessions use the checked-in eligibility bits.
Run npm run verify:ground to check them locally without a GPU worker.
Run npm run verify:ground -- reset to return every course to the common shader.

To qualify a new release, run both comparisons on the same checkout.
  npm run --silent verify:ground -- browser > browser.json
  npm run --silent verify:ground -- emit > proof.py

Review proof.py before running it on a trusted, idle NVIDIA RTX host.
The native job needs Python 3, nvidia-smi, EGL and GLES 3.
For an idle dedicated device run
  timeout -k 2s 58s python3 -I -B -S proof.py > native.json

On a shared device with ample headroom, use the paced mode instead.
It checks load before each small batch and pauses during activity.
  timeout -k 2s 58s python3 -I -B -S proof.py --paced > native.json

If either comparison stops early, discard its output.
Import only trusted reports.
  npm run verify:ground -- import browser.json < native.json

Exactness applies to the sampled images on those renderers.
Benchmark target devices separately for frame-time improvement.`)
    return
  }
  assert.ok(rest.length === (action === 'import' ? 1 : 0) && ['check','emit','import','reset','browser'].includes(action))
  const job = await groundJob()
  if (action === 'emit') process.stdout.write(job.emit())
  else if (action === 'browser') {
    const { browserProof } = await import('./ground-browser.js')
    const report = await browserProof(job)
    exactCourses(report, job.id, 'WebGL2')
    console.log(JSON.stringify(report))
  } else {
    const read = path => JSON.parse(readFileSync(path,'utf8'))
    const report = action === 'reset' ? null : action === 'import'
      ? { native:read(0), browser:read(rest[0]) } : read(record)
    const mask = eligibility(report, job.id)
    const output = approvedSource(mask)
    if (action === 'check') assert.equal(readFileSync(gate,'utf8'), output)
    else {
      writeFileSync(record, JSON.stringify(report, null, 2) + '\n')
      writeFileSync(gate, output)
    }
    console.log(job.id, 'eligible courses', routes.flatMap((_,i) => mask & (1 << i) ? [i] : []))
  }
}

if (isEntry(import.meta)) await command(process.argv.slice(2))
