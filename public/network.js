import { hz } from './track.js'

export const racePath = '/race'
export const raceUrl = (host, protocol) =>
  (protocol === 'https:' ? 'wss://' : 'ws://') + host + racePath

export const closeCode = Object.freeze({
  normal: 1000,
  lost: 1006,
  policy: 1008,
  replaced: 4002,
  removed: 4003,
})

export const reconnectMs = 12000
export const connectTimeoutMs = 6000
export const resumeTimeoutMs = 2400
export const retryDelayMs = 650
// A brief gap can be covered by prediction. Stop advancing beyond the
// same window used to pace heartbeats while the connection is stalled.
export const stalledInputMs = 500
export const predictionTicks = Math.round((stalledInputMs * hz) / 1000)
export const replaceAfterMs = 4000
export const catchUpSeconds = 0.25

// Target one input every other tick. Browser timestamps can round down,
// while the capacity runner needs a whole-millisecond timer interval.
export const inputPeriodMs = (2 * 1000) / hz
export const inputThresholdMs = Math.floor(inputPeriodMs) - 1
