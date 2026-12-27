import { bodyColor, buildBody, designs, alloy, ink, rubber as tyre, steel as metalTrim } from './bodywork.js'
import { createVehicle, paint, trim, rally, wheelWidth, wheelRadius, hubHeight } from './vehicle.js'
import { createKart } from './kart.js'
import { sculpt, materials } from './sculpt.js'
import { seatFrame, studioFrame, transform } from './joints.js'
import { occlude } from './contact-light.js'
import { smooth, sides as pair, tau } from './math.js'
import { resizeCanvas } from './programs.js'
import { chassisLift, frontTrack, rearTrack, frontAxle, rearAxle } from './chassis.js'

const steel = 0xc4d2e3,
  onyx = 0x120d20,
  chrome = 0xe7efff
const { cos, sin } = Math

const lamp = bodyColor('lamp', [0x8de9ff, 0x41edff, 0xffcc54, 0xfcffb7, 0xffde69, 0x56fbff, 0xffbd46, 0xbcff04])
const reach = [1.986, 2.17, 1.873, 2.02, 2.21, 2.172, 2.006, 2.199]
const hub = bodyColor('hub', [0xeaa637, 0x19a7cf, steel, 0xc921ec, steel, 0x0ec0d1, 0xc8902b, 0xb3e909])

