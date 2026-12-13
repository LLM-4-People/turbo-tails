import assert from 'node:assert/strict'
import { padTaps } from './pad-taps.js'

const ok = 0, back = 1, square = 2, triangle = 3, prev = 4, next = 5
const first = 6, second = 7, menu = 9, up = 12, down = 13, left = 14, right = 15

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

async function splitSetup(p, wait, ps, xbox) {
  const check = (go) => focus(p, go)
  await ps('up', 'up', ok)
  await check('launch')
  const mark = (name) => p.locator('#modal [data-key="' + name + '"]').first()
    .evaluate((el) => getComputedStyle(el, '::after').content)
  assert.equal(await mark('next'), '"R1"')
  for (const key of ['square', 'triangle', 'menu']) assert.ok(await mark(key))
  await ps(next, ok)
  await check('pick-skin-0')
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
  await xbox(right, prev)
  assert.equal(await mark('next'), '"RB"')
  await check('pick-skin-' + last)
  await xbox(second, next, right, first)
  await check('pick-car-1')
  await xbox(second)
  await check('pick-car-2')
  await xbox(ok)
  await check('browse-car')
  assert.equal(await p.locator('.slots .on').getAttribute('data-go'), 'slot-1')
  await ps(first, ok)
  await check('pick-car-0')
  await ps(back, square, ok, right, ok, menu)
  await check('rename')
  assert.equal(await p.locator('#name').inputValue(), 'Ab')
  await ps(square, triangle, ok, back)
  assert.equal(await p.locator('#name').inputValue(), 'Ab')

  // Real touch, keyboard and pad handoffs must act on the same name and category.
  await p.locator('#name').tap()
  await p.locator('#name').fill('Zoé')
  await ps(ok)
  await wait(p, 'rename')
  assert.equal(await p.locator('.name-preview b').innerText(), 'Zoé')
  await ps(back)
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.keyboard.press('PageDown')
  await check('browse-skin')
  await p.keyboard.press('PageUp')
  await check('browse-circuit')
  await ps(ok, left)
  const random = (await p.locator('.model').count()) - 1
  await check('pick-circuit-' + random)
  await ps(right, up, right)
  await check('forecast-1')
  assert.equal(await p.locator('.lap-strip [aria-pressed=true]').getAttribute('data-go'), 'forecast-1')
  await ps(menu, down)
  await check('racers')
  const field = p.locator('.racers strong')
  const before = await field.innerText()
  await ps(right)
  assert.notEqual(await field.innerText(), before)
  await ps(down, ok, ok, menu)
  await check('playlist')
  if (await p.locator('[data-go=rules]').count()) {
    await ps(right, ok)
    await wait(p, 'race-rules')
    const row = p.locator('.carousel .browse.pad strong')
    const prior = await row.innerText()
    await ps('right')
    assert.notEqual(await row.innerText(), prior)
    await p.locator('.carousel .step').first().click()
    const nextRow = await p.locator('.carousel .browse:enabled').nth(1).getAttribute('data-go')
    await ps(down)
    await check(nextRow)
    await ps(menu)
    await check('rules')
  }
  await ps(down, right)
  await check('pick-level-1')
  await ps(ok, right)
  await check('pick-laps-3')
  await xbox(menu)
  await wait(p, 'guide')
  await xbox(back)
  await check('pick-laps-3')
  await xbox(ok, left, ok)
  await check('launch')
  const models = p.locator('.picker b')
  const prior = await models.allTextContents()
  await xbox(triangle)
  assert.ok((await models.allTextContents()).every((name, i) => name !== prior[i]))
  assert.equal(await p.locator('#name').inputValue(), 'Zoé')
  await check('launch')
  await xbox(back, back)
  await check('multi')
  await ps(menu)
  await wait(p, 'settings')
  await ps(back)
  await check('multi')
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
