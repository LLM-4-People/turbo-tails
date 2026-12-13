// Draw the card with the same original art and typography as the game.
// The page owns the published dimensions. Favicon PNGs also form the ICO
// directory so all browser sizes use the exact same vector master.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { init, zlib } from 'libdeflate-wasm'
import { launchBrowser } from './browser-session.js'

const pageRoot = new URL('../public/', import.meta.url)
const source = async (name, type) =>
  'data:image/' + type + ';base64,' + await readFile(new URL('art/' + name, pageRoot), 'base64')

function chunk(type, data = []) {
  const bytes = Buffer.alloc(12 + data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(type, 4)
  bytes.set(data, 8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
  return bytes
}

// Store horizontal colour differences with PNG's Sub filter. The touch
// icon has a solid background, so only the smaller sizes need alpha.
function iconPng({ size, rgba, opaque }) {
  const channels = opaque ? 3 : 4
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = opaque ? 2 : 6
  const rows = Buffer.alloc(size * (1 + size * channels))
  let dst = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const first = i % (size * 4) === 0
    if (first) rows[dst++] = 1
    for (let c = i; c < i + channels; c++)
      rows[dst++] = rgba[c] - (first ? 0 : rgba[c - 4])
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header), chunk('IDAT', zlib(rows)), chunk('IEND'),
  ])
}

function favicon(images) {
  const directory = Buffer.alloc(6 + images.length * 16)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(images.length, 4)
  const parts = [directory]
  let offset = directory.length
  for (const [i, image] of images.entries()) {
    const { size } = image
    const png = iconPng(image)
    const entry = 6 + 16 * i
    directory[entry] = directory[entry+1] = size
    directory.writeUInt16LE(1, entry+4)
    directory.writeUInt16LE(32, entry+6)
    directory.writeUInt32LE(png.length, entry+8)
    directory.writeUInt32LE(offset, entry+12)
    parts.push(png)
    offset += png.length
  }
  return Buffer.concat(parts)
}

export async function brand(output) {
  const [mark, track, wordmark, index] = await Promise.all([
    source('mark.svg','svg+xml'), source('splash.avif','avif'), source('logo.avif','avif'),
    readFile(new URL('index.html', pageRoot), 'utf8')
  ])
  await Promise.all([mkdir(output, { recursive: true }), init()])
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage({deviceScaleFactor: 1})
    const { width, height, icons } = await page.evaluate(async ({ html, mark, sizes }) => {
      const template = document.createElement('template')
      template.innerHTML = html
      const find = selector => template.content.querySelector(selector)
      const measure = name => Number(find('meta[property="og:image:' + name + '"]').content)
      const [touch, tall] = find('link[rel="apple-touch-icon"]').sizes.value.split('x').map(Number)
      if (tall !== touch) throw Error('Expected a square touch icon')
      const image = new Image()
      image.src = mark
      await image.decode()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const icons = [...sizes, touch].map((size, index) => {
        canvas.width = canvas.height = size
        const opaque = index === sizes.length
        if (opaque) {
          ctx.fillStyle = '#081935'
          ctx.fillRect(0, 0, size, size)
        }
        ctx.drawImage(image, 0, 0, size, size)
        return { size, opaque, rgba: ctx.getImageData(0, 0, size, size).data }
      })
      return { width: measure('width'), height: measure('height'), icons }
    }, { html: index, mark, sizes: [16, 32, 48] })
    await Promise.all([
      writeFile(join(output, 'apple-touch-icon.png'), iconPng(icons.pop())),
      writeFile(join(output, 'favicon.ico'), favicon(icons)),
      page.setViewportSize({ width, height }),
    ])
    await page.setContent('<!doctype html><style>body{margin:0}img{display:block;position:absolute}</style>' +
      '<img src="' + track + '" style="width:100%;height:100%;object-fit:cover;object-position:50% 10%">' +
      '<img src="' + wordmark + '" style="width:45%;left:4%;top:18%;filter:drop-shadow(0 .8vh 1vh #09235569)">')
    await page.evaluate(() => Promise.all([...document.images].map(i => i.decode())))
    await writeFile(join(output, 'social.jpg'), await page.screenshot({ type: 'jpeg', quality: 91 }))
  } finally {
    await browser.close()
  }
}
