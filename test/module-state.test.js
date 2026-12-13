import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseModule } from '../scripts/javascript.js'
import { moduleState } from '../scripts/module-state.js'

const audit = (source) => moduleState(parseModule('sample.js', source))

test('report state owners once at their declaration, with one-based positions', () => {
  const issues = audit(`
    export let frame = 0
    const views = []
    export function draw() {
      views.push(frame++)
      views[0]++
    }
  `)
  assert.deepEqual(issues.map(({ line, column }) => [line, column]), [[2, 16], [3, 11]])
  assert.match(issues[0].message, /frame/)
  assert.match(issues[1].message, /views/)
})

test('reject hidden stores, static fields, runtime writes and borrowed mutable data', () => {
  for (const snippet of [
    'var writer',
    'class Session { static #cache }',
    'class Scene { static { this.views = [] } }',
    'export const screens = Object.freeze({ views: new WeakMap() })',
    'const first = new Set()',
    'export default new Map()',
    'import { createSession as launch } from "./app.js"; const app = launch()',
    'const timer = setInterval(step, 20)',
    'const audio = createAudio()',
    'const context = new AudioContext()',
    'const skin = (() => { let i = 0; return () => i++ })()',
    'const sample = recording(); function start() { sample() }',
    'const ready = Promise.resolve().then(load)',
    'const { state } = createSession()',
    'const rows = [1, 2]; function draw() { rows.reverse() }',
    'const rows = [{ n: 0 }]; function draw() { for (const row of rows) row.n++ }',
    'const pose = { x: 0 }; function move() { ({ x: pose.x } = read()) }',
    'const map = new Map([[1, {}]]); function draw() { delete map.get(1).lens }',
    'const active = new Set([1]); function done() { active["delete"](1) }',
    'const fields = { ready: false }; function tick() { Object.assign(fields, { ready: true }) }',
    'const state = { rows: [] }; function tick() { const { rows } = state; rows.push(0) }',
    'const bytes = new Uint8Array(32); function write() { bytes.subarray(8).fill(0) }',
    'import { store } from "./state.js"; function select() { store.name = "a" }',
    'function init() { globalThis.store ??= {} }',
    'function init() { const root = window; Reflect.set(root, "store", 0) }',
    'if (enabled) { let tick = 0; run(() => ++tick) }',
  ]) assert.equal(audit(snippet).length, 1, snippet)
})

test('allow declarative tables, module initialization, fresh copies and scoped state', () => {
  assert.deepEqual(audit(`
    import { promisify as asyncFunction } from 'node:util'
    const encode = asyncFunction(compress)
    const options = new Set(['ink', 'ice'])
    const labels = new Map([[0, 'J1']])
    const speeds = new Float32Array(8)
    for (let i = 0; i < speeds.length; i++) speeds[i] = i * i
    const start = 1
    const defaults = Object.freeze({ active: false })
    class View { frame = 0; static create() { return new View() } }
    export function createSession() {
      let current = start
      const views = new WeakMap()
      encode(new Uint8Array(3))
      const local = speeds.slice()
      const state = { ...defaults }
      const draw = (options) => options.add('new')
      return (screen) => {
        if (!views.has(screen)) views.set(screen, View.create())
        local[current++] = 1
        draw(new Set(options))
        state.active = true
        return [labels.get(0), views.get(screen)]
      }
    }
  `), [])
})
