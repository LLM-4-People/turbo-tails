import assert from 'node:assert/strict'
import { test } from 'node:test'
import { respond } from '../public/persona.js'
import { animateDialog, bindTransitions, revealGrid, revealHome } from '../public/transitions.js'

function garage() {
  const edges = new Set()
  const frames = new Set()
  const session = new AbortController()
  const document = {
    defaultView: {
      requestAnimationFrame(frame) {
        frames.add(frame)
        return frame
      },
      cancelAnimationFrame(frame) { frames.delete(frame) },
    },
    body: { append: edge => edges.add(edge) },
    createElement: () => ({
      append() {},
      setAttribute() {},
      remove() { edges.delete(this) },
      animate() {
        this.animation = {}
        return this.animation
      },
    }),
  }
  bindTransitions(document, session.signal)
  const home = { ownerDocument: document, querySelector: () => null }
  const track = { circuit: 8, id: 2, direction: -1 }
  function start() {
    revealGrid(track, document)
    const [edge] = edges
    assert.equal(edges.size, 1)
    assert.equal(edge.className, 'wipe map' + track.circuit + ' reverse')
    return edge
  }
  return { start, edges, home, frames, document, session }
}

test('each garage cancels only its own wipe, even if an earlier animation finishes late', () => {
  const a = garage()
  const b = garage()
  const old = a.start()
  const other = b.start()
  const current = a.start()
  assert.notEqual(current, old)
  old.animation.onfinish()
  assert.ok(a.edges.has(current))
  revealHome(a.home)
  assert.equal(a.edges.size, 0)
  assert.ok(b.edges.has(other))
  other.animation.onfinish()
  assert.equal(b.edges.size, 0)
})

test('a remount cannot inherit pending frames, first-paint state or animations', () => {
  const { start, edges, home, frames, document, session } = garage()
  const room = { isConnected: true, querySelectorAll: () => [] }
  const modal = {
    ownerDocument: document,
    dataset: {},
    querySelector: (selector) => selector === '.showroom' ? room : null,
    querySelectorAll: () => [],
  }
  animateDialog(modal, 'home', 'setup')
  assert.equal(modal.dataset.entrance, 'paint')
  assert.ok(frames.size)
  start()
  session.abort()
  assert.equal(edges.size, 0)
  assert.equal(frames.size, 0)
  assert.equal(modal.dataset.entrance, undefined)
  const next = new AbortController()
  bindTransitions(document, next.signal)
  animateDialog(modal, 'home', 'setup')
  assert.equal(modal.dataset.entrance, 'paint')
  let cancelled = false
  home.querySelector = () => ({ animate: () => ({ cancel() { cancelled = true } }) })
  revealHome(home)
  next.abort()
  assert.ok(cancelled)
})

test('portrait gestures stay on the animation clock of their own window', () => {
  const ownerDocument = { defaultView: { performance: { now: () => 112 } } }
  const actor = { ownerDocument }
  respond({ querySelector: () => actor })
  assert.equal(actor.cue, 112)
})
