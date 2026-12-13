import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'

// Use the browser's parsed rules, including inactive media and container
// queries. A declaration fallback inside one rule stays with its owner.
export async function checkStyles(page) {
  const files = await page.evaluate(() => {
    const owners = new Map()
    const frames = new Set(), animations = new Set()
    const tokens = new Set(), reads = new Set()
    function claim(key, owner) {
      if (owners.has(key)) throw Error(`${key} in both ${owners.get(key)} and ${owner}`)
      owners.set(key, owner)
    }
    function inspect(file, rules, scope = '') {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          const { selectorText, style } = rule
          claim(scope + selectorText, file)
          // Ignore small blocks such as a color pair. Compare the browser's
          // serialized declarations even when another screen reorders them.
          const block = style.cssText.slice(0, -1).split('; ')
          if (block.length >= 3)
            claim(scope + '{' + block.sort().join('; ') + '}', file + ' ' + selectorText)
          // A shorthand containing var() can leave animationName unresolved.
          for (const word of (style.animationName || style.animation).match(/[\w-]+/g) ?? [])
            animations.add(word)
        }
        if (rule instanceof CSSKeyframesRule) {
          claim(scope + '@keyframes ' + rule.name, file)
          frames.add(rule.name)
        }
        if (rule.style) {
          for (const name of rule.style) if (name.startsWith('--')) tokens.add(name)
          for (const [, name] of rule.style.cssText.matchAll(/var\(\s*(--[\w-]+)/g)) reads.add(name)
        }
        if (rule.cssRules?.length)
          inspect(file, rule.cssRules, scope + rule.cssText.split('{', 1)[0] + '{')
      }
    }
    const names = []
    for (const sheet of document.styleSheets) {
      if (!sheet.href) continue
      const file = new URL(sheet.href).pathname.slice(1)
      inspect(file, sheet.cssRules)
      names.push(file)
    }
    for (const name of frames) if (!animations.has(name)) throw Error('Unused keyframes ' + name)
    for (const name of tokens) if (!reads.has(name)) throw Error('Unused CSS property ' + name)
    return names.sort()
  })
  const source = readdirSync(new URL('../public/', import.meta.url))
  assert.deepEqual(files, source.filter(name => name.endsWith('.css')).sort())
}
