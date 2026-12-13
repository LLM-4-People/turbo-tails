import * as words from '../public/dictionary.js'
import { defaultLanguage, languages, socialLocales } from '../public/locale.js'

// Crawlers see the browser fallback language. Players see their own
// selection once the chosen pack has loaded and the menu is revealed.
const column = Object.keys(languages).indexOf(defaultLanguage)
export function homePage(html) {
  html = html.replace('<html>', '<html lang="' + defaultLanguage + '">')
  return html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const text = Array.isArray(words[key]) ? words[key][column] : words[key]
    if (!text) throw Error('Unknown home message ' + key)
    return text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
  })
}

export function metaFields(html) {
  return Object.fromEntries(
    [...html.matchAll(/<meta\s+(?:property|name)="([^"]+)"\s+content="([^"]+)"/g)]
      .map(([, key, value]) => [key, value])
  )
}

// Keep game assets relative at every deployment path. Only the canonical
// and social links need absolute URLs, with no room query string.
export function previewLinks(template, base) {
  const links = /(<(?:meta [^>]+ content|link rel="canonical" href)=")\.\//g
  return Buffer.from(template.replace(links, (_, prefix) => prefix + base))
}

// Expand the authored title, description and artwork once for both the
// bundled and source pages, before rendering absolute URLs for each host.
export function previewPage(html) {
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1].replaceAll('"', '&quot;')
  const fields = metaFields(html)
  const card = {
    title,
    description: fields.description,
    image: fields['og:image'],
    'image:alt': fields['og:image:alt'],
  }
  const tags = [
    ['property', 'og:locale', socialLocales[defaultLanguage]],
    ['property', 'og:site_name', title],
    ['property', 'og:title', title],
    ['property', 'og:description', card.description],
    ...Object.entries(card).map(([key, value]) => ['name', 'twitter:' + key, value]),
  ].map(([attribute, key, value]) => {
    if (!value) throw Error('Missing preview value for ' + key)
    return '<meta ' + attribute + '="' + key + '" content="' + value + '" />'
  })
  return html.replace('</head>', () => '  ' + tags.join('\n    ') + '\n  </head>')
}
