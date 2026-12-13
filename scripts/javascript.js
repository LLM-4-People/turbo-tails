import { parse } from 'acorn'
import { analyze } from 'eslint-scope'

export function position(node) {
  const { line, column } = node.loc.start ?? node.loc
  return { line, column: column + 1 }
}

// Rules share a syntax tree, token positions and resolved lexical references.
// Keep them local to one file so the audit can release the tree immediately.
export function parseModule(file, source) {
  const tokens = []
  const ast = parse(source, {
    sourceType: 'module',
    ecmaVersion: 'latest',
    locations: true,
    ranges: true,
    sourceFile: file,
    onToken({ type, start, end }) { tokens.push({ type, start, end }) },
  })
  const scopes = analyze(ast, { sourceType: ast.sourceType, ecmaVersion: 2026 })
  const parents = new WeakMap()
  const loads = []
  const blocks = []
  const arrayValues = new Set()
  walk(ast, (node, parent) => {
    parents.set(node, parent)
    if (node.type === 'Literal') {
      const container = parent.type === 'UnaryExpression' ? parents.get(parent) : parent
      if (container?.type === 'ArrayExpression') arrayValues.add(node.start)
    }
    if (Array.isArray(node.body)) blocks.push(node.body)
    if (node.type === 'SwitchCase') blocks.push(node.consequent)
    if (node.type === 'ImportExpression' || node.type === 'NewExpression') loads.push(node)
  })
  return { file, source, ast, tokens, scopes, parents, loads, blocks, arrayValues }
}

// Visit only syntax nodes. A rule can return false to skip a subtree.
export function walk(node, enter, parent = null) {
  if (enter(node, parent) === false) return
  for (const key in node) {
    const value = node[key]
    if (Array.isArray(value)) {
      for (const child of value) if (child?.type) walk(child, enter, node)
    } else if (value?.type) walk(value, enter, node)
  }
}
