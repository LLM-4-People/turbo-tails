// Shared by the audio encoder and the player. The instrument bank uses
// fixed-duration slots. Engine loop lengths are exact source frame counts.
export const strikePath = 'art/combo.mp3'
export const strikeRate = 32000
export const strikeSeconds = 0.625
// Bank order, reference MIDI pitch and stereo placement. Trombone and
// sax have steady windows of 13 and 15 cycles for sustained notes.
export const strikes = [
  { pitch: 74, pan: -0.23 },
  { pitch: 67, pan: -0.23 },
  { pitch: 62, pan: -0.31, offset: 1600, frames: 1416, tone: 1290 },
  { pitch: 36, pan: 0 },
  { pitch: 64, pan: 0.25, offset: 2464, frames: 1457, tone: 1930 },
  { pitch: 72, pan: 0.38 },
  { pitch: 79, pan: -0.46 },
  { pitch: 0, pan: 0 },
  { pitch: 0, pan: -0.07 },
  { pitch: 0, pan: 0.28 },
  { pitch: 0, pan: -0.4 },
  { pitch: 0, pan: 0.21 },
  { pitch: 0, pan: 0.32 },
  { pitch: 0, pan: -0.19 },
]

export const enginePath = 'art/engine.mp3'
export const engineRate = 24000
export const engineLoops = [
  { offset: 0.1, frames: 29286 },
  { offset: 1.5, frames: 27109 },
]
