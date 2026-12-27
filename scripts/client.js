// One module graph for the page and its mesh worker. Build once before
// accepting connections. The renderer, simulation and artwork stay intact.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'acorn'
import { build, stop } from 'esbuild'
import { minifySync } from 'oxc-minify'
import { common, scenery } from '../public/artwork.js'
import { linkedClient } from './delivery.js'
import { translationBuild } from './translation-build.js'
import { homePage } from './preview.js'

const root = new URL('../public/', import.meta.url)
const options = {
  absWorkingDir: fileURLToPath(root),
  target: 'esnext',
  charset: 'utf8',
  minifyWhitespace: true,
  minifySyntax: true,
  write: false,
}
const sheets = /<link rel="stylesheet" href="([^"]+)"\s*\/>/g

// Only the page entry carries marked shader source.
export function compactShaders(source) {
  return source.replace(/^\/\/ @glsl\n([\s\S]*?)^\/\/ @endglsl\n/gm, (region, block) => {
    // Keep line breaks and any comment that could contain JS interpolation.
    if (/\/\*|\\\n|@glsl|copyright|@license|@preserve/i.test(block)) return region
    return block.replace(/^[ \t]*(.*)$/gm, (_, line) => {
      if (/^\/\/ [^\x60$\\]*$/.test(line)) return ''
      // Leave directives, comments and template expressions intact.
      if (/[#\x60$\\'"]|\/\//.test(line)) return line
      return line.replace(/ *(&&|\|\||[=;,(){}?:]) */g, '$1')
    })
  })
}

// Cluster only hoisted declarations, using five-character matches in
// the 32 KiB deflate history as a guide. Hash collisions can only
// influence ordering. They cannot change any text in the declarations.
function nearby(parts) {
  const n = parts.length
  const history = 32768
  const bytes = parts.reduce((total, text) => total + text.length, 0)
  // Bound the similarity table to 16 MiB and skip small batches.
  if (bytes < history || n < 2 || n > 2048) return parts
  // Five low bytes plus the index fit in 51 bits, so numeric sorting
  // groups fingerprints by value and then by declaration.
  const windows = new Float64Array(bytes - 4 * n)
  let cursor = 0
  for (let i = 0; i < n; i++) {
    const text = parts[i]
    let gram = 0
    for (let j = 0; j < text.length; j++) {
      gram = (gram >>> 0) * 256 + (text.charCodeAt(j) & 255)
      if (j >= 4) windows[cursor++] = gram * n + i
    }
  }
  windows.sort()
  // Weight uncommon matches higher and ignore ubiquitous fragments.
  const weights = parts.map(() => new Float32Array(n))
  const ids = []
  for (let at = 0; at < cursor;) {
    const next = (Math.floor(windows[at] / n) + 1) * n
    ids.length = 0
    while (at < cursor && windows[at] < next) {
      const i = windows[at++] % n
      if (ids.at(-1) !== i) ids.push(i)
    }
    if (ids.length < 2 || ids.length > 32) continue
    const weight = 1 / Math.sqrt(ids.length)
    for (const i of ids) for (const j of ids) weights[i][j] += weight
  }

  // Prefer compact neighbors and discount old matches as history fills.
  // Resolve ties in source order, including runs with no shared text.
  const sizes = parts.map(s => Math.sqrt(s.length * Math.sqrt(Math.sqrt(s.length))))
  const scores = new Float32Array(n), order = []
  let next = 0
  while (order.length < n) {
    const text = parts[next], row = weights[next]
    order.push(text)
    scores[next] = -Infinity
    const decay = history / (history + 2 * text.length)
    let best = -Infinity
    for (let i = 0; i < n; i++) {
      scores[i] = scores[i] * decay + row[i] / sizes[i]
      if (scores[i] > best) {
        next = i
        best = scores[i]
      }
    }
  }
  return order
}

// Move only hoisted function declarations. Leave initializers, imports
// and expressions in order, and keep shader helpers near their constants.
function groupFunctions(source) {
  const module = parse(source, { sourceType: 'module', ecmaVersion: 'latest' })
  function group(scope, start, end) {
    const statements = [], markup = [], controls = [], functions = []
    const declared = new Set()
    let cursor = start
    for (const node of scope.body) {
      if (node.type !== 'FunctionDeclaration') continue
      // A repeated name selects its last declaration in a function body.
      if (declared.has(node.id.name)) return source.slice(start, end)
      declared.add(node.id.name)
      let text = source.slice(node.start, node.end)
      if (text.includes('// @glsl')) continue
      const batch = /<[a-z][a-z\d]+[ >]/.test(text) ? markup
        : scope === module && /\baria-/.test(text) ? controls : functions
      // A UI factory can contain several local template functions. Only
      // group direct declarations, never statements inside a nested block.
      const block = node.body
      if (scope === module && block.body.some(child => child.type === 'FunctionDeclaration'))
        text = source.slice(node.start, block.start + 1) + group(block, block.start + 1, block.end - 1) + '}'
      batch.push(text)
      statements.push(source.slice(cursor, node.start), ';')
      cursor = node.end
    }
    if (cursor === start) return source.slice(start, end)
    statements.push(source.slice(cursor, end), '\n;')
    // Put markup beside the functions that update it. Preserve directives.
    if (scope.body[0]?.directive === undefined && !source.startsWith('#!')) {
      if (scope !== module) return markup.concat(statements, functions).join('')
      if (!markup.length && !controls.length) return nearby(functions).concat(statements).join('')
    }
    const batch = markup.concat(controls, functions)
    return statements.concat(scope === module ? nearby(batch) : batch).join('')
  }
  return group(module, 0, source.length)
}

// Reuse the shortest private names throughout each module. Preserve export
// names, public property keys and expression evaluation.
export function compactEntry(source) {
  const result = minifySync('main.js', compactShaders(groupFunctions(source)), {
    module: true,
    compress: true,
    mangle: true,
    codegen: { legalComments: 'inline' },
  })
  if (result.errors.length) throw Error(result.errors[0].message)
  return result.code
}

// Esbuild imports the original functions once from this virtual module.
// Preserve locally shadowed Math objects and keep random draws dynamic.
export function mathModule() {
  const keys = 'sin max abs min cos floor PI round sign ceil sqrt hypot imul exp atan2'.split(' ')
  const bindings = keys.map(key => key + " as 'Math." + key + "'")
  return 'data:text/javascript,' + encodeURIComponent('const {' + keys + '} = Math\nexport {' + bindings + '}')
}

// Esbuild preserves whitespace inside custom properties. Trim only plain
// value and list prefixes, preserving strings, URLs and operator spacing.
export function compactStyles(source) {
  if (/\\|\/\*/.test(source)) return source
  const values = /"[^"]*"|'[^']*'|(?<=[{;])--[\w-]+: [-\w #.,()%]+(?=[;}])/g
  return source.replace(values, part => part.startsWith('--') && !/url\(/i.test(part)
    ? part.replace(/([:,]) (?=[\w#.-])/g, '$1')
    : part)
}

export async function buildClient() {
  const { files, version, chunk } = linkedClient(root)
  // Keep sprite fragments after the fingerprint. The canonical URL and the
  // public social card start with ./ and stay independent of the game build.
  const resources = /(?<=["'(])(?:art\/[\w.-]+|main\.js|style\.css)(?=["')#])/g
  const link = text => text.replace(resources, path => path + version(path))
  const images = Object.fromEntries([...common, ...scenery.flat()]
    .map(name => [name, version('art/' + name + '.avif')]))
  const html = homePage(readFileSync(new URL('index.html', root), 'utf8'))
  const css = [...html.matchAll(sheets)]
    .map(([, name]) => readFileSync(new URL(name, root), 'utf8'))
    .join('\n')
  if (!css) throw Error('Missing page styles')
  try {
    const [code, styles] = await Promise.all([
      build({
        ...options,
        entryPoints: ['main.js', 'sculptor.js'],
        entryNames: '[name]',
        inject: [mathModule()],
        ...translationBuild(chunk),
        format: 'esm',
        bundle: true,
        splitting: true,
        minifyIdentifiers: true,
        outdir: 'client',
        chunkNames: 'shared-[hash]',
        metafile: true,
      }),
      build({ ...options, stdin: { contents: css, loader: 'css' } }),
    ])
    // Finalize leaves first so the page, worker and preloads all use
    // the same URLs, including nested and dynamically imported chunks.
    const parts = new Map(code.outputFiles.map(part => [basename(part.path), part.text]))
    const names = new Map()
    const imports = name => code.metafile.outputs['client/' + name].imports
    function source(name) {
      let text = parts.get(name)
      if (!parts.delete(name)) throw Error('Missing or circular compiler output ' + name)
      for (const { path } of imports(name)) {
        const id = basename(path)
        text = text.replaceAll('./' + id, './' + resolve(id))
      }
      return text
    }
    function resolve(name) {
      if (!names.has(name)) {
        const role = name === 'sculptor.js' ? 'sculptor' : 'shared'
        names.set(name, chunk(role, Buffer.from(compactEntry(source(name)))))
      }
      return names.get(name)
    }
    const main = source('main.js')
    if (!main.includes('./sculptor.js')) throw Error('Missing sculptor entry')
    if (!main.includes('import.meta.imageTags')) throw Error('Missing texture version table')
    const entry = link(main).replace('./sculptor.js', './' + resolve('sculptor.js'))
      .replace('import.meta.imageTags', JSON.stringify(images))
    files.set('main.js', Buffer.from(compactEntry(entry)))
    files.set('style.css', Buffer.from(link(compactStyles(styles.outputFiles[0].text))))
    // Fetch shared chunks alongside the entry point instead of waiting for
    // another round trip. Dynamic imports remain lazy.
    const preload = imports('main.js')
      .filter(({ kind }) => kind === 'import-statement')
      .map(({ path }) => '<link rel="modulepreload" href="' + resolve(basename(path)) + '" />')
      .join('\n    ')
    const page = html.replace(sheets, '').replace(
      /\s*<\/head>/,
      '\n    <link rel="stylesheet" href="style.css" />\n    ' + preload + '\n  </head>'
    )
    files.set('index.html', Buffer.from(link(page)))
    return files
  } finally {
    // Do not keep a compiler process or a file watcher on a race host.
    stop()
  }
}
