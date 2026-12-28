import { definitions, visualDefaults } from './visual-options.js'
import { surfaceBatch, surfaceBuffer, fallScale, ink, rgb, stride } from './stream.js'
import { createRaceView, raceHorizon } from './camera.js'
import { lightDirection, skyOffset, skyScale, skyTravel, sources } from './illumination.js'
import { routed } from './channels.js'
import { coilRow, coilStrip } from './gravity.js'
import { flux } from './world-orbit.js'
import { mutationScale } from './impact.js'
import { daylight, vista } from './vista.js'
import { bottle, flight } from './toss.js'
import { laneMark, roadFork } from './divide.js'
import { skySection, skyView } from './stratosphere.js'
import { glacierSection, glacierSky } from './blizzard.js'
import { transitionWakes } from './wakes.js'
import { tyreTraces } from './tyre-traces.js'
import { diveSection, diveState } from './submerge.js'
import { beacon, drawPerils } from './hazard-art.js'
import { vaultMarks } from './vault-marks.js'
import {reserved, tunnelAt,lightAt} from './exposure.js'
import {tunnels} from './tunnels.js'
import { bonus } from './pickups.js'
import { exitParticles, queueObjects } from './event-exit.js'
import {prizeRadius} from './challenges.js'
import {ravine} from './ravine.js'
import {encounters} from './encounters.js'
import {gapAt,rampLength} from './gaps.js'
import {glacier, junction, reformTick, sky as airLane, water} from './branches.js'
import { colorMix, mix, smooth, sides, tau } from './math.js'
import { atmosphereField, weatherScene, flash } from './atmosphere.js'
import { frontAt, amount, weatherTypes, sunlight, rain, frost } from './weather.js'
import { festival, reactions, gate } from './festival.js'
import { particlePlane, spar } from './mesh.js'
import { gantry } from './gantry.js'
import { worldGrid } from './world-grid.js'
import { releaseWorld, worldModel } from './world-model.js'
import { landmarks } from './wildways.js'
import { landscape, rooted, footprint, bankShade, standPost, terrace } from './landscape.js'
import { registerScenery } from './scenery-model.js'
import { renderRuns } from './monuments.js'
import { skyParade, desertRails, waysideTraffic } from './procession.js'
import {
  environment, guardRail, gateAt, gateSpacing, standLength, outerShore,
  bankLevel, bankLip, shorelinePoint, projectedStrip, vergeStart, sceneNear, shadowMargin, stripMargin,
  visibleSites,
  visibility,
  sight,
  orbitCoverage,
  cockpit,
  racerVisibility,
  visibleRacer,
  labelVisibility,
  objectVisibility,
} from './environment.js'
import { pipeline, passes, shadowEdge, skyDistance, skyDepthTest } from './lighting.js'
import { family, materials, translucentFamily, panoramaOverlap, shoreFade } from './shaders.js'
import {
  mod,
  hoverHeight,
  clamp,
  curve,
  terrainKind,
  zoneAt,
  shoreline,
  roadHalfWidth,
} from './track.js'
import { groundProgram } from './ground-program.js'
import { courseApproved } from './ground-approval.js'
import { link, matchesBuffer, releaseContext, resizeCanvas } from './programs.js'
import {joints,bodyFrame,seatFrame,studioFrame} from './joints.js'
import {driverProgram,players} from './driver3d.js'
import { rescueVisibility } from './vehicle.js'
import { contestOpacity, drawContest } from './contest-actors.js'
import { clearApproach, occupiedStage, unpainted, worldArt } from './world-art.js'
import { paintWay } from './world-craft.js'

const lights = daylight.map(({haze, sun, grade, trim, road, verge}) => ({
  haze: rgb(haze), sun: rgb(sun), grade: rgb(grade),
  trimLight: trim && rgb(trim), roadTone: road && rgb(road), vergeTone: verge && rgb(verge),
}))

export const atlasLayout = {
  size: 2048, roadsideX: 1080, iconRow: 1792,
  roadside: [['props', 0], ['places', 640]],
}
const { size, roadsideX, iconRow, roadside } = atlasLayout
const white = 0xffffff
const up = [0, 1, 0],
  bottom = [0, 0, 0],
  rightTop = [1, 1, 0],
  rightBottom = [1, 0, 0]
const sheet = (x, y, w, h) => [x / size, y / size, (x + w) / size, (y + h) / size]
const square = [0, 0, 1, 1]
function cells(img, x, y, n) {
  const s = img.width / 3
  return Array.from({ length: n }, (_, i) =>
    sheet(x + (i % 3) * s + 4, y + Math.floor(i / 3) * s + 4, s - 8, s - 8)
  )
}
export function roadsideCells(art, name, y) {
  return registerScenery(name, cells(art[name], roadsideX, y, 6))
}
export function pack({ document, grid, garden, flag }) {
  const map = document.createElement('canvas')
  map.width = map.height = size
  const c = map.getContext('2d', { willReadFrequently: true })
  c.drawImage(grid, 0, 0)
  c.drawImage(flag(), 1540, 1800)
  const foliage = Array.from({ length: 9 }, (_, i) => {
    const x = i === 8 ? 1340 : 680 + 191 * (i % 2),
      y = i === 8 ? 1800 : 952 + 176 * Math.floor(i / 2)
    const size = garden.width / 3
    c.drawImage(
      garden,
      (i % 3) * size + 3,
      Math.floor(i / 3) * size + 2,
      size - 6,
      size - 5,
      x,
      y,
      174,
      174
    )
    return sheet(x, y, 174, 174)
  })
  return {
    map,
    pennant: sheet(1542, 1802, 196, 220),
    wilds: registerScenery('wilds', Array.from({ length: 9 }, (_, i) => {
      const x = 1 + (i % 3) / 3,
        y = Math.floor(i / 3) / 3
      return [x + 0.004, y + 0.005, x + 0.329, y + 0.325]
    })),
    foliage: registerScenery('foliage', foliage),
  }
}

function texture(gl, unit, image) {
  gl.activeTexture(gl.TEXTURE0 + unit)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  if (!image) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  else if(image.pixels)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.pixels)
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  const wrap=image?.pixels?gl.REPEAT:gl.CLAMP_TO_EDGE
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  if (image) gl.generateMipmap(gl.TEXTURE_2D)
  return tex
}

function installRoadside(gl, art, atlas, [name, y]) {
  gl.texSubImage2D(gl.TEXTURE_2D, 0, roadsideX, y, gl.RGBA, gl.UNSIGNED_BYTE, art[name])
  atlas[name] = roadsideCells(art, name, y)
}

// Upload four bounded strips while the shaders link. Leave the empty
// roadside rectangle zero-initialized until its region is installed.
async function prepareAtlas(gl, art, yieldFrame) {
  const atlas = pack(art)
  const map = texture(gl, 0)
  const ctx = atlas.map.getContext('2d')
  try {
    for (const [begin, end, width] of [[0, iconRow, roadsideX], [iconRow, size, size]]) {
      const step = Math.ceil((end - begin) / 2)
      for (let y = begin; y < end; y += step) {
        await yieldFrame()
        const height = Math.min(step, end - y)
        const strip = ctx.getImageData(0, y, width, height)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, strip.data)
      }
    }
  } finally {
    atlas.map.width = 0
  }
  gl.generateMipmap(gl.TEXTURE_2D)
  return { atlas, map }
}

// Broadside shots can see both shores. Reject only whole faces outside
// the rolled frustum and leave room at the sides for shadow casters.
// Retracting the arm can still leave the lens behind a rail or wall
// when racing against the outside edge. Dissolve that foreground only.
export function sceneCoverage(world, a, b, c, d, material = -1) {
  const far = Math.max(a[2], b[2], c[2], d[2])
  if (far < sceneNear) return 0
  const side = world.sideLimit * far + shadowMargin
  if (Math.min(a[0], b[0], c[0], d[0]) > side || Math.max(a[0], b[0], c[0], d[0]) < -side) return 0
  if (world.groupCoverage !== undefined) return world.groupCoverage
  if (material >= 0 || material === -49 || material <= -60 || far >= world.radius + 2) return 1
  const gap = world.radius - .25 * (a[2] + b[2] + c[2] + d[2])
  if (gap <= .86 || Math.abs(world.sin) < .001) return 1
  // Retain curbs, painted lines and the supporting deck below the
  // wheels. Only geometry rising above the pavement can block a shot.
  // A raised arm can see over a low barrier without fading it.
  const ray = (.12 - world.eye) / world.radius
  if (a[1] <= ray * a[2] && b[1] <= ray * b[2] && c[1] <= ray * c[2] && d[1] <= ray * d[2]) return 1
  const [base, x, z] = world.plane
  const low = base + .32
  if (a[1] <= low + x * a[0] + z * a[2] && b[1] <= low + x * b[0] + z * b[2] &&
      c[1] <= low + x * c[0] + z * c[2] && d[1] <= low + x * d[0] + z * d[2]) return 1
  return orbitCoverage(world.sin, smooth((gap - .86) / .87))
}

