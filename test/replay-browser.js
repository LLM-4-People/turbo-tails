import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { padTaps } from './pad-taps.js'
import { motionLength } from '../public/replay.js'

export async function replayBrowser(context, webgl = false) {
  const main = mainReplay(context, webgl)
  const cup = webgl ? null : cupReplay(context.page, context.go, context.wait)
  await Promise.all(cup ? [main, cup] : [main])
}

async function mainReplay({ page, go, wait }, webgl = false) {
  const p = await page(true, !webgl)
  const pad = padTaps(p)
  const timeline = p.locator('#director input')
  const time = () => timeline.evaluate(el => el.valueAsNumber)
  const race = () => p.evaluate(() => game().world.players)
  const painted = () => p.locator('#race').evaluate(canvas => {
    const { width, height } = canvas
    if (!width || !height) return false
    const { data } = canvas.getContext('2d').getImageData(0,0,width,height)
    for (let i=3; i<data.length; i+=4) if (!data[i]) return false
    return true
  })
  let saves = 0
  p.on('download', () => saves++)
  try {
    if (!webgl) {
      // Start and pause in one task, before either setup or race can draw.
      const tick = await p.evaluate(async () => {
        await game().graphics.loadScene(0)
        for (const key of ['quick','launch','race','pause'])
          document.querySelector('[data-go="' + key + '"]').click()
        return game().world.tick
      })
      await wait(p,'pause')
      await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      assert(await painted(), 'The first race frame must be visible under pause')
      assert.equal(await p.evaluate(() => game().world.tick),tick)
      await go(p,'quit')
      await wait(p,'home')
    }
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
    if (webgl) {
      // Loss while the editor holds a frame used to leave only the overlay
      // until the driver sought again. Do not interact before checking it.
      const held = await time()
      await p.evaluate(() => {
        document.querySelector('#world').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
      })
      await p.waitForFunction(() => !document.querySelector('#world'))
      assert(await painted())
      assert.equal(await time(), held)
    }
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

async function cupReplay(page, go, wait) {
  const p = await page(false, true)
  const tap = padTaps(p)
  const selection = () => p.evaluate(() => [
    document.querySelector('.cupTab[aria-pressed=true]').dataset.go,
    document.querySelector('.standing:not(.backfield)').offsetWidth > 0,
  ])
  try {
    await go(p, 'language')
    await go(p, 'language-es')
    await wait(p, 'home')
    // Repeat the course so the next race must still get a fresh page.
    for (const action of ['multi', 'split', 'launch', 'launch', 'racers-next', 'playlist',
      'playlist-prev', 'playlist-add', 'playlist-save', 'launch', 'race']) await go(p, action)
    await wait(p, 'race')
    await p.evaluate(() => {
      devices.push(pad(0))
      game().settings.autoReplay = false
    })
    for (let round = 0; round < 2; round++) {
      await wait(p, 'race')
      const stage = await p.evaluate(() => {
        const w = game().world
        w.tick = 1500
        // Both local seats finish on the second page.
        for (const r of w.players) Object.assign(r, r.bot
          ? { d: w.end, finish: 1450 + r.id }
          : { d: w.end - 36, v: 45, x: r.id ? 0.5 : -0.5 })
        return [w.cupRound, w.track.circuit]
      })
      assert.deepEqual(stage, [round, 0])
      await wait(p, 'results')
      assert.deepEqual(await selection(), ['score-0', false])
      if (round) break
      await go(p, 'score-1')
      await go(p, 'ranks')
      const before = await selection()
      assert.deepEqual(before, ['score-1', true])
      await go(p, 'replay-1')
      await wait(p, 'replay')
      await tap(0, 1)
      await wait(p, 'results')
      assert.deepEqual(await selection(), before)
      assert.equal(await p.evaluate(() => document.activeElement.dataset.go), 'replay-1')
      await cupHeadings(p)
      await go(p, 'next')
    }
  } finally {
    await p.close()
  }
}

// Spanish headings used to paint over each other and the page switch.
// Measure the actual text, which can extend beyond a grid cell's box.
async function cupHeadings(p) {
  const viewport = p.viewportSize()
  for (const [width, height] of [[320, 568], [414, 320], [480, 300], [568, 320], [880, 310]]) {
    await p.setViewportSize({ width, height })
    const clear = await p.locator('.raceColumns').evaluate(header => {
      const labels = [...header.querySelectorAll(':scope > span')].map(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect()
      })
      if (labels.length !== 2 || labels.some(rect => !rect.width) || labels[0].right >= labels[1].left) return false
      return [...header.querySelectorAll('button')].every(button => {
        const r = button.getBoundingClientRect()
        return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
          labels.every(label => r.right < label.left || r.bottom <= label.top)
      })
    })
    assert.ok(clear, 'Accessible cup controls and separate headings at ' + width + '×' + height)
    const visible = await p.locator('.podium > b').evaluate(card =>
      ['i', 'small'].every(selector => {
        const text = card.querySelector(selector)
        return text.clientWidth > 0 && text.scrollWidth <= text.clientWidth + 1
      }))
    assert.ok(visible, 'Podium winner and margin fit at ' + width + '×' + height)
  }
  await p.setViewportSize(viewport)
}
