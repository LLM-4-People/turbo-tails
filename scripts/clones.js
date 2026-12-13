import { position } from './javascript.js'

// Compare executable statements, preserving member names and globals.
// Keep array data literal. Equal-length meshes or tables can be unrelated.
function statements({ file, scopes, tokens, source, blocks, arrayValues }, words) {
  const locals = new Map()
  for (const scope of scopes.scopes) for (const variable of scope.variables) {
    const binding = variable.identifiers[0]?.start
    for (const id of variable.identifiers) locals.set(id.start, binding)
    for (const ref of variable.references) locals.set(ref.identifier.start, binding)
  }
  // Intern token text once, retaining only compact integers between files.
  const offsets = new Uint32Array(source.length + 1)
  const text = new Uint32Array(tokens.length)
  const shape = new Int32Array(tokens.length)
  const ids = new Uint32Array(tokens.length)
  let index = 0
  for (const { type, start, end } of tokens) {
    offsets[start] = index
    if (type.label !== ';' && start !== end) {
      const word = source.slice(start, end)
      let code = words.get(word)
      if (!code) words.set(word, (code = words.size + 1))
      text[index] = code
      const id = locals.get(start)
      if (id !== undefined) {
        ids[index] = id + 1
        shape[index] = -1
      } else if (type.label === 'num' && !arrayValues.has(start)) shape[index] = -2
      else if (type.label === 'string' && !arrayValues.has(start)) shape[index] = -3
      else shape[index] = code
      index++
    }
    offsets[end] = index
  }
  return blocks.map((body) => {
    const ranges = body.filter((node) => node.type !== 'ImportDeclaration').map(node => ({
      ...position(node), endLine: node.loc.end.line, endColumn: node.loc.end.column,
      start: offsets[node.start], end: offsets[node.end],
    }))
    return { file, ranges, shape, text, ids }
  })
}

function span(block, index, last) {
  const { line, column } = block.ranges[index]
  const { endLine, endColumn } = block.ranges[last]
  return { file: block.file, line, column, endLine, endColumn }
}

// Compare whole adjacent statements. A repeated local must always map to
// the same binding and two different locals cannot collapse into one.
function compare(a, i, b, j, minimum) {
  const start = a.ranges[i].start, next = b.ranges[j].start
  if (a.file === b.file && next < start) return compare(b, j, a, i, minimum)
  const left = new Map(), right = new Map()
  let exact = true, match
  outer: for (let n = 0; a.ranges[i + n] && b.ranges[j + n]; n++) {
    const x = a.ranges[i + n], y = b.ranges[j + n]
    if (x.end - x.start !== y.end - y.start || (a.file === b.file && x.end > next)) break
    for (let k = x.start, l = y.start; k < x.end; k++, l++) {
      if (a.shape[k] !== b.shape[l]) break outer
      if (a.text[k] !== b.text[l]) exact = false
      const u = a.ids[k], v = b.ids[l]
      if (u) {
        if ((left.has(u) && left.get(u) !== v) || (right.has(v) && right.get(v) !== u)) break outer
        left.set(u, v)
        right.set(v, u)
      }
    }
    const tokens = x.end - start
    if (tokens >= minimum) {
      const origin = span(a, i, i + n)
      match = { ...span(b, j, j + n), origin, tokens, kind: exact ? 'exact-clone' : 'similar-clone' }
    }
  }
  return match
}

function contains(a, b) {
  return a.file === b.file &&
    (a.line < b.line || (a.line === b.line && a.column <= b.column)) &&
    (a.endLine > b.endLine || (a.endLine === b.endLine && a.endColumn >= b.endColumn))
}

export function cloneIndex(minimum) {
  if (!Number.isSafeInteger(minimum) || minimum < 1) throw Error('Expected a positive token count')
  const words = new Map(), seen = new Map(), candidates = []
  function inspect(unit) {
    for (const block of statements(unit, words)) {
      const { ranges, shape } = block
      for (const [index, { start }] of ranges.entries()) {
        if (ranges.at(-1).end - start < minimum) break
        // The hash only selects candidates. compare verifies every token.
        let key = 0
        for (let i = start; i < start + minimum; i++) key = (Math.imul(key, 31) + shape[i]) | 0
        const group = seen.get(key)
        if (group) {
          let match
          for (const item of group) {
            match = compare(item.block, item.index, block, index, minimum)
            if (match) break
          }
          if (match) candidates.push(match)
          else group.push({ block, index })
        } else seen.set(key, [{ block, index }])
      }
    }
  }
  function results() {
    const reports = []
    for (const item of candidates.sort((a, b) => b.tokens - a.tokens)) {
      if (reports.some((a) => contains(a, item) && contains(a.origin, item.origin))) continue
      const { file, line, endLine } = item.origin
      const message = `${item.tokens} tokens also at ${file}:${line}–${endLine}`
      reports.push({ ...item, message })
    }
    return reports
  }
  return { inspect, results }
}
