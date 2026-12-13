// The selector, gallery fallback and room roster share four badges per
// sheet. Render their turntable models offline so opening a picker never
// has to build twelve meshes or wait for a graphics context.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { kartSpecs } from '../public/roster.js'
import { designs } from '../public/bodywork.js'

const sheets = ['garage.avif', 'fleet.avif', 'rally.avif']

// Keep the low noses in view from a longer lens. The taller custom
// chassis need a wider angle to show the vanes behind their cockpits.
export function kartBadge(id) {
  if (designs[id]) return {
    camera: [-0.694, -0.904, 9.6, 0.427],
    light: [-0.49, 0.76, -0.47],
    zoom: id === 11 ? 3.54 : 3.83,
  }
  return {
    camera: [-0.506, -0.742, 15, 0.461],
    light: [0.44, 0.57, -0.76],
    zoom: id === 2 ? 6.57 : id === 4 || id === 6 ? 6.25 : 6.85,
  }
}

async function snapshots() {
  const shots = kartSpecs.map((_, id) => kartBadge(id))
  if (shots.length !== sheets.length * 4) throw Error('Expected four karts per badge sheet')
  const { browserSession } = await import('./browser-session.js')
  const { browser, url: origin, close } = await browserSession()
  try {
    const page = await browser.newPage()
    await page.route(origin + '/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
    await page.goto(origin)
    return await page.evaluate(async shots => {
      const { garageModel } = await import('/garage.js')
      const { studioFrame } = await import('/joints.js')
      const { studioProgram, players } = await import('/driver3d.js')
      const { link } = await import('/programs.js')
      const cell = 600
      const sheet = document.createElement('canvas')
      sheet.width = sheet.height = cell
      const ctx = sheet.getContext('2d')
      const tile = document.createElement('canvas')
      tile.width = tile.height = cell
      const gl = tile.getContext('webgl2', { alpha: true, antialias: true })
      const [program] = await link(gl, [studioProgram])
      const draw = players(gl, program)
      const neutral = [0.988, 0.976, 1]
      gl.enable(gl.DEPTH_TEST)
      ctx.imageSmoothingQuality = 'high'
      const images = []
      const w = cell / 2
      for (const [id, { camera, light, zoom }] of shots.entries()) {
        const bones = new Float32Array(studioFrame(...camera))
        const actor = { asset: garageModel(id), bones, alpha: 1 }
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        draw([actor], 0, [zoom, zoom, 0, 0], light, null, 0, 0, 0, neutral, neutral)
        const slot = id % 4
        ctx.drawImage(tile, (slot % 2) * w, (slot >> 1) * w, w, w)
        if (slot === 3) {
          images.push(sheet.toDataURL().split(',')[1])
          ctx.clearRect(0, 0, cell, cell)
        }
      }
      return images
    }, shots)
  } finally {
    await close()
  }
}

export async function rally(output) {
  const images = await snapshots()
  // Keep colour at full resolution so the fine trim stays sharp. Spend
  // the extra encoding time here to make the downloaded sheets smaller.
  for (const [index, name] of sheets.entries()) execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', 'pipe:0', '-filter_complex',
    '[0:v]split=2[pixels][mask];[pixels]format=yuv444p[rgb];[mask]alphaextract[alpha]',
    '-map', '[rgb]', '-map', '[alpha]', '-c:v', 'libaom-av1', '-cpu-used', '0',
    '-still-picture', '1', '-crf:v:0', '36', '-crf:v:1', '23', '-threads', '2', join(output, name),
  ], { input: Buffer.from(images[index], 'base64') })
}
