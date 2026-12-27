import assert from 'node:assert/strict'
import { cameraNames } from '../public/camera.js'
import { resultOut } from '../public/dictionary.js'
import { tr } from '../public/i18n.js'
import { pressTouchControl } from './page-session.js'

// Intercept only motion subscriptions. The game keeps its own animation
// clock, input polling, calibration, permission UI and race simulation.
function simulateMotion() {
  const listeners = new Set()
  const sensor = window.testMotion = {
    allowed: false, prompts: [], angle: 0, gravity: { x: 0, y: 9.8, z: 0 },
    get count() { return listeners.size },
  }
  Object.defineProperty(screen.orientation, 'angle', { get: () => sensor.angle })
  let inGesture = false
  window.addEventListener('click', e => {
    inGesture = e.isTrusted && !!e.target.closest?.('[data-go=tilt]')
  }, true)
  window.addEventListener('click', () => { inGesture = false })
  window.DeviceMotionEvent = class extends Event {
    static async requestPermission() {
      const activated = inGesture && navigator.userActivation.isActive
      sensor.prompts.push(activated)
      return activated && sensor.allowed ? 'granted' : 'denied'
    }
  }
  // Physical sensors tick independently of painting and page frame rate.
  let samples
  function sample() {
    const event = new DeviceMotionEvent('devicemotion')
    event.accelerationIncludingGravity = sensor.gravity
    for (const receive of listeners) receive.call(window, event)
  }
  const add = window.addEventListener, remove = window.removeEventListener
  window.addEventListener = function (type, listener, options) {
    if (type !== 'devicemotion') return add.call(this, type, listener, options)
    if (!listeners.size) samples = setInterval(sample, 16)
    listeners.add(listener)
  }
  window.removeEventListener = function (type, listener, options) {
    if (type !== 'devicemotion') return remove.call(this, type, listener, options)
    listeners.delete(listener)
    if (!listeners.size) clearInterval(samples)
  }
}

async function safeTouchAreas(p) {
  const initial = p.viewportSize()
  const test = values => p.evaluate(values => {
    const root = document.documentElement.style
    for (const [i, side] of ['top', 'right', 'bottom', 'left'].entries()) {
      const name = '--inset-' + side
      if (values) root.setProperty(name, values[i] + 'px')
      else root.removeProperty(name)
    }
    if (!values) return
    const [top, right, bottom, left] = values
    const targets = []
    for (const button of document.querySelectorAll('#tools button, #touch button')) {
      const b = button.getBoundingClientRect()
      if (!b.width) continue
      const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
      if (b.left >= left && b.top >= top && b.right <= innerWidth - right && b.bottom <= innerHeight - bottom &&
          hit?.closest('button') === button) targets.push(button.dataset.go || button.dataset.action)
      else throw Error('Unreachable control ' + (button.dataset.go || button.dataset.action))
    }
    return targets
  }, values)
  for (const [width, height, insets] of [
    [390, 844, [59, 0, 34, 0]], [844, 390, [0, 59, 21, 59]], [320, 568, [24, 0, 15, 0]],
  ]) {
    await p.setViewportSize({ width, height })
    const targets = await test(insets)
    for (const name of ['camera', 'pause', 'gas', 'left', 'right', 'brake', 'drift'])
      assert.ok(targets.includes(name), 'missing ' + name + ' at ' + width + '×' + height)
  }
  await test()
  await p.setViewportSize(initial)
}

