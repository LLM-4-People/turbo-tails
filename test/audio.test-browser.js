import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { browserSession } from '../scripts/browser-session.js'
import { strikePath, enginePath, strikeSeconds } from '../public/recordings.js'
import { bankThreshold } from './bank-threshold.js'
import { frenchPage, observeSession, waitForLanguage } from './page-session.js'
import { padTaps } from './pad-taps.js'

const { browser, url, close } = await browserSession({
  args: ['--autoplay-policy=document-user-activation-required'],
})
const errors = []
async function page(mode) {
  const mobile = mode === 'pad' || mode === 'touch'
  const p = await frenchPage(browser, {
    hasTouch: mobile,
    isMobile: mobile,
    viewport: mobile ? { width: 844, height: 390 } : { width: 1100, height: 720 },
  })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (err) => errors.push(String(err)))
  if (mode === 'touch') await observeSession(p)
  if (mode === 'missing') await p.route('**/' + strikePath, (route) => route.abort())
  await p.addInitScript(({ mode, strikeSeconds, bankThreshold }) => {
    // GPU compilation delays on software-only machines can outlast
    // the activation test. The graphics suite covers WebGL and audio together.
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (key, ...args) {
      return key === 'webgl2' ? null : get.call(this, key, ...args)
    }
    if (mode === 'unavailable') {
      window.AudioContext = window.webkitAudioContext = undefined
      return
    }
    // Inspect the real graph after the limiter, without replacing playback.
    window.peak = 0
    window.hits = []
    if (mode === 'pad') {
      window.decodes = 0
      const decode = AudioContext.prototype.decodeAudioData
      AudioContext.prototype.decodeAudioData = function (...args) {
        decodes++
        return decode.apply(this, args)
      }
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.duration > bankThreshold) hits.push(args[1] / strikeSeconds)
      return start.apply(this, args)
    }
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (...args) {
      if (args[0] instanceof AudioDestinationNode) {
        window.ctx = this.context
        const analyser = ctx.createAnalyser()
        connect.call(this, analyser)
        const buffer = new Float32Array(analyser.fftSize)
        const timer = setInterval(() => {
          if (analyser.context !== ctx) return clearInterval(timer)
          analyser.getFloatTimeDomainData(buffer)
          for (const x of buffer) peak = Math.max(peak, Math.abs(x))
        }, 25)
      }
      return connect.apply(this, args)
    }
    if (mode === 'touch')
      window.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false })
    if (mode !== 'pad' && mode !== 'mixer') return
    const pad = {
      index: 0,
      connected: true,
      id: 'DualSense',
      mapping: 'standard',
      axes: [0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
    window.devices = [pad]
    navigator.getGamepads = () => devices
    if (mode === 'mixer') return
    // No page.evaluate or Playwright click before any controller press.
    // Chrome's actual autoplay policy must keep this document locked.
    window.addEventListener('load', () => {
      // Notify the runner from the page. Polling from Playwright itself
      // can grant user activation midway through a slow graphics warmup.
      function waitingForTap(){
        if(!document.body.classList.contains('playing'))return requestAnimationFrame(waitingForTap)
        console.log('controller-only-start',window.ctx?.state,document.querySelector('body > [data-go=listen]')?.offsetWidth>0)
      }
      requestAnimationFrame(waitingForTap)
      let next = 'launch'
      const poll = () => {
        const prompt = document.querySelector('dialog[open] [data-go=listen]')
        if (!prompt || !document.querySelector('[data-go=' + next + ']'))
          return requestAnimationFrame(poll)
        pad.buttons[0].pressed = false
        window.startup ??= [
          navigator.userActivation.hasBeenActive,
          window.ctx?.state,
          !!prompt.offsetWidth,
          peak,
        ]
        const setup = next === 'launch'
        next = 'race'
        requestAnimationFrame(() =>
          setTimeout(() => {
            pad.buttons[0].pressed = true
            if (setup) requestAnimationFrame(poll)
          }, 150)
        )
      }
      // Reconnection presses are consumed by design. Wait for the game
      // to see a neutral pad before sending its first deliberate Cross.
      function wakePad(){
        if(!document.body.dataset.pads)return requestAnimationFrame(wakePad)
        pad.buttons[0].pressed=true
        requestAnimationFrame(poll)
      }
      requestAnimationFrame(wakePad)
    })
  }, { mode, strikeSeconds, bankThreshold })
  const readiness=mode==='pad'?new Promise(resolve=>{
    const timer=setTimeout(()=>resolve('Race did not start'),30000)
    p.on('console',message=>{
      if(!message.text().startsWith('controller-only-start '))return
      clearTimeout(timer)
      resolve(message.text())
    })
  }):null
  await p.goto(url)
  if(readiness)assert.equal(await readiness,'controller-only-start suspended true')
  else await waitForLanguage(p)
  return p
}
// Hold the banks in flight while disposing during a pending preview or
// mute. Keep the real device and graph, and count scheduled callbacks.
async function checkRelease(p) {
  const results = await p.evaluate(async () => {
    const { createAudio } = await import('/audio.js')
    const cases = []
    for (const mode of ['dispose', 'mute', 'pause']) {
      const owner = new AbortController()
      const pending = Promise.withResolvers()
      const requests = [], timers = new Set()
      let device, changes = 0
      const host = {
        AbortController,
        AudioContext: class extends AudioContext {
          constructor() {
            super()
            device = this
          }
        },
        fetch(path, { signal }) {
          requests.push(signal)
          return pending.promise
        },
        setTimeout(callback) {
          timers.add(callback)
          return callback
        },
        clearTimeout: callback => timers.delete(callback),
      }
      const audio = createAudio({ window: host, signal: owner.signal })
      const enabled = { sound: true, effects: true }
      const changed = () => changes++
      audio.unlock(enabled, changed, true)
      await device.resume()
      if (mode === 'mute') audio.unlock({ ...enabled, sound: false }, changed)
      if (mode === 'pause') audio.silence()
      const before = changes
      const queued = timers.size
      owner.abort()
      pending.resolve({ ok: false })
      await audio.dispose()
      audio.unlock(enabled, changed)
      await new Promise(requestAnimationFrame)
      cases.push([queued, timers.size, device.state, requests.length,
        requests.every(signal => signal.aborted), changes - before, audio.samplesMissing])
    }
    return cases
  })
  for (const [i, result] of results.entries())
    assert.deepEqual(result, [i === 2 ? 0 : 1, 0, 'closed', 2, true, 0, false])
}