// A camera following a bend steers the same bounded panorama as the
// road heading. Only deliberate orbit input can expose the wrap seam.
const period = 1 - panoramaOverlap
const pan = yaw => 3 * period * yaw / tau
export const skyTurn = (world, turn) => turn + pan(world.aim) * skyScale / skyTravel

// Keep the horizon in the same part of the painting when entering orbit.
// Roll can expose more sky at either corner, especially on split screens.
export function skyFrame(width, horizon, bank, ascent, turn, out = {}) {
  const roll = Math.abs(bank), half = width * .5
  const anchor = .757 - .2 * ascent
  const top = Math.max(36, roll * half + 1)
  const height = Math.max(385 + 114 * ascent, (horizon + top) / (anchor - .014))
  out.top = -top
  out.bottom = 720 + top
  out.v0 = anchor + (out.top - horizon) / height
  out.v1 = anchor + (out.bottom - horizon) / height
  // A long bend must never reverse the sky. Retain the original initial
  // pan rate and ease towards the limits of the single forward panel.
  out.offset = skyOffset(turn)
  out.anchor = anchor
  out.height = height
  out.edge = half + Math.max(48, roll * Math.max(horizon, 720 - horizon) + 1)
  out.span = Math.max(1460, out.edge / (.5 - panoramaOverlap - skyTravel))
  return out
}

// Keep the sun on its bearing as the view pans. Mask the whole flare
// before the post-processing pass can sample outside the current seat.
export function sunView(world, width, crop, course, pitch, tilt, glare) {
  const source = sources[course]
  const rise = (crop.anchor - source[1]) * crop.height
  const bank = world.bank ?? 0
  const shift = world.orbitYaw == null ? world.sin * world.lens : pan(world.orbitYaw) * crop.span
  const side = (source[0] - crop.offset) * crop.span - shift
  const x = .5 + (side - bank * rise) / width
  const y = 1 - ((world.skyline ?? raceHorizon({ pitch }, 0)) - tilt - rise - bank * side) / 720
  const edge = .5 - Math.max(Math.abs(x - .5), Math.abs(y - .5))
  return [x, y, glare ? glare * smooth(world.cos) * smooth(edge * 9) : 0]
}

// Pan the distant painting with the lens. Overlap adjacent edges
// instead of reflecting the sun and landmarks at each image boundary.
// Keep each panel's UVs continuous so filtering never sees the wrap.
export function panoramaPanels({ edge: extra, span, offset }, yaw, emit) {
  const center = .5 + offset
  if (!yaw) return emit(-extra, extra, center - extra / span, center + extra / span, false)
  const origin = center + pan(yaw)
  const left = origin - extra / span, right = origin + extra / span
  for (let i = Math.floor((left - panoramaOverlap) / period); i * period < right; i++) {
    const start = i * period
    const a = Math.max(left, start), b = Math.min(right, start + 1)
    if (b > a) emit((a - origin) * span, (b - origin) * span, a - start, b - start, a < start + panoramaOverlap)
  }
}

// Only advance a contiguous stretch of opaque ground in front of every
// backdrop triangle. Leave a metre between their submitted depths. Short
// stretches seldom hide enough sky to pay for another draw.
export function skyCover({ data, points }, start, count, lens) {
  const face = 4 * stride, first = start / 6 * face
  if (start >= count || (data[first + 3] >> 24) < 0) return 0
  let far = 48
  for (let i = 2; i < first; i += stride) far = Math.min(far, points[i])
  if (far < 9) return 0
  const side = 1 / lens[0], roll = lens[3]
  let end = start
  scan: for (let i = first; end < count; i += face, end += 6) {
    const m = data[i + 3] >> 24
    // Each quad has a single material and opacity. Exclude cutouts,
    // snow and signed coverage, even when the visible part looks solid.
    if ((m !== -1 && m !== -11 && (m < 0 || m >= 12)) || points[i + 6] !== 1) break
    for (let j = i; j < i + face; j += stride) {
      const z = points[j + 2]
      if (!(z < far - 1)) break scan
      if (m >= 0) {
        // Visible fragments satisfy |X| <= side*z for rolled X. Bound
        // both signs of u-X at the vertices. These affine bounds survive
        // clipping and keep |u| a metre inside the shore fade.
        const x = points[j] - roll * points[j + 1]
        if (!(Math.abs(points[j + 4] - x) + side * z <= shoreFade - 1)) break scan
      }
    }
  }
  return end > start + 64 * 6 ? end : 0
}

