import { sides, tau } from './math.js'
// Shared jacket pattern. The checkered braces, belt and zip all follow the
// cut of the suit, even where it rounds up over the shoulders.
export function wardrobe(m) {
  const { suit, band, scarf } = m.p
  const { sin, cos, PI } = Math
  const { mix, detail } = m
  const ink = 0x212239,
    white = 0xfff8eb,
    alloy = 0xc4d4eb
  const stripe = [0x6dffef, 0xffd778, white, 0xbdff36][m.id - 8]
  const around = { wrapU: true }
  function suitAt(a, v, pad = 0) {
    const w = sin(v * PI),
      t = cos(v * PI)
    const y = -1.226 - 0.53 * t
    const r = w ** 0.72
    const width = r * (0.45 + 0.14 * Math.exp(-((t + 0.535) ** 2) * 7)) + pad
    return [sin(a) * width, y, cos(a) * (r * 0.385 + pad) - 0.065]
  }
  const shade = (u, v, x) => mix(suit, ink, 0.33 * Math.abs(x) + 0.41 * Math.max(0, 1 - 1.9 * v))
  m.patch('body', 'leather', shade, 30, 20, (u, v) => suitAt(u * tau, v), around)

  if (detail) {
    const n = detail === 2 ? 20 : 13
    const chest = (a, v, pad = 0.015) => suitAt(a, (Math.round(n * 0.35) + v) / n, pad)
    const rows = detail === 2 ? 9 : 6
    // The stitched race number wraps with the back panel.
    const digits = [
      '18 68 77 71 60 20 11 17 28 68',
      '16 37 48 47 44 40',
      '16 38 58 77 75 54 22 11 10 40 70',
      '17 38 58 77 76 65 44 64 73 71 50 30 11',
      '58 35 12 42 72/56 53 50',
      '78 48 18 16 14 34 54 73 71 50 30 11',
      '68 48 27 15 13 21 40 60 71 73 54 34 13',
      '18 48 78 67 45 32 20',
      '44 64 76 68 38 16 24 44 63 71 50 20 11 23 44',
      '20 40 61 73 76 68 38 16 14 23 43 74',
    ]
    const number = String(m.id + 1)
    for (const [i, digit] of [...number].entries()) for (const stroke of digits[digit].split('/')) {
      const offset = number.length === 1 ? 0 : (i - 0.5) * 0.325
      const pts = stroke
        .split(' ')
        .map(([x, y]) => [
          ...suitAt(PI + offset + (offset ? 0.037 : 0.055) * (x - 4) + 0.009 * (y - 4), 0.45 + 0.018 * y, 0.005),
          0.023,
        ])
      const end = ([x, y, z]) => [x, y, z + 0.008, 0]
      m.tube('body', 'velvet', white, [end(pts[0]), ...pts, end(pts.at(-1))], { cols: 8, steps: 2 })
    }
    for (const s of sides) {
      // Tailor the front panels to each team. Keep the weave on the
      // same chest coordinates as the zipper and the sleeves.
      if (stripe) {
        const panel = (fill, start, angle, wide, tall, pad = 0.033) =>
          m.patch('body', 'leather', fill, 3, rows, (u, v) =>
            chest(s * (angle(v) + wide * u), start + rows*tall*v, pad), {fixed:true,flip:s<0})
        if (m.id === 8) {
          // Seafoam piping follows a double wave around the shoulders.
          const wave = v => 0.41 + 0.35*v + 0.102*sin(tau*v)
          panel(band, 0, wave, 0.43, 1, 0.019)
          panel(stripe, 0, wave, 0.097, 1)
          panel(white, 0, v => wave(v)+0.32, 0.061, 1)
        } else if (m.id === 9) {
          const brace = v => 0.337 + 0.49*v
          panel(0x682f27, 0, brace, 0.327, 1, 0.019)
          panel(stripe, 0, brace, 0.055, 1)
          panel(stripe, 0, v => brace(v)+0.272, 0.055, 1)
          m.ball('body','gloss',band,chest(s*0.733,rows*0.467,0.037),[0.056,0.06,0.056],
            {cols:10,rows:7})
        } else if (m.id === 10) {
          panel(scarf, 0, v => 0.647-0.427*sin(v*PI), 0.594, 1, 0.019)
          for (let j=0;j<3;j++) {
            const slash = j*0.191
            panel(white, rows*0.294, v => 0.26+slash+v*0.455, 0.089, 0.286)
          }
        } else {
          panel(ink, 0, () => 0.432, 0.518, 1, 0.019)
          for (let j=0;j<5;j++) {
            const w = [0.195,0.315,0.232,0.361,0.267][j]
            panel(stripe, rows*(0.182+0.11*j), () => 0.69-w*0.5, w, 0.055)
          }
        }
        continue
      }
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < 2; j++)
          m.patch('body', 'leather', (i + j) % 2 ? ink : white, 1, 1, (u, v) =>
            chest(s * (0.57 + 0.186 * (j + u)), i + v)
          )
      }
      m.patch('body', 'gloss', scarf, 1, rows, (u, v) => chest(s * (0.516 + 0.054 * u), rows * v), {
        fixed: true,
      })
    }
    m.patch('body', 'rubber', ink, 2, rows, (u, v) => chest(0.2 * (u - 0.5), v * rows), {
      fixed: true,
    })
    m.patch('body', 'metal', alloy, 2, rows, (u, v) => chest(0.078 * (u - 0.5), v * rows, 0.022), {
      fixed: true,
    })
    m.ball('body', 'metal', white, chest(0, rows * 0.72, 0.036), [0.032, 0.055, 0.022], {
      cols: 8,
      rows: 5,
    })
    m.patch(
      'body',
      'rubber',
      ink,
      30,
      4,
      (u, v) => suitAt(u * tau, 0.32 + 0.078 * v, -0.012 + 0.051 * sin(v * PI) ** 0.45),
      around
    )
    m.ball('body', 'metal', alloy, chest(0, 0.1, 0.033), [0.115, 0.079, 0.027], { cols: 10, rows: 6 })
    m.ball('body', 'gloss', band, chest(0, 0.1, 0.046), [0.084, 0.055, 0.025], { cols: 8, rows: 5 })
  }

  // Two overlapping rolled edges with a loose, off-centre drape under the chin.
  for (const side of sides) {
    m.patch(
      'body',
      'velvet',
      scarf,
      30,
      8,
      (u, v) => {
        const a = u * tau,
          b = v * tau
        const r = 0.417 + 0.15 * cos(b) + side * 0.025 * sin(a - 0.46)
        return [
          r * sin(a),
          -0.758 + side * 0.047 - 0.049 * cos(a - 0.42) + 0.077 * sin(b),
          -0.05 + 0.911 * r * cos(a),
        ]
      },
      { ...around, wrapV: true }
    )

    // Closed ribbon section. Each tip is a different length, with a roll
    // around the wind axis to keep the edge visible in chase and profile.
    m.patch(
      'scarf',
      'velvet',
      stripe ? (u, t) => mix(scarf, stripe, Math.max(0, 1 - Math.abs(t-0.81)*9)) : scarf,
      8,
      14,
      (u, t) => {
        const a = u * tau,
          wave = sin(tau * t - 0.6 * side)
        const w = (0.067 + 0.075 * sin(PI * t)) * (1 - t ** 7)
        const broad = cos(a) * w,
          thin = w * (0.231 * sin(a) + 0.12 * cos(3 * a))
        return [
          -t * (0.85 + 0.094 * side) + 0.051 * wave + 0.42 * broad - thin,
          -0.747 + side * (0.04 + t * 0.124) + 0.056 * wave + broad,
          -0.487 - t * (0.678 - 0.104 * side) + (0.4 * wave - 0.56) * broad + thin,
        ]
      },
      around
    )
  }
  m.ball('body', 'velvet', mix(scarf, ink, 0.08), [0, -0.747, -0.484], [0.155, 0.131, 0.145], {
    cols: 14,
    rows: 9,
  })

  for (const s of sides) {
    const x = 0.25 * s,
      side = s < 0 ? 'L' : 'R',
      boot = 'boot' + side
    m.ball(
      'leg' + side,
      'leather',
      (u, v, a) => mix(suit, ink, Math.abs(a) > 0.375 ? 0.57 : 0.16),
      [x, -1.752, -0.04],
      [0.204, 0.378, 0.219],
      { cols: 16, rows: 10 }
    )

    // Soft high-top uppers taper into a wider toe and flat rubber sole.
    function shoe(a, h, r = 1) {
      const w = 0.196 + 0.02 * cos(a)
      return [
        x + r * w * sin(a),
        -2.27 + h * 0.34,
        0.085 - 0.088 * h + r * (0.327 - 0.126 * h) * cos(a),
      ]
    }
    const upper = (v) => 1 + 0.059 * sin(v * tau) - v ** 6
    m.patch(
      boot,
      'leather',
      band,
      16,
      8,
      (u, v) =>
        detail
          ? shoe(u * tau, 0.21 + 0.79 * v, upper(v))
          : shoe(u * tau, v, Math.min(1, v * 4) * upper(v)),
      around
    )
    if (detail) {
      m.patch(
        boot,
        'rubber',
        ink,
        16,
        4,
        (u, v) => shoe(u * tau, 0.225 * v, 1.055 * (1 - (1 - v) ** 8)),
        around
      )
      m.patch(boot, 'leather', white, 16, 2, (u, v) => shoe(u * tau, 0.2 + 0.085 * v, 1.069), around)
      for (const h of [0.383, 0.585])
        m.patch(boot, 'leather', white, 8, 2, (u, v) => {
          const t = h + 0.103 * v + (h < 0.5 ? 1 : -1) * s * 0.147 * (u - 0.5)
          return shoe(2.34 * (u - 0.5), 0.21 + 0.79 * t, upper(t) + 0.041)
        })
    }
  }
}
