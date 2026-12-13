// Reproduce the gallery with npm run gallery. Both views use the race
// renderer, a fresh grid, and the same fixed-step controls as a solo game.
import { mkdir, writeFile } from 'node:fs/promises'
import { browserSession } from './browser-session.js'
import { observeSession } from '../test/page-session.js'
import { gallery, scenes } from './gallery-scenes.js'

async function capture({ circuit, seed, skin, car, racers, tick }) {
  const { createGame, idle, step } = await import('/game.js')
  const { createAssist } = await import('/assists.js')
  const { circuits } = await import('/track.js')
  const { definitions } = await import('/visual-options.js')
  const { graphics, studio, settings } = game()
  const world = createGame(seed, { circuit, racers, power: 2, level: 2 }, [{ skin, car }], true)
  const player = world.players[0]
  const steer = createAssist()
  const aids = { autoGas: true, steeringAssist: 2 }
  while (!world.done && world.tick < tick) {
    const input = { ...idle }
    steer(world, player, input, aids, undefined, true)
    step(world, [input])
  }
  if (world.tick !== tick || player.rescue || player.finish || world.players.length !== racers)
    throw Error('Missed gallery frame')

  // A live flyover would warm the high-detail kart meshes incrementally.
  // Wait for the same worker so a slow CPU cannot change the level of detail.
  await Promise.all([graphics.loadScene(circuit), document.fonts.ready])
  const deadline = performance.now() + 30000
  for (const p of world.players) {
    const detail = p === player ? 2 : 1
    studio.raceShell(p.car, detail)
    while (!studio.cast.requestShell(p.car, detail)) {
      if (performance.now() > deadline) throw Error('Kart worker did not finish')
      await new Promise(requestAnimationFrame)
    }
  }

  const overlay = document.querySelector('#race')
  overlay.width = innerWidth
  overlay.height = innerHeight
  const frame = document.createElement('canvas')
  frame.width = overlay.width
  frame.height = overlay.height
  const ctx = frame.getContext('2d', { alpha: false })
  const definition = definitions.findIndex(mode => !mode.floor)
  graphics.render(world, [player.id], { ...settings, definition, nameplates: 0, hudScale: 90 }, false)
  // Copy both layers in the same task, before WebGL presents its back buffer.
  const scene = document.querySelector('#world')
  if (scene?.width !== frame.width || scene.height !== frame.height || scene.hidden)
    throw Error('Expected a native-resolution WebGL scene')
  ctx.drawImage(scene, 0, 0)
  ctx.drawImage(overlay, 0, 0)
  const data = frame.toDataURL('image/webp', 0.94)
  if (!data.startsWith('data:image/webp;base64,')) throw Error('WebP encoding unavailable')
  return { course: circuits[circuit], bytes: data.split(',')[1] }
}

const output = new URL('../' + gallery, import.meta.url)
const { browser, url, close } = await browserSession({ headless: true, args: ['--use-angle=swiftshader'] })
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1920, height: 1080 } })
  await observeSession(page)
  await page.goto(url)
  await page.waitForFunction(() => !!window.game)
  await mkdir(output, { recursive: true })
  for (const scene of scenes) {
    const { course, bytes } = await page.evaluate(capture, scene)
    const image = Buffer.from(bytes, 'base64')
    await writeFile(new URL(scene.file, output), image)
    console.log(scene.file, course, 'tick', scene.tick, image.length, 'bytes')
  }
} finally {
  await close()
}