// Stream the camera-relative mesh once per viewport. Indexed quads share
// four corners, including vertex normals on curved body panels.
async function renderer(gl, art, programs, progress, { atlas, map }, { cast, raceShell, yieldFrame }) {
  const drawPilots = players(gl, programs.pop(), cast, raceShell)
  const surface=programs.splice(0,materials.length)
  function configure(loc) {
    loc.use()
    for(const [unit,name] of [[0,'atlas'],[1,'skies'],[2,'surfaces'],[3,'shade'],[4,'bounce'],[9,'grid2'],[10,'wilds'],[11,'vistas'],[12,'weatherField'],[13,'tempest']]) {
      gl.uniform1i(loc(name),unit)
    }
    // A new route, storm or tunnel must not query the driver mid-frame.
    for(const key of ['circuit','course','themed','trimLight','roadTone','vergeTone','skyTone','scatter','flora',
      'clock','paper','dive','skyOffset','haze','sun','reflection',
      'lightDir','lens','front','band','mistColor','passage','beam','trackForward']) loc(key)
  }

  surface.forEach(configure)
  // Keep unused samplers complete without fetching another region.
  for (const unit of [1,10,11]) {
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(gl.TEXTURE_2D,map)
  }
  for (const [unit,name] of [[2,'surfaces'],[9,'grid2'],[12,'weatherField'],[13,'tempest']]) {
    await yieldFrame()
    texture(gl,unit,unit===12?atmosphereField():art[name])
  }
  await yieldFrame()
  async function install(region) {
    if (region===0) {
      texture(gl,1,art.horizon)
      for (const page of roadside) {
        await yieldFrame()
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, map)
        installRoadside(gl, art, atlas, page)
      }
      gl.generateMipmap(gl.TEXTURE_2D)
    } else {
      texture(gl,10,art.wilds)
      await yieldFrame()
      texture(gl,11,art.vistas)
    }
  }
  let batch = surfaceBatch()
  const { elements, upload, rows } = surfaceBuffer(gl, true)
  const paint = pipeline(gl, programs, elements)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  let n = 0,
    reflects = false,
    wetPatches = false,
    opacity = 1,
    coverage = 1,
    translucent = batch.data.length
  // Intersect compatible programs while emitting the opaque prefix.
  // Keep one slot and end per run, reusing the list across both seats.
  const runs = []
  let cursor = 0, compatible = -1
  const indexCount = () => (6 * n) / (stride * 4) + rows.saved
  function endRun() {
    runs[cursor++] = compatible & -compatible
    runs[cursor++] = indexCount()
  }
  function distance(gap, limit) {
    opacity = visibility(gap, limit, draw.bounds)
    return opacity > 0
  }
  function grow() {
    const next = surfaceBatch(batch, n)
    translucent += next.data.length - batch.data.length
    batch = next
  }
  function solid(mask, words) {
    const common = compatible & mask
    if (common) compatible = common
    else {
      if (!mask) throw Error('Unknown material')
      endRun()
      compatible = mask
    }
    const base = n
    n += words
    return base
  }
  // Negative alpha requests screen-door coverage for the entire opaque
  // mesh, including its cast shadow. Internal panels stay hidden.
  function tintAlpha(alpha, soft) {
    if (coverage >= 1) return alpha
    return alpha === 1 && !soft && coverage !== fallScale ? -coverage : alpha * coverage
  }
  function quad(
    a,
    b,
    c,
    d,
    color = white,
    m = -1,
    uv = square,
    alpha = 1,
    na = up,
    nb = na,
    nc = na,
    nd = na
  ) {
    alpha *= opacity
    if (alpha <= 0.007) return
    // Match floorColor's sea, ice and moving patch materials on the
    // submitted geometry. A fork can replace an entire terrain zone.
    if (m >= 0 && !reflects && (m === 3 || m === 8 || m === 12 || (wetPatches && na[2] > .5))) reflects = true
    // Keep soft particles and shadows at the other end of the same stream.
    // They test against solid geometry, but never cut holes in one another.
    const mask = family(m)
    const soft = mask === translucentFamily || (m === -4 && uv !== footprint) || (m === -1 && alpha < 0.65)
    alpha = tintAlpha(alpha, soft)
    // Reserve the full face once. Local offsets avoid mutating the
    // shared stream cursor for every scalar of every vertex.
    if (n === translucent) grow()
    const { point } = batch
    const base = soft ? (translucent -= 4 * stride) : solid(mask, 4 * stride)
    const stamp = ink(m, color)
    point(base, a, stamp, uv[0], uv[1], alpha, na)
    point(base + stride, b, stamp, uv[2], uv[1], alpha, nb)
    point(base + 2 * stride, c, stamp, uv.length > 5 ? uv[5] : uv[2], uv[3], alpha, nc)
    point(base + 3 * stride, d, stamp, uv.length > 4 ? uv[4] : uv[0], uv[3], alpha, nd)
  }
  // Vehicle lofts and tyre rings share one solid material and coverage
  // per row. Keep the original winding and rolling UV phase for each
  // panel, reserving the complete row before taking the stream writer.
  quad.band = (strip, current, last, width, row, color, m, wheel, uv, phase) => {
    if (!row || opacity <= .007) return
    const count = width - 1
    const words = count * 4 * stride
    if (n + words > translucent) grow()
    let base = solid(family(m), words)
    const { point } = batch
    const stamp = ink(m, color)
    const alpha = tintAlpha(opacity, false)
    const step = 12 / count
    const left = wheel ? uv[0] : 0, right = wheel ? uv[2] : 1
    // A wheel's V at the previous panel's end may round differently
    // than the next start. Preserve those seams with independent faces.
    let share = true
    if (wheel) for (let i = 1; i < count && share; i++) {
      share = Math.fround((i - 1) * 12 / count - phase + step) === Math.fround(i * 12 / count - phase)
    }
    const stored = share && rows.reserve(base, count, wheel)
    if (stored) {
      n -= words - stored
      base -= rows.rewind * stride
      for (let i = 0; i <= count; i++, base += 2 * stride) {
        const a = strip[last + i], b = strip[current + i]
        if (wheel) {
          const v = i === count ? (i - 1) * 12 / count - phase + step : i * 12 / count - phase
          point(base, a.p, stamp, left, v, alpha, a.n)
          point(base + stride, b.p, stamp, right, v, alpha, b.n)
        } else {
          // Plain -5 lofts have no texture. Both neutral U endpoints
          // select the same paint, outside the pearl and bevel ranges.
          point(base, a.p, stamp, 0, 0, alpha, a.n)
          point(base + stride, b.p, stamp, 0, 1, alpha, b.n)
        }
      }
      if (base < n) batch.data.fill(0, base, n)
      return
    }
    for (let i = 0; i < count; i++, base += 4 * stride) {
      const a = strip[last + i], c = strip[current + i + 1]
      const b = wheel ? strip[current + i] : strip[last + i + 1]
      const d = wheel ? strip[last + i + 1] : strip[current + i]
      const v = wheel ? i * 12 / count - phase : 0
      const end = wheel ? v + step : 1
      point(base, a.p, stamp, left, v, alpha, a.n)
      point(base + stride, b.p, stamp, right, v, alpha, b.n)
      point(base + 2 * stride, c.p, stamp, right, end, alpha, c.n)
      point(base + 3 * stride, d.p, stamp, left, end, alpha, d.n)
    }
  }
  function sceneryQuad(a, b, c, d, color, m, uv, alpha, na, nb, nc, nd) {
    const k = sceneCoverage(draw.bounds, a, b, c, d, m)
    if (k <= .004) return
    coverage = k
    quad(a, b, c, d, color, m, uv, alpha, na, nb, nc, nd)
    coverage = 1
  }
  const corners = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]
  // Quad submission copies each corner and UV into the stream immediately.
  const glow = square.slice()
  function billboard(pos, width, height, uv, color = white, alpha = 1, m, angle = 0) {
    if(m===-9 && (!uv || uv===square)){
      const radius=1-Math.sqrt(.0079/alpha)
      if(radius<=0)return
      width*=radius
      height*=radius
      const r=(1-radius)*.5
      glow[0] = glow[1] = r
      glow[2] = glow[3] = 1 - r
      uv = glow
    }
    particlePlane(corners, pos, width, height, angle)
    draw.quad(corners[0], corners[1], corners[2], corners[3], color, m, uv, alpha,
      up, rightTop, rightBottom, bottom)
  }
  const crew=[],active=[]
  const driver=(body,p,t,pose,detail)=>{
    const falling = coverage < 0
    const alpha = (falling ? coverage / fallScale : coverage) * opacity
    if (alpha <= .004) return
    const entry=crew[p.id]??={shell:{bones:new Float32Array(16)}}
    entry.skin=p.skin
    entry.detail=detail
    entry.bones=joints(seatFrame(body),p,t,pose,false,entry.bones)
    entry.alpha=alpha
    // The seat, cowl and nose are part of the kart even before the
    // camera moves. Share its coverage through every lighting pass.
    const { shell } = entry
    shell.asset = raceShell(p.car, detail)
    shell.bones.set(bodyFrame(body))
    shell.alpha = alpha
    shell.falling = entry.falling = falling
    active.push(entry, shell)
  }
  sceneryQuad.renderer = quad
  const draw = {
    quad, billboard, atlas, distance, driver, vehicle: art.vehicle, material: art.material, seams: art.seams, corners, vectors: [],
    backdrop: indexCount,
    coverage(alpha, falling) { coverage = falling ? alpha * fallScale : alpha },
    fade(alpha) { opacity *= alpha },
  }
  const raceView = createRaceView()
  const crop = {}, direction = []
  function drawView(w, p, viewport, camera, compact, rect) {
    const { id, circuit: course = id } = w.track
    const t = w.tick
    const { turn, pitch } = camera
    const route = junction(w.track, p.d)
    const cold = glacierSky(w.track, route, p.d)
    const ascent = skyView(route, p.d)
    const world = raceView(w, p, camera, viewport, ascent)
    const { lens, skyline, horizon, bank } = world
    const wet = diveState(w.track, p.d, world.rear, 0, world.eye)
    world.immersion=camera.immersion=wet[0]
    const ground=clamp(1-Math.max(ascent,wet[0],cold[0])/.3,0,1)
    const front = ground ? frontAt(w.track, p.d, 168, world.orbit ? Math.min(world.behind, 168) : 0) : null
    const lightning = camera.flashes ? flash(front, t) : 0
    reflects = front?.type === rain || front?.type === frost
    wetPatches = terrainKind[id] !== 1
    const tunnel = visibleTunnel(w.track, p, world)
    const eyes=lightAt(w.track,p.d,p.dazzle)
    const sheltered=(1-eyes.shade)*ground
    skyFrame(viewport, horizon, bank, ascent, skyTurn(world, turn), crop)
    const clarity = clearApproach(w.track, p.d)
    const glare=clarity*(1-.48*ascent-.83*cold[0])*(1-wet[0])*sunlight(w.track,p.d,front)
    const sunPosition = sunView(world, viewport, crop, course, pitch, skyline - horizon,
      glare * (course === 7 ? .52 : course === 11 ? .35 : 1))
    let clearSky=1-wet[0]-cold[0],local=0,beyond=0
    if(front){
      local=amount(front,p.d)*sheltered
      beyond=sheltered*front.power*clamp((p.d+168-front.start)/161,0,1)*clamp((front.end-p.d)/100,0,1)
      if (world.orbit) {
        const behind = sheltered * front.power * clamp((front.end + 168 - p.d) / 161, 0, 1) * clamp((p.d - front.start) / 100, 0, 1)
        beyond = local + ((world.cos < 0 ? behind : beyond) - local) * Math.abs(world.cos)
      }
      clearSky*=clamp(1.17-beyond*1.38,0,1)
    }
    const paper = unpainted(w)
    const palette = lights[course]
    const { haze, grade } = palette
    const { offset } = crop
    const light = lightDirection(world, course, world.aim ? skyOffset(turn) : offset, direction)
    const projection = [(2 * lens) / viewport, (2 * lens) / 720, 1 - horizon / 360, bank]
    n = cursor = 0
    rows.reset()
    compatible = -1
    translucent = batch.data.length
    opacity = 1
    world.compact = compact
    world.power = w.power
    world.sideLimit = (viewport * 0.54) / lens
    world.layout = environment(w.track, w.seed)
    const sky = (x, y) => [(x * skyDistance) / lens, ((horizon - y) * skyDistance) / lens, skyDistance]
    const { top, bottom, v0, v1 } = crop
    panoramaPanels(crop, world.orbitYaw, (left, right, u, v, blend) => {
      quad(sky(left, top), sky(right, top), sky(right, bottom), sky(left, bottom), blend ? 0 : white, -3,
        [u, v0, v, v1], 1, cold)
    })
    if (!w.track.world) skyParade(quad, world, w, turn, t, clearSky)
    draw.bounds = world.orbit ? world : undefined
    draw.quad = world.orbit ? sceneryQuad : quad
    const castStart = surroundings(draw, world, w, p, t, ground, tunnel)
    draw.quad = quad
    if(front && sheltered>.024)weatherScene(draw,world,w,p,t,front,lightning)
    active.length=0
    const labels = drawActors(draw, world, w, p, t, camera, viewport, horizon, bank)
    const { data } = batch
    const count = indexCount()
    if (count) endRun()
    const tail = data.length - translucent
    data.copyWithin(n, translucent)
    upload(data, n + tail)
    const racers=pass=>drawPilots(active,pass,projection,light,world.plane,eyes.shade,wet[0],local,haze,grade)

    const mist = front && rgb(weatherTypes[front.type].haze)
    let configured=0, run = 0
    function drawBatch(start,end,reflections) {
      // The reversed tail uses the layer program in a single run.
      const soft = start === count
      // Rewind after the near ground and step over its covered range
      // when the original sequence reaches it again.
      if (!start) run = 0
      if (!soft) while (run < cursor && runs[run + 1] <= start) run += 2
      while (start < end) {
        const slot = soft ? translucentFamily : runs[run]
        const limit = soft ? end : Math.min(runs[run + 1], end)
        if (!soft && limit === runs[run + 1]) run += 2
        const loc=surface[31-Math.clz32(slot)]
        loc.use()
        if(!(configured&slot)){
          configured|=slot
          // Uniforms survive a split view and a program switch. Only
          // change the lighting when this program sees a different route.
          if (loc.palette !== palette) {
            loc.palette = palette
            gl.uniform1i(loc('circuit'),id)
            gl.uniform1i(loc('course'),course)
            gl.uniform1i(loc('themed'),!!w.track.world)
            gl.uniform3fv(loc('haze'),haze)
            gl.uniform3fv(loc('sun'),palette.sun)
            if (palette.trimLight) {
              const { skyTone, scatter, flora } = daylight[course]
              gl.uniform3fv(loc('trimLight'),palette.trimLight)
              gl.uniform3fv(loc('roadTone'),palette.roadTone)
              gl.uniform3fv(loc('vergeTone'),palette.vergeTone)
              gl.uniform3fv(loc('skyTone'),skyTone)
              gl.uniform3fv(loc('scatter'),scatter)
              gl.uniform3fv(loc('flora'),flora)
            }
          }
          gl.uniform1f(loc('clock'),t)
          gl.uniform1f(loc('paper'),paper)
          gl.uniform4fv(loc('dive'),wet)
          gl.uniform1f(loc('skyOffset'), offset + .19 * Math.sin(world.orbitYaw))
          gl.uniform1i(loc('reflection'),reflections)
          gl.uniform3fv(loc('lightDir'),light)
          gl.uniform4fv(loc('lens'),projection)
          if(front) {
            gl.uniform4f(loc('front'),front.type*front.side,local,beyond,lightning*beyond)
            gl.uniform4f(loc('band'),front.start,front.end,front.power,front.phase)
            gl.uniform3fv(loc('mistColor'),mist)
          }else gl.uniform4f(loc('front'),0,0,0,0)
          if (tunnel || ascent) gl.uniform3f(loc('trackForward'), -world.sin, world.cos, world.radius * world.sin)
          if(tunnel){
            gl.uniform4f(loc('passage'),tunnel.start,tunnel.end,p.d-world.rear,1)
            gl.uniform4f(loc('beam'),p.x*roadHalfWidth,p.steer||0,world.rear,eyes.shade)
          }else gl.uniform4f(loc('passage'),0,0,0,0)
        }
        elements(start, limit)
        start = limit
      }
    }
    paint({
      drawBatch, racers, reflects, castStart, sky: world.orbitYaw ? 0 : 6,
      cover: world.orbit || rect[2] * rect[3] < coverPixels ? 0 : skyCover(batch, castStart, count, projection),
      count,
      total: count + (6 * tail) / (stride * 4),
      rect,
      compact,
      id: course,
      speed: Math.min(1, world.zoom * 8.5)*(camera.replay?.shutter??1)*camera.speedEffects,
      lens: projection,
      light,
      plane: world.plane,
      sunPosition,
      weather:[front?.type??0,local,t,viewport/720],
      exposure:[eyes.shade,eyes.exit * smooth(world.cos) * clarity,camera.visor ? wet[0] : 0],
    })
    return labels
  }
  // ANGLE and some mobile drivers still specialize the first draw for
  // the active vertex layout and render targets. Exercise those exact
  // draws while the menu is interactive, before showing the race canvas.
  const lens=[1,1,0,0],light=[.72,.71,.38]
  const rect=[0,0,64,64]
  const plane=[-1,0,0]
  const count=6
  quad([-1,1,2],[1,1,2],[1,-1,2],[-1,-1,2],white,-1)
  // Perspective interpolation can make even constant opacity leak the
  // background. Test a sloped face one Float32 step below the ground
  // shader's .008 discard threshold in its existing warm-up draw.
  quad([-1.8,1.8,2.25],[3.375,3.375,4.21875],[4.2,-4.2,5.25],[-2.25,-2.25,2.8125],white,-11,square,.0079999995)
  upload(batch.data, n)
  const sample = batch.data.slice(0,n)
  const neutral=[1,1,1]
  const pilot=[{skin:0,detail:0,bones:joints(studioFrame(0),{skin:0},0,{}),alpha:1}]
  const racers=pass=>drawPilots(pilot,pass,lens,light,plane,0,0,0,neutral,neutral)
  // This driver work can also delay the browser compositor. Give it a
  // separate fence per program so the menu can update in between.
  const stages=surface
  async function warm(i,loc,probe,trial) {
    const warmDrivers=i===stages.length-1
    if (warmDrivers) await cast.prepareModels()
    const alpha=(1<<i)===translucentFamily
    const drawBatch=start=>{
      if(Boolean(start)!==alpha)return
      loc.use()
      gl.uniform4fv(loc('lens'),lens)
      gl.uniform3fv(loc('lightDir'),light)
      if (probe && (1 << i) === family(0)) {
        gl.beginQuery(gl.ANY_SAMPLES_PASSED, probe)
        try { elements(count, count * 2) }
        finally { gl.endQuery(gl.ANY_SAMPLES_PASSED) }
      } else elements(0, count)
      if ((1 << i) === family(-3)) {
        // Warm the opaque sky pipeline as well as the orbit overlap.
        gl.disable(gl.BLEND)
        gl.disable(gl.DEPTH_TEST)
        elements(0, count)
        gl.enable(gl.DEPTH_TEST)
        skyDepthTest(gl, true)
        elements(0, count)
        skyDepthTest(gl, false)
      }
    }
    if (trial) {
      configure(loc)
      rows.reset()
      upload(sample, sample.length)
      paint({probe:drawBatch})
    } else paint({count,total:count*2,rect,compact:false,reflects:true,id:0,speed:0,lens,light,plane,
        sunPosition:[0,0,0],weather:[0,0,0,1],exposure:[0,0],drawBatch,
        racers:warmDrivers?racers:null})
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if (!fence) throw Error('WebGL fence unavailable')
    try {
      gl.flush()
      let status
      do {
        await (trial || yieldFrame)()
        status=gl.clientWaitSync(fence,0,0)
      } while(status===gl.TIMEOUT_EXPIRED)
      if(status===gl.WAIT_FAILED)throw Error('Lost graphics context during scene preparation')
    }finally{gl.deleteSync(fence)}
    if (!trial) progress((i+1)/stages.length)
  }
  function stable(probe) {
    if (probe && !gl.isContextLost() && gl.getQueryParameter(probe, gl.QUERY_RESULT_AVAILABLE)) {
      const hit = gl.getQueryParameter(probe, gl.QUERY_RESULT)
      return hit === 0 || hit === false
    }
    return false
  }
  const probe = gl.createQuery?.()
  let coverPixels = Infinity
  try {
    for (const [i,loc] of stages.entries()) await warm(i,loc,probe)
    // Accept only an explicit zero after the existing fences. Missing,
    // late or invalid results leave the original draw order in place.
    if (stable(probe)) coverPixels = minPixels
  } finally {
    if (probe) gl.deleteQuery(probe)
  }
  const standard = surface[0]
  let select
  async function trial(loc, wait) {
    const probe = gl.createQuery()
    try {
      if (!probe) return false
      await warm(0,loc,probe,wait)
      return stable(probe)
    } finally {
      if (probe) gl.deleteQuery(probe)
      // Consume an optional draw error here, before any normal resize.
      if (gl.getError()) throw Error()
    }
  }
  function choose(track, preview, now) {
    select ??= groundProgram(gl, courseApproved, yieldFrame, trial)
    surface[0] = select(track, preview, now) ?? standard
  }
  return {drawView,install,preparePilots:drawPilots.prepare,choose}
}

