import { roadHalfWidth, sight } from './track.js'
import { guardRail } from './environment.js'
import { rescueTicks, reformTick } from './branches.js'
import { mod, smooth, sides } from './math.js'
import { unitRing } from './mesh.js'
import { perilAt, perilEdge } from './perils.js'

const { sin, cos } = Math
const white = 0xffffff
const markers = [30, 6]
// Reuse the sea, rock, ice, grass, lava and atmospheric materials. The
// rim follows the same race clock as the collision boundary.
const surfaces = {
  surge: { floor: 0x47e1ff, material: 3, rim: 0x88ffff, mist: 0xe3fffd },
  slide: { floor: 0xff9563, material: 4, rim: 0xffac48, mist: 0xffca92 },
  arc: { floor: 0x422372, material: -1, rim: 0xff72ee, mist: 0x7dceff },
  floe: { floor: 0x2958a6, material: 3, rim: 0xc1f9ff, mist: 0xd0f9ff },
  lava: { floor: 0xff9350, material: 11, rim: 0xffef92, mist: 0xff5824 },
  roots: { floor: 0x70485c, material: 6, rim: 0xd2ff48, mist: 0xe2ff83 },
}

// Directional beacons clipped to the top of the guard rail. Arrowheads
// point away from the approaching hazard, in the same direction as the HUD.
function beacon({ quad, billboard }, at, d, side, t) {
  const pt = (x, y, off = 0) => at(d - off, side * (guardRail + 0.4 - x), y)
  const panel = (a, b, low, high, color, off) =>
    quad(pt(a, low, off), pt(b, low, off), pt(b, high, off), pt(a, high, off), color)
  panel(-0.14, 0.14, 0.61, 2.89, 0x283559)
  panel(-0.045, 0.045, 0.85, 2.65, 0xf5edf5, 0.03)
  panel(-1.51, 1.51, 2.2, 3.92, 0xff6a31)
  panel(-1.43, 1.43, 2.29, 3.83, 0x170e31, 0.035)
  for (const x of [-1.16, -0.33, 0.5]) {
    const arrow = (u, y) => pt(x + u, 3.06 + y, 0.075)
    for (const s of sides) {
      quad(arrow(0, s * 0.57), arrow(0.33, s * 0.57), arrow(0.76, 0), arrow(0.43, 0), 0xffef7e)
    }
  }
  const lamp = pt(0, 4, 0.05)
  billboard(lamp, 0.49, 0.32, undefined, 0xffefba, 1, -4)
  billboard(lamp, 4.4, 3.1, undefined, 0xff5321, 0.72 + 0.25 * sin(t * 0.087 + d), -9)
}

// Scoured plates tilt up from the moving bed and settle back into it.
// A second bevel catches the light on the ice and the basalt crust.
const ring = unitRing(6)
function plate(quad, at, d, x, radius, h, t, type) {
  const ice = type === 'floe'
  const hot = type === 'lava'
  const tilt = 0.34 * sin(d + t * 0.021)
  const center = at(d, x, 0.1 + h)
  const shadow = (u, v) => at(d + 1.62 * radius * v, x + 1.62 * radius * u, 0.073)
  quad(shadow(-1, -1), shadow(1, -1), shadow(1, 1), shadow(-1, 1), 0x18092e, -4, undefined, 0.66)
  let last
  for (const [cx, cz] of ring) {
    const r = radius * (0.89 + 0.1 * sin(6 * cx + 4 * cz + d))
    const ht = 0.095 + h * (0.78 + tilt * cx + 0.1 * cz)
    const lip = at(d + r * cz, x + r * cx, ht)
    const face = at(d + r * cz * 0.81, x + r * cx * 0.81, ht + 0.095)
    const foot = at(d + r * cz * 1.1, x + r * cx * 1.1, 0.01)
    if (last) {
      const [a, b, c, u, v] = last
      const n = [(cx + u) / 2, 0.28, (cz + v) / 2]
      quad(a, foot, lip, b, ice ? 0x2ebfea : hot ? 0xcf3217 : 0x9c534a, -16, undefined, 1, n)
      quad(b, lip, face, c, ice ? 0xebffff : hot ? 0x742e38 : 0xf6976b, -16, undefined, 1, [n[0], 0.84, n[2]])
      quad(c, face, center, center, ice ? 0xb5efff : hot ? 0x44233b : 0xca6345, -16)
    }
    last = [foot, lip, face, cx, cz]
  }
}

// Use the existing waterfall shader to carry incandescent streaks across
// the entire crest. Sample identical coordinates at adjoining road rows.
const hotSpot = (d, r) => [d * .24, r + sin(.77 * d), -r]

