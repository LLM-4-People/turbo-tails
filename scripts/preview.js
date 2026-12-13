import * as words from '../public/dictionary.js'

// The initial page and social crawlers use the source column. Both the
// source server and the packed game render the same authored template.
export function homePage(html) {
  return html.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const text = Array.isArray(words[key]) ? words[key][0] : words[key]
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
