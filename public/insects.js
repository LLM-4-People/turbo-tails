import { sides } from './math.js'

const ink = 0x211737
// A body axis in the local road frame. Turn once per insect, so even in
// orbit the wings stay hinged to the shoulders as the insect climbs.
export function insect(quad, center, right, size, dx, dy, dz, beat, bank, color, trim) {
  const [x, y, z] = center
  const u = right[0] - x, v = right[2] - z
  const a = u * dx - v * dz, b = v * dx + u * dz
  const flat = Math.sqrt(a * a + b * b)
  const scale = size / (Math.sqrt(flat * flat + dy * dy) || 1)
  const rise = dy * scale, run = flat || dy ? flat * scale : size
  const fx = flat ? a / flat : -v, fz = flat ? b / flat : u
  function point(side, along, up = 0) {
    const forward = along * run - up * rise
    return [x + fx * forward + fz * size * side, y + along * rise + up * run,
      z + fz * forward - fx * size * side]
  }

  // Two pairs of opposite triangles per end close the spindle. Reuse
  // the same joint vertices for the wing roots. Fireflies light the tail.
  const lantern = trim === undefined
  const tail = point(0, -.55), head = point(0, .28)
  const rightWing = point(.09, 0), leftWing = point(-.09, 0)
  const back = point(0, 0, .1), belly = point(0, 0, -.1)
  quad(tail, leftWing, back, rightWing, lantern ? color : 0x513971)
  quad(tail, rightWing, belly, leftWing, lantern ? 0xfff5a8 : ink)
  quad(head, rightWing, back, leftWing, lantern ? 0x654189 : 0x422759)
  quad(head, leftWing, belly, rightWing, ink)

  for (const s of sides) {
    const joint = s < 0 ? leftWing : rightWing
    const angle = .46 + .68 * beat + s * bank
    const spread = s * Math.cos(angle), lift = Math.sin(angle)
    const wing = (r, h) => point(s * .09 + r * spread, h, r * lift)
    if (lantern) {
      quad(joint, wing(.62, -.06), wing(.75, -.29), wing(.43, -.38), 0xfffbe6, -1, undefined, .57)
      continue
    }
    // Adjacent colour panels meet edge to edge. Painting an inset over a
    // coplanar wing creates thin stripes when the wing is edge-on.
    const crest = wing(.68, .54), notch = wing(.63, -.04)
    const tip = wing(.47, -.38), heel = wing(.13, -.32)
    quad(joint, wing(.21, .39), crest, notch, color)
    quad(crest, wing(.89, .48), wing(.79, .03), notch, trim)
    quad(joint, notch, tip, heel, trim)
    quad(heel, tip, wing(.35, -.54), wing(.2, -.52), color)
    quad(head, point(s * .19, .49, .08), point(s * .22, .47, .08), point(s * .024, .17), ink)
  }
  return tail
}
