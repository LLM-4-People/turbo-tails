import { smooth } from './math.js'
import { temperaments } from './persona.js'
import { handleX } from './trophy.js'

// Wrist behind the handle, knuckles along it. Both gloves inherit the
// same rigid cup transform before the elbows solve for their targets.
const grip = [handleX, 0, -0.126]
const wrist = -Math.atan2(0.8245, 0.566)

export function hoist(elapsed, skin, finale) {
  const [beat, lean, hop] = temperaments[skin]
  const t = elapsed * (0.88 + hop * 0.044)
  const gather = 1 - smooth(t / 0.34)
  const first = smooth((t - 0.34) / 0.52)
  const settle = smooth((t - 1.09) / 0.55)
  const encore = finale ? smooth((t - 2.92) / 0.54) * smooth((4.46 - t) / 0.72) : 0
  const bounce = smooth((t - 1.64) / 0.36) * smooth((2.52 - t) / 0.42)
  const h = 0.16 * gather + first - 0.41 * settle + 0.065 * hop * bounce + 0.41 * encore
  const showTime = smooth((finale ? 4.81 : 2.98) - t)
  const sway = Math.sign(lean) * showTime * Math.sin((t - 0.42) * (beat - 0.86))
  const show = 0.22 + 0.73 * (first - settle + encore) + 0.064 * Math.abs(lean) * bounce
  const roll = show * sway

  // Bring the rim forward as the chin lifts. The macaw needs more
  // space for the lower beak. Keep both hands inside the arm span.
  const k = skin === 6 ? 0.78 * h : h
  return {
    center: [0.056 * k * roll, -1.39 + 0.313 * k, 0.642 + 0.134 * (1 - (1 - k) ** 1.62)],
    angle: [0.36 - 0.2 * k, (0.032 + 0.045 * k) * sway, (0.083 + 0.059 * k) * roll],
    grip,
    wrist,
    duck: -0.068 - (skin === 6 ? 0.423 : 0.345) * h * h,
    rise: 0.12 * h,
  }
}
