import { instance } from './instance.js'
import { strikeRate, strikeSeconds, strikes } from './recordings.js'

// Warm the encoded bytes while waiting for a gesture. Decoded AudioBuffers
// can be shared by every seat and reused after a device/context change.
export function recording(window, signal, path, prepare) {
  let request, decoded
  function warm() {
    return request ??= window.fetch(path, { signal })
      .then(response => response.ok ? response.arrayBuffer() : null)
      .catch(() => null)
  }
  async function read(ctx) {
    const bytes = await warm()
    if (!bytes || signal.aborted) return null
    // decodeAudioData takes ownership of the bytes. No encoded copy is needed.
    const buffer = await ctx.decodeAudioData(bytes)
    if (signal.aborted) return null
    return prepare ? prepare(ctx, buffer) : buffer
  }
  return { warm, decode: ctx => (decoded ??= read(ctx).catch(() => null)) }
}

const automation = Symbol('automation')
const startLevel = () => ({ value: Infinity })
export function target(param, value, time, lag, tolerance = 0.0002) {
  const previous = instance(param, automation, startLevel)
  if (Math.abs(previous.value - value) <= tolerance) return
  param.setTargetAtTime(value, time, lag)
  previous.value = value
}

// Crossfade the continuation over the first few cycles. Work in seconds
// so the loop stays sample-aligned on phones and 48 kHz desktops alike.
export function loopSlice(ctx, bank, offset, length, overlap) {
  const rate = bank.sampleRate
  const buffer = ctx.createBuffer(1, Math.round(length * rate), rate)
  const data = buffer.getChannelData(0)
  const start = Math.round(offset * rate)
  const samples = bank.getChannelData(0)
  data.set(samples.subarray(start, start + data.length))
  const fade = Math.round(overlap * rate)
  for (let i = 0; i < fade; i++)
    data[i] += (samples[start + data.length + i] - data[i]) * (1 - i / fade)
  return buffer
}

function gain(ctx, output, level = 1) {
  const node = ctx.createGain()
  node.gain.value = level
  if (output) node.connect(output)
  return node
}

function treble(ctx, output, frequency, level = 0) {
  const filter = ctx.createBiquadFilter()
  filter.type = 'highshelf'
  filter.frequency.value = frequency
  filter.gain.value = level
  filter.connect(output)
  return filter
}

// Filtered reflections fade with each bounce. There is no feedback,
// so muting the game never leaves a live delay loop on a mobile device.
function room(ctx, input, output, times, tone) {
  const send = ctx.createBiquadFilter()
  send.type = 'lowpass'
  send.frequency.value = tone
  input.connect(send)
  const wet = gain(ctx, output, 0)
  for (const [i, time] of times.entries()) {
    // A whole-frame tap needs one spare sample. Retain the interpolation
    // ring for fractional taps to keep their sub-frame phase intact.
    const rate = ctx.sampleRate
    const delay = ctx.createDelay(Number.isInteger(time * rate) ? time + 1 / rate : 0.4)
    delay.delayTime.value = time
    const pan = ctx.createStereoPanner()
    pan.pan.value = i % 2 ? 0.46 : -0.46
    send
      .connect(delay)
      .connect(pan)
      .connect(gain(ctx, wet, 0.58 ** i))
  }
  return wet.gain
}

// The same low-cost filtered source handles gusts, spray, rubber and grit.
// Long layers drift in pitch and intensity while one-shots use a fresh
// phase of the shared buffer for each impact.
function loop(ctx, buffer, out, filtered) {
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = true
  const volume = gain(ctx, out, 0)
  let filter
  if (filtered) {
    filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    source.connect(filter).connect(volume)
  } else source.connect(volume)
  return { source, filter, gain: volume.gain }
}

export function sustain(ctx, buffer, output, offset, tail, filtered = false) {
  const { source, filter, gain } = loop(ctx, buffer, output, filtered)
  source.start(ctx.currentTime, offset)
  return {
    filter,
    gain,
    rate: source.playbackRate,
    stop() {
      const now = ctx.currentTime
      gain.setTargetAtTime(0, now, 0.015)
      source.stop(now + tail)
    },
  }
}

