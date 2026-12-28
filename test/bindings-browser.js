import assert from 'node:assert/strict'
import { advanceToRaceSetup } from './page-session.js'
import { padTaps } from './pad-taps.js'

// Exercise the real menu, capture listener and gamepad poller together.
// No direct writes to the settings object can mask a broken save or shortcut.
export async function bindingBrowser({ page, go, wait }) {
  const [p, mobile] = await Promise.all([page(false, true), page(true, true)])
  try {
    await Promise.all([desktopBindings(p, go, wait), touchBindings(mobile)])
    console.log('Keyboard and pad remapping, split conflicts, live diagnostics and touch controls passed')
  } finally {
    await Promise.allSettled([p.close(), mobile.close()])
  }
}

async function desktopBindings(p, go, wait) {
  const press = (code) => p.keyboard.press(code)
  const choose = (name) => go(p, 'bind-' + name)
  const profiles = () => p.evaluate(() => game().settings.bindings)
  const focus = () => p.evaluate(() => document.activeElement.dataset.go)
  const prompt = p.locator('.bind-prompt')
  const tap = padTaps(p)
  await go(p, 'settings')
  await go(p, 'bindings')
  await wait(p, 'bindings')
  const defaults = await profiles()

  await choose('capture-gas-0')
  await press('Tab')
  assert.ok(await p.locator('.bind-invalid').innerText())
  await press('Escape')
  assert.equal(await focus(), 'bind-capture-gas-0')
  assert.deepEqual(await profiles(), defaults)

  // Keyboard conflicts span both seats. Only confirmation can exchange
  // their keys, and neither driver may lose their sole binding.
  await press('Enter')
  await press('w')
  assert.match(await prompt.innerText(), /J2/)
  assert.equal(await focus(), 'bind-cancel')
  await press('Escape')
  assert.deepEqual(await profiles(), defaults)
  await press('Enter')
  await press('w')
  await press('ArrowRight')
  await press('Enter')
  assert.equal(await focus(), 'bind-capture-gas-0')
  assert.deepEqual((await profiles()).map((seat) => seat.keys.gas), [['KeyW', null], ['ArrowUp', 'KeyZ']])
  await choose('capture-gas-1')
  await press('s')
  assert.equal(await p.locator('[data-go=bind-apply]').count(), 0)
  await press('Escape')
  await choose('capture-gas-1')
  await press('x')
  assert.equal((await profiles())[0].keys.gas[1], 'KeyX')
  await choose('clear-gas')
  await choose('apply')
  assert.equal((await profiles())[0].keys.gas[1], null)
  await choose('reset')
  assert.match(await prompt.innerText(), /J2/)
  await choose('cancel')
  assert.equal((await profiles())[0].keys.gas[0], 'KeyW')
  await choose('reset')
  await choose('apply')
  assert.deepEqual(await profiles(), defaults)

  await choose('seat-1')
  await choose('capture-camera-0')
  await press('h')
  await press('PageDown')
  await p.evaluate(() => devices.push(pad(0), null, { ...pad(2), id: 'Xbox Wireless Controller' }))
  await p.waitForFunction(() => game().controllers === 2)
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'RT')
  await choose('capture-gas-0')
  await tap(0, 3)
  assert.ok(await prompt.isVisible())
  await tap(2, 3)
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'Y')
  assert.deepEqual((await profiles()).map((seat) => seat.buttons.gas), [[7, 0], [3, 0]])

  // Opening capture with A cannot also bind it. Short B can be assigned,
  // while a shoulder, a trigger and the D-pad remain valid race buttons.
  await tap(2, 'down', 0)
  assert.ok(await prompt.isVisible())
  assert.ok(await p.locator('.bind-prompt [role=status]:focus').isVisible())
  await tap(2, 1)
  assert.equal((await profiles())[1].buttons.brake[0], 1)
  await tap(2, 0, 5)
  assert.ok(await prompt.isVisible())
  await tap(2, 1)
  assert.equal(await focus(), 'bind-capture-brake-0')
  assert.equal((await profiles())[1].buttons.brake[0], 1)
  await tap(2, 0)
  await p.evaluate(() => { devices[2].buttons[1].pressed = true })
  await p.waitForFunction(() => !document.querySelector('.bind-prompt'))
  await p.evaluate(async () => {
    devices[2].buttons[1].pressed = false
    await new Promise(requestAnimationFrame)
  })
  assert.equal((await profiles())[1].buttons.brake[0], 1)
  await tap(2, 0, 6)
  assert.equal((await profiles())[1].buttons.brake[0], 6)
  await tap(2, 5)
  assert.equal(await focus(), 'bind-axis')
  await tap(2, 0, 'down', 0, 'down', 'right')
  const changed = await profiles()
  assert.equal(changed[1].axis, 2)
  assert.equal(changed[1].invert, true)
  assert.ok(changed[1].sensitivity > defaults[1].sensitivity)
  assert.deepEqual(changed[0], defaults[0])
  await tap(2, 4, 6)
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'R2')
  await tap(2, 7)
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'Y')
  await tap(2, 6)
  await choose('capture-gas-0')
  await p.evaluate(() => { devices[0] = null })
  await p.waitForFunction(() => game().controllers === 1)
  assert.equal(await prompt.isVisible(), false)
  assert.deepEqual(await profiles(), changed)

  await p.reload()
  await p.waitForFunction(() => !!window.game)
  assert.deepEqual(await profiles(), changed)
  await p.evaluate(() => devices.push(pad(0), null, { ...pad(2), id: 'Xbox' }))
  await p.waitForFunction(() => game().controllers === 2)
  await go(p, 'test')
  assert.deepEqual(await p.locator('.pad-actions > div:first-child b').allTextContents(), ['R2 / Croix', 'Y / A'])
  await p.evaluate(() => {
    devices[2].buttons[3].pressed = true
    devices[2].axes[2] = 1
  })
  await p.waitForFunction(() => document.querySelector('.padcheck:nth-child(2) [data-action=gas].active'))
  assert.deepEqual(await p.locator('.pad-steering b').allTextContents(), ['0 %', '← 100 %'])
  await p.evaluate(() => {
    devices[2].buttons[3].pressed = false
    devices[2].axes[2] = 0
  })
  await tap(2, 1)
  await wait(p, 'home')
  await go(p, 'multi')
  await go(p, 'split')
  await advanceToRaceSetup(p, go)
  await go(p, 'launch')
  await wait(p, 'guide')
  const guide = await p.innerText('.commands')
  assert.match(guide, /J2 · Y/)
  const camera = p.locator('.commands tr').filter({ hasText: 'Caméra' })
  assert.equal(await camera.locator('td:last-child').innerText(), 'H')
  const orbit = p.locator('.commands tr').filter({ hasText: 'Vue libre' })
  assert.match(await orbit.innerText(), /J1 · Stick droit.*J2 · Stick gauche/)
  assert.equal(await orbit.locator('td:last-child').innerText(), 'T R G Y')
}

