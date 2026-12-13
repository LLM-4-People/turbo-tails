// npm run assets [-- suppliers|bank|engine|rally|brand|all] stages a
// rebuild. npm run assets:check checks every shipped byte offline and
// optionally rebuilds selected recipes for an exact comparison.
import { deepStrictEqual } from 'node:assert'
import { hash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { suppliers } from './suppliers.js'
import { bank } from './bank.js'
import { engine } from './engine.js'

const recipes = {
  suppliers, bank, engine,
  rally: async (output) => (await import('./rally.js')).rally(output),
  brand: async (output) => (await import('./brand.js')).brand(output),
}

function digests(dir) {
  return Object.fromEntries(readdirSync(dir).sort().map((name) =>
    [name, hash('sha256', readFileSync(join(dir, name)))]
  ))
}

export async function assets(args, art = join(import.meta.dirname, '../public/art')) {
  const check = args[0] === '--check'
  const targets = args.slice(Number(check))
  for (const name of targets)
    if (!Object.hasOwn(recipes, name) && name !== 'all' && name !== 'originals')
      throw Error('Unknown asset recipe ' + name)

  const file = join(import.meta.dirname, 'assets.lock.json')
  const previous = readFileSync(file, 'utf8')
  const lock = JSON.parse(previous)
  const actual = digests(art)
  const expected = {}
  const pending = new Map()
  const stage = mkdtempSync(join(tmpdir(), 'turbo-tails-art-'))
  try {
    for (const [name, generate] of Object.entries(recipes)) {
      // Supplier packages are local and already pinned by package-lock.
      const rebuild = name === 'suppliers' || targets.includes(name) || targets.includes('all')
      const out = join(stage, name)
      if (rebuild) {
        mkdirSync(out)
        await generate(out)
      }
      const files = rebuild ? digests(out) : lock[name]
      if (!Object.keys(files).length) throw Error('Empty asset recipe ' + name)
      if (rebuild && name !== 'suppliers') {
        if (check) deepStrictEqual(files, lock[name], 'Stale output from ' + name)
        else lock[name] = files
      }
      for (const [asset, digest] of Object.entries(files)) {
        if (Object.hasOwn(expected, asset)) throw Error('Duplicate asset ' + asset)
        expected[asset] = digest
        if (rebuild && !check && actual[asset] !== digest) {
          pending.set(asset, join(out, asset))
          actual[asset] = digest
        }
      }
    }
    // Only an explicit originals request can update original fingerprints.
    const masters = digests(join(import.meta.dirname, 'masters'))
    if (!check && targets.includes('originals')) {
      lock.original = Object.fromEntries(Object.entries(actual).filter(([key]) => !Object.hasOwn(expected, key)))
      lock.masters = masters
    }
    deepStrictEqual(masters, lock.masters)
    deepStrictEqual(actual, { ...lock.original, ...expected })

    for (const [name, path] of pending) copyFileSync(path, join(art, name))
    const next = JSON.stringify(lock, null, 2) + '\n'
    if (!check && previous !== next) writeFileSync(file, next)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (process.argv[1] === import.meta.filename) await assets(process.argv.slice(2))