const swells = Symbol('swells')
const emptyLoops = () => []
const pitchRate = (id, key) => 2 ** ((key - strikes[id].pitch) / 12)

function desk(ctx, output, getBank, noise, random, spread = false) {
  const channels = spread
    ? strikes.map(({ pan }) => {
        if (!pan) return output
        const node = ctx.createStereoPanner()
        node.pan.value = pan
        node.connect(output)
        return node
      })
    : null

  const playing = new Map()
  const ended = event => playing.delete(event.target)
  function register(source, amp, until) {
    playing.set(source, { amp, until })
    source.onended = ended
  }
  function stop() {
    const now = ctx.currentTime
    for (const [source, { amp, until }] of playing) {
      source.onended = null
      if (until <= now + 0.048) continue
      amp.cancelScheduledValues(now)
      amp.setTargetAtTime(0, now, 0.008)
      source.stop(now + 0.048)
    }
    playing.clear()
  }

  // The bank owns its loops across device changes.
  function swell(id, key, volume, delay, duration) {
    const bank = getBank()
    if (!bank) return hit(id, key, volume, delay)
    const loops = instance(bank, swells, emptyLoops)
    if (!loops[id]) {
      const { offset, frames } = strikes[id]
      loops[id] = loopSlice(ctx, bank, id * strikeSeconds + offset / strikeRate, frames / strikeRate, 0.02)
    }
    const start = ctx.currentTime + delay
    const source = ctx.createBufferSource()
    source.buffer = loops[id]
    source.loop = true
    const rate = pitchRate(id, key)
    source.playbackRate.setValueAtTime(rate * 0.994, start)
    source.playbackRate.linearRampToValueAtTime(rate, start + duration * 0.19)
    const filter = ctx.createBiquadFilter()
    filter.frequency.value = strikes[id].tone
    const level = gain(ctx, channels[id], 0)
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(volume, start + duration * 0.21)
    level.gain.linearRampToValueAtTime(volume * 0.73, start + duration * 0.7)
    level.gain.linearRampToValueAtTime(0, start + duration)
    source.connect(filter).connect(level)
    source.start(start)
    source.stop(start + duration + 0.01)
    register(source, level.gain, start + duration + 0.01)
  }
  function hit(id, key, volume, delay = 0, gate = 0.62, bend = 0) {
    const bank = getBank()
    if (!bank && !strikes[id].pitch) return burst(500 + id * 200, 420, 0.12, volume * 0.46, delay)
    const start = ctx.currentTime + delay
    const envelope = gain(ctx, channels?.[id] ?? output, volume)
    if (!bank) {
      // Only a missing sample bank uses pitched oscillators.
      const source = ctx.createOscillator()
      source.frequency.value = 440 * 2 ** ((key - 69) / 12)
      envelope.gain.setValueAtTime(0.0001, start)
      envelope.gain.linearRampToValueAtTime(volume * 0.46, start + 0.008)
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.28)
      source.connect(envelope)
      source.start(start)
      source.stop(start + 0.29)
      register(source, envelope.gain, start + 0.29)
      return
    }
    const source = ctx.createBufferSource()
    source.buffer = bank
    const rate = pitchRate(id, key)
    source.playbackRate.setValueAtTime(rate, start)
    if (bend)
      source.playbackRate.exponentialRampToValueAtTime(rate * 2 ** (bend / 12), start + gate * 0.88)
    envelope.gain.setTargetAtTime(0, start + gate, 0.033)
    source.connect(envelope)
    source.start(start, id * strikeSeconds, strikeSeconds - 0.01)
    register(source, envelope.gain, start + gate + 0.19)
  }

  function burst(hz, end, duration, volume, delay = 0, attack = 0.012, q = 1.1, side = 0) {
    let bus = output
    if (side) {
      bus = ctx.createStereoPanner()
      bus.pan.value = side
      bus.connect(output)
    }
    const { source, filter, gain } = loop(ctx, noise, bus, true)
    const start = ctx.currentTime + delay
    filter.Q.value = q
    filter.frequency.setValueAtTime(hz, start)
    filter.frequency.exponentialRampToValueAtTime(end, start + duration)
    gain.setValueAtTime(0.00001, start)
    gain.linearRampToValueAtTime(volume, start + attack)
    gain.exponentialRampToValueAtTime(0.00001, start + duration)
    source.start(start, random() * noise.duration)
    source.stop(start + duration + 0.01)
    register(source, gain, start + duration + 0.01)
  }
  return { hit, swell, burst, stop }
}