// The turntable and free camera see the same sculpted nose and front
// arches. During a race the driver and chassis supply the moving parts.
function finish({ id: car, patch, ball, tube, mix }, race = false) {
  const truck = rally(car)
  const custom = designs[car]
  const wing = car === 4 || car === 8
  const retro = car === 0 || car === 3
  const color = paint[car],
    stripe = trim[car],
    lampColor = lamp[car]
  const seat = 0x19172a,
    inner = 0x282336,
    smoke = 0x35445e
  const panel = (fill, p, r, mat = 'gloss', opts = {}) =>
    ball('body', mat, fill, p, r, { cols: 18, rows: 10, ...opts })
  const line = (fill, points, mat = 'gloss', o = {}) =>
    tube('body', mat, fill, points, { cols: 8, steps: 2, ...o })
  const sample = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n))
  const hoop = (fill, p, r, thickness, mat = 'metal') =>
    line(
      fill,
      sample(20, (t) => {
        const [x, y, z] = p,
          [w, h, d] = r
        return [x + w * cos(t * tau), y + h * sin(t * tau), z + d * sin(t * tau), thickness]
      }).slice(0, -1),
      mat,
      { closed: true, steps: 1 }
    )

  // A continuous curved bonnet, shut line and grille. The stripe follows
  // the same surface so there is no swimming as the camera comes around.
  const width = truck ? 1.21 : wing ? 0.62 : 1.24
  const length = reach[car]
  const half = truck ? 0.61 : wing ? 0.537 : 0.566
  function nose(u, v, raise = 0) {
    const a = v * Math.PI,
      fore = sin(a),
      edge = Math.abs(u)
    const arc = Math.max(0, 1 - edge ** (truck ? 4 : retro ? 3 : 2))
    const taper = 1 - (wing ? 0.72 : truck ? 0.13 : retro ? 0.14 : 0.33) * fore ** 4
    const bulge = 1 + (retro ? 0.15 : 0.276) * sin(u * Math.PI) ** 4
    const w = wing ? 1 - 0.65 * fore ** 2.74 : 1
    const y =
      half * (1.19 + cos(a) * arc ** 0.52 * taper * bulge) -
      (wing ? 0.42 : truck ? 0.04 : 0.096) * fore
    const cowl = 0.09 + 0.41 * (1 - edge ** 1.3)
    const z =
      cowl +
      (length - cowl) * fore ** (truck ? 0.59 : 0.67) * arc ** (truck ? 0.188 : retro ? 0.251 : 0.365)
    return [u * width * w, Math.max(0.131, y + cos(a) * raise), z + fore * raise]
  }
  const surface = (fill, n, k, point, mat = 'gloss') => patch('body', mat, fill, n, k, point)
  if (!custom) surface(color, 36, 22, (u, v) => nose(2 * u - 1, v))
  if (!custom && !truck) {
    const strip =
      car === 0
        ? 0.175
        : wing
          ? 0.228
          : car === 3
            ? 0.209
            : car === 5
              ? 0.12
              : car === 7
                ? 0.062
                : 0.071
    const inset = wing ? 0.155 : car === 7 ? 0.457 : car === 1 ? 0.309 : 0
    for (const s of pair)
      surface(stripe, 4, 16, (u, v) => nose(s * (inset + u * strip), v * 0.64, 0.013))
  } else if (!custom) {
    surface(car === 2 ? onyx : stripe, 8, 15, (u, v) => nose((u - 0.5) * 0.67, 0.47 * v, 0.014))
    panel(onyx, [0, 1.342, 1.06], [0.424, 0.084, 0.327], 'rubber')
    line(
      steel,
      [
        [-0.402, 1.33, 1.187, 0.027],
        [-0.342, 1.436, 0.958, 0.031],
        [0, 1.438, 0.96, 0.033],
        [0.342, 1.436, 0.958, 0.031],
        [0.402, 1.33, 1.187, 0.027],
      ],
      'metal'
    )
    for (const d of [0.94, 1.075, 1.21])
      line(
        smoke,
        [
          [-0.316, 1.406, d, 0.019],
          [0, 1.425, d, 0.015],
          [0.316, 1.406, d, 0.019],
        ],
        'rubber'
      )
  }
  if (!custom && !wing) {
    const grille = truck ? 0.58 : retro ? 0.444 : 0.245
    const edge = (t) => {
      const angle = t * tau
      const v = 0.595 + 0.081 * sin(angle)
      return [...nose(grille * cos(angle), v, 0.035), truck ? 0.035 : 0.029]
    }
    const rim = sample(32, edge).slice(0, -1)
    line(truck || retro ? steel : stripe, rim, truck || retro ? 'metal' : 'gloss', {
      closed: true,
      steps: 1,
    })
    surface(
      onyx,
      32,
      5,
      (u, v) => nose(grille * cos(u * tau) * v, 0.595 + 0.081 * v * sin(u * tau), 0.023),
      'rubber'
    )
    for (const s of [-1, 0, 1])
      line(
        smoke,
        sample(6, (t) => [
          ...nose(grille * (t * 2 - 1) * (s ? 0.83 : 0.96), 0.595 + s * 0.036, 0.029),
          0.008,
        ]),
        'rubber'
      )
  }

  // Upholstery, edge piping, gently dished steering rim and fairing.
  panel(onyx, [0, 1.047, -0.041], [0.883, 0.117, 0.684], 'rubber')
  // The driver's back is the focal point of the chase camera. Mould
  // the bucket around the upholstery, then route the shoulder belts
  // through two recessed alloy guides into the deck behind the driver.
  const shell = mix(color, steel, .18)
  panel(shell, [0, 1.36, -.51], [.639, .571, .229], 'gloss', { rot: [-.15, 0, 0] })
  panel(mix(onyx,shell,.3), [0, 1.72, -.53], [.448, .252, .187], 'leather')
  const ports = truck ? .358 : wing ? .292 : .321
  const edge = {cols:12,rows:6}
  panel(mix(onyx,color,.25), [0,1.391,-.589], [.548,.47,.188], 'leather')
  panel(steel,[0,1.648,-.728],[.203,.187,.067],'metal',edge)
  panel(onyx,[0,1.648,-.748],[.181,.163,.06],'rubber',edge)
  const binding = u => u===0 || u===1 ? mix(stripe,onyx,.66) : stripe
  for (const s of pair) {
    const x = s*ports
    panel(steel,[x,1.594,-.683],[.149,.083,.075],'metal',edge)
    panel(onyx,[x,1.594,-.724],[.113,.052,.056],'rubber',edge)
    surface(binding,4,6,(u,v)=>[
      x*(1+v*(truck ? -.29 : .22))+.156*(u-.5),
      1.592-.55*v,
      -.773-.034*sin(Math.PI*v)+.159*v*v+.014*(u-.5)**2,
    ],'velvet')
  }
  for (let j = 0; j < 4; j++)
    panel(
      inner,
      [0, 1.161 + j * 0.18, -0.29 - j * 0.022],
      [0.415 - j * 0.017, 0.125, 0.077],
      'leather'
    )
  for (const s of pair) {
    panel(seat, [s * 0.474, 1.345, -0.387], [0.152, 0.505, 0.224], 'leather', {
      rot: [-0.15, 0, s * 0.265],
    })
    line(stripe, [
      [s * 0.614, 1.01, -0.27, 0.013],
      [s * 0.546, 1.39, -0.209, 0.017],
      [s * 0.471, 1.678, -0.319, 0.019],
      [s * 0.322, 1.914, -0.48, 0.018],
      [0, 1.968, -0.51, 0.016],
    ])
  }
  if (!race) {
    line(
      onyx,
      [
        [0, 1.04, 0.723, 0.105],
        [0, 1.285, 0.511, 0.094],
        [0, 1.343, 0.323, 0.111],
      ],
      'rubber'
    )
    panel(onyx, [0, 1.3, 0.318], [0.251, 0.169, 0.167], 'rubber')
    if (!wing) {
      line(
        truck ? steel : color,
        sample(22, (t) => [
          0.8 * cos(t * Math.PI),
          1.077 + 0.21 * Number(truck),
          0.11 + 0.41 * sin(t * Math.PI),
          0.046,
        ]),
        truck ? 'metal' : 'gloss'
      )
    }
    hoop(onyx, [0, 1.338, 0.33], [0.437, 0.359, 0.103], 0.058, 'rubber')
    hoop(stripe, [0, 1.338, 0.33], [0.441, 0.363, 0.103], 0.015, 'gloss')
    for (const s of pair)
      line(
        steel,
        [
          [0, 1.334, 0.332, 0.069],
          [s * 0.173, 1.331, 0.341, 0.074],
          [s * 0.414, 1.36, 0.332, 0.041],
        ],
        'metal'
      )
    line(
      steel,
      [
        [0, 1.306, 0.349, 0.072],
        [0, 1.016, 0.221, 0.054],
      ],
      'metal'
    )
    panel(color, [0, 1.338, 0.391], [0.155, 0.121, 0.119])
  }
  if (!truck) {
    const glass = (u, v) => {
      const x = (u * 2 - 1) * (wing ? 0.51 : 0.705)
      if (custom) {
        const arch = 1 - 0.68 * x * x
        return [x * (1 - 0.24 * v), 1.027 + arch * v * 0.373, 0.922 - x * x * 0.668 - 0.231 * v]
      }
      return [
        x * (1 - 0.1 * v),
        0.98 - 0.12 * Number(wing) + (0.373 - 0.17 * x * x) * v,
        0.785 - 0.296 * x * x - 0.18 * v,
      ]
    }
    surface(custom ? 0x4d7299 : smoke, 18, 3, glass, 'lens')
    if (custom) {
      for (const s of pair) {
        line(steel, sample(7, (v) => [...glass(s > 0 ? 1 : 0, v), 0.013]), 'metal')
        line(0x9bd9ef, sample(8, (v) => {
          const [x, y, z] = glass(s > 0 ? 0.677 : 0.72, v)
          return [x, y, z + 0.007, 0.007 * sin(v * Math.PI)]
        }), 'light')
      }
    }
    line(
      steel,
      sample(11, (t) => [...glass(t, 1), 0.016]),
      'metal'
    )
    line(
      color,
      sample(11, (t) => [...glass(t, 0), 0.046])
    )
  } else if (!custom) {
    const arch = []
    for (const s of pair)
      arch.push(
        [s * 0.788, 1.1, -0.42, 0.063],
        [s * 0.704, 1.97, -0.523, 0.062],
        [s * 0.585, 2.082, -0.537, 0.062]
      )
    line(steel, [...arch.slice(0, 3), ...arch.slice(3).reverse()], 'metal')
    line(
      steel,
      [
        [-0.65, 0.219, 1.973, 0.074],
        [-0.72, 0.38, 2.103, 0.073],
        [0, 0.42, 2.162, 0.073],
        [0.72, 0.38, 2.103, 0.073],
        [0.65, 0.219, 1.973, 0.074],
      ],
      'metal'
    )
  }

  function finishPanel(s) {
    const at = (x, y, z, r) => [x * s, y, z, r]
    if (car === 1 || car === 7) {
      const tint = car === 1 ? lampColor : stripe
      const xx = rearTrack
      if (car === 1) {
        panel(color, [s * xx, 1.357, -0.201], [0.203, 0.199, 0.412])
        line(color, [
          [s * xx, 1.357, -0.281, 0.147],
          [s * (xx + 0.089), 1.779, -0.766, 0.056],
          [s * (xx + 0.176), 1.834, -0.922, 0.023],
        ])
      }
      const height = car === 1 ? 1.354 : 1.226,
        z = car === 1 ? 0.181 : 0.383
      panel(onyx, [s * xx, height, z], [0.178, 0.174, 0.079], 'rubber')
      hoop(steel, [s * xx, height, z + 0.031], [0.168, 0.164, 0], 0.027)
      panel(tint, [s * xx, height, z + 0.054], [0.123, 0.122, 0.059], 'light')
      panel(0xecffff, [s * xx, height, z + 0.104], [0.066, 0.066, 0.028], 'light')
    }
    if (car === 3)
      for (let i = 0; i < 3; i++) {
        const z = -0.182 + i * 0.144
        line(
          steel,
          [
            at(1.18, 1.005, z, 0.067),
            at(1.423, 0.879, z - 0.062, 0.074),
            at(1.498, 0.578, z, 0.076),
            at(1.357, 0.484, z + 0.234, 0.059),
          ],
          'metal'
        )
      }
    if (wing) {
      panel(color, [s * 0.379, 0.716, 0.935], [0.232, 0.291, 0.661], 'gloss', { rot: [0.379, 0, 0] })
      panel(onyx, [s * 0.473, 0.889, 0.476], [0.286, 0.246, 0.397], 'rubber')
    }
    if (car === 1 || car === 5 || car === 7) {
      const air = (t, edge) => {
        const x = (car === 7 ? 0.397 : 0.289) + t * 0.338
        const shape = (car === 1 ? 0.097 : car === 7 ? 0.054 : 0.037) * sin(Math.PI * t) ** 0.69
        return nose(s * (x + edge * shape), 0.151 + t * 0.164, 0.021)
      }
      surface(car === 5 ? stripe : onyx, 15, 2, (t, u) => air(t, 2 * u - 1), 'rubber')
      if (car !== 5)
        line(
          stripe,
          sample(9, (t) => [...air(t, 1), 0.014 * sin(t * Math.PI)])
        )
    }
    if (!wing) {
      // Rolled front wheel arch with a dark return under the painted lip.
      function hood(u, v, h = 0) {
        const f = (u - 0.5) * 2.35
        const bevel = Math.sin(v * Math.PI)
        const radius = (truck ? 0.742 : 0.642) + 0.086 * bevel - 0.055 * v + h
        const x = 0.58 + (truck ? 0.895 : 0.722) * v - (0.09 + u * 0.076) * (1 - cos(f))
        return [
          s * x,
          (truck ? 0.615 : 0.499) + radius * cos(f) - 0.137 * u,
          frontAxle(car) + radius * sin(f),
        ]
      }
      surface(color, 18, 8, hood)
      surface(truck ? hub[car] : color, 18, 2, (u, v) => hood(u, 0.88 + 0.12 * v, 0.007))
      surface(onyx, 18, 2, (u, v) => hood(u, 1, -0.076 * v), 'rubber')
      surface(color, 4, 8, (u, v) => hood(1, v, -0.33 * u))
    }
    if (truck) {
      for (const [x, y, z, r] of [
        [0.411, 0.877, length + 0.052, 0.291],
        [0.354, 2.105, -0.508, 0.202],
      ]) {
        const p = [s * x, y, z]
        panel(onyx, p, [r, r, r * 0.79], 'rubber')
        panel(0xffc035, [s * x, y, z + 0.61 * r], [0.82 * r, 0.82 * r, 0.28 * r])
        panel(0xffeda8, [s * x, y, z + 0.795 * r], [0.622 * r, 0.622 * r, 0.16 * r], 'light')
        hoop(steel, [s * x, y, z + 0.68 * r], [r * 0.91, r * 0.91, 0], r * 0.116)
        for (const j of [-1, 0, 1]) {
          const b = 0.865 * r * Math.sqrt(1 - (j * 0.37) ** 2)
          const pt = (a, d) => [s * x + a * r * 0.335, y + d, z + r * 0.972, r * 0.039]
          line(smoke, [pt(j, b), pt(j, -b)], 'rubber')
          line(
            smoke,
            [
              [s * x - b, y + j * r * 0.335, z + r * 0.955, r * 0.039],
              [s * x + b, y + j * r * 0.335, z + r * 0.955, r * 0.039],
            ],
            'rubber'
          )
        }
      }
      line(
        steel,
        [
          at(0.55, 0.263, length, 0.069),
          at(0.597, 0.41, length + 0.244, 0.068),
          at(0.59, 0.698, length + 0.237, 0.058),
        ],
        'metal'
      )
      line(
        steel,
        [at(0.369, 0.5, length - 0.046, 0.055), at(0.45, 0.784, length - 0.215, 0.049)],
        'metal'
      )
      line(
        lampColor,
        sample(26, (t) =>
          at(
            0.865 + 0.098 * cos(10 * Math.PI * t),
            0.31 + 0.648 * t,
            frontAxle(car) + 0.57 + 0.057 * sin(t * 10 * Math.PI),
            0.033
          )
        ),
        'gloss'
      )
    } else if (wing) {
      panel(onyx, [s * 0.734, 0.285, 1.956], [0.383, 0.072, 0.145], 'rubber', {
        rot: [0, s * 0.165, s * 0.075],
      })
      line(
        lampColor,
        [at(0.38, 0.293, 2.09, 0.02), at(0.755, 0.315, 2.11, 0.032), at(1.085, 0.349, 2.031, 0.013)],
        'light'
      )
    } else {
      // The lens is inset into the actual bonnet, including its lateral
      // curvature. A tapered aperture keeps the slim daytime lamps flush.
      const oval = car === 3
      const lampPoint = (u, v, layer, exposure = 0) => {
        const t = 2 * u - 1
        const x = oval ? 0.534 + 0.122 * t * layer : (car === 0 ? 0.53 : 0.471) + 0.241 * t * layer
        const w = (oval ? 0.108 : car === 0 ? 0.069 : 0.056) * Math.sqrt(Math.max(0, 1 - t * t))
        const height = oval ? 0.416 : car === 0 ? 0.417 : 0.438
        const y =
          height -
          (oval ? 0 : car === 0 ? 0.036 : 0.064) * t * layer +
          w * ((v * 2 - 1) * layer + exposure)
        return [x, y]
      }
      const lens = (fill, layer, offset, mat, exposure = 0) =>
        surface(
          fill,
          18,
          6,
          (u, v) => {
            const [x, y] = lampPoint(u, v, layer, exposure)
            return nose(s * x, y, offset)
          },
          mat
        )
      lens(oval ? steel : color, 1.151, 0.015, oval ? 'metal' : 'gloss')
      lens(onyx, 1, 0.028, 'rubber')
      lens(
        (u, v) => mix(onyx, lampColor, 0.97 - 0.97 * ((u - 0.5) ** 2 + (v - 0.5) ** 2)),
        oval ? 0.773 : 0.71,
        0.046,
        'light',
        oval ? 0 : 0.083
      )
      lens(
        (u, v) => mix(lampColor, 0xfdffff, 1 - 3 * (v - 0.5) ** 2),
        oval ? 0.61 : 0.52,
        0.054,
        'light',
        oval ? 0 : 0.123
      )
      if (!oval)
        line(
          0xeaffff,
          sample(11, (t) => {
            const [x, y] = lampPoint(t, 0.873, 0.78)
            return [...nose(s * x, y, 0.057), 0.016 * sin(Math.PI * t)]
          }),
          'light'
        )
      if (!retro) {
        line(
          onyx,
          sample(9, (t) => [
            ...nose(s * (0.427 + t * 0.288), 0.567 - t * 0.055, 0.034),
            0.068 * sin(t * Math.PI),
          ]),
          'rubber'
        )
        line(
          stripe,
          sample(9, (t) => [...nose(s * (0.238 + t * 0.43), 0.628 - t * 0.069, 0.034), 0.023])
        )
      }
      if (car === 0) {
        line(
          steel,
          [at(0, 0.303, 2.008, 0.05), at(0.616, 0.319, 1.914, 0.052), at(0.981, 0.371, 1.653, 0.048)],
          'metal'
        )
        line(
          chrome,
          [
            at(0.612, 0.176, 1.899, 0.068),
            at(0.626, 0.301, 1.956, 0.073),
            at(0.643, 0.452, 1.94, 0.063),
          ],
          'metal'
        )
      }
    }
    if (!truck && !wing && car !== 7) {
      line(
        steel,
        [at(0.79, 1.03, 0.49, 0.031), at(0.918, 1.184, 0.31, 0.043), at(1.008, 1.32, 0.28, 0.035)],
        'metal'
      )
      panel(steel, [s * 1.048, 1.327, 0.284], [0.19, 0.113, 0.142], 'metal')
    }
    // Side scoops settle into the existing pod behind the front axle.
    if (car === 7 || car === 1) {
      line(
        lampColor,
        [
          at(1.202, 0.338, -0.338, 0.023),
          at(1.083, 0.268, 0.162, 0.019),
          at(1.131, 0.294, 0.565, 0.012),
        ],
        'light'
      )
    }
    panel(onyx, [s * 1.357, 0.688, 0.113], [0.093, 0.211, 0.194], 'rubber')
    for (let i = 0; i < 3; i++)
      line(i === 2 ? stripe : smoke, [
        at(1.429, 0.519, 0.026 + i * 0.084, 0.018),
        at(1.448, 0.718, -0.021 + i * 0.092, 0.023),
        at(1.379, 0.824, 0.018 + i * 0.082, 0.019),
      ])
    if (race) return
    // Tail light signature, panel recess and vented centre grille.
    panel(onyx, [s * 0.675, 0.796, -1.326], [0.308, 0.138, 0.094], 'rubber', {
      rot: [0, -0.158 * s, 0],
    })
    const led = (h, r, z) => [
      at(0.442, 0.803 + h, -1.411 - z, r * 0.56),
      at(0.595, 0.803 + h, -1.446 - z, r),
      at(0.826, 0.804 + h, -1.388 - z, r),
      at(0.941, 0.831 + h, -1.309 - z, r * 0.57),
    ]
    line(0xb10617, led(0, 0.09, 0))
    line(0xff3518, led(0.008, 0.054, 0.051), 'light')
    line(0xffdcc7, led(0.013, 0.017, 0.092), 'light')
    line(0xdb3918, led(-0.061, 0.016, 0.073), 'light')
    line(color, [
      at(0.892, 1.017, -1.071, 0.134),
      at(0.956, 0.748, -1.176, 0.169),
      at(0.894, 0.398, -1.159, 0.103),
    ])
  }
  for (const s of pair) {
    if (!custom) finishPanel(s)
    if (race) continue
    for (const front of [true, false]) {
      const x = front ? frontTrack : rearTrack,
        z = front ? frontAxle(car) : rearAxle
      const r = wheelRadius(car, front),
        w = wheelWidth(car, front)
      const y = hubHeight(r) - chassisLift(car)
      // Machined rim and central lock cap.
      const out = s * (x + w * 1.075)
      const circle = (depth, a, b, hue) =>
        line(
          hue,
          sample(32, (t) => [
            out + s * depth,
            y + r * a * cos(tau * t),
            z + r * a * sin(tau * t),
            b,
          ]).slice(0, -1),
          'gloss',
          { closed: true, steps: 1, cols: 5 }
        )
      circle(0.019, 0.637, 0.023, hub[car])
      if (car === 9) circle(0.007, 0.803, 0.036, stripe)
      if (car === 11) circle(0.018, 0.529, 0.012, lampColor)
      panel(hub[car], [out + s * 0.028, y, z], [0.041, 0.114, 0.114])
      panel(onyx, [out + s * 0.064, y, z], [0.022, 0.052, 0.052])
      for (let j = 0; j < 5; j++)
        panel(
          steel,
          [out + s * 0.06, y + 0.083 * cos((j * tau) / 5), z + 0.083 * sin((j * tau) / 5)],
          [0.016, 0.014, 0.014],
          'metal',
          { cols: 6, rows: 4 }
        )
    }
  }
  if (race || custom) return
  panel(onyx, [0, 0.883, -1.39], [0.429, 0.207, 0.053], 'rubber')
  for (let i = 0; i < 4; i++)
    line(
      smoke,
      [
        [-0.314, 0.798 + i * 0.052, -1.411, 0.013],
        [0, 0.787 + i * 0.052, -1.448, 0.011],
        [0.314, 0.798 + i * 0.052, -1.411, 0.013],
      ],
      'rubber'
    )
}