// Drive the real Web Audio graph with a virtual game clock. This lets us
// measure both channels of the rendered audio, independent of speaker
// hardware and without waiting for the race to play in real time.
async function checkStereo() {
  const p = await frenchPage(browser)
  await p.goto(url + '/audio.js')
  await checkRelease(p)
  const result = await p.evaluate(async (bankThreshold) => {
    const { strikeRate: rate, strikeSeconds } = await import('/recordings.js')
    const { mixLevels } = await import('/sound-options.js')
    const settings = { sound: true, effects: true, music: false }
    const channelsToTest = Object.keys(mixLevels(settings))
    const probesStart = 32
    const probesEnd = probesStart + 2 * channelsToTest.length
    const ctx = new OfflineAudioContext(2, (probesEnd + 5) * rate, rate)
    let now = 0,
      decoded = 0,
      oscillators = 0,
      limiter
    const portal = [],
      strikes = [],
      crossings = []
    let sourceCount = 0
    const loops = new Set()
    const delays = []
    const start = AudioBufferSourceNode.prototype.start
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop = function (...args) {
      loops.delete(this)
      return stop.apply(this, args)
    }
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (now >= probesStart) {
        sourceCount++
        if (this.loop) loops.add(this)
      } else if (this.buffer?.duration > bankThreshold) {
        if (now >= 3.5 && now < 4) portal.push(args[1] / strikeSeconds)
        if (now >= 22) crossings.push([now, args[1] / strikeSeconds])
        else if (now >= 13) strikes.push([now, args[1] / strikeSeconds])
      }
      return start.apply(this, args)
    }
    const renderClock = new Proxy(ctx, {
      set(target, key, value) {
        target[key] = value
        return true
      },
      get(target, key) {
        if (key === 'state' && target.state !== 'closed') return 'running'
        if (key === 'currentTime') return now
        if (key === 'createDelay')
          return (capacity) => {
            const node = target.createDelay(capacity)
            delays.push({ node, capacity })
            return node
          }
        if (key === 'createDynamicsCompressor')
          return () => (limiter = target.createDynamicsCompressor())
        if (key === 'createOscillator')
          return () => {
            oscillators++
            return target.createOscillator()
          }
        if (key === 'decodeAudioData')
          return async (bytes) => {
            const audio = await target.decodeAudioData(bytes)
            decoded++
            return audio
          }
        const member = target[key]
        return typeof member === 'function' ? member.bind(target) : member
      },
    })
    window.AudioContext = class {
      constructor() {
        return renderClock
      }
    }
    const { fromSeed, sectionAt } = await import('/math.js')
    let random = fromSeed(126581)
    const { createAudio } = await import('/audio.js')
    const audio = createAudio({ window, random: () => random() })
    const { mix, unlock, silence, mixReplay, mixPodium, cue } = audio
    const { motionLength, showLength } = await import('/replay.js')
    const { createGame } = await import('/game.js')
    const { flyoverTicks, hz } = await import('/track.js')
    const { rain } = await import('/weather.js')
    const { adaptTicks } = await import('/exposure.js')
    const { sky, water, contactDepth } = await import('/branches.js')
    unlock(settings, () => {})
    for (let i = 0; i < 500 && decoded < 2; i++) await new Promise((r) => setTimeout(r, 10))
    if (decoded !== 2) throw Error('The recording banks failed to decode')
    const world = createGame(789456, { circuit: 0, power: 2 }, [{ car: 2 }, { car: 5 }])
    const [left, right] = world.players
    const tunnel = { start: 82, end: 208, variant: 0 }
    world.track.tunnels = [tunnel]
    left.d = right.d = 0
    left.v = right.v = 69
    let finish = false
    for (let i = 0; i < 13 * 30; i++) {
      now = i / 30
      world.tick = 300 + i * 2
      if (now < 6) {
        left.finish = now >= 1.5 && now < 3 ? 1 : 0
        right.finish = now < 1.5 ? 1 : 0
        if (i === 90) {
          Object.assign(left, { route: sky, fx: 'soar', stamp: world.tick })
          Object.assign(right, { route: water, fx: 'float', stamp: world.tick })
        }
        if (i === 105) {
          left.route = 0
          left.d = (tunnel.start + tunnel.end) / 2
        }
        if (i === 111) {
          left.d = tunnel.end + 4
          left.dazzle = adaptTicks
        }
        if (i === 120) {
          left.dazzle = 0
          left.route = right.route = 0
          const front = world.track.weather[0]
          Object.assign(front, { type: rain, phase: 0 })
          left.d = right.d = (front.start + front.end) / 2
          settings.music = true
        }
        if (i === 150) {
          Object.assign(left, { rescue: 62, fx: 'fall', stamp: world.tick })
          Object.assign(right, { fx: 'trick', stamp: world.tick })
        }
        mix(world, [0, 1])
      } else if (now < 7) {
        if (i === 180) {
          settings.sound = false
          unlock(settings, () => {})
        }
        mix(world, [0, 1])
      } else if (now < 7 + showLength) {
        if (i === 210) {
          left.rescue = 0
          left.d = world.end - 48
          settings.sound = true
          unlock(settings, () => {})
        }
        mixReplay({
          world,
          id: 0,
          progress: (now - 7) / showLength,
          hold: Math.max(0, now - 7 - motionLength),
        })
      } else {
        if (!finish) {
          finish = true
          left.finish = world.tick
          silence()
          cue('finish')
        }
        mixPodium(world, [0])
      }
    }
    // Compare the same kart and road under different loads. A jump
    // crosses an upshift threshold. Only the later grounded shift clicks.
    now = 13
    silence()
    settings.music = false
    const road = createGame(1273, { circuit: 0, power: 0 }, [{}])
    road.players.length = 1
    road.track.weather = road.track.tunnels = []
    const kart = road.players[0]
    const pose = { ...kart, d: 128, v: 52, x: 0 }
    for (let i = 0; i < 9 * 30; i++) {
      now = 13 + i / 30
      road.tick = 180 + i * 2
      Object.assign(kart, pose)
      const section = Math.floor(now)
      if (section === 14) Object.assign(kart, { brake: 0.92, steer: 0.68, tire: 56 })
      if (section === 15 || section === 16)
        Object.assign(kart, { charge: 1, slide: 1, steer: section === 16 ? 1 : 0 })
      if (section === 17) Object.assign(kart, { jump: 60 - (i % 30) * 2, air: 60, v: 61 })
      if (section === 18 || section === 19) {
        kart.landing = road.tick - (i % 30) * 2
        if (i % 30 === 0) kart.heaveRate = section === 18 ? -3.1 : -0.65
      }
      if (section === 20) {
        // A network correction shifts the contact stamp by two ticks.
        kart.contact = road.tick - (i % 30) * 2 + (i % 30 ? 2 : 0)
        kart.lateral = 1.5
      }
      if (section === 21) kart.v = 61
      mix(road, [0])
    }
    // Cross both actual route profiles at a fixed 60 m/s. Keep music off
    // to isolate the waterline, tyre tail, descent and two passing wakes.
    now = 22
    silence()
    const run = createGame(35544, { circuit: 0, power: 1 }, [{}, {}])
    run.players.length = 2
    run.track.weather = run.track.tunnels = []
    const [driver, rival] = run.players
    Object.assign(driver, { v: 60, x: 0 })
    rival.finish = 1
    const [sea, air] = [water, sky].map((kind) => run.track.voyages.find((f) => f.kind === kind))
    const starts = [
      120,
      sea.start,
      sea.start + 88,
      sea.end - 54,
      sea.end + 6,
      sea.end + 66,
      air.start,
      air.end - 60,
      104,
      164,
    ]
    for (let i = 0; i < starts.length * 30; i++) {
      now = 22 + i / 30
      run.tick = 600 + i * 2
      const section = Math.floor(now),
        d = (i % 30) * 2
      const along = starts[section - 22] + d
      const voyage = sectionAt(run.track.voyages, run.track.length, along)
      const route = voyage?.kind ?? 0
      const landing = voyage && voyage.end - contactDepth(route)
      Object.assign(driver, { d: along, route, terrain: route === water ? 0 : -1, heaveRate: 0 })
      if (voyage && landing > along - 2 && landing <= along)
        Object.assign(driver, { landing: run.tick, heaveRate: -2.14 })
      if (section >= 30)
        Object.assign(rival, {
          finish: 0,
          v: 98,
          x: section === 30 ? -0.54 : 0.54,
          d: along + ((d - 30) * 38) / 60,
        })
      mix(run, [0])
    }
    // Play exactly the same passage at two fader positions, with every
    // competing source muted. Keep the level below the limiter threshold.
    const probes = []
    const silent = Object.fromEntries(channelsToTest.map((key) => [key + 'Volume', 0]))
    function apply(changes) {
      unlock(Object.assign(settings, changes), () => {})
    }
    function passage() {
      cue('car')
      cue('magnet', 1, 0)
      cue('go', 1, 0)
      road.tick = -3 * hz - flyoverTicks
      mix(road, [0])
      road.tick = -2 * hz
      mix(road, [0])
    }
    Object.assign(kart, pose)
    for (const key of channelsToTest) {
      const pair = []
      for (const percent of [100, 25]) {
        now = probesStart + probes.length * 2 + pair.length
        silence()
        apply({
          ...silent,
          music: true,
          masterVolume: 20,
          effectsVolume: key === 'master' ? 100 : 0,
          [key + 'Volume']: percent,
        })
        now += 0.25
        random = fromSeed(66394)
        const before = sourceCount
        passage()
        pair.push({ time: now, starts: sourceCount - before })
      }
      probes.push({ key, pair })
    }
    // A gain adjustment keeps both engines and the three weather layers
    // alive. Setting a channel to zero retires just its own sources.
    now = probesEnd
    silence()
    const live = []
    const before = sourceCount
    for (const setting of [
      { ...silent, masterVolume: 100, engineVolume: 100, ambienceVolume: 100 },
      { engineVolume: 40, ambienceVolume: 65 },
      { engineVolume: 0 },
      { ambienceVolume: 0 },
      { engineVolume: 75 },
      { masterVolume: 0 },
      { ...silent, masterVolume: 100 },
    ]) {
      apply(setting)
      passage()
      live.push([loops.size, sourceCount - before])
      now += 0.64
    }
    const output = await ctx.startRendering()
    await audio.dispose()
    const channels = [output.getChannelData(0), output.getChannelData(1)]
    function rms(start, end, treble = false) {
      return channels.map((channel) => {
        const samples = channel.subarray(start * rate, end * rate)
        // First differences emphasize the tread sound above the exhaust.
        const energy = samples.reduce(
          (sum, x, i) => sum + (treble ? x - (samples[i - 1] ?? x) : x) ** 2,
          0
        )
        return Math.sqrt(energy / samples.length)
      })
    }
    const peak = channels.map((channel) => channel.reduce((n, x) => Math.max(n, Math.abs(x)), 0))
    for (const { pair } of probes)
      for (const item of pair) item.rms = rms(item.time, item.time + 0.48)[0]
    return {
      probes,
      layout: [limiter.channelCountMode, limiter.channelCount],
      reflectionPadding: delays.map(({ node, capacity }) =>
        Math.round(rate * (capacity - node.delayTime.value))),
      live,
      silentMix: rms(probesEnd + 3.7, probesEnd + 4.4),
      oscillators,
      portal,
      strikes,
      crossings,
      texture: [
        [22.4, 22.9],
        [24.15, 24.95],
        [25.93, 26.38],
        [27.25, 27.93],
        [28.28, 28.85],
        [29.15, 29.79],
      ].map(([a, b]) => rms(a, b, true)[0]),
      overtakes: [30, 31].map((t) => rms(t + 0.47, t + 0.72, true)),
      tread: [14, 15, 16].map((t) => rms(t + 0.32, t + 0.92, true)[0]),
      landing: [18, 19].map((t) => rms(t, t + 0.22)[0]),
      peak,
      one: rms(0.6, 1.3),
      two: rms(2, 2.8),
      muted: rms(6.58, 6.95),
      chorus: [rms(3.14, 3.85), rms(4.26, 5.5), rms(7.24, 9.51), rms(11.9, 12.8)],
    }
  }, bankThreshold)
  await p.close()
  for (const { key, pair: [high, low] } of result.probes) {
    const ratio = low.rms / high.rms
    assert.ok(high.rms > 0.0001 && Math.abs(ratio - 0.25) < 0.02, key + ' ratio ' + ratio)
    assert.equal(high.starts, low.starts, key)
  }
  assert.deepEqual(result.live, [[5, 5], [5, 5], [3, 5], [0, 5], [2, 7], [0, 7], [0, 7]])
  assert.deepEqual(result.layout, ['explicit', 2])
  assert.ok(result.reflectionPadding.length && result.reflectionPadding.every(n => n === 1))
  assert.ok(result.silentMix.every((n) => n < 0.0001))
  assert.equal(result.oscillators, 0)
  assert.deepEqual(result.portal, [9])
  assert.deepEqual(result.strikes, [
    [18, 7],
    [18, 12],
    [19, 7],
    [19, 12],
    [20, 11],
    [20, 7],
    [21, 11],
  ])
  assert.deepEqual(
    result.crossings.filter(([, id]) => id === 7 || id === 12).map(([, id]) => id),
    [7, 12, 7, 12]
  )
  const [asphalt, deep, spray, dry, climb, dive] = result.texture
  assert.ok(deep < asphalt * 0.83 && spray > dry * 1.7)
  assert.ok(climb > dry * 1.4 && dive > climb * 1.17)
  for (const [i, pair] of result.overtakes.entries()) assert.ok(pair[i] > pair[1 - i] * 2)
  const [brake, coast, slide] = result.tread
  assert.ok(brake > coast * 1.25 && slide > coast * 1.5)
  assert.ok(result.landing[0] > result.landing[1] * 1.25)
  assert.ok(result.peak.every((n) => n > 0 && n < 0.95))
  assert.ok(result.one[0] > 1.5 * result.one[1] && result.two[1] > 1.5 * result.two[0])
  assert.ok(result.muted.every((n) => n < 0.0001))
  assert.ok(result.chorus.flat().every((n) => n > 0.006))
  console.log('Stereo engines, route transitions, weather, mute, photo and podium passed', result)
}