// A stereo stage with one bus per seat. All sound travels through the
// same master and limiter, including the delayed room reflections.
export function stage(ctx, master, getBank, levels, random) {
  const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 2.77), ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1
  // Faders precede each driver's shared room, pan and underwater filter.
  // Scene automation stays separate so it cannot overwrite a saved level.
  const faders = []
  function fader(bus, output) {
    const control = { bus, node: gain(ctx, output, levels[bus]) }
    faders.push(control)
    return control
  }
  function voice(bus, output) {
    const control = fader(bus, output)
    const channel = desk(ctx, control.node, getBank, noise, random)
    control.stop = channel.stop
    return channel
  }
  function cues(output) {
    return { effects: voice('effects', output), item: voice('item', output) }
  }
  const score = treble(ctx, fader('music', master).node, 1460)
  const music = gain(ctx, score)
  const orchestra = desk(ctx, music, getBank, noise, random, true)
  const hall = room(ctx, music, score, [0.027, 0.049, 0.094], 3700)
  const effects = treble(ctx, master, 5330, -4.7)
  const preview = desk(ctx, master, getBank, noise, random)
  return {
    direct: { ...cues(effects), menu: voice('menu', effects) },
    orchestra,
    music: music.gain,
    presence: score.gain,
    hall,
    preview,
    adjust(next) {
      for (const { bus, node, stop } of faders) {
        if (levels[bus] !== next[bus]) target(node.gain, next[bus], ctx.currentTime, 0.013)
        if (!next[bus] || !next.master) stop?.()
      }
      if (!next.master) preview.stop()
      levels = next
    },
    seat() {
      const pan = ctx.createStereoPanner()
      // Local routing keeps the other driver's tyres and engine clear
      // when one player dives under the waterline in split screen.
      const waterline = treble(ctx, effects, 975)
      pan.connect(waterline)
      const send = gain(ctx, pan)
      const walls = room(ctx, send, pan, [0.033, 0.062, 0.119, 0.19], 3100)
      const air = fader('ambience', send).node
      function layer(offset) {
        const stereo = ctx.createStereoPanner()
        stereo.connect(air)
        const { filter, gain, rate: pitch, stop } = sustain(ctx, noise, stereo, offset, 0.11, true)
        return {
          set(hz, q, level, x, rate) {
            const now = ctx.currentTime
            target(filter.frequency, hz, now, 0.067, 1)
            target(filter.Q, q, now, 0.101)
            target(gain, level, now, 0.048)
            target(stereo.pan, x, now, 0.079, 0.002)
            target(pitch, rate, now, 0.1, 0.002)
          },
          stop,
        }
      }
      // StereoPanner folds an already stereo bus toward one ear. Give
      // one-shots headroom when both seats collect a row at once.
      const accents = gain(ctx, send, 0.79)
      const channels = {
        ...cues(accents),
        ambience: voice('ambience', accents),
        // Continuous engine loops use their own split-screen attenuation.
        engine: { ...voice('engine', accents), output: fader('engine', send).node },
      }
      return {
        ...channels,
        stop() {
          for (const channel of Object.values(channels)) channel.stop()
        },
        pan: pan.pan,
        presence: waterline.gain,
        volume: accents.gain,
        walls,
        layer,
      }
    },
  }
}
