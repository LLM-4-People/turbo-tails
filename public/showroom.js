import { tau as turn } from './math.js'
import { instance } from './instance.js'
import { routes } from './catalog.js'
import { panoramaPanels } from './gpu.js'
import { skyLights } from './vista.js'
import { horizonAspect, paintHorizon } from './world-sky.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { clamp, cruiseSpeed, fromSeed, mod, newSeed, traits } from './track.js'
import { courseFacts, mapClass } from './playlist.js'
import { bindCourseMap, courseMapDetails, landmarkCanvas } from './map-preview.js'
import { kartAt } from './exhibit.js'
import { lineup, portrait, respond } from './persona.js'
import { driverColor, driverCount } from './sculpt.js'

const spring = 'cubic-bezier(.16,.91,.22,1.12)'
const settle = 'cubic-bezier(.18,.74,.22,1)'
// Give pale faces a contrasting accent from their outfit. All other
// portraits take their glow directly from the model's coat.
const accents = { 1: '#ff689d', 2: '#ff475a', 3: '#b4ec48', 7: '#b992ff' }
const colors = Array.from({ length: driverCount }, (_, i) =>
  accents[i] ?? '#' + driverColor(i).toString(16).padStart(6, '0')
)
const finishes = [
  '#ff4749',
  '#297bfa',
  '#ffbd4b',
  '#56ebcc',
  '#ff6226',
  '#6aeaff',
  '#ff7844',
  '#9365ff',
  '#43efc3',
  '#ff58a8',
  '#ffb55c',
  '#9481ff',
]
const colorsFor = { skin: colors, car: finishes }

// Animated highlights sit over the projected centres of the front
// lenses. The garage model test checks them against each badge camera.
const lamps = [
  ['12% 69%', '40% 77%'],
  ['12% 71%', '37% 79%'],
  ['15% 68%', '32% 73%'],
  ['11% 68%', '40% 76%'],
  ['12% 75%', '41% 85%'],
  ['12% 71%', '37% 79%'],
  ['15% 67%', '31% 72%'],
  ['11% 71%', '37% 79%'],
  ['13% 67%', '34% 78%'],
  ['9% 58%', '40% 72%'],
  ['11% 62%', '31% 71%'],
  ['16% 70%', '28% 76%'],
]

// Dimensions and speeds come straight from the race configuration.
const speed = (car, power) => tr(words.mapSpeed, Math.round(cruiseSpeed(car, power) * 3.6))

export function specs(key, config, driver, partner) {
  if (key === 'power') {
    if (partner && partner.car !== driver.car) return [driver, partner].map((p, i) =>
      `<strong>${tr(words.playerTag, i + 1)}</strong> ${speed(p.car, config.power)}`).join(' · ')
    return `<strong>${speed(driver.car, config.power)}</strong> <span>${tr(words.mapOnStraights)}</span>`
  }
  const facts = courseFacts(config.circuit, config.laps)
  return facts ? `<span>${tr(words.mapTotal)} </span><strong>${facts.total}</strong>` : tr(words.mapMysteryDistance)
}

export function artwork(key, index) {
  const tile = key === 'circuit' ? mapClass(index) : 'pos' + index
  const tone = key === 'circuit' ? '' : `;--tone:${colorsFor[key][index]}`
  const lights = key === 'car' ? `;--left:${lamps[index][0]};--right:${lamps[index][1]}` : ''
  const subject = key === 'skin' ? portrait(index) : key === 'circuit' ? landmarkCanvas(index) : ''
  return `<span class="miniature ${tile}" aria-hidden="true" style="--index:${index}${tone}${lights}"><i>${subject}</i></span>`
}

export function showroom(p, carousel, circuit, shared) {
  return `<div class="showroom">
    <div class="stage warming" aria-hidden="true">${lineup(p)}</div>
    <div class="backstretch ${mapClass(circuit ?? 0)}" aria-hidden="true"></div>
    <div class="rail">
      ${shared ? '' : carousel('skin', p.skin) + carousel('car', p.car)}
      ${circuit === null ? '' : carousel('circuit', circuit, 'map')}
    </div>
  </div>`
}

