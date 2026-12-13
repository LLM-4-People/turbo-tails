import * as words from '../public/dictionary.js'
import { languages } from '../public/locale.js'
import { messageIds } from './messages.js'

// Namespace exports have a stable order. Replace the source catalog with
// numeric keys and retain just the fixed names needed by each entry.
export function translationBuild(chunk) {
  const ids = messageIds(words)
  const packs = { length: ids.size + 1 }, retry = {}
  for (const [index, code] of Object.keys(languages).entries()) {
    retry[code] = words.retry[index]
    const data = [null, ...Array.from(ids.keys(), key => words[key][index])]
    packs[code] = chunk('words-' + code, Buffer.from(JSON.stringify(data)), 'json')
  }
  const contents = Object.keys(words)
    .map(key => 'export const ' + key + '=' + JSON.stringify(ids.get(key) ?? words[key])).join('\n')
  const plugin = {
    name: 'translations',
    setup(build) {
      build.onLoad({ filter: /[/\\]dictionary\.js$/ }, () => ({ contents }))
    },
  }
  // Only the recovery button has to work if every language is offline.
  const define = { 'import.meta.wordPacks': JSON.stringify(packs), 'import.meta.retry': JSON.stringify(retry) }
  return { plugins: [plugin], define }
}
