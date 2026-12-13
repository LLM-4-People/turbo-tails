import * as words from './dictionary.js'

export const languages = Object.freeze({ fr: words.nameFrench, en: words.nameEnglish, es: words.nameSpanish })
export const defaultLanguage = 'en'
export const socialLocales = Object.freeze({ fr: 'fr_CA', en: 'en_CA', es: 'es_ES' })

const key = 'turbo-tails-language'
const supported = mode => typeof mode === 'string' && Object.hasOwn(languages, mode)

function primary(tag) {
  if (typeof tag !== 'string') return
  try {
    return new Intl.Locale(tag).language
  } catch {}
}

export function detectLanguage(navigator, intl = globalThis.Intl) {
  const list = navigator?.languages
  let supplied = false
  if (Array.isArray(list)) {
    for (const tag of list) {
      const code = primary(tag)
      if (supported(code)) return code
      if (code) supplied = true
    }
  }
  let code = primary(navigator?.language)
  // A system locale must not override an explicit browser language list.
  if (!supplied && !code) {
    try { code = primary(intl.DateTimeFormat().resolvedOptions().locale) } catch {}
  }
  return supported(code) ? code : defaultLanguage
}

export function readLanguage(window) {
  try {
    const mode = window.localStorage.getItem(key)
    if (supported(mode)) return mode
  } catch {}
  return 'auto'
}

export function writeLanguage(window, mode) {
  try {
    if (mode === 'auto') window.localStorage.removeItem(key)
    else if (supported(mode)) window.localStorage.setItem(key, mode)
    else return false
    return true
  } catch {
    return false
  }
}