// The HUD and both eyes of a split race share one physical pixel grid.
// At Windows display scaling of 150%, 2560 × 1440 CSS pixels are UHD.
const maxPixels = 3840 * 2160, minPixels = 195000
export function drawingSize(w, h, ratio = 1, limit = maxPixels) {
  const scale = Math.min(ratio, Math.sqrt(limit / Math.max(1, w * h)))
  const even = (n) => Math.max(2, 2 * Math.round(n * scale * 0.5))
  return [even(w), even(h)]
}

// Target and viewport limits apply to each seat. The default framebuffer
// holds all seats and the browser may clamp it independently. Negotiate
// only on changes so steady frames never wait on a dimension query.
export function raceSurface(gl) {
  const side = gl.getParameter(gl.MAX_TEXTURE_SIZE)
  const [x, y] = gl.getParameter(gl.MAX_VIEWPORT_DIMS)
  if (side < size || Math.min(x, y) < shadowEdge) throw Error('Scene exceeds WebGL limits')
  const maxW = Math.min(side, x), maxH = Math.min(side, y)
  let width, height, budget, cols, rows, reduced
  function fit(w, h, limit, a, b) {
    const ratio = Math.min(1, (a & ~1) / w, (b & ~1) / h)
    if (!(ratio > 0)) return false
    resizeCanvas(gl.canvas, ...drawingSize(w, h, ratio, limit))
    return matchesBuffer(gl)
  }
  return (w, h, limit, across, down) => {
    if (w === width && h === height && budget === limit && cols === across && rows === down) return reduced
    if (!fit(w, h, limit, across * maxW, down * maxH) &&
        !fit(w, h, limit, gl.drawingBufferWidth, gl.drawingBufferHeight))
      throw Error('Drawing buffer unavailable')
    width = w
    height = h
    budget = limit
    cols = across
    rows = down
    reduced = gl.canvas.width < w || gl.canvas.height < h
    return reduced
  }
}

