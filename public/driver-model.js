import { occlude } from './contact-light.js'
import { trophy } from './trophy.js'
import { driverCount, sculpt } from './sculpt.js'
import { coat } from './coat.js'
import { ears } from './ears.js'
import { eyes } from './eyes.js'
import { smile } from './smile.js'
import { haircut } from './haircut.js'
import { glasses } from './glasses.js'
import { wardrobe } from './wardrobe.js'
import { mittens } from './mittens.js'

// Reserve the first slot after the last driver for the winner's cup.
export const trophyId = driverCount
export const meshOrder = Object.freeze([1, 2, 0])
export const meshKey = (id, detail) => id * meshOrder.length + detail

const features = [coat, ears, eyes, smile, haircut, glasses, wardrobe, mittens]
export function buildModel(id, detail) {
  if (id === trophyId) return sculpt(0, detail, [trophy])
  return occlude(sculpt(id, detail, features), detail)
}
