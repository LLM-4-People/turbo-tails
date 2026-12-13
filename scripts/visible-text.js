import { parseModule, position, walk } from './javascript.js'
import { placeholders } from './messages.js'

const attribute = /^(?:aria-(?:label|description|valuetext|roledescription|braillelabel)|data-(?:back|ps|xbox)|alt|title|placeholder)$/i
const property = /^(?:textContent|nodeValue|innerText|outerText|innerHTML|outerHTML|ariaLabel|ariaDescription|ariaValueText|ariaRoleDescription|text|label|hint|tip|description|caption|tooltip)$/
const first = new Set(['advice', 'line', 'notice', 'alert', 'confirm', 'prompt', 'text', 'fillText', 'strokeText', 'createTextNode', 'setCustomValidity'])
const second = new Set(['advice', 'line', 'insertAdjacentText', 'insertAdjacentHTML', 'label', 'button', 'action', 'dialog', 'command'])

// Single symbols, controller glyphs and numbers are gesture or score data.
function check(text, node) {
  const value = text.replace(/&(?:\w+|#\d+);|\0/g, ' ').trim()
  if (!/\p{L}{2}/u.test(value)) return
  const at = node && position(node)
  throw Error((at ? 'Message at ' + at.line + ':' + at.column + ' ' : '') +
    'use the dictionary for visible text ' + JSON.stringify(value.slice(0, 80)))
}

export function checkCSS(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)/gi, '')
  for (const [, value] of css.matchAll(/(?:^|[;{])\s*content\s*:\s*((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^;}"'])+)/gi))
    for (const [literal] of value.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g)) check(literal.slice(1, -1))
}

export function checkHTML(source, node, shown = true) {
  const value = node ? source : source.replace(/\{\{\w+\}\}/g, '\0')
  const html = value.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  // Attribute fragments may be passed to a button helper separately.
  for (const [, name, a, b, c] of html.matchAll(/(?:^|\s)([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
    if (attribute.test(name)) check(a ?? b ?? c, node)
  if (!shown && !/<\/?[a-z][\w:-]*(?:\s|\/?>)/i.test(html)) return
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi))
    if (/\b(?:name|property)\s*=\s*["'](?:\w+:)?(?:description|title|image:alt)["']/i.test(tag))
      check(tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i)?.slice(1).join('') ?? '', node)
  for (const text of html.split(/<(?:"[^"]*"|'[^']*'|[^"'>])*>?/g)) check(text, node)
}

const member = node => node.computed ? node.property.value : node.property.name
const branch = node => node.type === 'TemplateLiteral' || node.type === 'ConditionalExpression' ||
  node.type === 'LogicalExpression' || (node.type === 'BinaryExpression' && node.operator === '+')

function checkLabels({ ast, scopes }, keys, dictionary) {
  // Resolve one local const by binding, including shadows in menu helpers.
  const aliases = new Map(), seen = new Set()
  const names = new Map()
  for (const [key, value] of Object.entries(dictionary))
    if (typeof value === 'string') names.set(value, key)
  for (const scope of scopes.scopes) for (const ref of scope.references) {
    const def = ref.resolved?.defs[0]
    if (def?.parent?.kind === 'const' && def.node.id.type === 'Identifier')
      aliases.set(ref.identifier, def.node.init)
  }
  // Resolve one local binding even when a label is part of a longer
  // template. Calls and other runtime values remain interpolation holes.
  function fragment(node, resolve, visible) {
    if (!node) return ''
    if (resolve && aliases.has(node)) return fragment(aliases.get(node), false, visible)
    if (visible && keys.has(node) && Array.isArray(dictionary[keys.get(node)]))
      throw Error(location(node) + ' translate words.' + keys.get(node) + ' with tr()')
    if (node.type === 'Literal' && typeof node.value === 'string') return node.value
    const part = child => fragment(child, resolve, visible)
    if (node.type === 'TemplateLiteral')
      return node.quasis.map((s, i) => s.value.cooked + part(node.expressions[i])).join('')
    if (node.type === 'ConditionalExpression') return part(node.consequent) + '\0' + part(node.alternate)
    if (node.type === 'LogicalExpression') return (node.operator === '&&' ? '' : part(node.left)) + '\0' + part(node.right)
    if (node.type === 'BinaryExpression' && node.operator === '+') return part(node.left) + part(node.right)
    return '\0'
  }
  function inspect(node, mode = 'display') {
    if (!node || seen.has(node)) return
    seen.add(node)
    const shown = mode !== 'markup'
    const text = fragment(node, shown, mode === 'display')
    if (shown || text.includes('<') || text.includes('=')) checkHTML(text, node, shown)
  }
  walk(ast, (node, parent) => {
    // Shared labels may reach the UI indirectly, such as from a model list.
    const literal = node.type === 'TemplateLiteral' && !node.expressions.length
      ? node.quasis[0].value.cooked : node.value
    if (names.has(literal)) throw Error(location(node) + ' use words.' + names.get(literal) + ' for this name')
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
      const key = member(node.left)
      const childText = key === 'data' && node.left.object.type === 'MemberExpression' &&
        ['firstChild', 'lastChild'].includes(member(node.left.object))
      if (childText || property.test(key) || attribute.test(key)) inspect(node.right)
    } else if (node.type === 'Property') {
      const key = node.key.name ?? node.key.value
      if (property.test(key) || attribute.test(key)) inspect(node.value, 'deferred')
    } else if (node.type === 'CallExpression') {
      const name = node.callee.type === 'MemberExpression' ? member(node.callee) : node.callee.name
      const [a, b, c] = node.arguments
      if (name === 'volume') {
        inspect(b, 'deferred')
        inspect(c, 'deferred')
      }
      if (first.has(name)) inspect(a)
      if (second.has(name) || (name === 'setAttribute' && attribute.test(a?.value))) inspect(b)
      if (name === 'dialog' || (name === 'setAttributeNS' && attribute.test(b?.value))) inspect(c)
    }
    if ((branch(node) || typeof node.value === 'string') && !branch(parent)) inspect(node, 'markup')
  })
}

function location(node) {
  const { line, column } = position(node)
  return 'Message at ' + line + ':' + column
}

// Inspect only dictionary and translator bindings, or free references in
// source fragments. Locals and methods with the same name stay independent.
export function checkMessages(source, dictionary, used) {
  const unit = parseModule('messages', source)
  const { ast, parents, scopes } = unit
  const keys = new Map(), calls = []
  function inspect({ identifier }) {
    const node = parents.get(identifier)
    if (identifier.name === 'words') {
      if (node.type !== 'MemberExpression' || node.object !== identifier || node.computed || node.optional)
        throw Error(location(identifier) + ' expected a static words.key reference')
      const name = node.property.name
      if (!Object.hasOwn(dictionary, name)) throw Error(location(node) + ' unknown words.' + name)
      keys.set(node, name)
    } else if (identifier.name === 'tr') {
      if (node.type !== 'CallExpression' || node.callee !== identifier || node.optional)
        throw Error(location(identifier) + ' expected a direct tr() call')
      calls.push(node)
    } else if (identifier.name === 'msg' && node.callee === identifier) {
      throw Error(location(identifier) + ' replace msg() with words.key')
    }
  }
  for (const ref of scopes.globalScope.through) inspect(ref)
  for (const binding of scopes.acquire(ast, true).variables) {
    const def = binding.defs[0]
    const path = def?.parent?.source?.value
    if (path === './dictionary.js') {
      if (def.node.type !== 'ImportNamespaceSpecifier' || binding.name !== 'words')
        throw Error(location(def.node) + ' import the dictionary as * as words')
    } else if (path === './i18n.js') {
      const name = def.node.imported?.name ?? def.node.imported?.value
      if (name !== 'tr' && name !== 'msg') continue
      if (name !== 'tr' || binding.name !== name) throw Error(location(def.node) + ' import tr by name')
    } else continue
    for (const ref of binding.references) inspect(ref)
  }

  checkLabels(unit, keys, dictionary)
  let end = 0
  for (const call of calls.sort((a, b) => a.start - b.start)) {
    const at = location(call)
    if (call.start < end) throw Error(at + ' nested translation')
    end = call.end
    const [key, ...args] = call.arguments
    if (key?.type !== 'Identifier' && key?.type !== 'MemberExpression')
      throw Error(at + ' expected words.key or a deferred message')
    if (args.some(arg => arg.type === 'SpreadElement')) throw Error(at + ' expected explicit placeholder arguments')
    const name = keys.get(key)
    if (!name) continue
    if (typeof dictionary[name] === 'string') throw Error(at + ' use words.' + name + ' directly')
    const count = (placeholders(dictionary[name][0], name).at(-1) ?? -1) + 1
    if (count !== args.length) throw Error(at + ' expected ' + count + ' placeholder arguments for words.' + name)
  }
  for (const key of keys.values()) used.add(key)
}