// Measure adjacent world frames. A single shader compilation, resize or
// input hitch can dominate a whole window, so discard its worst interval.
// Repeated long intervals are real load even if every one exceeds a second.
export function frameBudget() {
  let width, height, scene, policy, previous, start, frames, longest, slow
  let limit = maxPixels
  function interrupt() {
    previous = undefined
  }
  function sample(w, h, track, now, definition) {
    const mode = definitions[definition] ?? definitions[visualDefaults.definition]
    if (w !== width || h !== height || track !== scene || mode !== policy) {
      policy = mode
      width = w
      height = h
      scene = track
      limit = maxPixels
      interrupt()
    }
    if (!mode.floor) return maxPixels
    if (previous === undefined || now < previous) {
      start = now
      frames = longest = slow = 0
    } else {
      const interval = now - previous
      longest = Math.max(longest, interval)
      if (interval > 1000 / mode.floor) slow++
      frames++
      const elapsed = now - start - longest
      if (frames >= 32 || elapsed > 920 || (frames === 2 && elapsed > 350)) {
        const fps = ((frames - 1) * 1000) / Math.max(1, elapsed)
        const pixels = Math.min(w * h, maxPixels)
        if (fps < mode.floor && slow * 4 >= frames) {
          // A software renderer can take seconds per frame. Avoid paying
          // for several more UHD windows before it reaches a usable size.
          const factor = fps < 6 ? Math.max(0.05, fps / 24) : fps < 16 ? 0.47 : 0.77
          limit = Math.max(minPixels, Math.round(Math.min(pixels, limit) * factor))
        } else if (fps > mode.recover && limit < maxPixels) {
          // Clear compact mode when a small display reaches native size.
          const next = Math.round(limit * 1.25)
          limit = next >= pixels ? maxPixels : next
        }
        start = now
        frames = longest = slow = 0
      }
    }
    previous = now
    return limit
  }
  return { sample, interrupt }
}

export async function createRenderer(canvas, art, images, progress, studio, signal) {
  const { performance } = canvas.ownerDocument.defaultView
  const surface = canvas.ownerDocument.createElement('canvas')
  surface.id = 'world'
  surface.setAttribute('aria-hidden', 'true')
  const gl = surface.getContext('webgl2', { alpha: false, antialias: false, depth: false })
  if (!gl) return null
  let released = false
  function dispose() {
    if (trial) scene?.choose()
    released = true
    surface.remove()
    releaseContext(gl)
  }
  // A failed shader job can leave the image request in flight and vice
  // versa. Stop its sibling before allocating an atlas or resuming GL work.
  function checkWarmup() {
    signal.throwIfAborted()
    if (released) throw Error('WebGL warmup stopped')
  }
  const yieldFrame = () => studio.yieldFrame().then(checkWarmup)
  let scene, resize, trial
  try {
    resize = raceSurface(gl)
    const [programs, sheets] = await Promise.all([
      link(gl, [...materials, ...passes, driverProgram], yieldFrame).then(items => {
        progress(0)
        return items
      }),
      images.then(() => {
        checkWarmup()
        return prepareAtlas(gl, art, yieldFrame)
      })
    ])
    signal.throwIfAborted()
    scene = await renderer(gl, art, programs, progress, sheets, studio)
    signal.throwIfAborted()
    surface.addEventListener('webglcontextlost', () => {
      surface.hidden = true
    }, { signal })
    canvas.before(surface)
  } catch (error) {
    // A failed warmup never publishes the context to the session owner.
    dispose()
    throw error
  }
  const { drawView, install, preparePilots } = scene
  const budget = frameBudget()
  let limit, reduced
  return {
    get reduced() { return reduced },
    install,
    preparePilots,
    interrupt: budget.interrupt,
    frame(w, h, track, definition, enabled, preview) {
      if (surface.hidden || gl.isContextLost()) {
        surface.hidden = true
        return false
      }
      // Adapt fill rate while keeping the overlay at the native resolution.
      const now = performance.now()
      if (enabled || trial) scene.choose(enabled ? track : null, preview, now)
      trial = enabled
      limit = budget.sample(w, h, track, now, definition)
      return true
    },
    dispose,
    view(i, split, horizontal, ...args) {
      const cols = split && !horizontal ? 2 : 1, rows = horizontal ? 2 : 1
      if (!i) reduced = resize(canvas.width, canvas.height, limit, cols, rows)
      const width = surface.width / cols
      const height = surface.height / rows
      return drawView(...args, limit < 420000, [
        horizontal ? 0 : i * width,
        horizontal ? (1 - i) * height : 0,
        width,
        height,
      ])
    },
  }
}

function visibleTunnel(track, p, world) {
  return tunnelAt(track, p.d, world.ahead, Math.max(34, world.behind))
}

