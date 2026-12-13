import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseModule, position } from './javascript.js'
import { inspectModule, checkGraph, isTest } from './module-audit.js'
import { cloneIndex } from './clones.js'
import { projectFiles } from './project-files.js'
import { moduleState } from './module-state.js'

function entryPoints(root, files, issues) {
  const page = readFileSync(join(root, 'public/index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const roots = []
  function add(pattern, source) {
    const matches = files.filter((file) => posix.matchesGlob(file, pattern))
    if (!matches.length)
      issues.push({ file: source, line: 1, column: 1, kind: 'missing-entry', message: pattern })
    roots.push(...matches)
  }
  for (const [, src] of page.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi))
    add(posix.join('public', src.split(/[?#]/)[0]), 'public/index.html')
  for (const command of Object.values(scripts))
    for (const [, path] of command.matchAll(/(?:^|\s)["']?([\w./*?-]+\.m?js)(?=["'\s]|$)/g))
      add(posix.normalize(path), 'package.json')
  return roots
}

export function auditProject(root, { minimumTokens = 60 } = {}) {
  const files = [...projectFiles(root)].filter(file => /\.m?js$/.test(file)).sort()
  const issues = []
  const clones = cloneIndex(minimumTokens)
  const roots = entryPoints(root, files, issues)
  const modules = new Map()
  for (const file of files) {
    let unit
    try {
      unit = parseModule(file, readFileSync(join(root, file), 'utf8'))
    } catch (error) {
      if (!(error instanceof SyntaxError) || !error.loc) throw error
      issues.push({ file, ...position(error), kind: 'syntax-error', message: error.message })
      continue
    }
    clones.inspect(unit)
    modules.set(file, inspectModule(unit, issues))
    if (!isTest(file))
      for (const issue of moduleState(unit)) issues.push({ file, ...issue, kind: 'shared-state' })
  }
  issues.push(...clones.results())
  const testOnly = checkGraph(modules, roots, issues)
  return { files: files.length, minimumTokens, issues, testOnly }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { json: { type: 'boolean' }, 'min-tokens': { type: 'string' } } })
  const count = values['min-tokens']
  const report = auditProject(process.cwd(), { minimumTokens: count === undefined ? undefined : Number(count) })
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else {
    for (const { file, line, column, kind, message } of report.issues)
      console.error(`${file}:${line}:${column} [${kind}] ${message}`)
    console.log(`${report.files} JavaScript files, ${report.issues.length} issues`)
  }
  if (report.issues.length) process.exitCode = 1
}
