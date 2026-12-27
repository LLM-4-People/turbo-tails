import { forwardSpeed } from './chassis.js'
import { guardRail } from './environment.js'
import { sides } from './math.js'
import { vaultCue, vaultDistance, vaultPressure } from './vault.js'
import { vaultRelease, vaultVisible } from './vault-hud.js'

// The pins stay fixed to the same metre of guardrail as the driver
// accelerates. Loading the suspension raises the folded wings. A second
// pair opens only while releasing the drift will actually launch the kart.
export function vaultMarks({ distance, quad, corners }, { at, start, end }, w, p) {
  const phase = vaultCue(w, p)
  if (!vaultVisible(p, phase)) return
  // Use the same unsmoothed origin as the timing cue, even during a camera correction.
  const summit = Math.round(vaultDistance(w, p) + forwardSpeed(p) * phase)
  const release = vaultRelease(p, phase)
  const height = 1.55 + .48 * vaultPressure(p)
  for (let d = summit - 10; d <= summit + 20; d += 15) {
    if (d - .08 < start || d + .65 > end || !distance(d - p.d)) continue
    for (const side of sides) {
      const x = (guardRail + .32) * side
      const top = height + (release ? .7 : 0) + .22
      quad(
        at(d, x - .1, .85, corners[0]), at(d, x + .1, .85, corners[1]),
        at(d, x + .1, top, corners[2]), at(d, x - .1, top, corners[3]), 0x142443
      )
      for (let i = 0; i < (release ? 2 : 1); i++) {
        const h = height + .7 * i
        for (const wing of sides) {
          const tip = x + wing
          const fold = at(d - .08, x, h, corners[0])
          const edge = at(d + .45, tip, h - .55, corners[1])
          quad(fold, edge,
            at(d + .45, tip, h - .24, corners[2]), at(d - .08, x, h + .46, corners[3]),
            release ? 0xffdb18 : 0x4ef4ff
          )
          quad(fold, edge,
            at(d + .65, tip, h - .66, corners[2]), at(d + .12, x, h - .11, corners[3]), 0x142443)
        }
      }
    }
  }
}
