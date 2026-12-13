import assert from 'node:assert/strict'

// The HUD and flyover can run in one process without replacing browser
// globals. Count path runs as they would be submitted in a single stroke.
export function mapContext() {
  class Path2D {
    count = 1
    addPath(path) { this.count += path.count }
    moveTo(x, y) { this.lineTo(x, y) }
    lineTo(x, y) { assert.ok(Number.isFinite(x + y)) }
  }
  const noop = () => {}
  const gradient = () => ({ addColorStop: noop })
  return {
    canvas: { ownerDocument: { defaultView: { Path2D } } },
    save: noop, restore: noop, scale: noop, translate: noop, rotate: noop, transform: noop,
    beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, fillRect: noop,
    globalAlpha: 1, createLinearGradient: gradient, createRadialGradient: gradient,
    measureText: text => ({ width: text.length * 10 }),
  }
}
