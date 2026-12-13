import { vertexStride, jointOf, surfaceOf } from './sculpt.js'

// Small Canvas portraits and the no-WebGL race use the same posed triangles.
// Camera space points forward, so the nearest fragment has the largest 1/z.
const shine = [0.048, 0.075, 0.18, 0.39, 0.47, 0.85, 0.82, 0.04, 0]
// A finished badge only needs its canvas pixels.
const stillTile = -1
const nearPlane = 0.01
// Limit scratch space to a few rows while retaining the mesh diagonal.
const stripRows = 4
// The showroom chassis groups nearby quads in draw order. Limit its
// live projection to a neighbourhood of shared vertices, too.
const batchQuads = 256
// Each vertex stores float position and light followed by two integer
// pixel bounds. Both views share the allocation and move together.
const projectedStride = 8
// Walking to the covered interval pays for itself on longer scanlines.
const wideSpan = 12
const edgeTolerance = 1e-7
// Edge tests admit two slightly negative weights. Leave room for both
// and for rounding reciprocal depth to the projected Float32 buffer.
const depthAllowance = 1 + 10 * edgeTolerance
export function createRaster(signal) {
  const buffers = { targets: new WeakMap(), faces: new WeakMap(), projected: new Float32Array(), pixelsAt: null }
  signal?.addEventListener('abort', () => {
    buffers.targets = buffers.faces = buffers.pixelsAt = buffers.projected = null
  }, { once: true })
  function rasterTile(canvas, mesh, bones, lens, light) {
    raster(buffers, canvas, mesh, bones, lens, light, stillTile)
  }
  return { raster: raster.bind(null, buffers), rasterFrame: rasterFrame.bind(null, buffers), rasterTile }
}

// The screen pattern is fixed across every part of a fading kart.
export const covered = (k, row, coverage) => ((k * 7 + row * 13) & 15) < 16 * coverage

function rasterFrame({ targets }, canvas, key = canvas) {
  const { width, height } = canvas
  if (!targets) return
  let target = targets.get(key)
  if (!target || target.frame.width !== width || target.frame.height !== height) {
    const ctx = canvas.getContext('2d')
    const frame = ctx.createImageData(width, height)
    target = { ctx: key === canvas ? ctx : null, frame, depth: new Float32Array(width * height) }
    targets.set(key, target)
  }
  return target
}

// The software race shares one depth buffer across the road, moving
// chassis and articulated drivers. Portraits still own their whole tile.
function raster(buffers, canvas, mesh, bones, lens, light, layer = 0, coverage = 1) {
  const { width, height } = canvas
  if (!buffers.targets || !width || !height) return
  // Consecutive stills share one scratch image and depth buffer. Keep
  // live targets independent for the race, trophy and animated portraits.
  const still = layer === stillTile
  const { ctx, frame, depth } = rasterFrame(buffers, canvas, still ? buffers : canvas)
  const pixels = frame.data
  if (layer < 2) {
    pixels.fill(0)
    depth.fill(0)
  }
  // A sculpted patch moves rigidly with one joint. Keep the original draw
  // order so each visible patch can occlude the following ones.
  let cached = buffers.faces.get(mesh)
  if (!cached) {
    cached = bounds(buffers, mesh)
    if (!still) buffers.faces.set(mesh, cached)
  }
  const { boxes, tail } = cached
  const { vertices, topology, gridEnd } = mesh
  const { projected, pixelsAt } = buffers
  const sx = width * lens[0] * 0.5,
    sy = height * lens[1] * 0.5
  const cy = (height * (1 - lens[2]) - 1) * 0.5
  const half = 1 / (Math.hypot(light[0], light[1], light[2] - 1) || 1)
  let start = 0, offset = 0
  for (let grid = 0; grid < gridEnd; grid += 2) {
    const cols = topology[grid], rows = topology[grid + 1]
    const b = 16 * jointOf(vertices[start * vertexStride + 3])
    const pitch = cols + 1
    // Adjacent strips share a projected row. A rejected strip breaks
    // that continuity, so the next visible one starts with fresh data.
    let previous = 0
    for (let row = 0; row < rows; row += stripRows) {
      const count = Math.min(stripRows, rows - row)
      const next = start + pitch * count
      if (visible(depth, width, height, boxes, offset, bones, b, lens[3], sx, sy, cy)) {
        const kept = previous ? pitch : 0
        if (previous) projected.copyWithin(0, previous, previous + pitch * projectedStride)
        project(projected, pixelsAt, vertices, bones, b, lens, light, width, height, sx, sy, cy,
          start + kept, next + pitch, half, kept * projectedStride)
        previous = pitch * count * projectedStride
        paint(projected, pixelsAt, width, pixels, depth, coverage, cols, count)
      } else previous = 0
      start = next
      offset += 6
    }
    start += pitch
  }
  if (tail) {
    const b = 16 * jointOf(vertices[start * vertexStride + 3])
    for (let i = 0; i < tail.length; i++) {
      const { first, last, indices } = tail[i]
      project(projected, pixelsAt, vertices, bones, b, lens, light, width, height, sx, sy, cy,
        start + first, start + last, half)
      paint(projected, pixelsAt, width, pixels, depth, coverage, 0, 1, indices, first)
    }
  }
  if (layer === 1 || layer === 3) return
  // Compare opposite neighbours to distinguish recessed seams from sloped fur.
  const step = Math.max(1, Math.round(width / 64))
  const dy = step * width
  for (let start = dy; start < depth.length - dy; start += width) {
    for (let i = start + step; i < start + width - step; i++) {
      const z = depth[i]
      if (!z) continue
      const x = Math.max(0, depth[i - step] + depth[i + step] - 2 * z)
      const y = Math.max(0, depth[i - dy] + depth[i + dy] - 2 * z)
      const k = Math.min(0.24, ((x + y) * sx * 0.058) / (z * step))
      pixels[4 * i] *= 1 - k
      pixels[4 * i + 1] *= 1 - k
      pixels[4 * i + 2] *= 1 - 0.72 * k
    }
  }
  const target = ctx ?? canvas.getContext('2d')
  target.putImageData(frame, 0, 0)
}

