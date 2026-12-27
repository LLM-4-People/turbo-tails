import assert from 'node:assert/strict'
import { cars, pilots } from '../public/track.js'
import { splitController } from '../public/dictionary.js'
import { checkSplitStep } from './page-session.js'
import { padTaps } from './pad-taps.js'

const ok = 0, back = 1, square = 2, triangle = 3, prev = 4, next = 5
const l2 = 6, r2 = 7, menu = 9, camera = 11, up = 12, down = 13, left = 14, right = 15

async function focus(page, action) {
  assert.deepEqual(
    await page.evaluate(() => {
      const b = document.activeElement
      const box = b.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return [b.dataset.go, b.matches('.pad:enabled'), hit?.closest('button') === b]
    }),
    [action, true, true],
    'Visible controller focus on ' + action
  )
}

// Hold both inputs across a second poll. A newly active player must
// release the button before it can advance the next step.
async function together(page, ps, xbox) {
  await page.evaluate(async ([ps, xbox]) => {
    const keys = [devices[0].buttons[ps], devices[2].buttons[xbox]]
    for (const pressed of [true, true, false]) {
      for (const key of keys) key.pressed = pressed
      await new Promise(requestAnimationFrame)
    }
  }, [ps, xbox])
}

async function splitSetup(p, wait, ps, xbox) {
  const check = (go) => focus(p, go)
  const name = p.locator('#name')
  const models = () => p.locator('.picker b').allTextContents()
  const mark = (key) => p.locator('#modal [data-key="' + key + '"]').first()
    .evaluate((el) => getComputedStyle(el, '::after').content)
  await ps('up', 'up', ok)
  await checkSplitStep(p, 0)
  await check('browse-skin')
  const original = await models()
  await xbox(right, next, triangle, square, menu)
  await check('browse-skin')
  assert.deepEqual(await models(), original)
  assert.equal(await mark('next'), '"R1"')
  for (const key of ['square', 'triangle', 'menu']) assert.ok(await mark(key))

  // Triggers cannot switch seats, including inside either gallery.
  await ps(r2, ok, r2)
  await check('pick-skin-0')
  assert.equal(await p.locator('#padHints [data-pad=seat] [data-key]').count(), 0)
  const last = (await p.locator('.model').count()) - 1
  await p.setViewportSize({ width: 320, height: 568 })
  await ps('left')
  await check('pick-skin-' + last)
  assert.equal(await p.locator('.model[aria-pressed=true]').getAttribute('data-index'), '0')
  await ps(right, down)
  const below = await p.evaluate(() => document.activeElement.dataset.index)
  assert.ok(Number(below) > 0)
  await ps(up, left, next)
  await check('pick-car-0')
  await xbox(right, prev, ok)
  await check('pick-car-0')
  await ps(right, prev)
  await check('pick-skin-' + last)
  await ps(next)
  await check('pick-car-1')
  await ps(back, square, ok, right, ok)
  await xbox(square, ok, menu)
  assert.equal(await p.locator('.name-preview b').innerText(), 'Ab')
  await ps(menu)
  await check('rename')
  assert.equal(await name.inputValue(), 'Ab')
  await ps(square, triangle, ok, back)
  assert.equal(await name.inputValue(), 'Ab')

  // Touch, keyboard and pad handoffs must act on the same name and category.
  await name.tap()
  await name.fill('Zoé')
  await ps(ok)
  await wait(p, 'rename')
  assert.equal(await p.locator('.name-preview b').innerText(), 'Zoé')
  await ps(back)
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.keyboard.press('PageDown')
  await check('browse-skin')
  await p.keyboard.press('PageUp')
  await check('browse-car')
  await ps(triangle)
  const first = await models()
  assert.ok(first.every((value, i) => value !== original[i]))
  assert.equal(await name.inputValue(), 'Zoé')

  await together(p, menu, menu)
  await checkSplitStep(p, 1)
  await check('browse-skin')
  await ps(back, triangle, square, menu)
  await checkSplitStep(p, 1)
  await xbox(l2, ok, l2)
  await check('pick-skin-1')
  assert.equal(await mark('next'), '"RB"')
  // The gallery also samples the right stick independently of menu actions.
  const spins = await p.locator('.display canvas.shaded').evaluate(async (canvas) => {
    devices[0].axes[2] = -1
    await new Promise(requestAnimationFrame)
    const other = Number.isFinite(canvas.spin)
    devices[2].axes[2] = 1
    await new Promise(requestAnimationFrame)
    devices[0].axes[2] = devices[2].axes[2] = 0
    return [other, Number.isFinite(canvas.spin)]
  })
  assert.deepEqual(spins, [false, true])
  await xbox(next, right)
  await check('pick-car-2')
  // The wrong pad is first in the browser's list and presses Back on
  // exactly the same frame as the owner's selection.
  await together(p, back, ok)
  await check('browse-car')
  assert.deepEqual(await models(), [pilots[1], cars[2]])
  await xbox(prev, ok, right, menu, square, right, ok)
  await ps(square, menu)
  assert.equal(await p.locator('.name-preview b').innerText(), 'B')
  await xbox(menu)
  assert.equal(await name.inputValue(), 'B')
  const second = [pilots[2], cars[2]]
  assert.deepEqual(await models(), second)

  await together(p, menu, menu)
  await checkSplitStep(p, 2)
  await check('browse-circuit')
  await xbox(right, triangle, menu)
  await check('browse-circuit')
  await ps(square, next, ok, prev)
  await check('pick-circuit-0')
  await ps(left)
  const random = (await p.locator('.model').count()) - 1
  await check('pick-circuit-' + random)
  // Randomizing a surprise slot must equip a real track without touching
  // either driver's previously confirmed kart.
  await ps(ok, triangle, ok)
  const circuit = Number(await p.locator('.model[aria-pressed=true]').getAttribute('data-index'))
  assert.ok(circuit >= 0 && circuit < random)
  // From either end of the two-row gallery the adjacent forecast is one
  // tap away without inspecting (and then equipping) another circuit.
  const forecast = await p.locator('.model[aria-pressed=true]').evaluate(b =>
    b.offsetTop === b.parentElement.firstElementChild.offsetTop ? 'up' : 'down')
  await ps(forecast, right, next)
  await xbox(back)
  await check('forecast-1')
  assert.equal(await p.locator('.lap-strip [aria-pressed=true]').getAttribute('data-go'), 'forecast-1')
  await ps(menu, down)
  await check('racers')
  const field = p.locator('.racers strong')
  const before = await field.innerText()
  await ps(right)
  assert.notEqual(await field.innerText(), before)
  await ps(down, ok)
  await xbox(ok, menu)
  await check('playlist-add')
  assert.equal(await p.locator('.stops li').count(), 1)
  await ps(ok, menu)
  await check('playlist')
  await ps(right, ok)
  await wait(p, 'race-rules')
  const row = p.locator('.carousel .browse.pad strong')
  const prior = await row.innerText()
  await xbox('right', menu)
  assert.equal(await row.innerText(), prior)
  await ps('right')
  assert.notEqual(await row.innerText(), prior)
  await p.locator('.carousel .step').first().click()
  const nextRow = await p.locator('.carousel .browse:enabled').nth(1).getAttribute('data-go')
  await ps(down)
  await check(nextRow)
  await ps(menu)
  await check('rules')
  await ps(down)
  await check('format')
  await ps(ok)
  await check('rules-format')
  const classic = await row.innerText()
  await ps('left')
  assert.notEqual(await row.innerText(), classic)
  await ps(back)
  await check('format')
  assert.equal(await p.locator('[data-go=format] strong').innerText(), classic)
  await ps(down, right)
  await check('pick-level-1')
  await ps(ok, right)
  await check('pick-laps-3')
  await xbox(right, menu)
  await check('pick-laps-3')
  await ps(menu)
  await wait(p, 'guide')
  await xbox(ok, menu, back)
  assert.equal(await p.evaluate(() => game().screen), 'guide')
  await ps(back)
  await check('pick-laps-3')
  await ps(ok, left, ok)
  await check('launch')

  // Back retraces the steps and preserves both drivers and their shared cup.
  await ps(back)
  await checkSplitStep(p, 1)
  assert.deepEqual(await models(), second)
  assert.equal(await name.inputValue(), 'B')
  await xbox(back)
  await checkSplitStep(p, 0)
  assert.deepEqual(await models(), first)
  assert.equal(await name.inputValue(), 'Zoé')
  await ps(back, back)
  await check('multi')
  await ps(menu)
  await wait(p, 'settings')
  await ps(back)
  await check('multi')

  await ps(ok, ok)
  // A brief delay can overlap the handoff without changing the pad count.
  // The reserved driver still needs their own prompts and controller.
  await p.evaluate(() => { devices[2].awaitingInput = true })
  await ps(menu)
  await p.evaluate(async () => {
    delete devices[2].awaitingInput
    await new Promise(requestAnimationFrame)
  })
  await checkSplitStep(p, 1)
  assert.ok((await p.locator('#pads').textContent()).endsWith(splitController[0].replace('{0}', 2)))
  assert.equal(await mark('next'), '"RB"')
  await xbox(menu)
  await ps(menu)
  await wait(p, 'guide')
  assert.equal(await p.locator('.itinerary li').count(), 2)
  await ps(menu)
  await wait(p, 'race')
  const grid = await p.evaluate(() => {
    const { local, world } = game()
    const drivers = local.map(i => {
      const { name, skin, car } = world.players[i]
      return [name, skin, car]
    })
    return { laps: world.laps, circuit: world.track.circuit, drivers }
  })
  assert.equal(grid.laps, 4)
  assert.equal(grid.circuit, circuit)
  assert.deepEqual(grid.drivers.map(([name, skin, car]) => [name, pilots[skin], cars[car]]),
    [['Zoé', ...first], ['B', ...second]])
  await ps(camera)
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [1, 0])
  await xbox(camera)
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [1, 1])
}

