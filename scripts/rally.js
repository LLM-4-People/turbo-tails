// Chromium and ffmpeg with libaom-av1 are only needed to rebuild the sheet.
// Bake the selector and grid badges from the actual inspected models.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { browserSession } from './browser-session.js'

export async function rally(output) {
  const { browser, url: origin, close } = await browserSession()
  try {
    const page = await browser.newPage()
    await page.route(origin + '/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
    await page.goto(origin)
    const png = await page.evaluate(async () => {
      const { garageModel } = await import('/garage.js')
      const { designs } = await import('/bodywork.js')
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
      const bones = new Float32Array(studioFrame(-0.694, -0.904, 9.6, 0.427))
      gl.enable(gl.DEPTH_TEST)
      ctx.imageSmoothingQuality = 'high'
      const ids = Object.keys(designs).map(Number)
      if (ids.length !== 4) throw Error('Expected four designs for one badge sheet')
      for (const [index, id] of ids.entries()) {
        const zoom = id === 11 ? 3.54 : 3.83
        const actor = { asset: garageModel(id), bones, alpha: 1 }
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        draw([actor], 0, [zoom, zoom, 0, 0], [-0.49, 0.76, -0.47], null, 0, 0, 0, neutral, neutral)
        const w = cell / 2
        ctx.drawImage(tile, (index % 2) * w, (index >> 1) * w, w, w)
      }
      return sheet.toDataURL().split(',')[1]
    })
    // Keep colour at full resolution so the fine trim stays sharp. Spend
    // the extra encoding time here to make the downloaded sheet smaller.
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', 'pipe:0', '-filter_complex',
      '[0:v]split=2[pixels][mask];[pixels]format=yuv444p[rgb];[mask]alphaextract[alpha]',
      '-map', '[rgb]', '-map', '[alpha]', '-c:v', 'libaom-av1', '-cpu-used', '0',
      '-still-picture', '1', '-crf:v:0', '36', '-crf:v:1', '23', '-threads', '2', join(output, 'rally.avif'),
    ], { input: Buffer.from(png, 'base64') })
  } finally {
    await close()
  }
}
