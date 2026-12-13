import { clamp, mod, smooth, sides } from './math.js'
import { bankPressure, frozenLane, iceDepth } from './glacier.js'
import { heading, driftThreshold, roadHalfWidth } from './chassis.js'

const field = [0, 0, 1, 1]
const sole = 0x151b39, steel = 0x697fa5, chrome = 0xe0ecff, edge = 0x32eeff

// The contact patch stays under the rear binding while steering flexes
// the nose. Geometry, shadow and the first cut in the ice share this heel.
export const heel = -1.21
export const skiTrack = k => 0.84 + 0.83 * k
export const skiContact = .19
export const axleTrack = (axle, k) => axle + k * (skiTrack(k) - axle)
export const skiFold = k => smooth((k - skiContact) / .56)
const extension = k => .34 + .66 * k

// Each heel can cut a different surface. The outer edge takes more
// load while countersteering. Replay ticks also set the age of each
// fragment, so slow motion and a second viewport need no particle store.
export function carving(p, f, k, speed, t, detail, mark, flake, yaw = heading(p)) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const slip = p.lateral * roadHalfWidth / Math.max(14, p.v)
  const across = clamp(2.1 * (yaw - slip), -1, 1)
  const charged = p.charge >= driftThreshold
  const radius = skiTrack(k)
  const binding = heel * extension(k)
  const count = detail ? 21 : 6
  for (const side of sides) {
    const x = p.x * roadHalfWidth + side * radius * c + binding * s
    const z = p.d + binding * c - side * radius * s
    const depth = iceDepth(frozenLane(f, z), x / roadHalfWidth)
    const powder = smooth(.5 - depth / .12)
    const berm = Math.min(1, bankPressure(x / roadHalfWidth))
    const pressure = clamp(
      .44 + .24 * p.brake + .29 * p.slide + .33 * berm + .28 * Math.abs(across) - side * .34 * across,
      .21, 1
    )
    const force = speed * k * pressure
    const span = 2.48 + 2.25 * speed + 1.03 * pressure
    const spray = (1.24 + .88 * powder + .58 * berm) * (.22 + .78 * pressure)
    const seed = side * 1.319 + p.id * 1.137 + f.phase
    mark(side, x, z, slip, powder, force, span)
    for (let i = 0; i < count; i++) {
      const spin = i * 2.381 + seed
      const r = .51 + .48 * Math.cos(spin * 3.61)
      const age = mod(seed + i * .618 + (t * .016 + p.d * .069) * (.77 + .36 * r), 1)
      const arc = 4 * age * (1 - age)
      const trail = age * (span + .72 * Math.sin(spin))
      const dx = side * (.19 + spray * age * (.63 + r) + .14 * Math.sin(spin)) - trail * slip
      const height = .113 + arc * (.28 + r * r * (1.36 + .92 * powder) + .49 * berm) * (.39 + .61 * pressure)
      const spark = charged && !(i % 4)
      flake(x + dx, z - trail, height, side, age, r, powder, arc * speed * k * (.44 + .56 * pressure), spark)
    }
  }
}

// Longitudinal station, half width, rocker and tangent. A short upturned
// tail lets a drifting runner slide backwards across a ridge of powder.
const rocker = [
  [-2.11, .26, .21, -.77], [-2.03, .39, .136, -.54],
  [-1.75, .419, .037, -.18], [heel, .373, 0, 0],
  [-.04, .318, 0, 0], [.96, .36, 0, 0], [1.56, .418, .031, .105],
  [1.92, .444, .119, .43], [2.14, .381, .282, .93],
  [2.29, .218, .517, 1.81], [2.33, .052, .653, 2.63],
]
const flex = (steer, slide) => steer * (.11 + .055 * slide)
// Bound both upturned tips at full lock once. The camera can turn
// independently of the kart while the edge cuts across its line of sight.
export const runnerRadius = Math.max(...rocker.map(([z, width]) =>
  Math.hypot(z, skiTrack(1) + width + Math.abs(z - heel) * flex(1, 1))))
const simple = [rocker[0], rocker[2], rocker[3], rocker[5], rocker[7], rocker[9]]
const distant = [rocker[0], rocker[3], rocker[5], rocker[9]]

