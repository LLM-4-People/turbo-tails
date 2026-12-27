import { express, roadHalfWidth } from './branches.js'
import { hz } from './chassis.js'
import { colorMix, mix, sides, smooth } from './math.js'
import { shortcutEdge, shortcutStatus, shortcutTaper } from './shortcut.js'
import { daylight } from './vista.js'

const steel = 0x263452, alert = 0xff314d, white = 0xffffff
const leaves = 4
const between = (p, q, t) => [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t)]

// Panels at the mouth split down the spine and swing into a lined pit.
// A stopped kart can hold the hinges open indefinitely. Use the tail of
// the entire pack here, never just the kart in front of this camera.
export function drawHatch({ quad }, { at }, w, f, a, b) {
  const index = (a.d - f.start) / 3 - 1
  if (index < 0 || index >= leaves) return false
  const state = shortcutStatus(w, f)
  if (!state) return false
  let fall = state.closed ? smooth(((w.tick - state.closedAt) / hz - .09 * index) / .47) : 0
  if (fall) {
    for (const p of w.players) {
      if (p.route !== express || p.d < f.start || p.d > b.d + 15) continue
      fall = Math.min(fall, smooth((p.d - b.d - 4) / 11))
    }
  }
  const angle = fall * 1.38
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const tint = daylight[w.track.circuit].trim
  const enamel = w.track.world === 'atlas' ? 0xffedca : colorMix(steel, tint, index % 2 ? .46 : .37)
  const light = !state.remaining ? alert : state.remaining === 1 ? 0xffae39 : tint
  const edge = (row, outside, y) => {
    const { v, q } = row.arms[0]
    return at(row.d, v[outside ? 0 : 9][0], q.y + y)
  }
  if (fall) {
    const p = edge(a, false, -4.8), q = edge(a, true, -4.8)
    const u = edge(b, false, -4.8), v = edge(b, true, -4.8)
    quad(p, q, v, u, 0x080d25)
    quad(edge(a, false, 0), p, u, edge(b, false, 0), steel, -34)
    quad(edge(a, true, 0), q, v, edge(b, true, 0), steel, -34)
    if (!index) quad(edge(a, false, 0), edge(a, true, 0), q, p, steel, -34)
    if (index === leaves - 1) quad(edge(b, false, 0), edge(b, true, 0), v, u, steel, -34)
  }
  for (const s of sides) {
    const hinge = (row, reach, depth = 0) => {
      const { v, q } = row.arms[0]
      const pivot = v[s > 0 ? 0 : 9][0]
      const half = (v[0][0] - v[9][0]) * s * .5
      const x = pivot - half * reach * cos
      return at(row.d, x, q.y - Math.abs(half) * reach * sin + depth)
    }
    const strip = (from, to, color, material) => quad(
      hinge(a, from), hinge(a, to), hinge(b, to), hinge(b, from), color, material
    )
    strip(0, .08, steel, -34)
    strip(.08, .14, light)
    // Bevel the leading edge of each leaf, then lay an inset chevron
    // directly in its face. Shared vertices keep the hinges watertight.
    const p = hinge(a, .14), q = hinge(a, .91), u = hinge(b, .14), v = hinge(b, .91)
    const rim = between(p, u, .065), lip = between(q, v, .065)
    const outer = between(p, u, .31), inner = between(q, v, .59)
    const tail = between(p, u, .41), tip = between(q, v, .69)
    quad(p, q, lip, rim, steel, -34)
    quad(rim, lip, inner, outer, enamel, -34)
    quad(outer, inner, tip, tail, colorMix(enamel, white, .48), -34)
    quad(tail, tip, v, u, enamel, -34)
    strip(.91, .96, white)
    strip(.96, 1, steel, -34)
    if (fall) {
      quad(hinge(a, 1), hinge(b, 1), hinge(b, 1, -.22), hinge(a, 1, -.22), light)
      quad(hinge(a, 0), hinge(a, 1), hinge(a, 1, -.22), hinge(a, 0, -.22), steel, -34)
    }
  }
  return true
}

// Keep the status strip on the enamel face of the express arch. The last
// lit bar pulses amber. A solid cross takes the place of both arrows.
export function shortcutGate({ quad, billboard }, at, pt, f, state, t) {
  const { remaining, capacity, sweep } = state
  const pulse = .5 + .5 * Math.sin(t * .19)
  if (remaining) {
    const step = 3.62 / capacity
    for (let j = 0; j < capacity; j++) {
      const x = 3.38 + j * step, end = x + .81 * step
      const color = j >= remaining ? 0x40516b : remaining === 1 ? 0xffac29 : 0xfff6c1
      quad(pt(x, 6.39, -.25), pt(end, 6.39, -.25), pt(end, 6.62, -.25), pt(x, 6.62, -.25), color)
      if (j === 0 && remaining === 1) billboard(pt(x + .4 * step, 6.5, -.3), 3, 2, undefined, color, pulse * .7, -9)
    }
    return
  }
  for (const s of sides) {
    const y = 7.2, u = 1.18 * s
    quad(pt(3.6 - u, y - .86, -.3), pt(4.5 - u, y - .86, -.3),
      pt(4.5 + u, y + .86, -.3), pt(3.6 + u, y + .86, -.3), alert)
  }
  billboard(pt(4, 7.2, -.4), 5, 4, undefined, alert, .4 + pulse * .36, -9)
  // Rising triangular barricade tracks the same swept line as the tyres,
  // with a metre of body clearance beyond the centre of the kart.
  const point = (ahead, h, dx = 0) => at(f.start - ahead,
    f.side * (roadHalfWidth * shortcutEdge(sweep, ahead) + 1.1 + dx), h)
  const lift = smooth(sweep * 4)
  if (!lift) return
  let p = point(3, -.08), top = point(3, lift * 1.23), rim = point(3, lift * 1.16, .24)
  for (let j = 1; 3 + 3 * j < shortcutTaper; j++) {
    const d = 3 + 3 * j
    const q = point(d, -.08), cap = point(d, lift * 1.23), lip = point(d, lift * 1.16, .24)
    const foot = between(p, top, .24), heel = between(q, cap, .24)
    quad(p, q, heel, foot, steel, -34)
    quad(foot, heel, cap, top, j % 2 ? alert : white, -34)
    quad(top, cap, lip, rim, white)
    quad(p, q, lip, rim, steel, -34)
    if (j % 3 === 1) billboard(top, 2.3, 2.3, undefined, alert, .35 + pulse * .29, -9)
    p = q
    top = cap
    rim = lip
  }
  const left = shortcutEdge(sweep, 3) * roadHalfWidth + 1.1
  const front = (x, h, back = 0) => at(f.start - 3 + back, f.side * mix(left, 8.75, x), h * lift)
  for (let j = 0; j < 8; j++) {
    const x = j / 8, y = x + .125
    quad(front(x, 0), front(y, 0), front(y, 1.23), front(x, 1.23), j % 2 ? white : alert, -34)
  }
  quad(front(0, 1.23), front(1, 1.23), front(1, 1.23, .34), front(0, 1.23, .34), white)
  quad(front(0, 1.23, .34), front(1, 1.23, .34), front(1, 0, .34), front(0, 0, .34), steel, -34)
}
