import { clamp, mod, sides } from './math.js'
import { vectorAt } from './mesh.js'
import { orb } from './pageant.js'

// Fur, ear, muzzle, team jersey and trim. The same supporters fill every
// stand, but their seat, timing and enthusiasm vary around the course.
const teams = [
  [0xd78947, 0x73352a, 0xffe2b4, 0x0573f4, 0xffd542],
  [0xfff4e9, 0xf9929e, 0xffffff, 0xf42749, 0xffbc2c],
  [0xa44c23, 0x6f3022, 0xffbc77, 0xffb814, 0x087cb2],
]
const near = [[4, 2], [6, 3], [8, 4], [10, 6]]
const regular = [[4, 2], [4, 3], [6, 4], [8, 4]]
const far = [[4, 2], [4, 2], [4, 3], [6, 3]]
const horizon = [[4, 2], [4, 2], [4, 3], [4, 3]]
const ink = 0x281a2b
const { sin, cos } = Math

// Interpolate the actual deck triangles, including their shared diagonal.
// Sampling the terrain again here would lift feet above the boards on bends.
export function spectators(quad, vectors, deck, side, t, variant, cheer, world, footprint) {
  const [a, b, c, d] = deck
  function place(p, u, v, y) {
    const ac = Math.min(u, v), ab = u - ac, ad = v - ac, origin = 1 - ac - ab - ad
    p[0] = a[0] * origin + b[0] * ab + c[0] * ac + d[0] * ad
    p[1] = a[1] * origin + b[1] * ab + c[1] * ac + d[1] * ad + y
    p[2] = a[2] * origin + b[2] * ab + c[2] * ac + d[2] * ad
    return p
  }
  const count = variant % 5 ? 3 : 2
  const approach = clamp(cheer, 0, 1)
  const across = Math.atan2(b[2] - a[2], b[0] - a[0])
  const compact = world?.compact
  const limit = world?.sideLimit
  for (let k = 0; k < count; k++) {
    const seat = .5 + .91 * ((k + .5) / count - .5)
    const [x, y, z] = place([], seat, .47, 0)
    if (z < -2 || (limit && Math.abs(x) > limit * (z + 2) + 4)) continue
    const distance = Math.hypot(x, z)
    const close = !compact && distance < 26
    const face = distance < (compact ? 41 : 67)
    const middle = distance < (compact ? 85 : 128)
    const mesh = close ? near : face ? regular : middle ? far : horizon
    const size = (count === 2 ? 1.06 : 1) + .039 * cos(variant + k)
    const kind = mod(variant + k, teams.length)
    const rabbit = kind === 1, bear = kind === 2
    const [fur, ear, cream, jersey, trim] = teams[kind]
    const phase = t * (.089 + .008 * kind) + variant + k * 1.43
    const power = approach * .89 + .11 * Math.max(0, sin(phase * .3))
    const beat = sin(phase)
    const bob = .042 * beat + power * (.11 + .07 * beat)
    const sway = (.048 + .061 * power) * sin(phase * .69)
    // Feet keep their heading. The upper body faces approaching traffic
    // and each head turns further towards a passing kart.
    const facing = .44 + .17 * sin(variant + 5 * k)
    const cx = cos(facing), sx = sin(facing)
    let nx, nz, lift = 0, lean = 0, feet = true
    function turn(angle) {
      nx = cos(across - side * angle)
      nz = sin(across - side * angle)
    }
    function position(p) {
      const dx = p[0] * size, dz = p[2] * size
      if (feet)
        return place(p, seat + (dx * cx + dz * sx) / 6, .47 + (dz * cx - dx * sx) / 2.7, p[1] * size)
      // Above the soles, keep the model rigid even on a warped deck.
      p[0] = x + nx * dx - side * nz * dz
      p[1] = y + p[1] * size
      p[2] = z + nz * dx + side * nx * dz
      return p
    }
    function transform(p, n) {
      position(p)
      const x = n[0]
      n[0] = nx * x - side * nz * n[2]
      n[2] = nz * x + side * nx * n[2]
    }
    function shape(color, x, y, z, rx, ry, rz, tilt = 0, detail = 0) {
      const [steps, rows] = mesh[detail]
      orb(quad, color, x + lean, y + lift, z, rx, ry, rz, steps, rows, tilt, -16, 1, vectors, transform)
    }
    turn(facing)
    if (middle) {
      const shadow = (x, z) => place([], seat + x * .126, .44 + z * .2, .024)
      quad(shadow(-1, -1), shadow(1, -1), shadow(1, 1), shadow(-1, 1), 0x0a0921, -4, footprint, .57)
      for (const s of sides) shape(fur, s * .242, .23, -.095, .284, .23, .363, 0, 1)
    } else shape(fur, 0, .23, -.095, .48, .23, .34)
    feet = false
    const width = bear ? .559 : rabbit ? .43 : .48
    shape(jersey, sway * .46, .82 + bob * .5, 0, width, .61 + bob * .5, .437, sway * .45, 2)
    if (face && !bear) {
      shape(cream, sway * .55, .814 + bob * .5, -.414, .157, .157, .054, 0, 1)
      shape(trim, sway * .55, .814 + bob * .5, -.469, .087, .101, .026)
    }
    if (close) shape(cream, 0, .547, .382, .15, .144, .188, 0, 1)

    // The bear claps in front of its chest. The other two pump their
    // paws above the shoulders, with a travelling wave along the row.
    lean = sway * .7
    lift = bob
    for (const s of sides) {
      const wave = sin(phase * 1.58 + .79 * s)
      const hand = bear ? .152 + .143 * (1 + sin(phase * 2.27)) : .709 + .088 * wave
      const high = bear ? .97 + .11 * power : 1.52 + .116 * wave + .145 * power
      if (bear) {
        shape(jersey, s * .462, .978, -.184, .214, .216, .32, 0, 1)
        if (face) shape(fur, s * (.224 + .41 * hand), high, -.426, .195, .157, .199)
      } else {
        const length = high - 1.01
        shape(fur, s * (.41 + hand) * .5, high - length * .5, -.119,
          .14, length * .5 + .099, .15, s * (hand - .41) * .61, 1)
        if (face) shape(jersey, s * .466, 1.065, -.069, .198, .229, .201, s * .092, 1)
      }
      if (middle) shape(fur, s * hand, high, bear ? -.566 : -.128, .191, .199, .187, 0, 1)
      if (close && !bear) shape(ear, s * hand, high - .02, -.261, .095, .096, .046)
      // A short staff stays in the terrier's paw. Flutter the free edge
      // in depth, leaving the hoist attached as the arm sweeps upwards.
      if (!kind && s < 0 && middle) {
        const tilt = .082 * wave - .024
        shape(trim, -hand + tilt, high + .455, -.13, .038, .586, .038, tilt, 1)
        const knot = (i, low) => {
          const u = i / 3
          const p = vectorAt(vectors, i * 2 + low)
          p[0] = lean - hand + tilt * (1.86 - low * .67) + u * .702
          p[1] = lift + high + .945 - (.364 * low * (1 - u) + .164 * u) + .065 * u * sin(phase * 3)
          p[2] = -.13 - u * (.38 + .13 * sin(phase * 2 + i))
          return position(p)
        }
        const n = [side * nz, 0, -side * nx]
        let top = knot(0, 0), bottom = knot(0, 1)
        for (let i = 1; i <= 3; i++) {
          const a = knot(i, 0), b = i === 3 ? a : knot(i, 1)
          quad(top, a, b, bottom, i === 1 ? trim : 0xf91c48, -16, undefined, 1, n, n, n, n)
          top = a
          bottom = b
        }
      }
    }
    turn(facing + .18 + .29 * power + .068 * sin(phase * .51))
    lean = sway
    lift = (rabbit ? 1.59 : 1.75) + bob
    shape(fur, 0, 0, 0, bear ? .66 : .597, .548, .53, 0, 3)
    for (const s of sides) {
      const tilt = rabbit ? s * (.129 + .046 * sin(phase - s)) : bear ? s * .041 : -s * .103
      const x = s * (rabbit ? .249 : bear ? .431 : .546)
      const y = rabbit ? .686 : bear ? .399 : .213 + .047 * sin(phase * 1.37 + s)
      const radius = rabbit ? .17 : .224
      const height = rabbit ? .502 : bear ? .226 : .325
      const z = !bear && !rabbit ? -.042 : .035
      shape(kind ? fur : ear, x, y, z, radius, height, .161, tilt, 1)
      if (face && kind) shape(ear, x, y, z - .127, radius * .63, height * .785, .087, tilt * .785, 1)
    }
    if (!middle) continue
    const snout = rabbit ? .219 : .343
    shape(cream, 0, -.128, -.463, snout, .161, .196, 0, 1)
    if (face) {
      shape(ink, 0, -.264, -.476, .174, .145 + .045 * power, .122, 0, 1)
      shape(0xff5275, 0, -.329, -.558, .109, .055 + .031 * power, .046, 0, close ? 1 : 0)
    }
    shape(rabbit ? 0xf05375 : ink, 0, -.054, -.635, rabbit ? .073 : .125, .077, .065, 0, 1)
    const blink = clamp((.997 - sin(phase * .347)) * 30, .11, 1)
    for (const s of sides) {
      const eye = s * .229
      shape(ink, eye, .064, -.486, .08, .115 * blink, .058, 0, 1)
      if (face && blink > .5)
        shape(0xffffff, eye - .019, .092, -.538, .029, .032, .017)
    }
  }
}
