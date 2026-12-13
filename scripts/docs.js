import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { credits } from './credits.js'
import { projectFiles } from './project-files.js'
import { readme } from './readme.js'
import { isEntry } from './runtime.js'

const markdown = /\.(?:md|mdx|markdown|mdown|mdwn|mkd|mkdn|mkdown)$/i

function inventory(root) {
  // Archives have no Git index. In a checkout, include tracked files even
  // when a newer ignore rule would hide them, plus new files before staging.
  if (!existsSync(join(root, '.git'))) return projectFiles(root, true)
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root, encoding: 'utf8',
  }).split('\0')
}

function outputPath(root, name) {
  let path = root
  if (!markdown.test(name) || /[:\\\0]/.test(name)) throw Error('Invalid Markdown path ' + name)
  for (const part of name.split('/')) {
    if (!part || part === '.' || part === '..' || part === '.git') throw Error('Invalid Markdown path ' + name)
    path = join(path, part)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('Symbolic link in Markdown path ' + name)
  }
  return path
}

// Each entry pairs a repository-relative Markdown path with its producer.
// Resolve the entire set before writing so an invalid declaration or a
// failed producer cannot leave a partially regenerated documentation set.
export function produceDocs(root, entries, check = false) {
  const owners = new Map()
  for (const [name, producer] of entries) {
    if (owners.has(name)) throw Error('Duplicate Markdown producer for ' + name)
    owners.set(name, { path: outputPath(root, name), producer })
  }
  const errors = [], pending = []
  for (const file of inventory(root))
    if (markdown.test(file) && !owners.has(file)) errors.push('Unmanaged Markdown ' + file)
  for (const [name, { path, producer }] of owners) {
    const content = producer(root)
    if (typeof content !== 'string' || !content.trim()) throw Error('Empty Markdown output ' + name)
    const text = content.endsWith('\n') ? content : content + '\n'
    const exists = existsSync(path)
    if (exists && readFileSync(path, 'utf8') === text) continue
    if (check) errors.push((exists ? 'Stale ' : 'Missing ') + name)
    else pending.push([path, text])
  }
  if (errors.length) throw Error(errors.join('\n') + '\nDeclare producers in scripts/docs.js and run npm run docs.')
  for (const [path, text] of pending) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
}

function pullRequest() {
  return `## What changed

<!-- Describe what a player or host will notice. Link the issue if there is one. -->

## How to verify

<!-- Give the shortest route to the change. Include the mode, circuit, lap,
     controller or browser if relevant. Mention what you tested and any gaps. -->

## Before and after

<!-- For visual changes, add screenshots or a short clip. For performance work,
     use the same race and device for both measurements. Omit private room codes. -->`
}

export const documents = [
  ['README.md', readme],
  ['CREDITS.md', credits],
  ['.github/PULL_REQUEST_TEMPLATE.md', pullRequest],
]

if (isEntry(import.meta)) {
  const { values } = parseArgs({ options: { check: { type: 'boolean' } } })
  produceDocs(join(import.meta.dirname, '..'), documents, values.check)
}
