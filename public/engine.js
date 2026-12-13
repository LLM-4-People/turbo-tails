import { enginePath, engineLoops, engineRate } from './recordings.js'
import { loopSlice, recording, sustain, target } from './soundstage.js'
import { samePath, junction, channel } from './branches.js'
import { clamp, roadHalfWidth, powerScale, forwardSpeed, hoverHeight } from './track.js'

const earshot = 38

// Upshift speeds in m/s, exhaust pitch and intake brightness for each kart.
const motors = [
  { gears: [15, 27, 41, 57, 82], pitch: 1.04, tone: 1380 }, // Sprint
  { gears: [20, 34, 48, 64, 82], pitch: 0.94, tone: 960 }, // Mirage
  { gears: [21, 37, 56, 82], pitch: 0.8, tone: 790 }, // Titan
  { gears: [17, 32, 45, 61, 82], pitch: 1.16, tone: 1080 }, // Volt
  { gears: [16, 29, 42, 56, 70, 86], pitch: 1.11, tone: 1550 }, // Comète
  { gears: [14, 25, 38, 53, 74], pitch: 1.21, tone: 1200 }, // Écume
  { gears: [24, 40, 59, 80], pitch: 0.73, tone: 650 }, // Bison
  { gears: [18, 32, 45, 59, 73, 89], pitch: 0.89, tone: 1620 }, // Spectre
  { gears: [21, 36, 51, 67, 84], pitch: 1.09, tone: 1750 }, // Mistral
  { gears: [13, 24, 36, 49, 63, 78], pitch: 1.24, tone: 1130 }, // Luciole
  { gears: [16, 31, 47, 63, 80], pitch: 0.84, tone: 730 }, // Dune
  { gears: [23, 39, 55, 72, 82], pitch: 0.98, tone: 1230 }, // Raie
]

export function engineRecording(window, signal) {
  return recording(window, signal, enginePath, (ctx, bank) =>
    engineLoops.map(({ offset, frames }) =>
      loopSlice(ctx, bank, offset, frames / engineRate, 0.025)
    )
  )
}

