import { dot, mod, sides } from './math.js'
import { hazeDepth, hazeMix, lightDirection, skyOffset } from './illumination.js'
import { dashLength, dashSpacing, laneMark } from './divide.js'
// A free camera may see both shoulders of a bend in front of the kart.
// Share the race mesh and its depth buffer instead of stretching road
// strips or a rear-facing kart sprite through a side view.
import { pack, roadsideCells, atlasLayout, surroundings, drawActors, sceneCoverage } from './gpu.js'
import { environment, visibility, sight } from './environment.js'
import { terrainKind, clamp } from './track.js'
import { bodyFrame, joints, seatFrame } from './joints.js'
import { resizeCanvas } from './programs.js'
import { covered } from './raster.js'
import { faceAxis, particlePlane } from './mesh.js'
import { unpainted } from './world-art.js'
import { skyParade } from './procession.js'

const { size: atlasSize, roadsideX, iconRow, roadside } = atlasLayout
const corners = () => Array.from({ length: 4 }, () => [0, 0, 0])
const full = [0, 0, 1, 1]
const near = 0.72
const minAlpha = .015
const pigments = [0x676982, 0x916d67, 0x403668, 0x697c93, 0x694554, 0x796e5d]

// Invert the disc and glow profiles at the alpha threshold. Round
// the squared radius outwards so the final alpha test owns the edge.
function radialBound(effect, alpha) {
  if (effect !== 1 && effect !== 2) return 1
  const edge = minAlpha / alpha
  const limit = effect === 2 ? (1 - Math.sqrt(edge)) ** 2 : 1 - edge
  return Math.min(1, limit + 16 * Number.EPSILON)
}

// Two-sided scenery can be wound either way. Keep the gain in floating
// point through the atmosphere pass and round only at the final pixel.
function wallGain(i, j, k, light) {
  const sun = i * light[0] + j * light[1] + k * light[2]
  return .56 + .44 * Math.abs(sun) / Math.sqrt(.0001 + i * i + j * j + k * k)
}

// Clip before dividing by depth. UV and world distances are interpolated
// in camera space so paint stays fixed even on a road crossing the lens.
function edge(a, b, out) {
  const k = (near - a[2]) / (b[2] - a[2])
  for (let j = 0; j < 5; j++) out[j] = a[j] + k * (b[j] - a[j])
  out[2] = near
  return out
}

// Give each renderer its own textures and projection workspace. A second
// view can reuse those buffers once the preceding frame has been copied.
export function createSoftware(document, studio) {
  const ink = new Uint8ClampedArray([0, 0, 0, 255])
  const buffer = {
    ink,
    rgba: new Uint32Array(ink.buffer),
    document,
    studio,
    light: [0, 0, 0],
    vectors: [],
    roadTiles: [],
    terrain: [],
    sheets: {},
    source: Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]),
    clipped: [[], [], [], []],
    points: [],
    bill: corners(),
    corners: corners(),
  }
  return softwareScene.bind(null, buffer)
}

// Keep the original atlas UVs. Each rectangle stores its own pixels,
// so a late region never needs to redraw or copy the common artwork.
function read(document, image, x = 0, y = 0, width = image.width, height = image.height) {
  const canvas = image.getContext ? image : document.createElement('canvas')
  const c = canvas.getContext('2d', { willReadFrequently: true })
  const packed = canvas === image
  if (!packed) {
    canvas.width = width
    canvas.height = height
    c.drawImage(image, 0, 0)
  }
  const { data } = c.getImageData(packed ? x : 0, packed ? y : 0, width, height)
  if (!packed) canvas.width = 0
  return { width, size: packed || x ? atlasSize : width, data, offset: y * width + x }
}

