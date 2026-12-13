import { cars, circuits, maxLaps, maxRacers, pilots, powerScale } from './track.js'
import { languages } from './locale.js'

// A report describes one attempt. There is deliberately no general-purpose
// event, message, identifier, error string or arbitrary metadata field.
export const reportPath = '/race-report'
export const reportBytes = 3072
export const reportHistory = 20
export const slowMs = 20, stallMs = 100
const counter = 65535
const milliseconds = 3600000
const flag = 1
export const reportSchema = {
  version: [1],
  mode: ['solo', 'split', 'online', 'tutorial'],
  outcome: ['left', 'finish', 'timeout', 'restart', 'close', 'disconnect', 'error'],
  locale: Object.keys(languages),
  input: ['keys', 'touch', 'pad', 'tilt'],
  renderer: ['webgl', 'canvas'],
  display: ['landscape', 'portrait', 'square'],
  tilt: ['off', 'unsupported', 'permission', 'denied', 'idle', 'waiting', 'active', 'stale'],
  autoGas: flag, cup: flag,
  circuit: circuits.length - 1, car: cars.length - 1, driver: pilots.length - 1,
  power: powerScale.length - 1, level: 2, laps: maxLaps,
  starters: maxRacers, humans: maxRacers, place: maxRacers, progress: 100,
  seconds: milliseconds / 1000, finishMs: milliseconds, loadMs: milliseconds,
  frames: 2000000, frameMs50: 1000, frameMs95: 1000, frameMs99: 1000,
  slowFrames: 2000000, stalls: counter, worstMs: 10000,
  pauses: counter, hidden: counter, padDrops: counter, tiltDrops: counter, centers: counter,
  socketDrops: counter, reconnects: counter, networkStalls: counter, networkWaitMs: milliseconds,
  audioErrors: counter, assetErrors: counter, scriptErrors: counter, promiseErrors: counter, contextLosses: counter,
  pickups: counter, uses: counter, rescues: counter, stuns: counter, boosts: counter,
  drifts: counter, jumps: counter, collisions: counter, brakes: counter,
  shortcuts: counter, detours: counter, flights: counter, dives: counter, iceRuns: counter,
}

export function newReport() {
  return Object.fromEntries(Object.entries(reportSchema).map(([key, limit]) =>
    [key, typeof limit === 'number' ? 0 : limit[0]]))
}

// The final timing bucket includes every interval at or above the cap.
export function frameTimeLabel(ms) {
  return ms === reportSchema.frameMs95 ? ms + '+' : ms
}

export function increment(record, key, amount = 1) {
  record[key] = Math.min(record[key] + amount, reportSchema[key])
}

export function validReport(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false
  if (Object.keys(record).length !== Object.keys(reportSchema).length) return false
  for (const key in reportSchema) {
    if (!Object.hasOwn(record, key)) return false
    const limit = reportSchema[key], value = record[key]
    if (typeof limit === 'number'
      ? !Number.isSafeInteger(value) || value < 0 || value > limit
      : !limit.includes(value)) return false
  }
  return true
}

export function validBuild(value) {
  return typeof value === 'string' && (value === 'development' || /^[A-Za-z0-9_-]{12}$/.test(value))
}
