import { biomeFor } from './catalog.js'

// Keeping the manifest free of DOM dependencies lets transfer tests price
// the exact set used by the browser.
export const scenery = [['horizon','props','places'],['wilds','vistas']]
export const common = ['grid','arches','surfaces','life','rewards','garden','grid2','powers','tempest']
export const regionFor = circuit => biomeFor(circuit) < 3 ? 0 : 1

const directUploads = new Set(['grid2', 'surfaces', 'tempest', 'props', 'places', 'wilds'])
const imageTags = import.meta.imageTags

async function image(window, signal, url) {
  const img = new window.Image()
  const cancel = () => img.removeAttribute('src')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    img.src = url
    await img.decode()
    return img
  } finally {
    signal.removeEventListener('abort', cancel)
    signal.throwIfAborted()
  }
}

async function loadArt(window, signal, name) {
  const url = 'art/' + name + '.avif' + (imageTags?.[name] ?? '')
  // Decode the direct GPU uploads into straight-alpha pixels off the
  // input thread. Keep CSS-shared images in the browser's image cache.
  if (!directUploads.has(name) || !window.createImageBitmap) return image(window, signal, url)
  const response = await window.fetch(url, { signal })
  if (!response.ok) throw Error('Unable to load ' + name)
  const data = await response.blob()
  signal.throwIfAborted()
  try {
    return await window.createImageBitmap(data, { premultiplyAlpha: 'none' })
  } catch {
    // Some browsers decode AVIF in image elements only.
    signal.throwIfAborted()
    const local = window.URL.createObjectURL(data)
    try {
      return await image(window, signal, local)
    } finally {
      window.URL.revokeObjectURL(local)
    }
  }
}

// Coalesce concurrent region loads within one renderer. A bitmap decode
// cannot be interrupted, so a late bitmap must be closed by its requester.
export function createArtwork(window, signal) {
  const art = {}
  const loading = {}
  async function request(name) {
    try {
      const source = await loadArt(window, signal, name)
      if (signal.aborted) {
        source.close?.()
        throw signal.reason
      }
      art[name] = source
    } catch (error) {
      delete loading[name]
      throw error
    }
  }
  function decode(names) {
    if (signal.aborted) return Promise.reject(signal.reason)
    return Promise.all(names.map(name => loading[name] ??= request(name)))
  }
  signal.addEventListener('abort', () => {
    for (const name in loading) {
      // A hardware-only upload may have released its source already.
      if (art[name]?.width) art[name].close?.()
      delete loading[name]
    }
    // The renderer also attaches its vehicle builder and drawing callbacks.
    for (const key in art) delete art[key]
  }, { once: true })
  return { art, decode }
}
