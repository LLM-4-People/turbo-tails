// Both the lit scene and its shadow/reflection passes read the same stream.
// One signed material byte and the original RGB bytes share an integer word.
// Coverage remains a float, including negative screen-door opacity.
const fields = Object.freeze({ point: 3, ink: 1, tex: 3, axis: 3 })
const attributes = Object.values(fields)
const colorBits = 24
export const stride = attributes.reduce((sum, size) => sum + size)
// A negative scale takes the existing coverage path even at full opacity.
// The smallest retained opacity times coverage then exceeds 469 in
// magnitude. Undo the exponent shift exactly before interpolation.
export const fallScale = -(2 ** 24)
export const ink = (material, color) => (material << colorBits) | (color & 0xffffff)

export function rgb(n, divisor = 255) {
  return [((n >> 16) & 255) / divisor, ((n >> 8) & 255) / divisor, (n & 255) / divisor]
}

// Emissive colours use compact fractions. For an exact match with a
// painted surface, keep the original bytes until the shader divides.
export function shaderPalette(name, rows, column, exact = false) {
  const colors = rows.map(row => exact
    ? `vec3(${rgb(row[column], 1)})/255.`
    : `vec3(${rgb(row[column]).map(c => c.toFixed(3))})`)
  return `const vec3 ${name}[${rows.length}]=vec3[${rows.length}](${colors});`
}

export function bindSurface(gl, first = 0) {
  const bytes = Float32Array.BYTES_PER_ELEMENT
  let offset = first * stride * bytes
  for (let i = 0; i < attributes.length; i++) {
    const size = attributes[i]
    gl.enableVertexAttribArray(i)
    if (size === 1) gl.vertexAttribIPointer(i, size, gl.INT, stride * bytes, offset)
    else gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * bytes, offset)
    offset += size * bytes
  }
}

// WebGL2 reserves 0xffff for primitive restart. Reuse one short index
// pattern by moving all attribute origins together on larger views.
const faces = 16383
const words = faces * 4 * stride
function indexQuad(indices, i, v) {
  indices[i] = indices[i + 3] = v
  indices[i + 1] = v + 1
  indices[i + 2] = indices[i + 4] = v + 2
  indices[i + 5] = v + 3
}

// Vehicle panels share their column of two corners. Use one bounded
// short-index page for the pack, including ordinary faces between rows.
// Everything outside it retains the fixed index pattern. A pack larger
// than the page simply continues with independent quads.
function panelPage(gl, plain) {
  const indices = new Uint16Array(faces * 6)
  const minRow = 3
  const layout = new Uint32Array(Math.floor(faces / minRow))
  const page = gl.createVertexArray(), buffer = gl.createBuffer()
  if (!page || !buffer) throw Error('Panel buffers unavailable')
  gl.bindVertexArray(page)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices.byteLength, gl.DYNAMIC_DRAW)
  gl.bindVertexArray(null)
  let origin = 0, next = 0, used = 0, start = 0, padding = 0
  let previous = -1, valid = 0, cursor = 0, dirty = -1
  const rows = {
    saved: 0,
    rewind: 0,
    reset() {
      used = cursor = rows.saved = 0
      dirty = -1
    },
    reserve(base, count, wheel) {
      if (count < minRow) return 0
      const first = base / stride
      if (!used) {
        origin = next = first
        start = first / 4 * 6
      }
      const gap = (first - next) / 4
      const end = used + (gap + count) * 6
      if (end > indices.length) return 0
      // Consecutive rows may reclaim the preceding row's alignment gap.
      rows.rewind = used && !gap ? padding : 0
      const column = first - rows.rewind
      // Every moving point is fresh, but the indices depend only on
      // the preceding ordinary faces, column count and winding. Both
      // lengths fit in 14 bits. Reuse the exact common prefix on the GPU.
      const key = (gap << 15) | (count << 1) | (wheel ? 1 : 0)
      if (cursor < valid && layout[cursor] === key) used = end
      else {
        if (dirty < 0) {
          dirty = used
          valid = cursor
        }
        layout[cursor] = key
        for (; next < first; next += 4, used += 6) indexQuad(indices, used, next - origin)
        // The two generators wind oppositely around the shared diagonal.
        const b = wheel ? 1 : 2, d = 3 - b
        for (let i = 0, v = column - origin; i < count; i++, v += 2, used += 6) {
          indices[used] = indices[used + 3] = v
          indices[used + 1] = v + b
          indices[used + 2] = indices[used + 4] = v + 3
          indices[used + 5] = v + d
        }
      }
      cursor++
      // Keep the static suffix aligned to the four-corner grid.
      const stop = column + 2 * (count + 1)
      next = (stop + 3) & ~3
      padding = next - stop
      rows.saved += (count - (next - first) / 4) * 6
      return (next - first) * stride
    },
    upload() {
      if (!used || (origin === previous && dirty < 0)) return
      gl.bindVertexArray(page)
      if (origin !== previous) {
        bindSurface(gl, origin)
        previous = origin
      }
      if (dirty >= 0) {
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, dirty * 2, indices, dirty, used - dirty)
        valid = cursor
      }
      gl.bindVertexArray(null)
    },
    elements(begin, end) {
      const stop = start + used
      if (!used || end <= start) return plain(begin, end)
      if (begin < start) plain(begin, start)
      if (begin < stop) {
        const first = Math.max(begin, start)
        gl.bindVertexArray(page)
        gl.drawElements(gl.TRIANGLES, Math.min(stop, end) - first, gl.UNSIGNED_SHORT, (first - start) * 2)
        gl.bindVertexArray(null)
      }
      if (end > stop) plain(Math.max(begin, stop) - rows.saved, end - rows.saved)
    },
  }
  return rows
}

