import assert from 'node:assert/strict'
import test from 'node:test'
import { itemArt, itemTip, touchBonus } from '../public/bonus.js'
import { touchKeys } from '../public/controls.js'
import { items, tournis } from '../public/track.js'
import { mapContext } from './map-context.js'

test('each help card and touch key has a distinct icon and a French description', () => {
  assert.equal(itemArt(0), '')
  assert.equal(itemTip(0), '')
  const icons = items.slice(1).map((_, i) => {
    assert.ok(itemTip(i + 1))
    return itemArt(i + 1)
  })
  assert.equal(new Set(icons).size, icons.length)
  assert.match(itemArt(1), /--reward:50% 0%/)
  assert.match(itemArt(6), /--reward:0% 100%/)
  assert.match(itemArt(7), /powerup.*--reward:0% 0%/)
  assert.match(itemArt(12), /powerup.*--reward:100% 100%/)
  assert.match(itemArt(tournis), /fizz.*<canvas/)
})

test('the touch key follows pickups, reserve promotion and locks without repainting unchanged frames', t => {
  const c = mapContext()
  const path = globalThis.Path2D
  globalThis.Path2D = c.canvas.ownerDocument.defaultView.Path2D
  t.after(() => {
    if (path) globalThis.Path2D = path
    else delete globalThis.Path2D
  })
  let writes = 0, art = 0, strokes = 0
  c.stroke = () => strokes++
  const button = {
    textContent: touchKeys.use,
    classList: { add(name) { assert.equal(name, 'bonus') } },
    setAttribute(key, value) { this[key] = value; writes++ },
    set innerHTML(html) { this.html = html; art++ },
    querySelector(selector) {
      assert.equal(selector, '.fizz canvas')
      return { width: 144, getContext: () => c }
    },
  }
  const update = touchBonus(button)
  const p = { item: 0 }
  update(p)
  assert.equal(button['aria-disabled'], 'true')
  assert.equal(button['aria-live'], 'polite')
  p.item = 1
  update(p)
  assert.equal(button.html, itemArt(p.item) + touchKeys.use)
  assert.equal(button.title, itemTip(p.item))
  assert.equal(button['aria-label'], 'Utiliser le bonus ' + items[p.item])
  assert.equal(button['aria-disabled'], 'false')
  p.item = tournis
  p.target = 2
  update(p)
  assert.equal(button.html, itemArt(tournis) + touchKeys.use)
  assert.equal(button['aria-disabled'], 'true')
  assert.ok(strokes > 0)
  const drawn = strokes
  p.target = 0
  update(p)
  assert.equal(button['aria-disabled'], 'false')
  const changed = writes
  for (let i = 0; i < 180; i++) update(p)
  assert.equal(writes, changed)
  for (const lock of ['rescue', 'stun', 'finish']) {
    p[lock] = 1
    update(p)
    assert.equal(button['aria-disabled'], 'true')
    p[lock] = 0
    update(p)
    assert.equal(button['aria-disabled'], 'false')
  }
  assert.equal(strokes, drawn)
  assert.equal(art, 2)
  p.item = 0
  update(p)
  assert.equal(button['aria-label'], 'Aucun bonus')
  assert.equal(button['aria-disabled'], 'true')
  assert.equal(button.html, touchKeys.use)
  assert.equal(button.title, '')
})
