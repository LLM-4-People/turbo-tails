import { createAudio } from '../public/audio.js'
import { strikeSeconds } from '../public/recordings.js'

// Let tests place the device unlock, bank decode and preview timer in any
// order. Browser checks separately measure the resulting stereo signal.
export function audioFixture(t, { decode, activation } = {}) {
  let now = 0
  const notes = [], timers = new Set()
  const param = () => ({
    setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
  })
  const node = () => ({
    frequency: param(), gain: param(), pan: param(), playbackRate: param(),
    delayTime: {}, threshold: {}, knee: {}, ratio: {}, Q: {},
    connect(out) { return out }, disconnect() {},
    start(time, offset, duration) {
      if (duration) notes.push({ time, slot: offset / strikeSeconds, source: this })
    },
    stop(time) { this.stopped = time },
  })
  class AudioContext {
    state = activation ? 'suspended' : 'running'
    sampleRate = 48000
    get currentTime() { return now }
    createGain = node
    createDelay = node
    createStereoPanner = node
    createDynamicsCompressor = node
    createBufferSource = node
    createBiquadFilter = node
    createBuffer() { return { duration: 1, getChannelData: () => new Float32Array(1) } }
    async decodeAudioData() { await decode; return {} }
    async resume() {
      await activation
      this.state = 'running'
      this.onstatechange?.()
    }
    async suspend() {
      this.state = 'suspended'
      this.onstatechange?.()
    }
    close() {}
  }
  const window = {
    AudioContext, AbortController, document: { hidden: false },
    fetch: async () => ({ ok: true, arrayBuffer: () => new ArrayBuffer(1) }),
    setTimeout(fn) { timers.add(fn); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  }
  const audio = createAudio({ window, random: () => .5 })
  t.after(audio.dispose)
  function unlock(config, confirm = false) {
    audio.unlock({ sound: true, effects: true, engineVolume: 0, ambienceVolume: 0, ...config }, () => {}, confirm)
  }
  async function expire() {
    for (const fn of [...timers]) {
      timers.delete(fn)
      await fn()
    }
  }
  const settle = () => new Promise(resolve => setImmediate(resolve))
  return { audio, unlock, settle, expire, timers, notes, document: window.document, advance(dt) { now += dt } }
}
