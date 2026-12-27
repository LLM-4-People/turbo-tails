import { createGarage, garageModel, kartLimit, kartView } from './garage.js'
import {hoist} from './hoist.js'
import {performancePose} from './stagecraft.js'
import {driverCount} from './sculpt.js'
import {createCast} from './cast.js'
import {trophyId} from './driver-model.js'
import {studioProgram,players} from './driver3d.js'
import {joints,studioFrame,signatures} from './joints.js'
import {createSchedule,link,matchesBuffer,releaseContext,resizeCanvas} from './programs.js'
import {createRaster} from './raster.js'
import {clamp,smooth} from './math.js'
import {temperaments} from './persona.js'
import { createLandmarkFrame } from './world-preview.js'

const light = [-.49, .76, -.47], neutral = [.988, .976, 1]
const badgeSize = 192
const across = 2
const perSheet = across ** 2
const pulse = (t, start, hold, end) => smooth((t-start)/.31) * smooth((end-t)/(end-hold))
const entering = elapsed => 1 - smooth(elapsed / .84)

// The ears, frills and antlers need different headroom. Keep the zoom
// and vertical centre together for each shot, with one shared default.
const standard = {
  badge:[4.34,.037], bust:[4.03,-.026], display:[2.84,.477], winner:[2.80,.30],
}
const framing = {
  1:{badge:[3.63,-.20],bust:[3.51,-.24],headroom:.93,display:[2.48,.228],winner:[2.53,.16]},
  8:{...standard,badge:[3.87,.037],bust:[3.72,-.026],display:[2.78,.451]},
  9:{badge:[4.03,-.076],bust:[3.72,-.11],display:[2.65,.353],winner:[2.64,.218]},
  10:{...standard,badge:[4.12,.037],display:[2.80,.455]},
}
export const studioFraming = skin => framing[skin] ?? standard

// Seated pilots share the steering and pedal locations used on the road.
// The camera stays on the open side of the cockpit through the greeting.
export function lineupView(car, skin, elapsed, entrance = entering(elapsed)) {
  const pan = .237 * Math.sin(elapsed * 1.09) - .22 * entrance
  const view = kartView(car, pan, elapsed, true)
  view.zoom *= studioFraming(skin).headroom ?? 1
  return view
}

