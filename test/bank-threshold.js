import { strikes, strikeSeconds } from '../public/recordings.js'

// Leave half a slot for decoder padding when recognizing instrument notes.
export const bankThreshold = (strikes.length - 0.5) * strikeSeconds