// The two halves of the asphalt tile mirror one another. Paint one
// half and select its twin for gaps without stretching the aggregate.
const density = 32, stripeWidth = 5
const stripe = Math.round(256 - laneMark * density - stripeWidth / 2)
export function pavementIndex(u, v, road) {
  const x = (Math.floor(u) & 511) - 256
  const column = x ^ (x >> 31)
  let row = Math.floor(v) & 511
  // Reject both sides of the narrow painted strip in one unsigned test.
  if (((column - stripe) >>> 0) < stripeWidth && road) {
    const dash = mod(v, dashSpacing * density) < dashLength * density
    if ((row < 256) !== dash) row = 511 - row
  }
  return column + (row << 8)
}

// Only the horizontal repeat is symmetric after painting lane markings.
function pavement(buffer, art, m, road, color) {
  const { document, course } = buffer
  const tile = (buffer.tile ??= document.createElement('canvas'))
  if (tile.width !== 256) {
    tile.width = 256
    tile.height = 512
  }
  const c = tile.getContext('2d', { willReadFrequently: true })
  c.resetTransform()
  c.globalAlpha = 1
  const size = art.surfaces.width / 3
  const deck = buffer.theme && (road || m === 6)
  const index = deck && buffer.theme !== 'garden' ? 0 : m < 9 ? m : [0, 7, 3, 8][m - 9]
  const inset = 0.024 * size,
    width = size - 2 * inset
  c.fillStyle = '#' + color.toString(16).padStart(6, '0')
  c.fillRect(0, 0, 256, 512)
  if (deck) c.globalAlpha = road ? .26 : buffer.theme === 'garden' ? .51 : .17
  else if (road) c.globalAlpha = m === 0 || m === 2 ? 0.39 : 0.64
  else if (m === 12) c.globalAlpha = 0.53
  else if (m >= 9) c.globalAlpha = 0.22
  else if (course === 11 || (course === 7 && m === 5)) c.globalAlpha = 0.32
  else c.globalAlpha = m === 3 ? 0.64 : m === 6 ? 0.76 : 0.88
  for (const y of sides) {
    c.setTransform(-1, 0, 0, y, 256, 256)
    c.drawImage(
      art.surfaces,
      (index % 3) * size + inset,
      ((index / 3) | 0) * size + inset,
      width,
      width,
      0,
      0,
      256,
      256
    )
  }
  if (deck) {
    c.resetTransform()
    const theme = buffer.theme
    if (theme === 'tiny' && !road) {
      c.fillStyle = '#fff6ce'
      c.globalAlpha = .71
      for (let i = 0; i < 8; i++) c.fillRect((i%2)*128,64*i,128,64)
    } else if (theme !== 'garden') {
      c.fillStyle = '#' + art.daylight[course].trim.toString(16).padStart(6, '0')
      c.globalAlpha = road ? .14 : .22
      const spacing = theme === 'park' ? 32 : 128
      for (let i = 0; i < 512; i += spacing) c.fillRect(0,i,256,2)
      if (theme !== 'vinyl') c.fillRect(124,0,2,512)
    }
  }
  if (road) {
    c.resetTransform()
    c.globalAlpha = 0.8
    c.fillStyle = '#e6efff'
    c.fillRect(0, 0, 7, 512)
    c.fillRect(stripe, 0, stripeWidth, 256)
  }
  return new Uint32Array(c.getImageData(0, 0, 256, 512).data.buffer)
}

// The texture pages belong to the software fallback alone.
// Install the second region lazily, just as the hardware path does.
function prepare(buffer, art) {
  const { document, sheets } = buffer
  const atlas = (buffer.atlas ??= pack(art))
  if (!sheets.map) {
    sheets.map = read(document, atlas.map, 0, 0, roadsideX)
    sheets.icons = read(document, atlas.map, roadsideX, iconRow, atlasSize - roadsideX, atlasSize - iconRow)
    atlas.map.width = 0
  }
  if (art.props && art.places && !atlas.props)
    for (const [key, y] of roadside) atlas[key] = roadsideCells(art, key, y)
}

