import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { padTaps } from './pad-taps.js'
import { motionLength } from '../public/replay.js'

export async function replayBrowser({ page, go, wait }, webgl = false) {
  const p = await page(true, !webgl)
  const pad = padTaps(p)
  const timeline = p.locator('#director input')
  const time = () => timeline.evaluate(el => el.valueAsNumber)
  const race = () => p.evaluate(() => game().world.players)
  let saves = 0
  p.on('download', () => saves++)
  try {
    await go(p, 'quick')
    await go(p, 'launch')
    await go(p, 'race')
    await wait(p, 'race')
    // Place a slower opponent one lane over. The actual game loop must
    // capture the pass, play its clean automatic shot and preserve the grid.
    await p.evaluate(() => {
      const w = game().world
      w.tick = 1500
      Object.assign(w.players[0], { d: w.end - 45, v: 44, x: -0.4 })
      Object.assign(w.players[1], { d: w.end - 26, v: 5, x: 0.4, stun: 90 })
      devices.push(pad(0))
    })
    // A software GPU can spend the entire short automatic replay waiting
    // for the first frame. Assert its clean layout and skip in the same task.
    await p.waitForFunction(() => {
      if (game().screen !== 'replay') return false
      if (document.querySelector('#director')) throw Error('Unexpected controls over automatic replay')
      document.querySelector('#skip').click()
      return true
    }, null, { timeout: 25000 })
    await wait(p, 'results')
    const before = await race()
    await go(p, 'replay-0')
    await timeline.waitFor()
    await pad(0, 13)
    const pass = await time()
    assert.ok(pass > 0 && pass < motionLength)
    await pad(0, 13)
    assert.equal(await time(), motionLength)
    await pad(0, 14)
    assert.ok(Math.abs((await time()) - motionLength + 0.08) < 0.001)
    await p.keyboard.press('ArrowRight')
    assert.equal(await time(), motionLength)
    await pad(0, 12)
    assert.equal(await time(), motionLength)
    await timeline.tap({ position: { x: 25, y: 16 } })
    assert.ok(await time() < pass)
    await p.locator('[data-go=clip-pass]').tap()
    assert.equal(await time(), pass)
    await pad(0, 0)
    await p.waitForFunction(t => document.querySelector('#director input').valueAsNumber > t, pass)
    await p.locator('[data-go=clip-line]').tap()
    await p.locator('[data-go=clip-up]').tap()
    assert.equal(await time(), motionLength)
    assert.equal(saves, 0)
    const save = p.waitForEvent('download', { timeout: 15000 })
    if (webgl) {
      // A real pad supplies no DOM user activation. Let all synthetic
      // gestures expire before pressing Square on a normal polling frame.
      await p.evaluate(() => {
        function press() {
          if (navigator.userActivation.isActive) return requestAnimationFrame(press)
          const square = devices[0].buttons[2]
          square.pressed = true
          requestAnimationFrame(() => { square.pressed = false })
        }
        press()
      })
    } else {
      await p.locator('[data-go=clip-photo]').focus()
      await p.keyboard.press('Enter')
    }
    const file = await save
    assert.equal(file.suggestedFilename(), 'Turbo-Tails.jpg')
    const encoded = await readFile(await file.path(), 'base64')
    const image = await p.evaluate(async data => {
      const jpeg = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      const photo = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }))
      const race = document.querySelector('#race')
      const c = document.createElement('canvas').getContext('2d')
      c.drawImage(photo, 0, 0, 100, 100)
      const scene = c.getImageData(0, 12, 100, 60).data
      const colors = new Set(new Uint32Array(scene.buffer)).size
      return [photo.width === race.width, photo.height === race.height, colors > 100, !!document.querySelector('#world:not([hidden])')]
    }, encoded)
    assert.deepEqual(image, [true, true, true, webgl])
    assert.equal(saves, 1)
    // Unavailable encoders should leave the director usable, including
    // clients where the canvas API reports an error through a null blob.
    await p.evaluate(() => {
      document.querySelector('#notice').hidden = true
      HTMLCanvasElement.prototype.toBlob = cb => cb(null)
    })
    await p.locator('[data-go=clip-photo]').tap()
    await p.locator('#notice:not([hidden])').waitFor()
    assert.equal(saves, 1)
    await p.keyboard.press('Enter')
    await p.waitForFunction(t => document.querySelector('#director input').valueAsNumber < t, motionLength)
    await pad(0, 1)
    await wait(p, 'results')
    assert.equal(await timeline.count(), 0)
    assert.deepEqual(await race(), before)
    await go(p, 'replay-0')
    await p.keyboard.press('Escape')
    await wait(p, 'results')
    assert.equal(await timeline.count(), 0)
    console.log('Automatic replay, manual director, clean photo download and unchanged race results passed')
  } finally {
    await p.close()
  }
}
