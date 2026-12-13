import { definitions, visualDefaults } from './visual-options.js'
import { surfaceBuffer, fallScale, ink, rgb, stride, surfaceStream } from './stream.js'
import { chaseFrame, raceHorizon, trailing, projector } from './camera.js'
import { chaseMotion, routed, stabilizeChase } from './channels.js'
import { daylight, vista } from './vista.js'
import { bottle, flight } from './toss.js'
import { roadFork } from './divide.js'
import { skySection, skyView } from './stratosphere.js'
import { glacierBoard, glacierSection, glacierSky } from './blizzard.js'
import { transitionWakes } from './wakes.js'
import { diveSection, diveState } from './submerge.js'
import { drawPerils } from './hazard-art.js'
import {reserved, tunnelAt,lightAt} from './exposure.js'
import {tunnels} from './tunnels.js'
import { swayRoll } from './fizz.js'
import { pearlScale } from './bonus.js'
import {prizeRadius} from './challenges.js'
import {ravine} from './ravine.js'
import {encounters} from './encounters.js'
import {gapAt,rampLength} from './gaps.js'
import {glacier, junction, reformTick, sky as airLane, water} from './branches.js'
import { mix, smooth, sides, tau } from './math.js'
import { atmosphereField, weatherScene, flash } from './atmosphere.js'
import { frontAt, amount, weatherTypes, sunlight, rain, frost } from './weather.js'
import { festival, reactions, gate } from './festival.js'
import { landmarks } from './wildways.js'
import { landscape, rooted, footprint, terrace } from './landscape.js'
import { renderRuns } from './monuments.js'
import {
  environment, guardRail, archFloor, gateAt, gateSpacing, standLength, outerShore,
  shorelinePoint, projectedStrip,
  visibleSites,
  visibleObjects,
  visibility,
  sight,
  racerVisibility,
  visibleRacer,
  labelVisibility,
  objectVisibility,
} from './environment.js'
import { pipeline, passes, shadowEdge } from './lighting.js'
import { family, materials, translucentFamily, panoramaOverlap } from './shaders.js'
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
import { link, matchesBuffer, releaseContext, resizeCanvas } from './programs.js'
import {joints,bodyFrame,seatFrame,studioFrame} from './joints.js'
import {driverProgram,players} from './driver3d.js'
import { rescueVisibility } from './vehicle.js'

const lights = daylight.map(({haze, sun, grade, trim, road}) => ({
  haze: rgb(haze), sun: rgb(sun), grade: rgb(grade),
  trimLight: trim && rgb(trim), roadTone: road && rgb(road),
}))

