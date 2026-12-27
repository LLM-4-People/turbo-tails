import { hz } from './chassis.js'

export const contestTuning = Object.freeze({
  eliminationTicks: 20 * hz, potatoTicks: 12 * hz, transferLock: 45, stunTicks: 42,
  towRange: 34, towLane: 0.26, towMin: 2.5, towTicks: 18,
  echoRange: 24, echoLane: 0.25, echoTicks: 10, headStart: hz / 2,
  pulseTicks: 2 * hz, pulseRange: 18, passTicks: hz,
  dropTicks: 4 * hz, dropGates: 2, minPace: 6,
  spectatorDelay: 2 * hz, spectatorMax: 12, spectatorRamp: hz,
})