async function touchBindings(mobile) {
  const touch = (go) => mobile.locator('[data-go="' + go + '"]:visible').first().tap()
  await touch('settings')
  await touch('bindings')
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]]) {
    await mobile.setViewportSize({ width, height })
    for (const tab of ['keys', 'buttons', 'steering']) {
      await touch('bind-tab-' + tab)
      const fits = await mobile.evaluate(() => {
        const host = document.querySelector('#modal')
        const done = host.querySelector('footer [data-go=back]')
        const { x, y, width, height } = done.getBoundingClientRect()
        return host.scrollWidth === host.clientWidth &&
          document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button') === done
      })
      assert.ok(fits, tab + ' at ' + width)
    }
  }
  await touch('bind-tab-buttons')
  await touch('bind-capture-gas-0')
  await touch('bind-pick-3')
  await touch('bind-tab-keys')
  await touch('bind-capture-camera-0')
  await touch('bind-list')
  await mobile.locator('.bind-letters button').filter({ hasText: /^K$/ }).tap()
  await touch('bind-apply')
  const [saved] = await mobile.evaluate(() => game().settings.bindings)
  assert.equal(saved.buttons.gas[0], 3)
  assert.equal(saved.keys.camera[0], 'KeyK')
  assert.equal(saved.keys.lookDown[0], 'KeyC')
  await touch('bind-tab-steering')
  await mobile.evaluate(() => devices.push(pad(0)))
  await mobile.waitForFunction(() => game().controllers === 1)
  const zone = mobile.locator('#bind-deadzone')
  await zone.tap()
  const value = Number(await zone.inputValue())
  await padTaps(mobile)(0, 'left')
  assert.ok(Number(await zone.inputValue()) < value)
}
