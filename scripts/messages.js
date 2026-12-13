// Compare occurrences as well as indexes. A translator may move a value
// anywhere in a sentence, including before an earlier argument.
export function placeholders(text, at) {
  if (typeof text !== 'string' || !text.trim()) throw Error(at + ' expected a nonempty message')
  const slots = []
  for (const match of text.matchAll(/\{(0|[1-9]\d*)\}|[{}]/g)) {
    if (!match[1]) throw Error(at + ' malformed placeholder in ' + JSON.stringify(text))
    slots.push(Number(match[1]))
  }
  slots.sort((a, b) => a - b)
  for (let i = 0; i < slots.length; i++)
    if (slots[i] > (slots[i - 1] ?? -1) + 1)
      throw Error(at + ' expected consecutive placeholders from {0} in ' + JSON.stringify(text))
  return slots
}

export function messageIds(dictionary) {
  if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary))
    throw Error('Expected a named message dictionary')
  const ids = new Map(), seen = new Map()
  for (const [name, row] of Object.entries(dictionary)) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(name)) throw Error('Invalid message name ' + name)
    if (/^name[A-Z]/.test(name)) {
      if (placeholders(row, name).length || seen.has(row)) throw Error('Invalid or repeated name ' + name)
      seen.set(row, name)
      continue
    }
    if (!Array.isArray(row) || row.length !== 3) throw Error(name + ' expected a [FR, EN, ES] triple')
    const [fr, en, es] = row
    const signature = placeholders(fr, name + ' FR').join()
    for (const [language, text] of [['EN', en], ['ES', es]])
      if (placeholders(text, name + ' ' + language).join() !== signature)
        throw Error(name + ' ' + language + ' mismatched placeholders')
    // The same French word can have different meanings in other languages.
    const triple = JSON.stringify(row)
    if (seen.has(triple)) throw Error(name + ' duplicates ' + seen.get(triple))
    seen.set(triple, name)
    ids.set(name, ids.size + 1)
  }
  if (!ids.size) throw Error('Empty message dictionary')
  return ids
}
