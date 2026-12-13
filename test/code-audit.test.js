import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { auditProject } from '../scripts/code-audit.js'
import { parseModule } from '../scripts/javascript.js'
import { cloneIndex } from '../scripts/clones.js'

function project(t, files, scripts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'code-audit-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, source] of Object.entries({
    'package.json': JSON.stringify({ scripts }),
    'public/index.html': '<script type="module" src="./main.js"></script>',
    'public/main.js': '',
    ...files,
  })) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
  return root
}

test('trace package commands, test globs, lazy modules, workers and forwarded names without executing them', (t) => {
  const root = project(t, {
    'public/main.js': `
      import start, { draw } from './boot.js'
      import * as env from './env.js'
      start(env.label)
      draw()
      new Worker(new URL('./mesh.js', import.meta.url))
    `,
    'public/boot.js': `
      import { begin } from './env.js'
      export default begin
      export { render as draw } from './env.js'
    `,
    'public/mesh.js': "const { bake: run } = await import('./lazy.js?worker'); run()",
    'public/env.js': 'export const label = 1, begin = () => {}, render = () => {}, sample = 2',
    'public/lazy.js': 'export const bake = () => {}',
    'server.js': "import './side.js'",
    'side.js': "throw Error('never evaluated')",
    'scripts/task.mjs': "import data from './layout.json' with { type: 'json' }; console.log(data)",
    'scripts/layout.json': '{}',
    'test/example.test.js': "const api = await import('/env.js'); console.log(api.sample)",
    'scratch/note.js': 'incomplete(',
    'node_modules/vendor/index.js': 'incomplete(',
  }, { start: 'node --watch server.js', test: 'node --test test/*.test.js', build: 'node scripts/task.mjs' })
  const result = auditProject(root)
  assert.deepEqual(result.issues, [])
  assert.equal(result.files, 9)
  assert.deepEqual(result.testOnly.map((item) => item.message), ['sample'])
})

test('lexical reads distinguish closures, shadowed imports, recursion, updates and positional parameters', (t) => {
  const root = project(t, {
    'public/main.js': `import { log as hidden } from 'logger'
      function run(hidden, value, extra) {
        const { a, b } = value
        const timer = setInterval(() => clearInterval(timer), 10)
        let stale = 1
        stale++
        function recurse() { return recurse() }
        return [a].map((_, i) => hidden(i))
        track(b)
      }
      run(console.log, {})
    `,
  })
  const { issues } = auditProject(root)
  const first = issues.find((item) => item.kind === 'unused-import')
  assert.deepEqual([first.file, first.line, first.column, first.message], ['public/main.js', 1, 17, 'hidden'])
  assert.deepEqual(issues.map((item) => item.kind + ' ' + item.message).sort(), [
    'unreachable Statement follows unconditional exit',
    'unused-binding recurse',
    'unused-binding stale',
    'unused-import hidden',
    'unused-parameter extra',
  ])
})

test('unused bindings and exports stay visible despite aliasing, side effects and unreachable cycles', (t) => {
  const root = project(t, {
    'public/main.js': `
      import { shown } from './facade.js'
      import './init.js'
      const ns = await import('./lazy.js')
      const { unused, value } = ns.keep()
      console.log(shown, value)
    `,
    'public/facade.js': "export { original as shown, orphan as stale } from './source.js'",
    'public/source.js': 'export const original = 1, orphan = 2',
    'public/init.js': 'export const internal = 1; console.log(internal)',
    'public/lazy.js': 'export function keep() {} export function lost() {}',
    'public/missing.js': "import './cycle.js'; import { stale } from './facade.js'; console.log(stale)",
    'public/cycle.js': "import './missing.js'",
    'scripts/tasks/orphan.js': 'export const dead = true',
    'test/fixture.js': 'export const stale = 1',
  })
  const { issues } = auditProject(root)
  const group = Object.groupBy(issues, (issue) => issue.kind)
  assert.deepEqual(group['unused-file'].map((item) => item.file), [
    'public/cycle.js', 'public/missing.js', 'scripts/tasks/orphan.js', 'test/fixture.js',
  ])
  assert.deepEqual(group['unused-binding'].map((item) => item.message), ['unused'])
  assert.deepEqual(group['unused-export'].map((item) => item.message).sort(), ['internal', 'lost', 'orphan', 'stale'])
  assert.equal(group['unused-export'].find((item) => item.message === 'internal').internal, true)
})