const button = (p, key) => p.locator('[data-go=' + key + ']:visible').first()
async function audible(p) {
  await p.waitForFunction(() => window.ctx?.state === 'running' && peak > 0.014)
  assert.ok(await p.evaluate(() => peak < 1))
}
async function quiet(p) {
  await p.waitForTimeout(300)
  await p.evaluate(() => (peak = 0))
  await p.waitForTimeout(300)
  assert.ok(await p.evaluate(() => peak < 0.001))
}

try {
  {
    const p = await page('pad')
    // Playwright evaluation can unlock audio. Capture the pre-tap meter
    // from the document itself, then query it only after the trusted tap.
    await button(p, 'listen').tap()
    assert.deepEqual(await p.evaluate(() => startup), [false, 'suspended', true, 0])
    await audible(p)
    await p.waitForFunction(() => !document.body.classList.contains('blocked'))
    await p.waitForFunction(() => decodes === 2)
    await p.evaluate(() => ctx.suspend())
    await button(p, 'listen').waitFor()
    await p.keyboard.press('ArrowUp')
    await p.waitForFunction(() => ctx.state === 'running')
    await p.evaluate(async () => {
      await ctx.close()
      peak = 0
    })
    await button(p, 'listen').tap()
    await audible(p)
    assert.equal(await p.evaluate(() => decodes), 2, 'replacement context reuses both decoded banks')
    await p.close()
    console.log(
      'Controller-only setup and race blocked by Chrome, tap to enable, resume and rebuild passed'
    )
  }
  {
    const p = await page()
    const sound = button(p, 'sound')
    assert.equal(await sound.getAttribute('aria-label'), 'Activer le son')
    await sound.click()
    await audible(p)
    await p.waitForFunction(() => hits.includes(3) && hits.includes(9))
    assert.equal(await sound.getAttribute('aria-label'), 'Couper le son')
    await sound.click()
    await quiet(p)
    await p.reload()
    await waitForLanguage(p)
    await button(p, 'settings').click()
    assert.equal(await button(p, 'set-sound').getAttribute('aria-pressed'), 'false')
    await button(p, 'set-music').click()
    await button(p, 'set-effects').click()
    await button(p, 'preview').click()
    await audible(p)
    assert.equal(await button(p, 'set-sound').getAttribute('aria-pressed'), 'true')
    await p.waitForTimeout(950)
    await quiet(p)
    await p.evaluate(() => (hits.length = 0))
    await button(p, 'preview').click()
    await audible(p)
    assert.deepEqual(await p.evaluate(() => hits), [5, 5, 0, 6])
    await p.evaluate(() => { window.firstContext = ctx })
    await button(p, 'set-sound').click()
    await quiet(p)
    await p.waitForFunction(() => ctx.state === 'suspended')
    await button(p, 'set-sound').click()
    await audible(p)
    assert.equal(await p.evaluate(() => firstContext === ctx), true)
    await p.close()
    console.log(
      'Speaker first click, menu score, persistent master mute, unmute and sample test passed'
    )
  }
  {
    const p = await page('mixer')
    await button(p, 'settings').click()
    await audible(p)
    await p.waitForFunction(() => document.body.dataset.pads)
    // Shoulder to Audio, then lower the soundtrack with the D-pad.
    await padTaps(p)(0, 5, 13, 13, 13, 14)
    const slider = (key) => button(p, 'set-' + key + 'Volume')
    assert.equal(await slider('music').getAttribute('aria-valuetext'), '95 %')
    await p.keyboard.press('ArrowRight')
    assert.equal(await slider('music').inputValue(), '100')
    const values = { music: 55, engine: 30, ambience: 70, effects: 80, item: 15, menu: 0, master: 0 }
    for (const [key, value] of Object.entries(values)) await slider(key).fill(String(value))
    await quiet(p)
    assert.equal(await button(p, 'set-sound').getAttribute('aria-pressed'), 'false')
    const recordings = []
    p.on('response', (response) => {
      if (response.url().endsWith('.mp3')) recordings.push(response.url().split('/').at(-1))
    })
    await p.reload()
    await waitForLanguage(p)
    await button(p, 'settings').click()
    await button(p, 'tab-audio').click()
    for (const [key, value] of Object.entries(values))
      assert.equal(await slider(key).inputValue(), String(value))
    assert.equal(await p.evaluate(() => !!window.ctx), false)
    assert.deepEqual(recordings, [])
    await button(p, 'preview').click()
    await audible(p)
    await p.waitForFunction(() => hits.length > 0)
    assert.deepEqual(recordings.sort(), [basename(strikePath), basename(enginePath)].sort())
    assert.equal(await slider('master').inputValue(), '100')
    assert.equal(await slider('music').inputValue(), '55')
    await p.waitForTimeout(950)
    await slider('music').fill('0')
    await quiet(p)
    await slider('music').fill('55')
    await audible(p)
    // A drag through zero must cancel the pending suspension.
    await slider('master').evaluate((el) => {
      for (const value of [0, 65]) {
        el.value = value
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    await p.waitForTimeout(300)
    assert.equal(await p.evaluate(() => ctx.state), 'running')
    await p.close()
    console.log('Controller and keyboard mixing, zero master, saved faders and live music passed')
  }
  {
    const p = await page('touch')
    await button(p, 'quick').tap()
    await audible(p)
    await p.waitForFunction(() => hits.includes(3))
    const mixTest = await p.evaluate(async () => {
      const { mix, mixReplay, silence, unlock } = game().audio
      const { createGame } = await import('/game.js')
      const { hz, flyoverTicks } = await import('/track.js')
      const settings = { sound: true, effects: true, music: false }
      unlock(settings, () => {})
      silence()
      const w = createGame(83857, { circuit: 3 }, [{}])
      function listen(tick, fx) {
        w.tick = tick
        if (fx) Object.assign(w.players[0], { fx, stamp: tick })
        hits.length = 0
        mix(w, [0])
        return hits.slice()
      }
      const grid = -3 * hz
      const muted = listen(grid - flyoverTicks)
      settings.music = true
      const opening = listen(grid - flyoverTicks)
      const repeated = listen(grid - flyoverTicks)
      const tail = listen(grid - 1)
      const count = listen(grid)
      const go = listen(0)
      settings.music = false
      const effects = [
        'magnet',
        'storm',
        'slow',
        'feather',
        'frost',
        'spring',
        'trail',
        'launch',
        'ring',
        'sky',
      ]
      const cues = effects.map((fx, i) => listen(i + 1, fx))
      const routes = [
        'soar',
        'float',
        'glacier',
        'snow',
        'bank',
        'stream',
        'fall',
        'reform',
        'return',
        'trick',
        'perfect',
        'stunt',
      ].map((fx, i) => listen(20 + i, fx))
      const snapshot = listen(39, 'pick')
      const repaired = listen(43, 'pick')
      Object.assign(w.players[1], { fx: 'pick', stamp: 43 })
      mix(w, [0, 1])
      const two = hits.slice()
      const restarts = []
      for (const seats of [[0], [0, 1]]) {
        const race = createGame(83857, { circuit: 3 }, [{}, {}])
        for (const [tick, event] of [[grid, -1], [0, -1], [hz * 5, 1]]) {
          Object.assign(race, { tick, event })
          silence()
          hits.length = 0
          mix(race, seats)
          const first = hits.length
          silence()
          mix(race, seats)
          restarts.push([first, hits.length - first])
        }
      }
      function photo() {
        hits.length = 0
        mixReplay({ world: w, id: 0, progress: 1, hold: 0.16 })
        return hits.slice()
      }
      return {
        muted,
        opening,
        repeated,
        tail,
        count,
        go,
        cues,
        routes,
        snapshot,
        repaired,
        two,
        restarts,
        photo: photo(),
        hold: photo(),
      }
    })
    assert.deepEqual(mixTest.muted, [])
    assert.ok(mixTest.opening.includes(6) && !mixTest.opening.includes(10))
    assert.deepEqual(mixTest.repeated, [])
    assert.deepEqual(mixTest.tail, [])
    assert.deepEqual(mixTest.count, [10])
    assert.deepEqual(mixTest.go, [1, 0])
    assert.ok(mixTest.cues.every((hits) => hits.length))
    assert.equal(new Set(mixTest.cues.map(String)).size, mixTest.cues.length)
    assert.ok(mixTest.routes.every((hits) => hits.length))
    assert.equal(new Set(mixTest.routes.map(String)).size, mixTest.routes.length)
    assert.ok(mixTest.snapshot.length && mixTest.two.length)
    assert.deepEqual(mixTest.repaired, [])
    assert.ok(mixTest.restarts.every(([first, again]) => first > 0 && again === 0))
    assert.deepEqual(mixTest.photo, [12, 11, 13])
    assert.deepEqual(mixTest.hold, [])
    const closed = await p.evaluate(async () => {
      const session = game()
      session.dispose()
      const state = ctx.state
      await session.audio.dispose()
      return [state, ctx.onstatechange, session.audio.audioState()]
    })
    assert.deepEqual(closed, ['closed', null, 'unavailable'])
    await p.close()
    console.log('Touch activation, flyover, countdown and item cues passed')
  }
  {
    const p = await page('missing')
    await button(p, 'settings').click()
    await button(p, 'preview').click()
    await audible(p)
    assert.equal(await p.evaluate(() => hits.length), 0)
    assert.match(await p.locator('#audio-info').textContent(), /secours/)
    await p.close()
    const unsupported = await page('unavailable')
    await button(unsupported, 'settings').click()
    await button(unsupported, 'preview').click()
    assert.match(await unsupported.locator('#audio-info').textContent(), /indisponible/)
    await unsupported.close()
    console.log('Unavailable samples and Web Audio fallback passed')
  }
  await checkStereo()
  assert.deepEqual(errors, [])
} finally {
  await close()
}
