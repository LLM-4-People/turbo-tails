import assert from 'node:assert/strict'
import { padTaps } from './pad-taps.js'
import { cars, circuits, pilots } from '../public/track.js'
import { circuitNames, courseFacts, mapClass } from '../public/playlist.js'

// Exercise real UI events and the actual render loop, including a course
// sprite sheet that arrives after the player has moved to a later choice.
export async function selectionBrowser({ page, go, wait }) {
  const p = await page(true, true)
  const second = Promise.withResolvers()
  try {
    await p.route('**/art/wilds.avif', async (route) => {
      await second.promise
      await route.continue()
    })
    await go(p, 'quick')
    await p.waitForSelector('.stage:not(.warming)')
    assert.match(
      await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--faces-c')),
      /^url\(/
    )
    assert.ok(
      await p.evaluate(() => {
        const stage = document.querySelector('.stage')
        const chart = document.querySelector('.course-chart')
        const car = document.querySelector('.car .miniature')
        const name = document.querySelector('#name')
        const press = (key) => document.querySelector('[data-go="' + key + '"]').click()
        press('cycle-skin-next')
        press('pick-level-2')
        if (!chart.isConnected || !car.isConnected) return false
        press('pick-laps-4')
        press('pick-power-2')
        for (let i = 0; i < 3; i++) press('cycle-circuit-next')
        return stage.isConnected && name.isConnected && !chart.isConnected
      })
    )
    await p.locator('.priming').waitFor()
    await go(p, 'cycle-circuit-next')
    second.resolve()
    await p.locator('.priming').waitFor({ state: 'hidden' })
    for (const [key, names] of [['skin', pilots], ['car', cars]]) {
      await go(p, 'browse-' + key)
      assert.deepEqual(await p.locator('.model b').allTextContents(), names)
      // The same sheet positions supply race order, room seats and the podium.
      const tiles = await p.locator('.model .miniature').evaluateAll(
        (badges, key) => badges.map((badge) => {
          const style = getComputedStyle(badge)
          const sheet = style.getPropertyValue(key === 'skin' ? '--crew' : '--fleet') ||
            style.getPropertyValue('--faces-a')
          return sheet + ' ' + style.getPropertyValue('--corner')
        }),
        key
      )
      assert.ok(tiles.every((tile) => tile.trim().startsWith('url(')), key + ' sheets ready')
      assert.equal(new Set(tiles).size, names.length, key + ' badge positions')
      await p.locator('.display canvas.shaded').waitFor()
      const box = await p.locator('.display .miniature').boundingBox()
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await p.mouse.down()
      await p.keyboard.press('ArrowRight')
      await p.mouse.up()
      await wait(p, 'browse')
      const last = await p.evaluate(() => document.querySelector('.display canvas').spin)
      await p.keyboard.press('d')
      await p.waitForFunction((previous) => {
        const angle = document.querySelector('.display canvas').spin
        return Number.isFinite(angle) && angle !== previous
      }, last)
      const retained = await p.evaluate(async () => {
        const canvas = document.querySelector('.display canvas')
        const model = document.querySelector('.display .miniature')
        const angle = canvas.spin
        const { offsetLeft: x, offsetTop: y } = model
        for (const button of document.querySelectorAll('.model')) {
          button.focus({ preventScroll: true })
          if (
            !canvas.isConnected ||
            !canvas.classList.contains('shaded') ||
            !button.matches('.inspect') ||
            button.querySelector('b').textContent !== document.querySelector('.legend b').textContent ||
            model.offsetLeft !== x ||
            model.offsetTop !== y
          )
            return false
        }
        await new Promise(requestAnimationFrame)
        return canvas.spin === angle
      })
      assert.ok(retained, key + ' kept its pose and position')
      const marker = key === 'skin' ? 'driver' : 'kart'
      await p.locator(`.display [data-${marker}="${names.length - 1}"].shaded`).waitFor()
      // The landscape thumbnail lies immediately above a different setup
      // button when the gallery closes. Its touch must be consumed once.
      await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
      await wait(p, 'setup')
    }
    await go(p, 'browse-circuit')
    assert.deepEqual(await p.locator('.model b').allTextContents(), circuitNames)
    assert.deepEqual(await p.locator('.model .miniature').evaluateAll(cards =>
      cards.map(card => [...card.classList].find(name => name.startsWith('map')))),
      circuitNames.map((_, index) => mapClass(index)))
    assert.equal(mapClass(-1), 'map-random')
    await go(p, 'forecast-4')
    const { peak, previews } = await p.evaluate(() => {
      const cards = document.querySelectorAll('.model')
      const previews = []
      let peak = 0
      for (const card of [...cards, ...cards, cards[4]]) {
        card.focus()
        peak = Math.max(peak, document.querySelector('.gallery-view').childElementCount)
        if (previews.length < cards.length) previews.push(document.querySelector('.legend').textContent)
      }
      return { peak, previews }
    })
    assert.ok(peak <= 2)
    for (const id of circuits.keys()) {
      const facts = courseFacts(id, 5)
      for (const text of [circuits[id], facts.distances, facts.grade, facts.turns])
        assert.ok(previews[id].includes(text), text)
    }
    assert.doesNotMatch(previews.at(-1), /km|Difficulté|undefined/)
    await p.waitForSelector('.gallery-view .map4:only-child')
    assert.equal(await p.locator('[data-go="forecast-4"]').getAttribute('aria-pressed'), 'true')
    // The longest lap has multiple splits and passages. Its legend and
    // extra row of choices must leave every button reachable on rotation.
    const lastCourse = 'pick-circuit-' + (circuits.length - 1)
    await p.locator(`[data-go="${lastCourse}"]`).focus()
    const landscape = p.viewportSize()
    for (const viewport of [landscape, { width: 568, height: 320 }, { width: 320, height: 568 }]) {
      if (viewport !== landscape) await p.setViewportSize(viewport)
      const hidden = await p.locator('.exhibit button').evaluateAll(buttons => buttons
        .filter(button => {
          const { x, y, width, height } = button.getBoundingClientRect()
          const target = document.elementFromPoint(x + width / 2, y + height / 2)
          return target?.closest('button') !== button ||
            (button.matches('.model') && (width < 32 || height < 30))
        })
        .map(button => button.dataset.go))
      assert.deepEqual(hidden, [], 'Reachable course and forecast buttons at ' + viewport.width)
    }
    await go(p, lastCourse)
    await wait(p, 'setup')
    await p.setViewportSize(landscape)
    await p.reload()
    await p.waitForFunction(() => !!window.game)
    await go(p, 'quick')
    await wait(p, 'setup')
    assert.deepEqual(await p.locator('.lane-name b').allTextContents(), [
      pilots.at(-1), cars.at(-1), circuits.at(-1),
    ])
    await go(p, 'cycle-circuit-next')
    assert.equal(await p.locator('.circuit .lane-name b').textContent(), circuitNames.at(-1))
    assert.equal(await p.locator('.laps p').textContent(), 'Distance surprise')
    await go(p, 'cycle-circuit-next')
    assert.equal(await p.locator('.circuit .lane-name b').textContent(), circuits[0])
    // Verify the widest name label and a full custom name across rotation.
    for (const lang of ['fr', 'es', 'en']) {
      if (lang !== 'fr') {
        await go(p, 'back')
        await go(p, 'language')
        await go(p, 'language-' + lang)
        await go(p, 'quick')
      }
      await p.waitForSelector('.stage:not(.warming)')
      const name = p.locator('#name')
      await name.fill('WideMatchX12')
      await go(p, 'pick-level-0')
      for (const [width, height] of [[836, 830], [1024, 768], [428, 360], [480, 320], [320, 480]]) {
        await p.setViewportSize({ width, height })
        const result = await p.evaluate(async () => {
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
          const rect = key => document.querySelector(key).getBoundingClientRect()
          const input = document.querySelector('#name')
          const stage = document.querySelector('.stage')
          const { left, top, width, height } = stage.targets
          const x = left + width / 2, y = top + height / 2
          return {
            lang: document.documentElement.lang,
            name: input.value,
            truncation: getComputedStyle(input).textOverflow,
            clear: rect('.identity span').right <= rect('#name').left + parseFloat(getComputedStyle(input).paddingLeft),
            hint: innerWidth >= 540 || innerHeight > innerWidth || rect('.level p').bottom <= rect('.racers').top,
            tap: document.elementFromPoint(x, y)?.closest('.stage') === stage,
          }
        })
        assert.deepEqual(result, { lang, name: 'WideMatchX12', truncation: 'ellipsis', clear: true, hint: true, tap: true }, lang + ' at ' + width)
      }
      // Confirmar and Espacio must fit side by side on a short phone.
      if (lang === 'es') {
        await p.evaluate(() => devices.push(pad(0)))
        await p.waitForFunction(() => game().controllers === 1)
        const tap = padTaps(p)
        await tap(0, 2)
        await wait(p, 'rename')
        await p.addStyleTag({ content: '.name-keys button { font-size: 20px !important }' })
        for (const width of [414, 432]) {
          await p.setViewportSize({ width, height: 320 })
          const clipped = await p.locator('.name-keys button').evaluateAll(buttons => buttons.slice(-4)
            .filter(button => {
              const box = button.getBoundingClientRect()
              const label = button.lastElementChild.getBoundingClientRect()
              return label.left < box.left || label.right > box.right ||
                !button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
            }).map(button => button.dataset.go))
          assert.deepEqual(clipped, [], 'Name editor at ' + width)
        }
        await tap(0, 1)
        await wait(p, 'setup')
        await p.evaluate(() => devices.splice(0))
      }
    }
    // Model a browser minimum font without touching the renderer or
    // launch flags. The list may scroll but both ends must be usable.
    await p.addStyleTag({ content: '.lane-title, .quirk, .choice { font-size: 20px !important }' })
    for (const [width, height] of [[320, 568], [480, 320]]) {
      await p.setViewportSize({ width, height })
      await p.locator('.reflow .setup').waitFor()
      for (const key of ['browse-skin', 'pick-power-2']) {
        const option = p.locator('[data-go="' + key + '"]')
        await option.scrollIntoViewIfNeeded()
        assert.ok(await option.evaluate(el => {
          const hit = b => {
            const { x, y, width, height } = b.getBoundingClientRect()
            return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button') === b
          }
          return hit(el) && hit(document.querySelector('[data-go=launch]'))
        }), key + ' and launch at ' + width)
      }
    }
    console.log(
      'Persistent setup, cold scenery switch, 3D orbit and five-lap forecast continuity passed'
    )
  } finally {
    second.resolve()
    await p.close()
  }
}