// Read the occupied edges once on entry or rotation. Share the resulting
// camera mark with the hit test while keeping the whole stage swipeable.
export function stageFit(modal, paired) {
  const stage = modal.querySelector('.stage')
  const box = key => modal.querySelector(key).getBoundingClientRect()
  const { width, height } = modal.getBoundingClientRect()
  // A browser minimum font can be larger than the condensed row labels.
  // Keep the enlarged text, switching to a scrolling list only then.
  const label = modal.querySelector('.lane-title')
  const font = parseFloat(modal.ownerDocument.defaultView.getComputedStyle(label).fontSize)
  const reflow = font >= Math.max(15, Math.min(width, height) / 30, width / 60)
  modal.classList.toggle('reflow', reflow)
  const tools = reflow ? stage.getBoundingClientRect() : modal.querySelector('.course-actions')?.getBoundingClientRect()
  if (!tools) return
  const portrait = width < height
  const offset = reflow ? modal.querySelector('.setup').scrollTop : 0
  const top = reflow ? tools.top + offset : box('[data-go=back]').bottom
  const left = reflow ? tools.left : portrait ? 0 : box('.rail').right
  let right = tools.right, bottom = reflow ? tools.bottom + offset : tools.top
  if (!paired && !reflow) {
    // The smallest landscape layout tucks the map against the right
    // edge. Use the larger opening beside it or immediately above it.
    const map = box('.course-chart')
    if (map.left <= tools.left + 1) {
      right = tools.left
      bottom = Math.min(tools.bottom, box('.racers').top)
    } else if (map.top - top > map.left - left) bottom = map.top
    else right = map.left
  }
  const x = (left + right) / 2, y = (top + bottom) / 2
  const unit = 720 / height
  const size = Math.min((right - left) / (paired ? 11.5 : 5.25), (bottom - top) / 5.25,
    (paired ? portrait ? 37 : 76 : portrait ? 41 : 85) / unit)
  if (size <= 0) return
  const span = 5 * size
  stage.targets = { left, top: y - span / 2, width: right - left, height: span }
  return { size: size * unit, shift: (x - width / 2) * unit, horizon: (y - 1.38 * size) * unit }
}

// Keep the entire live preview swipeable. Drivers and karts also respond
// when the swipe starts over their illustration, label or description.
function gestures(room, greet) {
  const lanes = room.querySelectorAll('.carousel')
  let drag, swiped
  room.onclick = (event) => {
    // The retained button can receive a synthetic click after a swipe.
    if (swiped && event.detail) event.stopPropagation()
  }
  room.onpointerdown = (event) => {
    swiped = false
    if (!event.isPrimary || event.button || event.target.closest('.round')) return
    const stage = room.querySelector('.stage')
    const bounds = stage.getBoundingClientRect()
    const lane =
      event.target.closest('.carousel') ||
      lanes[lanes.length === 1 || event.clientX < bounds.left + bounds.width / 2 ? 0 : 1]
    const seat = kartAt(stage.targets ?? bounds, event.clientX, event.clientY, lanes.length === 1)
    const tap = seat >= 0 && event.target.closest('.stage')
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lane, seat, tap }
    const owner = event.target.closest('button') || room
    owner.setPointerCapture(event.pointerId)
  }
  room.onpointerup =
    room.onpointercancel =
    room.onlostpointercapture =
      (event) => {
        if (!drag || drag.id !== event.pointerId) return
        const { x, y, lane, seat, tap } = drag
        drag = null
        if (event.type !== 'pointerup') return
        const dx = event.clientX - x
        if (Math.abs(dx) > Math.max(25, Math.abs(event.clientY - y))) {
          lane.querySelector(dx > 0 ? 'button:first-child' : 'button:last-child').click()
          swiped = true
        } else if (tap && Math.hypot(dx, event.clientY - y) < 16) {
          greet(seat)
          if (tap.classList.contains('warming')) respond(tap)
        }
      }
}

function enter(el, frames, duration, delay = 0, easing = spring) {
  return el.animate(frames, { duration, delay, fill: 'backwards', easing })
}