export async function tiltBrowser({ page, go, wait }) {
  const p = await page(true, true)
  const wheel = p.locator('#touch [data-go=tilt]')
  const auto = p.locator('#touch [data-action=gas][data-auto]')
  const subscriptions = async count => assert.equal(await p.evaluate(() => testMotion.count), count)
  const rolling = () => p.waitForFunction(() => game().world.players[0].v > 5)
  const steer = direction => p.waitForFunction(sign => {
    const value = game().world.players[0].steer
    return sign ? sign * value > 0.65 : Math.abs(value) < 0.05
  }, direction)
  const pose = (x, y, angle = 0) => p.evaluate(({ x, y, angle }) => {
    testMotion.angle = angle
    testMotion.gravity = { x, y, z: 0 }
  }, { x, y, angle })
  async function hold(key, check) {
    await pressTouchControl(p, key)
    try { await check() } finally { await p.mouse.up() }
  }
  async function launch(allowed) {
    await p.reload()
    await p.waitForFunction(() => !!window.game)
    await p.evaluate(value => { testMotion.allowed = value }, allowed)
    await p.locator('[data-go=quick]:visible').tap()
    if (allowed) {
      await go(p, 'format')
      await go(p, 'rules-format-next')
      await go(p, 'rules-save')
    }
    await go(p, 'launch')
    await wait(p, 'guide')
    const enable = p.locator('.commands [data-go=tilt]')
    await enable.waitFor()
    assert.deepEqual(await p.evaluate(() => testMotion.prompts), [])
    if (allowed) {
      await enable.tap()
      await enable.waitFor({ state: 'hidden' })
    }
    await subscriptions(0)
    await go(p, 'race')
    await wait(p, 'race')
    await auto.waitFor()
    if (!allowed) await wheel.tap()
    await wheel.waitFor({ state: allowed ? 'visible' : 'hidden' })
    assert.deepEqual(await p.evaluate(() => testMotion.prompts), [true])
    await subscriptions(Number(allowed))
    // Skip only the flyover and countdown. Keep bots away from the pedals
    // and steering checks so a collision cannot move a stationary kart.
    await p.evaluate(() => {
      const world = game().world
      for (const rival of world.players) if (rival.bot) rival.d += 100
      if (world.contest) world.contest.next = world.track.limit
      world.tick = 0
    })
    await rolling()
  }
  async function toggle(enabled) {
    await go(p, 'pause')
    await wait(p, 'pause')
    await subscriptions(0)
    const tick = await p.evaluate(() => game().world.tick)
    await go(p, 'settings')
    await go(p, 'tab-controls')
    for (const option of ['touchGas', 'touchTilt']) await p.locator('[data-go=set-' + option + ']').tap()
    await go(p, 'back')
    await wait(p, 'pause')
    assert.equal(await p.evaluate(() => game().world.tick), tick)
    assert.deepEqual(await p.evaluate(() => [game().settings.touchGas, game().settings.touchTilt]), [enabled, enabled])
    if (!enabled) await p.evaluate(() => { game().world.players[0].v = 0 })
    await go(p, 'resume')
    await wait(p, 'race')
    await p.waitForFunction(start => game().world.tick >= start + 10, tick)
    await subscriptions(Number(enabled))
    assert.equal(await auto.isVisible(), enabled)
    await wheel.waitFor({ state: enabled ? 'visible' : 'hidden' })
  }
  try {
    await p.addInitScript(simulateMotion)
    await launch(false)
    await hold('left', () => steer(-1))
    await steer(0)
    await raceTools(p)
    await wait(p, 'pause')
    await go(p, 'quit')
    await wait(p, 'home')
    await subscriptions(0)

    await launch(true)
    await hold('brake', () => p.waitForFunction(() => {
      const kart = game().world.players[0]
      return kart.brake > 0.8 && kart.v < 0.1
    }))
    await rolling()
    await pose(-5, 8)
    await steer(1)
    await wheel.tap()
    await steer(0)
    await pose(0, 9.8)
    await steer(-1)
    await pose(9.8, 0, 90)
    await steer(0)
    await wheel.waitFor()
    await pose(8, 5, 90)
    await steer(1)

    await toggle(false)
    assert.ok(await p.evaluate(() => game().world.players[0].v < 1))
    await hold('gas', rolling)
    await toggle(true)
    await steer(0)
    await pose(8, -5, 90)
    await steer(-1)
    assert.deepEqual(await p.evaluate(() => testMotion.prompts), [true])

    // Use real trusted touch and keyboard events on the same device.
    await p.keyboard.down('ArrowLeft')
    await auto.waitFor({ state: 'hidden' })
    await p.locator('#tools [data-go=camera]').tap()
    await p.keyboard.up('ArrowLeft')
    await steer(0)
    assert.equal(await auto.isVisible(), false)
    await subscriptions(0)
    await p.locator('#touch [data-action=right]').tap()
    await auto.waitFor()
    await wheel.waitFor()
    await subscriptions(1)
    await safeTouchAreas(p)

    // Trigger the first cut now, after completing all motion checks.
    const camera = await p.evaluate(() => {
      const { world, settings } = game()
      world.players[0].d = 0
      world.contest.next = world.tick + 1
      return settings.cameras[0]
    })
    await p.waitForFunction(() => game().world.contest.out[0] > 0)
    await p.locator('#touch').waitFor({ state: 'hidden' })
    await subscriptions(0)
    await p.locator('#tools [data-go=camera]').tap()
    assert.notEqual(await p.evaluate(() => game().settings.cameras[0]), camera)
    // A real opponent crossing decides the result even though the
    // eliminated seat is still stationary and has no finish replay.
    await p.evaluate(() => {
      const { world } = game()
      const bot = world.players.find(p => p.bot && !p.finish)
      Object.assign(bot, { d: world.end - 0.01, x: 0, v: 30, route: 0, rescue: 0 })
    })
    await wait(p, 'results')
    assert.equal(await p.textContent('.standing.mine output'), tr(resultOut))
    assert.equal(await p.locator('.replayBtn').count(), 0)
    await go(p, 'again')
    await wait(p, 'guide')
    await go(p, 'race')
    await wait(p, 'race')
    await auto.waitFor()
    await wheel.waitFor()
    await subscriptions(1)
    await p.evaluate(() => {
      const world = game().world
      world.tick = 0
      for (const rival of world.players) if (rival.bot) rival.d += 100
    })
    await rolling()
    // A controller arriving while a finger is still down takes over
    // without the newly hidden steering button fighting its stick.
    await hold('left', async () => {
      await steer(-1)
      await p.evaluate(() => { devices[0] = pad(0) })
      await p.locator('#touch').waitFor({ state: 'hidden' })
      assert.equal(await p.locator('#touch .down').count(), 0)
      await p.evaluate(() => { devices[0].axes[0] = 1 })
      await steer(1)
    })
    assert.equal(await p.locator('#tools [data-go=camera]').isVisible(), false)
    await subscriptions(0)
    await p.evaluate(() => { devices[0] = null })
    await wait(p, 'pause')
    await p.evaluate(() => { game().world.players[0].v = 0 })
    await p.keyboard.press('Escape')
    await wait(p, 'race')
    await wheel.waitFor()
    assert.equal(await auto.isVisible(), false)
    assert.equal(await p.evaluate(() => game().world.players[0].v), 0)
    // Also resume directly from the disconnect pause, before the next
    // simulation step can observe that the previous seat has gone.
    await p.keyboard.press('ArrowLeft')
    assert.equal(await p.evaluate(() => game().controls.touchDriving), false)
    await p.evaluate(() => { devices[0] = pad(0) })
    await p.locator('#touch').waitFor({ state: 'hidden' })
    await p.evaluate(() => { devices[0] = null })
    await wait(p, 'pause')
    await p.locator('[data-go=resume]').tap()
    await auto.waitFor()
    await rolling()
    await p.evaluate(() => game().dispose())
    await subscriptions(0)
    assert.equal(await p.locator('#touch').isVisible(), false)
    console.log('Mobile auto-gas, braking, tilt permission, rotation, centering, spectating and restart passed')
  } finally {
    await p.close()
  }
}

