import { languages } from './locale.js'

// Language belongs to the browser document. Simulation and server code
// use the source column without requiring any DOM or mutable global state.
const active = Symbol()

export function useLanguage(document, code, words) {
  document[active] = { code, words, column: Object.keys(languages).indexOf(code) }
  document.documentElement.lang = code
}

export function language() {
  return globalThis.document?.[active]?.code ?? 'fr'
}

export function tr(key, ...args) {
  const state = globalThis.document?.[active]
  const phrase = state?.words ? state.words[key] : key[state?.column ?? 0]
  return args.length ? phrase.replace(/\{(\d+)\}/g, (_, index) => args[index]) : phrase
}

export function labels(values, read = tr) {
  const result = Array.isArray(values) ? new Array(values.length) : {}
  for (const key of Object.keys(values)) {
    const value = values[key]
    Object.defineProperty(result, key, {
      enumerable: true,
      get: () => value === '' ? '' : read(value)
    })
  }
  return result
}

export function decimal(value, digits = 1) {
  const fixed = value.toFixed(digits)
  return language() === 'en' ? fixed : fixed.replace('.', ',')
}

export function suffix(n, raised = false) {
  switch (language()) {
    case 'es': return '.º'
    case 'en': {
      const ending = n % 100
      const unit = ending < 11 || ending > 13 ? n % 10 : 0
      if (unit === 1) return raised ? 'ˢᵗ' : 'st'
      if (unit === 2) return raised ? 'ⁿᵈ' : 'nd'
      if (unit === 3) return raised ? 'ʳᵈ' : 'rd'
      return raised ? 'ᵗʰ' : 'th'
    }
    default: return n === 1 ? (raised ? 'ᵉʳ' : 'er') : (raised ? 'ᵉ' : 'e')
  }
}

export function ordinal(n) {
  return n + suffix(n)
}
