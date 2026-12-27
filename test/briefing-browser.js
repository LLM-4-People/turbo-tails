import assert from 'node:assert/strict'
import { courseHint } from '../public/briefing.js'
import { hz } from '../public/track.js'
import { padTaps } from './pad-taps.js'

// Exercise the same renderer used online, with controls switched between
// cuts of one race. Simulated seats share the opening until the grid.
export async function briefingBrowser({ page, go, wait }) {
  const p = await page(false, true)
  try {
    await go(p, 'quick')
    await p.waitForSelector('.stage:not(.warming)')
    await go(p, 'launch')
    await wait(p, 'guide')
    assert.equal(await p.textContent('.race-line .course-hint'), courseHint(0))
    await p.evaluate(() => devices.push(pad(0)))
    await p.waitForFunction(() => game().controllers === 1)
    const issues = await p.evaluate(async () => {
      const { graphics, settings, controls } = game()
      const { createGame } = await import('/game.js')
      const { circuits, hz, flyoverTicks } = await import('/track.js')
      const { raceBriefing } = await import('/briefing.js')
      const { touchKeys } = await import('/controls.js')
      const { weatherTapToSkip, weatherAccelerateToSkip } = await import('/dictionary.js')
      const { tr } = await import('/i18n.js')
      // A surprise pick with a dive. The title must follow the draw
      // even though the race settings still carry the surprise index.
      const w = createGame(1972, { circuit: -1, power: 2, laps: 3 }, [{}, {}], true)
      await graphics.loadScene(w.track.circuit)
      const canvas = document.querySelector('#race')
      const c = canvas.getContext('2d')
      const { width, height } = canvas
      const issues = []
      try {
        for (const [x, y, f, split, touch, online] of [
          [320, 480, 0.2, false, true, false],
          [428, 360, 0.51, false, false, true],
          [844, 390, 0.61, true, false, false],
          [390, 844, 0.78, true, false, false],
        ]) {
          canvas.width = x
          canvas.height = y
          w.tick = -3 * hz - Math.round(flyoverTicks * (1 - f))
          const key = action => split ? undefined : touch ? touchKeys[action] : controls.raceLabel(0, action, devices[0])
          const lines = raceBriefing(w, key('drift'), key('brake'))
          const skip = touch ? tr(weatherTapToSkip, touchKeys.gas) : tr(weatherAccelerateToSkip)
          const expected = [...lines, circuits[w.track.circuit].toUpperCase()]
          const seen = []
          c.fillText = function (text, u, v, limit) {
            seen.push(text)
            if (lines.includes(text)) {
              const matrix = this.getTransform()
              const at = matrix.transformPoint({ x: u, y: v })
              const end = at.x + matrix.a * Math.min(this.measureText(text).width, limit)
              if (!(at.x > 0 && end <= x && at.y > 0 && at.y < y / 2)) issues.push([x, text, at.x, at.y, end])
            }
            return CanvasRenderingContext2D.prototype.fillText.apply(this, arguments)
          }
          graphics.render(w, split ? [0, 1] : [0], settings, touch, online, null, devices)
          for (const text of expected) if (!seen.includes(text)) issues.push([x, text])
          if (seen.includes(skip) === online) issues.push([x, skip])
        }
      } finally {
        delete c.fillText
        canvas.width = width
        canvas.height = height
      }
      return issues
    })
    assert.deepEqual(issues, [])
    const tap = padTaps(p)
    await tap(0, 0)
    await wait(p, 'race')
    await p.evaluate(() => { devices[0].buttons[7].value = 1 })
    await p.waitForFunction(start => game().world.tick >= start, -3 * hz)
    assert.ok(await p.evaluate(() => game().world.tick < 0))
    console.log('Course briefing, touch and pad cues, shared grid and controller start passed')
  } finally {
    await p.close()
  }
}
