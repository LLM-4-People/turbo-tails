import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clientArchive, clientFiles } from './delivery.js'
import { homePage, previewLinks, previewPage } from './preview.js'
import { isEntry, webOrigin } from './runtime.js'

function siteBase(origin) {
  const match = /^(https?:\/\/[^/]+)(?:\/[^?#\\]*)?$/i.exec(origin)
  if (!match || !webOrigin(match[1])) throw Error('Expected an HTTP(S) site URL without a query or fragment')
  const base = new URL(origin.endsWith('/') ? origin : origin + '/')
  return base.href.replaceAll('&', '&amp;')
}

// Update only the authored slots in the packed page. Reuse the template
// renderer for French copy and escaping before adding the social tags.
function localPage(html) {
  function replace(before, after, button) {
    const slot = homePage(before)
    const start = button ? html.indexOf('data-go="' + button + '"') : 0
    const index = html.indexOf(slot, start)
    if (start < 0 || index < 0 || (button && index > html.indexOf('</button>', start)))
      throw Error('Missing local play slot ' + before)
    html = html.slice(0, index) + homePage(after) + html.slice(index + slot.length)
  }
  replace('<html lang="fr">', '<html lang="fr" data-local-play>')
  replace('<meta name="description" content="{{homePageDescription}}"',
    '<meta name="description" content="{{demoPageDescription}}"')
  replace('<b>{{multiplayer}}</b>', '<b>{{splitScreen}}</b>', 'multi')
  return previewPage(html)
}

export function exportSite(origin, directory, archive) {
  const base = siteBase(origin)
  const files = new Map()
  for (const [name, bytes] of clientFiles(Buffer.isBuffer(archive) ? archive : readFileSync(archive))) {
    if (typeof name !== 'string' || !/^(?:index\.html|[\w-]+\.(?:js|css|json)|art\/[\w-]+\.\w+)$/.test(name) ||
        !bytes.length || files.has(name)) throw Error('Invalid site file ' + name)
    files.set(name, bytes)
  }
  for (const name of ['index.html', 'main.js', 'style.css', 'art/social.jpg'])
    if (!files.has(name)) throw Error('Missing site file ' + name)
  files.set('index.html', previewLinks(localPage(files.get('index.html').toString()), base))

  // Never publish stale files or overwrite an unrelated directory.
  mkdirSync(directory, { recursive: true })
  if (lstatSync(directory).isSymbolicLink() || readdirSync(directory).length)
    throw Error('Expected an empty site directory')
  mkdirSync(join(directory, 'art'))
  for (const [name, bytes] of files) writeFileSync(join(directory, name), bytes, { flag: 'wx' })
}

if (isEntry(import.meta)) {
  const dist = dirname(fileURLToPath(import.meta.resolve('#release')))
  exportSite(process.argv[2], join(dist, 'site'), join(dist, clientArchive))
}