// Record an integer sample as 2n, the open interval after it as 2n+1.
// Then (min + 1) >> 1 and max >> 1 are the clipped ceil and floor.
// The original Float32 coordinates still drive all edge and depth tests.
function pixelBound(x, limit) {
  const floor = x | 0
  return x < 0 ? -1 : x > limit - 1 ? 2 * limit - 1 : floor * 2 + (x !== floor)
}

// Each grid, and the independently indexed chassis at the end of a
// showroom mesh, uses a single transform. Keep the source precision.
function project(p, q, v, bones, b, lens, light, width, height, sx, sy, cy, start, end, half, skip = 0) {
  const cx = (width - 1) * 0.5, roll = lens[3]
  const last = end * vertexStride
  const lx = light[0],
    ly = light[1],
    lz = light[2]
  const ux = bones[b], uy = bones[b + 1], uz = bones[b + 2],
    vx = bones[b + 4], vy = bones[b + 5], vz = bones[b + 6],
    wx = bones[b + 8], wy = bones[b + 9], wz = bones[b + 10],
    tx = bones[b + 12], ty = bones[b + 13], tz = bones[b + 14]
  for (let i = start * vertexStride, k = skip; i < last; i += vertexStride, k += projectedStride) {
    const x = v[i],
      y = v[i + 1],
      z = v[i + 2]
    const a = ux * x + vx * y + wx * z + tx
    const h = uy * x + vy * y + wy * z + ty
    const d = uz * x + vz * y + wz * z + tz
    if (d < nearPlane) {
      p[k + 2] = 0
      continue
    }
    const iz = 1 / d
    // Round once to match the projected Float32 positions at pixel boundaries.
    const px = Math.fround(cx + sx * (a - roll * h) * iz)
    const py = Math.fround(cy - sy * (h + roll * a) * iz)
    p[k] = px
    p[k + 1] = py
    p[k + 2] = iz
    q[k + 6] = pixelBound(px, width)
    q[k + 7] = pixelBound(py, height)
    const u = v[i + 4],
      j = v[i + 5],
      w = v[i + 6],
      material = surfaceOf(v[i + 3])
    const nx = ux * u + vx * j + wx * w
    const ny = uy * u + vy * j + wy * w
    const nz = uz * u + vz * j + wz * w
    const scale =
      (nx * a + ny * h + nz * d > 0 ? -1 : 1) / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
    const sun = scale * (nx * lx + ny * ly + nz * lz)
    const rim = 1 - Math.min(1, Math.abs(nz * scale))
    const diffuse = material === 8 ? 1 : 0.63 + 0.42 * Math.max(-0.3, sun) + 0.06 * ny * scale
    const cos = Math.max(0, (sun - nz * scale) * half)
    const fourth = (cos * cos) ** 2
    const eighth = fourth * fourth
    const glint = shine[material] * (material < 3 ? eighth : (eighth * eighth) ** 2)
    const edge = material === 8 ? 0 : rim * rim * (0.15 + 0.3 * Math.max(0, nx * scale))
    p[k + 3] = iz * 255 * (v[i + 7] * diffuse + glint + 0.66 * edge)
    p[k + 4] = iz * 255 * (v[i + 8] * diffuse + glint + 0.81 * edge)
    p[k + 5] = iz * 255 * (v[i + 9] * diffuse + glint + edge)
  }
}

