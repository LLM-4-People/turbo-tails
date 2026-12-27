import { createControls, touchKeys } from '../public/controls.js'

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

export function pointerSurface() {
  const captures = new Set()
  const canvas = Object.assign(new EventTarget(), {
    width: 960, height: 540,
    getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height } },
    setPointerCapture(id) { captures.add(id) },
    hasPointerCapture(id) { return captures.has(id) },
    releasePointerCapture(id) { captures.delete(id) },
  })
  return { canvas, captures }
}

export function touchKey(document, action) {
  const touch = document.querySelector('#touch')
  const { canvas: button, captures: fingers } = pointerSurface()
  const classes = new Set()
  button.dataset = { action }
  button.textContent = touchKeys[action]
  button.setAttribute = (key, value) => { button[key] = value }
  button.getAttribute = key => button[key]
  button.classList = {
    add: name => classes.add(name), contains: name => classes.has(name), remove: name => classes.delete(name),
  }
  // A child icon can receive the event. The captured button owns its state.
  touch.closest = () => button
  function send(type, pointerId = 1) {
    if (type !== 'pointerdown') fingers.delete(pointerId)
    touch.dispatchEvent(Object.assign(new Event(type), { pointerId, pointerType: 'touch' }))
  }
  return { touch, button, fingers, classes, send }
}