// Keep the moving kart in view. The selected badge catches a flash in
// its own paint color, with a quieter pulse on a repeating direction.
const selection = Symbol('last selection')
const initialSelection = () => ({ last: -Infinity })
const rapidMs = 185
function equip(room, badge, direction) {
  const document = room.ownerDocument
  const state = instance(room, selection, initialSelection)
  const now = document.defaultView.performance.now()
  const rapid = now - state.last < rapidMs
  state.last = now
  const layer = document.createElement('span')
  layer.className = 'equip'
  badge.append(layer)
  const duration = rapid ? 170 : 525
  enter(
    layer,
    [
      { opacity: 0.55, transform: 'scale(.82)' },
      { opacity: 1, transform: 'scale(1)', offset: 0.29 },
      { opacity: 0, transform: 'scale(1.11)' },
    ],
    duration,
    0,
    'ease-out'
  ).onfinish = () => layer.remove()
  if (rapid) return

  const rand = fromSeed(newSeed())
  const count = 5 + Math.floor(3 * rand())
  for (let i = 0; i < count; i++) {
    const ray = document.createElement('span')
    layer.append(ray)
    const start = ((i + rand() * 0.65) * 360) / count
    const end = start + direction * (12 + 34 * rand())
    enter(
      ray,
      [
        { transform: `rotate(${start}deg) scale(.88)`, opacity: 0 },
        { opacity: 1, offset: 0.27 },
        { transform: `rotate(${end}deg) scale(${1.06 + rand() * 0.12})`, opacity: 0 },
      ],
      300 + 110 * rand(),
      rand() * 100,
      'ease-out'
    )
  }
}

export function present(room, change, dir, driver, map, { requestKart, greet }) {
  // Start building the garage model while the player aims at its control.
  const inspect = room.querySelector('.car .browse')
  if (inspect) inspect.onpointerenter = inspect.onfocus = () => requestKart(driver.car)
  if (!room.onpointerdown) gestures(room, greet)
  else if (room.querySelector('.stage.warming')) {
    if (change === 'skin' || change === 'car' || change === 'random') {
      const canvas = room.querySelector('.lineup canvas[data-driver]')
      if (canvas) {
        canvas.dataset.driver = driver.skin
        canvas.dataset.lineup = driver.car
      }
    }
    room.querySelector('.backstretch').className = 'backstretch ' + mapClass(map)
  }
  const dialog = room.closest('dialog')
  const side = dir === 'prev' ? -1 : 1
  const multiple = !change || change === 'random'
  const selected = room.querySelector('.' + change)
  for (const [i, group] of room.querySelectorAll('.group').entries()) {
    if (!multiple && group !== selected) continue
    const image = group.querySelector('.miniature i')
    const artworkSide = i === 1 ? -1 : 1
    const x = side * artworkSide
    const delay = multiple ? i * 50 : 0
    enter(
      image,
      [
        {
          transform: `translate(${x * (multiple ? 24 : 13)}%,${i === 1 ? -7 : 7}%) rotate(${x * -8}deg) scale(.9)`,
          opacity: 0.63,
        },
        {
          transform: `translate(${x * -3}%,0) rotate(${x * 4}deg) scale(1.04)`,
          opacity: 1,
          offset: 0.6,
        },
        { transform: 'none' },
      ],
      multiple ? 405 : 275,
      delay
    )
    enter(
      group.querySelector('.lane-copy'),
      [
        { transform: `translateX(${side * 4}%)`, opacity: 0.75 },
        { transform: 'none', opacity: 1 },
      ],
      multiple ? 285 : 185,
      delay,
      settle
    )
    if (group === selected) equip(room, image.parentElement, side)
  }
  const rule = dialog.querySelector('.raceOptions .' + change)
  if (rule) {
    const value = rule.querySelector('.picked')
    enter(
      value,
      [
        { transform: 'scale(.94)' },
        { transform: 'scale(1.025)', offset: 0.68 },
        { transform: 'none' },
      ],
      210
    )
    enter(
      rule.querySelector('p'),
      [
        { opacity: 0.68, transform: 'translateY(.15em)' },
        { opacity: 1, transform: 'none' },
      ],
      195
    )
  }
}

const turnHint = key => `<small class="turnHint"><strong>360°</strong>
  <span>${key === 'skin' ? tr(words.mapDragDriver) : tr(words.mapDragKart)}</span><kbd>← Q/A</kbd><kbd>D →</kbd><span hidden>${tr(words.rightStick)}</span></small>`