// Walk the same two triangles per quad as meshIndices. Grid corners
// follow from the row pitch, showroom extras already have four indices.
function paint(p, q, width, pixels, depth, coverage, cols, rows, tail, offset = 0) {
  const pitch = (cols + 1) * projectedStride
  const length = tail ? tail.length / 2 : cols * 2
  for (let j = 0; j < rows; j++) {
    const base = j * pitch - offset * projectedStride
    for (let i = 0; i < length; i++) {
      let a, b, c
      const half = i & 1
      if (tail) {
        const k = (i >> 1) * 4
        a = base + projectedStride * tail[k]
        b = base + projectedStride * tail[k + 1 + half]
        c = base + projectedStride * tail[k + 2 + half]
      } else {
        a = base + (i >> 1) * projectedStride
        b = a + projectedStride + half * pitch
        c = a + pitch + (1 - half) * projectedStride
      }
      const xA = q[a + 6], xB = q[b + 6], xC = q[c + 6]
      const yA = q[a + 7], yB = q[b + 7], yC = q[c + 7]
      const x0 = (Math.min(xA, xB, xC) + 1) >> 1, x1 = Math.max(xA, xB, xC) >> 1
      const y0 = (Math.min(yA, yB, yC) + 1) >> 1, y1 = Math.max(yA, yB, yC) >> 1
      if ((x0 > x1) | (y0 > y1)) continue
      const za = p[a + 2], zb = p[b + 2], zc = p[c + 2]
      if (!za || !zb || !zc) continue
      const x = p[a], xb = p[b], xc = p[c]
      const y = p[a + 1], yb = p[b + 1], yc = p[c + 1]
      const bx = xb - x, by = yb - y, cx = xc - x, cy = yc - y
      const det = bx * cy - by * cx
      if (Math.abs(det) < 0.000001) continue
      const du = cy / det,
        dv = -by / det
      // Reuse the lit vertex colors across every pixel of this triangle.
      const ra = p[a + 3], ga = p[a + 4], ba = p[a + 5]
      const rb = p[b + 3], gb = p[b + 4], bb = p[b + 5]
      const rc = p[c + 3], gc = p[c + 4], bc = p[c + 5]
      // The closest vertex bounds the whole triangle. Include the same
      // margin as the strip test for accepted samples just outside an edge.
      const nearest = Math.max(za, zb, zc) * depthAllowance
      const wide = x1 - x0 >= wideSpan
      for (let row = y0; row <= y1; row++) {
        let k = (row * width + x0) >>> 0
        let end = (row * width + x1) >>> 0
        // Trim only the right edge. Barycentric sums still start at x0,
        // keeping the original rounding at every surviving sample.
        if (depth[end] >= nearest) {
          do {
            end--
          } while (end >= k && depth[end] >= nearest)
          if (end < k) continue
        }
        let u = (x0 - x) * du - ((row - y) * cx) / det
        let v = (x0 - x) * dv + ((row - y) * bx) / det
        // Walk to the first covered sample without interpolating depth.
        // Keep repeated additions so shared edges round exactly as before.
        if (wide) {
          while (u < -edgeTolerance || v < -edgeTolerance || 1 - u - v < -edgeTolerance) {
            u += du
            v += dv
            if (++k > end) break
          }
        }
        for (; k <= end; k++, u += du, v += dv) {
          const w = 1 - u - v
          const z = za * w + zb * u + zc * v
          const outside = (u < -edgeTolerance) | (v < -edgeTolerance)
          if (outside | (w < -edgeTolerance) | (depth[k] >= z)) {
            // After entry, u or v can leave the triangle only once. Test w
            // for an early exit only when both increments make it monotone.
            if (wide && (outside || (w < -edgeTolerance && du >= 0 && dv >= 0))) break
            continue
          }
          if (coverage < 1 && !covered(k, row, coverage)) continue
          depth[k] = z
          const distance = 1 / z
          const pixel = k * 4
          pixels[pixel] = (ra * w + rb * u + rc * v) * distance
          pixels[pixel + 1] = (ga * w + gb * u + gc * v) * distance
          pixels[pixel + 2] = (ba * w + bb * u + bc * v) * distance
          pixels[pixel + 3] = 255
        }
      }
    }
  }
}

