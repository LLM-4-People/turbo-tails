import { routes } from '../public/catalog.js'
import { languages } from '../public/locale.js'

// Reports and the README are in English even without a browser document.
export const english = Object.keys(languages).indexOf('en')
export const englishCircuits = routes.map(route => route.title[english])
