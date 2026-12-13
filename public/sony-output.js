// Sony's Linux hid-playstation driver defines the motor flags, sequence and
// checksums. WebHID carries the report ID separately from the payload.
const dualSense = [0x0ce6, 0x0df2]
export const sonyFilters = [...dualSense, 0x05c4, 0x09cc].map((productId) => ({
  vendorId: 0x054c,
  productId,
}))

// Bluetooth checksums cover the HIDP direction byte, report ID and payload.
// The table is shared with input validation, which can run at 1 kHz.
const wirelessLength = 77
const crcOffset = wirelessLength - 4
const crc = new Uint32Array(256)
for (let i = 0; i < crc.length; i++) {
  let x = i
  for (let j = 0; j < 8; j++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
  crc[i] = x
}
const step = (x, byte) => (x >>> 8) ^ crc[(x ^ byte) & 255]
function checksum(direction, reportId, data) {
  let x = step(step(-1, direction), reportId)
  for (let i = 0; i < crcOffset; i++) x = step(x, data.getUint8(i))
  return ~x >>> 0
}

function outputReport(collections, id) {
  for (const collection of collections ?? []) {
    const report = collection.outputReports?.find((r) => r.reportId === id)
    if (report) return report
    const nested = outputReport(collection.children, id)
    if (nested) return nested
  }
}

const strength = (v) => (Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 255) : 0)

export function sonyOutput(device) {
  if (!sonyFilters.some((f) => device?.vendorId === f.vendorId && device.productId === f.productId))
    return null
  const sense = dualSense.includes(device.productId)
  const wired = outputReport(device.collections, sense ? 0x02 : 0x05)
  const radio = outputReport(device.collections, sense ? 0x31 : 0x11)
  if (!!wired === !!radio) return null

  const wireless = !!radio
  const { reportId, items } = radio || wired
  const length = wireless ? wirelessLength : sense ? 47 : 31
  const bits = items?.reduce((sum, field) => sum + field.reportSize * field.reportCount, 0)
  if (items && !(bits >= length * 8)) return null
  const offset = wireless ? 2 : 0
  const right = offset + (sense ? 2 : 3)
  return {
    wireless,
    reportId,
    encode(strong = 0, weak = 0, sequence = 0) {
      const bytes = new Uint8Array(length)
      if (wireless) {
        // DualShock 4 uses HID + CRC and the standard 4 ms polling interval.
        bytes[0] = sense ? (sequence & 15) << 4 : 0xc4
        bytes[1] = sense ? 0x10 : 0
      }
      // Select compatible vibration on all DualSense firmware. Leave the
      // microphone, speaker, lights and trigger control flags clear.
      bytes[offset] = sense ? 3 : 1
      bytes[right] = strength(weak)
      bytes[right + 1] = strength(strong)
      if (wireless) {
        const view = new DataView(bytes.buffer)
        view.setUint32(crcOffset, checksum(0xa2, reportId, view), true)
      }
      return bytes
    },
  }
}

// The extended Bluetooth report uses a vendor-defined field. Windows may
// stop updating Gamepad after the first DualSense output switches modes.
// Return the same 18-button layout as Chrome, updating one object per pad.
const face = [0x20, 0x40, 0x10, 0x80]
const directions = [1, 9, 8, 10, 2, 6, 4, 5] // U, UR, R, DR, D, DL, L, UL
export function sonyInput(reportId, data, reuse) {
  // An embedded game receives DataViews created by its own window.
  if (reportId !== 0x31 || !ArrayBuffer.isView(data) ||
      typeof data.getUint32 !== 'function' || data.byteLength !== wirelessLength)
    return null
  if (data.getUint32(crcOffset, true) !== checksum(0xa1, reportId, data)) return null
  const state = reuse ?? {}
  state.axes ??= [0, 0, 0, 0]
  state.buttons ??= Array.from({ length: 18 }, () => ({}))
  const front = data.getUint8(8)
  const hat = directions[front & 15] || 0
  const middle = data.getUint8(9)
  const meta = data.getUint8(10)
  for (let i = 0; i < 4; i++) state.axes[i] = data.getUint8(i + 1) / 127.5 - 1
  for (let i = 0; i < 18; i++) {
    let value
    if (i < 4) value = Number(!!(front & face[i]))
    else if (i === 6 || i === 7) value = data.getUint8(i - 1) / 255
    else if (i < 12) value = (middle >> (i - 4)) & 1
    else if (i < 16) value = (hat >> (i - 12)) & 1
    else value = (meta >> (i - 16)) & 1
    const button = state.buttons[i]
    button.value = value
    button.touched = value > 0
    button.pressed = value > 30 / 255
  }
  return state
}
