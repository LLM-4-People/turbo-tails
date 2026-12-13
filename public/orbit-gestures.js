import { tau } from './math.js'
// Only the uncovered racing surface owns camera gestures. A thumb holding
// a pedal or steering button belongs to that control, even during a pinch.
export function bindOrbitGestures(canvas, active, split, pending, signal) {
  const contacts = new Map()
  const taps = []
  function viewport(e) {
    const bounds = canvas.getBoundingClientRect()
    let { width, height } = bounds
    let seat = 0
    if (split?.()) {
      if (canvas.width < canvas.height) {
        height /= 2
        if (e.clientY - bounds.top >= height) seat = 1
      } else {
        width /= 2
        if (e.clientX - bounds.left >= width) seat = 1
      }
    }
    return { seat, width, height }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!active() || e.button !== 0) return
    const touch = e.pointerType === 'touch'
    const point = { ...viewport(e), x: e.clientX, y: e.clientY, touch, tap: true, start: e.timeStamp }
    for (const other of contacts.values()) {
      if (other.seat !== point.seat) continue
      if (!touch || !other.touch || other.partner) return
      other.partner = point
      point.partner = other
      other.tap = point.tap = false
      taps[point.seat] = null
    }
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    contacts.set(e.pointerId, point)
  }, { signal })

  canvas.addEventListener('pointermove', (e) => {
    const point = contacts.get(e.pointerId)
    if (!point || !active()) return
    const { x, y, seat, partner, width, height } = point
    const dx = e.clientX - x, dy = y - e.clientY
    if (point.tap && Math.hypot(dx, dy) < (point.touch ? 5 : 2)) return
    point.tap = false
    taps[seat] = null
    const input = pending[seat]
    if (partner) {
      const distance = (u, v) => Math.max(16, Math.hypot(partner.x - u, partner.y - v))
      input.dz += Math.log(distance(e.clientX, e.clientY) / distance(x, y)) * 1.6
    } else {
      input.dx += dx * tau / width
      input.dy += dy * 2.5 / height
    }
    point.x = e.clientX
    point.y = e.clientY
  }, { signal })

  function end(e) {
    const point = contacts.get(e.pointerId)
    if (!point) return
    contacts.delete(e.pointerId)
    if (point.partner) point.partner.partner = null
    const { seat, x, y, touch, start, tap } = point
    if (!tap || e.type !== 'pointerup' || !active() || e.timeStamp - start > 300) return
    const previous = taps[seat]
    if (previous && previous.touch === touch && e.timeStamp - previous.time < 350 &&
        Math.hypot(previous.x - x, previous.y - y) < (touch ? 30 : 9)) {
      pending[seat].recenter = true
      taps[seat] = null
    } else taps[seat] = { x, y, touch, time: e.timeStamp }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(name, end, { signal })

  canvas.addEventListener('wheel', (e) => {
    if (!active() || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    const { seat, height } = viewport(e)
    const pixels = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1
    pending[seat].dz -= e.deltaY * pixels / 500
  }, { passive: false, signal })

  return () => {
    for (const id of contacts.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    contacts.clear()
    taps.length = 0
  }
}