// Both wave profiles collapse to pavement level at either end.
function breaker(quad, at, z, side, near, far, t, hot) {
  function profile(d, edge) {
    const h = smooth((roadHalfWidth - edge) / 3) * (0.95 + 0.49 * sin(d * 0.4 - t * 0.051))
    const pt = (x, y) => at(d, side * Math.min(7.98, edge + x * h), 0.09 + y * h)
    if (hot) return [pt(0.24, 0), pt(0.56, 0.31), pt(1.12, 0.41), pt(2.18, 0)]
    return [pt(0.12, 0), pt(0.48, 0.5), pt(0.28, 0.94), pt(0.65, 1.1), pt(1.77, 0)]
  }
  const a = profile(z, near)
  const b = profile(z + 3, far)
  for (let i = 1; i < a.length; i++) {
    if (hot) {
      quad(a[i-1],b[i-1],b[i],a[i],white,-43,undefined,1,
        hotSpot(z, i-1), hotSpot(z+3, i-1), hotSpot(z+3, i), hotSpot(z, i))
    }
    else quad(a[i-1], b[i-1], b[i], a[i], white, -20, [z, (i - 1) / 3, z + 3, i === 4 ? 0 : i / 3])
  }
}

// A tapering vine is swept along a curling spine. Thick bark darkens
// underneath and luminous buds grow at the bases of the thorns.
function vine({ quad, billboard }, at, d, side, edge, t) {
  let previous
  for (let i = 0; i <= 10; i++) {
    const u = i / 10
    const arch = sin(Math.PI * u)
    const curl = sin(10 * u + d + 0.037 * t)
    const radius = 0.12 + 0.31 * u
    const x = side * (edge + 0.32 + (8.77 - edge) * u)
    const y = arch * (0.89 + 0.51 * curl) + 0.2 * u
    const z = d + arch * curl
    const pt = (h, off = 0) => at(z + off, x, y + h)
    const row = ring.map(([a, b]) => pt(a * radius, b * radius))
    if (previous) {
      for (let j = 1; j < row.length; j++) {
        const [a,b] = ring[j]
        const shade = j === 6 ? 0x85b52f : j < 3 ? 0x314e32 : 0x513049
        quad(previous[j - 1], row[j - 1], row[j], previous[j], shade, -16, undefined, 1, [0, a, b])
      }
      if (i % 2) {
        const point = at(z + 0.1, x - 0.22 * side, y + radius + 0.46)
        quad(previous[0], row[0], point, point, 0xffca66)
        quad(row[0], row[5], point, point, 0xff7e4b)
        if (i === 3 || i === 7) billboard(row[0], 1.72, 1.26, undefined, 0xd8ff4d, 0.74, -9)
      }
    }
    previous = row
  }
}

function discharge({ quad, billboard }, at, d, side, edge, t) {
  const pole = (x, y) => at(d, side * x, y)
  quad(pole(8.65, 0), pole(8.89, 0), pole(8.89, 1.43), pole(8.65, 1.43), 0x342366)
  billboard(pole(8.77, 1.39), 0.62, 0.62, undefined, white, 1, -4)
  let previous
  for (let i = 0; i <= 13; i++) {
    const u = i / 13
    const arch = sin(Math.PI * u)
    const x = side * (edge + 0.32 + (8.45 - edge) * u)
    const y = 0.12 + 1.27 * u + arch * (1.07 + 0.53 * sin(i * 27 + d + t * 0.12))
    const z = d + arch * sin(10 * u + d + 0.037 * t)
    const pt = h => at(z, x, y + h)
    const row = [pt(-0.09), pt(-0.033), pt(0.033), pt(0.09)]
    if (previous) {
      for (let j = 1; j < 4; j++) {
        const tint = j === 2 ? 0xfff4ff : j === 1 ? 0xbd51ff : 0x52e5ff
        quad(previous[j - 1], row[j - 1], row[j], previous[j], tint)
      }
    }
    if (i % 3 === 1) billboard(pt(0), 2.4, 1.7, undefined, 0xf744ff, 0.69, -9)
    previous = row
  }
}

// Ejected droplets and embers follow short ballistic arcs from the bed.
// Reconstruct from seed and tick so replay and split-screen share the spray.
function spray({ billboard }, at, d, x, phase, color, t, high) {
  const u = mod(t * (high ? 0.013 : 0.022) + phase, 1)
  const h = 4 * u * (1 - u) * (high ? 3.4 : 1.6)
  const pos = at(d + (u - 0.5) * 1.45, x + u * sin(phase * 44), 0.1 + h)
  billboard(pos, 0.12, 0.29, undefined, color, 1 - u * 0.47, -4, 0.31 * sin(phase * 44))
  if (high) billboard(pos, 1.34, 1.4, undefined, 0xff7324, 0.8 * (1 - u), -9)
}

