import { driftAction, menuVaultTip } from '../public/dictionary.js'
import { tr } from '../public/i18n.js'
import { profileKey } from '../public/profile-storage.js'
import assert from 'node:assert/strict'
import { cameraNames } from '../public/camera.js'
import { cupLimit } from '../public/cup.js'
import { device, input } from './sony-fixture.js'
import { advanceToRaceSetup, checkSplitStep } from './page-session.js'
import { padTaps } from './pad-taps.js'
import { navigationBrowser } from './navigation-browser.js'

const vaultTip = page => page.locator('#modal .reserve').filter({ hasText: tr(menuVaultTip, tr(driftAction)) })

export async function padBrowser(context) {
  const { page, go, wait } = context
  await padMain(context)
  await Promise.all([cameraViews(page, go, wait), navigationBrowser({ page, wait })])
  console.log(
    'Controller navigation, mixed pads, haptics, reconnect and independent cameras passed'
  )
}

async function padMain({ page, go, wait }) {
  const p = await page(false, true)
  const homeTest = p.locator('#home [data-go="test"]')
  assert.equal(await homeTest.isVisible(), false)
  await p.evaluate(() => {
    window.effects = []
    window.plug = (index, xbox = false) => {
      const device = pad(index)
      devices[index] = device
      device.id = xbox
        ? 'Xbox Wireless Controller (XInput STANDARD GAMEPAD)'
        : 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'
      device.vibrationActuator = {
        type: 'dual-rumble',
        effects: xbox ? ['dual-rumble'] : [],
        async playEffect(kind, { duration, strongMagnitude, weakMagnitude }) {
          if (duration) {
            effects.push([index, kind, duration, strongMagnitude, weakMagnitude])
            if (device.reject) throw new DOMException('Blocked', device.reject)
          }
          return 'complete'
        },
      }
      return device
    }
    // Browsers can first expose the controller with Cross still held.
    plug(0).buttons[0].pressed = true
  })
  const taps = padTaps(p)
  const release = () =>
    p.evaluate(async () => {
      devices[0].buttons[0].pressed = false
      await new Promise(requestAnimationFrame)
    })
  const ps = (...buttons) => taps(0, ...buttons)
  const xbox = (...buttons) => taps(2, ...buttons)
  const ok = 0,
    back = 1,
    north = 3,
    previous = 4,
    options = 9,
    stick = 10,
    camera = 11,
    up = 12,
    down = 13,
    left = 14,
    right = 15
  const expectFocus = async (action) => {
    assert.deepEqual(
      await p.evaluate(() => {
        const b = document.activeElement
        return [b.dataset.go, b.classList.contains('pad'), !!b.offsetWidth && !b.disabled]
      }),
      [action, true, true]
    )
  }
  const state = () =>
    p.evaluate(() => {
      const { pads, device } = document.body.dataset
      return [game().screen, pads, device]
    })
  const pulses = () => p.evaluate(() => effects.map(([i]) => i))
  const cameras = () => p.evaluate(() => game().settings.cameras)
  const status = (name) =>
    p.waitForFunction((name) => document.querySelector('.padcheck').dataset.rumble === name, name)

  await p.waitForFunction(() => game().controllers === 1)
  await release()
  assert.deepEqual(await state(), ['home', '1', 'ps'])
  assert.ok(await homeTest.isVisible())
  const helpIcon = p.locator('#home .help .icon use')
  assert.ok(await helpIcon.isVisible())
  assert.notEqual(
    await helpIcon.getAttribute('href'),
    await homeTest.locator('use').getAttribute('href')
  )
  await expectFocus('quick')
  await ps(up)
  await expectFocus('test')
  await ps(right)
  await expectFocus('language')
  await ps(ok)
  await wait(p, 'language')
  await expectFocus('language-auto')
  await ps(down, down, ok)
  await wait(p, 'home')
  assert.equal(await p.locator('html').getAttribute('lang'), 'en')
  await expectFocus('language')
  await ps(ok, up, up, ok)
  await wait(p, 'home')
  assert.equal(await p.locator('html').getAttribute('lang'), 'fr')
  await ps(left)
  await expectFocus('test')
  await ps(ok)
  await wait(p, 'test')
  await expectFocus('rumble-0')
  assert.deepEqual(await pulses(), [])
  await p.evaluate(() => {
    devices[0].reject = 'NotAllowedError'
  })
  await ps(stick)
  await status('blocked')
  assert.deepEqual(await pulses(), [0])
  assert.equal(await p.locator('[data-go="rumble-0"]').isDisabled(), false)
  await p.evaluate(() => {
    devices[0].reject = null
  })
  await ps(stick)
  await status('accepted')
  assert.deepEqual(await pulses(), [0, 0])

  // Slot 2 may be gamepad index 2, with an empty index between the pads.
  await p.evaluate(() => {
    plug(2, true)
  })
  await p.waitForFunction(() => game().controllers === 2)
  await xbox(stick)
  assert.deepEqual(await state(), ['test', '2', 'xbox'])
  assert.deepEqual(await pulses(), [0, 0, 2])
  assert.ok(
    await p.evaluate(() =>
      effects.every(
        ([, type, ms, low, high]) =>
          type === 'dual-rumble' && ms > 0 && low > 0 && low <= 1 && high > 0 && high <= 1
      )
    )
  )
  const sticks = () =>
    p.evaluate(() =>
      [10, 11].map((i) =>
        document
          .querySelector('.padcheck')
          .querySelector('[data-key="' + i + '"]')
          .getAttribute('transform')
      )
    )
  const centered = await sticks()
  await p.evaluate(() => {
    devices[0].axes = [0.92, -0.83, -0.72, 0.88]
    devices[0].buttons[6].value = 0.34
    devices[2].buttons[7].value = 0.67
  })
  await p.waitForFunction(
    () =>
      document
        .querySelectorAll('.padcheck')[1]
        .querySelector('[data-trigger="7"]')
        .style.getPropertyValue('--pressure') === '67%'
  )
  const tilted = await sticks()
  assert.ok(tilted.every((t, i) => t && t !== centered[i]))
  assert.deepEqual(await p.locator('.padcheck .active').allTextContents(), ['Frein', 'Gaz'])
  // Options and both sticks are readouts while testing. They must leave
  // the controls active and keep the selected button in place.
  await ps(options)
  await ps(camera)
  assert.deepEqual(await cameras(), [0, 0])
  await expectFocus('rumble-0')
  await p.evaluate(() => {
    devices[0].axes.fill(0)
    devices[0].buttons[6].value = 0
    devices[2].buttons[7].value = 0
  })
  await ps(down, right, ok)
  await wait(p, 'pair')
  await expectFocus('test')
  await ps(up, left)
  await expectFocus('pair-system-2')
  assert.equal(await p.locator('[data-go=pair-system-2]').getAttribute('aria-pressed'), 'true')
  await ps(back)
  await expectFocus('pair')
  await ps(back)
  await wait(p, 'home')

  // The longer two-controller label must leave room for every action and its icon.
  const viewport = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  for (const [width, height] of [[320, 568], [536, 320], [568, 320]]) {
    await p.setViewportSize({ width, height })
    assert.equal(await p.locator('.home-actions :is(use, kbd):visible').count(), 3)
    const test = await homeTest.boundingBox()
    const sound = await p.locator('#tools [data-go=sound]').boundingBox()
    assert.ok(test.x + test.width <= width)
    assert.ok(test.x + test.width <= sound.x || sound.y + sound.height <= test.y)
  }
  await p.setViewportSize(viewport)

  // Enter via pairing, then return directly to the menu using only a pad.
  await go(p, 'help')
  assert.equal(await vaultTip(p).count(), 1)
  await go(p, 'pair')
  assert.equal(await p.locator('[data-go="test"]:visible').count(), 1)
  await ps(ok)
  await wait(p, 'test')
  await expectFocus('rumble-0')
  await ps(down, left)
  await expectFocus('padHome')
  await ps(ok)
  await wait(p, 'home')
  await go(p, 'test')
  await p.keyboard.press('Escape')
  await wait(p, 'home')

  // A disconnect cannot move the remaining Xbox controller into the empty
  // PlayStation seat, nor can a held reconnect confirm the current button.
  await p.evaluate(() => {
    devices[0] = null
  })
  await p.waitForFunction(() => game().controllers === 1)
  await xbox(stick)
  await wait(p, 'test')
  await expectFocus('rumble-1')
  await xbox(stick)
  assert.deepEqual(await pulses(), [0, 0, 2, 2])
  await xbox(back)
  await wait(p, 'home')
  await p.evaluate(() => {
    plug(0).buttons[0].pressed = true
  })
  await p.waitForFunction(() => game().controllers === 2)
  await release()
  await wait(p, 'home')

  // Opening the tester on a pad without rumble must leave the teammate's
  // motor alone. Switching input method must preserve the mouse click.
  await p.evaluate(() => {
    delete devices[0].vibrationActuator
  })
  await ps(stick)
  await wait(p, 'test')
  assert.ok(await p.locator('[data-go="rumble-0"]').isDisabled())
  assert.ok(await p.locator('#modal button.pad:focus:not([data-go="rumble-1"])').isVisible())
  await p.locator('#modal header [data-go=back]').click()
  await wait(p, 'home')
  assert.deepEqual(await pulses(), [0, 0, 2, 2])

  // Exercise the primary menu without clicks or keyboard shortcuts.
  await p.reload()
  await p.waitForFunction(() => !!window.game)
  await p.evaluate(() => devices.push(pad(0)))
  await p.waitForFunction(() => game().controllers === 1)
  await ps(down)
  await expectFocus('multi')
  await ps(ok)
  await expectFocus('split')
  await ps(right, down, down, ok)
  await expectFocus('key-A')
  await ps(ok, down, right, ok)
  assert.equal(await p.locator('#code').inputValue(), 'AK')
  await ps(back)
  await expectFocus('keypad')
  await ps(up, left)
  await expectFocus('split')
  await ps(ok)
  await wait(p, 'setup')
  await checkSplitStep(p, 0)
  // With one pad the keyboard and pointer can take the second player's turn.
  await ps(options)
  await checkSplitStep(p, 1)
  const secondDriver = p.locator('.skin .lane-name b')
  const driver = await secondDriver.innerText()
  await ps(right, north, options, back)
  await checkSplitStep(p, 1)
  assert.equal(await secondDriver.innerText(), driver)
  await p.keyboard.press('ArrowRight')
  assert.notEqual(await secondDriver.innerText(), driver)
  await go(p, 'launch')
  await checkSplitStep(p, 2)
  await ps(back)
  await checkSplitStep(p, 1)
  await go(p, 'back')
  await checkSplitStep(p, 0)
  await ps(back, back)
  await wait(p, 'home')
  await ps(up)
  await expectFocus('quick')
  await ps(ok, down, down)
  await expectFocus('browse-car')
  await ps(right, ok)
  await expectFocus('pick-car-1')
  await ps(right)
  await expectFocus('pick-car-2')
  await ps(back)
  await expectFocus('browse-car')
  // Inspecting a later lap must preserve the active course and return
  // to that lap if the same preview is opened again.
  await ps(down, ok, up, right, ok)
  await expectFocus('forecast-1')
  await ps(down)
  await expectFocus('pick-circuit-0')
  await ps(up)
  await expectFocus('forecast-1')
  await ps(back, up)
  await expectFocus('browse-car')
  // Cancelling the on-screen keyboard must leave the driver unchanged.
  await ps(left, up, up)
  await expectFocus('rename')
  const name = p.locator('#name')
  const original = await name.inputValue()
  await ps(ok, ok, right, ok)
  assert.equal(await p.innerText('.name-preview b'), 'Ab')
  await ps(back)
  assert.equal(await name.inputValue(), original)
  await expectFocus('rename')
  await ps(ok, ok, left, down, down, down, down)
  await expectFocus('rename-save')
  await ps(ok)
  assert.equal(await name.inputValue(), 'A')
  await ps(up)
  await expectFocus('launch')
  await ps(ok)
  await wait(p, 'guide')
  await ps(back, back)
  await wait(p, 'home')
  await p.evaluate(() => {
    devices[0] = null
  })
  await p.waitForFunction(() => game().controllers === 0)
  assert.ok(await homeTest.isVisible())
  await go(p, 'test')
  await p.waitForSelector('.pad-wait:visible')
  assert.match(await p.locator('.pad-issues').textContent(), /manette non détectée/)
  assert.equal(await p.locator('.pad-source:visible').count(), 0)
  await p.keyboard.press('Escape')
  await wait(p, 'home')
  await p.keyboard.press('Enter')
  await wait(p, 'setup')
  await p.keyboard.press('Escape')
  await wait(p, 'home')
  await p.evaluate(() => {
    devices[0] = pad(0)
    devices[2] = { ...pad(2), id: 'Xbox' }
  })
  await p.waitForFunction(() => game().controllers === 2)
  await go(p, 'quick')
  await go(p, 'launch')
  await xbox(ok)
  await wait(p, 'race')
  await ps(camera)
  await p.keyboard.press('v')
  assert.deepEqual(await cameras(), [0, 0])
  await xbox(camera)
  assert.deepEqual(await cameras(), [1, 0])
  await xbox(options, camera)
  await wait(p, 'pause')
  assert.deepEqual(await cameras(), [1, 0])
  // In solo the second physical pad still drives J1. A teammate helping
  // with a menu must not take over the race or the button capture.
  await xbox(down, down, ok, previous, previous)
  await expectFocus('camera-0')
  await xbox(down, down, down, right, down, right)
  const view = await p.evaluate(() => game().settings.view.map(v => [v.orbitSpeed, v.invertLook]))
  assert.deepEqual(view, [[105, true], [100, false]])
  await xbox(previous, previous, ok)
  await expectFocus('bind-capture-left-0')
  assert.equal(await p.getAttribute('[data-go=bind-seat-0]', 'aria-pressed'), 'true')
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'RT')
  await ps(down, down, ok, north)
  assert.ok(await p.locator('.bind-prompt').isVisible())
  await xbox(north)
  assert.equal(await p.innerText('[data-go=bind-capture-gas-0]'), 'Y')
  assert.deepEqual(await p.evaluate(() => game().settings.bindings.map(b => b.buttons.gas[0])), [3, 7])
  await ps(back, back)
  await expectFocus('resume')
  await ps(ok)
  await wait(p, 'race')
  await xbox(options)
  await wait(p, 'pause')
  await go(p, 'settings')
  await go(p, 'camera-1')
  assert.equal(await p.innerText('[data-go=camera-1]'), cameraNames[1])
  await p.reload()
  await p.waitForFunction(() => !!window.game)
  assert.deepEqual(await cameras(), [1, 1])
  await bluetooth(p, go, wait)
  await p.close()
}

