// Both the lit scene and its shadow/reflection passes read the same stream.
// One signed material byte and the original RGB bytes share an integer word.
// Coverage remains a float, including negative screen-door opacity.
const fields = Object.freeze({ point: 3, ink: 1, tex: 3, axis: 3 })
const colorBits = 24
export const stride = Object.values(fields).reduce((sum, size) => sum + size)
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
  for (const [i, size] of Object.values(fields).entries()) {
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
export function surfaceBuffer(gl) {
  const indices = new Uint16Array(faces * 6)
  for (let i=0, v=0; i<indices.length; i+=6, v+=4) {
    indices[i]=indices[i+3]=v
    indices[i+1]=v+1
    indices[i+2]=indices[i+4]=v+2
    indices[i+5]=v+3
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
  return { elements, upload }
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
