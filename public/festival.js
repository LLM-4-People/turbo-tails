import { sides, tau as circle } from './math.js'
import { reserved } from './exposure.js'
import { clamp, mod, roadHalfWidth, hoverHeight } from './track.js'

const white = 0xffffff,
  gold = 0xffb112,
  aqua = 0x43ffff,
  pink = 0xff4db9
const routes = [
  [229, 563, 852],
  [120, 571, 1128],
  [94, 738],
  [220, 594, 1132],
  [129, 737, 1314],
  [255, 852, 1426],
]

// Chase one crest or shower per lap. Its position, speed, handedness and
// colour are shared by both cameras. Nothing is triggered by camera entry.
export function festival(draw, world, w, p, t) {
  const { length } = w.track
  const origin = p.d + 105
  const first = Math.max(0, Math.floor((world.orbit ? world.start : origin) / length))
  const last = Math.min(w.laps - 1, Math.floor((world.orbit ? world.end : origin) / length))
  for (let lap = first; lap <= last; lap++) festivalLap(draw, world, w, p, t, lap)
}

function festivalLap(draw, world, w, p, t, lap) {
  const { id, length } = w.track
  const path = routes[id]
  const index = mod(w.seed + lap, path.length)
  let d = path[index] + lap * length
  for(let i=1;i<path.length&&reserved(w.track,d,85,6);i++) d=path[(index+i)%path.length]+lap*length
  if(reserved(w.track,d,85,6)) return
  if ((!world.orbit && p.d > d + 105) || !draw.distance(d - p.d, 203)) return
  const phase = mod(w.seed, 479) + lap * 43
  const side = phase % 2 ? 1 : -1
  const { at } = world
  const { quad, billboard } = draw
  if (id === 0) {
    // Curl a pair of breaking waves from the outer shore. The two lips
    // cast a rippling tunnel shadow, with a sky opening down its spine.
    const n = world.compact ? 12 : 21
    const m = world.compact ? 7 : 11
    for (const s of sides) {
      let last
      for (let i = 0; i <= n; i++) {
        const k = i / n
        const z = d + 66 * k
        const swell = Math.pow(Math.sin(k * Math.PI), 0.58)
        const beat = 0.86 + 0.14 * Math.sin(0.124 * z + t * 0.042 + s * phase)
        const row = []
        for (let j = 0; j <= m; j++) {
          const f = j / m
          const a = f * 1.94
          const x =
            s *
            (10.24 +
              Math.cos(a) * 4.1 * (1 - f) -
              Math.pow(f, 3) * swell * beat * (s === side ? 10.68 : 7.45))
          const h =
            -0.47 +
            (Math.sin(a) * 11.5 + f * 3.4) * swell * beat +
            f * 0.45 * Math.cos(z * 1.24 + phase + t * 0.09)
          row.push(at(z, x, h))
          if (i && j)
            quad(last[j - 1], row[j - 1], row[j], last[j], white, -20, [
              ((i - 1) * 66) / n,
              (j - 1) / m,
              (i * 66) / n,
              f,
            ])
        }
        last = row
        if (i > 0 && i < n) {
          const tip = row[m]
          for (let j = 0; j < 6; j++) {
            const f = mod(t * 0.016 + j * 0.276 + i * 0.72, 1)
            const a = 0.28 + f * 0.74
            const q = [tip[0] - s * f * 1.6, tip[1] + Math.sin(f * Math.PI) * 1.9, tip[2] + j * 0.49]
            billboard(q, a, a * 0.86, undefined, j % 2 ? aqua : white, (1 - f) * 0.94, -4)
          }
        }
      }
    }
    for (let i = 0; i < 3; i++) {
      const f = mod(t * 0.005 + phase + i * 0.117, 1)
      const y = 4 * f * (1 - f)
      if (y > 0.1)
        billboard(
          at(d + 42 + 6 * i, (f - 0.5) * 43 * side, y * (21 - i) - 3),
          side * 7,
          7,
          draw.atlas.life[2],
          white,
          1,
          -2,
          side * (0.5 - f) * 3.7
        )
    }
  } else if (id === 1 || id === 4) {
    // Dust rises after each ballistic impact; fragments land behind the
    // safety rail. Only the rolling rocks on the road can hit a racer.
    const ember = id === 4
    const dust = ember ? 0xe06755 : 0xffcc86
    for (let i = 0; i < (world.compact ? 17 : 31); i++) {
      const f = mod((t + phase) * (0.005 + 0.0015 * Math.cos(i)) + i * 0.618, 1)
      const s = i % 3 ? side : -side
      const z = d + 6 + i * 2.41
      const r = 0.36 + 1.25 * Math.abs(Math.cos(i * 21))
      const base = 11.2 + r + Math.cos(i) * 0.9
      if (f < 0.68) {
        const v = f / 0.68
        const x = base + 7 * (1 - v)
        const h = 28 * (1 - v * v) + r
        const q = at(z, x * s, h)
        billboard(
          q,
          r * 2.84,
          r * 2.84,
          draw.atlas.icons.rock,
          ember ? 0xff6549 : 0xffdec3,
          1,
          -2,
          t * 0.066 + i
        )
        if (ember) billboard(q, r * 5, r * 9, undefined, 0xff5212, 0.95, -9)
        else billboard(at(z, s * x, h + 2), r * 4, r * 7, undefined, dust, 0.27, -4)
      } else {
        const v = (f - 0.68) / 0.32
        const x = base + 4 * v
        billboard(at(z, s * x, 1 + v * 4), 4 + v * 12, 2 + v * 8, undefined, dust, (1 - v) * 0.73, -4)
        for (let k = -2; k <= 2; k++) {
          const point = at(
            z + v * k * 3,
            s * (x + v * k * 1.6),
            Math.sin(v * Math.PI) * (0.92 + Math.abs(k) * 1.4)
          )
          billboard(point, 0.22, 0.63, undefined, ember ? gold : 0xb55f38, 1 - v, -4, k)
        }
      }
      if (i % 4 === 0)
        billboard(at(z, s * 10, 1.7), 12, 5, undefined, dust, 0.38 + 0.11 * Math.sin(t * 0.036 + i), -4)
    }
  } else {
    // The capsule train passes underneath these blossoms in the city.
    // On the fjord they become cool aurora sparks; in the forest, spores.
    const colors =
      id === 2
        ? [pink, aqua, 0xffba38, white]
        : id === 3
          ? [aqua, 0x4cff9d, 0x339bff]
          : [gold, 0xff72cc, 0x91ff4a]
    for (let j = 0; j < 5; j++) {
      const f = mod(t * 0.009 + phase * 0.021 + j * 0.34, 1)
      const x = (j % 2 ? -1 : 1) * (5 + 8 * j)
      const z = d + 34 + j * 11
      const h = 16 + 6 * Math.cos(j * 2 + phase)
      const size = (0.58 + f * 0.69) * (1 - (1 - f) ** 4) * (j + 9)
      const color = colors[(j + index) % colors.length]
      const q = at(z, x, h)
      billboard(q, 22, 22, undefined, color, (1 - f) ** 3, -9)
      const n = world.compact ? 24 : 58
      for (let i = 0; i < n; i++) {
        const a = i * 2.4
        const u = Math.cos(a),
          v = Math.sin(a)
        const r = size * (0.77 + 0.21 * Math.sin(i * 12.49))
        const pos = at(z + Math.sin(i * 12) * r * 0.52, x + u * r, h + v * r - 6 * f * f)
        const fade = 1 - f * f
        billboard(
          pos,
          0.22,
          (1 - f) * 2.1 + 0.31,
          undefined,
          i % 4 ? color : white,
          fade,
          -4,
          a - Math.PI / 2
        )
        if (i % 3 === 0) billboard(pos, 1.9, 1.9, undefined, color, fade, -9)
      }
    }
  }
}