export function garageModel(car) {
  const points = [], quads = []
  const gloss = materials.indexOf('gloss'),
    metal = materials.indexOf('metal'),
    light = materials.indexOf('light'),
    rubber = materials.indexOf('rubber')
  const frame = () => ({ s: 0, c: 1, slope: 0, grade: 0 })
  const at = (z, x, y = 0) => [x, y, z]
  const shared = new Map()
  function quad(a, b, c, d, color, m, uv, alpha, na, nb = na, nc = na, nd = na) {
    if (m === -4 || !na) return
    if (m === -7) color = paint[car]
    const mat = m === -1 ? light :
      m === -6 || m === -16 || color === tyre || color === ink
        ? rubber
        : color === metalTrim || color === alloy
          ? metal
          : gloss
    function add(p, n) {
      const q = shared.get(p)
      if (q && q.n === n && q.mat === mat && q.color === color) return q.index
      const index = points.length
      const point = { p, index, n, mat, color }
      points.push(point)
      shared.set(p, point)
      return index
    }
    const i = add(a, na),
      j = add(b, nb),
      k = add(c, nc),
      l = add(d, nd)
    quads.push(i, j, k, l)
  }
  const vehicle = createVehicle()
  vehicle(
    { quad, billboard() {} },
    { frame, at, power: 1, studio: true },
    createKart({ car }, 0, false, 0, 0, 0),
    true,
    0
  )
  const features = designs[car] ? [buildBody, finish] : [finish]
  const mesh = sculpt(car, 2, features, { points, quads, lift: chassisLift(car) })
  return occlude(mesh, 1)
}