export function createEngine(ctx, samples) {
  let clips
  samples.decode(ctx).then(buffer => {
    clips = buffer
  })

  function loop(buffer, destination, offset) {
    const { rate: pitch, gain, stop } = sustain(ctx, buffer, destination, offset, 0.12)
    return {
      sound(rate, volume, attack = 0.038) {
        const now = ctx.currentTime
        target(pitch, rate, now, 0.051, 0.001)
        target(gain, volume, now, attack)
      },
      stop,
    }
  }

  // The sample pair is shared. Each seat needs its own gearbox and mixer.
  return function voice(seat) {
    const { output } = seat
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = -2
    filter.connect(output)
    const neighbor = ctx.createBiquadFilter()
    neighbor.type = 'lowpass'
    const stereo = ctx.createStereoPanner()
    neighbor.connect(stereo).connect(output)
    let low, high, other, gear, last, lag, shifted, up, driven, rival

    let lastGap,
      lastTick,
      wakeAt = -Infinity
    function silence() {
      wakeAt = -Infinity
      if (low) {
        low.stop()
        high.stop()
        low = high = null
      }
      if (other) {
        other.stop()
        other = rival = null
      }
    }

    // Spend one voice on the closest rival, including one approaching
    // from behind. Keep other routes acoustically separate at crossovers.
    function nearest(w, p, level, playback, immersion) {
      let best = earshot ** 2,
        opponent,
        side,
        along,
        lift,
        nearestSquared
      const fork = p.route && junction(w.track, p.d)
      const width = roadHalfWidth * (fork ? channel(fork, p.d, p.route).scale : 1)
      const height = hoverHeight(p) + p.altitude
      for (const q of w.players) {
        if (p === q || q.finish || q.v < 7 || !samePath(p, q)) continue
        const x = width * (q.x - p.x)
        const z = q.d - p.d
        const y = hoverHeight(q) + q.altitude - height
        const squared = x * x + z * z + y * y
        // Keep the current voice in a tight pack until another racer
        // is appreciably closer. Never jump timbres at every frame.
        const score = squared * (q.id === rival ? 0.8 : 1)
        if (squared < earshot ** 2 && score < best) {
          best = score
          nearestSquared = squared
          opponent = q
          side = x
          along = z
          lift = y
        }
      }
      if (!opponent) {
        if (other) other.stop()
        other = rival = null
        return
      }
      const distance = Math.max(1, Math.sqrt(nearestSquared))
      if (!other) other = loop(clips[1], neighbor, 0.63)
      const { pitch, tone } = motors[opponent.car]
      // Project each velocity toward the other car, including a slide
      // across the listener. Parallel karts have no Doppler shift.
      const x = side / distance,
        z = along / distance,
        y = lift / distance
      const ahead = forwardSpeed(p),
        away = forwardSpeed(opponent)
      const listener = ahead * z + width * p.lateral * x + p.climb * y
      const source = away * z + width * opponent.lateral * x + opponent.climb * y
      // The same pass has a much smaller pitch swing beneath the surface.
      const speed = 343 + immersion * 1140
      const doppler = clamp((speed + listener) / (speed + source), 0.71, 1.39)
      const rush = clamp(
        Math.hypot(ahead - away, width * (p.lateral - opponent.lateral), p.climb - opponent.climb) /
          34,
        0,
        1
      )
      const near = 1 - distance / earshot
      const fast = clamp(opponent.v / 56, 0, 1)
      const rate = playback * pitch * (0.76 + 0.7 * fast) * doppler
      const levelAtEar = (0.108 + 0.172 * rush) * near * near * (0.45 + 0.55 * fast) * level
      const now = ctx.currentTime
      // The passing car's wake arrives a beat after the intake. Sample a
      // real crossing of the listener's axle, ignoring route switches,
      // rolled-back snapshots and cars travelling side by side.
      const pan = clamp(1.38 * x, -0.88, 0.88)
      if (
        rival === opponent.id &&
        along < 0 !== lastGap < 0 &&
        w.tick > lastTick &&
        w.tick - lastTick < 9 &&
        (along - lastGap) * (away - ahead) > 0 &&
        Math.abs(away - ahead) > 10 &&
        distance < 10 &&
        now > wakeAt
      ) {
        const pulse = Math.min(1, (10 - distance) / 6) * rush * level * playback
        seat.burst((2220 + 750 * rush) * playback, 285, 0.59, 0.254 * pulse, 0.013, 0.045, 0.84, pan)
        wakeAt = now + 0.36
      }
      lastTick = w.tick
      lastGap = along
      rival = opponent.id
      target(stereo.pan, pan, now, 0.038, 0.003)
      target(
        neighbor.frequency,
        (375 + tone * near * (0.88 + 0.24 * z)) * (1 - 0.68 * immersion),
        now,
        0.055,
        2
      )
      other.sound(rate, levelAtEar, 0.037)
    }

    function drive(w, p, scene, gain, playback) {
      if (!clips || p.rescue) return silence()
      const now = ctx.currentTime
      const { gears, pitch, tone } = motors[p.car]
      const power = powerScale[w.power]
      const {
        flight,
        water,
        scrub,
        wing = Number(flight),
        trim = 0,
        immersion = 0,
        pressure = 0,
      } = scene
      const coupled = scene.rolling
      if (!low) {
        low = loop(clips[0], filter, p.id * 0.13)
        high = loop(clips[1], filter, p.id * 0.077)
        gear = 0
        lag = p.v
        driven = false
        shifted = -1
        last = now
      }
      // Hold the selected gear through a jump. Reselect silently while
      // the wheels are folded, or on returning from pause or rescue.
      const speed = p.v / power
      const prev = gear
      if (!p.jump || now === last) {
        while (gear < gears.length - 1 && speed > gears[gear]) gear++
        while (gear && speed < gears[gear - 1] * 0.74) gear--
      }
      if (gear !== prev && coupled && driven && !p.stun && now - shifted > 0.17) {
        up = gear > prev
        shifted = now
        if (up) seat.hit(11, -13 + gear, (0.084 + 0.053 * pitch) * playback, 0.025, 0.045, -7)
      }
      driven = coupled
      const age = (now - shifted) * playback
      const clutch = up ? clamp((age - 0.022) / 0.13, 0, 1) : 1
      const blip = up ? 0 : Math.max(0, 1 - age / 0.17) ** 2
      // Estimate load from measured acceleration, including network
      // races. Heavy braking cuts injection even if boost remains.
      lag += (p.v - lag) * (1 - Math.exp((last - now) / 0.14))
      last = now
      const pace = Math.min(p.v / 12, 1)
      const load = p.stun
        ? 0
        : (1 - p.brake) * clamp(pace * 0.34 + (p.v - lag) / 2.8 + 0.19 * scrub, 0, 1)
      const pull = load * clutch
      const slip = scrub * (3 + p.slide * 4) * (1 - p.brake)
      const wave = water ? clamp(5.2 * p.heaveRate + 19 * p.heave, -3.2, 3.2) : 0
      const ratio = !coupled && (flight || water) ? speed / 60 : speed / gears[gear]
      const breath = Math.sin(0.083 * w.tick + Math.sin(0.039 * w.tick + p.car) + 0.016 * p.d)
      const rev =
        37 +
        28 * Math.min(1.21, ratio) ** 1.5 +
        pull * 8 +
        blip * 8 +
        breath * (1.12 - 0.62 * pace) +
        slip +
        wave +
        6 * trim +
        (p.jump ? 8 : p.boost ? 5 : 0)
      const rpm = playback * pitch * rev * (1 + 0.12 * (power - 1))
      const level = gain * (p.stun ? 0.3 : 1) * (0.5 + clutch * 0.5)
      // Match the 49 Hz and 85 Hz recordings one octave apart. In flight
      // spin down the exhaust and pitch up the high intake like a turbine.
      low.sound(
        (rpm / 49.2) * (1 - 0.16 * immersion),
        level * (0.096 + 0.04 * pace + 0.066 * pull) * (flight ? 1 - 0.84 * wing : p.jump ? 0.66 : 1)
      )
      high.sound(
        ((2 * rpm) / 85) * (1 + 0.38 * wing - 0.08 * immersion),
        level * (0.04 * pace + 0.22 * pull + 0.066 * blip) * (1 - 0.49 * wing)
      )
      const surface = p.terrain === 1 ? 0.7 : (1 + 0.44 * wing) / (1 + 1.75 * pressure)
      target(filter.frequency, surface * (420 + tone * (pull + 0.24 * blip) + 28 * slip), now, 0.06, 2)
      nearest(w, p, gain, playback, immersion)
    }
    return { drive, silence }
  }
}
