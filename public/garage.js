import { buildShell, garageModel, lamp, reach } from './garage-model.js'
import { designs } from './bodywork.js'
import { rally } from './vehicle.js'
import { seatFrame, studioFrame, transform } from './joints.js'
import { smooth, sides as pair, tau } from './math.js'
import { resizeCanvas } from './programs.js'
import { chassisLift, frontTrack, rearTrack, frontAxle, rearAxle } from './chassis.js'

export { buildShell, garageModel }

const { sin } = Math

// The garage and the loading stage share a cap on CPU raster work.
export const kartLimit = (painter, size) => painter ? size : Math.min(384, size)

export function kartView(car, angle, t, occupied = false) {
  const yaw = angle - 0.628
  const pitch = occupied ? 0.153 + 0.019 * sin(t) : 0.363 + 0.048 * sin(t * 1.26)
  const bones = new Float32Array(studioFrame(yaw, occupied ? -1.31 : -0.778, 9, pitch))
  const zoom = car === 6 ? 3.18 : car === 11 ? 3.23 : car === 2 || car === 10 ? 3.36 : 3.48
  if (!occupied) return { bones, zoom }
  const lift = chassisLift(car)
  const seat = seatFrame((x, y, z) => transform(bones, [x, y + lift, z]))
  return { bones, zoom: zoom * 0.95, seat, yaw }
}