// Lava fountains tilt toward the moving crest. The column thins and
// breaks into drops as it rises, all on the hazardous side of the rim.
function vent({ quad, billboard }, at, d, side, edge, phase, t) {
  const beat = phase + t*.037
  const height = 1.5 + 3.53 * sin(beat) ** 4
  const jet = (u, x = 0, z = 0) => at(
    d + z + .69 * u * sin(phase),
    side * (6.89 + x - (5.42 - edge) * u),
    .032 + height * 4 * u * (1 - u)
  )
  let last
  for (let i = 0; i <= 6; i++) {
    const u = i * .064
    const r = (.31 + .42 * sin(beat*2 - i)**2 + .15 * sin(phase + i)) * (1 - i / 7)
    const row = ring.map(([x,z],j) => {
      if (i === 6) return jet(u)
      const pulse = sin(1.87*(j%6) - i*.67 + beat*3)
      return jet(u + pulse*u*.12, x*r + .14*pulse, z*r)
    })
    if (i%2) billboard(jet(u,0,-r), 4.2, 3.1, undefined, 0xff8b28, .79, -9)
    if (last) for (let j = 1; j < row.length; j++) {
      quad(last[j-1], last[j], row[j], row[j-1], white, -43, undefined, 1,
        [j-1, i, 0], [j, i, 0], [j, i+1, 0], [j-1, i+1, 0])
    }
    last = row
  }
  for (let i = 0; i < 8; i++) {
    const u = mod(i * .38 + phase + t * .012, .7) + .3
    const r = .14 + .15 * sin(i) ** 2
    const pos = jet(u, .77 * sin(i * 5), .77 * cos(i))
    billboard(pos, r, r*(1+5*Math.abs(u-.5)), undefined, 0xffec88, 1, -4, side*.37)
    billboard(pos, 1.62, 1.62, undefined, 0xff7419, .86, -9)
  }
}

function detail(draw, world, f, z, near, far, biome, t) {
  const { quad, billboard } = draw
  const { at, compact } = world
  const { side, kind } = f
  if (kind === 'surge' || kind === 'lava') breaker(quad, at, z, side, near, far, t, kind === 'lava')
  const d = z + 1.5
  const edge = (near + far) / 2
  const width = 7.96 - edge
  if (width < 2.3) return
  const wave = 0.5 + 0.5 * sin(d * 1.31 + f.phase + t * 0.042)
  const x = side * (edge + (0.31 + 0.28 * wave) * width)
  const odd = ((z - f.start) / 3) % 2
  if (kind === 'arc' || kind === 'roots') {
    const effect = kind === 'arc' ? discharge : vine
    if (odd) effect(draw, at, d, side, Math.max(near, far), t)
    return
  }
  if (kind === 'lava') {
    const stream = z <= f.end - 9 && (z - f.start) % (12 + 3 * f.shape) === 6
    if (stream) vent(draw, at, d, side, Math.max(near,far), d*.79+f.phase, t)
    const h = stream ? 3.45 : .82 + 1.95 * wave
    const pos = at(d, x, 0.08 + h * 0.5)
    billboard(pos, 2.02 + 0.87 * wave, h, undefined, white, 0.94, -18)
    billboard(pos, 4.2, 3.6, undefined, biome.mist, 0.62, -9)
    if (odd && !stream) plate(quad, at, d, side * (edge + width * 0.67), Math.min(width*.25,1.22), 0.19 + wave * 0.34, t, kind)
  } else if (kind === 'slide' || kind === 'floe') {
    const h = kind === 'floe' ? 0.26 + 0.44 * wave : 0.48 + 0.9 * wave
    plate(quad, at, d, x, Math.min(width * 0.25, 0.79 + wave * 0.54), h, t, kind)
    if (!compact && odd) plate(quad, at, d - 0.74, side * (edge + width * 0.81), 0.51, h * 0.44, t, kind)
    billboard(at(d, x, h * 0.82), 4.3, 2.1, undefined, biome.mist, 0.39, -17)
  }
  if (compact) return
  for (let i = 0; i < 3; i++) {
    spray(draw, at, d, x, d * 0.283 + i * 0.41, biome.rim, t, kind === 'lava')
  }
}

function impact(draw, world, r, f) {
  const elapsed = rescueTicks - r.rescue
  const age = elapsed / (rescueTicks - reformTick)
  const x = r.x * roadHalfWidth
  const biome = surfaces[f.kind]
  const pos = world.at(r.d, x, 0.4 + age * 2.2)
  draw.billboard(pos, 6.6, 4.4, undefined, biome.mist, 0.82 * (1 - age), -17)
  draw.billboard(pos, 8.5, 7.4, undefined, biome.rim, 0.66 * (1 - age) ** 2, -9)
  for (let i = 0; i < (world.compact ? 8 : 18); i++) {
    const phase = i * 2.4 + f.phase
    const radius = (2.4 + 2.7 * sin(i * 16) ** 2) * age
    const h = (7 + (i % 6) * 2) * age * (1 - age)
    const pt = world.at(r.d + radius * cos(phase), x + radius * sin(phase), 0.15 + h)
    if (f.kind === 'lava' && i%2) draw.billboard(pt, 2.42, 2.1, undefined, 0xff4d0b, 1-age, -9)
    draw.billboard(pt, 0.23, 0.57, undefined, biome.rim, 1 - age, -4, phase)
  }
}

