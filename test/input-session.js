import { createControls } from '../public/controls.js'

// Use an isolated browser for each fixture. Tests can run simultaneously
// without writing to the process's window, document or navigator.
export function inputSession(t, { devices = [], settings = {}, hid, hidden = false } = {}) {
  const lifetime = new AbortController()
  const touch = new EventTarget()
  const document = Object.assign(new EventTarget(), {
    hidden,
    querySelector: (q) => q === '#touch' ? touch : null,
  })
  const navigator = { hid, getGamepads: () => devices }
  const performance = { now: () => 0 }
  const root = Object.assign(new EventTarget(), { document, navigator, performance, HTMLInputElement: class {} })
  const session = { window: root, signal: lifetime.signal, settings }
  const controls = createControls(session)
  const abort = () => lifetime.abort()
  t.after(abort)
  return { ...session, abort, root, document, navigator, controls, haptics: controls.haptics }
}