export function surfaceBuffer(gl, panels = false) {
  const indices = new Uint16Array(faces * 6)
  for (let i=0, v=0; i<indices.length; i+=6, v+=4) {
    indexQuad(indices, i, v)
  }
  const vertices = gl.createBuffer()
  const buffer = gl.createBuffer()
  if (!vertices || !buffer) throw Error('Surface buffers unavailable')
  const pages = []
  // Allocate a page only when the upload actually crosses into it.
  function reserve(limit) {
    gl.bufferData(gl.ARRAY_BUFFER, limit * Int32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW)
    // On growth a failed allocation may leave the smaller buffer bound.
    // The initial allocation is already checked with the render targets.
    if (pages.length && gl.getError()) throw Error('Surface buffer could not grow')
    for (let start = pages.length * words; start < limit; start += words) {
      const page = start ? gl.createVertexArray() : null
      if (start && !page) throw Error('Surface vertex array unavailable')
      pages.push(page)
      gl.bindVertexArray(page)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
      bindSurface(gl, start / stride)
    }
    gl.bindVertexArray(null)
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  reserve(words)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  function upload(data, count) {
    if (!count) return
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    if (count > pages.length * words) reserve(Math.ceil(count / words) * words)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count)
    rows?.upload()
  }
  const draw = (start, count) => gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, start * 2)
  const size = indices.length
  function elements(begin, end) {
    if (end <= size) return draw(begin, end - begin)
    while (begin < end) {
      const offset = begin % size
      const count = Math.min(size - offset, end - begin)
      gl.bindVertexArray(pages[Math.floor(begin / size)])
      draw(offset, count)
      begin += count
    }
    gl.bindVertexArray(null)
  }
  const rows = panels ? panelPage(gl, elements) : null
  return { rows, elements: rows ? rows.elements : elements, upload }
}

export function surfaceStream(vertices) {
  const data = new Int32Array(vertices * stride)
  const value = new Float32Array(data.buffer)
  function point(i, p, stamp, u, v, alpha, normal) {
    value[i] = p[0]
    value[i + 1] = p[1]
    value[i + 2] = p[2]
    data[i + 3] = stamp
    value[i + 4] = u
    value[i + 5] = v
    value[i + 6] = alpha
    value[i + 7] = normal[0]
    value[i + 8] = normal[1]
    value[i + 9] = normal[2]
  }
  return { data, point, points: value }
}

// Opaque faces grow from the front, blended faces from the back. When
// they meet, insert an index page between the runs without reordering
// either one. Keep raw words intact, including packed material bytes.
export function surfaceBatch(previous, split) {
  const next = surfaceStream(((previous?.data.length ?? words) + words) / stride)
  if (previous) {
    const { data } = previous
    next.data.set(data.subarray(0, split))
    next.data.set(data.subarray(split), split + next.data.length - data.length)
  }
  return next
}

// A driver can fold division by 255 into a rounded reciprocal. Expand the
// high 16 bits exactly before adding the remainder to match Float32(n/255).
export const surfaceInputs = `
${Object.entries(fields).map(([name, size], i) =>
  `layout(location=${i}) in ${size === 1 ? 'int' : 'vec' + size} ${name};`
).join('\n')}
// @glsl
bool readSurface(out int material,out vec2 uv,out vec4 paint){
  material=ink>>${colorBits};
  uv=tex.xy;
  ivec3 rgb=ivec3(ink>>16,ink>>8,ink)&255;
  bool falling=abs(tex.z)>256.;
  float a=falling?tex.z/${fallScale}.:tex.z;
  paint=vec4((vec3(rgb*257)+vec3(rgb)/255.)/65536.,a);
  return falling;
}
// @endglsl
`
