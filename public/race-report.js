import { cars, circuits, maxLaps, maxRacers, pilots, powerScale } from './track.js'
import { formatField } from './race-rules.js'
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
const original = {
  version: [1],
  mode: ['solo', 'split', 'online', 'tutorial'],
  outcome: ['left', 'finish', 'timeout', 'restart', 'close', 'disconnect', 'error'],
  locale: Object.keys(languages),
  input: ['keys', 'touch', 'pad', 'tilt'],
  renderer: ['webgl', 'canvas'],
  display: ['landscape', 'portrait', 'square'],
  tilt: ['off', 'unsupported', 'permission', 'denied', 'idle', 'waiting', 'active', 'stale'],
  autoGas: flag, cup: flag,
  // Versions 1 and 2 shipped with circuit IDs 0–11.
  circuit: 11, car: cars.length - 1, driver: pilots.length - 1,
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

// Version 1 has no stage information. Keep its exact shape through the
// journal, upload and export so the dashboard can distinguish missing data.
export const frameStages = ['Gap', 'Update', 'Feedback', 'Render']
export const frameGroups = [...frameStages, 'Mixed']
const timed = {
  ...original, version: [2],
  measuredFrames: original.frames, catchupFrames: original.frames,
  reducedFrames: original.frames, canvasFrames: original.frames,
  stateGaps: original.frames, maxStateGapMs: original.worstMs,
}
for (const stage of frameStages) {
  timed['total' + stage + 'Ms'] = milliseconds
  timed['worst' + stage + 'Ms'] = original.worstMs
}
for (const group of frameGroups) {
  timed['slow' + group] = original.slowFrames
  timed['stall' + group] = original.stalls
}

// A shared-screen game and an online room can use the same race format.
// Keep this independent of mode and leave it absent from older records.
export const reportSchema = {
  ...timed, version: [3], circuit: circuits.length - 1,
  format: [...formatField.choices, null],
}

function schema(version) {
  return version === 1 ? original : version === 2 ? timed : reportSchema
}

export function newReport(version = reportSchema.version[0]) {
  const shape = schema(version)
  if (version !== shape.version[0]) throw RangeError('Unsupported race report version')
  return Object.fromEntries(Object.entries(shape).map(([key, limit]) =>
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
  const shape = schema(record.version)
  if (Object.keys(record).length !== Object.keys(shape).length) return false
  for (const key in shape) {
    if (!Object.hasOwn(record, key)) return false
    const limit = shape[key], value = record[key]
    if (typeof limit === 'number'
      ? !Number.isSafeInteger(value) || value < 0 || value > limit
      : !limit.includes(value)) return false
  }
  // A driving lesson has no competition rules. Never count it as Classic.
  if (shape === reportSchema && (record.mode === 'tutorial') !== (record.format === null)) return false
  if (shape === original) return true
  const n = record.measuredFrames
  if (n > record.frames || record.catchupFrames > n || record.canvasFrames + record.reducedFrames > n ||
      (record.stateGaps && record.mode !== 'online') || (!record.stateGaps && record.maxStateGapMs)) return false
  for (const stage of frameStages) {
    const total = record['total' + stage + 'Ms']
    if ((!n && total) || record['worst' + stage + 'Ms'] > total) return false
  }
  let slow = 0, stalls = 0
  for (const group of frameGroups) {
    const delayed = record['slow' + group], stopped = record['stall' + group]
    if (stopped > delayed) return false
    slow += delayed
    stalls += stopped
  }
  // Every unassigned stall must fit inside an unassigned slow interval.
  // Individual stall counters and the overall count saturate independently.
  const missingSlow = record.slowFrames - slow
  const missingStalls = record.stalls - Math.min(stalls, shape.stalls)
  return slow <= n && missingSlow <= record.frames - n && missingStalls >= 0 && missingStalls <= missingSlow
}

export function validBuild(value) {
  return typeof value === 'string' && (value === 'development' || /^[A-Za-z0-9_-]{12}$/.test(value))
}