// Both renderers walk the same road cells. The Canvas path can omit
// decorative detail without changing the road, its hazards or the portals.
export function surroundings(draw, world, w, p, t, ground = 1, tunnel = visibleTunnel(w.track, p, world)) {
  const { track } = w
  const { start, end } = world
  // Flight gates and the actor pass need the very same projected axle.
  if (world.orbit && p.route === airLane) {
    const pilot = world.pilot = routed(world, track, p)
    pilot.point = axle(pilot.space, pilot.actor)
  }
  if (!draw.simple) vista(draw, world, w, p, ground)
  // The sky, traffic and distant skyline never enter either light pass.
  const castStart = draw.backdrop?.()
  if (!draw.simple) transitionWakes(draw, world, w, p, t)
  for (let z = start; z < end; z += 3) {
    if (!draw.distance(z - p.d)) continue
    const fork = junction(track, z)
    const gap = gapAt(track, z, rampLength)
    if (gap) ravine(draw, world, track, z, t, gap)
    else if (fork?.kind === airLane) skySection(draw, world, w, p, z, fork, t)
    else if (fork?.kind === water) diveSection(draw, world, w, p, z, fork, t)
    else if (fork?.kind === glacier) glacierSection(draw, world, w, p, z, fork, t)
    else if (fork) roadFork(draw, world, w, p, z, fork, t)
    else {
      roadway(draw, world, track, z, w.tick, draw.material)
      if (track.world === 'paint') paintWay(draw, world, w, z)
    }
  }
  // The software pass blends against the finished road immediately.
  tyreTraces(draw, world, w, p, t)
  if (track.world) worldArt(draw, world, w, p, t)
  else if (!draw.simple) landscape(draw, world, w, p, start, t)
  scenery(draw, world, w, p, start, t)
  if (!track.world) {
    waysideTraffic(draw, world, w, p, t)
    renderRuns(draw, world, w, p, start, t, landmarks(track, world.layout).route)
    if (!draw.simple || track.id === 0) festival(draw, world, w, p, t)
  }
  if (tunnel) tunnels(draw, world, w, p, start, t)
  if (!draw.simple) encounters(draw, world, w, p, t)
  drawPerils(draw, world, w, p, t)
  vaultMarks(draw, world, w, p)
  if (track.world) releaseWorld(draw)
  return castStart
}

const axle = (space, r, height = 0) => space.at(r.d, r.x * roadHalfWidth, hoverHeight(r) + height)

export function drawActors(draw, world, w, p, t, camera, viewport, horizon, bank) {
  const { track } = w
  const { id } = track
  const { lens } = world
  const actors = []
  const margin = Math.sqrt(1 + world.sideLimit ** 2)
  let focus, seat, scale
  // A broadside view can put a leader between the driver and the eye.
  // Reuse the routed axle for sorting, culling and obstruction testing.
  const queue = (item, driver) => {
    const { space, actor, point: projected } = (item === p && world.pilot) || routed(world, track, item)
    let point
    if (world.orbit || item === p || (item.type === 'box' && item.d < p.d)) {
      point = projected ?? (driver ? axle(space, actor) : space.at(actor.d, actor.x * roadHalfWidth))
      if (item === p) focus = point
      else {
        // Expand the side planes by a world-space radius. Wide split
        // views can see a wing tip well beyond the centre of its pilot.
        const reach = actor.deploy || actor.rescue ? 6 : driver ? 4 : item.type === 'party' ? 10 : 5
        if (point[2] < -reach || Math.abs(point[0]) > point[2] * world.sideLimit + margin * reach) return
      }
    }
    actors.push({ d: item.d, driver, object: driver ? null : item, space, actor, point, depth: world.orbit ? point[2] : item.d })
  }
  const exitAge = queueObjects(w, p, world, queue, camera.replay)
  if (w.ball && w.ball.d > (world.orbit ? world.start : p.d - 3) && w.ball.d < world.end)
    queue(w.ball)
  for (const r of w.players) {
    if (r.lob) {
      const shot = flight(w, r, (draw.renderer ?? draw).shot ??= {})
      if (shot && shot.d >= world.start && draw.distance(shot.d - p.d)) bottle(draw, world, shot)
    }
    const driver = visibleRacer(r, p, world.rear, w.tick, camera.replay, world)
    if (driver) queue(driver, driver)
  }
  const labels = []
  actors.sort((a, b) => b.depth - a.depth)
  for (const { d, driver, object, space, actor, point } of actors) {
    if (!draw.distance(d - p.d)) continue
    if (object) {
      let alpha = objectVisibility(object, p, world)
      if (point && focus && point[2] < focus[2]) alpha *= racerVisibility(focus, point)
      if (alpha <= .004) continue
      draw.fade(alpha)
      if (object.timed && exitAge !== undefined) {
        exitParticles(draw, space, actor, exitAge)
        if (object.departed) continue
      }
    }
    if (object?.type === 'party') ball(draw, world, object, t, w.tick, track)
    else if (object?.type === 'ring' || object?.type === 'portal') {
      gate(draw, world, object, t)
    } else if (object) bonus(draw, space, actor, t, object.type === 'box' && d === p.boxD)
    else {
      const self = !!camera.exhibit || driver === p || driver.id === camera.flyover?.seat
      let alpha = rescueVisibility(driver) * (driver.coastAlpha ?? 1) * contestOpacity(w, driver, t)
      if (!self && (world.orbit || d < p.d)) {
        scale ??= mutationScale(w, p)
        const other = mutationScale(w, actor)
        if (!focus || (world.coilRoad && !seat)) {
          const target = routed(world, track, p)
          focus ??= axle(target.space, target.actor)
          if (world.coilRoad) seat = axle(target.space, target.actor, cockpit * scale)
        }
        // A magnetic ceiling puts the helmet below the tyre contact.
        alpha *= seat ? racerVisibility(seat, axle(space, actor, cockpit * other), scale, other, 0)
          : racerVisibility(focus, point ?? axle(space, actor), scale, other)
      }
      if (alpha <= .004) continue
      draw.coverage(alpha, driver.rescue > reformTick)
      const height = draw.vehicle(draw, space, actor, self, t, draw.seams, id, w.players, track, w)
      if (!driver.rescue && draw.distance(d - p.d, 61)) {
        reactions(draw, space, actor, t, camera.flashes)
      }
      draw.coverage(1)
      const depth = point && focus ? point[2] - focus[2] : d - p.d
      const tag = !self && labelVisibility(driver, p, camera.range, camera.nameplates, depth)
      if (tag) {
        const [x, y, z] = space.at(d, actor.x * roadHalfWidth, height)
        if (z < 1) continue
        const k = lens / z
        labels.push({
          driver,
          alpha: tag * alpha,
          x: viewport / 2 + (x - bank * y) * k,
          y: horizon - (y + bank * x) * k,
          k,
        })
      }
    }
  }
  if (w.contest) drawContest(draw, world, w, p, t)
  return labels
}

const roadKey = Symbol('pavement')
// Keep the curb crest, rail shoulders and cap at surveyed coordinates.
// Internal bevels taper into the closest shoulder, never the buried foot.
const rails = [
  [8, 0], [8.19, .125], [8.74, .155], [9.58, .1],
  [guardRail, -1.85], [guardRail, .29], [9.24, .41], [9.24, .86],
  [9.22, .68], [9.22, .78], [9.35, .97], [9.69, .97],
]
const curbPaint = [0xff3451, 0xe4351a, 0x6bffff, 0x188ac9, 0xff5713, 0xff66a9]
// End the overlay on the upper shoulder, then end internal bevels at
// their shared anchors. No T junctions on either side of a level change.
const full = rails.map((_, i) => i)
const plain = full.map(i => i === 8 || i === 9 ? 7 : i)
const distant = plain.map(i => i === 1 ? 0 : i === 5 || i === 6 ? 7 : i)

// Resolve detail at the row, never the cell. Adjacent cells share the
// same geometry and lighting coordinates even when looking backwards.
export function roadRow({ at, layout, sea, distance, compact, coilRoad }, d, row = [], skipRails) {
  const section = layout.edge
  const level = bankLevel(layout, d)
  // Blend the paint into the broad panels before folding the small faces.
  const remaining = (compact ? 102 : 134) - distance(d)
  const phase = remaining / 18
  row.paint = smooth(phase - 1)
  row.post = smooth(phase * .5)
  const detail = row.detail = smooth(phase)
  const profile = row.profile = row.paint ? full : detail ? plain : distant
  const height = row.height ??= []
  if (coilRoad) coilRow(coilRoad, d, row)
  const edgeAt = coilRoad ? coilRoad.deck : at
  for (let i = 0; i < sides.length; i++) {
    const s = sides[i]
    const bank = row[i] ??= { rail: [] }
    bank.lane = edgeAt(d, s * laneMark, 0, bank.lane)
    const width = bank.width = layout.width(d, s)
    const crest = layout.height(d, s, width)
    bank.u = s * bankLip(width, section.taper, crest - level)
    bank.inner = at(d, vergeStart * s, layout.height(d, s, vergeStart), bank.inner)
    bank.outer = at(d, width * s, crest, bank.outer)
    bank.foot = shorelinePoint(at, sea, section, d, s * (width + section.taper), bank.foot)
    bank.shore = shorelinePoint(at, sea, section, d, s * outerShore, bank.shore)
  }
  for (let j = 0; j < (skipRails ? 1 : rails.length); j++) {
    if (profile[j] !== j) continue
    const k = plain[j] === j ? detail : row.paint
    const p = rails[j], q = k < 1 && distant[j] !== j && rails[distant[j]]
    const x = q ? mix(q[0], p[0], k) : p[0]
    const y = height[j] = q ? mix(q[1], p[1], k) : p[1]
    for (let i = 0; i < sides.length; i++) {
      const edge = row[i].rail
      edge[j] = edgeAt(d, sides[i] * x, y, edge[j])
    }
  }
  return row
}