// Consume each change on the studio clock, starting at the displayed angle
// even when the driver is still turning as the player grabs the model.
function turntable(exhibit, stage) {
  const document = exhibit.ownerDocument
  const { performance } = document.defaultView
  const canvas = stage.querySelector('canvas[data-driver],canvas[data-kart]')
  const padHint = stage.querySelector('.turnHint').lastElementChild
  const deadZone = 0.18
  let grab,
    velocity = 0,
    pending = 0,
    held = 0,
    last = 0,
    resting = 0
  const neutral = () => {
    canvas.aim = canvas.up = 0
  }
  const stop = () => {
    if (canvas.spin !== undefined) resting = performance.now()
    held = velocity = 0
  }
  const direction = (key) => (/^d$/i.test(key) ? 1 : /^[aq]$/i.test(key) ? -1 : 0)
  exhibit.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || grab) return
    const axis = direction(e.key)
    if (!axis) return
    e.preventDefault()
    stop()
    held = axis
    pending += axis * 0.2
  }
  exhibit.onkeyup = (e) => {
    if (held === direction(e.key)) held = 0
  }
  canvas.orbit = (now, pads, yaw) => {
    const dt = clamp((now - last) * 0.001, 0, 0.05)
    last = now
    let stick
    for (const pad of pads) {
      if (pad.mapping !== 'standard' || pad.axes.length < 4) continue
      stick = pad.axes[2]
      if (Math.abs(stick) > deadZone) break
    }
    const hide = stick === undefined
    if (padHint.hidden !== hide) padHint.hidden = hide
    if (!document.hasFocus()) return stop()
    if (grab || pending) {
      canvas.spin = (canvas.spin ?? yaw) + pending
      pending = 0
      resting = now
      return
    }
    const axis =
      held || (!hide && Math.sign(stick) * Math.max(0, (Math.abs(stick) - deadZone) / (1 - deadZone)))
    if (axis) {
      resting = now
      velocity = 0
      canvas.spin = (canvas.spin ?? yaw) + axis * 4.6 * dt
    } else if (canvas.spin !== undefined) {
      // Give a quick flick a short coast, then ease back by the shortest arc.
      if (Math.abs(velocity) > 0.04) {
        const fade = Math.exp(-8.5 * dt)
        canvas.spin += (velocity * (1 - fade)) / 8.5
        velocity *= fade
      } else if (now - resting > 3500) {
        const delta = mod(canvas.spin + Math.PI, turn) - Math.PI
        if (Math.abs(delta) > 0.001) canvas.spin -= delta * (1 - Math.exp(-6 * dt))
      }
    }
  }
  return {
    gaze(e) {
      if (e.pointerType === 'touch' || grab) return
      const box = canvas.getBoundingClientRect()
      canvas.aim = clamp((2 * (e.clientX - box.left)) / box.width - 1, -1, 1)
      canvas.up = clamp(1 - (2 * (e.clientY - box.top)) / box.height, -1, 1)
    },
    neutral,
    stop,
    grab(e, width) {
      neutral()
      stop()
      grab = { scale: turn / width, time: e.timeStamp, x: e.clientX }
    },
    drag(e) {
      const delta = (e.clientX - grab.x) * grab.scale
      if (!delta) return
      pending += delta
      const dt = Math.max(0.008, (e.timeStamp - grab.time) * 0.001)
      velocity += (clamp(delta / dt, -7, 7) - velocity) * (1 - Math.exp(-40 * dt))
      grab.x = e.clientX
      grab.time = e.timeStamp
    },
    release(e, dx) {
      if (
        e.type !== 'pointerup' ||
        Math.abs(dx) < 20 ||
        e.timeStamp - grab.time > 70 ||
        Math.abs(velocity) < 1.4
      )
        stop()
      resting = performance.now()
      grab = null
    },
  }
}