export function drawPerils(draw, world, w, p, t) {
  // The camera can see the next lap while still passing the current surge.
  if (!w.track.perils) return
  const { start = p.d - 12, end = p.d + sight } = world
  for (const f of w.track.perils) {
    if (f && f.end > start && f.start < end + markers[0]) drawSection(draw, world, w, p, t, f, start)
  }
}

function drawSection(draw, world, w, p, t, f, start) {
  const { at } = world
  const { quad, distance } = draw
  const { side } = f
  const biome = surfaces[f.kind]
  const edge = d => perilEdge(f, d, w.tick) * roadHalfWidth
  for (const offset of markers) {
    const d = f.start - offset
    if (d > start && distance(d - p.d)) beacon(draw, at, d, side, t)
  }
  for (let z = f.start; z < f.end; z += 3) {
    if (z < start || !distance(z - p.d)) continue
    const near = edge(z)
    const far = edge(z + 3)
    // Offset the texture, never the geometry. The shader keeps the
    // ordinary weather lane on the road underneath the raised surface.
    const band = (a, b, c, d, h, tint, material = -1) =>
      quad(
        at(z, side * a, h), at(z, side * b, h),
        at(z + 3, side * c, h), at(z + 3, side * d, h),
        tint, material, [a + 18, z, b + 18, z + 3, d + 18, c + 18]
      )
    band(near, 7.98, 7.98, far, 0.065, biome.floor, biome.material)
    band(near - 0.13, near + 0.35, far + 0.35, far - 0.13, 0.078, 0x30122c)
    band(near, near + 0.25, far + 0.25, far, 0.09, biome.rim)
    if (distance(z - p.d, world.compact ? 113 : 147)) detail(draw, world, f, z, near, far, biome, t)
  }
  for (const r of w.players) {
    if (r.d < f.start || r.d > f.end || (!world.orbit && r.d <= p.d - 4) || !distance(r.d - p.d, 78)) continue
    if (r.rescue > reformTick) impact(draw, world, r, f)
    else if (r.exposure && !r.jump) {
      const x = r.x * roadHalfWidth + f.side * 0.93
      draw.billboard(at(r.d - 0.7, x, 0.42), 3.1, 2.1, undefined, biome.rim, r.exposure / 110, -9)
      for (let i = 0; i < 3; i++) spray(draw, at, r.d - 1, x, i * 0.34, biome.rim, t, false)
    }
  }
}

// Canvas fallback uses the same projected road-strip endpoints as WebGL.
export function paintPeril(c, a, b, track, tick) {
  const f = perilAt(track, a.d, markers[0])
  if (!f) return
  if (a.d < f.start) {
    if (!markers.includes(f.start - a.d)) return
    c.save()
    c.translate(a.x + f.side * a.s * (guardRail + 0.4), a.y)
    c.scale(-f.side * a.s, -a.s)
    c.fillStyle = '#20203d'
    c.fillRect(-0.12, 0.6, 0.24, 2.1)
    c.fillStyle = '#ff6a31'
    c.fillRect(-1.51, 2.2, 3.02, 1.72)
    c.fillStyle = '#170e31'
    c.fillRect(-1.43, 2.29, 2.86, 1.54)
    c.fillStyle = '#ffef7e'
    for (const x of [-1.16, -0.33, 0.5]) {
      c.beginPath()
      c.moveTo(x, 2.49)
      c.lineTo(x + 0.33, 2.49)
      c.lineTo(x + 0.76, 3.06)
      c.lineTo(x + 0.33, 3.63)
      c.lineTo(x, 3.63)
      c.lineTo(x + 0.43, 3.06)
      c.fill()
    }
    c.restore()
    return
  }
  const near = perilEdge(f, a.d, tick) * roadHalfWidth
  const far = perilEdge(f, b.d, tick) * roadHalfWidth
  const band = (x, y, color) => {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(a.x + f.side * a.s * near, a.y)
    c.lineTo(a.x + f.side * a.s * x, a.y)
    c.lineTo(b.x + f.side * b.s * y, b.y)
    c.lineTo(b.x + f.side * b.s * far, b.y)
    c.fill()
  }
  const paint = surfaces[f.kind]
  band(7.98, 7.98, '#' + paint.floor.toString(16).padStart(6, '0'))
  band(near + 0.6, far + 0.6, '#571737')
  band(near + 0.34, far + 0.34, a.d % 6 ? f.hue : '#fffcee')
}
