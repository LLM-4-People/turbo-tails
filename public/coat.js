import { breadth as faceWidth, cheek as snout, chin, smoothSkin } from './grin.js'
import { clamp as limit, smooth as ease, sides, tau } from './math.js'

const clamp = x => limit(x, 0, 1)
const spots = {
  8: [
    [0.166,0.4,0.0054],[0.183,0.418,0.0072],[0.188,0.384,0.004],
    [0.419,0.397,0.0071],[0.444,0.432,0.0096],[0.469,0.393,0.0053],
  ],
  9: [
    [0.197,0.521,0.0068],[0.214,0.53,0.0056],[0.205,0.554,0.0046],
    [0.355,0.477,0.011],[0.38,0.414,0.0086],[0.384,0.517,0.0075],
    [0.414,0.476,0.013],[0.443,0.518,0.007],[0.452,0.419,0.0095],
    [0.474,0.473,0.0096],[0.421,0.379,0.006],
  ],
  11: [
    [0.381,0.621,0.013],[0.417,0.654,0.0074],[0.419,0.544,0.017],
    [0.462,0.591,0.013],[0.446,0.457,0.0097],[0.393,0.414,0.0063],
  ],
}

// The forehead, eye masks and stripes share the same skin, even around a
// turning head. Bend the tiger's latitude rings into the rear chevrons.
export function coat(m) {
  const { id, p, mix, detail } = m
  const { fur, cream, shade } = p
  const { abs, sin, cos, PI } = Math
  const tiger = id === 4
  const bird = id === 6
  const smooth = smoothSkin(id)
  const flared = id === 3 || id === 7
  const ruff = [0.19, 0, 0, 0.213, 0.17, 0, 0.186, 0.235, 0, 0.079, 0, 0][id]
  const masked = id === 2 || bird
  const oval = (x, y) => clamp(1 - x * x - y * y)
  const width = [0.074, 0.11, 0.13, 0.073, 0.092, 0.105, 0.038, 0.082, 0, 0.025][id]
  const angle = (u) => {
    const a = (u - 0.5) * tau
    return a - (tiger ? (detail === 1 ? 0.05 : 0.12) * sin(3 * a) : 0.46 * sin(a))
  }

  const latitude = (v) => {
    const b = (v - 0.5) * PI
    return b - 0.14 * sin(2 * b)
  }
  const cx = id === 2 ? 0.478 : 0.42
  const cy = id === 2 ? 0.055 : -0.14
  const mask = (a, y) =>
    id === 2
      ? Math.hypot((a - cx + 0.58 * (y - cy)) / 0.368, (y - cy) / 0.3) - 1
      : Math.hypot((a - cx) / 0.512, (y - cy) / 0.465) - 1

  function shape(u, v) {
    let a = angle(u)
    let b = (v - 0.5) * PI
    if (tiger) {
      const d = PI - abs(a)
      const sweep = Math.min(1, d ** 1.5) * ease(3.75 * (1.206 - d))
      b -= 0.429 * sweep * cos(b) + 0.024 * sweep * sin(20 * PI * v) * clamp((v - 0.3) * 15)
      const x = abs(a)
      const side = ease((x - 0.43) * 3) * ease((1.7 - x) * 3)
      const f = clamp((v - 0.45) * 10)
      b +=
        side *
        clamp((0.5 - abs(v - 0.5)) / 0.45) *
        (0.45 * (x - 0.91) * f -
          (0.032 + 0.126 * sin(4.23 * x) + 0.131 * clamp((0.43 - v) * 12) * cos(4.65 * (x - 0.754))) *
            (1 - f))
    } else b = latitude(v)
    let y = 0.815 * sin(b)
    // Concentrate sample rings around the mask outline. This keeps the edge
    // sharp in profile without adding a separate layer above the fur.
    if (masked) {
      const r = mask(abs(a), y)
      const focus =
        0.72 * r * clamp(1 - 3 * r * r) ** 2 * clamp(abs(a) * 11) * clamp((0.799 - abs(y)) * 11)
      a += (Math.sign(a) * cx - a) * focus
      y += (cy - y) * focus
    }
    // The cheek tufts are folds of the skin itself so stripes and lighting
    // flow continuously across the roots, even in profile.
    let loft = 0
    if (ruff && y < 0.12 && y > -0.71 && abs(a) > 0.62) {
      const arc = abs(a)
      const center = bird ? 1.713 : tiger ? 1.379 : 1.501
      const roll = oval((arc - center) / (tiger ? 0.584 : 0.829), 0)
      const y0 = bird ? -0.316 : -0.238
      const t = (y - y0) / 0.336
      const span = oval(0, t)
      const flare = (flared ? 0.097 : 0.051) * sin(4.55 * (arc - 1.277)) + 0.068 * t
      const k = PI * (t * 3.5 - 0.24 + arc * 0.492)
      const peak = sin(k + 1.36 * t * t + 0.64 * sin(7 * arc + 2.3 * t))
      loft =
        roll ** 2 * span ** 0.86 * ruff * (1 + (bird ? 0.207 : tiger ? 0.182 : 0.246) * peak * roll)
      y += roll * span * (flare - 0.039)
      a += Math.sign(a) * roll ** 2 * span * (tiger ? 0.008 : 0.093 + 0.033 * peak)
    }
    const breadth = smooth ? faceWidth(id, y) : 0.87 + width * ease((-y - 0.1) * 2.55)
    const scale = Math.sqrt(1 - (y / 0.815) ** 2)
    // Twin cheek pads merge beneath the lower eyelids and frame the jaw.
    // Leave a channel on the centreline where the mouth opens.
    const c = cos(a)
    if (smooth && c > 0) {
      const x = breadth * scale * sin(a)
      return [x, y, snout(id, x, y)]
    }
    const cheek =
      bird || c <= 0
        ? 0
        : c ** 3 *
          ease((y + 0.77) * 3.7) *
          (0.056 * ease((-y - 0.214) * 3.7) + 0.074 * ease(abs(a) * 2.65) * ease((-y - 0.1) * 6.95))
    return [(breadth * scale + loft) * sin(a), y, (0.765 * scale + loft) * c + cheek]
  }

  function colour(u, v, x, y, z) {
    const a = abs(angle(u))
    const d = PI - a
    const eye = a - 0.442
    const temple = oval(eye * 2.3, (y - 0.04) * 3)
    const brow = oval(eye * 2.1, (y - 0.45) * 4.9)
    // Soft contact shadows where the ears and band meet the coat.
    const root = oval((a - 1.63) * 2.35, (y - 0.584) * 4.3)
    const bridge = oval((y - 0.258 - 0.13 * cos(a)) * 5.9, clamp(2.3 - 2 * a))
    let c = mix(fur, shade, 0.18 * temple + 0.19 * brow + 0.18 * root + 0.17 * bridge)
    if (!tiger && !bird) {
      const nape = oval(d, (y + 0.091 + 0.14 * d) * 3.8)
      c = mix(c, cream, 0.102 * nape)
    }
    if (smooth) {
      const mask = chin(id,p,mix,x,y)
      c = mix(c,mask,clamp(z*3.8))
      if (id === 8) {
        c = mix(c,0xf72660,0.62 * oval((a-0.753)*3.1,(y+0.199)*7.6))
        c = mix(c,shade,0.26 * ease(-z*1.5) * (1 + cos(8*a+4*y)) * ease(y+0.64))
      } else if (id === 10) {
        c = mix(c,shade,0.46*ease(0.47+y-z))
        c = mix(c,0x59caff,0.75*ease(5*(0.234-abs(y+0.457-0.25*d))))
      } else {
        c = mix(c,shade,0.41 * ease(0.27+2*y) + 0.23 * ease(-z*1.7))
        c = mix(c,0xff8942,0.74 * oval((a-0.891)*4.3,(y-0.027)*8.5))
      }
    } else if (masked) {
      const edge = bird
        ? 0.909 * ease((a - 0.62) * 5) * ease((-y - 0.01) * 8) * sin(y * 42 + 3 * a)
        : 0
      c = mix(c, id === 2 ? shade : cream, 0.53 + edge - 5 * mask(a, 0.815 * sin(latitude(v))))
    } else {
      const cheek =
        id === 3
          ? -0.17 - 0.42 * a * a
          : id === 5
            ? -0.147 + 0.139 * sin(1.6 * a) - 0.22 * ease((a - 1.35) * 1.5)
            : -0.184 + 0.138 * clamp(a * 1.2) - 0.39 * ease(a - (tiger ? 1.216 : 1.556))
      c = mix(c, cream, clamp((cheek - y) * 11 + 0.5) * clamp(1 + z * 2.4))
      if (id === 7) c = mix(c, cream, 0.49 * oval(a * 6, y * 3.4))
      if (id === 9) {
        c = mix(c, cream, 0.76 * ease(1.1 - abs(x)*8.6) * ease((0.38-y)*8) * clamp(z*4))
        c = mix(c, shade, 0.46 * ease(0.62-1.54*z) * ease(y+0.78))
      }
      if (id === 1 || id === 3) c = mix(c, 0xff7996, 0.25 * oval((a - 0.92) * 2, (y + 0.212) * 6))
    }
    if (tiger) {
      const ring = Math.round(10 * v)
      const gap = abs(10 * v - ring)
      if (ring >= 4 && ring <= 9 && gap < 0.26) {
        c = mix(c, shade, ease(1.51 - 4.9 * gap) * clamp((1.015 - d) * 6.5))
      }
      if (a > 1.96) {
        c = mix(c, shade, clamp((y - 0.04) * 3.7) * clamp(1.12 - d * 12))
      } else {
        const tuft = Math.min(a, abs(a - 0.346))
        const point = y - 0.04 - 0.58 * a
        c = mix(
          c,
          shade,
          Math.max(
            clamp(point * 10) * clamp(1.13 - tuft * 12),
            clamp((a - 0.435) * 3.1) * clamp((1.759 - a) * 5) * clamp(1.62 - 52 * abs(v - 0.45)),
            clamp((a - 0.677) * 4.7) * clamp((1.598 - a) * 4.8) * clamp(1.49 - 53 * abs(v - 0.35)),
            clamp((a - 0.627) * 6) * clamp((1.36 - a) * 4) * clamp(1.1 - 46 * abs(v - 0.55))
          )
        )
      }
    }
    // Each pole collapses to a single point, including its colour.
    return abs(y) > 0.8149 ? fur : mix(c, p.scarf, 0.22 * clamp(-1 - 2 * y))
  }

  m.patch(
    'head',
    smooth ? 'gloss' : 'fur',
    colour,
    (tiger ? [10, 32, 54] : ruff ? [18, 40, 60] : [18, 36, 56])[detail],
    (tiger ? [20, 40, 60] : ruff || smooth ? [12, 32, 46] : [12, 24, 36])[detail],
    shape,
    { wrapU: true, fixed: true }
  )
  if (id < 8 || !detail) return
  // Keep each birthmark on the exact surface sampled above. The same
  // longitude wraps around the back, where the markings identify a
  // driver from the chase camera.
  const fill = id === 11 ? mix(fur, shade, 0.97) : cream
  for (const s of sides) {
    const dye = (u, v) => shape(0.5 + s*u, v).map(c => c * (detail === 2 ? 1.009 : 1.017))
    if (id === 10) {
      for (let i = 0; i < 3; i++) {
        const line = []
        for (let j=0; j<=6; j++) {
          const t = j/6
          const u = 0.217 + 0.0155*i + 0.007*sin(PI*t)
          line.push([...dye(u,0.365+0.013*i+t*0.117),0.0145*sin(PI*t)])
        }
        m.tube('head','rubber',shade,line,{cols:7,steps:2})
      }
    } else {
      for (const [u, v, r] of spots[id]) {
        m.patch('head', smooth ? 'gloss' : 'fur', fill, 12, 3, (a, b) =>
          dye(u + r*b*cos(tau*a), v + 2.75*r*b*sin(tau*a)), { wrapU: true, flip: s > 0 })
      }
    }
  }
}