function roadway({ quad, corners }, world, track, z, tick, material) {
  const { at, layout } = world
  const { id, length } = track
  const end = z + 3
  const night = id === 2
  const canyon = id === 1 || id === 4
  const section = layout.edge
  const { tint, verge, taper } = section
  // Posts can begin just before the front row. The deck and rails fit
  // within ten metres, but the shores can still cross the lens.
  const margin = world.orbit ? stripMargin(world, z - 1, end) : 0
  if (margin > outerShore && margin > taper + Math.max(
    layout.width(z, -1), layout.width(z, 1), layout.width(end, -1), layout.width(end, 1))) return
  const skipRails = margin > (world.coilRoad ? 18 : 10)
  const { first, last } = projectedStrip(world, roadKey, roadRow, z, end, skipRails)
  const bevel = !skipRails && (first.detail || last.detail)
  const paint = Math.min(first.paint, last.paint)
  const finish = mod(z, length) < 3
  const alternate = mod(z, 6) < 3
  const palette = daylight[track.circuit ?? id]
  const accent = palette.trim
  const custom = track.world
  // Supply the edge of the physics zone to the road material itself.
  // One surface gives both dry and wet portions the exact same depth.
  const zone = zoneAt(track, z)
  const edge = (d) =>
    zone ? [shoreline(track, zone, d, tick) * roadHalfWidth, zone.side, 1] : bottom
  const near = edge(z),
    far = edge(end)
  const coil = first.charge && last.charge
  if (coil) coilStrip(quad, first, last, z, end, white, material(track, z), near, far, flux(coil))
  else {
    // A single diagonal across the entire banked deck pulls the dashed
    // lines off their paths between rows. Give each stripe its own edge.
    const m = material(track, z)
    quad(first[0].rail[0], first[0].lane, last[0].lane, last[0].rail[0],
      white, m, [-8, z, -laneMark, end], 1, near, near, far, far)
    quad(first[0].lane, first[1].lane, last[1].lane, last[0].lane,
      white, m, [-laneMark, z, laneMark, end], 1, near, near, far, far)
    quad(first[1].lane, first[1].rail[0], last[1].rail[0], last[1].lane,
      white, m, [laneMark, z, 8, end], 1, near, near, far, far)
  }
  if (finish && !skipRails) {
    for (let i = 0; i < 16; i++)
      for (let row = 0; row < 2; row++) {
        const d = z + row,
          x = i - 8
        quad(
          at(d, x, 0.04, corners[0]),
          at(d, x + 1, 0.04, corners[1]),
          at(d + 1, x + 1, 0.04, corners[2]),
          at(d + 1, x, 0.04, corners[3]),
          (i + row) % 2 ? 0x0d1231 : white
        )
      }
  }
  const trim = alternate ? accent || curbPaint[id]
    : night ? 0x6bffff : id === 4 ? 0x412950 : 0xfff8f7
  const beam = custom ? palette.road : night ? 0x292254 : canyon ? 0x9e492b : 0x2a82c3
  const lip = bevel && colorMix(trim, custom ? accent : night ? 0x19d9ff : alternate ? 0xd32441 : 0xbabeda, paint)
  const skirt = colorMix(trim, custom ? palette.verge : night ? 0x423581 : canyon ? 0xda773d : 0x24a6d0, paint)
  const base = bevel && colorMix(beam, custom ? palette.road : night ? 0x201b56 : canyon ? 0x773b26 : 0x226a97, paint)
  const sill = bevel && colorMix(beam, custom ? palette.verge : night ? 0x6975c9 : canyon ? 0xffc881 : 0xf1fdff, paint)
  const stripe = bevel && colorMix(beam, custom ? accent : night ? 0x32feff : canyon ? 0xf9a747 : 0x87edff, paint)
  const crown = colorMix(beam, custom ? palette.grade : night ? 0x97baff : canyon ? 0xfac885 : 0xf4feff, paint)
  const uv = [0, z, 0, end, 0, 0]
  for (let i = 0; i < sides.length; i++) {
    const s = sides[i]
    const front = first[i], rear = last[i]
    const band = (a, b, col) => {
      const left = first.profile[a], right = first.profile[b]
      const nextLeft = last.profile[a], nextRight = last.profile[b]
      uv[0] = first.height[left]
      uv[2] = first.height[right]
      uv[4] = last.height[nextLeft]
      uv[5] = last.height[nextRight]
      quad(front.rail[left], front.rail[right], rear.rail[nextRight], rear.rail[nextLeft], col, -11, uv)
    }
    const width = front.width, next = rear.width
    if (coil) quad(at(z, 0, -.36), front.inner, rear.inner, at(end, 0, -.36),
      tint, verge, [0, z, s * vergeStart, end])
    quad(front.inner, front.outer, rear.outer, rear.inner, tint, verge,
      [s * vergeStart, z, front.u, end, s * vergeStart, rear.u])
    const left = width + taper,
      right = next + taper
    quad(
      front.outer,
      front.foot,
      rear.foot,
      rear.outer,
      id === 0 ? tint : section.beachTint,
      section.beach,
      [front.u, z, s * left, end, rear.u, s * right],
      1, bottom, rightBottom, rightBottom, bottom
    )
    quad(
      front.foot,
      front.shore,
      rear.shore,
      rear.foot,
      white,
      section.floor,
      [s * left, z, s * outerShore, end, s * right]
    )
    if (id === 1 && (track.circuit ?? id) === id) desertRails(quad, at, s, z, section.shelf, corners)
    if (night && !custom) {
      quad(
        at(z, s * width, -0.18, corners[0]),
        at(z, s * width, -0.34, corners[1]),
        at(end, s * next, -0.34, corners[2]),
        at(end, s * next, -0.18, corners[3]),
        0x9b84ff
      )
    }
    if (skipRails) continue
    // Rounded curbs and beveled guardrails, lit on the top and inside edge.
    if (bevel) band(0, 1, lip)
    band(bevel ? 1 : 0, 2, trim)
    band(2, 3, skirt)
    if (bevel) {
      band(4, 5, base)
      band(5, 6, sill)
    }
    band(bevel ? 6 : 4, 7, beam)
    if (first.paint || last.paint) band(8, 9, stripe)
    band(7, 10, crown)
    band(10, 11, night ? 0xbf8aff : canyon ? 0xffebc0 : white)
    if (!coil && first.post && mod(z, 6) === 0) {
      // Fold the post and reflector into the beam before retiring them.
      const k = first.post
      let corner = 0
      const peg = (x, y, d = 0) => at(z + d * k, s * mix(guardRail, x, k),
        Math.min(y, .97 + .09 * k), corners[corner++ & 3])
      quad(
        peg(9, 0.1),
        peg(9.77, 0.1),
        peg(9.77, 1.06),
        peg(9.08, 1.06),
        night ? 0x502d83 : canyon ? 0x773531 : 0x40719e
      )
      quad(
        peg(9.08, 1.06),
        peg(9.77, 1.06),
        peg(9.77, 1.06, 0.46),
        peg(9.08, 1.06, 0.46),
        night ? 0xb697ff : 0xffeedc
      )
      quad(
        peg(9.08, 1.06),
        peg(9, 0.1),
        peg(9, 0.1, 0.46),
        peg(9.08, 1.06, 0.46),
        night ? 0x232751 : canyon ? 0x9c613d : 0x879bb5,
        -11,
        [1.06, z, 0.1, z + 0.46]
      )
      quad(
        peg(8.985, 0.24, 0.04),
        peg(8.985, 0.24, 0.42),
        peg(9.045, 0.87, 0.42),
        peg(9.045, 0.87, 0.04),
        night ? 0x84faff : 0x435978,
        -11,
        [0.24, z, 0.87, z + 0.38]
      )
      quad(
        peg(9.063, 0.42, -0.018),
        peg(9.53, 0.42, -0.018),
        peg(9.53, 0.97, -0.018),
        peg(9.063, 0.97, -0.018),
        0x22243c
      )
      quad(
        peg(guardRail, 0.48, -0.028),
        peg(9.47, 0.48, -0.028),
        peg(9.47, 0.92, -0.028),
        peg(guardRail, 0.92, -0.028),
        night ? 0xff87fb : 0xffbf45
      )
    }
  }
}