export function gallery(exhibit, key, current, names, circuit, options, seed, prepare) {
  const document = exhibit.ownerDocument
  const { performance } = document.defaultView
  const stage = exhibit.querySelector('.display')
  const models = exhibit.querySelectorAll('.model')
  const scene = document.createElement('div')
  scene.className = 'gallery-view'
  scene.setAttribute('aria-hidden', 'true')
  exhibit.prepend(scene)
  const charts = []
  let turn, drag, panorama, canvas, item, legend, accent, spareSky
  let active = -1,
    last = 0

  // The room stays put while the player changes driver or car. Crossfade
  // circuit panoramas underneath the controls, keeping at most two layers
  // even when a held direction is repeating faster than the animation.
  function backdrop(index, sign, rapid) {
    const old = scene.lastElementChild
    if (old && key !== 'circuit') return
    if (panorama) {
      // Finish the in-flight blend without a visible cut, then fade to
      // the latest selection. No intermediate backgrounds are queued.
      panorama.updatePlaybackRate(5)
      return
    }
    const next = document.createElement('div')
    next.className = 'cyclorama ' + mapClass(index)
    const world = routes[index]?.world
    if (world) {
      // Expose the whole sky once at selection, then reuse its backing
      // surface after the fade. Only the foreground model needs a clock.
      if (!spareSky) {
        spareSky = document.createElement('canvas')
        spareSky.width = 768
        spareSky.height = 432
      }
      const { width, height } = spareSky
      const view = { top: 0, bottom: height, v0: 0, v1: 1,
        span: height * horizonAspect, edge: width / 2, offset: 0 }
      paintHorizon(spareSky.getContext('2d'), world, skyLights[index], view, width, 0, 0, panoramaPanels)
      next.append(spareSky)
      spareSky = null
    }
    scene.append(next)
    panorama = enter(
      next,
      [
        {
          opacity: old ? 0 : 0.55,
          transform: rapid ? 'none' : `translateX(${sign * 2.5}%) scale(1.08)`,
        },
        { opacity: 1, transform: 'none' },
      ],
      rapid ? 140 : 395,
      0,
      settle
    )
    panorama.onfinish = () => {
      spareSky ??= old?.firstElementChild
      old?.remove()
      panorama = null
      if (key === 'circuit' && index !== active && scene.isConnected) backdrop(active, sign, true)
    }
  }

  function inspect(index) {
    if (index === active) return
    // A held tap belongs to its original choice. Switching by pad or
    // keyboard during the gesture must not confirm the next model.
    if (drag) drag.stale = true
    const opening = active < 0
    const delta = index - active
    const sign = opening ? 1 : Math.sign(Math.abs(delta) > models.length / 2 ? -delta : delta)
    const now = performance.now()
    const rapid = !opening && now - last < rapidMs
    last = now
    if (active >= 0) models[active].classList.remove('inspect')
    models[index].classList.add('inspect')
    active = index
    const map = key === 'circuit' ? index : circuit
    const facts = key === 'circuit' && courseFacts(index, options.laps)
    const stat = key === 'car' ? speed(index, options.power) : facts?.distances
    if (key === 'circuit') stage.className = 'display ' + mapClass(index)
    else stage.style.setProperty('--tone', colorsFor[key][index])
    backdrop(map, sign, rapid)
    // Keep one turntable for the entire gallery. Holding a stick, dragging
    // or comparing karts at an angle works while another mesh is building.
    if (opening) {
      stage.innerHTML = (key === 'circuit' ? '<div></div>' : artwork(key, index)) +
        '<div class="legend"><span></span><b></b>' +
        (key === 'circuit' ? '<small class="course-grade"></small>' : '') + '<p></p>' +
        (key === 'circuit' ? '' : turnHint(key)) + '</div>'
      legend = stage.querySelector('.legend')
      if (key !== 'circuit') {
        item = stage.querySelector('.miniature')
        const image = item.querySelector('i')
        if (key === 'car') image.innerHTML = '<canvas width="1" height="1" data-kart></canvas>'
        else item.onpointerenter = () => respond(item)
        canvas = image.querySelector('canvas')
        turn = turntable(exhibit, stage)
      }
    }
    legend.firstElementChild.textContent =
      String(index + 1).padStart(2, '0') + ' / ' + String(names.length).padStart(2, '0') +
      (stat ? '   ·   ' + stat : '')
    legend.querySelector('b').textContent = names[index]
    legend.querySelector('p').textContent = traits[key][index]
    if (key === 'circuit') {
      legend.querySelector('.course-grade').innerHTML = facts?.profile ?? ''
      if (facts) prepare?.(index)
      // Keep each inspected chart only for this visit. Returning to a
      // circuit preserves its chosen lap and skips reparsing the paths.
      if (charts[index]) {
        stage.firstElementChild.remove()
        stage.prepend(charts[index])
      } else {
        stage.firstElementChild.outerHTML = courseMapDetails(index, seed, options)
        charts[index] = stage.firstElementChild
        bindCourseMap(stage, index, seed, options)
      }
      // The lap diagrams remember their selected forecasts. Move a
      // single canvas between them instead of retaining a frame per map.
      const world = routes[index]?.world
      if (world) {
        canvas ??= document.createElement('canvas')
        canvas.setAttribute('aria-hidden', 'true')
        canvas.dataset.landmark = world
        stage.firstElementChild.prepend(canvas)
      }
    } else {
      item.className = 'miniature pos' + index
      item.style.setProperty('--index', index)
      item.style.setProperty('--tone', colorsFor[key][index])
      if (key === 'skin') {
        canvas.parentElement.className = 'persona pos' + index
        canvas.dataset.driver = index
      } else {
        if (opening) canvas.dataset.kart = index
        canvas.requested = index
      }
      // Trigger the accent on the first painted frame, never on the
      // outgoing model. Repeated input only replaces this pending cue.
      canvas.reveal = () => {
        canvas.reveal = null
        accent?.cancel()
        accent = enter(canvas.parentElement,
          [{ opacity: rapid ? 0.92 : 0.75,
             transform: `translateX(${sign * (rapid ? 2 : opening ? 11 : 6)}%) scale(${rapid ? .99 : .94})` },
           { opacity: 1, transform: 'none' }],
          rapid ? 115 : opening ? 345 : 220, 0, settle)
      }
    }
    if (rapid) return
    enter(
      legend,
      [
        { opacity: 0.78, transform: `translateX(${sign * 3}%)` },
        { opacity: 1, transform: 'none' },
      ],
      195,
      0,
      settle
    )
  }
  inspect(current)
  exhibit.addEventListener('focusin', (event) => {
    const card = event.target.closest('.model')
    if (card) inspect(+card.dataset.index)
  })
  exhibit.onpointermove = (event) => {
    if (event.pointerType !== 'mouse') return
    const card = event.target.closest('.model')
    if (card && card !== document.activeElement) card.focus({ preventScroll: true })
  }
  if (turn) {
    models[current].focus({ preventScroll: true })
    exhibit.addEventListener('focusout', () => turn.stop())
    stage.onpointerleave = () => turn.neutral()
  }
  function move(e) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > drag.slop) drag.moved = true
    if (drag.moved && !drag.stale) drag.turn?.drag(e)
  }
  stage.onpointermove = (e) => {
    if (!drag) turn?.gaze(e)
    else if (e.pointerId === drag.id) move(e)
  }
  // Commit on the browser's click. Closing on pointerup can deliver
  // that click to a different control underneath on a touch screen.
  let tap
  stage.onclick = (event) => {
    if (event.detail && tap === active && !event.target.closest('button')) models[active].click()
    tap = undefined
  }
  stage.onpointerdown = (e) => {
    tap = undefined
    if (drag) {
      if (e.pointerId !== drag.id) drag.moved = true
      return
    }
    if (!e.isPrimary || e.button || e.target.closest('.lap-strip')) return
    const target = e.target.closest('.turnHint')
      ? null
      : e.target.closest('.miniature,.legend,.lap-preview')
    const spin = target?.matches('.miniature') ? turn : null
    if (turn) {
      e.preventDefault()
      models[active].focus({ preventScroll: true })
      spin?.grab(e, target.getBoundingClientRect().width)
    }
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      target,
      turn: spin,
      slop: e.pointerType === 'touch' ? 10 : 6,
    }
    stage.setPointerCapture(e.pointerId)
  }
  stage.onpointerup =
    stage.onpointercancel =
    stage.onlostpointercapture =
      (e) => {
        if (!drag || e.pointerId !== drag.id) return
        if (e.type === 'pointerup') move(e)
        const { x, y, target, moved, stale, turn: spin } = drag
        drag = null
        const dx = e.clientX - x,
          dy = e.clientY - y
        spin?.release(e, dx)
        if (stale || e.type !== 'pointerup' || (target && !target.isConnected)) return
        if (!spin && Math.abs(dx) > Math.max(25, Math.abs(dy)))
          models[mod(active + (dx > 0 ? -1 : 1), models.length)].focus()
        else if (target && !moved) tap = active
      }
}