export function createStudio({ window = globalThis, signal, idleMs, size = 768 } = {}) {
  const { document } = window
  const yieldFrame = createSchedule(window, signal)
  const cast = createCast({ window, idleMs })
  const { prepareModels, available, model } = cast
  const { raster, rasterFrame, rasterTile } = createRaster(signal)
  const { garageFrame, raceShell, ground } = createGarage({ window, cast, raster })
  const stages = new WeakMap()
  const heads = [], sheets = []
  let painter, lastThumbnail, prepared, context, palette, landmarkFrame

  function panel(n) {
    const c = document.createElement('canvas')
    c.width = c.height = n
    return c
  }

  function closeStudio() {
    painter = null
    releaseContext(context)
    context = null
  }

  // One transparent viewport serves every character and kart. Each
  // visible canvas keeps its last rendered frame between updates.
  async function open() {
    if (signal?.aborted) return
    // Headshots are the only studio renders needed at launch. Expand
    // the multisampled colour and depth buffers once, on the first close-up.
    const surface = panel(badgeSize)
    const gl = context = surface.getContext('webgl2', {
      alpha: true, antialias: true, premultipliedAlpha: true,
    })
    if (!gl) return
    if (!matchesBuffer(gl)) return closeStudio()
    const [loc] = await link(gl, [studioProgram], yieldFrame)
    if (signal?.aborted) return
    const draw = players(gl, loc, cast)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.SCISSOR_TEST)
    const list = []
    painter = (target, actor, lens, kart) => {
      const n = target.width
      if (n > surface.width) {
        resizeCanvas(surface, size)
        // A mobile driver may clamp the second request even though the
        // badge fit. Fall back on this same frame, without cropping.
        if (!matchesBuffer(gl)) return closeStudio()
      }
      gl.viewport(0, 0, n, n)
      gl.scissor(0, 0, n, n)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      list.length = 0
      if (kart) list.push(kart)
      list.push(actor)
      if (actor.cup) list.push({ ...actor, skin: trophyId })
      draw(list, 0, lens, light, null, 0, 0, 0, neutral, neutral)
      const ctx = target.getContext('2d')
      ctx.clearRect(0, 0, n, n)
      ctx.drawImage(surface, 0, surface.height-n, n, n, 0, 0, n, n)
      return true
    }
    surface.addEventListener('webglcontextlost', closeStudio, { once: true })
  }

  function poseTo(canvas, skin, base, lens, t, pose, paint = raster, kart) {
    const best = canvas.width >= 235 ? 2 : 1
    const detail = available(skin, best) ? best : available(skin, 1) ? 1 : 0
    // Both renderers consume the palette synchronously before the next pose.
    palette = joints(base, { skin }, t, pose, !kart, palette)
    if (!painter?.(canvas, { skin, detail, bones: palette, alpha: 1, cup: pose.cup }, lens, kart)) {
      if (kart) raster(canvas, kart.asset, kart.bones, lens, light, 1)
      paint(canvas, model(skin, detail), palette, lens, light, kart ? 2 : pose.cup ? 1 : 0)
      if (pose.cup) raster(canvas, model(trophyId, detail), palette, lens, light, 2)
    }
  }

  function headshot(skin) {
    if (signal?.aborted) return
    if (!heads[skin]) {
      const tile = panel(badgeSize)
      const [lens, y] = studioFraming(skin).badge
      poseTo(tile, skin, studioFrame(.41, y, 6, .033), [lens, lens, 0, 0], 0, { tilt: -.028, gazeX: -.14 }, rasterTile)
      heads[skin] = tile
    }
    return heads[skin]
  }

  async function publish(sheet, row) {
    const blob = await new Promise(resolve => {
      const cancel = () => resolve(null)
      signal?.addEventListener('abort', cancel, { once: true })
      sheet.toBlob(value => {
        signal?.removeEventListener('abort', cancel)
        resolve(value)
      })
    })
    if (!blob || signal?.aborted) return
    const name = '--faces-' + String.fromCharCode(97 + row)
    const url = window.URL.createObjectURL(blob)
    const style = document.documentElement.style
    style.setProperty(name, 'url(' + url + ')')
    sheets.push({ name, url, value: style.getPropertyValue(name) })
  }

  async function prepare() {
    try {
      await Promise.all([prepareModels(), yieldFrame().then(open).catch(closeStudio)])
      if (signal?.aborted) return
      // Share the same portraits between rooms, minimaps and standings.
      // Encode the previous sheet while the next one is being painted.
      const uploads = []
      const sheet = panel(across * badgeSize)
      const ctx = sheet.getContext('2d')
      for (let row = 0; row * perSheet < driverCount; row++) {
        if (row) ctx.clearRect(0, 0, sheet.width, sheet.height)
        const start = row * perSheet
        for (let i = 0; i < perSheet && start + i < driverCount; i++) {
          if (signal?.aborted) return
          ctx.drawImage(headshot(start + i), badgeSize * (i % across), badgeSize * Math.floor(i / across))
          await yieldFrame()
        }
        if (signal?.aborted) return
        uploads.push(publish(sheet, row))
      }
      await Promise.all(uploads)
      sheet.width = 0
    } catch (error) {
      if (!signal?.aborted) throw error
    }
  }

  function setupStudio() {
    return prepared ??= prepare()
  }

  function portraitFrame(canvas,now,pads){
    const skin=Number(canvas.dataset.driver)
    // Drawing early would synchronously build the same mesh the worker
    // is about to deliver, including the full contact shadow bake.
    if (!available(skin, 0) && !available(skin, 1)) return
    const [beat,lean,hop]=temperaments[skin]
    const champion=!!canvas.closest('.champion')
    const companion=!!canvas.closest('.companion')
    const garage=canvas.hasAttribute('data-lineup')
    const full=!!canvas.closest('.display')
    const small=!!canvas.closest('.model')
    const w=canvas.clientWidth
    if(!w)return
    // Reuse the existing portraits for immediate display. On large or
    // high-density screens resolve one full-size badge on each frame.
    if (small) {
      const head = headshot(skin)
      if (!canvas.classList.contains('shaded')) {
        resizeCanvas(canvas, head.width)
        canvas.getContext('2d').drawImage(head,0,0)
        canvas.classList.add('shaded')
      }
      if (w * window.devicePixelRatio <= head.width) return
    }
    let state=stages.get(canvas)
    if(!state || state.skin!==skin){
      const previous = state?.angle
      // Keep the chassis on its turntable while the pilot changes.
      const start = garage && state ? state.start : now
      state = {
        skin, start, look: 0, up: 0, angle: previous ?? 0, previous, cue: now,
        next: now + beat * 1200, turns: 0, last: 0, ready: false,
        asset: state?.asset, car: state?.car,
      }
      stages.set(canvas,state)
    }
    // Give controls the first paint. Share the turntable cache and its
    // on-demand builder if the browser can't start or keep the worker.
    if (garage && +canvas.dataset.lineup !== state.car &&
        (state.asset || now - state.start >= 120 || canvas.closest('.departure'))) {
      const car = +canvas.dataset.lineup
      const asset = cast.requestKart(car, garageModel)
      if (asset) {
        state.car = car
        state.asset = asset
        state.drawn = false
      }
    }
    const limit = garage ? kartLimit(painter, size) : size
    const n=Math.min(limit,Math.max(90,Math.ceil(w*window.devicePixelRatio*(w<205?1.65:1.15))))
    const ready=available(skin,n>=235?2:1)
    canvas.orbit?.(now,pads,state.angle)
    const delay = full ? 15 : garage && !painter ? 62 : 31
    if (canvas.width === n && state.ready === ready && state.drawn &&
      ((small && state.small && (canvas.spin === undefined || state.angle === canvas.spin)) ||
        now - state.last < delay)) return
    if (small) {
      if (lastThumbnail === now) return
      lastThumbnail = now
    }
    resizeCanvas(canvas, n)
    state.last=now
    state.small=small
    state.ready=ready
    state.drawn=true
    const elapsed=small?0:(now-state.start)*.001
    if(!small&&canvas.cue>state.cue&&(!full||canvas.cue-state.cue>2400)){
      state.cue=canvas.cue
      state.next=now+beat*1650
      state.turns++
    }else if(!small&&now>state.next) {
      state.turns++
      state.cue=now
      state.next=now+beat*(1380+Math.random()*860)
    }
    const event=(now-state.cue)*.001
    const side=garage?-1:companion?(canvas.closest('.companion').matches(':last-child')?-1:1):lean>0?-1:1
    const cycle=elapsed*6.283/beat
    const bounce=!small&&champion?pulse(elapsed,.28,.62,1.05)+.63*pulse(elapsed,1.19,1.56,1.97):0
    const greet=!small&&(champion||state.turns%3!==1)
    const attention=greet?pulse(event,.06,.73,1.6):0
    const wave=attention*(1-.08*Math.sin(event*11.4))
    const hopUp=bounce*.12+.017*hop*Math.sin(cycle*1.99)
    const orbit=full&&!small?6.283185*smooth((elapsed-2.62)/1.64):0
    const entrance=small?0:entering(elapsed)
    const target=canvas.spin??(orbit+side*(.29+.71*entrance+.24*Math.sin(cycle)))
    state.angle=target
    // A new gesture can lead with the opposite shoulder. Let the driver
    // turn into it from the previous angle instead of snapping across.
    if (full && !small && canvas.spin === undefined && state.previous !== undefined && elapsed < .34) {
      const delta = state.previous - target
      state.correction ??= Math.atan2(Math.sin(delta), Math.cos(delta))
      state.angle += state.correction * (1 - smooth(elapsed / .34))
    }
    const aim=small?0:(canvas.aim??0)
    state.look+=.10*(aim-state.look)
    state.up+=.10*((small?0:canvas.up??0)-state.up)
    const focus=-.23*side+.21*state.look+.12*Math.sin(cycle*1.1)+.21*attention*side
    let pose={
      lift:clamp(wave+(champion?.26:.045),0,1),both:champion&&elapsed<2,sign:-side,hand:signatures[skin],
      tilt:.053*Math.sin(cycle*1.8)+side*.093*wave,duck:.06*Math.sin(cycle*2.12)-.17*wave+.14*entrance-.16*state.up,
      shoulder:focus*.34,focus,gazeX:state.look*.144-side*.045,gazeY:state.up*.088,
      wink:!small&&state.turns%3===1?pulse(event,.06,.41,.57):0,
      flutter:.105*Math.sin(elapsed*4.15)*attention+.067*entrance
    }
    const camera=studioFraming(skin)
    let [lens,center]=camera.bust
    center+=hopUp
    let pitch=.051, kart, seat
    if (garage && state.asset) {
      const { car, asset } = state
      const view = lineupView(car, skin, elapsed, entrance)
      lens = view.zoom
      seat = view.seat
      kart = { asset, bones: view.bones, alpha: 1 }
      pose.focus = -view.yaw * .77 + .11 * attention
      pose.shoulder = pose.focus * .27
      pose.gazeY = .063
      pose.lift = Math.min(wave, 1)
    } else if (garage) {
      lens = camera.display[0]
      center = camera.display[1] + hopUp
    } else if(full){
      pose=performancePose(skin,elapsed,cycle,event,state.turns)
      pose.focus+=.21*state.look
      pose.duck-=.16*state.up
      pose.gazeX=state.look*.144-side*.045
      pose.gazeY=state.up*.088
      lens=camera.display[0]
      center=camera.display[1]
    }else if(champion&&canvas.closest('.champion').classList.contains('winner')){
      const cup=hoist(elapsed,skin,!!canvas.closest('.coronation'))
      state.angle=side*(.079+.093*Math.sin(cycle))
      pose={cup,duck:cup.duck,focus:-state.angle*.73,shoulder:0,tilt:cup.angle[2]*.41,flutter:pose.flutter*.4}
      lens=camera.winner[0]
      center=camera.winner[1]+cup.rise
      pitch=0
    }
    const base=seat ?? studioFrame(state.angle,center,6,pitch)
    poseTo(canvas,skin,base,[lens,lens,0,0],elapsed*60,pose,raster,kart)
    if (kart) ground(canvas, kart.bones, state.car, lens)
    if (garage) canvas.classList.toggle('assembled', !!kart)
    canvas.classList.add('shaded')
    canvas.reveal?.()
  }

  function stageActors(now,pads=[]){
    if (signal?.aborted) return
    for(const canvas of document.querySelectorAll('canvas[data-driver],canvas[data-kart],canvas[data-landmark]')){
      if (canvas.hasAttribute('data-landmark')) {
        landmarkFrame ??= createLandmarkFrame(window, size, light, raster, rasterTile)
        landmarkFrame(canvas, now, painter)
        continue
      }
      if (canvas.hasAttribute('data-kart')) {
        garageFrame(canvas,now,pads,painter,size,light)
        continue
      }
      if(canvas.hasAttribute('data-lineup')&&!canvas.closest('.warming'))continue
      portraitFrame(canvas,now,pads)
    }
  }

  function dispose() {
    landmarkFrame = undefined
    cast.dispose()
    closeStudio()
    heads.length = 0
    for (const { name, url, value } of sheets) {
      const style = document.documentElement.style
      // A replacement session may already own this document.
      if (style.getPropertyValue(name) === value) style.removeProperty(name)
      window.URL.revokeObjectURL(url)
    }
    sheets.length = 0
  }

  if (signal?.aborted) dispose()
  else signal?.addEventListener('abort', dispose, { once: true })
  return { cast, headshot, setupStudio, stageActors, raceShell, raster, rasterFrame, yieldFrame }
}
