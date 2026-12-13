import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'

// Wire IDs are positions in these tables. Steering, item effects and
// the computer's route decisions read the same capabilities as the menu.
function roster(defaults, entries) {
  // Share one accessor so the physics fields keep a common object shape.
  const tips = Object.create(null)
  const description = { enumerable: true, get() { return tr(tips[this.name]) } }
  return Object.freeze(entries.map(({ tip, ...entry }) => {
    tips[entry.name] = tip
    return Object.freeze(Object.defineProperty({ ...defaults, ...entry }, 'tip', description))
  }))
}

export const pilotDefaults = Object.freeze({
  chargeRate: 1, jumpTime: 1, stunTicks: 25, draftTicks: 42, padTicks: 53, hydrofoil: false,
  landingBoost: false, shieldTime: 1, effectTime: 1, countersteer: false, draftBonus: 0, airSteer: 0.55,
})
export const pilotSpecs = roster(pilotDefaults, [
  { name: words.nameRoxy, tip: words.kartRoxyAbility, chargeRate: 1.3 },
  { name: words.namePixel, tip: words.kartPixelAbility, jumpTime: 1.35 },
  { name: words.nameBao, tip: words.kartBaoAbility, stunTicks: 12 },
  { name: words.nameMoka, tip: words.kartMokaAbility, draftTicks: 29 },
  { name: words.nameKiko, tip: words.kartKikoAbility, padTicks: 72 },
  { name: words.nameNori, tip: words.kartNoriAbility, hydrofoil: true },
  { name: words.namePico, tip: words.kartPicoAbility, landingBoost: true },
  { name: words.nameLuna, tip: words.kartLunaAbility, shieldTime: 1.35 },
  { name: words.nameCorail, tip: words.kartCorailAbility, effectTime: 0.5 },
  { name: words.nameErable, tip: words.kartErableAbility, countersteer: true },
  { name: words.nameSqual, tip: words.kartSqualAbility, draftBonus: 10 },
  { name: words.nameFlip, tip: words.kartFlipAbility, airSteer: 0.96 },
])

export const kartDefaults = Object.freeze({
  mass: 1, axle: 1.08, lift: 0, turbo: 19, sandProof: false, impactSpeed: 0.56, railFriction: 0.5,
  turnDrag: 0.08, nose: 1.62, iceTyres: false, turboThrust: 51, airDrag: 1, brakeLoss: 0.19,
  loadLoss: 1, wetSteer: 0,
})
export const kartSpecs = roster(kartDefaults, [
  {
    name: words.nameSprint, speed: 49, launch: 31, steer: 1, spring: 410, roll: 0.34,
    tip: words.kartSprintProfile,
  },
  {
    name: words.nameMirage, speed: 54, launch: 25, steer: 0.91, spring: 440, roll: -0.23,
    tip: words.kartMirageProfile,
  },
  {
    name: words.nameTitan, speed: 51, launch: 22, steer: 1, spring: 447, roll: -0.48, mass: 1.28,
    sandProof: true, impactSpeed: 0.79, railFriction: 0.27,
    tip: words.kartTitanProfile,
  },
  {
    name: words.nameVolt, speed: 51, launch: 25, steer: 1.14, spring: 484, roll: 0.53, turbo: 16,
    tip: words.kartVoltProfile,
  },
  {
    name: words.nameComete, speed: 58, launch: 25, steer: 0.91, spring: 583, roll: 0.22, axle: 1.395,
    turnDrag: 0.18, nose: 2.17,
    tip: words.kartCometProfile,
  },
  {
    name: words.nameEcume, speed: 52, launch: 28, steer: 1.13, spring: 393, roll: -0.36,
    iceTyres: true,
    tip: words.kartEcumeProfile,
  },
  {
    name: words.nameBison, speed: 50, launch: 23, steer: 0.93, spring: 515, roll: -0.62, mass: 1.65, axle: 1.212, lift: 0.065,
    tip: words.kartBisonProfile,
  },
  {
    name: words.nameSpectre, speed: 56, launch: 23, steer: 0.98, spring: 455, roll: 0.47, turbo: 24,
    turboDrag: 0.21, turboThrust: 34,
    tip: words.kartSpectreProfile,
  },
  {
    name: words.nameMistral, speed: 55, launch: 22, steer: 0.92, spring: 453, roll: 0.15, axle: 1.31,
    airDrag: 0.45,
    tip: words.kartMistralProfile,
  },
  {
    name: words.nameLuciole, speed: 50, launch: 29, steer: 1.11, spring: 403, roll: 0.61, mass: 0.89, axle: 1.03,
    brakeLoss: 0.02,
    tip: words.kartLucioleProfile,
  },
  {
    name: words.nameDune, speed: 52, launch: 26, steer: 0.97, spring: 382, roll: -0.55, mass: 1.18, axle: 1.24, lift: 0.08,
    loadLoss: 0.28,
    tip: words.kartDuneProfile,
  },
  {
    name: words.nameRaie, speed: 53, launch: 24, steer: 0.95, spring: 425, roll: -0.11, axle: 1.13,
    wetSteer: 0.32,
    tip: words.kartRaieProfile,
  },
])

const engines = [
  { name: words.sport, scale: 1 },
  { name: words.turbo, scale: 1.25 },
  { name: words.kartHyperEngine, scale: 1.55 },
]
const names = entries => Object.freeze(entries.map(entry => entry.name))
export const pilots = names(pilotSpecs)
export const cars = names(kartSpecs)
export const powerNames = Object.freeze(labels(engines.map(engine => engine.name)))
export const powerScale = Object.freeze(engines.map(engine => engine.scale))
export const topSpeed = Object.freeze(kartSpecs.map(kart => kart.speed))
export const cruiseSpeed = (car, power) => topSpeed[car] * powerScale[power]
