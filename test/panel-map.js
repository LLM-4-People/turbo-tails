import assert from 'node:assert/strict'
import { stride } from '../public/stream.js'

// Reconstruct the logical triangle list from WebGL uploads. The panel
// page has its own attribute origin and is surrounded by static pages.
export function panelMap() {
  const origins = new Map()
  let current, page, indices, start, end, saved, uploaded
  return {
    bindVertexArray(handle) { current = handle },
    vertexAttribPointer(index, size, type, normalized, pitch, offset) {
      if (index === 0 && pitch === stride * 4) origins.set(current, offset / pitch)
    },
    reset() {
      uploaded = false
      start = end = saved = 0
    },
    load(data, first, count) {
      assert.ok(!uploaded, 'one panel update per view')
      uploaded = true
      page ??= current
      assert.ok(page)
      assert.equal(page, current)
      assert.equal(first % 6, 0)
      assert.equal(count % 6, 0)
      indices ??= new Uint16Array(data.length)
      indices.set(data.subarray(first, first + count), first)
      for (let i = first; i < first + count; i += 6) {
        assert.equal(indices[i], indices[i + 3])
        assert.equal(indices[i + 2], indices[i + 4])
      }
    },
    draw(count, offset) {
      if (!page || current !== page) return
      const origin = origins.get(page)
      assert.equal(origin % 4, 0)
      start = origin / 4
      const limit = offset / 2 + count
      assert.ok(limit <= indices.length)
      if (start + limit / 6 <= end) return
      end = start + limit / 6
      const last = Math.max(...indices.subarray(limit - 6, limit))
      saved = end - start - Math.ceil((last + 1) / 4)
    },
    get saved() { return saved },
    offset(face) {
      if (face >= start && face < end) return (face - start) * 12
      return (face >= end ? face - saved : face) % (0xffff >> 2) * 12
    },
    vertex(face, corner = 0) {
      if (face >= start && face < end)
        return start * 4 + indices[(face - start) * 6 + (corner === 3 ? 5 : corner)]
      return (face >= end ? face - saved : face) * 4 + corner
    },
  }
}