export const atlasLayout = {
  size: 2048, roadsideX: 1080, iconRow: 1290,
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
export function cells(img, x, y, n) {
  const s = img.width / 3
  return Array.from({ length: n }, (_, i) =>
    sheet(x + (i % 3) * s + 4, y + Math.floor(i / 3) * s + 4, s - 8, s - 8)
  )
}
export function pack({ document, grid, arches, life, garden, pickup, hint, flag }) {
  const map = document.createElement('canvas')
  map.width = map.height = size
  const c = map.getContext('2d', { willReadFrequently: true })
  c.drawImage(grid, 0, 0)
  c.drawImage(life, 0, 960)
  c.drawImage(arches, 0, 1660)
  const icons = {}
  const kinds = ['box', 'star', 'cone', 'moving', 'rock', 'gum', 'geyser', null, 'hint']
  kinds.forEach((type, i) => {
    if (!type) return
    const x = roadsideX + (i % 4) * 236,
      y = iconRow + Math.floor(i / 4) * 250
    icons[type] = sheet(x, y, 232, 242)
    c.save()
    c.beginPath()
    c.rect(x, y, 232, 242)
    c.clip()
    if (type === 'hint') hint(c, { x: x + 737.7, y: y + 225, s: 58.1 }, 1)
    // Keep the entire two-tone pearl rim inside its atlas tile.
    else pickup(c, { type, x: 0 }, { x: x + 116, y: y + (type === 'box' ? 225 : 213), s: 89 }, 0, true)
    c.restore()
  })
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
  const gate = [0, 126, 245].map((y, i) => sheet(2, 1660 + y + 1, 1040, [120, 114, 101][i]))
  return {
    map,
    pennant: sheet(1542, 1802, 196, 220),
    wilds: Array.from({ length: 9 }, (_, i) => {
      const x = 1 + (i % 3) / 3,
        y = Math.floor(i / 3) / 3
      return [x + 0.004, y + 0.005, x + 0.329, y + 0.325]
    }),
    gate,
    icons,
    foliage,
    life: cells(life, 0, 960, 9),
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
  atlas[name] = cells(art[name], roadsideX, y, 6)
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
  if (far < .27) return 0
  const side = world.sideLimit * far + 6
  if (Math.min(a[0], b[0], c[0], d[0]) > side || Math.max(a[0], b[0], c[0], d[0]) < -side) return 0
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
  return 1 - smooth((gap - .86) / .87) * Math.min(1, 3 * Math.abs(world.sin))
}

const skyTravel = .066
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
  out.offset = skyTravel * (4 / tau) * Math.atan(turn * (tau / (4 * 175)))
  out.edge = half + Math.max(48, roll * Math.max(horizon, 720 - horizon) + 1)
  out.span = Math.max(1460, out.edge / (.5 - panoramaOverlap - skyTravel))
  return out
}

// Keep the sun on its bearing as the view pans. Mask the whole flare
// before the post-processing pass can sample outside the current seat.
export function sunView(world, width, crop, id, pitch, tilt, glare) {
  const x = .5 + .309 * Math.sin(id * 52 / 91)
    - (crop.offset * crop.span + world.sin * world.lens) / width
  const y = .868 - pitch * .37 + tilt / 720
  const edge = .5 - Math.max(Math.abs(x - .5), Math.abs(y - .5))
  return [x, y, glare ? glare * smooth(world.cos) * smooth(edge * 9) : 0]
}

// Pan the distant painting with the lens. Overlap adjacent edges
// instead of reflecting the sun and landmarks at each image boundary.
// Keep each panel's UVs continuous so filtering never sees the wrap.
export function panoramaPanels({ edge: extra, span, offset }, yaw, emit) {
  const center = .5 + offset
  if (!yaw) return emit(-extra, extra, center - extra / span, center + extra / span, false)
  const period = 1 - panoramaOverlap
  const origin = center + 3 * period * yaw / tau
  const left = origin - extra / span, right = origin + extra / span
  for (let i = Math.floor((left - panoramaOverlap) / period); i * period < right; i++) {
    const start = i * period
    const a = Math.max(left, start), b = Math.min(right, start + 1)
    if (b > a) emit((a - origin) * span, (b - origin) * span, a - start, b - start, a < start + panoramaOverlap)
  }
}

// Stream the camera-relative mesh once per viewport. Indexed quads share
// four corners, including vertex normals on curved body panels.
async function renderer(gl, art, programs, progress, { atlas, map }, { cast, raceShell, yieldFrame }) {
  const drawPilots = players(gl, programs.pop(), cast, raceShell)
  const surface=programs.splice(0,materials.length)
  const palettes = []
  for(const loc of surface) {
    loc.use()
    for(const [unit,name] of [[0,'atlas'],[1,'skies'],[2,'surfaces'],[3,'shade'],[4,'bounce'],[9,'grid2'],[10,'wilds'],[11,'vistas'],[12,'weatherField'],[13,'tempest']]) {
      gl.uniform1i(loc(name),unit)
    }
    // A new route, storm or tunnel must not query the driver mid-frame.
    for(const key of ['circuit','course','trimLight','roadTone','skyTone','scatter','flora',
      'clock','dive','skyOffset','haze','sun','reflection',
      'lightDir','lens','front','band','mistColor','passage','beam','trackForward']) loc(key)
  }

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
  const capacity = 32768
  const { data, point } = surfaceStream(capacity * 4)
  // Keep shader masks contiguous so batching never has to read each
  // material back out of the vertex stream.
  const masks = new Uint8Array(capacity)
  const { elements, upload } = surfaceBuffer(gl, data)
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
    translucent = data.length
  function distance(gap, limit) {
    opacity = visibility(gap, limit, draw.bounds)
    return opacity > 0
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
    // A negative tint alpha requests screen-door coverage for the entire
    // opaque mesh, including its cast shadow. Internal panels stay hidden.
    if (coverage < 1) alpha = alpha === 1 && !soft && coverage !== fallScale ? -coverage : alpha * coverage
    // Reserve the full face once. Local offsets avoid mutating the
    // shared stream cursor for every scalar of every vertex.
    const base = soft ? (translucent -= 4 * stride) : n
    if (!soft) n += 4 * stride
    masks[base / (stride * 4)] = mask
    const stamp = ink(m, color)
    point(base, a, stamp, uv[0], uv[1], alpha, na)
    point(base + stride, b, stamp, uv[2], uv[1], alpha, nb)
    point(base + 2 * stride, c, stamp, uv.length > 5 ? uv[5] : uv[2], uv[3], alpha, nc)
    point(base + 3 * stride, d, stamp, uv.length > 4 ? uv[4] : uv[0], uv[3], alpha, nd)
  }
  function sceneryQuad(a, b, c, d, color, m, uv, alpha, na, nb, nc, nd) {
    const k = sceneCoverage(draw.bounds, a, b, c, d, m)
    if (k <= .004) return
    coverage = k
    quad(a, b, c, d, color, m, uv, alpha, na, nb, nc, nd)
    coverage = 1
  }
  const corners = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]
  function billboard(pos, width, height, uv, color = white, alpha = 1, m = -2, angle = 0) {
    if(m===-9 && (!uv || uv===square)){
      const radius=1-Math.sqrt(.0079/alpha)
      if(radius<=0)return
      width*=radius
      height*=radius
      const r=(1-radius)*.5
      uv=[r,r,1-r,1-r]
    }
    const [x, y, z] = pos
    const s = Math.sin(angle),
      c = Math.cos(angle)
    const pt = (i, u, v) => {
      const a = corners[i]
      a[0] = x + u * c - v * s
      a[1] = y + u * s + v * c
      a[2] = z
      return a
    }
    const w = width * 0.5,
      h = height * 0.5
    draw.quad(
      pt(0, -w, h),
      pt(1, w, h),
      pt(2, w, -h),
      pt(3, -w, -h),
      color,
      m,
      uv,
      alpha,
      up,
      rightTop,
      rightBottom,
      bottom
    )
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
  const draw = {
    quad, billboard, atlas, distance, driver, vehicle: art.vehicle, material: art.material, seams: art.seams, corners, vectors: [],
    backdrop() { return (6 * n) / (stride * 4) },
    coverage(alpha, falling) { coverage = falling ? alpha * fallScale : alpha },
    fade(alpha) { opacity *= alpha },
  }
  const history = new WeakMap()
  const crop = {}
  function drawView(w, p, viewport, camera, compact, rect) {
    const { id, circuit: course = id } = w.track
    const t = w.tick
    const { turn, pitch } = camera
    const speed = chaseMotion(p, camera.flyover || camera.replay || camera.exhibit ? null : history, w.tick)
    const view = stabilizeChase(speed, camera.chase?.movement)
    const { zoom } = view
    const focal = camera.exhibit?.lens ?? clamp(viewport * 0.73, 330, 634) * (camera.replay?.zoom ?? 1 - zoom)
    const route = junction(w.track, p.d)
    const cold = glacierSky(w.track, route, p.d)
    const ascent = skyView(route, p.d)
    const rise=(camera.flyover || camera.replay) ? 0 : ascent
    const skyline = camera.exhibit?.horizon ?? camera.replay?.horizon ?? camera.flyover?.horizon ?? raceHorizon(camera, rise)
    const rig = chaseFrame(camera.chase, viewport, focal, trailing(focal, view.pace), skyline, 294 + 30 * view.pace, camera)
    const lens = rig?.lens ?? focal
    const horizon = rig?.horizon ?? skyline
    const world=projector(w,p,camera,lens,viewport,rise,view,rig)
    const bank = world.bend * view.roll * world.cos + swayRoll * (camera.sway ?? 0)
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
    skyFrame(viewport, horizon, bank, ascent, turn, crop)
    const glare=(1-.48*ascent-.83*cold[0])*(1-wet[0])*sunlight(w.track,p.d,front)
    const sunPosition = sunView(world, viewport, crop, id, pitch, skyline - horizon,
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
    const palette = lights[course]
    const { haze, grade } = palette
    const { offset } = crop
    const light = [(course===6 || course===9 || course===11 ? -.57 : .72) - offset * 2,
      course===6 ? .44 : id === 1 ? .5 : .71, id === 2 ? -.36 : .38 + offset]
    if (world.orbit) {
      // Rotate the sunlight with the road, including the direction used
      // by both shadow passes.
      const { sin, cos } = world
      const x = light[0], z = light[2]
      light[0] = x * cos - z * sin
      light[2] = x * sin + z * cos
    }
    const projection = [(2 * lens) / viewport, (2 * lens) / 720, 1 - horizon / 360, bank]
    n = 0
    translucent = data.length
    opacity = 1
    world.compact = compact
    world.power = w.power
    world.sideLimit = (viewport * 0.54) / lens
    world.layout = environment(w.track, w.seed)
    const sky = (x, y) => [(x * 494) / lens, ((horizon - y) * 494) / lens, 494]
    const { top, bottom, v0, v1 } = crop
    panoramaPanels(crop, world.yaw, (left, right, u, v, blend) => {
      quad(sky(left, top), sky(right, top), sky(right, bottom), sky(left, bottom), blend ? 0 : white, -3,
        [u, v0, v, v1], 1, cold)
    })
    art.traffic(id, viewport, horizon, turn, t, w.seed % 1573, (i, x, y, s, flip = false, angle = 0) => {
      if (i === 1 || i === 2 || i === 3) return
      const pos = sky(x - viewport / 2, y)
      const height = (s * pos[2]) / lens
      // Sky traffic sits in front of the backdrop, outside the track fog.
      billboard(pos, height * (flip ? -1 : 1), height, atlas.life[i], white, clearSky, -13, angle)
    }, world.yaw)
    draw.bounds = world.orbit ? world : undefined
    draw.quad = world.orbit ? sceneryQuad : quad
    const castStart = surroundings(draw, world, w, p, t, ground, tunnel)
    draw.quad = quad
    if(front && sheltered>.024)weatherScene(draw,world,w,p,t,front,lightning)
    active.length=0
    const labels = drawActors(draw, world, w, p, t, camera, viewport, horizon, bank)
    if (n > translucent) throw Error('Scene vertex capacity exceeded')
    const count = (6 * n) / (stride * 4)
    const tail = data.length - translucent
    data.copyWithin(n, translucent)
    masks.copyWithin(count / 6, translucent / (stride * 4))
    upload(n + tail)
    const racers=pass=>drawPilots(active,pass,projection,light,world.plane,eyes.shade,wet[0],local,haze,grade)

    let configured=0
    function drawBatch(start,end,reflections) {
      // Merge neighbouring quads while one program can handle the entire
      // span. Scan in draw order, including the reversed alpha tail.
      let mask=-1,begin=start,face=start/6
      for(let i=start;i<=end;i+=6){
        const next=i===end?0:masks[face++]
        if (mask&next){mask&=next;continue}
        if(!next&&i!==end)throw Error('Unknown material')
        if (begin===i)break
        // All sprites in the reversed tail share the same depth-write state.
        const slot=begin>=count && mask&translucentFamily ? translucentFamily : mask&-mask
        const loc=surface[31-Math.clz32(slot)]
        loc.use()
        if(!(configured&slot)){
          configured|=slot
          // Uniforms survive a split view and a program switch. Only
          // change the lighting when this program sees a different route.
          if (palettes[slot] !== palette) {
            palettes[slot] = palette
            gl.uniform1i(loc('circuit'),id)
            gl.uniform1i(loc('course'),course)
            gl.uniform3fv(loc('haze'),haze)
            gl.uniform3fv(loc('sun'),palette.sun)
            if (palette.trimLight) {
              const { skyTone, scatter, flora } = daylight[course]
              gl.uniform3fv(loc('trimLight'),palette.trimLight)
              gl.uniform3fv(loc('roadTone'),palette.roadTone)
              gl.uniform3fv(loc('skyTone'),skyTone)
              gl.uniform3fv(loc('scatter'),scatter)
              gl.uniform3fv(loc('flora'),flora)
            }
          }
          gl.uniform1f(loc('clock'),t)
          gl.uniform4fv(loc('dive'),wet)
          gl.uniform1f(loc('skyOffset'), offset + .19 * world.sin)
          gl.uniform1i(loc('reflection'),reflections)
          gl.uniform3fv(loc('lightDir'),light)
          gl.uniform4fv(loc('lens'),projection)
          if(front) {
            gl.uniform4fv(loc('front'),[front.type*front.side,local,beyond,lightning*beyond])
            gl.uniform4fv(loc('band'),[front.start,front.end,front.power,front.phase])
            gl.uniform3fv(loc('mistColor'),rgb(weatherTypes[front.type].haze))
          }else gl.uniform4fv(loc('front'),[0,0,0,0])
          if (tunnel || ascent) gl.uniform3f(loc('trackForward'), -world.sin, world.cos, world.radius * world.sin)
          if(tunnel){
            gl.uniform4fv(loc('passage'),[tunnel.start,tunnel.end,p.d-world.rear,1])
            gl.uniform4fv(loc('beam'),[p.x*roadHalfWidth,p.steer||0,world.rear,eyes.shade])
          }else gl.uniform4fv(loc('passage'),[0,0,0,0])
        }
        elements(begin, i)
        mask=next
        begin=i
      }
    }
    paint({
      drawBatch, racers, reflects, castStart,
      count,
      total: count + (6 * tail) / (stride * 4),
      rect,
      compact,
      id: course,
      speed: Math.min(1, speed.zoom * 8.5)*(camera.replay?.shutter??1)*camera.speedEffects,
      lens: projection,
      light,
      plane: world.plane,
      sunPosition,
      weather:[front?.type??0,local,t,viewport/720],
      exposure:[eyes.shade,eyes.exit * smooth(world.cos),camera.visor ? wet[0] : 0],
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
  upload(n)
  const neutral=[1,1,1]
  const pilot=[{skin:0,detail:0,bones:joints(studioFrame(0),{skin:0},0,{}),alpha:1}]
  const racers=pass=>drawPilots(pilot,pass,lens,light,plane,0,0,0,neutral,neutral)
  // This driver work can also delay the browser compositor. Give it a
  // separate fence per program so the menu can update in between.
  const stages=surface
  for (const [i,loc] of stages.entries()) {
    const warmDrivers=i===stages.length-1
    if (warmDrivers) await cast.prepareModels()
    const alpha=(1<<i)===translucentFamily
    const drawBatch=start=>{
      if(Boolean(start)!==alpha)return
      loc.use()
      gl.uniform4fv(loc('lens'),lens)
      gl.uniform3fv(loc('lightDir'),light)
      elements(0, count)
    }
    paint({count,total:count*2,rect,compact:false,reflects:true,id:0,speed:0,lens,light,plane,
        sunPosition:[0,0,0],weather:[0,0,0,1],exposure:[0,0],drawBatch,
        racers:warmDrivers?racers:null})
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if (!fence) throw Error('WebGL fence unavailable')
    gl.flush()
    try {
      let status
      do {
        await yieldFrame()
        status=gl.clientWaitSync(fence,0,0)
      } while(status===gl.TIMEOUT_EXPIRED)
      if(status===gl.WAIT_FAILED)throw Error('Lost graphics context during scene preparation')
    }finally{gl.deleteSync(fence)}
    progress((i+1)/stages.length)
  }
  return {drawView,install,preparePilots:drawPilots.prepare}
}

// The HUD and both eyes of a split race share one physical pixel grid.
// At Windows display scaling of 150%, 2560 × 1440 CSS pixels are UHD.
const maxPixels = 3840 * 2160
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
  let width, height, budget, cols, rows
  function fit(w, h, limit, a, b) {
    const ratio = Math.min(1, (a & ~1) / w, (b & ~1) / h)
    if (!(ratio > 0)) return false
    resizeCanvas(gl.canvas, ...drawingSize(w, h, ratio, limit))
    return matchesBuffer(gl)
  }
  return (w, h, limit, across, down) => {
    if (w === width && h === height && budget === limit && cols === across && rows === down) return
    if (!fit(w, h, limit, across * maxW, down * maxH) &&
        !fit(w, h, limit, gl.drawingBufferWidth, gl.drawingBufferHeight))
      throw Error('Drawing buffer unavailable')
    width = w
    height = h
    budget = limit
    cols = across
    rows = down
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
          limit = Math.max(195000, Math.round(Math.min(pixels, limit) * factor))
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
  let scene, resize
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
  let limit
  return {
    install,
    preparePilots,
    interrupt: budget.interrupt,
    frame(w, h, track, definition) {
      if (surface.hidden || gl.isContextLost()) {
        surface.hidden = true
        return false
      }
      // Adapt fill rate while keeping the overlay at the native resolution.
      limit = budget.sample(w, h, track, performance.now(), definition)
      return true
    },
    dispose,
    view(i, split, horizontal, ...args) {
      const cols = split && !horizontal ? 2 : 1, rows = horizontal ? 2 : 1
      if (!i) resize(canvas.width, canvas.height, limit, cols, rows)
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
    else roadway(draw, world, track, z, w.tick, draw.material)
  }
  if (!draw.simple) landscape(draw, world, w, p, start, t)
  scenery(draw, world, w, p, start, t)
  if (!draw.simple || track.circuit > track.id)
    renderRuns(draw, world, w, p, start, t, landmarks(track, world.layout).route)
  if (!draw.simple) festival(draw, world, w, p, t)
  if (tunnel) tunnels(draw, world, w, p, start, t)
  if (!draw.simple) encounters(draw, world, w, p, t)
  drawPerils(draw, world, w, p, t)
  return castStart
}

export function drawActors(draw, world, w, p, t, camera, viewport, horizon, bank) {
  const { track } = w
  const { id } = track
  const { lens } = world
  const actors = []
  const margin = world.orbit ? Math.sqrt(1 + world.sideLimit ** 2) : 0
  let focus
  const axle = (space, r) => space.at(r.d, r.x * roadHalfWidth, hoverHeight(r))
  // A broadside view can put a leader between the driver and the eye.
  // Reuse the routed axle for sorting, culling and obstruction testing.
  const queue = (item, driver) => {
    const { space, actor } = routed(world, track, item)
    let point
    if (world.orbit) {
      point = driver ? axle(space, actor) : space.at(actor.d, actor.x * roadHalfWidth)
      if (item === p) focus = point
      else {
        // Expand the side planes by a world-space radius. Wide split
        // views can see a wing tip well beyond the centre of its pilot.
        const reach = actor.deploy || actor.rescue ? 6 : driver ? 4 : item.type === 'party' ? 10 : 5
        if (point[2] < -reach || Math.abs(point[0]) > point[2] * world.sideLimit + margin * reach) return
      }
    }
    actors.push({ d: item.d, driver, object: driver ? null : item, space, actor, point, depth: point?.[2] ?? item.d })
  }
  visibleObjects(w, p, o => queue(o), sight, world)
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
    }
    if (object?.type === 'party') ball(draw, world, object, t, w.tick, id)
    else if (object?.type === 'ring' || object?.type === 'portal') {
      gate(draw, world, object, t)
    } else if (object) bonus(draw, space, actor, t)
    else {
      const self = driver === p || driver.id === camera.flyover?.seat
      let alpha = rescueVisibility(driver) * (driver.coastAlpha ?? 1)
      if (!self && (world.orbit || d < p.d)) {
        if (!focus) {
          const target = routed(world, track, p)
          focus = axle(target.space, target.actor)
        }
        alpha *= racerVisibility(focus, point ?? axle(space, actor))
      }
      if (alpha <= .004) continue
      draw.coverage(alpha, driver.rescue > reformTick)
      const height = draw.vehicle(draw, space, actor, self, t, draw.seams, id, w.players,track)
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
  return labels
}

const roadKey = Symbol('pavement')
// A bevel folds onto its neighbouring vertex (third column). The deck,
// curb, footing and cap stay at their surveyed positions at every range.
const rails = [
  [8, 0], [8.19, .125, 0], [8.74, .155, 3], [9.58, .1],
  [guardRail, -1.85], [guardRail, .29, 4], [9.24, .41, 4], [9.24, .86, 10],
  [9.22, .68, 4], [9.22, .78, 4], [9.35, .97], [9.69, .97],
]
const curbPaint = [0xff3451, 0xe4351a, 0x6bffff, 0x188ac9, 0xff5713, 0xff66a9]
const full = rails.map((_, i) => i)
const folded = rails.map((p, i) => p[2] ?? i)

// Resolve detail at the row, never the cell. Adjacent cells share the
// same geometry and lighting coordinates even when looking backwards.
function roadRow({ at, layout, sea, frame, compact }, d, row = []) {
  const section = layout.edge
  // Blend the paint into the broad panels before folding the small faces.
  const remaining = (compact ? 102 : 134) - frame(d).z
  const phase = remaining / 18
  row.paint = smooth(phase - 1)
  row.post = smooth(phase * .5)
  const detail = smooth(phase)
  const profile = row.profile = detail ? full : folded
  const height = row.height ??= []
  for (let i = 0; i < sides.length; i++) {
    const s = sides[i]
    const bank = row[i] ??= { rail: [] }
    const width = bank.width = layout.width(d, s)
    bank.inner = at(d, 9 * s, layout.height(d, s, 9), bank.inner)
    bank.outer = at(d, width * s, layout.height(d, s, width), bank.outer)
    bank.foot = shorelinePoint(at, sea, section, d, s * (width + section.taper), bank.foot)
    bank.shore = shorelinePoint(at, sea, section, d, s * outerShore, bank.shore)
  }
  for (let j = 0; j < rails.length; j++) {
    if (profile[j] !== j) continue
    const p = rails[j], q = detail < 1 && p.length > 2 && rails[p[2]]
    const x = q ? mix(q[0], p[0], detail) : p[0]
    const y = height[j] = q ? mix(q[1], p[1], detail) : p[1]
    for (let i = 0; i < sides.length; i++) {
      const edge = row[i].rail
      edge[j] = at(d, sides[i] * x, y, edge[j])
    }
  }
  return row
}

function railPaint(base, paint, k) {
  if (k === 1) return paint
  if (!k) return base
  return mix(base >> 16, paint >> 16, k) << 16 |
    mix(base >> 8 & 255, paint >> 8 & 255, k) << 8 | mix(base & 255, paint & 255, k)
}

function roadway({ quad, corners }, world, track, z, tick, material) {
  const { at, layout } = world
  const { id, length } = track
  const end = z + 3
  const night = id === 2
  const canyon = id === 1 || id === 4
  const section = layout.edge
  const { tint, verge, taper } = section
  const { first, last } = projectedStrip(world, roadKey, roadRow, z, end)
  const bevel = first.profile === full || last.profile === full
  const paint = Math.min(first.paint, last.paint)
  const finish = mod(z, length) < 3
  const alternate = mod(z, 6) < 3
  const accent = daylight[track.circuit ?? id].trim
  // Supply the edge of the physics zone to the road material itself.
  // One surface gives both dry and wet portions the exact same depth.
  const zone = zoneAt(track, z)
  const edge = (d) =>
    zone ? [shoreline(track, zone, d, tick) * roadHalfWidth, zone.side, 1] : bottom
  const near = edge(z),
    far = edge(end)
  quad(
    first[0].rail[0],
    first[1].rail[0],
    last[1].rail[0],
    last[0].rail[0],
    white,
    material(track, z),
    [-8, z, 8, end],
    1,
    near,
    near,
    far,
    far
  )
  if (finish) {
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
  const beam = night ? 0x292254 : canyon ? 0x9e492b : 0x2a82c3
  const lip = bevel && railPaint(trim, night ? 0x19d9ff : alternate ? 0xd32441 : 0xbabeda, paint)
  const skirt = bevel && railPaint(trim, night ? 0x423581 : canyon ? 0xda773d : 0x24a6d0, paint)
  const base = bevel && railPaint(beam, night ? 0x201b56 : canyon ? 0x773b26 : 0x226a97, paint)
  const sill = bevel && railPaint(beam, night ? 0x6975c9 : canyon ? 0xffc881 : 0xf1fdff, paint)
  const stripe = bevel && railPaint(beam, night ? 0x32feff : canyon ? 0xf9a747 : 0x87edff, paint)
  const crown = bevel && railPaint(beam, night ? 0x97baff : canyon ? 0xfac885 : 0xf4feff, paint)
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
    quad(front.inner, front.outer, rear.outer, rear.inner, tint, verge,
      [s * 9, z, s * width, end, s * 9, s * next])
    const left = width + taper,
      right = next + taper
    quad(
      front.outer,
      front.foot,
      rear.foot,
      rear.outer,
      id === 0 ? tint : section.beachTint,
      section.beach,
      id === 0 ? [s*width, z, s*left, end, s*next, s*right] : [width, z, left, end, next, right],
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
    if (night) {
      quad(
        at(z, s * width, -0.18, corners[0]),
        at(z, s * width, -0.34, corners[1]),
        at(end, s * next, -0.34, corners[2]),
        at(end, s * next, -0.18, corners[3]),
        0x9b84ff
      )
    }
    // Rounded curbs and beveled guardrails, lit on the top and inside edge.
    if (bevel) band(0, 1, lip)
    band(1, 2, trim)
    if (bevel) {
      band(2, 3, skirt)
      band(4, 5, base)
      band(5, 6, sill)
    }
    band(6, 7, beam)
    if (bevel) {
      band(8, 9, stripe)
      band(7, 10, crown)
    }
    band(10, 11, night ? 0xbf8aff : canyon ? 0xffebc0 : white)
    if (first.post && mod(z, 6) === 0) {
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

function scenery(
  { quad, billboard, atlas, distance },
  world,
  w,
  p,
  start,
  t
) {
  const { track } = w
  const { at, frame, sideLimit, layout, sea, end, orbit } = world
  const { id, length } = track
  const night = id === 2
  const canyon = id === 1 || id === 4
  const trim = daylight[track.circuit ?? id].trim
  const accent = trim || (night ? 0x63fbff : canyon ? 0xffc143 : 0xff3d50)
  const support = night ? 0x392563 : canyon ? 0x864835 : 0xe5ebff
  const visible = []
  visibleSites(landmarks(track, layout), length, start, end, (site, z) => visible.push({ site, z }))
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
    const floor = (u, v) => at(z + v, x + u, layout.height(z + v, side, Math.abs(x + u)) + 0.1)
    const shade = (u, v, r, depth, alpha) =>
      quad(
        floor(u - r, v + depth),
        floor(u + r, v + depth),
        floor(u + r, v - depth),
        floor(u - r, v - depth),
        night ? 0x08041e : 0x172036,
        -4,
        footprint,
        alpha
      )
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
  // Give boats open water, the train a dedicated strip of desert, and
  // dolphins a moving arc that starts and ends below the waterline.
  if (id < 2 && (track.circuit ?? id) === id) {
    for (let i = 0; i < 3; i++) {
      const z = mod(w.seed * 37 + (i * length) / 3 + t * (canyon ? 0.46 : 0.092), length)
      const origin = orbit ? start : p.d
      const d = origin + mod(z - origin, length)
      if (!distance(d - p.d)||reserved(track,d,18,12)) continue
      const side = i % 2 ? -1 : 1
      const x = side * (canyon ? 60 : 55)
      if (canyon) {
        billboard(at(d, x, 3.57), 12, 12, atlas.life[3])
        for (let j = 0; j < 7; j++)
          billboard(
            at(d - j * 0.82, x, 7.1 + j * 0.59 + 0.37 * Math.sin(t * 0.093 + j)),
            1 + j * 0.31,
            1 + j * 0.34,
            square,
            0xffecce,
            0.63 - j * 0.058,
            -4
          )
      } else {
        const waterline = (z, u, height) => {
          const pt = at(z, u)
          pt[1] = sea + height
          return pt
        }
        billboard(waterline(d, x, 4.4 + 0.12 * Math.sin(t * 0.043)), 10, 10, atlas.life[1])
        const phase = mod(t + w.seed, 362) / 114
        if (phase < 1)
          billboard(
            waterline(d + 13, side * (49 + phase * 9), -2.5 + phase * (1 - phase) * 24),
            5,
            5,
            atlas.life[2],
            white,
            1,
            -2,
            (phase - 0.5) * 2.4
          )
      }
    }
  }
  for (let z = end; z >= start; z -= 3) {
    const section = mod(z, length)
    const rand = mod((z / 3) * 163 + w.seed, 73)
    const sector = section % gateSpacing
    const f = frame(z)
    if (f.z < (orbit ? -17 : 2) || !distance(z - p.d) || reserved(track,z,4)) continue
    const gate = gateAt(track, z)
    if (gate) {
      for (const side of sides) {
        const post = (a, b, h, k, color, d = 0) =>
          quad(
            at(z + d, side * a, h),
            at(z + d, side * b, h),
            at(z + d, side * b, k),
            at(z + d, side * a, k),
            color
          )
        post(9, 10.32, 0, 8.35, support)
        post(9.18, 10.1, 0, 7.95, accent, -0.05)
        post(9.38, 9.9, 0, 7.95, white, -0.07)
        quad(
          at(z, side * 9, 0.1),
          at(z + 1.3, side * 9, 0.1),
          at(z + 1.3, side * 9, 8.35),
          at(z, side * 9, 8.35),
          night ? 0x665ff1 : 0x929ccd
        )
      }
      quad(
        at(z, -11, 11.51),
        at(z, 11, 11.51),
        at(z, 11, archFloor),
        at(z, -11, archFloor),
        white,
        -2,
        atlas.gate[terrainKind[id]]
      )
    }
    if (z % 33 === 0 && sector > 51 && sector < gateSpacing - 18 && Math.abs(curve(track, z)) > 0.51) {
      const dir = Math.sign(curve(track, z))
      billboard(at(z, -10.71 * dir, 1.76), dir * 2.96, 3.13, atlas.icons.hint)
    }
    const stand = sector >= 6 && sector < standLength && z % 9 === 0
      ? terrace(quad, atlas, at, layout, w, z, t, rand, world)
      : 0
    // Raise flags over the spectators from their outer roof supports.
    if (!gate && (stand || (z % 18 === 0 && (night || sector < 54 || sector > gateSpacing - 35))))
      for (const s of sides) {
        if (stand && stand !== s) continue
        const k = (stand ? 16.58 : 10.02) * s
        const rise = stand ? layout.height(z, s, Math.abs(k)) : 0
        const floor = stand ? 4.02 + rise : -1
        const h = rise + (night ? 6.9 : stand ? 6.27 : 4.5)
        quad(at(z, k - 0.09, floor), at(z, k + 0.09, floor), at(z, k + 0.09, h), at(z, k - 0.09, h), support)
        if (night) {
          const light = (x, y) => at(z - 0.06, k - x * s, h - y)
          quad(light(0, 0), light(2.35, 0.4), light(2.35, 0.65), light(0, 0.28), accent)
          billboard(light(1, 0.39), 5, 2.65, square, trim || 0x45e6ff, 0.64, -9)
        } else {
          const flag = (i, knot) =>
            at(
              z - 0.03 + 0.23 * Math.sin(0.088 * t + i + z),
              k + s * i * 0.43,
              h - knot - 0.13 * i + 0.14 * Math.cos(t * 0.076 + i + z)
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

function bonus({ quad, billboard, atlas }, { at }, o, t) {
  const { type, d } = o,
    x = o.x * roadHalfWidth
  if (type === 'frost') {
    // Three short strips make the ice trail match the physical trap.
    const spot = (u, v) => at(d + v, x + u, 0.06)
    quad(spot(-1.57, -2.29), spot(1.57, -2.29), spot(1.57, 2.29), spot(-1.57, 2.29), 0xe6ffff, 8, [
      x - 1.6,
      d - 2.29,
      x + 1.6,
      d + 2.29,
    ])
    for (let i = 0; i < 9; i++) {
      const off = 1.34 * Math.sin(i * 2.39),
        v = 1.65 * Math.cos(i * 2.39)
      const q = at(d + v, x + off, 0.38 + 0.29 * Math.sin(t * 0.07 + i))
      billboard(q, 0.083, 0.49, square, 0x61fbff, 0.87, -4, 0.36)
      billboard(q, 0.43, 0.06, square, white, 0.92, -4, 0.36)
    }
    return
  }
  const icon = atlas.icons[type]
  const ramp = type === 'ramp'
  const y = ramp ? 1.1 : 0.07
  if (!icon) {
    const pt = o.route === glacier ? glacierBoard(at, d, x, y)
      : (a, b, h = 0.04) => at(d + b, x + a, h + ((b + 2) * y) / 4)
    const board = (r, f, b, col, h) => quad(pt(-r, f, h), pt(r, f, h), pt(r, b, h), pt(-r, b, h), col)
    const accent = ramp ? 0xff6c30 : type === 'gold' ? 0xffcf29 : 0x31faff
    if (ramp) {
      const bottom = (s, b) => at(d + b, x + s * 1.73, 0)
      for (const s of sides)
        quad(bottom(s, -2), bottom(s, 2), pt(1.73 * s, 2), pt(1.73 * s, -2), 0x551d37)
      quad(bottom(-1, 2), bottom(1, 2), pt(1.73, 2), pt(-1.73, 2), 0xe35322)
    }
    board(1.73, -2, 2, 0x292441)
    board(1.69, -1.92, 1.96, accent, 0.047)
    for (const s of sides) {
      const gleam = pt(s * 1.51, mod(0.05 * t, 3.5) - 1.75, 0.13)
      billboard(gleam, 1.5, 1.2, square, accent, 0.91, -9)
    }
    board(1.61, -1.86, 1.88, ramp ? 0xff592e : type === 'gold' ? 0xffb600 : 0x00bcd9, 0.068)
    for (const side of sides)
      for (const step of [-1.35, -0.12, 1.11]) {
        quad(
          pt(side * 1.32, step - 0.24, 0.097),
          pt(0, step + 0.3, 0.097),
          pt(0, step + 0.77, 0.097),
          pt(side * 1.32, step + 0.21, 0.097),
          white
        )
      }
    return
  }
  const hover = type === 'box' || type === 'star'
  const fx = hover || type === 'geyser'
  const scale = type === 'gum' ? 3.05 : 2.76 * (type === 'box' ? pearlScale : 1)
  const h = scale * (type === 'gum' ? 0.19 : 0.373) + (hover ? 0.29 + Math.sin(t * 0.07 + x) * 0.17 : 0)
  const shadow = (a, b) => at(d + b, x + a, 0.086)
  quad(shadow(-2, -1), shadow(2, -1), shadow(2, 1), shadow(-2, 1), 0x080724, -4, square, 0.56)
  if (hover) {
    const aura = type === 'box' ? 0x108bff : 0xffd423
    const r = 1.45 + 0.09 * Math.sin(t * 0.053 + x)
    quad(shadow(-r, -r), shadow(r, -r), shadow(r, r), shadow(-r, r), aura, -8, square, 0.65)
    billboard(at(d, x, h), scale * 2.1, scale * 2.1, square, aura, 0.48, -9)
  }
  if (fx)
    billboard(
      at(d + 0.01, x, h),
      scale * 1.78,
      scale * 1.78,
      square,
      type === 'star' ? 0xffde33 : 0x49ffff,
      0.63,
      -9
    )
  billboard(
    at(d, x, h),
    scale,
    scale,
    icon,
    white,
    1,
    -2,
    type === 'rock' ? t * 0.042 : hover ? 0.11 * Math.sin(t * 0.03) : 0
  )
  if (fx)
    for (let i = 0; i < 8; i++) {
      const a = i * 2.39 + t * 0.035
      const pos = at(d + Math.cos(a) * 1.1, x + Math.sin(a) * 1.34, mod(t * 0.047 + 2.3 * i, 3.1))
      billboard(pos, 0.12, 0.12, square, white, 0.95, -4)
    }
}

// The prize rolls on a transverse axis and squashes briefly at each bounce.
// Its markings travel with the mesh, including after a side-wall rebound.
function ball({ quad, billboard }, { at, compact }, b, t, tick, id) {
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
  const color = [0xff285b, 0xffab20, 0xbc33ff, 0x3685fe, 0xff4c1d, 0x12f2b8][id]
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
          color,
          -14,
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
