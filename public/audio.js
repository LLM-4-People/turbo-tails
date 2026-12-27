import { arrange, fanfare, fanfareSteps, reprise, replaySteps } from './score.js'
import { flyoverTicks, hz } from './track.js'
import { motionLength, showLength } from './replay.js'
import { resultBoard } from './contest-results.js'
import { recording, stage, target } from './soundstage.js'
import { mixLevels, soundEnabled } from './sound-options.js'
import { raceSound } from './soundscape.js'
import { createRaceCues } from './race-cues.js'
import { createFoley } from './foley.js'
import { engineRecording } from './engine.js'
import { strikePath } from './recordings.js'
import { fromSeed, newSeed } from './math.js'
import { fizzTick, lobTick } from './fizz.js'

const headroom = 0.42
const lookAhead = 0.11
const course = (track) => track.circuit ?? track.id
const menuCues = new Set(['tap', 'skin', 'car', 'circuit'])
const itemCues = new Set([
  'pick', 'reserve', 'overflow', 'guard', 'turbo', 'shield', 'shock', 'gum', 'jump',
  'star', 'magnet', 'storm', 'slow', 'feather', 'frost', 'spring', 'trail', 'burst', 'volley', 'lob', 'fizz',
])
const surfaces = new Set(['sand', 'ice', 'snow'])