async function lobby(p, wait, press) {
  await press(down, ok, right, down, ok, menu)
  await wait(p, 'room')
  await focus(p, 'start')
  const tabs = await p.locator('.pitTab').evaluateAll((buttons) => buttons.map((b) => b.dataset.go))
  for (const tab of tabs.slice(1)) {
    await press(next)
    await focus(p, tab)
    if (tab === 'panel-vote') {
      await press(down)
      const vote = await p.locator('.ballot.pad').getAttribute('data-go')
      await press(ok)
      await p.locator('.ballot[aria-pressed=true]').waitFor()
      await focus(p, vote)
    }
  }
  await press(next)
  await focus(p, tabs[0])
  await press(back)
  await focus(p, 'host')
}

export async function navigationBrowser({ page, wait }) {
  const p = await page(true, true)
  const tap = padTaps(p)
  const ps = (...buttons) => tap(0, ...buttons)
  const xbox = (...buttons) => tap(2, ...buttons)
  try {
    await p.evaluate(() => devices.push(pad(0), null, { ...pad(2), id: 'Xbox Wireless Controller' }))
    await p.waitForFunction(() => game().controllers === 2)
    await lobby(p, wait, ps)
    await splitSetup(p, wait, ps, xbox)
    console.log('Controller shortcuts, gallery wrapping, player focus, rule changes and live lobby passed')
  } finally {
    await p.close()
  }
}
