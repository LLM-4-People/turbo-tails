import { floatBytes, packetView } from './binary.js'

// The general packet carries digital axes in two bits each and a float64
// for every other value. The two kinds of full braking remain distinct.
const analogue = 3
const driftFlag = 16, useFlag = 32
const extended = 0xffff
const header = 3

// Gas code 2 tags a short header with a three-bit mode and 11-bit sequence.
// Mode 0 is idle. Modes 1–3 use full throttle and digital steering. Modes
// 4–7 carry the sign and drift bit of a full-throttle analogue turn.
// Long sequences and other controls, including -0 gas, use the general form.
const shortGas = 2, gasShift = 6, short = shortGas << (8 + gasShift)
const sequenceBits = 11, sequenceLimit = 1 << sequenceBits
const stickMode = 4, driftMode = 2
const steering = [0, 0, -1, 1]
const sign = 0x80, magnitude = 0x3f
const smallSize = 2, stickSize = smallSize + floatBytes - 1

function checkSequence(seq) {
  if (!Number.isSafeInteger(seq) || seq < 1) throw new RangeError('Invalid input sequence')
}

export function createInputEncoder() {
  // Three axes plus the optional extended sequence.
  const bytes = new Uint8Array(header + floatBytes * 4)
  const writer = packetView(bytes)
  // Copy the selected prefix. Queued writes can outlive the next sample.
  return (seq, input, compact = true) => {
    if (!compact) return JSON.stringify({ type: 'input', seq, input })
    checkSequence(seq)
    const { drift, use } = input
    const steer = input.steer ?? 0, gas = input.gas ?? 0, brake = input.brake ?? false
    const direction = Object.is(steer, 0) ? 0 : steer === 1 ? 1 : steer === -1 ? 2 : analogue
    if (seq < sequenceLimit && brake === false && !use) {
      let mode = -1
      if (gas === 1) {
        if (direction === analogue) {
          // The high byte of a typical stick sample is 3f or bf. Keep its
          // sign in the mode and leave all 56 other bits untouched.
          writer.setFloat64(1, steer)
          const top = bytes[1]
          if ((top & ~sign) === magnitude) mode = stickMode | (drift ? driftMode : 0) | (top >>> 7)
        } else if (!drift) mode = direction === 0 ? 1 : direction === 1 ? 3 : 2
      } else if (!drift && !direction && Object.is(gas, 0)) mode = 0
      if (mode >= 0) {
        writer.setUint16(0, short | (mode << sequenceBits) | seq)
        return bytes.slice(0, mode < stickMode ? smallSize : stickSize)
      }
    }
    const throttle = Object.is(gas, 0) ? 0 : gas === 1 ? 1 : analogue
    const pedal = brake === false ? 0 : brake === true ? 1 : brake === 1 ? 2 : analogue
    bytes[0] = direction | (pedal << 2) | (drift ? driftFlag : 0) | (use ? useFlag : 0) | (throttle << gasShift)
    writer.setUint16(1, Math.min(seq, extended))
    let offset = header
    if (seq >= extended) {
      writer.setFloat64(offset, seq)
      offset += floatBytes
    }
    if (direction === analogue) {
      writer.setFloat64(offset, steer)
      offset += floatBytes
    }
    if (throttle === analogue) {
      writer.setFloat64(offset, gas)
      offset += floatBytes
    }
    if (pedal === analogue) {
      writer.setFloat64(offset, brake)
      offset += floatBytes
    }
    return bytes.slice(0, offset)
  }
}

function stick(view, mode) {
  // For a 3f prefix the four remaining exponent bits select powers of
  // two from -15 through 0. Scaling the exact 53-bit integer is lossless.
  const high = view.getUint32(1) & 0xffffff
  const mantissa = (0x100000 | (high & 0xfffff)) * 0x100000000 + view.getUint32(5)
  const value = mantissa * (1 << (high >>> 20)) * 2 ** -67
  return mode & 1 ? -value : value
}

export function decodeInput(data) {
  const view = packetView(data)
  const flags = view.getUint8(0)
  const throttle = flags >>> gasShift
  if (throttle === shortGas) {
    const word = view.getUint16(0)
    const seq = word & (sequenceLimit - 1), mode = (word & ~short) >>> sequenceBits
    checkSequence(seq)
    const digital = mode < stickMode
    if (view.byteLength !== (digital ? smallSize : stickSize)) throw new RangeError('Invalid short input')
    const input = {
      steer: digital ? steering[mode] : stick(view, mode),
      gas: mode ? 1 : 0,
      brake: false,
      drift: !digital && !!(mode & driftMode),
      use: false,
    }
    return { type: 'input', seq, input }
  }
  let seq = view.getUint16(1)
  let offset = header
  if (seq === extended) {
    seq = view.getFloat64(offset)
    offset += floatBytes
  }
  checkSequence(seq)
  const direction = flags & analogue, pedal = (flags >>> 2) & analogue
  const steer = direction === analogue ? view.getFloat64(offset) : direction === 2 ? -1 : direction
  if (direction === analogue) offset += floatBytes
  const gas = throttle === analogue ? view.getFloat64(offset) : throttle
  if (throttle === analogue) offset += floatBytes
  const brake = pedal === analogue ? view.getFloat64(offset) : pedal === 2 ? 1 : !!pedal
  if (pedal === analogue) offset += floatBytes
  if (offset !== view.byteLength) throw new RangeError('Trailing input data')
  const input = { steer, gas, brake, drift: !!(flags & driftFlag), use: !!(flags & useFlag) }
  return { type: 'input', seq, input }
}