// The inner joint follows the tub. The hub stays on the runner. Sweep
// the damper between those endpoints so each spring can compress alone.
function suspension({ quad, loft, rim, body, axis }, tip, side, front, k, base, accent, detail) {
  const z = front ? .88 : -.88
  const joint = body(side * .95, .84, z)
  const hub = tip(0, .17, z, 0)
  const bar = (x, h) => body(side * .92, .41 + h, z + x)
  const foot = (x, h) => tip(.085, .22 + h, z + .61 * x, 0)
  const a = bar(-.36, 0), b = bar(.36, 0), c = foot(.36, 0), d = foot(-.36, 0)
  quad(a, b, c, d, base, -5, field, 1, axis(side * .24, 1, 0))
  quad(a, d, foot(-.36, -.095), bar(-.36, -.095), steel, -5, field, 1, axis(side * .26, 0, -1))
  quad(b, c, foot(.36, -.095), bar(.36, -.095), steel, -5, field, 1, axis(side * .26, 0, 1))
  if (!detail) {
    quad(
      body(side, .84, z - .12), body(side, .84, z + .12), tip(.1, .15, z + .12, 0),
      tip(.1, .15, z - .12, 0), accent, -5, field, 1, axis(side, .8, 0)
    )
    quad(joint, body(side * 1.13, .84, z), tip(.15, .15, z, 0), hub,
      chrome, -5, field, 1, axis(0, .19, -1))
    return
  }
  const circle = rim(8)
  const interpolate = (t, index) => hub[index] + (joint[index] - hub[index]) * t
  const vertex = (corner, t, radius, i) => {
    const a = circle[i][0], b = circle[i][1]
    const n = axis(side * .78 * a, .73 * a, b)
    for (let j = 0; j < 3; j++) n[j] = interpolate(t, j) + n[j] * radius * k
    corner.p = n
    corner.n = axis(side * .78 * a, .73 * a, b)
  }
  const damper = [
    [0, 0, .154], [sole, .135, .154], [steel, .183, .124],
    [chrome, .19, .063], [chrome, .64, .063], [sole, .67, .111],
    [base, .93, .111], [chrome, .94, .165], [steel, 1.035, .165],
  ]
  loft(quad, 8, damper, (corner, _, row, i) => vertex(corner, row[1], row[2], i))
  loft(quad, 32, [[0, 0], [accent, .044]], (corner, u, row, i) =>
    vertex(corner, .18 + u * .63 + row[1], .144, i % 8))
}

export function runners(draw, p, k, base, accent, detail, far) {
  const { quad, billboard, point, axis, loft } = draw
  const rail = far ? distant : detail ? rocker : simple
  const section = detail ? [
    [0, -1, 0, -.73, -.48], [sole, -.96, .072, -1, .02],
    [chrome, -.88, .123, -.83, .62], [base, -.51, .147, -.12, 1],
    [accent, -.25, .151, 0, 1], [base, .36, .151, 0, 1],
    [chrome, .47, .148, 0, 1], [base, .83, .127, .3, 1],
    [edge, .975, .088, .87, .63], [sole, 1, 0, 1, -.28],
    [steel, -1, 0, 0, -1],
  ] : [
    [0, -1, 0, -1, 0], [steel, -.9, .121, -.47, .86],
    [base, .31, .145, 0, 1], [accent, .87, .128, .38, 1],
    [edge, 1, 0, 1, .17],
  ]
  const extend = extension(k)
  const carve = k * flex(p.steer, p.slide)
  const drop = .25 * (1 - smooth(k / skiContact))
  for (const side of sides) {
    // Roll onto the inside steel edge. Lift the other side by the
    // difference in height rather than rotating through the snow.
    const tip = (u, h, z, kick, width = rocker[3][1]) => point(
      side * (skiTrack(k) + k * u) + (z - heel) * carve,
      drop + k * (kick + h + width * Math.abs(carve) - side * u * carve),
      z * extend
    )
    loft(quad, rail.length - 1, section, (corner, _, row, i) => {
      const x = row[1], h = row[2], nx = row[3], ny = row[4]
      const z = rail[i][0], w = rail[i][1], kick = rail[i][2], slope = rail[i][3]
      corner.p = tip(w * x, h, z, kick, w)
      corner.n = axis(side * nx + carve * ny, ny, -ny * slope - nx * side * carve)
    })
    const tail = (x, h) => tip(x, h, rocker[0][0], rocker[0][2])
    quad(tail(-.26, 0), tail(.26, 0), tail(.23, .133), tail(-.23, .133),
      sole, -5, field, 1, axis(0, .21, -1))
    if (far) continue
    for (const front of [false, true]) suspension(draw, tip, side, front, k, base, accent, detail)
    const light = p.brake > .17 ? 0xff3422 : edge
    const lens = tail(0, .075)
    billboard(lens, .42 * k, .087 * k, field, light, .97, -4)
    billboard(lens, 1.03 * k, .44 * k, field, light, p.boost ? .95 : .61, -9)
  }
}
