import { smooth, sides, tau } from './math.js'

// Axolotl, shark and frog have a broad smile that continues directly
// into the cheeks. Project every lip and tooth onto the same face as
// the head mesh, then recess the area under the moving lower jaw.
const { abs, sin, cos, sqrt, max } = Math
const profiles = {
  8:  [0.37, -0.191, 0.114, 0.127, 0.072, 0.14],
  10: [0.483, -0.198, 0.115, 0.181, 0.171, 0.164],
  11: [0.526, -0.033, 0.167, 0.183, 0.063, 0.204],
}
export const smoothSkin = id => !!profiles[id]
export const breadth = (id, y) => 0.87 + profiles[id][5] * smooth((-y - 0.1) * 2.55)

function arch(id, t) {
  const [, edge, sweep, gap] = profiles[id]
  const f = max(0, 1 - t*t)
  const upper = edge - sweep * f
  return [upper, upper - gap * f ** 0.72, f]
}

function contour(id, x, y) {
  const r = 1 - (x / breadth(id, y)) ** 2 - (y / 0.815) ** 2
  const z = 0.765 * sqrt(max(0, r))
  if (id === 10) {
    const bow = smooth((0.036 - y - x*x*1.4)/0.26) * max(0, 1 - (x/0.61)**2) ** 2
    const jaw = 0.078 * smooth((-y-0.38)/0.144)
    return z + bow * (profiles[id][4]+jaw) * smooth((0.741+y)/0.218)
  }
  const h = id === 11 ? -0.181 : -0.254
  const fullness = max(0, 1 - (x / 0.71) ** 2 - ((y-h) / 0.346) ** 2)
  return z + profiles[id][4] * fullness ** 2
}

export function cheek(id, x, y) {
  const [top, bottom, f] = arch(id, x / profiles[id][0])
  const inside = smooth((top - y + 0.022) / 0.069) * smooth((y - bottom + 0.054) / 0.102)
  return contour(id, x, y) - 0.142 * inside * f
}

export function chin(id, p, mix, x, y) {
  const border = (id === 10 ? -0.25 : id === 8 ? -0.329 : -0.309) + abs(x) ** 2 * 0.295
  return mix(p.fur, p.cream, 0.5 + (border-y) * 17)
}

export function grin({ id, p, mix, detail, patch, ball }) {
  const width = profiles[id][0]
  const shark = id === 10, frog = id === 11
  const sweep = (part, material, dye, radius, rows, section) =>
    patch(part, material, dye, 36, rows, (u,v) => {
      const t = (2*u-1) * radius
      const x = t * width
      const [y, pad] = section(v, ...arch(id, t))
      return [x, y, contour(id,x,y) + pad]
    })
  const skin = (u, v, x, y) => chin(id, p, mix, x, y)
  // Each curled rim dips inside the cheek. The upper lip stays still as
  // the jaw drops away and reveals a little more of the dark interior.
  const curl = v => 0.042 * smooth((0.91 - v)/0.76) - 0.063 * max(0, 1 - v*6)
  sweep('head', 'gloss', skin, 1.08, 9, (v, top, bottom, f) =>
    [top + (0.07 + 0.1*f) * v*v, curl(v) * sqrt(f) - 0.01 * (1-f) - 0.004*v**2])
  sweep('jaw', 'gloss', skin, 1.08, 10, (v, top, bottom, f) =>
    [bottom - (0.111 + 0.125*f)*(1-v)**2, curl(1-v) * sqrt(f) - 0.012 * (1-f)])
  sweep('jaw', 'velvet', (u,v) => mix(0x972544,0x250f23,sqrt(v)), 1, 13,
    (v, top, bottom, f) => [bottom + v * (top-bottom + 0.08*f), 0.009 + f*(0.011 - 0.06 * v**3)])
  if (detail) {
    sweep('jaw', 'rubber', (u,v) => mix(0xee4e6c,0xff9cad,v), 0.41, 5, (v, top, bottom, f) =>
      [bottom + (0.088 + 0.019 * frog) * v * max(0, 1-(1-f)/0.41**2), 0.027])
  }
  if (shark) {
    for (let i=-3;i<=3;i++) {
      patch('head', 'gloss', 0xfff9ec, 10, 6, (u,v) => {
        const a = u*tau, radius = v**1.29
        const t = (i+0.494*radius*sin(a)) * 0.259
        const [top,,f] = arch(id,t)
        const x = t*width
        const y = top + 0.028*v - 0.123*(1-v)*f
        return [x, y, contour(id,x,y) + 0.029 + f*(0.019 - 0.028*v) + 0.014*radius*cos(a)]
      }, {wrapU:true})
    }
  }
  if (detail) for (const s of sides) {
    const x = s * (frog ? 0.104 : shark ? 0.149 : 0.073)
    const y = frog ? 0.004 : shark ? -0.171 : -0.166
    ball('head', 'rubber', mix(p.shade,0x230e2b,0.4),
      [x,y,contour(id,x,y)+0.01], [shark?0.033:0.018,0.012,0.013],
      {cols:11,rows:7,rot:[0.16,s*0.41,-s*0.48]})
  }
}
