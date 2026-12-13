// Ship only the glyphs and font subsets used by the game. Always package
// a supplier's license from the same installation as its binary.
import { readFileSync, copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function suppliers(output) {
  const phosphor = new URL('../', import.meta.resolve('@phosphor-icons/core'))
  let icons = '<svg xmlns="http://www.w3.org/2000/svg">'
  for (const [style, names] of Object.entries({
    fill: 'flag-checkered users game-controller wrench gear-six speaker-high speaker-slash pause play lightning shield star fire rocket-launch trophy',
    bold: 'arrows-out arrows-in caret-right caret-left caret-double-right check x arrow-left copy link-simple keyboard plus arrow-clockwise hand-tap steering-wheel camera-rotate globe',
  })) {
    for (const name of names.split(' ')) {
      const source = new URL('assets/' + style + '/' + name + '-' + style + '.svg', phosphor)
      icons += readFileSync(source, 'utf8')
        .replace(/<svg .*?>/, '<symbol id="' + name + '" viewBox="0 0 256 256">')
        .replace('</svg>', '</symbol>')
    }
  }
  writeFileSync(join(output, 'icons.svg'), icons + '</svg>')
  const license = (base, name) => {
    const text = readFileSync(new URL('LICENSE', base), 'utf8')
    writeFileSync(join(output, name + '.LICENSE'), text.replaceAll('\r\n', '\n'))
  }
  license(phosphor, 'phosphor')
  for (const [family, weight, provider] of [
    ['kanit', '900-italic', '@fontsource/'],
    ['outfit', 'wght-normal', '@fontsource-variable/'],
  ]) {
    const base = import.meta.resolve(provider + family + '/package.json')
    const font = new URL('files/' + family + '-latin-' + weight + '.woff2', base)
    copyFileSync(font, join(output, family + '.woff2'))
    license(base, family)
  }
}