async function cameraViews(page, go, wait) {
  const p = await page(true, true)
  const touch = p.locator('#tools [data-go=camera]')
  await go(p, 'quick')
  await go(p, 'playlist')
  await p.evaluate((limit) => {
    for (let i = 1; i < limit; i++) document.querySelector('[data-go=playlist-add]').click()
  }, cupLimit)
  await go(p, 'playlist-save')
  await go(p, 'launch')
  assert.equal(await p.locator('.itinerary li').count(), cupLimit)
  for (const [width, height] of [[568, 320], [667, 375], [844, 390], [320, 568]]) {
    await p.setViewportSize({ width, height })
    const accessible = await p.evaluate(() => {
      const modal = document.querySelector('#modal')
      const button = modal.querySelector('[data-go=race]')
      return [0, modal.scrollHeight].every((offset) => {
        modal.scrollTop = offset
        const { x, y, width, height } = button.getBoundingClientRect()
        return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button') === button
      })
    })
    assert.ok(accessible, 'Start remains available throughout the guide at ' + width)
    const readable = await vaultTip(p).evaluate(tip => {
      tip.scrollIntoView({ block: 'center', behavior: 'instant' })
      const { x, y, width, height } = tip.getBoundingClientRect()
      return tip.scrollWidth <= tip.clientWidth + 1 &&
        [y + 2, y + height - 2].every(at => tip.contains(document.elementFromPoint(x + width / 2, at)))
    })
    assert.ok(readable, 'Crest Vault controls stay clear of pinned buttons at ' + width)
  }
  await go(p, 'race')
  await wait(p, 'race')
  await touch.tap()
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [1, 0])
  // The tap leaves the pressed-state scale on the button for a frame. Measure
  // the resting HUD layout once that transient transform has cleared.
  await p.waitForFunction(() => {
    const camera = document.querySelector('#tools [data-go=camera]')
    return !camera.matches(':active') && getComputedStyle(camera).transform === 'none'
  })
  const box = await touch.boundingBox()
  const pause = await p.locator('[data-go=pause]').boundingBox()
  assert.ok(box.width >= 44 && box.x + box.width < pause.x)
  await go(p, 'pause')
  await go(p, 'quit')
  await go(p, 'multi')
  await go(p, 'split')
  await advanceToRaceSetup(p, go)
  await go(p, 'launch')
  assert.match(await p.innerText('.commands'), /Caméra\s+R3\s+C\s+V/)
  await go(p, 'race')
  await wait(p, 'race')
  assert.equal(await touch.isVisible(), false)
  await p.keyboard.press('v')
  await p.keyboard.press('c')
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [2, 1])
  // The same two drivers continue into the next round. A podium is a
  // shared menu but cannot give J1 to J2's quicker reconnect.
  await p.evaluate(() => {
    devices[0] = pad(0)
    devices[2] = { ...pad(2), id: 'Xbox' }
  })
  await p.waitForFunction(() => game().controllers === 2)
  await p.evaluate(() => {
    const { settings, world } = game()
    settings.autoReplay = false
    world.tick = 1500
    for (const driver of world.players.slice(0, 2))
      Object.assign(driver, { d: world.end - 0.1, v: 40 })
  })
  await wait(p, 'results')
  await p.evaluate(() => { devices.length = 0 })
  await p.waitForFunction(() => !game().controllers)
  await p.evaluate(() => { devices[3] = { ...pad(3), id: 'Xbox' } })
  await p.waitForFunction(() => game().controllers === 1)
  assert.equal(await p.evaluate(() => game().controls.connected(1)?.index), 3)
  await p.evaluate(() => { devices[0] = pad(0) })
  await p.waitForFunction(() => game().controllers === 2)
  const tap = padTaps(p)
  await tap(3, 0)
  await wait(p, 'race')
  await tap(3, 11)
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [2, 2])
  await go(p, 'pause')
  await p.evaluate(() => { devices.length = 0 })
  await p.waitForFunction(() => !game().controllers)
  await go(p, 'quit')
  await go(p, 'tutorial')
  await go(p, 'learn')
  await wait(p, 'race')
  assert.equal(await touch.isVisible(), false)
  await p.keyboard.press('c')
  assert.deepEqual(await p.evaluate(() => game().settings.cameras), [2, 2])
  await p.close()
}

