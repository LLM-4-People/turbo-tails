import { vertexStride, jointOf, surfaceOf, meshIndices } from './sculpt.js'

// Small Canvas portraits and the no-WebGL race use the same posed triangles.
// Camera space points forward, so the nearest fragment has the largest 1/z.
const shine = [0.048, 0.075, 0.18, 0.39, 0.47, 0.85, 0.82, 0.04, 0]
// A finished badge or rear projection only needs its canvas pixels.
const stillTile = -1
export function createRaster(signal) {
  const buffers = { targets: new WeakMap(), faces: new WeakMap(), projected: new Float32Array() }
  signal?.addEventListener('abort', () => {
    buffers.targets = buffers.faces = buffers.projected = null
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
  if(layer < 2) {
    pixels.fill(0)
    depth.fill(0)
  }
  const { vertices: v } = mesh
  let indices = buffers.faces.get(mesh)
  if (!indices) {
    indices = meshIndices(mesh)
    if (!still) buffers.faces.set(mesh, indices)
  }
  const count = v.length / vertexStride
  if (buffers.projected.length < count * 6) buffers.projected = new Float32Array(count * 6)
  const p = buffers.projected
  const sx = width * lens[0] * 0.5,
    sy = height * lens[1] * 0.5
  const cy = (height * (1 - lens[2]) - 1) * 0.5
  const lx = light[0],
    ly = light[1],
    lz = light[2]
  const half = 1 / (Math.hypot(lx, ly, lz - 1) || 1)
  for (let i = 0, k = 0; i < v.length; i += vertexStride, k += 6) {
    const b = 16 * jointOf(v[i + 3]),
      m = bones
    const x = v[i],
      y = v[i + 1],
      z = v[i + 2]
    const a = m[b] * x + m[b + 4] * y + m[b + 8] * z + m[b + 12]
    const h = m[b + 1] * x + m[b + 5] * y + m[b + 9] * z + m[b + 13]
    const d = m[b + 2] * x + m[b + 6] * y + m[b + 10] * z + m[b + 14]
    if (d < 0.01) {
      p[k + 2] = 0
      continue
    }
    const iz = 1 / d
    p[k] = (width - 1) * 0.5 + sx * (a - lens[3] * h) * iz
    p[k + 1] = cy - sy * (h + lens[3] * a) * iz
    p[k + 2] = iz
    const u = v[i + 4],
      j = v[i + 5],
      w = v[i + 6],
      material = surfaceOf(v[i + 3])
    const nx = m[b] * u + m[b + 4] * j + m[b + 8] * w
    const ny = m[b + 1] * u + m[b + 5] * j + m[b + 9] * w
    const nz = m[b + 2] * u + m[b + 6] * j + m[b + 10] * w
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
  for (let i = 0; i < indices.length; i += 3) {
    const a = 6 * indices[i],
      b = 6 * indices[i + 1],
      c = 6 * indices[i + 2]
    if (!p[a + 2] || !p[b + 2] || !p[c + 2]) continue
    const x = p[a],
      y = p[a + 1]
    const x0 = Math.max(0, Math.ceil(Math.min(x, p[b], p[c])))
    const x1 = Math.min(width - 1, Math.floor(Math.max(x, p[b], p[c])))
    const y0 = Math.max(0, Math.ceil(Math.min(y, p[b + 1], p[c + 1])))
    const y1 = Math.min(height - 1, Math.floor(Math.max(y, p[b + 1], p[c + 1])))
    if (x0 > x1 || y0 > y1) continue
    const bx = p[b] - x,
      by = p[b + 1] - y,
      cx = p[c] - x,
      cy = p[c + 1] - y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 0.000001) continue
    const du = cy / det,
      dv = -by / det
    for (let row = y0; row <= y1; row++) {
      let u = (x0 - x) * du - ((row - y) * cx) / det
      let v = (x0 - x) * dv + ((row - y) * bx) / det
      for (let k = row * width + x0, end = row * width + x1; k <= end; k++, u += du, v += dv) {
        const w = 1 - u - v
        if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue
        const z = p[a + 2] * w + p[b + 2] * u + p[c + 2] * v
        if (z <= depth[k] || (coverage < 1 && !covered(k, row, coverage))) continue
        depth[k] = z
        const distance = 1 / z
        for (let f = 3; f <= 5; f++)
          pixels[4 * k + f - 3] = (p[a + f] * w + p[b + f] * u + p[c + f] * v) * distance
        pixels[4 * k + 3] = 255
      }
    }
  }
  if(layer === 1 || layer === 3)return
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
