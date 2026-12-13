export const floatBytes = Float64Array.BYTES_PER_ELEMENT

// Keep the original offset and length of a sliced WebSocket buffer.
export function packetView(data) {
  return ArrayBuffer.isView(data)
    ? new DataView(data.buffer, data.byteOffset, data.byteLength)
    : new DataView(data)
}