// Chrome can stop exposing native Gamepad readings after the first
// Bluetooth output. Keep driving this same UI via enhanced Sony reports.
async function bluetooth(p, go, wait) {
  const packet = (fields) => {
    const view = input(fields)
    return [...new Uint8Array(view.buffer, view.byteOffset, view.byteLength)]
  }
  await p.addInitScript(
    ({ model, frames }) => {
      const radio = (window.radio = { choices: [], reports: [], opens: 0, closes: 0 })
      const controller = Object.assign(new EventTarget(), model, {
        productName: 'DualSense Wireless Controller',
        opened: false,
        async open() {
          this.opened = true
          radio.opens++
        },
        async close() {
          if (!this.opened) throw Error('Double close')
          radio.closes++
          this.opened = false
        },
        async sendReport(id, payload) {
          if (!this.opened) throw Error('Closed controller')
          radio.reports.push([id, payload.length, payload[4], payload[5]])
        },
      })
      radio.device = controller
      const api = Object.assign(new EventTarget(), {
        async requestDevice({ filters }) {
          radio.choices.push(filters)
          if (!radio.grant) return []
          sessionStorage.granted = 'true'
          return [controller]
        },
        async getDevices() {
          return sessionStorage.granted ? [controller] : []
        },
      })
      Object.defineProperty(navigator, 'hid', { value: api })
      radio.connection = (connected) => {
        devices[0] = connected ? pad(0) : null
        radio.frame = null
        api.dispatchEvent(
          Object.assign(new Event(connected ? 'connect' : 'disconnect'), { device: controller })
        )
      }
      // Keep sending the same packet until the test advances to another
      // input, as the real device does even when the sticks are held.
      const send = () => {
        if (controller.opened && radio.frame) {
          const data = new DataView(new Uint8Array(frames[radio.frame]).buffer)
          controller.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0x31, data }))
        }
        requestAnimationFrame(send)
      }
      requestAnimationFrame(send)
    },
    {
      model: device(0x0ce6, 0x31, 77),
      frames: {
        idle: packet(),
        trigger: packet({ 6: 192 }),
        stick: packet({ 9: 64 }),
        back: packet({ 8: 0x48 }),
      },
    }
  )
  const hold = (key) =>
    p.evaluate(async (key) => {
      radio.frame = key
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
    }, key)
  const enabled = () =>
    p.waitForFunction(
      () => game().controllers === 1 && document.querySelector('[data-go="sony-0"].on')?.offsetWidth
    )
  const motor = p.locator('[data-go="rumble-0"]')
  const sony = p.locator('[data-go="sony-0"]')
  await p.reload()
  await p.waitForFunction(() => !!window.game)
  await p.evaluate(() => radio.connection(true))
  await p.waitForFunction(() => game().controllers === 1)
  await go(p, 'test')
  assert.ok(await motor.isDisabled())
  assert.equal(await sony.textContent(), 'Activer Sony')
  await go(p, 'sony-0')
  assert.deepEqual(await p.evaluate(() => radio.choices), [[{ vendorId: 0x054c, productId: 0x0ce6 }]])
  assert.equal(await p.evaluate(() => radio.opens), 0)
  await p.evaluate(() => {
    radio.grant = true
  })
  await go(p, 'sony-0')
  await enabled()
  assert.equal(await motor.isDisabled(), false)
  await hold('trigger')
  await p.waitForFunction(
    () => document.querySelector('.padcheck [data-trigger="7"] em').textContent === '75 %'
  )
  // A quiet Bluetooth link must release a latched throttle.
  await hold(null)
  await p.waitForFunction(
    () => document.querySelector('.padcheck [data-trigger="7"] em').textContent === '0 %'
  )
  await hold('trigger')
  await p.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    const gamepad = devices[0]
    devices[0] = null
    gamepad.connected = false
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad }))
  })
  await hold('stick')
  await hold('idle')
  await p.waitForFunction(() => document.querySelector('.padcheck').dataset.rumble === 'accepted')
  const reports = await p.evaluate(() => radio.reports)
  assert.equal(reports.length, 2)
  assert.deepEqual(reports[0].slice(0, 2), [0x31, 77])
  assert.ok(reports[0][2] > 0 && reports[0][3] > 0)
  assert.deepEqual(reports[1], [0x31, 77, 0, 0])
  await p.evaluate(() => radio.connection(false))
  await p.waitForFunction(() => game().controllers === 0)
  await p.evaluate(() => radio.connection(true))
  await hold('idle')
  await enabled()
  assert.deepEqual(
    await p.evaluate(() => [game().controllers, radio.opens, radio.choices.length]),
    [1, 2, 2]
  )

  // A remembered grant can recover Bluetooth input before the browser
  // publishes a native gamepad, without allocating a duplicate player.
  await p.reload()
  await p.waitForFunction(() => !!window.game && radio.opens === 1)
  await hold('idle')
  await go(p, 'test')
  await enabled()

  // Reopening a silent radio retains the seat before it has a fresh report.
  // Even a queued click on the old seat toggle must not revoke the grant.
  await hold(null)
  await p.waitForFunction(() => radio.opens > 1 && radio.device.opened)
  const source = p.locator('.pad-source:visible')
  assert.equal(await source.textContent(), 'En attente')
  assert.ok(await motor.isDisabled())
  assert.equal(await sony.isVisible(), false)
  assert.ok(await p.locator('.test-strip [data-go="releaseSony"]').isVisible())
  const closes = await p.evaluate(() => {
    radio.staleToggle = document.querySelector('[data-go="sony-0"]')
    radio.staleToggle.click()
    return radio.closes
  })
  await hold('idle')
  await enabled()
  // The delayed action must never become a release on the restored connection.
  await p.evaluate(() => radio.staleToggle.click())
  await hold('idle')
  assert.deepEqual(await p.evaluate(() => [radio.device.opened, radio.closes]), [true, closes])
  assert.equal(await motor.isDisabled(), false)
  assert.equal(await source.textContent(), 'Sony direct')
  assert.equal(await sony.textContent(), 'Sony actif')
  assert.equal(await sony.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await p.evaluate(() => game().settings.sony), [0x0ce6])
  await p.evaluate(() => {
    devices[0] = pad(0)
  })
  await hold('idle')
  await enabled()
  assert.deepEqual(await p.evaluate(() => [game().controllers, radio.choices.length]), [1, 0])
  // A second Sony can have no native slot even when J1 is also on Sony.
  assert.ok(await p.locator('.test-strip [data-go="sony"]').isVisible())
  // A second same-model controller moving independently must remain
  // its own player, including after that stick returns to the center.
  await p.evaluate(() => {
    devices[0].axes[0] = 0.8
  })
  await p.waitForFunction(() => game().controllers === 2)
  await p.evaluate(() => {
    devices[0].axes[0] = 0
  })
  await hold('idle')
  assert.equal(await p.evaluate(() => game().controllers), 2)
  assert.ok(await p.locator('[data-go="rumble-1"]').isDisabled())
  await p.evaluate(() => {
    devices[0] = null
  })
  await p.waitForFunction(() => game().controllers === 1)
  await go(p, 'sony-0')
  await p.waitForFunction(() => !radio.device.opened && game().controllers === 0)
  assert.equal(await p.evaluate(() => radio.closes), closes + 1)
  await hold('stick')
  await hold('back')
  await hold('idle')
  assert.equal(await p.evaluate(() => game().screen), 'test')
  assert.ok(await p.evaluate(() => radio.reports.every(([, , low, high]) => !low && !high)))
  await go(p, 'padHome')
  await wait(p, 'home')
  assert.ok(await p.locator('#home [data-go="test"]').isVisible())
  await p.reload()
  await p.waitForFunction(() => !!window.game)
  await go(p, 'help')
  await go(p, 'test')
  assert.equal(await p.evaluate(() => radio.opens), 0)
  // If the pad is still sending extended reports after a reload, users
  // can explicitly reconnect it even with no Gamepad API input at all.
  await p.evaluate(() => {
    radio.grant = true
  })
  await go(p, 'sony')
  await hold('idle')
  await enabled()
  assert.equal(await p.evaluate(() => radio.opens), 1)
  await hold('back')
  await wait(p, 'help')
  await hold('idle')
  await go(p, 'test')
  await go(p, 'releaseSony')
  await p.waitForFunction(() => !radio.device.opened && !game().controllers)
  assert.equal(await p.evaluate(() => radio.closes), 1)
  assert.deepEqual(await p.evaluate(key => JSON.parse(localStorage.getItem(key)).settings.sony, profileKey), [])
  // Recovery must remain reachable when a non-Sony player stays connected.
  await p.evaluate(() => {
    const other = devices[2] = pad(2)
    other.id = 'Xbox Wireless Controller (XInput STANDARD GAMEPAD)'
    radio.frame = null
  })
  await p.waitForFunction(() => game().controllers === 1)
  await go(p, 'sony')
  await p.waitForFunction(() => radio.device.opened)
  // A user can release an open handle even before its first input report.
  await go(p, 'releaseSony')
  await p.waitForFunction(() => !radio.device.opened)
  assert.equal(await p.evaluate(() => radio.closes), 2)
  assert.equal(await p.evaluate(() => game().controllers), 1)
  // A retained seat cannot keep a solo race running on stale input.
  // Allow a complete reopen attempt, then require deliberate resumption.
  await p.evaluate(() => { devices[2] = null })
  await p.waitForFunction(() => !game().controllers)
  await go(p, 'sony')
  await hold('idle')
  await enabled()
  await go(p, 'padHome')
  await go(p, 'quick')
  await go(p, 'launch')
  await go(p, 'race')
  await wait(p, 'race')
  const choices = await p.evaluate(() => radio.choices.length)
  await hold(null)
  await wait(p, 'pause')
  assert.equal(await p.evaluate(() => game().controllers), 0)
  assert.match(await p.textContent('#notice'), /Signal interrompu/)
  await hold('idle')
  await p.waitForFunction(() => game().controllers === 1)
  assert.equal(await p.evaluate(() => game().screen), 'pause')
  assert.equal(await p.evaluate(() => radio.choices.length), choices)
  await hold('back')
  await wait(p, 'race')
  await hold('idle')
  console.log('Bluetooth DualSense opt-in, motor stop, enhanced input, reconnect and release passed')
}