export function createGarage({ window, cast, raster }) {
  const { document } = window
  const { requestKart } = cast
  const stages = new WeakMap()
  let deck, displayed

  let contact
  const flares = new Map()

  function disk(hue) {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    const col = hue ? '#' + hue.toString(16).padStart(6, '0') : '#03071a'
    g.addColorStop(0, hue ? 'white' : col)
    g.addColorStop(0.21, col + (hue ? '77' : 'f5'))
    g.addColorStop(0.48, col + (hue ? '2e' : '93'))
    g.addColorStop(1, col + '00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    return c
  }

  // Ground the wheels relative to the same projected contact patches that
  // the race renderer uses. A broad occlusion pool closes the underbody.
  function platform(car) {
    if (displayed === car) return deck
    if (!deck) {
      deck = document.createElement('canvas')
      deck.width = 736
      deck.height = 326
    }
    displayed = car
    const ctx = deck.getContext('2d')
    ctx.clearRect(0, 0, deck.width, deck.height)
    const fill = ctx.createLinearGradient(0, 0, 0, 326)
    fill.addColorStop(0, '#6192c5')
    fill.addColorStop(0.24, '#223861')
    fill.addColorStop(0.76, '#182a4a')
    fill.addColorStop(1, '#5380bf')
    function plate(y, hue, outer) {
      ctx.beginPath()
      ctx.ellipse(368, y, 365, 141, 0, 0, tau)
      ctx.fillStyle = hue
      ctx.fill()
      ctx.strokeStyle = outer
      ctx.lineWidth = 3
      ctx.stroke()
    }
    const trim = '#' + lamp[car].toString(16).padStart(6, '0')
    plate(179, '#081534', '#061333')
    plate(171, '#254481', '#387bba')
    plate(163, '#0f1b35', trim)
    plate(144, fill, '#d5e9fc')
    ctx.beginPath()
    ctx.ellipse(368, 144, 344, 132, 0, 0, tau)
    ctx.strokeStyle = trim + '93'
    ctx.stroke()
    return deck
  }
  function ground(canvas, b, car, lens) {
    const ctx = canvas.getContext('2d'),
      n = canvas.width * 0.5
    const diskShadow = (contact ??= disk())
    function draw(x, y, z, width, h, alpha, img = diskShadow) {
      const d = b[2] * x + b[6] * y + b[10] * z + b[14]
      const k = (lens * n) / d
      const cx = n + k * (b[0] * x + b[4] * y + b[8] * z + b[12])
      const cy = n - k * (b[1] * x + b[5] * y + b[9] * z + b[13])
      ctx.globalAlpha = alpha
      ctx.drawImage(img, cx - k * width, cy - k * h, 2 * k * width, 2 * k * h)
    }
    ctx.save()
    ctx.globalCompositeOperation = 'destination-over'
    for (const z of [-0.64, 0.35, 1.16]) draw(0, 0, z, 1.986, 0.48, 0.783)
    for (const side of pair) {
      draw(side * frontTrack, 0, frontAxle(car), 0.732, 0.18, 0.97)
      draw(side * rearTrack, 0, rearAxle, 0.765, 0.198, 0.98)
    }
    const face = -b[10]
    const facing = Math.abs(face)
    if (facing > 0.31) {
      ctx.globalCompositeOperation = 'lighter'
      const truck = rally(car) && !designs[car]
      const color = face < 0 ? 0xff250b : lamp[car]
      if (!flares.has(color)) flares.set(color, disk(color))
      const img = flares.get(color)
      for (const s of pair) {
        const [x, y, z] = designs[car] ? (face < 0 ? designs[car].tail : designs[car].head) :
          face < 0
            ? [0.686, 0.79, -1.446]
            : truck
              ? [0.411, 0.876, reach[car] + 0.254]
              : car === 4
                ? [0.75, 0.34, 2.07]
                : [car === 0 ? 0.631 : 0.601, 0.67, reach[car] - 0.17]
        const f = (facing - 0.31) * 0.58 * smooth(0.964 - 2.1 * b[2] * s)
        draw(x * s, y + chassisLift(car), z, 0.384, 0.279, f, img)
        if (truck && face > 0) draw(s * 0.354, 2.105 + chassisLift(car), -0.311, 0.296, 0.286, f, img)
      }
    }
    // Perspective projection of a level circular plinth. Its near lip and
    // wheel contacts remain coplanar at every elevation of the camera.
    const z = b[14],
      h = -b[13],
      c = b[5],
      s = -b[6]
    const r = 8.16 / lens,
      k = lens * n,
      a = z * z - (r * c) ** 2
    const y = n + (k * (z * h + s * c * r * r)) / a
    const rx = (k * r) / Math.sqrt(a),
      ry = (k * r * (c * h + s * z)) / a
    ctx.globalCompositeOperation = 'destination-over'
    ctx.globalAlpha = 0.939
    ctx.drawImage(platform(car), n - rx, y - ry, 2 * rx, (ry * 326) / 141)
    ctx.restore()
  }

  function garageFrame(canvas, now, pads, painter, size, light) {
    const requested = canvas.requested ?? +canvas.dataset.kart
    let state = stages.get(canvas)
    if (!state) {
      state = { start: now, angle: 0, last: -Infinity }
      stages.set(canvas, state)
    }
    // Continue rotating the current kart while its successor is being built.
    let car = requested
    let asset = requestKart(car, garageModel)
    if (!asset && state.ready) {
      car = state.car
      asset = requestKart(car, garageModel)
    }
    canvas.orbit?.(now, pads, state.angle)
    if (!asset) {
      if (!state.loading) {
        canvas.classList.add('loading')
        state.loading = true
      }
      state.start = now
      return
    }
    const n = Math.min(
      kartLimit(painter, size),
      Math.ceil(canvas.closest('.miniature').clientWidth * window.devicePixelRatio * 1.66)
    )
    if (!n) return
    if (
      state.car === car && canvas.width === n &&
      state.gpu === !!painter &&
      now - state.last < (painter ? 15 : 40)
    )
      return
    resizeCanvas(canvas, n)
    state.car = car
    state.gpu = !!painter
    state.last = now
    const t = (now - state.start) * 0.001
    const angle = canvas.spin ??
      (0.55 * (1 - smooth(t / 0.77)) + 0.17 * sin(t * 1.12) + tau * smooth((t - 1.42) / 6.2))
    state.angle = angle
    const { bones, zoom } = kartView(car, angle, t)
    const lens = [zoom, zoom, 0, 0]
    if (!painter?.(canvas, { asset, bones, alpha: 1 }, lens)) raster(canvas, asset, bones, lens, light)
    ground(canvas, bones, car, lens[0])
    if (requested === car) {
      if (+canvas.dataset.kart !== car) canvas.dataset.kart = car
      canvas.reveal?.()
    }
    if (!state.ready) {
      canvas.classList.add('shaded')
      state.ready = true
    }
  }

  const raceShell = (car, detail) => cast.requestShell(car, detail, buildShell)
  return { garageFrame, raceShell, ground }
}
