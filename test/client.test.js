import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build, stop } from 'esbuild'
import { parseModule, walk } from '../scripts/javascript.js'
import { compactEntry, compactShaders, compactStyles, mathModule } from '../scripts/client.js'

test('only marked shader text loses redundant spaces and whole-line notes', () => {
  const outside = 'const data = `\n  // text\n`;\n'
  const mark = (body) => '// @glsl\n' + body + '// @endglsl\n'
  const shader = '  // Lighting\n  float sun = 1.; // trailing\n  // ${value}\n'
  const compact = '\nfloat sun = 1.; // trailing\n// ${value}\n'
  const source = outside + mark(shader) + outside + mark(shader)
  assert.equal(compactShaders(source), outside + compact + outside + compact)
  const safe = 'if (a == b && c || d) { x = y ? f(1, 2) : u - -v; }\n'
  const keep = '#define SCALE (1 + 2)\nfloat x = ${expr};\n// ${expr}\n'
  assert.equal(compactShaders(mark(safe + keep)), 'if(a==b&&c||d){x=y?f(1,2):u - -v;}\n' + keep)
  for (const body of ['  // @license Sample\n', '/*\n// */\n', 'x\\\n  // continuation\n']) {
    assert.equal(compactShaders(mark(body)), mark(body))
  }
})

test('compiled race, garage and reflection shaders keep their GLSL tokens', async t => {
  t.after(stop)
  const entry = [
    'import { materials } from "./shaders.js"',
    'import { driverProgram, studioProgram } from "./driver3d.js"',
    'import { passes } from "./lighting.js"',
    'globalThis.stages = [...materials, driverProgram, studioProgram, ...passes].flat()',
  ]
  const { outputFiles: [file] } = await build({
    stdin: { contents: entry.join('\n'), resolveDir: join(import.meta.dirname, '../public') },
    target: 'esnext', minifyWhitespace: true, minifyIdentifiers: true, minifySyntax: true,
    inject: [mathModule()], format: 'iife', bundle: true, write: false,
  })
  // Compare after JS interpolation, including operator pairs and line endings
  // for preprocessor directives. Ignore only the compiler's own marker lines.
  const tokens = source => source.replace(/^\/\/ @(?:end)?glsl\n/gm, '').replace(/\/\/[^\n]*/g, '')
    .match(/[a-zA-Z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fFuU]?|<<=?|>>=?|\+\+|--|&&|\|\||\^\^|[+\-*\/<>!=%&^|]=|\n|\S/g)
  function stages(source) {
    const scope = {}
    runInNewContext(source, scope)
    return Array.from(scope.stages, tokens)
  }
  const packed = compactEntry(file.text)
  assert.match(file.text, /\/\/ @glsl/)
  assert.doesNotMatch(packed, /\/\/ @glsl/)
  assert.deepEqual(stages(packed), stages(file.text))
})

test('the page compiler preserves public keys, imports, captures and notices', () => {
  const fixture = [
    '/*! @license Sample */',
    'import { drive as driveModule } from "./shared-ABCDEFGH.js"',
    'export function controller(outerName) {',
    '  const driver = outerName.driver',
    '  return ({ trim }) => driveModule({ trim, driver }, outerName)',
    '}',
    'export { driveModule as relay }',
  ].join('\n')
  const packed = compactEntry(fixture)
  assert.equal(compactEntry(fixture), packed)
  assert.match(packed, /@license Sample/)
  const { ast, scopes } = parseModule('main.js', packed)
  assert.equal(ast.body[0].source.value, './shared-ABCDEFGH.js')
  const linked = ast.body[0].specifiers[0]
  assert.equal(linked.imported.name, 'drive')
  assert.notEqual(linked.local.name, 'driveModule')
  assert.equal(ast.body[2].specifiers[0].local.name, linked.local.name)
  assert.equal(ast.body[2].specifiers[0].exported.name, 'relay')
  assert.equal(ast.body[1].declaration.id.name, 'controller')
  assert.equal(scopes.globalScope.through.length, 0)
  const locals = scopes.scopes.find(scope => scope.block === ast.body[1].declaration).variables
  assert.equal(locals.find(v => v.defs[0]?.type === 'Parameter').references.length, 2)
  const keys = []
  walk(ast, node => {
    if (node.type === 'Property') keys.push(node.key.name)
  })
  assert.deepEqual(keys, ['trim', 'trim', 'driver'])
  assert.throws(() => compactEntry('let = ;'))
})

