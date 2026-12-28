// All real-browser checks run against isolated loopback listeners.
// Installed Chrome on Windows exercises the same input and GPU stack as
// players. CI can point to a pinned Chromium build for exact asset checks.
import { chromium } from 'playwright'
import { profileKey } from '../public/profile-storage.js'
import { localServer } from './local-server.js'

function browserOptions({ args = [], ...options } = {}) {
  const executablePath = process.env.CHROME_BIN
  const channel = !executablePath && process.platform === 'win32' ? 'chrome' : undefined
  const disabled = '--disable-blink-features=WebHID,GamepadWindowEventHandlers,GamepadRawInputChangeEvent'
  return { executablePath, channel, ...options, args: [...args, disabled] }
}

// Runs in the test document before game code. Mask the native prototype so
// synthetic pads and HID fixtures can install instance properties in either order.
export function isolateControllers(target = window) {
  function mask(object, key, value) {
    Object.defineProperty(object, key, { value, writable: true })
    // Verify the descriptor without polling a native API or invoking a getter.
    const installed = Object.getOwnPropertyDescriptor(object, key)
    if (!installed || !('value' in installed) || installed.value !== value)
      throw Error('Failed to isolate ' + key)
  }
  try {
    const nav = target.navigator, proto = Object.getPrototypeOf(nav)
    for (const key of ['getGamepads', 'hid']) {
      const own = Object.getOwnPropertyDescriptor(nav, key)
      if (own && !('value' in own)) throw Error('Unexpected navigator accessor ' + key)
      mask(proto, key, key === 'getGamepads' ? () => [] : undefined)
    }
    // Even a window listener can start gamepad monitoring without polling.
    const pads = new EventTarget()
    for (const method of ['addEventListener', 'removeEventListener', 'dispatchEvent']) {
      const original = target[method]
      mask(target, method, (event, ...args) => {
        const name = method === 'dispatchEvent' ? event.type : event
        return typeof name === 'string' && name.startsWith('gamepad')
          ? pads[method](event, ...args)
          : original.call(target, event, ...args)
      })
    }
  } catch (error) {
    target.stop?.()
    target.failControllerIsolation?.()
    throw error
  }
}

async function guard(context) {
  try {
    await context.exposeFunction('failControllerIsolation', () => context.close({ reason: 'Controller isolation failed' }))
    await context.addInitScript(isolateControllers)
    // Init scripts run on future documents. Protect each initial blank page
    // before handing the context to a test or the performance meter.
    for (const page of context.pages()) await page.evaluate(isolateControllers)
    return context
  } catch (error) {
    await context.close()
    throw error
  }
}

// Initialize only an empty profile, preserving changes across navigations.
export function prepareProfile(page, settings) {
  return page.addInitScript(({ key, settings }) => {
    if (location.protocol === 'http:' && !localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify(settings))
  }, { key: profileKey, settings })
}

export async function launchProfile(profile, options) {
  const launch = browserOptions(options)
  // Use a full browser with a persistent profile, including on Linux.
  if (!launch.executablePath) launch.channel ??= 'chromium'
  return guard(await chromium.launchPersistentContext(profile, launch))
}

export async function launchBrowser(options) {
  const browser = await chromium.launch(browserOptions(options))
  return {
    close: () => browser.close(),
    async newPage(options) {
      const page = await browser.newPage(options)
      await guard(page.context())
      return page
    },
  }
}

export async function browserSession({ client, clock, ...options } = {}) {
  const { server, url } = await localServer({ client, clock })
  try {
    const browser = await launchBrowser(options)
    async function close() {
      try {
        await browser.close()
      } finally {
        server.close()
      }
    }
    return { browser, server, url, close }
  } catch (error) {
    server.close()
    throw error
  }
}