function softwareScene(buffer, w, p, viewport, horizon, world, art, t, air, camera, reach, viewScale) {
  prepare(buffer, art)
  const { document, studio, atlas, sheets, vectors, source, clipped, points: boundary, bill, ink, rgba } = buffer
  const { cast, raster, rasterFrame, raceShell } = studio
  const paper = unpainted(w)
  const course = w.track.circuit ?? w.track.id
  const light = lightDirection(world, course, skyOffset(camera.turn), buffer.light)
  if (buffer.course !== course) {
    buffer.roadTiles.length = buffer.terrain.length = 0
    buffer.course = course
    buffer.theme = w.track.world
  }
  const { id } = w.track
  const { lens, immersion, bank: roll = 0 } = world
  // Use the seat scale. Transient camera zoom must never resize the
  // colour and depth buffers between drivers or on successive frames.
  const scale = Math.min(viewScale, 0.75, Math.sqrt(372000 / (720 * viewport)))
  const width = Math.round(viewport * scale),
    height = Math.round(720 * scale)
  const surface = (buffer.surface ??= document.createElement('canvas'))
  resizeCanvas(surface, width, height)
  const { ctx, frame, depth } = rasterFrame(surface)
  const pixels = frame.data,
    packed = new Uint32Array(pixels.buffer)
  pixels.fill(0)
  depth.fill(0)
  const sx = (width * lens) / viewport,
    sy = (height * lens) / 720
  const center = (width - 1) * 0.5,
    skyline = (height * horizon) / 720 - 0.5
  const projection = [(2 * lens) / viewport, (2 * lens) / 720, 1 - horizon / 360, roll]
  const shoulder = [3, 4, 8][terrainKind[id]]
  const palette = art.daylight?.[course]
  const haze = palette?.haze
  let scattering = haze == null ? 0 : hazeMix * (1 - Math.max(air, immersion, paper)), mist = 0
  const asphalt = palette?.road ?? pigments[id]
  const colors = [
    0,
    0,
    0x183459,
    0x0ab6c6,
    0xcaa471,
    0x1a265c,
    palette?.verge ?? 0x528331,
    0x425a77,
    0x2dbddd,
    0xc2e3ff,
    0x39233f,
    0xff5617,
  ]
  if (course === 7) colors[5] = 0x187d86
  if (course === 11) colors[3] = 0x53377a
  const { roadTiles, terrain } = buffer
  const floor = (m, road) =>
    road
      ? (roadTiles[m] ??= pavement(buffer, art, m, true, asphalt))
      : (terrain[m] ??= pavement(buffer, art, m, false, colors[m]))
  let opacity = 1,
    coverage = 1,
    // The side and near-plane tests below already cover a straight view.
    // Only a rotated view can need an additional foreground dissolve.
    trackside = !!world.sin
  let mat, texture, red, green, blue, alpha, ground, road, fringe, patch, slope, side
  let bones, marker, ice, radius, spread, bank, seabed, radial, cutoff
  // Each scan line interpolates u/z, v/z and reciprocal depth between
  // its two edges. Keep the opaque floor loop free of alpha blending.
  function triangle(a, b, d, solid = 0) {
    if (b[1] < a[1]) {
      const tmp = b
      b = a
      a = tmp
    }
    if (d[1] < a[1]) {
      const tmp = d
      d = a
      a = tmp
    }
    if (d[1] < b[1]) {
      const tmp = d
      d = b
      b = tmp
    }
    const y0 = Math.max(0, Math.ceil(a[1]))
    const y1 = Math.min(height, Math.ceil(d[1]))
    if (y1 <= y0) return
    const bx = b[0] - a[0],
      by = b[1] - a[1],
      dx = d[0] - a[0],
      dy = d[1] - a[1]
    const area = bx * dy - by * dx
    if (Math.abs(area) < 1e-7) return
    // Edge deltas and the numeric face tint stay constant for every
    // sample. Keep the changing material state out of the pixel loop.
    const ru = d[3] - a[3], rv = d[4] - a[4], rz = d[2] - a[2]
    const faceR = +red, faceG = +green, faceB = +blue, faceAlpha = +alpha
    const du = solid ? 0 : ((b[3] - a[3]) * dy - ru * by) / area
    const dv = solid ? 0 : ((b[4] - a[4]) * dy - rv * by) / area
    const dz = ((b[2] - a[2]) * dy - rz * by) / area
    const shape = radial | 0, bound = cutoff, band = mat === -8
    const dither = coverage < 1
    // A face-on disc or glow has one vertical coordinate per row.
    // Keep the full perspective calculation on sloping spans and rims.
    const fixedY = shape > 0 && shape < 3 && dv === 0 && dz === 0
    const left = dx / dy,
      top = by ? bx / by : 0,
      bottom = dy > by ? (dx - bx) / (dy - by) : 0
    for (let row = y0; row < y1; row++) {
      const diff = row - a[1]
      const x = a[0] + diff * left
      const end = row < b[1] ? a[0] + diff * top : b[0] + (row - b[1]) * bottom
      const x0 = Math.max(0, Math.ceil(Math.min(x, end)))
      const x1 = Math.min(width, Math.ceil(Math.max(x, end)))
      if (x1 <= x0) continue
      const k = diff / dy
      let z = a[2] + k * rz + (x0 - x) * dz
      let i = (row * width + x0) >>> 0
      const last = (row * width + x1) >>> 0
      if (solid) {
        for (; i < last; i++, z += dz) {
          if (z <= depth[i]) continue
          packed[i] = solid
          depth[i] = z
        }
        continue
      }
      let u = a[3] + k * ru + (x0 - x) * du
      let v = a[4] + k * rv + (x0 - x) * dv
      if (ground) {
        const marked = road ? ground : null, border = side !== 0 || ice === true
        for (; i < last; i++, u += du, v += dv, z += dz) {
          if (z <= depth[i]) continue
          const k = density / z
          let data = ground
          if (border) {
            const dx = u - patch * z - v * slope
            if (ice ? Math.abs(dx) > radius * z + v * spread : dx * side > 0) data = fringe
          }
          packed[i] = data[pavementIndex(u * k, v * k, data === marked)]
          if (paper) {
            // Keep the texture cache intact as colour returns over the lap.
            const j = i * 4
            const y = .2126 * pixels[j] + .7152 * pixels[j+1] + .0722 * pixels[j+2]
            for (let h = j; h < j + 3; h++) pixels[h] += (y - pixels[h]) * paper
          }
          depth[i] = z
        }
        continue
      }
      const yRow = fixedY ? (v / z) * 2 - 1 : 0
      if (yRow * yRow > bound) continue
      for (; i < last; i++, u += du, v += dv, z += dz) {
        if (z <= depth[i] || (dither && !covered(i, row, coverage))) continue
        let r = faceR,
          g = faceG,
          b = faceB,
          f = faceAlpha
        if (shape) {
          const t = u / z, x = t * 2 - 1
          const y = fixedY ? yRow : (v / z) * 2 - 1
          const r2 = band && y < -1 ? 1 - t ** 2 : x * x + y * y
          if (r2 > bound) {
            // Once x is moving away from the centre with fixed y and z,
            // no further sample in this row can enter the disc.
            if (fixedY && (x < 0 ? du <= 0 : du >= 0)) break
            continue
          }
          if (shape === 3) f *= 0.08 + 0.79 * r2 * r2 * r2
          else f *= shape === 2 ? (1 - Math.sqrt(r2)) ** 2 : 1 - r2
        } else if (texture) {
          // Keep the perspective divide exact, then address a four-byte atlas texel.
          const { data: tex, size, width: pitch, offset } = texture
          const x = ((u / z) * size) | 0, y = ((v / z) * size) | 0
          const key = (x + Math.imul(y, pitch) - offset) << 2
          f *= tex[key + 3] / 255
          if (!(f > 0.12)) continue
          r *= tex[key] / 255
          g *= tex[key + 1] / 255
          b *= tex[key + 2] / 255
        } else if (bank) {
          // Continue the seabed texture up the nearest bank. It meets
          // the floor at x = ±8 and fades as the rock rises above it.
          const x = u / z,
            y = v / z
          const tint = clamp((15 - Math.abs(x)) / 7, 0, 1)
          const key = 4 * pavementIndex(x * density, y * density)
          r += (seabed[key] - r) * tint
          g += (seabed[key + 1] - g) * tint
          b += (seabed[key + 2] - b) * tint
        } else if (mat === -62) {
          // The hoop mesh supplies radial distance for its halo.
          const x = u / z, y = v / z
          if (marker > 0) {
            const band = Math.abs(y)
            if (band > .23) continue
            f *= (.23 - band) * 3
          } else if (marker < 0) {
            const arm = Math.abs(x - 0.15 - 0.81 * Math.abs(y))
            if (arm > 0.21 || Math.abs(y) > 0.71) continue
            f *= Math.min(1, (0.21 - arm) * 9)
          } else f *= 1 - Math.abs(x)
        } else if (mat === -67) {
          const x = (u / z) * 2 - 1,
            y = v / z
          f *= Math.max(0, 1 - x * x * 3) * y * (1 - y) * 2
        }
        if (!(f > minAlpha)) continue
        const j = i << 2
        // Most glows and shadows fall on opaque samples. Their
        // destination alpha stays at one, so skip its normalization.
        const dst = pixels[j + 3]
        if (dst === 255 && f < 0.99) {
          const old = 1 - f
          pixels[j] = f * r + old * pixels[j]
          pixels[j + 1] = f * g + old * pixels[j + 1]
          pixels[j + 2] = f * b + old * pixels[j + 2]
        } else if (f >= 0.99) {
          pixels[j] = r
          pixels[j + 1] = g
          pixels[j + 2] = b
          pixels[j + 3] = 255
        } else {
          const old = (dst / 255) * (1 - f),
            total = f + old
          pixels[j] = (f * r + old * pixels[j]) / total
          pixels[j + 1] = (f * g + old * pixels[j + 1]) / total
          pixels[j + 2] = (f * b + old * pixels[j + 2]) / total
          pixels[j + 3] = total * 255
        }
        if (f > 0.62) depth[i] = z
      }
    }
  }
  // Half-open pixel bounds. Even a subpixel face may cover one sample.
  function empty(limit, a, b, d, e) {
    return Math.ceil(Math.max(0, Math.min(a, b, d, e))) >= Math.ceil(Math.min(limit, Math.max(a, b, d, e)))
  }
  function project(v, q) {
    const iz = (v[2] = 1 / q[2])
    // Clipping can project a point in place. Keep both coordinates
    // until the shared road, actor and driver roll has been applied.
    const x = q[0], y = q[1]
    v[0] = center + (x - roll * y) * sx * iz
    v[1] = skyline - (y + roll * x) * sy * iz
  }
  function vertex(v, q, u, t) {
    v[0] = q[0]
    v[1] = q[1]
    v[2] = q[2]
    v[3] = u
    v[4] = t
  }

  function opaque(f) {
    return coverage === 1 && opacity * f >= .99
  }
  function shade(normal, plant) {
    const k = dot(normal, light)
    return plant ? .84 + .29 * Math.max(0, k) : .73 + .4 * Math.max(-.28, k)
  }
  // Round the final tint once using ImageData's native byte order.
  function tint(r, g, b) {
    ink[0] = r
    ink[1] = g
    ink[2] = b
    return rgba[0] | 0
  }
  function outside(a, b, d, e, max) {
    const limit = max * world.sideLimit
    return Math.max(a[0], b[0], d[0], e[0]) < -limit || Math.min(a[0], b[0], d[0], e[0]) > limit
  }

  // Opaque kart panels share two rolling rows. Project each position
  // once, including the half-open sample bounds. Keep the original
  // winding and hand near-plane intersections to the common clipper.
  function band(strip, current, last, count, row, color, m, wheel = false) {
    for (let i = 0; i < count; i++) {
      const d = strip[current + i]
      const D = d.view ??= [0, 0, 0, 0, 0]
      if (d.p[2] < near) D[2] = 0
      else {
        project(D, d.p)
        D[3] = Math.max(0, Math.min(width, Math.ceil(D[0])))
        D[4] = Math.max(0, Math.min(height, Math.ceil(D[1])))
      }
      if (!row || !i) continue
      const a = strip[last + i - 1],
        b = strip[wheel ? current + i - 1 : last + i],
        e = strip[wheel ? last + i : current + i - 1]
      const A = a.view, B = b.view, E = e.view
      if (!A[2] || !B[2] || !D[2] || !E[2]) {
        quad(a.p, b.p, d.p, e.p, color, m, full, 1, a.n)
        continue
      }
      // If the diagonal and the third corner share a clipped ceil
      // on either axis, that triangle contains no sample centre.
      const x = A[3] === D[3], y = A[4] === D[4]
      const first = !((x & (A[3] === B[3])) | (y & (A[4] === B[4])))
      const second = !((x & (A[3] === E[3])) | (y & (A[4] === E[4])))
      if (!(first | second)) continue
      if (Math.abs(a.p[0]) > a.p[2] * world.sideLimit &&
        outside(a.p, b.p, d.p, e.p, Math.max(a.p[2], b.p[2], d.p[2], e.p[2]))) continue
      const gain = a.n ? shade(a.n, false) : 1
      const solid = tint((color >> 16) * gain, ((color >> 8) & 255) * gain, (color & 255) * gain)
      if (first) triangle(A, B, D, solid)
      if (second) triangle(A, D, E, solid)
    }
  }

  function quad(a, b, d, e, color = 0xffffff, m = -1, uv = full, f = 1, na, nb, nc = na) {
    if (trackside) f *= sceneCoverage(world, a, b, d, e, m)
    // The Canvas panorama already includes the far sky, valley and sea.
    if (
      opacity * f < minAlpha ||
      m === -47 ||
      (m === -61 && (uv[0] === 0 || uv[0] < -1)) ||
      (m === -67 && !(na?.[0] < 0))
    )
      return
    if (m === -60 || m === -66 || m === -17) uv = full
    const max = Math.max(a[2], b[2], d[2], e[2])
    if (max < near || outside(a, b, d, e, max)) return
    const lit = m === -5 || m === -6 || m === -16 || m === -65
    bank = m === -64 && immersion && uv.length === 6 && Math.abs(uv[0]) === 8
    // The bank blends into the seabed per pixel. Other walls have a
    // single shaded face colour, even during a dive.
    const wall = m === -20 || (m <= -31 && m >= -50) || m === -61 || m === -64
    const flat = (lit || m === -1 || m === -11 || (wall && !bank)) && opaque(f)
    let points = source, n = 4
    const A = source[0], B = source[1], D = source[2], E = source[3]
    if (Math.min(a[2], b[2], d[2], e[2]) >= near) {
      project(A, a)
      project(B, b)
      project(D, d)
      project(E, e)
      if (empty(height, A[1], B[1], D[1], E[1]) || empty(width, A[0], B[0], D[0], E[0])) return
      if (!flat) {
        A[3] = uv[0] * A[2]
        A[4] = uv[1] * A[2]
        B[3] = uv[2] * B[2]
        B[4] = uv[1] * B[2]
        D[3] = (uv[5] ?? uv[2]) * D[2]
        D[4] = uv[3] * D[2]
        E[3] = (uv[4] ?? uv[0]) * E[2]
        E[4] = uv[3] * E[2]
      }
    } else {
      vertex(A, a, uv[0], uv[1])
      vertex(B, b, uv[2], uv[1])
      vertex(D, d, uv[5] ?? uv[2], uv[3])
      vertex(E, e, uv[4] ?? uv[0], uv[3])
      points = boundary
      n = 0
      let cuts = 0, last = E
      for (const q of source) {
        if (last[2] < near !== q[2] < near) points[n++] = edge(last, q, clipped[cuts++])
        if (q[2] >= near) points[n++] = q
        last = q
      }
      let top = height, bottom = 0, left = width, right = 0
      for (let j = 0; j < n; j++) {
        const q = points[j]
        project(q, q)
        left = Math.min(left, q[0])
        right = Math.max(right, q[0])
        top = Math.min(top, q[1])
        bottom = Math.max(bottom, q[1])
        q[3] *= q[2]
        q[4] *= q[2]
      }
      if (top >= bottom || left >= right) return
    }
    // Painted plants are lit too. Keep their UVs and alpha coverage
    // even when the entire model is close enough for full opacity.
    const gain = wall ? faceAxis(a, b, d, e, wallGain, light)
      : (lit || m === -10) && na ? shade(na, m === -10) : m === -26 || m === -27 ? 1.34 : 1
    if (m === -49 && na) {
      if (na[2] + nc[2] < 0.1) return
      if (na[1] + nc[1] >= 1) color = 0xe1f5ff
    }
    if (m === -20) color = 0x39cfea
    let faceR = (color >> 16) * gain
    let faceG = ((color >> 8) & 255) * gain
    let faceB = (color & 255) * gain
    if (mist && (wall || lit)) {
      faceR += ((haze >> 16) - faceR) * mist
      faceG += (((haze >> 8) & 255) - faceG) * mist
      faceB += ((haze & 255) - faceB) * mist
    }
    if (paper && m === -11) {
      const y = .2126 * faceR + .7152 * faceG + .0722 * faceB
      faceR += (y - faceR) * paper
      faceG += (y - faceG) * paper
      faceB += (y - faceB) * paper
    }
    if (m === -64 && immersion) {
      faceR += (0.41 * faceR - faceR) * immersion
      faceG += (78 - 0.66 * faceG) * immersion
      faceB += (99 - 0.53 * faceB) * immersion
    }
    if (flat) {
      const solid = tint(faceR, faceG, faceB)
      for (let j = 2; j < n; j++) triangle(points[0], points[j - 1], points[j], solid)
      return
    }
    red = faceR
    green = faceG
    blue = faceB
    alpha = opacity * f
    // Classify the falloff once per face (soft disc, glow or rim).
    radial = m === -4 || m === -60 || m === -17 ? 1 : m === -9 ? 2 : m === -8 || m === -66 ? 3 : 0
    cutoff = radialBound(radial, alpha)
    mat = m
    marker = na?.[2] ?? 0
    texture = null
    ground = null
    road = false
    side = 0
    if (bank) seabed ??= new Uint8ClampedArray(floor(3, false).buffer)
    ice = m === 12
    if (ice) {
      // The terrain mesh supplies both frozen-lane edges for each row.
      // Interpolate them in world metres, even on the banked snow.
      if (na[2] + nc[2] < 0.1) return
      ground = terrain[m] ??= pavement(buffer, art, m, false, color)
      fringe = floor(9, false)
      slope = (nc[0] - na[0]) / (uv[3] - uv[1])
      spread = (nc[1] - na[1]) / (uv[3] - uv[1])
      radius = na[1] - spread * uv[1]
      patch = na[0] - slope * uv[1]
    } else if (m >= 0) {
      road =
        (m === 0 || m === 1 || m === 2 || m === 5 || m === 7) && Math.abs(uv[0]) <= 8 && Math.abs(uv[2]) <= 8
      if (road && na?.[2] > .5 && na[1]) {
        side = na[1]
        fringe = floor(shoulder, false)
        slope = (nc[0] - na[0]) / (uv[3] - uv[1])
        patch = na[0] - uv[1] * slope
      }
      ground = floor(m, road)
    } else if (m === -63) {
      ground = floor(3, false)
    } else if (m === -2 || m === -10 || m === -7) {
      // Read auxiliary images only for a visible kart or plant using them.
      if (uv[0] >= 1) {
        texture = sheets.wilds ??= read(document, art.wilds)
        for (let j = 0; j < n; j++) points[j][3] -= points[j][2]
      } else if (m === -7 && uv[1] > 0.46) {
        texture = sheets.grid2 ??= read(document, art.grid2)
        for (let j = 0; j < n; j++) {
          const q = points[j]
          q[3] *= atlasSize / texture.width
          q[4] = (q[4] * atlasSize - art.grid.height * q[2]) / texture.size
        }
      } else if (uv[0] * atlasSize < roadsideX) texture = sheets.map
      else if (uv[1] * atlasSize >= iconRow) texture = sheets.icons
      else {
        const [key, y] = roadside[Number(uv[1] * atlasSize >= roadside[1][1])]
        texture = sheets[key] ??= read(document, art[key], roadsideX, y)
      }
    }
    for (let j = 2; j < n; j++) triangle(points[0], points[j - 1], points[j])
  }
  function billboard(pos, w, h, uv, color, f, m, angle = 0) {
    if (pos[2] < near) return
    particlePlane(bill, pos, w, h, angle)
    quad(bill[0], bill[1], bill[2], bill[3], color, m, uv, f)
  }
  function driver(body, r, time, pose) {
    const detail = camera.exhibit || r.id === p.id ? 1 : 0
    bones = joints(seatFrame(body), r, time, pose, false, bones)
    raster(surface, cast.model(r.skin, detail), bones, projection, light, 3, coverage * opacity)
    raster(surface, raceShell(r.car, detail), bodyFrame(body), projection, light, 3, coverage * opacity)
  }
  quad.renderer = buffer
  const draw = {
    quad,
    billboard,
    driver,
    corners: buffer.corners,
    vectors,
    atlas,
    renderer: buffer,
    simple: true,
    material: art.material,
    vehicle: art.vehicle,
    seams: art.seams,
    distance(gap, limit = sight) {
      opacity = visibility(gap, Math.min(reach, limit), world)
      const visible = opacity > minAlpha
      // Evaluate the distance curve once per visible scenery group.
      // Drivers and pickups keep their colours through the weather pass.
      if (scattering && visible) {
        const z = Math.max(0, Math.abs(gap) - 6)
        mist = scattering * (1 - Math.exp(-hazeDepth * z * z))
      }
      return visible
    },
    coverage(k) {
      coverage = k
      quad.band = opaque(1) ? band : null
    },
    fade(k) {
      opacity *= k
    },
  }
  world.compact = true
  world.power = w.power
  world.sideLimit = (viewport * 0.54) / lens
  world.layout = environment(w.track, w.seed)
  if (!w.track.world) skyParade(quad, world, w, camera.turn, t, 1 - Math.max(air, immersion))
  surroundings(draw, world, w, p, t, clamp(1 - Math.max(air, immersion) / 0.3, 0, 1))
  trackside = false
  scattering = mist = 0
  const labels = drawActors(draw, world, w, p, t, camera, viewport, horizon, roll)
  // Find the last pixel that needs a backdrop, including translucent
  // edges. Leave two extra rows for filtering as the surface is scaled.
  let i = pixels.length - 1
  if (air < 1 && immersion < 1)
    while (i >= 0 && pixels[i] === 255) i -= 4
  const sky = (Math.floor(i / (4 * width)) + 3) * 720 / height
  ctx.putImageData(frame, 0, 0)
  return { surface, labels, sky, paper }
}