// The garage and the loading stage share a cap on CPU raster work.
export const kartLimit = (painter, size) => painter ? size : Math.min(384, size)

export function kartView(car, angle, t, occupied = false) {
  const yaw = angle - 0.628
  const pitch = occupied ? 0.153 + 0.019 * sin(t) : 0.363 + 0.048 * sin(t * 1.26)
  const bones = new Float32Array(studioFrame(yaw, occupied ? -1.31 : -0.778, 9, pitch))
  const zoom = car === 6 ? 3.18 : car === 11 ? 3.23 : car === 2 || car === 10 ? 3.36 : 3.48
  if (!occupied) return { bones, zoom }
  const lift = chassisLift(car)
  const seat = seatFrame((x, y, z) => transform(bones, [x, y + lift, z]))
  return { bones, zoom: zoom * 0.95, seat, yaw }
}

// A free camera can see the front arches. Keep the static panels separate
// from the sprung chassis and the hands on the wheel.
const racePanels = model => finish(model, true)
export function buildShell(car, detail) {
  return sculpt(car, detail, [racePanels])
}

export function createGarage({ window, cast, raster }) {
  const { document } = window
  const { requestKart } = cast
  const stages = new WeakMap()
  let deck, displayed

  let contact
  const flares = new Map()

  function disk(hue) {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    const col = hue ? '#' + hue.toString(16).padStart(6, '0') : '#03071a'
    g.addColorStop(0, hue ? 'white' : col)
    g.addColorStop(0.21, col + (hue ? '77' : 'f5'))
    g.addColorStop(0.48, col + (hue ? '2e' : '93'))
    g.addColorStop(1, col + '00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    return c
  }

  // Ground the wheels relative to the same projected contact patches that
  // the race renderer uses. A broad occlusion pool closes the underbody.
  function platform(car) {
    if (displayed === car) return deck
    if (!deck) {
      deck = document.createElement('canvas')
      deck.width = 736
      deck.height = 326
    }
    displayed = car
    const ctx = deck.getContext('2d')
    ctx.clearRect(0, 0, deck.width, deck.height)
    const fill = ctx.createLinearGradient(0, 0, 0, 326)
    fill.addColorStop(0, '#6192c5')
    fill.addColorStop(0.24, '#223861')
    fill.addColorStop(0.76, '#182a4a')
    fill.addColorStop(1, '#5380bf')
    function plate(y, hue, outer) {
      ctx.beginPath()
      ctx.ellipse(368, y, 365, 141, 0, 0, tau)
      ctx.fillStyle = hue
      ctx.fill()
      ctx.strokeStyle = outer
      ctx.lineWidth = 3
      ctx.stroke()
    }
    const trim = '#' + lamp[car].toString(16).padStart(6, '0')
    plate(179, '#081534', '#061333')
    plate(171, '#254481', '#387bba')
    plate(163, '#0f1b35', trim)
    plate(144, fill, '#d5e9fc')
    ctx.beginPath()
    ctx.ellipse(368, 144, 344, 132, 0, 0, tau)
    ctx.strokeStyle = trim + '93'
    ctx.stroke()
    return deck
  }
  function ground(canvas, b, car, lens) {
    const ctx = canvas.getContext('2d'),
      n = canvas.width * 0.5
    const diskShadow = (contact ??= disk())
    function draw(x, y, z, width, h, alpha, img = diskShadow) {
      const d = b[2] * x + b[6] * y + b[10] * z + b[14]
      const k = (lens * n) / d
      const cx = n + k * (b[0] * x + b[4] * y + b[8] * z + b[12])
      const cy = n - k * (b[1] * x + b[5] * y + b[9] * z + b[13])
      ctx.globalAlpha = alpha
      ctx.drawImage(img, cx - k * width, cy - k * h, 2 * k * width, 2 * k * h)
    }
    ctx.save()
    ctx.globalCompositeOperation = 'destination-over'
    for (const z of [-0.64, 0.35, 1.16]) draw(0, 0, z, 1.986, 0.48, 0.783)
    for (const side of pair) {
      draw(side * frontTrack, 0, frontAxle(car), 0.732, 0.18, 0.97)
      draw(side * rearTrack, 0, rearAxle, 0.765, 0.198, 0.98)
    }
    const face = -b[10]
    const facing = Math.abs(face)
    if (facing > 0.31) {
      ctx.globalCompositeOperation = 'lighter'
      const truck = rally(car) && !designs[car]
      const color = face < 0 ? 0xff250b : lamp[car]
      if (!flares.has(color)) flares.set(color, disk(color))
      const img = flares.get(color)
      for (const s of pair) {
        const [x, y, z] = designs[car] ? (face < 0 ? designs[car].tail : designs[car].head) :
          face < 0
            ? [0.686, 0.79, -1.446]
            : truck
              ? [0.411, 0.876, reach[car] + 0.254]
              : car === 4
                ? [0.75, 0.34, 2.07]
                : [car === 0 ? 0.631 : 0.601, 0.67, reach[car] - 0.17]
        const f = (facing - 0.31) * 0.58 * smooth(0.964 - 2.1 * b[2] * s)
        draw(x * s, y + chassisLift(car), z, 0.384, 0.279, f, img)
        if (truck && face > 0) draw(s * 0.354, 2.105 + chassisLift(car), -0.311, 0.296, 0.286, f, img)
      }
    }
    // Perspective projection of a level circular plinth. Its near lip and
    // wheel contacts remain coplanar at every elevation of the camera.
    const z = b[14],
      h = -b[13],
      c = b[5],
      s = -b[6]
    const r = 8.16 / lens,
      k = lens * n,
      a = z * z - (r * c) ** 2
    const y = n + (k * (z * h + s * c * r * r)) / a
    const rx = (k * r) / Math.sqrt(a),
      ry = (k * r * (c * h + s * z)) / a
    ctx.globalCompositeOperation = 'destination-over'
    ctx.globalAlpha = 0.939
    ctx.drawImage(platform(car), n - rx, y - ry, 2 * rx, (ry * 326) / 141)
    ctx.restore()
  }

  function garageFrame(canvas, now, pads, painter, size, light) {
    const requested = canvas.requested ?? +canvas.dataset.kart
    let state = stages.get(canvas)
    if (!state) {
      state = { start: now, angle: 0, last: -Infinity }
      stages.set(canvas, state)
    }
    // Continue rotating the current kart while its successor is being built.
    let car = requested
    let asset = requestKart(car, garageModel)
    if (!asset && state.ready) {
      car = state.car
      asset = requestKart(car, garageModel)
    }
    canvas.orbit?.(now, pads, state.angle)
    if (!asset) {
      if (!state.loading) {
        canvas.classList.add('loading')
        state.loading = true
      }
      state.start = now
      return
    }
    const n = Math.min(
      kartLimit(painter, size),
      Math.ceil(canvas.closest('.miniature').clientWidth * window.devicePixelRatio * 1.66)
    )
    if (!n) return
    if (
      state.car === car && canvas.width === n &&
      state.gpu === !!painter &&
      now - state.last < (painter ? 15 : 40)
    )
      return
    resizeCanvas(canvas, n)
    state.car = car
    state.gpu = !!painter
    state.last = now
    const t = (now - state.start) * 0.001
    const angle = canvas.spin ??
      (0.55 * (1 - smooth(t / 0.77)) + 0.17 * sin(t * 1.12) + tau * smooth((t - 1.42) / 6.2))
    state.angle = angle
    const { bones, zoom } = kartView(car, angle, t)
    const lens = [zoom, zoom, 0, 0]
    if (!painter?.(canvas, { asset, bones, alpha: 1 }, lens)) raster(canvas, asset, bones, lens, light)
    ground(canvas, bones, car, lens[0])
    if (requested === car) {
      if (+canvas.dataset.kart !== car) canvas.dataset.kart = car
      canvas.reveal?.()
    }
    if (!state.ready) {
      canvas.classList.add('shaded')
      state.ready = true
    }
  }

  const raceShell = (car, detail) => cast.requestShell(car, detail, buildShell)
  return { garageFrame, raceShell, ground }
}
