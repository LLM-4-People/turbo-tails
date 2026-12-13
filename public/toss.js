import { tossTicks } from './fizz.js'
import { riderLine } from './channels.js'
import { deckLift } from './gaps.js'
import { hoverHeight, roadHalfWidth } from './track.js'
import { mix, smooth, tau } from './math.js'
import { unitRing, vectorAt } from './mesh.js'

const gold = 0xffc337, fizz = 0x47fff2
// Radius, height, vertical normal and lacquer of the band below each ring.
const flask = [
  [0,-.6,-1], [.32,-.6,-.9,gold], [.43,-.47,-.44,0x6112aa],
  [.46,-.31,0,0xa125ed], [.46,-.25,0,gold], [.46,.07,0,0x7923df],
  [.44,.15,.28,fizz], [.35,.28,.68,0xff9e12], [.18,.4,.61,0xff6514],
  [.17,.53,0,fizz], [.23,.55,-.21,gold], [.23,.64,.47,gold],
  [.16,.65,.1,0x814121], [.18,.8,.28,0xd37e38], [0,.8,1,0xffcd74],
]
const ring = unitRing(12)
const across = (p, q) => (q?.center ?? 0) + p.x * roadHalfWidth * (q?.scale ?? 1)
const lift = (track, p, q) => hoverHeight(p) + (q ? q.lift + q.y : deckLift(track, p.d))

// Start and end in the same space as each kart, including when one of
// them crosses a fork or waterline during flight. No camera history.
export function flight({ track, players }, p, out = {}) {
  const b = players[p.target - 1]
  if (!b || !p.lob) return
  const a = riderLine(track, p), z = riderLine(track, b)
  const u = out.u = Math.max(0, 1 - p.lob / tossTicks)
  out.d = mix(p.d, b.d, u)
  out.start = p.d
  out.end = b.d
  out.x = across(p, a) + (p.id % 2 ? -1 : 1)
  out.y = lift(track, p, a) + 2.85
  out.to = across(b, z)
  out.hit = lift(track, b, z) + 2.14
  return out
}

export function bottle({ quad, billboard, vectors = [] }, world, f) {
  const { at, cos = 1, sin = 0 } = world
  const angle = tau * f.u + .31
  const c = Math.cos(angle), s = Math.sin(angle)
  const front = .8 * cos + .6 * sin, side = .6 * cos - .8 * sin
  // The bubbles follow earlier points on the arc, even if the source
  // kart has left this view. The glow and the model share a centre.
  let center, scale
  for (let i = 9; i >= 0; i--) {
    const u = f.u - i * .015
    if (u < 0) continue
    const a = u * 27 + i * 2.4, r = i * .063
    center = at(mix(f.start, f.end, u), mix(f.x, f.to, u) + r * Math.cos(a),
      mix(f.y, f.hit, u) + u * (1 - u) * 12 + r * Math.sin(a), vectorAt(vectors, 0))
    scale = smooth((center[2] - 1) / 2)
    if (!scale) continue
    const size = scale * (i ? .3 - i * .017 : 2.6)
    billboard(center, size, size, undefined, i % 3 ? fizz : gold, .83 - i * .07, i ? -4 : -9)
  }
  if (!scale || Math.abs(center[0]) > (center[2] + 1) * world.sideLimit + 1) return
  function turn(index, x, y, z, point) {
    const out = vectorAt(vectors, index)
    const v = z * c + y * s
    out[0] = center[0] * point + x * front + v * side
    out[1] = center[1] * point + y * c - z * s
    out[2] = center[2] * point + v * front - x * side
    return out
  }
  // Two rolling rings of positions and normals reuse the vehicle pool.
  for (let j = 0; j < flask.length; j++) {
    const [radius, y, up, color] = flask[j]
    const nx = Math.sqrt(1 - up * up)
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i]
      const n = 1 + 2 * (i + (j & 1) * ring.length)
      const m = n + (j & 1 ? -2 : 2) * ring.length
      const p = turn(n, x * radius * scale, y * scale, z * radius * scale, 1)
      const normal = turn(n + 1, x * nx, up, z * nx, 0)
      if (i && j)
        quad(vectors[m - 2], vectors[m], p, vectors[n - 2], color, -5, undefined, 1,
          vectors[m - 1], vectors[m + 1], normal, vectors[n - 1])
    }
  }
  const spark = turn(1, -.1 * scale, .61 * scale, -.22 * scale, 1)
  const flash = scale * (.45 + .26 * Math.cos(3 * angle))
  billboard(spark, flash, .08, undefined, 0xffffff, .98, -4)
  billboard(spark, .08, flash, undefined, 0xfff1cc, .98, -4)
}