test('compacting hoisted functions preserves execution order and statement boundaries', () => {
  const source = [
    '/*! @license Retain */',
    'const log = []',
    'const first = [read(3),html(),...values()]',
    'function read(n){ log.push("read"); return n + 7 }',
    '(function(){ log.push("expression") })()',
    'function* values(){log.push("values"); yield 12; yield 45}',
    'function html(){log.push("text");return "<section>ok</section>"}',
    '[1,2].forEach(n => log.push(n))',
    'globalThis.result = JSON.stringify([first,log])',
  ].join('\n')
  function execute(text) {
    const scope = {}
    runInNewContext(text, scope)
    return scope.result
  }
  const result = compactEntry(source)
  assert.equal(execute(result), execute(source))
  assert.match(result, /@license Retain/)
})

test('empty directives keep the subsequent module directives in the prologue', () => {
  const source = '""; "use client"; function launch(){ return 3 } globalThis.run = launch'
  const { ast } = parseModule('main.js', compactEntry(source))
  assert.deepEqual(ast.body.slice(0, 2).map(node => node.directive), ['', 'use client'])
})

test('grouping local templates preserves duplicate declarations and nested block scope', () => {
  const text = 'function title(){return "<em>start</em>"}'
  const code = 'function title(){return 1}'
  for (const [first, last] of [[text, code], [code, text], [code, '']]) {
    const source = [
      'function render(){',
      '  "use strict"',
      '  const labels = [title(), helper()]',
      '  if (labels.length) { function title(){return 2} labels.push(title()) }',
      '  ' + first,
      '  function helper(){return "<b>finish</b>"}',
      '  ' + last,
      '  return labels',
      '}',
      'globalThis.result = JSON.stringify(render())',
    ].join('\n')
    const packed = compactEntry(source)
    assert.equal(runInNewContext(packed), runInNewContext(source))
  }
})

test('bundled math uses native values and respects local names and random draws', async t => {
  const names = Object.getOwnPropertyNames(Math)
  const members = names.map(name => 'Math.' + name)
  const contents = `globalThis.values = [${members}]
    globalThis.draw = () => Math.random()
    globalThis.local = Math => Math.sin(2)`
  t.after(stop)
  const { outputFiles: [file] } = await build({
    stdin: { contents }, inject: [mathModule()], bundle: true, format: 'iife', minify: true, write: false,
  })
  assert.doesNotMatch(file.text, /\bMath\.sin\b/)
  const scope = { Math: Object.create(Math) }
  runInNewContext(file.text, scope)
  for (const [i, name] of names.entries()) assert.equal(scope.values[i], Math[name], name)
  scope.Math.random = () => 0.25
  assert.equal(scope.draw(), 0.25)
  assert.equal(scope.local({ sin: value => value * 3 }), 6)
})

test('the mesh worker can build karts without loading race rules or track generation', async t => {
  t.after(stop)
  const { metafile } = await build({
    absWorkingDir: join(import.meta.dirname, '../public'),
    entryPoints: ['sculptor.js'], format: 'esm', bundle: true, metafile: true, write: false,
  })
  assert.ok(metafile.inputs['garage.js'])
  // Shared vehicle animation can use bottle sway. Choosing items for
  // teams and constructing their circuits belong on the race side.
  for (const name of ['game.js', 'track.js', 'tactics.js', 'worlds.js', 'race-rules.js'])
    assert.ok(!metafile.inputs[name], name)
})

test('custom property spacing preserves content, empty values and CSS operators', () => {
  const colors = 'a{--x: clamp(1px, 3vw, 7px);--y: #ffa, var(--ink);gap:var(--x)}'
  const packed = 'a{--x:clamp(1px,3vw,7px);--y:#ffa,var(--ink);gap:var(--x)}'
  assert.equal(compactStyles(colors), packed)
  assert.equal(compactStyles(packed), packed)
  assert.equal(compactStyles('a{--x: var(--ink, )}'), 'a{--x:var(--ink, )}')
  for (const text of [
    'a{--x: calc(2px + 1em)}',
    'a{--x: ;--image: url(art/view.avif);--ratio: 3 / 4}',
    'a{--value:"{--fake: blue, red}";content:"a, b"}',
    "a{--value:'{--fake: blue, red}';content:'a, b'}",
    'a{--image: URL(name, here)}',
    'a{--image: url(data:image/png, a);--name: "hello, world"}',
    '/* retain comments */' + colors,
    'a{content:"\\24"}' + colors,
  ]) assert.equal(compactStyles(text), text)
})
