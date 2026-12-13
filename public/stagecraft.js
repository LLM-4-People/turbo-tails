import { smooth } from './math.js'
import { signatures } from './joints.js'
import { temperaments } from './persona.js'

const { sin } = Math
const beat = (t, center, span) => smooth(1 - Math.abs(t - center) / span)

// Lead the gesture with the eyes. The torso follows a weight transfer,
// then the ears settle a fraction of a beat after the shoulders.
export function performancePose(skin, elapsed, cycle, event, turns) {
  const [, lean, energy] = temperaments[skin]
  const sign = Math.sign(lean)
  const hand = signatures[skin]

  const arrival = elapsed < 2.4
  const accent = arrival ? 1 : sin(2.4 * turns + skin)
  const age = arrival ? elapsed : turns && elapsed - event >= 2.4 ? event : 5
  const t = age * (1 + 0.12 * (1 - accent))
  const action = smooth((t - 0.16) / 0.37) * smooth((2 - t) / 0.68)
  const dip = beat(t, 0.24, 0.24)
  const quick = beat(t, 0.86, 0.23)
  const slow = beat(t, 1.37, 0.43)
  let lift = action,
    bend = dip,
    tip = 0,
    rock = 0.65,
    turn = 0,
    both = false
  switch (skin) {
    case 0: // Roxy plants a hand on her hip and flashes a peace sign.
      rock += 0.35 * action
      tip = 0.13 * action
      turn = -0.21 * action
      break
    case 1: // Pixel gives two quick knee dips before settling.
      both = true
      bend += quick + 0.68 * slow
      lift *= 1 - 0.24 * quick - 0.13 * slow
      tip = 0.13 * sin(t * 6) * action
      break
    case 2: // Bao bows, then lifts a paw.
      bend = beat(t, 0.52, 0.52)
      lift *= smooth((t - 0.57) / 0.53)
      break
    case 3: // Moka curls her paw twice and tips her chin.
      tip = 0.13 * action
      lift *= 0.63 + 0.37 * quick + 0.32 * slow
      turn = 0.21 * action
      break
    case 4: // Kiko winds up for a fist pump.
      bend += 0.7 * quick
      turn = 0.27 * dip - 0.17 * lift
      lift *= 1 - 0.42 * quick
      break
    case 5: // Nori carves from one edge to the other.
      tip = 0.16 * (slow - beat(t, 0.68, 0.62))
      turn = -1.6 * tip
      rock *= 1 - lift
      break
    case 6: // Pico opens both wings with a little downbeat.
      both = true
      lift *= 1 - 0.23 * quick
      bend += 0.63 * quick
      turn = 0.16 * action * sin(t * 5)
      break
    case 7: // Luna holds a salute and nods.
      bend = 0.74 * quick
      lift = smooth((t - 0.23) / 0.3) * smooth((1.62 - t) / 0.32)
      turn = 0.15 * lift
      break
    case 8: // Corail ripples both palms out, then tilts back to listen.
      both = true
      lift *= 0.84 + 0.16 * sin(10.8 * t)
      tip = 0.167 * sin(t * 4.5) * action
      turn = -0.65 * tip
      bend += 0.42 * slow
      break
    case 9: // Érable lays a hand over the heart and takes a sweeping bow.
      lift = smooth(t/0.37) * smooth((2.05-t)/0.61)
      bend = beat(t, 0.78, 0.593)
      turn = -0.29 * bend + 0.18 * slow
      tip = 0.117 * slow
      rock = 0.35
      break
    case 10: // Squal strikes a diagonal pose, leading with one flat glove.
      turn = -0.47 * dip + 0.35 * action
      lift *= smooth((t - 0.31)/0.17)
      tip = -0.191 * lift
      bend += 0.49 * slow
      break
    case 11: // Flip crouches low before punching both hands up on the beat.
      both = true
      bend = 1.24 * beat(t,0.366,0.364) + 0.81 * beat(t,1.085,0.287)
      lift = beat(t,0.766,0.416) + beat(t,1.472,0.422)
      turn = 0.149 * sin(t*5) * lift
      tip = 0.122 * sin(t*7.3) * lift
  }
  const sway = sin(cycle + 0.31 * sin(cycle * 1.71)) + 0.39 * sin(cycle * 0.58)
  const breath = sin(cycle * 1.37 + skin)
  const greeting = accent > -0.19
  const nod = greeting ? bend : 0.65 * slow
  const leanIn = greeting ? tip : 0.11 * quick
  return {
    sign,
    hand,
    both,
    rock,
    lift: greeting ? lift * (0.76 + 0.17 * accent) : 0,
    hip: [
      sway * 0.038 - sign * (0.021 + 0.22 * leanIn),
      -0.016 + 0.0031 * energy * breath - 0.056 * nod,
      -0.044 * nod,
    ],
    shoulder: sign * (0.083 + (greeting ? turn : -0.11 * action)) - 0.055 * sway,
    focus: sign * (0.27 + 0.09 * action + 0.16 * dip) + 0.11 * sin(cycle * 0.87 + 1),
    tilt: sign * (0.028 + leanIn) - 0.049 * sway,
    duck: 0.051 * breath + (skin === 2 ? 0.64 : skin === 9 ? 0.55 : 0.31) * nod - 0.11 * action,
    flutter: 0.088 * sin(cycle * 2.53) + 0.13 * (beat(t, 0.46, 0.2) - nod),
    wink: (greeting ? skin === 0 || skin === 3 || skin === 8 || skin === 11 : accent < -0.69)
      ? beat(t, 0.97, 0.158) : 0,
  }
}