// Each game owns its clock, recordings and variation history. Replacing a
// device rebuilds the graph while preserving that game's decoded samples.
export function createAudio({ window, signal, random = fromSeed(newSeed()) }) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  const lifetime = new window.AbortController()
  let instruments = recording(window, lifetime.signal, strikePath)
  let engines = engineRecording(window, lifetime.signal)
  let foley = createFoley(random)
  let ctx, master, studio, road, settings, levels, bank
  let prepared, preview, previewTimer, muteTimer, closing
  const menuSeed = Math.floor(random() * 65536)
  let grid, menuBeat = 0
  let beat = 0,
    introBeat = 0,
    nextBeat = 0,
    previous = -1,
    previousEvent = -1
  let replayBeat = 0,
    podiumBeat = 0,
    podium = 0,
    root = 0,
    third = 4
  const raceCues = createRaceCues(cue)
  const fxStamps = new WeakMap(),
    cooldown = new Map()

  function audioState() {
    return !AudioContextClass || lifetime.signal.aborted ? 'unavailable' : ctx?.state || 'initial'
  }

  function cancelPreview() {
    if (previewTimer !== undefined) window.clearTimeout(previewTimer)
    previewTimer = undefined
    preview = false
  }

  function cancelMute() {
    if (muteTimer !== undefined) window.clearTimeout(muteTimer)
    muteTimer = undefined
  }

  // A pending browser resume can complete after the player muted. Keep
  // the timer until suspension settles so a fast unmute always resumes.
  function releaseOutput() {
    if (muteTimer !== undefined || ctx.state !== 'running') return
    const timer = muteTimer = window.setTimeout(async () => {
      try {
        if (ctx?.state === 'running' && !levels.master) await ctx.suspend()
      } catch {}
      if (muteTimer === timer) muteTimer = undefined
    }, 180)
  }

  function dispose() {
    if (lifetime.signal.aborted) return closing
    lifetime.abort()
    signal?.removeEventListener('abort', dispose)
    cancelPreview()
    cancelMute()
    const context = ctx ?? prepared
    if (context) context.onstatechange = null
    master?.disconnect()
    ctx = prepared = master = studio = road = settings = levels = bank = undefined
    instruments = engines = foley = undefined
    cooldown.clear()
    if (context && context.state !== 'closed') closing = context.close()
    return closing
  }

  // Some desktop audio drivers can spend an entire click opening a device.
  // Keep one silent context for the first gesture. The graph, playback and
  // retries still belong to unlock(), including on gesture-only browsers.
  function prepareAudio() {
    if (audioState() !== 'initial' || prepared) return
    try {
      prepared = new AudioContextClass()
      instruments.warm()
      if (prepared.state === 'running') prepared.suspend().catch(() => {})
    } catch {}
  }

  function init(changed) {
    if (ctx) ctx.onstatechange = null
    const context = prepared && prepared.state !== 'closed' ? prepared : new AudioContextClass()
    prepared = null
    ctx = context
    function notify() {
      if (ctx !== context) return
      if (levels.master) playPreview()
      else releaseOutput()
      changed()
    }
    ctx.onstatechange = notify
    cooldown.clear()
    nextBeat = 0
    master = ctx.createGain()
    master.gain.value = levels.master * headroom
    const limiter = ctx.createDynamicsCompressor()
    // A mono menu cue after a stereo race can reset the compressor's
    // gain in Firefox. Keep its input stereo across scene changes.
    limiter.channelCountMode = 'explicit'
    limiter.threshold.value = -11
    limiter.ratio.value = 5
    limiter.knee.value = 8
    master.connect(limiter).connect(ctx.destination)
    if (bank === undefined)
      instruments.decode(ctx).then((buffer) => {
        if (ctx !== context) return
        bank = buffer
        notify()
      })
    studio = stage(ctx, master, () => bank, levels, random)
    road = raceSound(ctx, studio, levels, foley, engines)
  }

  function playPreview() {
    if (!preview || ctx?.state !== 'running' || (bank === undefined && previewTimer !== undefined)) return
    cancelPreview()
    const sample = studio.preview.hit
    sample(5, 72, 0.55)
    sample(5, 76, 0.5, 0.11)
    sample(0, 79, 0.39, 0.22)
    sample(6, 84, 0.33, 0.33)
    nextBeat = ctx.currentTime + 0.93
  }

  function unlock(config, changed, confirm = false) {
    if (audioState() === 'unavailable') return
    settings = config
    const enabled = soundEnabled(settings)
    if (!enabled) {
      cancelPreview()
      if (!ctx || ctx.state === 'closed') return
    }
    try {
      levels = mixLevels(settings)
      const primed = !!prepared
      if (!ctx || ctx.state === 'closed') init(changed)
      else {
        target(master.gain, levels.master * headroom, ctx.currentTime, 0.02)
        studio.adjust(levels)
        road.adjust(levels)
      }
      if (!enabled) {
        silence()
        // Let the last fades finish before releasing the output device.
        // Reuse the same context and decoded buffers on the next gesture.
        releaseOutput()
        return
      }
      if (!musicOn()) {
        studio.orchestra.stop()
        target(studio.music, 0, ctx.currentTime, 0.012)
      }
      if (confirm) {
        cancelPreview()
        preview = true
        if (bank === undefined)
          previewTimer = window.setTimeout(() => {
            previewTimer = undefined
            playPreview()
          }, 300)
      }
      // A controller can start a race before the browser accepts playback.
      // Don't await a blocked resume. Retry from the next user gesture.
      if (primed || muteTimer !== undefined || ctx.state !== 'running') ctx.resume().catch(ctx.onstatechange)
      cancelMute()
      playPreview()
    } catch {
      dispose()
    }
    changed()
  }

  function active() {
    return ctx?.state === 'running' && levels.master && settings.sound
  }
  const musicOn = () => settings.music && levels.music
  const raceOn = () => settings.effects && !!(levels.engine || levels.ambience || levels.effects || levels.item)

  function cue(key, intensity = 1, seat = -1) {
    if (!active() || !settings.effects || !key || window.document?.hidden) return
    const bus = menuCues.has(key) ? 'menu' : itemCues.has(key) ? 'item' : 'effects'
    if (!levels[bus]) return
    const tag = seat + ':' + key
    if ((cooldown.get(tag) ?? 0) > ctx.currentTime) return
    const rest = key === 'bump' ? 1.1 : key === 'splash' ? 0.42 : surfaces.has(key) ? 0.32 : 0.087
    cooldown.set(tag, ctx.currentTime + rest)
    const output = seat < 0 || bus === 'menu' ? studio.direct : road.seat(seat)
    foley.perform(key, output[bus], intensity, root, third)
  }
  function silence() {
    cancelPreview()
    if (ctx) {
      road.silence()
      studio.preview.stop()
      studio.direct.effects.stop()
      studio.direct.item.stop()
      // Keep the click that opened the pause menu unless the tab is hidden.
      if (window.document?.hidden) studio.direct.menu.stop()
      studio.orchestra.stop()
      target(studio.music, 0, ctx.currentTime, 0.009)
      target(studio.hall, 0, ctx.currentTime, 0.019)
    }
    // The race score keeps its place across a pause. The next grid resets it.
    introBeat = replayBeat = podiumBeat = podium = nextBeat = 0
    if (previous === -2) previous = -1
    root = 0
    third = 4
    cooldown.clear()
  }

  function room(level, hall) {
    target(studio.music, level, ctx.currentTime, 0.068)
    target(studio.hall, hall, ctx.currentTime, 0.13)
  }

  // Time introductory and finish music against their actual camera motion.
  // Resume at the matching frame after a late unlock, skip or dropped frame.
  function timed(position, seconds, steps, index, phrase, world) {
    index = Math.max(index, Math.floor(position * steps))
    while (index < steps && (index / steps - position) * seconds < lookAhead) {
      const delay = Math.max(0, (index / steps - position) * seconds)
      play(phrase(index++, course(world.track), world.seed), delay, seconds / steps)
    }
    return index
  }

  function effect(p, seat, tick, fx, stamp) {
    if (!fx || tick < stamp || tick - stamp >= 12) return
    // Each kart keeps its own history across pauses and corrections.
    // A new grid brings fresh karts even when the seed is unchanged.
    let stamps = fxStamps.get(p)
    if (!stamps) fxStamps.set(p, stamps = {})
    if (stamp - (stamps[fx] ?? -Infinity) <= 5) return
    stamps[fx] = stamp
    cue(fx, 0.39 + p.v / 105, seat)
  }

  function mix(w, local) {
    if (!active()) return
    const music = musicOn(), race = raceOn()
    if (!music && !race) return
    // Keep the starter and event cues consumed through a pause, device
    // interruption or mute. A fresh grid has fresh karts even on a retry.
    if (grid !== w.players[0]) {
      grid = w.players[0]
      previous = previousEvent = -1
    }
    const gridTick = -3 * hz
    if (w.tick < gridTick) {
      previous = -1
      if (music) {
        const position = 1 + (w.tick - gridTick) / flyoverTicks
        room(0.99, 0.13)
        introBeat = timed(position, flyoverTicks / hz, fanfareSteps, introBeat, fanfare, w)
      }
      return
    }
    if (w.tick < hz) {
      const count = Math.ceil(-w.tick / hz)
      if (count !== previous) cue(count ? 'count' : 'go')
      previous = count
    }
    if (w.event !== previousEvent && w.event !== -1) cue('event')
    previousEvent = w.event
    const scene = road.drive(w, local, race && !w.lesson?.waiting)
    if (race && levels.effects) raceCues(w, local)
    if (levels.effects || levels.item) {
      for (let seat = 0; seat < local.length; seat++) {
        const p = w.players[local[seat]]
        effect(p, seat, w.tick, p.fx, p.stamp)
        if (p.lob && p.fx !== 'lob') effect(p, seat, w.tick, 'lob', lobTick(p, w.tick))
        if (p.dizzy && p.fx !== 'fizz') effect(p, seat, w.tick, 'fizz', fizzTick(p, w.tick))
      }
    }
    if (w.tick < 1) beat = 0
    else if (music) {
      room(
        0.98 - 0.19 * scene.walls - 0.066 * scene.shade,
        0.092 + 0.089 * scene.flight + 0.096 * scene.walls
      )
      score(w.seed, course(w.track), scene.lap, w.event, scene)
    }
  }

  const replaySeat = [0]
  function mixReplay({ world, id, progress, hold }) {
    if (!active()) return
    const music = musicOn(), race = raceOn()
    if (!music && !race) return
    if (!hold) {
      if (race) {
        replaySeat[0] = id
        road.drive(world, replaySeat, true, 1 - progress * 0.52)
      }
      if (music) {
        room(1.03, 0.151)
        const position = (progress * showLength) / motionLength
        replayBeat = timed(position, motionLength, replaySteps, replayBeat, reprise, world)
      }
    } else if (previous !== -2) {
      previous = -2
      road.silence()
      cue('photo')
    }
  }

  const lobby = { menu: true }
  function menuMix() {
    if (!active() || !musicOn() || bank === undefined) return
    room(0.983, 0.14)
    score(menuSeed, 0, 0, -1, lobby)
  }

  function mixPodium(w, local, cup) {
    if (!active() || !musicOn()) return
    // Leave room for the last chord before the podium encore. Brass
    // carries a victory march and sax takes the consolation tune.
    if (!podium) {
      podium = resultBoard(w, local, cup).won ? 2 : 1
      nextBeat = ctx.currentTime + 0.97
    }
    if (nextBeat > ctx.currentTime + lookAhead) return
    room(0.96, 0.154)
    score(course(w.track), 0, 0, -1, { menu: true, podium })
  }

  function score(seed, id, lap, event, scene) {
    const now = ctx.currentTime
    if (nextBeat < now - 0.03) nextBeat = now + 0.01
    while (nextBeat < now + lookAhead) {
      const index = scene.podium ? podiumBeat++ : scene.menu ? menuBeat++ : beat++
      const bar = arrange(index, seed, id, lap, event, scene.menu, scene)
      root = bar.root ?? 0
      third = bar.third ?? 4
      play(bar.notes, Math.max(0, nextBeat - now), bar.duration)
      nextBeat += bar.duration
    }
  }

  function play(notes, delay, step) {
    for (const [voice, key, volume, offset, span] of notes) {
      if (span) {
        studio.orchestra.swell(voice, key, volume, delay + offset, step * span)
        continue
      }
      const attack = voice === 7 ? 0 : random() * 0.007
      const gate =
        step * (voice === 3 ? 2.3 : voice === 9 ? 0.65 : voice <= 2 || voice === 4 ? 1.53 : 2.97)
      studio.orchestra.hit(
        voice,
        key,
        volume * (0.935 + random() * 0.116),
        delay + offset + attack,
        gate
      )
    }
  }

  if (signal?.aborted) dispose()
  else signal?.addEventListener('abort', dispose, { once: true })
  return {
    prepareAudio, unlock, audioState, cue, silence, mix, mixReplay, menuMix, mixPodium, dispose,
    get samplesMissing() {
      return bank === null
    },
  }
}