// Effects stay attached to the driver whose state produced them, including
// distant rivals and online players. Simulation timers also drive their fade.
export function reactions({ billboard, quad, atlas }, { at }, p, t, flashes = true) {
  const x = p.x * roadHalfWidth
  const age = t - p.stamp
  const lift = hoverHeight(p)
  const point = (u, h, z = 0) => at(p.d + z, x + u, h + lift)
  const ring = (r, y, col, a, offset = 0) => {
    const step = circle / 28
    const rim = (angle, dy) => point(Math.sin(angle) * r, y + dy, Math.cos(angle) * r + offset)
    for (let i = 0; i < 28; i++) {
      const b = step * i,
        c = b + step
      quad(rim(b, 0), rim(c, 0), rim(c, 0.17), rim(b, 0.17), col, -1, undefined, a)
    }
  }
  if (p.stun || p.storm || p.frost) {
    const col = p.storm ? 0xffdc60 : p.frost ? 0xaefcff : gold
    for (let i = 0; i < 7; i++) {
      const a = t * 0.113 + (i * circle) / 7
      const y = p.stun ? 3.25 + Math.sin(a * 3) * 0.27 : p.storm ? 1.9 + Math.sin(a * 5) : 0.41
      const pointOnRing = point(Math.cos(a) * 1.73, y, Math.sin(a) * 1.63)
      if (p.stun) billboard(pointOnRing, 0.64, 0.64, atlas.icons.star, white, 1, -2, Math.sin(a) * 0.37)
      else billboard(pointOnRing, 0.145, 0.72, undefined, col, 0.91, -4, Math.sin(a) * 0.55)
      billboard(pointOnRing, 1.33, 1.33, undefined, col, 0.78, -9)
    }
  }
  if (p.magnet) {
    for (const s of sides) {
      const a = s * (t * 0.082 + 1.57)
      const q = point(1.92 * Math.cos(a), 1.1 + Math.sin(a * 2) * 0.48, 1.58 * Math.sin(a))
      billboard(q, 0.38, 0.38, undefined, s > 0 ? 0xff4377 : aqua, 1, -4)
      billboard(q, 2.1, 2.1, undefined, s > 0 ? 0xff2864 : 0x0aacff, 0.94, -9)
    }
  }
  if (p.trail) {
    const path = (z, u) =>
      at(
        p.d - z,
        x + u + 0.37 * Math.sin(z * 0.39 + t * 0.026),
        0.18 + Math.cos(z * 0.35 + t * 0.091) * 0.081
      )
    for (let i = 0; i < 5; i++) {
      const u = (i - 2.5) * 0.54
      for (let z = 1; z < 25; z += 2)
        quad(
          path(z, u),
          path(z, u + 0.58),
          path(z + 2, u + 0.58),
          path(z + 2, u),
          [0xff196a, gold, 0x33ff7b, aqua, 0x685cff][i],
          -1,
          undefined,
          0.623 * (1 - z / 26) * clamp(p.trail / 19, 0, 1)
        )
    }
  }
  if (age < 0 || age >= 32) return
  const f = age / 32
  const guard = p.fx === 'guard'
  if (p.fx === 'shock' || guard || p.fx === 'storm') {
    const r = guard ? 2 + f : 1.55 + f * 8.7
    const col = guard ? aqua : p.fx === 'storm' ? gold : 0xe259ff
    ring(r, 0.39 + f * 1.18, col, 0.63 * (1 - f * f))
    ring(r * 0.91, 0.16, white, 0.61 * (1 - f))
    if (flashes) billboard(point(0, 1.24), r * 2.8, r * 2, undefined, col, 0.91 * (1 - f), -9)
  }
  if (flashes && p.fx === 'slow') {
    for (const s of sides) {
      let prev = point(0, 1)
      for (let i = 1; i < 11; i++) {
        const q = point(Math.sin(i * 24 + t * 0.6) * 0.45 + i * 0.27 * s, 1 + i * 1.12, 0)
        const edge = (p) => [p[0] + 0.25, p[1], p[2]]
        quad(prev, edge(prev), edge(q), q, 0xfff8a3, -1, undefined, 1 - f)
        billboard(q, 2, 2, undefined, 0xff65ec, 1 - f, -9)
        prev = q
      }
    }
  }
}