test('star re-exports forward named reads through cycles and do not forward default', (t) => {
  const root = project(t, {
    'public/main.js': "import * as api from './barrel.js'; send(api)",
    'public/barrel.js': "export * from './nested.js'",
    'public/nested.js': "export * from './barrel.js'; export * from './source.js'",
    'public/source.js': 'export const active = 1; export default 2',
  })
  const { issues } = auditProject(root)
  assert.deepEqual(issues.map((item) => [item.kind, item.message]), [['unused-export', 'default']])
})

test('report missing entries, files, exports and indeterminate imports', (t) => {
  const root = project(t, {
    'public/main.js': `
      import './missing.js'
      import { ghost } from './other.js'
      ghost()
      await import(path)
    `,
    'public/other.js': '',
  }, { missing: 'node task.js' })
  assert.deepEqual(auditProject(root).issues.map((item) => item.kind).sort(),
    ['dynamic-import', 'missing-entry', 'missing-export', 'missing-file'])
})

function clones(...texts) {
  const index = cloneIndex(24)
  for (const [i, text] of texts.entries()) index.inspect(parseModule(i + '.js', text))
  return index.results()
}

test('find maximal exact and consistently renamed blocks across files, comments and formatting', () => {
  const source = 'function total(cost, tax) { const sum = cost + tax; if (sum < 0) return 0; return Math.floor(sum) }'
  const exact = source.replace('; ', '\n// same logic\n')
  const renamed = source.replaceAll('sum', 'due').replaceAll('tax', 'fee').replaceAll('0', '2')
  const results = clones(source, exact, renamed)
  assert.deepEqual(results.map((match) => match.kind), ['exact-clone', 'similar-clone'])
  assert.equal(results[0].origin.file, '0.js')
  assert.equal(results[0].file, '1.js')
  assert.equal(results[0].endLine, 3)
  assert.ok(results[0].tokens > 24)
})

test('compare sibling blocks inside one file without counting overlaps or incompatible bindings', () => {
  const loop = 'const sum = price + tax; if (sum < 0) return 0; return Math.max(sum, tax)'
  assert.equal(clones('function a() {' + loop + '} function b() {' + loop + '}').length, 1)
  const changed = loop.replace('sum, tax', 'sum, sum')
  assert.deepEqual(clones('function a(price, tax) {' + loop + '}', 'function b(price, tax) {' + changed + '}'), [])
  assert.deepEqual(clones('const p = [0,1,2,3,4,5,6,7,8,9,10,11]', 'const q = [1,2,3,4,5,6,7,8,9,10,11,12]'), [])
  assert.throws(() => cloneIndex(0), /positive token count/)
})

test('the CLI rejects invalid code and emits deterministic JSON with configurable clone sensitivity', (t) => {
  const audit = fileURLToPath(new URL('../scripts/code-audit.js', import.meta.url))
  const cwd = project(t, {})
  const check = () => execFileSync(process.execPath, [audit, '--json', '--min-tokens', '38'], { cwd })
  const clean = JSON.parse(check())
  assert.equal(clean.minimumTokens, 38)
  assert.deepEqual(clean.issues, [])
  writeFileSync(join(cwd, 'public/main.js'), 'const =')
  assert.throws(check, (error) => {
    assert.equal(error.status, 1)
    const [issue] = JSON.parse(error.stdout).issues
    assert.deepEqual([issue.file, issue.line, issue.kind], ['public/main.js', 1, 'syntax-error'])
    return true
  })
})

test('report broken aliases at the re-export site and missing default imports across stars', (t) => {
  const root = project(t, {
    'public/main.js': "import fallback, { show } from './barrel.js'; show(fallback)",
    'public/barrel.js': "export { missing as show } from './source.js'; export * from './source.js'",
    'public/source.js': '',
  })
  const { issues } = auditProject(root)
  assert.deepEqual(issues.map(({ file, kind, message }) => [file, kind, message]), [
    ['public/barrel.js', 'missing-export', 'missing from public/source.js'],
    ['public/main.js', 'missing-export', 'default from public/barrel.js'],
  ])
})

test('find an earlier nested block duplicated at top level in the same file', () => {
  const block = 'let value = read(); value = Math.max(0, value); store.write(value); send(value + 1)'
  const [match] = clones('function preview() {\n' + block + '\n}\n' + block)
  assert.equal(match.origin.line, 2)
  assert.equal(match.line, 4)
  assert.equal(match.kind, 'exact-clone')
})