function scenery(draw, world, w, p, start, t) {
  const { quad, billboard, atlas, distance, vectors } = draw
  const { track } = w
  const stage = track.world && worldModel(draw, world, w, p, t)
  const { at, frame, sideLimit, layout, end, orbit } = world
  const { id, length } = track
  const night = id === 2
  const canyon = id === 1 || id === 4
  const trim = daylight[track.circuit ?? id].trim
  const accent = trim || (night ? 0x63fbff : canyon ? 0xffc143 : 0xff3d50)
  const support = night ? 0x392563 : canyon ? 0x864835 : 0xe5ebff
  const visible = []
  if (!track.world) visibleSites(landmarks(track, layout), length, start, end, (site, z) => visible.push({ site, z }))
  for (let i = visible.length - 1; i >= 0; i--) {
    const { site, z } = visible[i]
    if (reserved(track,z,site.radius+2)) continue
    const { side, index, height: h, flip, kind } = site
    const plant = kind === 'garden'
    if (!distance(z - p.d, plant && h < 6 ? 192 : sight)) continue
    const x = side * site.x
    const y = layout.height(z, side, site.x)
    const feet = at(z, x, y)
    if (feet[2] < -1 || Math.abs(feet[0]) > feet[2] * sideLimit + h * 1.4) continue
    const shade = (u, v, r, depth, alpha) =>
      bankShade(quad, world, z + v, x + u, r, depth, night ? 0x08041e : 0x172036, alpha)
    const r = site.radius
    const shadeStrength = visibility(z - p.d, 149, world)
    if (shadeStrength) {
      shade(0, 0, r * 1.1, r * 0.67, 0.51 * shadeStrength)
      shade(-side * r * 0.27, -r * 0.48, r * .96, r * 1.26, 0.18 * shadeStrength)
    }
    const cell = id * 2 + (index % 2)
    const sprite =
      id >= 3
        ? atlas.wilds[(id - 3) * 3 + index]
        : plant
          ? atlas.foliage[id * 3 + index]
          : index < 2
            ? atlas.props[cell]
            : atlas.places[cell]
    const pivot =
      id >= 3 ? 0.403 : plant ? (id === 2 ? 0.249 : 0.273) : id === 0 && index === 0 ? 0.397 : 0.382
    const living = id < 3
      ? (plant && index !== (night ? 2 : 1)) || (!id && !index)
      : (id === 3 && !index) || (id === 5 && index === 1)
    const sway = living ? 0.014 * Math.sin(0.037 * t + z) : 0
    const width = h * (flip ? -1 : 1)
    rooted(quad, at, layout, z, x, width, h, sprite, pivot, sway, 0, world)
    if (night && !plant)
      billboard(
        at(z - 0.21, x, y + h * 0.23),
        h * 1.04,
        h * 0.74,
        square,
        index % 2 ? 0xae3fff : 0x1cd3ed,
        0.22,
        -9
      )
  }
  for (let z = end; z >= start; z -= 3) {
    const section = mod(z, length)
    const rand = mod((z / 3) * 163 + w.seed, 73)
    const sector = section % gateSpacing
    const f = frame(z)
    if (f.z < (orbit ? -17 : 2) || !distance(z - p.d) || reserved(track,z,4)) continue
    // The stands are the widest fixtures. Include the waving flags,
    // spectators and glows beyond their roof and the projecting signal.
    if (orbit && stripMargin(world, z - 2, z + 2) > 20) continue
    if (track.world && occupiedStage(track, z)) continue
    const gate = gateAt(track, z)
    if (gate) gantry(quad, at, w, z, t, f.z, world.compact, vectors)
    if (z % 33 === 0 && sector > 51 && sector < gateSpacing - 18 && Math.abs(curve(track, z)) > 0.51) {
      const dir = Math.sign(curve(track, z))
      beacon({ quad, billboard }, at, z, -dir)
    }
    if (stage) {
      worldGrid(stage, z, section, sector, gate, rand)
      continue
    }
    const stand = sector >= 6 && sector < standLength && z % 9 === 0
      ? terrace(quad, vectors, at, layout, w, z, t, rand, world)
      : 0
    // Raise flags over the spectators from their outer roof supports.
    if (!gate && (stand || (z % 18 === 0 && (night || sector < 54 || sector > gateSpacing - 35))))
      for (const s of sides) {
        if (stand && stand !== s) continue
        const k = (stand ? standPost.x : 10.02) * s
        const d = stand ? z + standPost.z : z
        const rise = layout.height(d, s, Math.abs(k))
        const floor = rise + (stand ? 3.9 : -.27)
        const h = rise + (night ? 6.9 : stand ? 6.27 : 4.5)
        spar(quad, vectors, at(d, k, floor), at(d, k, h), at(d, k + s, floor), .118, support)
        if (night) {
          spar(quad, vectors, at(d, k, h - .12), at(d, k - 2.35 * s, h - .52), at(d, k, h), .16, accent)
          billboard(at(d, k - s, h - .39), 5, 2.65, square, trim || 0x45e6ff, 0.64, -9)
        } else {
          const flag = (i, knot) =>
            at(
              d + i * .06 * Math.sin(.088 * t + i + z),
              k + s * (.04 + i * .43),
              h - knot - .08 - .13 * i + i * .035 * Math.cos(t * .076 + i + z)
            )
          for (let i = 0; i < 4; i++)
            for (let j = 0; j < 2; j++) {
              const y = j * 0.55
              quad(
                flag(i, y),
                flag(i + 1, y),
                flag(i + 1, y + 0.55),
                flag(i, y + 0.55),
                (i + j) % 2 ? white : accent
              )
            }
        }
      }
  }
}

// The prize rolls on a transverse axis and squashes briefly at each bounce.
// Its markings travel with the mesh, including after a side-wall rebound.
function ball({ quad, billboard }, { at, compact }, b, t, tick, track) {
  const x = b.x * roadHalfWidth,
    z = b.d
  if (b.burst) {
    const f = (tick - b.burst) / 48
    for (let j = 0; j < 38; j++) {
      const u = j * 2.4 + b.spin
      const y = 2 + Math.sin(u) * f * 5 + f * (1 - f) * 8
      if (y < 0.1) continue
      const color = [0xffc716, 0xff387f, 0x54ffff, white][j % 4]
      billboard(
        at(z + f * 4 * Math.sin(j), x + f * 7 * Math.cos(u), y),
        0.27,
        0.44,
        square,
        color,
        1 - f * f,
        -4,
        u + t * 0.092
      )
    }
    return
  }
  const squeeze = Math.max(0, 0.14 - b.y * 0.43)
  const radius = prizeRadius(b)
  const h = radius * (1 - squeeze),
    r = radius * (1 + squeeze * 0.57)
  const center = at(z, x, h + b.y)
  const ground = (u, v) => at(z + v, x + u, 0.05)
  quad(
    ground(-2, -2),
    ground(2, -2),
    ground(2, 2),
    ground(-2, 2),
    0x10112a,
    -4,
    square,
    0.6 / (1 + 0.25 * b.y)
  )
  const spin = b.spin
  const c = Math.cos(spin),
    s = Math.sin(spin)
  const steps = compact ? 12 : 20
  const theme = track.world && daylight[track.circuit]
  const color = theme ? theme.trim : [0xff285b, 0xffab20, 0xbc33ff, 0x3685fe, 0xff4c1d, 0x12f2b8][track.id]
  let prev
  for (let v = 0; v <= steps / 2; v++) {
    const latitude = ((v * 2) / steps - 0.5) * Math.PI
    const k = Math.cos(latitude)
    const row = []
    for (let j = 0; j <= steps; j++) {
      const a = (j * tau) / steps
      const nx = k * Math.sin(a),
        ny = Math.sin(latitude),
        nz = k * Math.cos(a)
      const y = ny * c - nz * s,
        w = nz * c + ny * s
      row.push([
        [center[0] + nx * r, center[1] + y * h, center[2] + w * r],
        [nx, y, w],
      ])
      if (j && v) {
        const [A, N] = prev[j - 1],
          [B, M] = prev[j],
          [C, L] = row[j],
          [D, K] = row[j - 1]
        quad(
          A,
          B,
          C,
          D,
          theme && (v === 1 || v === steps / 2 || v === steps / 4) ? theme.sun :
            theme && (j + v) % 5 === 0 ? theme.road : color,
          theme ? -5 : -14,
          [(j - 1) / steps, ((v - 1) * 2) / steps, j / steps, (v * 2) / steps],
          1,
          N,
          M,
          L,
          K
        )
      }
    }
    prev = row
  }
  if (b.hits) billboard([center[0], center[1], center[2] - 0.1], 6, 6, square, 0xffff99, 0.6, -9)
}
