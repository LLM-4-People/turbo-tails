import { position, walk } from './javascript.js'

const mutator = /^(?:add|clear|delete|set|set(?:Big)?(?:Float|Int|Uint)\d+|copyWithin|fill|pop|push|reverse|shift|sort|splice|unshift)$/
const property = (member) => member.computed ? member.property.value : member.property.name

// Look inside records too. A frozen shell does not isolate a Map, promise or
// service it holds. Function bodies run later, when the caller owns them.
function sharedInstance(init, scope) {
  let found = false
  walk(init, (node) => {
    if (found || /Function|^Class/.test(node.type)) return false
    const { type, callee } = node
    if (type === 'NewExpression') {
      const name = callee.name
      if (name === 'Map' || name === 'Set') found = !node.arguments.length
      else found = !/^(?:(?:Big)?(?:Float|Int|Uint)\d+(?:Clamped)?Array|Array|URL|RegExp)$/.test(name) &&
        callee.object?.name !== 'Intl'
    }
    if (type === 'CallExpression') {
      const imported = scope.set.get(callee.name)?.defs[0].node.imported
      const name = callee.type === 'MemberExpression' ? property(callee) : imported?.name ?? callee.name
      found = /Function/.test(callee.type) || /^(?:create|make)[A-Z]|^(?:then|setTimeout|setInterval|requestAnimationFrame)$/.test(name) ||
        callee.object?.name === 'Promise' ||
        (callee.object?.name === 'Math' && name === 'random')
    }
  })
  return found
}

// Follow member writes and borrowed references. Rebinding a local or
// changing a copy from slice()/map() does not mutate the original table.
function mutates(node, unit, seen) {
  const { parents, scopes } = unit
  let member = false
  for (let parent; (parent = parents.get(node)); node = parent) {
    if (parent.type === 'MemberExpression' && parent.object === node) {
      member = true
      const call = parents.get(parent)
      if (call?.callee !== parent) continue
      const key = property(parent)
      if (mutator.test(key)) return true
      if (!/^(?:get|at|subarray)$/.test(key)) return false
      parent = call
    } else if ((parent.type === 'VariableDeclarator' && parent.init === node) ||
        (parent.type === 'ForOfStatement' && parent.right === node)) {
      seen ??= new Set()
      return scopes.getDeclaredVariables(parent.left ?? parent).some(variable => {
        if (seen.has(variable)) return false
        seen.add(variable)
        return variable.references.some(ref => ref.isRead() && mutates(ref.identifier, unit, seen))
      })
    } else if (parent.type === 'CallExpression' && parent.arguments[0] === node) {
      const { callee } = parent
      return /^(?:Object|Reflect)$/.test(callee.object?.name) &&
        /^(?:assign|defineProperty|defineProperties|deleteProperty|set|setPrototypeOf)$/.test(property(callee))
    } else if (parent.type === 'AssignmentExpression') return member && parent.left === node
    else if (parent.type === 'UpdateExpression' || parent.operator === 'delete') return member
    else if (parent.type === 'Property' && parents.get(parent)?.type === 'ObjectPattern') continue
    else if (!/^(?:ChainExpression|LogicalExpression|ObjectPattern|ArrayPattern)$/.test(parent.type) &&
      !(parent.type === 'ConditionalExpression' && parent.test !== node)) return false
  }
  return false
}

// Module tables may be built once at import time. Writes after that belong
// to a game, session, renderer, server or another explicit owner.
export function moduleState(unit) {
  const { ast, scopes, parents } = unit
  const module = scopes.acquire(ast, true)
  const problems = []
  const report = (node, message) => problems.push({ ...position(node), message })
  for (const node of ast.body)
    if (node.type === 'ExportDefaultDeclaration' && sharedInstance(node.declaration, module))
      report(node.declaration, 'Export a factory for shared state')
  for (const scope of scopes.scopes) {
    if (scope.type === 'class')
      for (const field of scope.block.body.body)
        if (field.type === 'StaticBlock' || (field.static && field.type === 'PropertyDefinition'))
          report(field.key ?? field, 'Move static state to the instance')
    if (scope !== module && (scope.type !== 'block' || scope.variableScope !== module)) continue
    for (const variable of scope.variables) {
      const { name, type, node, parent } = variable.defs[0]
      if (scope !== module && !variable.references.some(ref => ref.from.variableScope !== module)) continue
      // Stateless adapters from Node can be reused, e.g. promisify(gzip).
      const origin = module.set.get(node.init?.callee?.name)?.defs[0].parent?.source?.value
      const call = node.init?.type === 'CallExpression' && !origin?.startsWith('node:')
      if ((type === 'Variable' && (parent.kind !== 'const' || (node.init && sharedInstance(node.init, module)))) ||
          variable.references.some(({ identifier, from }) =>
            (call && parents.get(identifier)?.callee === identifier) ||
            ((from.variableScope !== module || type === 'ImportBinding') && mutates(identifier, unit))))
        report(name, `Move shared state "${name.name}" into its owning instance`)
    }
  }
  for (const { identifier } of scopes.globalScope.through)
    if (/^(?:global|globalThis|self|window)$/.test(identifier.name) && mutates(identifier, unit))
      report(identifier, `Avoid storing state on ${identifier.name}`)
  return problems
}
