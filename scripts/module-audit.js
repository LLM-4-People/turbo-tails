import { posix } from 'node:path'
import { position } from './javascript.js'

export function isTest(file) {
  return file.startsWith('test/')
}

function reads(variable, parents) {
  const { node, type } = variable.defs[0]
  const owner = type === 'FunctionName' ? node
    : ['FunctionExpression', 'ArrowFunctionExpression'].includes(node.init?.type) ? node.init : null
  return variable.references.filter((reference) => {
    if (!reference.isRead()) return false
    const id = reference.identifier
    if (owner && id.start >= owner.start && id.end <= owner.end) return false
    const parent = parents.get(id)
    if (parent?.type === 'ExportSpecifier' || parent?.type === 'ExportDefaultDeclaration') return false
    if (parent?.type === 'UpdateExpression' || (parent?.type === 'AssignmentExpression' && parent.left === id))
      return parents.get(parent)?.type !== 'ExpressionStatement'
    return true
  })
}

function inspectBindings({ file, scopes, parents }, exported, issues) {
  const used = new Map()
  for (const scope of scopes.scopes) {
    if (scope.type === 'function-expression-name' || scope.type === 'class') continue
    let lastArgument = -1
    for (const variable of scope.variables) {
      const def = variable.defs[0]
      if (!def) continue
      const refs = reads(variable, parents)
      if (refs.length && def.type === 'Parameter') lastArgument = Math.max(lastArgument, def.index)
      used.set(variable, refs)
    }
    for (const variable of scope.variables) {
      if (used.get(variable)?.length !== 0 || exported.has(variable)) continue
      const def = variable.defs[0]
      // A callback cannot omit a positional argument before the last one it reads.
      if (def.type === 'Parameter' && def.index < lastArgument && def.node.params[def.index] === def.name)
        continue
      const kind = def.type === 'ImportBinding' ? 'unused-import'
        : def.type === 'Parameter' ? 'unused-parameter' : 'unused-binding'
      issues.push({ file, ...position(def.name), kind, message: variable.name })
    }
  }
  return used
}

function name(node) {
  return node.name ?? node.value
}

// Resolve namespace reads and destructuring. If a namespace escapes into
// another call, conservatively retain every export it could observe.
function properties(node, unit, seen = new Set()) {
  const { parents, scopes } = unit
  const parent = parents.get(node)
  if (parent?.type === 'AwaitExpression' || parent?.type === 'ChainExpression')
    return properties(parent, unit, seen)
  if (parent?.type === 'MemberExpression' && parent.object === node)
    return [parent.computed ? parent.property.value ?? '*' : name(parent.property)]
  if (parent?.type === 'VariableDeclarator') {
    if (parent.id.type === 'ObjectPattern')
      return parent.id.properties.map((p) => p.type === 'RestElement' || p.computed ? '*' : name(p.key))
    if (parent.id.type === 'Identifier') {
      if (seen.has(parent)) return ['*']
      seen.add(parent)
      const [binding] = scopes.getDeclaredVariables(parent)
      return binding.references.flatMap((ref) => ref.isRead() ? properties(ref.identifier, unit, seen) : [])
    }
  }
  return parent?.type === 'ExpressionStatement' ? [] : ['*']
}

function unreachable({ file, blocks }, issues) {
  for (const body of blocks) {
    let exited = false
    for (const node of body) {
      if (exited && node.type !== 'FunctionDeclaration' && node.type !== 'EmptyStatement') {
        issues.push({ file, ...position(node), kind: 'unreachable', message: 'Statement follows unconditional exit' })
        break
      }
      if (/^(Return|Throw|Break|Continue)Statement$/.test(node.type)) exited = true
    }
  }
}

