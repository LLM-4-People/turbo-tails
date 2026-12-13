import { mod, sides } from './math.js'
import { dashLength, dashSpacing, laneMark } from './divide.js'
// A free camera may see both shoulders of a bend in front of the kart.
// Share the race mesh and its depth buffer instead of stretching road
// strips or a rear-facing kart sprite through a side view.
import { pack, cells, atlasLayout, surroundings, drawActors, sceneCoverage } from './gpu.js'
import { environment, visibility, sight } from './environment.js'
import { terrainKind, clamp } from './track.js'
import { bodyFrame, joints, seatFrame } from './joints.js'
import { resizeCanvas } from './programs.js'
import { covered } from './raster.js'

const { size: atlasSize, roadsideX, iconRow, roadside } = atlasLayout
const corners = () => Array.from({ length: 4 }, () => [0, 0, 0])
const full = [0, 0, 1, 1]
const light = [0.53, 0.77, -0.39]
const near = 0.72
const pigments = [0x676982, 0x916d67, 0x403668, 0x697c93, 0x694554, 0x796e5d]

// Shade both compact landmark meshes and nearby track walls using the
// diagonals of a face, including triangles emitted as degenerate quads.
export function shadeFace(a, b, u, v, color) {
  const x = a[0] - u[0],
    y = a[1] - u[1],
    d = a[2] - u[2]
  const X = b[0] - v[0],
    Y = b[1] - v[1],
    D = b[2] - v[2]
  const i = y * D - d * Y,
    j = d * X - x * D,
    k = x * Y - y * X
  const lambert = Math.abs(0.42 * i + 0.55 * j + 0.72 * k) / Math.sqrt(0.0001 + i * i + j * j + k * k)
  const gain = 18 + Math.round(lambert * 14)
  return ((((color & 0xff00ff) * gain) >> 5) & 0xff00ff) | ((((color & 0xff00) * gain) >> 5) & 0xff00)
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
  const buffer = {
    document,
    studio,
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
export function pavementIndex(u, v, road = false) {
  const x = (Math.floor(u) & 511) - 256
  const column = x ^ (x >> 31)
  let row = Math.floor(v) & 511
  if (road && column >= stripe && column < stripe + stripeWidth) {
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
  const index = m < 9 ? m : [0, 7, 3, 8][m - 9]
  const inset = 0.024 * size,
    width = size - 2 * inset
  c.fillStyle = '#' + color.toString(16).padStart(6, '0')
  c.fillRect(0, 0, 256, 512)
  if (road) c.globalAlpha = m === 0 || m === 2 ? 0.39 : 0.64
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
  if (road) {
    c.resetTransform()
    c.globalAlpha = 0.8
    c.fillStyle = '#e6efff'
    c.fillRect(0, 0, 7, 512)
    c.fillRect(stripe, 0, stripeWidth, 256)
  }
  return new Uint32Array(c.getImageData(0, 0, 256, 512).data.buffer)
}

// The texture pages exist only while the fallback needs free views.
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
    for (const [key, y] of roadside) atlas[key] = cells(art[key], roadsideX, y, 6)
}

function softwareScene(buffer, c, w, p, viewport, horizon, world, art, t, air, camera, reach, viewScale) {
  prepare(buffer, art)
  const { document, studio, atlas, sheets, vectors, source, clipped, points, bill } = buffer
  const { cast, raster, rasterFrame, raceShell } = studio
  const course = w.track.circuit
  if (buffer.course !== course) {
    buffer.roadTiles.length = buffer.terrain.length = 0
    buffer.course = course
  }
  const { id } = w.track
  const { lens, immersion } = world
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
  const projection = [(2 * lens) / viewport, (2 * lens) / 720, 1 - horizon / 360, 0]
  const shoulder = [3, 4, 8][terrainKind[id]]
  const palette = art.daylight?.[w.track.circuit]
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
    trackside = true
  let mat, texture, red, green, blue, alpha, ground, road, fringe, patch, slope, side
  let bones, marker, ice, radius, spread, bank, seabed
  // Each scan line interpolates u/z, v/z and reciprocal depth between
  // its two edges. Keep the opaque floor loop free of alpha blending.
  function triangle(a, b, d) {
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
    const du = ((b[3] - a[3]) * dy - (d[3] - a[3]) * by) / area
    const dv = ((b[4] - a[4]) * dy - (d[4] - a[4]) * by) / area
    const dz = ((b[2] - a[2]) * dy - (d[2] - a[2]) * by) / area
    const left = dx / dy,
      top = by ? bx / by : 0,
      bottom = dy > by ? (dx - bx) / (dy - by) : 0
    for (let row = y0; row < y1; row++) {
      const diff = row - a[1]
      const x = a[0] + diff * left
      const end = row < b[1] ? a[0] + diff * top : b[0] + (row - b[1]) * bottom
      const x0 = Math.max(0, Math.ceil(Math.min(x, end)))
      const x1 = Math.min(width, Math.ceil(Math.max(x, end)))
      const k = diff / dy
      let u = a[3] + k * (d[3] - a[3]) + (x0 - x) * du
      let v = a[4] + k * (d[4] - a[4]) + (x0 - x) * dv
      let z = a[2] + k * (d[2] - a[2]) + (x0 - x) * dz
      let i = row * width + x0
      const last = row * width + x1
      if (ground) {
        for (; i < last; i++, u += du, v += dv, z += dz) {
          if (z <= depth[i]) continue
          const k = density / z
          let data = ground
          if (side || ice) {
            const dx = u - patch * z - v * slope
            if (ice ? Math.abs(dx) > radius * z + v * spread : dx * side > 0) data = fringe
          }
          packed[i] = data[pavementIndex(u * k, v * k, road && data === ground)]
          depth[i] = z
        }
        continue
      }
      for (; i < last; i++, u += du, v += dv, z += dz) {
        if (z <= depth[i] || (coverage < 1 && !covered(i, row, coverage))) continue
        let r = red,
          g = green,
          b = blue,
          f = alpha
        if (texture) {
          const x = u / z,
            y = v / z
          const tex = texture.data
          const key = 4 * (((x * texture.size) | 0) + ((y * texture.size) | 0) * texture.width - texture.offset)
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
          // Stream hoops, inward chevrons and the guide filament share
          // the actual flight path, including when seen through the back.
          const x = u / z,
            y = v / z
          if (marker > 0) {
            const band = Math.abs(Math.sqrt(x * x + y * y) - 1)
            if (band > 0.23) continue
            f *= Math.min(1, (0.23 - band) * 6)
            if (band < 0.035) r = g = b = 255
          } else if (marker < 0) {
            const arm = Math.abs(x - 0.15 - 0.81 * Math.abs(y))
            if (arm > 0.21 || Math.abs(y) > 0.71) continue
            f *= Math.min(1, (0.21 - arm) * 9)
          } else f *= 1 - Math.abs(x)
        } else if (mat === -67) {
          const x = (u / z) * 2 - 1,
            y = v / z
          f *= Math.max(0, 1 - x * x * 3) * y * (1 - y) * 2
        } else if (mat === -4 || mat === -8 || mat === -9 || mat === -60 || mat === -66 || mat === -17) {
          const x = (u / z) * 2 - 1,
            y = (v / z) * 2 - 1
          const r2 = mat === -8 && y < -1 ? 1 - (u / z) ** 2 : x * x + y * y
          if (r2 > 1) continue
          if (mat === -8 || mat === -66) f *= 0.08 + 0.79 * r2 * r2 * r2
          else f *= mat === -9 ? (1 - Math.sqrt(r2)) ** 2 : 1 - r2
        }
        const j = 4 * i
        if (f >= 0.99) {
          pixels[j] = r
          pixels[j + 1] = g
          pixels[j + 2] = b
          pixels[j + 3] = 255
          depth[i] = z
        } else if (f > 0.015) {
          const old = (pixels[j + 3] / 255) * (1 - f),
            total = f + old
          pixels[j] = (f * r + old * pixels[j]) / total
          pixels[j + 1] = (f * g + old * pixels[j + 1]) / total
          pixels[j + 2] = (f * b + old * pixels[j + 2]) / total
          pixels[j + 3] = total * 255
          if (f > 0.62) depth[i] = z
        }
      }
    }
  }
  function vertex(v, q, u, t) {
    v[0] = q[0]
    v[1] = q[1]
    v[2] = q[2]
    v[3] = u
    v[4] = t
  }
  function quad(a, b, d, e, color = 0xffffff, m = -1, uv = full, f = 1, na, nb, nc = na) {
    if (trackside) f *= sceneCoverage(world, a, b, d, e, m)
    // The Canvas panorama already includes the far sky, valley and sea.
    if (
      opacity * f < 0.015 ||
      m === -47 ||
      (m === -61 && (uv[0] === 0 || uv[0] < -1)) ||
      (m === -67 && !(na?.[0] < 0))
    )
      return
    if (m === -60 || m === -66 || m === -17) uv = full
    const max = Math.max(a[2], b[2], d[2], e[2])
    if (
      max < near ||
      Math.max(a[0], b[0], d[0], e[0]) < -max * world.sideLimit ||
      Math.min(a[0], b[0], d[0], e[0]) > max * world.sideLimit
    )
      return
    vertex(source[0], a, uv[0], uv[1])
    vertex(source[1], b, uv[2], uv[1])
    vertex(source[2], d, uv[5] ?? uv[2], uv[3])
    vertex(source[3], e, uv[4] ?? uv[0], uv[3])
    let n = 0,
      cuts = 0,
      last = source[3]
    for (const q of source) {
      if (last[2] < near !== q[2] < near) points[n++] = edge(last, q, clipped[cuts++])
      if (q[2] >= near) points[n++] = q
      last = q
    }
    let top = height,
      bottom = 0,
      left = width,
      right = 0
    for (let j = 0; j < n; j++) {
      const q = points[j],
        iz = (q[2] = 1 / q[2])
      q[0] = center + q[0] * sx * iz
      q[1] = skyline - q[1] * sy * iz
      q[3] *= iz
      q[4] *= iz
      left = Math.min(left, q[0])
      right = Math.max(right, q[0])
      top = Math.min(top, q[1])
      bottom = Math.max(bottom, q[1])
    }
    if (top >= bottom || left >= right) return
    alpha = opacity * f
    mat = m
    marker = na?.[2] ?? 0
    texture = null
    ground = null
    road = false
    side = 0
    bank = m === -64 && immersion && uv.length === 6 && Math.abs(uv[0]) === 8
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
    if (m === -49 && na) {
      if (na[2] + nc[2] < 0.1) return
      if (na[1] + nc[1] >= 1) color = 0xe1f5ff
    }
    if ((m <= -31 && m >= -50) || m === -61 || m === -64) color = shadeFace(a, b, d, e, color)
    let shine = m === -26 || m === -27 ? 1.34 : 1
    if ((m === -5 || m === -6 || m === -16) && na)
      shine = 0.73 + 0.4 * Math.max(-0.28, na[0] * light[0] + na[1] * light[1] + na[2] * light[2])
    red = (color >> 16) * shine
    green = ((color >> 8) & 255) * shine
    blue = (color & 255) * shine
    if (m === -64 && immersion) {
      red += (0.41 * red - red) * immersion
      green += (78 - 0.66 * green) * immersion
      blue += (99 - 0.53 * blue) * immersion
    }
    for (let j = 2; j < n; j++) triangle(points[0], points[j - 1], points[j])
  }
  function billboard([x, y, z], w, h, uv, color, f, m = -2, angle = 0) {
    if (z < near) return
    const s = Math.sin(angle),
      co = Math.cos(angle)
    for (let j = 0; j < 4; j++) {
      const u = (j === 0 || j === 3 ? -0.5 : 0.5) * w,
        v = (j < 2 ? 0.5 : -0.5) * h
      bill[j][0] = x + u * co - v * s
      bill[j][1] = y + u * s + v * co
      bill[j][2] = z
    }
    quad(bill[0], bill[1], bill[2], bill[3], color, m, uv, f)
  }
  function driver(body, r, time, pose) {
    const detail = r.id === p.id ? 1 : 0
    bones = joints(seatFrame(body), r, time, pose, false, bones)
    raster(surface, cast.model(r.skin, detail), bones, projection, light, 3, coverage * opacity)
    raster(surface, raceShell(r.car, detail), bodyFrame(body), projection, light, 3, coverage * opacity)
  }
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
      return opacity > 0.015
    },
    coverage(k) {
      coverage = k
    },
    fade(k) {
      opacity *= k
    },
  }
  world.compact = true
  world.power = w.power
  world.sideLimit = (viewport * 0.54) / lens
  world.layout = environment(w.track, w.seed)
  surroundings(draw, world, w, p, t, clamp(1 - Math.max(air, immersion) / 0.3, 0, 1))
  trackside = false
  const labels = drawActors(draw, world, w, p, t, camera, viewport, horizon, 0)
  ctx.putImageData(frame, 0, 0)
  c.drawImage(surface, 0, 0, viewport, 720)
  return labels
}