// Playwright tap() only supplies a primary pointer. Keep a driving finger
// down while the browser creates a second, independent contact on a tool.
async function raceTools(p) {
  const client = await p.context().newCDPSession(p)
  const send = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
  const center = async (locator, id) => {
    const box = await locator.boundingBox()
    return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const camera = p.locator('#tools [data-go=camera]')
  const view = () => p.evaluate(() => game().settings.cameras[0])
  const next = before => (before + 1) % cameraNames.length
  try {
    const left = await center(p.locator('#touch [data-action=left]'), 1)
    const lens = await center(camera, 2)
    const begin = async (target = lens) => {
      await send('touchStart', left)
      await send('touchStart', left, target)
    }
    const initial = await view()
    await begin()
    await send('touchMove', left, { ...lens, y: lens.y + 65 })
    await send('touchMove', left, lens)
    await send('touchEnd')
    await begin()
    await send('touchCancel')
    await begin()
    await p.evaluate(() => window.dispatchEvent(new Event('blur')))
    await send('touchEnd')
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    assert.equal(await view(), initial)
    await begin()
    await send('touchEnd')
    assert.equal(await view(), next(initial))
    // Other engines may send a compatibility click after pointerup.
    await camera.dispatchEvent('click', { detail: 1 })
    assert.equal(await view(), next(initial))
    await camera.tap()
    assert.equal(await view(), next(next(initial)))
    await begin(await center(p.locator('#tools [data-go=pause]'), 2))
    await send('touchEnd')
    assert.equal(await p.locator('#touch .down').count(), 0)
  } finally {
    await client.detach()
  }
}