export function inspectModule(unit, issues) {
  const { file, ast, scopes, loads } = unit
  unreachable(unit, issues)
  const scope = scopes.acquire(ast, true)
  const exported = new Set()
  const exports = new Map()
  const edges = []
  const stars = []
  const imports = new Map()
  function resolve(source, worker = false) {
    const path = source.type === 'TemplateLiteral' && !source.expressions.length
      ? source.quasis[0].value.cooked : source.value
    if (typeof path !== 'string') {
      issues.push({ file, ...position(source), kind: 'dynamic-import', message: 'Expected a local module literal' })
      return
    }
    if (!worker && !path.startsWith('.') && !path.startsWith('/')) return
    const target = posix.join(path.startsWith('/') ? 'public' : posix.dirname(file), path.split(/[?#]/)[0])
    if (target.endsWith('.json')) return
    edges.push({ target, ...position(source) })
    return target
  }
  function expose(id, variable, target, imported) {
    if (variable) exported.add(variable)
    exports.set(name(id), { ...position(id), variable, target, imported })
  }
  for (const node of [...ast.body, ...loads]) {
    if (node.type === 'NewExpression' && ['Worker', 'SharedWorker'].includes(node.callee.name)) {
      const [url] = node.arguments
      if (url?.type === 'NewExpression' && url.callee.name === 'URL' && url.arguments[0])
        resolve(url.arguments[0], true)
      else if (url?.type === 'Literal') resolve(url, true)
    }
    if (node.type === 'ImportExpression') {
      const target = resolve(node.source)
      if (target) for (const imported of properties(node, unit)) edges.push({ target, imported, ...position(node) })
    }
    if (node.type === 'ImportDeclaration') {
      const target = resolve(node.source)
      if (target) for (const spec of node.specifiers) {
        const imported = spec.imported ? name(spec.imported) : spec.type === 'ImportDefaultSpecifier' ? 'default' : '*'
        imports.set(scope.set.get(spec.local.name), { target, imported, ...position(spec) })
      }
    }
    if (node.type === 'ExportNamedDeclaration') {
      const target = node.source && resolve(node.source)
      if (node.declaration) for (const variable of scopes.getDeclaredVariables(node.declaration))
        if (variable.scope === scope) expose(variable.identifiers[0], variable)
      for (const spec of node.specifiers)
        expose(spec.exported, !node.source && scope.set.get(spec.local.name), target, name(spec.local))
    }
    if (node.type === 'ExportDefaultDeclaration') {
      const variable = scope.set.get(node.declaration.id?.name ?? node.declaration.name)
      expose({ name: 'default', loc: node.loc }, variable)
    }
    if (node.type === 'ExportAllDeclaration') {
      const target = resolve(node.source)
      if (node.exported) expose(node.exported, null, target, '*')
      else if (target) stars.push(target)
    }
  }
  const used = inspectBindings(unit, exported, issues)
  for (const entry of exports.values()) {
    if (entry.variable) {
      entry.internal = used.get(entry.variable)?.length > 0
      const from = imports.get(entry.variable)
      if (from) {
        entry.target = from.target
        entry.imported = from.imported
      }
    }
    delete entry.variable
  }
  for (const [variable, edge] of imports) {
    const refs = used.get(variable)
    if (!refs?.length) continue
    if (edge.imported === '*') {
      for (const ref of refs) for (const imported of properties(ref.identifier, unit))
        edges.push({ ...edge, imported })
    } else edges.push(edge)
  }
  return { file, edges, stars, exports }
}

// Propagate star exports to a fixed point, including cycles. Default exports
// cross a barrel only when it names them explicitly.
function linkStars(modules) {
  let changed
  do {
    changed = false
    for (const { exports, stars } of modules.values()) for (const target of stars) {
      for (const imported of modules.get(target)?.exports.keys() ?? []) {
        if (imported === 'default' || exports.has(imported)) continue
        exports.set(imported, { target, imported, forwarded: true })
        changed = true
      }
    }
  } while (changed)
}

// Traverse side effects independently of names. Forwarding an export only
// uses its original binding if a reachable consumer actually reads that name.
function trace(modules, roots) {
  const files = new Set(roots)
  const used = new Set()
  function consume(file, imported) {
    const source = modules.get(file)
    if (!source || !imported) return
    const entries = imported === '*' ? source.exports.values() : [source.exports.get(imported)]
    for (const entry of entries) {
      if (!entry || used.has(entry)) continue
      used.add(entry)
      if (entry.target) consume(entry.target, entry.imported)
    }
  }
  for (const file of files) {
    for (const { target, imported } of modules.get(file)?.edges ?? []) {
      files.add(target)
      consume(target, imported)
    }
  }
  return { files, used }
}

export function checkGraph(modules, roots, issues) {
  linkStars(modules)
  const all = trace(modules, roots)
  const production = trace(modules, roots.filter((file) => !isTest(file)))
  const testOnly = []
  for (const { file, edges, exports } of modules.values()) {
    if (!all.files.has(file)) {
      issues.push({ file, line: 1, column: 1, kind: 'unused-file', message: 'No reachable entry point' })
      continue
    }
    for (const { target, imported, line, column } of [...edges, ...exports.values()]) {
      if (!target) continue
      const source = modules.get(target)
      if (!imported && !source)
        issues.push({ file, line, column, kind: 'missing-file', message: target })
      if (imported && imported !== '*' && source && !source.exports.has(imported))
        issues.push({ file, line, column, kind: 'missing-export', message: imported + ' from ' + target })
    }
    for (const [name, entry] of exports) {
      if (entry.forwarded) continue
      const { line, column, internal } = entry
      const location = { file, line, column, message: name, internal: Boolean(internal) }
      if (!all.used.has(entry)) issues.push({ ...location, kind: 'unused-export' })
      else if (!isTest(file) && !production.used.has(entry)) testOnly.push(location)
    }
  }
  return testOnly
}