// Bound each strip in the original local axes.
function bounds(buffers, { vertices, topology, gridEnd }) {
  let count = 0
  for (let i = 1; i < gridEnd; i += 2) count += Math.ceil(topology[i] / stripRows)
  const boxes = new Float32Array(count * 6)
  let start = 0, largest = 0, offset = 0
  for (let grid = 0; grid < gridEnd; grid += 2) {
    const w = topology[grid], rows = topology[grid + 1]
    const h = Math.min(rows, stripRows)
    const pitch = (w + 1) * vertexStride
    largest = Math.max(largest, (w + 1) * (h + 1))
    for (let row = 0; row < rows; row += stripRows) {
      const next = start + Math.min(rows - row, stripRows) * pitch
      const end = next + pitch
      for (let axis = 0; axis < 3; axis++) {
        let min = Infinity, max = -Infinity
        for (let at = start + axis; at < end; at += vertexStride) {
          min = Math.min(min, vertices[at])
          max = Math.max(max, vertices[at])
        }
        boxes[offset++] = min
        boxes[offset++] = max
      }
      start = next
    }
    start += pitch
  }
  // Each batch references the original indices and can overlap the next
  // batch at shared corners. A new projection only needs its own range.
  const tail = gridEnd < topology.length ? [] : null
  for (let i = gridEnd; i < topology.length; i += batchQuads * 4) {
    const indices = topology.subarray(i, i + batchQuads * 4)
    let first = indices[0], last = first
    for (let j = 1; j < indices.length; j++) {
      first = Math.min(first, indices[j])
      last = Math.max(last, indices[j])
    }
    largest = Math.max(largest, last - first + 1)
    tail.push({ first, last: last + 1, indices })
  }
  const words = largest * projectedStride
  if (buffers.projected.length < words) {
    buffers.projected = new Float32Array(words)
    buffers.pixelsAt = new Int32Array(buffers.projected.buffer)
  }
  return { boxes, tail }
}

// A transformed coordinate reaches each extreme at the corner selected
// by its matrix row. Keep the same multiply/add order as the vertices.
function extent(box, k, m, b, high) {
  const x = m[b], y = m[b + 4], z = m[b + 8]
  return x * box[k + ((x >= 0) === high ? 1 : 0)] +
    y * box[k + ((y >= 0) === high ? 3 : 2)] +
    z * box[k + ((z >= 0) === high ? 5 : 4)] + m[b + 12]
}

function visible(depth, width, height, box, offset, m, b, roll, sx, sy, cy) {
  const closest = extent(box, offset, m, b + 2, false)
  const farthest = extent(box, offset, m, b + 2, true)
  if (farthest < nearPlane) return false
  if (closest < nearPlane || sx < 0 || sy < 0) return true
  const a0 = extent(box, offset, m, b, false), a1 = extent(box, offset, m, b, true)
  const h0 = extent(box, offset, m, b + 1, false), h1 = extent(box, offset, m, b + 1, true)
  const l = sx * (a0 - Math.max(roll * h0, roll * h1))
  const r = sx * (a1 - Math.min(roll * h0, roll * h1))
  const t = sy * (h1 + Math.max(roll * a0, roll * a1))
  const d = sy * (h0 + Math.min(roll * a0, roll * a1))
  // Project the interval outwards, rounding just as the projected mesh
  // does. Any pixel that might win a depth test keeps the entire patch.
  const near = 1 / closest, far = 1 / farthest, cx = (width - 1) * 0.5
  const left = Math.fround(cx + l * (l < 0 ? near : far))
  const right = Math.fround(cx + r * (r > 0 ? near : far))
  const top = Math.fround(cy - t * (t > 0 ? near : far))
  const bottom = Math.fround(cy - d * (d < 0 ? near : far))
  const x0 = Math.max(0, Math.ceil(left)), x1 = Math.min(width - 1, Math.floor(right))
  const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(height - 1, Math.floor(bottom))
  if (x0 > x1 || y0 > y1) return false
  const nearest = near * depthAllowance
  for (let y = y0; y <= y1; y++)
    for (let k = y * width + x0, stop = y * width + x1; k <= stop; k++)
      if (!(depth[k] >= nearest)) return true
  return false
}
