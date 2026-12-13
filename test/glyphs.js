import { readFileSync } from 'node:fs'

const sprite = readFileSync(new URL('../public/art/icons.svg', import.meta.url), 'utf8')
export const glyphs = Array.from(sprite.matchAll(/<symbol id="([^"]+)"/g), (m) => m[1])

// A missing fragment still gets HTTP 200. Check the final URLs assembled
// by menus, buttons and controls, including replacements on a live screen.
export function observeGlyphs(names) {
  const hrefs = new Set(names.map((name) => 'art/icons.svg#' + name))
  const selector = '.icon use'
  function check(use) {
    const href = use.getAttribute('href')
    if (!hrefs.has(href)) throw Error('Missing glyph ' + href)
  }
  new MutationObserver((changes) => {
    for (const { target, attributeName, addedNodes } of changes) {
      if (attributeName && target.matches(selector)) check(target)
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue
        if (node.matches(selector)) check(node)
        else for (const use of node.querySelectorAll(selector)) check(use)
      }
    }
  }).observe(document, { subtree: true, childList: true, attributeFilter: ['href'] })
}
