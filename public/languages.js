import { languages, detectLanguage, readLanguage, writeLanguage } from './locale.js'
import { useLanguage } from './i18n.js'

// Source modules already hold the three columns. Published builds replace
// them with small numeric keys and request just the player's column.
async function load(code) {
  const packs = import.meta.wordPacks
  if (!packs) return
  const response = await fetch(packs[code])
  if (!response.ok) throw Error('Language unavailable')
  const words = await response.json()
  if (!Array.isArray(words) || words.length !== packs.length ||
      words.some((text, i) => i && (typeof text !== 'string' || !text)))
    throw Error('Incomplete language')
  return words
}

export async function prepareLanguage(window, fetchPack = load) {
  const { document, navigator } = window
  const detected = () => detectLanguage(navigator)
  const preferred = value => value === 'auto' ? detected() : value
  let mode = readLanguage(window)
  let active, request = 0, manual
  // A later choice wins even when an earlier download finishes last.
  async function select(value, save = false, fallback) {
    if (value !== 'auto' && !Object.hasOwn(languages, value)) return
    // A browser preference event cannot supersede an explicit choice in flight.
    if (!save && manual === request) return
    const sequence = ++request
    const code = fallback ?? preferred(value)
    if (active !== code) {
      let words
      if (save) manual = sequence
      try {
        words = await fetchPack(code)
      } catch (error) {
        if (sequence !== request) return
        throw error
      } finally {
        if (manual === sequence) manual = undefined
      }
      if (sequence !== request) return
      if (!fallback && value === 'auto' && code !== detected()) return select(value, save)
      useLanguage(document, code, words)
      active = code
    }
    document.documentElement.dataset.language = mode = value
    return !save || writeLanguage(window, mode)
  }
  try {
    await select(mode)
  } catch (error) {
    // A missing chunk during a deployment must not wipe a saved preference.
    const wanted = preferred(mode)
    for (const code of Object.keys(languages)) {
      if (code === wanted) continue
      try {
        await select(mode, false, code)
        break
      } catch {}
    }
    if (!active) {
      document.documentElement.lang = wanted
      throw error
    }
  }
  return {
    get mode() { return mode },
    get wanted() { return preferred(mode) },
    get active() { return active },
    detected, select,
    cancel() { request++ },
  }
}