// The pilot sees the same centre and opening that the simulation tests.
// A solid gold lip, chasing enamel strips and flying sparks frame the gap.
export function gate({ quad, billboard }, { at, frame, compact }, o, t) {
  const portal = o.type === 'portal'
  const x = o.x * roadHalfWidth
  const { d } = o,
    y = portal ? 1.76 : o.y
  const hot = portal ? 0xfb55ff : o.index === 2 ? 0xff611a : gold
  const light = portal ? 0x7433ff : 0xffdf13
  const r = portal ? 1.95 : 2.31
  const center = at(d, x, y)
  const near = center[2] < 48
  const steps = near && !compact ? 48 : 24
  const f = frame(d)
  const angle = t * 0.033 + d
  const pt = (a, v, z = 0) => [
    center[0] + v * Math.cos(a) * f.c + z * f.s,
    center[1] + v * Math.sin(a),
    center[2] - v * Math.cos(a) * f.s + z * f.c,
  ]
  const normal = (a, h, z) => [
    h * f.c * Math.cos(a) + f.s * z,
    h * Math.sin(a),
    -f.s * h * Math.cos(a) + f.c * z,
  ]
  const spark = (q, k, col) => billboard(q, k, k, undefined, col, 0.78, -9)
  for (let i = 0; i < steps; i++) {
    const a = angle + (circle * i) / steps,
      b = angle + (circle * (i + 1)) / steps
    const band = (u, z, v, w, c, n, h, g, j) => {
      const paint = n !== undefined
      quad(
        pt(a, u, z),
        pt(b, u, z),
        pt(b, v, w),
        pt(a, v, w),
        c,
        paint ? -5 : -1,
        undefined,
        1,
        paint ? normal(a, n, h) : undefined,
        paint ? normal(b, n, h) : undefined,
        paint ? normal(b, g, j) : undefined,
        paint ? normal(a, g, j) : undefined
      )
    }
    band(r - 0.19, 0.09, r - 0.045, -0.16, hot, -1, 0, -0.2, -1)
    band(r - 0.045, -0.16, r + 0.066, -0.16, white)
    band(r + 0.066, -0.16, r + 0.22, 0.09, light, 0.2, -1, 1, 0)
    if (i % 6 < 4) band(r + 0.27, 0.03, r + 0.35, 0.03, i % 6 === 0 ? white : hot)
    if (i % 3 === 0) spark(pt(a, r, -0.22), 2.1, hot)
    if (near && !(i % 2)) {
      const k = mod(t * 0.018 + i * 0.381, 1)
      const q = pt(a, r + 0.51 + k * 0.91, 0.15 - 3 * k)
      billboard(q, 0.085, 0.34, undefined, i % 4 ? white : light, 1 - k, -4, a)
    }
  }
  if (!portal) {
    for (const s of sides) {
      for (let i = 0; i < 3; i++) {
        const y0 = y + 0.42 - i * 0.47
        const chevron = (u, v) => at(d, x + s * u, y0 + v)
        quad(
          chevron(0.69, -0.22),
          chevron(0.69, -0.01),
          chevron(0, 0.41),
          chevron(0, 0.2),
          i === 0 ? white : light,
          -1,
          undefined,
          0.59
        )
      }
    }
  }
  const pad = (u, v) => at(d + v, x + u, 0.084)
  quad(pad(-2.4, -1.1), pad(2.4, -1.1), pad(2.4, 1.1), pad(-2.4, 1.1), light, -4, undefined, 0.53)
  spark(center, 8.1, hot)
}
