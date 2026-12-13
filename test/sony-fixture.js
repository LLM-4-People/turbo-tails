import { crc32 } from 'node:zlib'

// Fixtures follow hid-playstation output formats. IDs are passed separately
// by WebHID, but the checksum must include both the direction and the ID.
export function device(productId, reportId, count) {
  const items = count ? [{ reportSize: 8, reportCount: count }] : undefined
  return { vendorId: 0x054c, productId, collections: [{ outputReports: [{ reportId, items }] }] }
}

// Simulate a WebHID DataView starting partway into the browser's buffer.
export function input(bytes = {}) {
  const packet = new Uint8Array(87)
  const view = new DataView(packet.buffer, 5, 77)
  packet.set([0xa1, 0x31, 0x80, 127, 128, 127, 128, 0, 0, 0xa8, 8], 3)
  for (const [i, b] of Object.entries(bytes)) view.setUint8(Number(i), b)
  view.setUint32(73, crc32(packet.subarray(3, 78)), true)
  return view
}
