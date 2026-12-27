import { circuitNames, courseFacts, courseTools, cupEditor, lineup as itinerary, mapClass } from './playlist.js'
import { raceEditor, hasRaceRules } from './race-editor.js'
import { formatName, formatTip, minimumLaps } from './race-rules.js'
import { routeMap, prepareMap } from './map-preview.js'
import { itemArt, itemTip, paintBottle } from './bonus.js'
import { celebrate, podium } from './ceremony.js'
import { bindTransitions, animateDialog, revealStage, revealHome, holdsPreview, revealGrid } from './transitions.js'
import { createStudio } from './studio.js'
import { showroom, present, artwork, gallery, specs, stageFit } from './showroom.js'
import {
  pilots,
  items,
  cars,
  circuits,
  traits,
  powerNames,
  powerScale,
  maxLaps,
  minRacers,
  maxRacers,
  racersFor,
  mod,
  hz,
  newSeed,
} from './track.js'
import { createGame, step, racePlace, standings, cleanName, cleanPlayer, driverLabel, idle } from './game.js'
import { countback, createCup, cupActive, cupRules, prepareCup, scoreCup, stageGrid } from './cup.js'
import { crossing, resultBoard } from './contest-results.js'
import { spectatorPace, tracksWholeField as byScore } from './contest.js'
import { spectatorMix, watching } from './spectate.js'
import { frameSteps } from './math.js'
import { greet, previewKart } from './exhibit.js'
import { destination, padKey, showHints, proceedButton } from './navigation.js'
import { sonySupport } from './sony.js'
import { createPadcheck } from './padcheck.js'
import { renameEditor } from './rename.js'
import { createPairing } from './pairing.js'
import { practice, coach, lessonMenu, lessonPause, graduate } from './tutorial.js'
import { predictRace } from './prediction.js'
import { createInterpolation } from './interpolation.js'
import { raceProtocol, createPacketReader, readPacket } from './wire.js'
import { createAssist } from './assists.js'
import { createMobile } from './mobile.js'
import { createInputEncoder } from './command.js'
import { codeSize, roomCode, loopback, roomHost } from './paddock.js'
import {
  catchUpSeconds,
  closeCode,
  connectTimeoutMs,
  inputThresholdMs,
  raceUrl,
  reconnectMs,
  replaceAfterMs,
  resumeTimeoutMs,
  retryDelayMs,
  stalledInputMs,
} from './network.js'
import { roomScreens, roomError, reactionText, pointsLabel, field, courseBriefing } from './rooms.js'
import { cameraRoll, lastPass, motionLength, replayAt, showLength } from './replay.js'
import { downloadFile } from './download.js'
import { cameraNames } from './camera.js'
import { enableSound, loadPreferences, preferenceMenu } from './preferences.js'
import { reportMenu } from './report-menu.js'
import { raceDiagnostics } from './diagnostics.js'
import { profileStorage } from './profile-storage.js'
import { soundEnabled, soundOptions } from './sound-options.js'
import { bindingEditor } from './bindings-ui.js'
import { createGraphics, formatTime } from './graphics.js'
import { sceneLoader } from './loading.js'
import { raceRate, resizeCanvas } from './programs.js'
import { drawingSize } from './gpu.js'
import { createControls, touchKeys, xbox } from './controls.js'
import { rumbleLevels } from './haptics.js'
import { createAudio } from './audio.js'
import { languages } from './locale.js'
import { homeText, fullscreenText } from './home-text.js'
import * as words from './dictionary.js'
import { tr, labels, decimal, suffix } from './i18n.js'

function icon(name) {
  return '<svg class="icon" aria-hidden="true"><use href="art/icons.svg#' + name + '"/></svg>'
}
function button(go, text, symbol = '', cls = 'soft', extra = '') {
  return (
    '<button class="' +
    cls +
    '" data-go="' +
    go +
    '" ' +
    extra +
    '>' +
    (symbol ? icon(symbol) : '') +
    text +
    '</button>'
  )
}
const action = (go, text, symbol, extra) => button(go, text, symbol, 'action', extra)
const footer = (content) => '<footer>' + content + '</footer>'
const stack = (content) => '<div class="stack">' + content + '</div>'
const line = (a, b) => '<div class="row"><b>' + a + '</b>' + b + '</div>'
const advice = (title, text) => '<p><strong>' + title + '</strong> ' + text + '</p>'
const symbols = {
  rename:'keyboard',
  tutorial: 'steering-wheel',
  graduated: 'star',
  pair: 'game-controller',
  guide: 'game-controller',
  playlist: 'trophy',
  'race-rules': 'gear-six',
  help: 'game-controller',
  test: 'game-controller',
  items: 'lightning',
  settings: 'gear-six',
  language: 'globe',
  reports: 'flag-checkered',
  bindings: 'keyboard',
  multi: 'users',
  room: 'users',
  rooms: 'users',
  pause: 'pause',
  results: 'trophy',
  connecting: 'users',
}
const objective = config => config.format
  ? `<p class="reserve">${icon('flag-checkered')}${formatTip(config)}</p>` : ''
const reserve = (config) => {
  const drift = tr(words.driftAction)
  return '<p class="reserve">' +
    icon('lightning') +
    (config.boxes === 'off' ? tr(words.menuNoItemsTip)
      : (config.boxes === 'double' ? tr(words.menuDoubleBoxTip) + ' ' : '') + tr(words.menuItemReserveTip)) + '</p>' +
    '<p class="reserve">' + icon('steering-wheel') + tr(words.menuVaultTip, drift) + '</p>' +
    '<p class="reserve">' + icon('rocket-launch') + tr(words.menuAltitudeTip) + '</p>'
}
const cameraTip = () =>
  '<p class="reserve camera-tip">' + icon('camera-rotate') +
  tr(words.menuCameraTip) + '</p>'
const lapCount = (n) => n === 1 ? tr(words.menuOneLap) : tr(words.menuLapCount, n)
function details(config) {
  return [
    config.format && formatName(config),
    choices.level[1][config.level],
    tr(words.menuEngineName, choices.power[1][config.power]),
    lapCount(config.laps),
  ].filter(Boolean).join(' · ')
}
function course(config) {
  return choices.circuit[1][mod(config.circuit, choices.circuit[1].length)]
}
const choices = {
  skin: [words.driver, pilots],
  car: [words.menuKart, cars],
  circuit: [words.track, circuitNames],
  level: [words.menuRivals, labels([words.menuCasual, words.sport, words.menuExpert])],
  laps: [words.menuLaps, Array.from({ length: maxLaps }, (_, i) => i + 1)],
  power: [words.menuEngine, powerNames],
}
const catalogs = { skin: words.menuDrivers, car: words.menuKarts, circuit: words.tracks }
const fieldControl = () => `<section class="group carousel racers" aria-label="${tr(words.menuGridSize)}">
  ${button('racers-prev', '', 'caret-left', 'step', `aria-label="${tr(words.menuFewerDrivers)}"`)}
  ${button('racers', '', '', 'browse', 'aria-live="polite" aria-atomic="true"')}
  ${button('racers-next', '', 'caret-right', 'step', `aria-label="${tr(words.menuMoreDrivers)}"`)}
</section>`
function avatar(p) {
  return '<i class="avatar pos' + p.skin + '"></i>'
}

// A session owns all live services and the event listeners on its page.
export function createSession(window, locale, seedSource = newSeed) {
  const { document, navigator, location, performance, WebSocket, ArrayBuffer } = window
  const lifetime = new window.AbortController()
  const { signal } = lifetime
  const listen = (target, event, handler, capture = false) =>
    target.addEventListener(event, handler, { signal, capture })
  bindTransitions(document, signal)
  const $ = (s) => document.querySelector(s)
  const modal = $('#modal'),
    home = $('#home'),
    canvas = $('#race')
  const localPlay = document.documentElement.hasAttribute('data-local-play')
  homeText(document, localPlay)
  const padHints = $('#padHints')
  const toast = $('#notice')
  showHints(padHints, 'home')
  $('#home [data-go=test]').insertAdjacentHTML('afterbegin', padKey('test'))
  let homeFocus, nameKey, activeSeat = 0, padRevision = 0
  const menuTrail = []
  const soundButton = $('[data-go=sound]'),
    fullButton = $('[data-go=fullscreen]')

  const storage = profileStorage(window)
  const { saved } = storage
  const settings = loadPreferences(saved.settings)
  settings.bindings = saved.settings?.bindings
  const controls = createControls({ window, signal, settings })
  const { bind, read, reset, connected, cameraKeys, keyboardLegend, keyboardOrbit, padLegend } = controls
  const { testRumble, stopRumble, driveRumble } = controls.haptics
  const { pairing, showPairing, connectionIssue } = createPairing({ window, controls, localPlay })
  const { controllerTest, showPads } = createPadcheck({ window, controls, connectionIssue })
  const audio = createAudio({ window, signal })
  const { prepareAudio, unlock, audioState, cue, mix, menuMix, mixReplay, mixPodium, silence } = audio
  const listenLabel = () => controls.hasTouch ? tr(words.menuTapForSound) : tr(words.menuClickForSound)
  const profiles = [cleanPlayer(saved.first), cleanPlayer(saved.second || { skin: 1, car: 1 })]
  const studio = createStudio({ window, signal })
  studio.cast.prepareModels(profiles[0].skin)
  const graphics = createGraphics({ window, signal, canvas, studio, controls })
  const { sceneReady, loadScene, render, interruptScene } = graphics
  const previewActions = { requestKart: studio.cast.requestKart, greet: seat => greet(exhibit, seat) }
  const session = {
    settings, controls, studio, graphics, audio, dispose,
    world: undefined, local: undefined, controllers: 0, screen: 'home', room: undefined, paused: false,
  }
  const touch = createMobile(window, session, button, icon, notice)
  const { tilt } = touch
  const localReports = localPlay || document.documentElement.hasAttribute('data-no-reports')
  const diagnostics = raceDiagnostics(window, session, touch, localReports, signal)
  const { journal } = diagnostics
  // A driver name follows the persona until the player explicitly names
  // that seat. Text equality alone loses a chosen name like 'Roxy'.
  const named = profiles.map((p,i) => saved.named?.[i] === true || p.name !== pilots[p.skin])
  let options = cupRules({ circuit: 0, level: 0, laps: 3, power: 1, ...saved.options })
  let mode = 'quick',
    editingRules = false,
    setupStep = 0,
    dialogSeq = 0
  // Driver choices belong to each seat in turn. The final step belongs to
  // both drivers, with the first controller handling the course and rules.
  const sharedSetup = () => mode === 'split' && setupStep === profiles.length
  const setupSeat = () => sharedSetup() ? 0 : setupStep
  const setupDriver = () => profiles[setupSeat()]
  function menuOwner() {
    if (mode !== 'split') return
    switch (session.screen) {
      case 'setup': case 'browse': case 'rename': return setupSeat()
      case 'race-rules': case 'playlist': case 'guide': return 0
    }
  }
  let socket,
    myId,
    code = localPlay ? '' : roomCode(new URLSearchParams(location.search).get('salon')),
    publicRoom = false,
    panel = 'controls',
    remove,
    origins = [],
    ticket,
    resumeBy = 0,
    wasReady = false,
    acceptedRules = 0
  let assists,
    online = false,
    acc = 0,
    last = 0,
    sent = 0
  let cup
  let setupSeed = seedSource()
  let focusByPad = false,
    toastTimer
  let film, clips = [], playback
  const skip = $('#skip')
  const loading = sceneLoader({ modal, button, icon, notice, restoreControl, graphics })
  // An automatic name belongs to the skin. Saving it as an edit could
  // overwrite a name chosen in another tab when this page changes drivers.
  const selection = i => named[i] ? profiles[i] : { skin: profiles[i].skin, car: profiles[i].car }
  const persist = storage.writer(() => ({ settings, options, first: selection(0), second: selection(1), named }))
  let storageWarning = false
  const save = () => {
    if (signal.aborted) return
    try {
      persist()
    } catch {
      if (!storageWarning) window.queueMicrotask(() => notice(tr(words.menuSavingUnavailable)))
      storageWarning = true
    }
  }
  function notice(message) {
    if (signal.aborted) return
    const parent = modal.open ? modal : document.body
    if (toast.parentElement !== parent) parent.append(toast)
    toast.hidden = false
    toast.textContent = message
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      toast.hidden = true
    }, 2700)
  }

  // Keep the tester reachable after any interruption, including a lost
  // native controller with no saved Sony permission.
  let padSeen = false
  function showControllerTools() {
    if (session.controllers) padSeen = true
    const count = session.controllers || (padSeen ? 1 : 0)
    if (count) document.body.dataset.pads = String(count)
    else delete document.body.dataset.pads
  }
  function sonyChanged() {
    if (signal.aborted) return
    if (sonyPads.active() || settings.sony?.length) padSeen = true
    showControllerTools()
    if (session.screen === 'test') showPads()
  }
  // A background tab must not restore a stale opt-in when the player
  // explicitly released the device from another tab.
  function syncSony() {
    const before = settings.sony
    try {
      storage.syncSony(settings)
    } catch { return }
    sonyPads.sync(before)
    sonyChanged()
  }
  listen(window, 'storage', event => {
    if (event.key === storage.key || event.key === null) syncSony()
  })
  listen(window, 'pageshow', event => { if (event.persisted) syncSony() })
  const sonyPads = sonySupport({ window, signal, settings, save, controls, changed: sonyChanged })
  sonyChanged()

  function dialogContents(html) {
    loading.clear()
    if (toast.parentElement !== document.body) document.body.append(toast)
    if (modal.childElementCount)
      for (const animation of modal.getAnimations({ subtree: true })) animation.cancel()
    if(padHints.parentElement!==home) home.append(padHints)
    modal.innerHTML = html
    modal.querySelector('header [data-go=back]')?.before(padHints)
    if (!html) showHints(padHints, 'home')
  }
  function dialog(name, title, content, wide = false) {
    locale.cancel()
    const previous = session.screen,
      scroll = previous === name ? modal.scrollTop : 0
    toast.hidden = true
    if (previous==='home')homeFocus=document.activeElement
    // Only retain action names, never detached galleries or their canvases.
    // A view that deliberately places focus still takes precedence.
    let returning
    if (!modal.open) menuTrail.length = 0
    else if (previous !== name && ![previous, name].includes('connecting')) {
      const at = menuTrail.findIndex((entry) => entry.screen === name)
      if (at < 0) menuTrail.push({ screen: previous, go: document.activeElement.dataset.go })
      else {
        if (name !== 'pause') returning = menuTrail[at].go
        menuTrail.length = at
      }
    }
    session.screen = name
    dialogSeq++
    modal.className = wide ? 'wide' : ''
    modal.dataset.screen = name
    if (holdsPreview(name)) modal.dataset.preview = ''
    else delete modal.dataset.preview
    const mark =
      name === 'setup'
        ? mode === 'garage'
          ? 'wrench'
          : mode === 'quick'
            ? 'flag-checkered'
            : 'users'
        : symbols[name]
    // The browser focuses and lays out the dialog synchronously on open.
    // Supply its accessible heading first, then mount the live controls.
    const opening = !modal.open
    dialogContents(
      '<header><h2 id="heading">' +
        (mark ? icon(mark) : '') +
        title +
        '</h2>' +
        button('back', '', 'x', 'round', `aria-label="${tr(words.menuClose)}" data-back="${tr(words.back)}"`) +
        button('listen', listenLabel(), 'speaker-high', 'round') +
        '</header>' + (opening ? '' : content)
    )
    if (opening) {
      modal.showModal()
      modal.querySelector('button')?.blur()
      modal.insertAdjacentHTML('beforeend', content)
    } else modal.scrollTop = scroll
    showHints(padHints, name, sharedSetup())
    if (document.body.dataset.device && menuOwner() !== undefined) syncSetupPad()
    // Some views build their live controls immediately after dialog().
    const sequence=dialogSeq
    if(focusByPad && document.body.dataset.device)window.queueMicrotask(()=>{
      if (sequence === dialogSeq && modal.open && !modal.querySelector('.pad:focus'))
        initialFocus(returning && available().find((button) => button.dataset.go === returning))
    })
    animateDialog(modal,previous,name)
  }
  const cadence = raceRate()
  function closeDialog() {
    locale.cancel()
    if (session.world) cadence.reset()
    modal.close()
    session.screen = session.world ? 'race' : 'home'
    dialogContents('')
    followLanguage()
    document.activeElement?.blur()
    if (session.screen==='home'){
      revealHome(home)
      if(document.body.dataset.device) initialFocus(homeFocus)
    }
  }
  function soundIcon() {
    if (signal.aborted) return
    const state = audioState()
    const playing = soundEnabled(settings) && state === 'running'
    const missing = state === 'unavailable'
    const label = missing ? tr(words.menuSoundUnavailable) : playing ? tr(words.menuMute) : tr(words.menuEnableSound)
    const prompt = !playing && soundEnabled(settings) && !missing
    soundButton.innerHTML = icon(playing ? 'speaker-high' : 'speaker-slash') + (prompt ? label : '')
    soundButton.classList.toggle('prompt', prompt)
    soundButton.setAttribute('aria-label', label)
    document.body.classList.toggle('blocked', prompt && state !== 'initial')
    const info = $('#audio-info')
    if (info && missing) info.textContent = tr(words.menuBrowserSoundUnavailable)
    else if (info && audio.samplesMissing)
      info.textContent = tr(words.menuFallbackSounds)
  }
  function wake() {
    if (soundEnabled(settings) && audioState() !== 'running') unlock(settings, soundIcon)
  }
  soundIcon()
  touch.apply()
  fullButton.hidden = !document.fullscreenEnabled
  listen(document, 'fullscreenchange', () => {
    fullButton.innerHTML = icon(document.fullscreenElement ? 'arrows-in' : 'arrows-out')
    fullscreenText(document)
  })
  // Keep the assigned seat and its button prompts through short gaps. The
  // poller blocks its controls while the controller is waiting for input.
  function syncSetupPad(devices) {
    const seat = menuOwner()
    const pad = connected(seat, devices)
    if (pad) markDevice(seat, pad)
    else clearDevice()
  }
  function seatInfo(devices) {
    const seat = setupSeat()
    const source = connected(seat, devices) ? tr(words.splitController, seat + 1) : tr(words.keyboard)
    return tr(words.playerTag, seat + 1) + ' · ' + source
  }
  function padInfo() {
    if (session.controllers)
      return session.controllers === 1 ? tr(words.menuOneControllerConnected) : tr(words.menuControllersConnected, session.controllers)
    if (!window.isSecureContext) return tr(words.menuMobileControllerHttps)
    return tr(words.menuActivateControllers)
  }
  function commands(split = false, network = false) {
    const showTouch = touch.visible(split)
    const mobile = touch.driving(showTouch)
    const symbol = (label, art) => '<span role="img" aria-label="' + label + '">' + art + '</span>'
    const directions = symbol(tr(words.menuArrowKeys), icon('arrow-left') + icon('arrow-left'))
    const pad = padLegend(split)
    const columns = [
      [tr(words.action), tr(words.menuSteer), tr(words.accelerate), tr(words.brake), tr(words.driftAction), tr(words.item), tr(words.camera),
        network ? tr(words.menu) : tr(words.pause), tr(words.menuFreeLook), tr(words.menuZoom), tr(words.recenter)],
      [icon('game-controller') + pad.heading, pad.steer, ...pad.keys, ...pad.orbit],
    ]
    const keyboard = icon('keyboard')
    if (split)
      columns.push(
        [keyboard + tr(words.menuPlayerKeyboard, 1), ...keyboardLegend(0, true), ...keyboardOrbit(0)],
        [keyboard + tr(words.menuPlayerKeyboard, 2), ...keyboardLegend(1, true), ...keyboardOrbit(1)]
      )
    else {
      columns.push([keyboard + tr(words.keyboard), ...keyboardLegend(0, false), ...keyboardOrbit(0)])
      if (showTouch)
        columns.push([
          icon('hand-tap') + tr(words.menuTouch),
          mobile && touch.canTilt() ? tr(words.touchTiltHint) : symbol(tr(words.menuLeftAndRight), icon('caret-left') + icon('caret-right')),
          mobile && touch.throttle() ? tr(words.prefsAutomatic) : touchKeys.gas,
          touchKeys.brake,
          touchKeys.drift,
          touchKeys.use,
          symbol(tr(words.switchCamera), icon('camera-rotate')),
          symbol(tr(words.pause), icon('pause')),
          tr(words.menuDrag),
          tr(words.menuPinch),
          tr(words.menuDoubleTap),
        ])
    }
    const noBoxes = (network ? session.room?.options : session.world ?? options)?.boxes === 'off'
    if (noBoxes) for (const column of columns) column.splice(5, 1)
    return (
      '<table class="commands">' +
      (mobile ? '<caption>' + touch.guide() + '</caption>' : '') +
      columns[0]
        .map(
          (_, row) =>
            '<tr>' +
            columns
              .map((col, i) =>
                !i || !row
                  ? '<th>' + col[row] + '</th>'
                  : '<td><kbd>' + col[row].replace('← →', directions).split('|').join('</kbd> / <kbd>') + '</kbd></td>'
              )
              .join('') +
            '</tr>'
        )
        .join('') +
      '</table>'
    )
  }

  function guide() {
    const current = cupActive(cup) ? cup : null
    const courses = current?.courses ?? options.playlist
    const stage = current?.played ?? 0
    const map = courses?.[stage] ?? options.circuit
    const round = courses ? (stage + 1) + ' / ' + courses.length + ' · ' : ''
    const split = mode === 'split'
    const lineup = profiles
      .slice(0, split ? 2 : 1)
      .map(avatar)
      .join('')
    dialog(
      'guide',
      tr(words.controls),
      `<div class="race-line ${mapClass(map)}">
        <div><b>${round}${circuitNames.at(map)}</b>${courseBriefing(map)}<span>${details(options)}</span>
        <span class="field-summary">${fieldSummary(split ? 2 : 1)}</span></div>${lineup}
      </div>` +
        itinerary(courses, stage) +
        objective(options) +
        commands(split) +
        cameraTip() +
        reserve(options) +
        footer(
          button('back', tr(words.back), 'arrow-left') +
            action('race', tr(words.start), 'flag-checkered', 'data-primary')
        ),
      true
    )
  }
  let helpFromSettings = false
  function help() {
    if (!['test', 'pair', 'items'].includes(session.screen)) helpFromSettings = session.screen === 'settings'
    dialog(
      'help',
      tr(words.controls),
      stack(
        commands(session.world && session.local.length === 2, online) +
          cameraTip() +
          objective(session.world ?? options) +
          reserve(session.world ?? options) +
          advice(tr(words.drift), tr(words.menuDriftTip)) +
          advice(tr(words.menuForks), tr(words.menuForksTip)) +
          advice(tr(words.menuDanger), tr(words.menuDangerTip)) +
          advice(tr(words.drafting), tr(words.menuSlipstreamTip)) +
          advice(tr(words.splitScreen), tr(words.menuSplitControlsTip)) +
          '<p id="pads">' +
          padInfo() +
          '</p>' +
          footer(
            button('pair', tr(words.pairing), 'link-simple') +
              button('test', tr(words.testControllers), 'game-controller') +
              button('items', tr(words.menuItemsAndObstacles), 'lightning')
          )
      ),
      true
    )
  }
  function rumbleControl() {
    const [label, gain] = rumbleLevels[settings.rumble]
    return line(
      tr(words.vibration),
      button(
        'strength',
        label + icon('caret-right'),
        '',
        'soft' + (gain ? ' on' : ''),
        `aria-label="${tr(words.menuChangeVibration, label.toLowerCase())}"`
      )
    )
  }
  const tutorial = () => lessonMenu({
    dialog, action, button, stack, localPlay,
    mobileGuide: touch.guide(true),
  })
  let testReturn, testParent
  function padReturn(next) {
    if (session.screen === next) return
    if (session.screen === 'test' || session.screen === 'pair') {
      testParent = testParent === next ? null : session.screen
      return
    }
    testParent = null
    testReturn = ({
      home: closeDialog, settings: preferences, tutorial, pause: pauseMenu,
    })[session.screen] ?? help
  }
  function padTest() {
    padReturn('test')
    controllerTest({dialog, button, rumbleControl, settings, home:!session.world, sony:sonyPads.label, busy:sonyPads.busy, active:sonyPads.active})
  }
  function bonuses() {
    const cards = items.slice(1).map((name, i) =>
      `<div class="bonus">${itemArt(i + 1)}<p><strong>${name}</strong> ${itemTip(i + 1)}</p></div>`
    )
    dialog(
      'items',
      tr(words.menuItemsAndObstacles),
      '<div class="bonuses">' +
        cards.join('') +
        '</div>' +
        footer(
          advice(tr(words.menuOnTrack), tr(words.menuObstaclesTip)) +
            button('help', tr(words.controls), 'arrow-left')
        ),
      true
    )
    paintBottle(modal)
  }
  function cycleCamera(seat) {
    if (session.screen !== 'race' || session.paused || session.world.lesson) return
    settings.cameras[seat] = (settings.cameras[seat] + 1) % cameraNames.length
    save()
  }
  const bindUI = bindingEditor({ window, signal, controls, dialog, button, action, icon, highlight, settings, save })
  const prefs = preferenceMenu({
    modal, dialog, button, icon, highlight, settings, cameraKeys,
    change(key) {
      if (!key || key === 'rumble') stopRumble()
      if (!key || key.startsWith('touch')) touch.apply()
      if (!key || soundOptions.some((o) => o.key === key)) {
        $('#audio-info').textContent = ''
        unlock(settings, soundIcon, key === 'sound' && settings.sound)
        soundIcon()
      }
      save()
    },
  })
  const reports = reportMenu({ modal, dialog, button, notice, journal })
  const settingsSeat = () => document.body.dataset.device ? controls.profileSlot(activeSeat) : 0
  function preferences() {
    const resume = ['test', 'pair', 'help', 'bindings', 'language', 'reports'].includes(session.screen)
    prefs.open(settingsSeat(), resume)
    soundIcon()
  }

  // The chooser can be opened directly from the title or from a paused
  // race's settings. Keep the owner's selection, scroll and input focus.
  let languageParent
  function languageMenu() {
    if (session.screen !== 'language') languageParent = session.screen
    const option = (value, name) => {
      const selected = locale.mode === value
      return button('language-' + value, name + (selected ? icon('check') : ''), '',
        selected ? 'action' : 'soft', 'aria-pressed="' + selected + '"' + (selected ? ' data-primary' : ''))
    }
    const name = code => '<span lang="' + code + '">' + languages[code] + '</span>'
    const auto = tr(words.automatic) + ' <small>' + name(locale.detected()) + '</small>'
    dialog('language', tr(words.language), '<div class="stack">' + option('auto', auto) +
      Object.keys(languages).map(code => option(code, name(code))).join('') + '</div>')
    if (!document.body.dataset.device) modal.querySelector('[data-primary]').focus()
  }
  function leaveLanguages() {
    if (languageParent === 'settings') preferences()
    else {
      closeDialog()
      if (!document.body.dataset.device) $('#home [data-go=language]').focus({ preventScroll: true })
    }
  }
  async function chooseLanguage(value, manual) {
    let stored
    try {
      stored = await locale.select(value, manual)
    } catch {
      return notice(tr(words.localeLoadError))
    }
    if (signal.aborted || stored === undefined) return
    homeText(document, localPlay)
    soundIcon()
    touchText()
    if (manual) leaveLanguages()
    else if (session.screen === 'home') showHints(padHints, 'home')
    else if (session.screen === 'language') languageMenu()
    if (!stored) notice(tr(words.menuSavingUnavailable))
  }
  function followLanguage() {
    if (locale.mode === 'auto' && locale.active !== locale.detected() &&
        ['home', 'race', 'language'].includes(session.screen)) chooseLanguage('auto', false)
  }
  listen(window, 'languagechange', () => {
    if (session.screen === 'language') {
      const tag = modal.querySelector('small span')
      tag.lang = locale.detected()
      tag.textContent = languages[tag.lang]
    }
    followLanguage()
  })

  const screens = !localPlay && roomScreens({ icon, button, action, avatar, course, details })
  function multiplayer() {
    if (localPlay) return closeDialog()
    dialog('multi', tr(words.multiplayer), screens.multi(!!code), true)
    const entry = $('#code')
    entry.value = code
    entry.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.repeat) dispatch('join')
    }
  }
  function restoreControl(before) {
    // A live update may replace every control in the room. The ticket
    // and invite panel can both offer the same action.
    const list = available()
    const target = list.includes(before)
      ? before
      : list.find((b) => b.dataset.go === before.dataset.go && !!b.closest('#pitPane') === !!before.closest('#pitPane'))
    if (target && focusByPad) highlight(target)
    else if (target) target.focus({ preventScroll: true })
    else if (focusByPad) initialFocus()
  }
  function roomSocket() {
    const ws = new WebSocket(raceUrl(location.host, location.protocol), raceProtocol)
    ws.binaryType = 'arraybuffer'
    return ws
  }
  function directory() {
    disconnect()
    dialog('rooms', tr(words.publicList), screens.directory(), true)
    const ws = (socket = roomSocket())
    const timeout = connectionTimer = window.setTimeout(() => ws.close(), connectTimeoutMs)
    ws.onopen = () => {
      if (socket === ws) send({ type: 'watch' })
    }
    ws.onmessage = (event) => {
      if (socket !== ws) return
      window.clearTimeout(timeout)
      const message = readPacket(event.data)
      if (message.type === 'error') {
        disconnect()
        multiplayer()
        return notice(roomError(message))
      }
      if (message.type !== 'rooms') return
      const focused = document.activeElement
      $('.openGrid').innerHTML = screens.listing(message.list)
      if (focused.dataset.go?.startsWith('join-')) restoreControl(focused)
    }
    ws.onclose = () => {
      window.clearTimeout(timeout)
      if (socket === ws) {
        const focused = document.activeElement
        $('.openGrid').innerHTML = button('rooms', tr(words.menuRefresh), 'arrow-clockwise')
        if (focused.dataset.go?.startsWith('join-')) restoreControl(focused)
      }
    }
  }

  const captionFor = (key, current = currentChoice(key)) =>
    traits[key]?.[current] || specs(key, options, setupDriver(), sharedSetup() && profiles[1])
  function choiceGrid(key, current) {
    const [title, names] = choices[key]
    const caption = captionFor(key, current)
    const symbol = { level: 'trophy', laps: 'flag-checkered', power: 'lightning' }[key]
    const choicesRow = names.map((name, i) =>
      button(
        'pick-' + key + '-' + i,
        key === 'laps'
          ? String(i + 1)
          : name + (key === 'power' && i ? `<small>${tr(words.menuPowerIncrease, Math.round((powerScale[i] - 1) * 100))}</small>` : ''),
        '',
        'choice ' + (i === current ? 'picked' : ''),
        `aria-pressed="${i === current}"` + (key === 'laps'
          ? ` aria-label="${lapCount(name)}"` + (name < minimumLaps(options) ? ' disabled' : '') : '')
      )
    )
    return `<section class="group ${key}" aria-labelledby="${key}">
      <h3 id="${key}">${icon(symbol)}${tr(title)}</h3>
      <div class="segments">${choicesRow.join('')}</div>
      <p>${caption}</p>
    </section>`
  }
  function currentChoice(key) {
    if (key === 'laps') return options.laps - 1
    const source = key === 'skin' || key === 'car' ? setupDriver() : options
    return mod(source[key], choices[key][1].length)
  }

  const canSetRules = () => mode === 'split' ? sharedSetup() :
    !['garage', 'join'].includes(mode) && (mode !== 'edit' || editingRules)
  let inspections
  function browse(key) {
    // A tab change previews another category. Keep the equipped checkmark
    // independent of the last model inspected by each player on this visit.
    if (session.screen !== 'browse') inspections = new Map()
    const current = currentChoice(key)
    const names = choices[key][1]
    const cards = names.map((name, i) =>
      button(
        'pick-' + key + '-' + i,
        artwork(key, i) + '<b>' + name + '</b>' + (i === current ? icon('check') : ''),
        '',
        'model',
        `aria-pressed="${i === current}" style="--slot:${i}" data-index="${i}"` +
          (i === current ? ' data-primary' : '')
      )
    )
    // Online rooms draw their authoritative seed only when the race starts.
    const sample =
      key === 'circuit' && (mode === 'host' || mode === 'edit')
        ? `<small class="map-sample">${tr(words.menuTrackPreview)}</small>`
        : ''
    dialog(
      'browse',
      (mode === 'split' ? tr(words.playerTag, setupSeat() + 1) + ' · ' : '') + tr(catalogs[key]) + sample,
      `<div class="exhibit ${key}"><div class="display" aria-live="polite"></div>
      <div class="catalog" style="--count:${names.length};--half:${Math.ceil(names.length / 2)}">${cards.join('')}</div></div>`,
      true
    )
    const index = inspections.get(key) ?? current
    gallery($('.exhibit'), key, index, names, currentChoice('circuit'), options, setupSeed,
      (id) => { if (!sceneReady(id)) loadScene(id).catch(() => {}) }
    )
    if (focusByPad) highlight($('.model.inspect'))
  }
  function lane(key, index) {
    const [title, names] = choices[key]
    const stage = key === 'circuit' && options.playlist ? ' 1 / ' + options.playlist.length : ''
    const facts = key === 'circuit' && courseFacts(index, options.laps)
    const note = facts
      ? `<strong>${facts.grade}</strong> · ${facts.lap}<br>${facts.turns}`
      : traits[key][index]
    const middle = `${artwork(key, index)}
      <span class="lane-copy">
        <span class="lane-title">${tr(title)}${stage}
          <span class="steps" aria-hidden="true" style="--count:${names.length};--slot:${index}"></span>
        </span>
        <span class="lane-name"><b>${names[index]}</b>${icon('caret-right')}</span>
        <span class="quirk">${note}</span>
      </span>`
    const description = facts ? [facts.grade, facts.lap, facts.turns].join(' · ') : note
    const category = tr(catalogs[key]).toLowerCase()
    const label = tr(words.menuBrowseCategory, category, names[index], index + 1, names.length, description)
    return { middle, label }
  }
  function carousel(key, index, cls = 'picker') {
    const title = tr(choices[key][0])
    const { middle, label } = lane(key, index)
    const arrow = (dir, symbol) =>
      button(
        'cycle-' + key + '-' + dir,
        '',
        symbol,
        'round',
        `aria-label="${dir === 'next' ? tr(words.menuNextChoice, title) : tr(words.menuPreviousChoice, title)}"`
      )
    return `<section class="group ${key}" aria-label="${title}">
      <div class="carousel ${cls}">
        ${arrow('prev', 'caret-left')}
        ${button('browse-' + key, middle, '', 'browse', `aria-label="${label}" aria-haspopup="dialog"`)}
        ${arrow('next', 'caret-right')}
      </div></section>`
  }
  let editor
  const chart = (id) => routeMap(id, setupSeed, options)
  function leaveRules(draft) {
    const origin = editor.origin
    editor = null
    if (draft) options = cupRules(draft)
    setup(draft ? 'rules' : 'return')
    if (focusByPad) highlight($(`[data-go="${origin}"]`))
  }
  function leavePlaylist(courses) {
    editor = null
    if (courses) options = cupRules({ ...options, circuit: courses[0], playlist: courses })
    setup(courses ? 'playlist' : 'return')
    if (focusByPad) highlight($('[data-go="playlist"]'))
  }
  function fieldSummary(people, network = false, held = 0) {
    const { total, humanLabel, bots, info } = field(options, people, held)
    const seats = held
      ? tr(words.menuGridWithReservations, people, held, bots)
      : network && bots ? tr(words.menuGridWithAutoBots, humanLabel, bots) : tr(words.menuGridWithBots, humanLabel, bots)
    return `<strong>${tr(words.driverCount, total)}</strong> <small title="${info}">${seats}</small>`
  }

  // Keep the active control and preview mounted while changing the field
  // size or receiving new lobby members during a host's edit.
  function fieldSize(step = 0) {
    const control = $('.racers')
    if (!control) return
    const people = editingRules ? session.room.members.length : mode === 'split' ? 2 : 1
    const held = editingRules ? session.room.recovering || 0 : 0
    const minimum = Math.max(minRacers, people + held)
    const previous = racersFor(options)
    const size = minimum + mod(Math.max(previous, minimum) - minimum + step, maxRacers - minimum + 1)
    if (size !== previous) {
      options.racers = size
      save()
    }
    const summary = fieldSummary(people, editingRules || mode === 'host', held)
    const count = control.querySelector('.browse')
    if (count.innerHTML !== summary) count.innerHTML = summary
    for (const button of control.querySelectorAll('button')) button.disabled = minimum === maxRacers
  }
  // Keep the scene, input focus and unrelated animations alive while browsing
  // the rail. In particular, a steering tap must never redraw the lap chart.
  function refreshSetup(change, dir) {
    const room = $('.showroom')
    const driver = setupDriver()
    const crew = change === 'random' && !sharedSetup()
    const course = change === 'circuit' || (change === 'random' && canSetRules())
    for (const key of Object.keys(catalogs)) {
      if (key !== change && !(key === 'circuit' ? course : crew)) continue
      const badge = room.querySelector('.' + key + ' .browse')
      if (!badge) continue
      const { middle, label } = lane(key, currentChoice(key))
      if (label === badge.getAttribute('aria-label')) continue
      badge.innerHTML = middle
      badge.setAttribute('aria-label', label)
    }
    if (crew || change === 'skin') {
      $('#name').value = driver.name
      const portrait = $('.slots .on .avatar')
      if (portrait) portrait.outerHTML = avatar(driver)
    }
    const rule = $('.raceOptions .' + change)
    if (rule) {
      const value = currentChoice(change)
      rule.querySelectorAll('.choice').forEach((button, i) => {
        button.classList.toggle('picked', value === i)
        button.setAttribute('aria-pressed', value === i)
      })
      rule.querySelector('p').innerHTML = captionFor(change, value)
    }
    if ($('.raceOptions')) {
      if (crew || change === 'car') $('.power p').innerHTML = captionFor('power')
      if (course) $('.laps p').innerHTML = captionFor('laps')
      if (course || change === 'power' || change === 'laps')
        $('.course-tools .course-chart').outerHTML = chart(options.circuit)
    }
    present(room, change, dir, driver, currentChoice('circuit'), previewActions)
    if (course) loading.wait(options.circuit)
  }
  function splitSteps() {
    const steps = [...profiles, null].map((profile, i) => {
      const current = i === setupStep ? ' class="on" aria-current="step"' : i < setupStep ? ' class="done"' : ''
      const label = profile ? tr(words.playerTag, i + 1) : tr(words.menuRace)
      return `<li data-step="${i}"${current}>${profile ? avatar(profile) : icon('flag-checkered')}<span class="seat-name">${label}</span>${i < setupStep ? icon('check') : ''}</li>`
    })
    return `<section class="split-steps"><ol class="slots">${steps.join('')}</ol><p id="pads" aria-live="polite">${seatInfo()}</p></section>`
  }
  function setup(change, dir) {
    if (change && change !== 'return') save()
    if (session.screen === 'setup' && change) return refreshSetup(change, dir)
    const titles = {
      garage: words.garage,
      quick: words.quickRace,
      split: words.splitScreen,
      host: words.menuCreateRoomTitle,
      join: words.join,
      edit: words.myDriver,
    }
    const launch = {
      garage: words.menuSave,
      quick: words.menuContinue,
      split: sharedSetup() ? words.menuContinue : words.menuRace,
      host: words.menuCreateRoom,
      join: words.join,
      edit: words.confirm,
    }
    const ownRules = canSetRules()
    const split = mode === 'split'
    const p = setupDriver()
    const next = split && setupStep + 1 < profiles.length ? tr(words.prefsPlayerNumber, setupStep + 2) : tr(launch[mode])
    const circuit = currentChoice('circuit')
    const race = ownRules
      ? '<div class="raceOptions">' +
        choiceGrid('level', options.level) +
        choiceGrid('laps', options.laps - 1) +
        choiceGrid('power', options.power) +
        '</div>'
      : ''
    const name = sharedSetup() ? '' :
      `<div class="identity"><label for="name"><span>${tr(words.menuName)}</span></label><input id="name" aria-label="${tr(words.driverName)}" placeholder="${tr(words.menuYourName)}" maxlength="12" autocomplete="off">` +
      button('rename','','keyboard','rename-open',`aria-label="${tr(words.menuEditDriverName)}"`)+'</div>'
    dialog(
      'setup',
      tr(titles[mode]),
      (split ? splitSteps() : '') +
        '<div class="setup">' +
        showroom(p, carousel, ownRules ? circuit : null, sharedSetup()) +
        (ownRules ? fieldControl() + courseTools(options, chart, button) : '') +
        race +
        '</div>' +
        footer(
          name +
            '<div class="commit">' +
            button('random', tr(words.menuRandom), 'arrow-clockwise') +
            action('launch', next, ownRules || split ? 'caret-double-right' : 'check', 'data-primary') +
            '</div>'
        ),
      true
    )
    if (name) $('#name').value = p.name
    if (ownRules) fieldSize()
    present($('.showroom'), change, dir, p, circuit, previewActions)
    loading.wait(options.circuit)
  }
  function cycle(key, stepBy) {
    const p = setupDriver()
    const n = choices[key][1].length
    if (key === 'skin' || key === 'car') {
      p[key] = mod(p[key] + stepBy, n)
      if (!named[setupSeat()]) p.name = pilots[p.skin]
    } else if (key === 'laps') {
      const first = minimumLaps(options)
      options.laps = first + mod(options.laps - first + stepBy, n - first + 1)
    } else if (key === 'circuit') {
      const i = mod(options[key] + stepBy, n)
      options[key] = i === n - 1 ? -1 : i
      if (options.playlist) options.playlist = [options[key], ...options.playlist.slice(1)]
    } else options[key] = mod(options[key] + stepBy, n)
  }
  function launch() {
    if (mode === 'edit' && (resumeBy || session.room.recovering))
      return notice(tr(words.menuConfirmAfterReconnect))
    save()
    if (mode === 'split' && !sharedSetup()) {
      setupStep++
      return setup()
    }
    if (mode === 'garage') return closeDialog()
    if (mode === 'host' || mode === 'join') return connect()
    if (mode === 'edit') {
      send({
        type: 'setup',
        profile: profiles[0],
        options: editingRules ? options : undefined,
        ready: wasReady && acceptedRules === session.room.revision,
        revision: session.room.revision,
      })
      return lobby()
    }
    guide()
  }
  function roomLinks() {
    return origins.map((base) => base + '/?salon=' + session.room.code)
  }
  function lobby() {
    if (remove && (!isHost() || !session.room.members.some(p => p.id === remove))) remove = null
    const links = roomLinks()
    const before = session.screen === 'room' ? document.activeElement : null
    dialog(
      'room',
      session.room.public ? tr(words.menuPublicRoom) : tr(words.menuPrivateRoom),
      screens.lobby({
        room: session.room,
        me: myId,
        panel,
        remove,
        links,
        share: !!navigator.share,
        controls: objective(session.room.options) + commands(false, true) + reserve(session.room.options),
        confirmRules: acceptedRules !== session.room.revision,
      }),
      true
    )
    if (panel === 'invite')
      links.forEach((url, i) => {
        $('#link' + i).value = url
      })
    if (before?.dataset.go) restoreControl(before)
  }
  function cheer({ id, index }) {
    const radio = $('#radio')
    const member = session.room.members.find((p) => p.id === id)
    if (!radio || !member) return
    radio.textContent = cleanPlayer(member).name + ' · ' + reactionText(index)
    radio.animate(
      [
        { opacity: 0, transform: 'translateY(20%)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 240 }
    )
  }
  async function invite(kind, i) {
    const isCode = kind === 'copycode'
    const url = isCode ? session.room.code : roomLinks()[i]
    if (!url) return
    try {
      if (kind === 'share') await navigator.share({ title: document.title, url })
      else {
        await navigator.clipboard.writeText(url)
        notice(isCode ? tr(words.menuCodeCopied) : tr(words.menuLinkCopied))
      }
    } catch (error) {
      if (signal.aborted || error.name === 'AbortError') return
      if (!isCode) $('#link' + i)?.select()
      notice(url)
    }
  }

  function mySeat() {
    return session.room.members.find((p) => p.id === myId)
  }
  function isHost(room = session.room) {
    return roomHost(room)?.id === myId
  }
  function send(message) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }
  function setReady(value) {
    send({ type: 'ready', value, revision: session.room.revision })
  }
  function returnToLobby(ready) {
    if (ready && acceptedRules === session.room.revision) setReady(true)
    lobby()
  }
  function disconnect() {
    window.clearTimeout(connectionTimer)
    const prev = socket
    retiring?.close(closeCode.normal)
    retiring=null
    if (session.room) code = ''
    socket = session.room = ticket = remove = null
    origins = []
    panel = 'controls'
    resumeBy = 0
    prev?.close(closeCode.normal)
  }
  function waitForRecovery() {
    diagnostics.network(true)
    session.paused = true
    touch.show(false)
    silence()
  }
  function connect(resuming = false) {
    if (!resuming) {
      disconnect()
      // A cold client must be ready for any host selection before joining.
      if (loading.wait(undefined, profiles[0], connect)) return
      dialog('connecting', tr(words.connecting), button('back', tr(words.cancel), 'x'))
    }
    const ws = (socket = roomSocket())
    ws.encodeInput = createInputEncoder()
    const readUpdate = createPacketReader()
    const fail = (message, removed = false) => {
      if (socket !== ws) return
      // A confirmed finish owns its local clip and scoreboard independently
      // of the lobby. Keep them usable through a late transport loss.
      if (online && session.world && !film) {
        const prior = session.room.code
        disconnect()
        if (!removed) code = prior
        notice(tr(words.menuStandingsSaved))
        return
      }
      if (session.world) {
        diagnostics.end('disconnect')
        quit()
      } else disconnect()
      multiplayer()
      notice(message)
    }
    const timeout = connectionTimer = window.setTimeout(
      () => {
        if (resuming) ws.close()
        else fail(tr(words.menuServerUnresponsive))
      },
      resuming ? Math.min(resumeTimeoutMs, resumeBy - performance.now()) : connectTimeoutMs
    )
    ws.onopen = () => {
      if (socket !== ws) return
      const hello = resuming
        ? { type: 'resume', code: session.room.code, ticket, racing: !!film }
        : { type: mode, profile: profiles[0], options: mode === 'host' ? options : undefined, code, public: publicRoom }
      hello.linked = true
      send(hello)
    }
    ws.onclose = (event) => {
      window.clearTimeout(timeout)
      if (socket !== ws) return
      diagnostics.count('socketDrops')
      // The authority may have launched just before our first start arrived.
      if (session.room && ticket && (event.code === closeCode.lost || (resuming && event.code === closeCode.normal))) {
        const now = performance.now()
        resumeBy ||= now + reconnectMs
        if (now + retryDelayMs < resumeBy) {
          if (film) waitForRecovery()
          notice(film ? tr(words.menuReconnectWithBot) : tr(words.menuReconnectToRoom))
          connectionTimer = window.setTimeout(() => {
            if (socket === ws) connect(true)
          }, retryDelayMs)
          return
        }
      }
      const removed = event.code === closeCode.removed
      fail(removed ? tr(words.menuRemovedByHost) : tr(words.menuRoomConnectionLost), removed)
    }
    ws.onmessage = (event) => {
      if (ws !== socket) return
      const m = readUpdate(event.data)
      if (m.type === 'error') return fail(roomError(m))
      if (m.type === 'identity') {
        if (m.simulation !== raceProtocol) return fail(tr(words.menuServerChanged))
        myId = m.id
        ticket = m.ticket
        origins = loopback(location.hostname) ? (m.links ?? []) : [location.origin]
      }
      if (m.type === 'lobby') {
        window.clearTimeout(timeout)
        const recovered = resuming
        if (recovered) {
          retiring?.close(closeCode.normal)
          retiring = null
          resuming = false
          resumeBy = 0
        }
        // Preserve the rules each guest saw through an editor, replay or podium.
        const host = isHost(m)
        if (!host && session.room?.revision !== m.revision &&
          (session.room || m.options.format || hasRaceRules(m.options))) panel = 'rules'
        if (!session.room || host || m.members.some((p) => p.id === myId && p.ready))
          acceptedRules = m.revision
        session.room = m
        code = session.room.code
        if (session.screen === 'setup' && editingRules) fieldSize()
        if (['room', 'connecting'].includes(session.screen)) lobby()
        if (recovered) notice(tr(words.menuRoomRestored))
      }
      if (m.type === 'react') cheer(m)
      if (m.type === 'start') {
        session.room.cup = m.cup
        panel = m.cup ? 'vote' : 'controls'
        remove = null
        begin(m.seed, m.options, m.drivers, m.slot, m.cup)
      }
      if (m.type === 'state' && session.world) {
        // Send compact controls only after the server demonstrates support.
        // An older server may echo the requested protocol but still use JSON.
        if (event.data instanceof ArrayBuffer) ws.compact = true
        const rebase = resuming
        confirmedAt = performance.now()
        if (resuming) {
          diagnostics.count('reconnects')
          retiring?.close(closeCode.normal)
          retiring = null
          controls.consumeItems()
          lastDrift = false
          cadence.reset()
          last = confirmedAt
          sent = acc = 0
          window.clearTimeout(timeout)
          resuming = session.paused = false
          resumeBy = 0
          notice(tr(words.menuBackAtWheel))
        }
        if (prediction?.receive(m,rebase)) finishRace(m.cup)
      }
    }
  }
  function touchText() {
    $('[data-go=listen]').innerHTML = icon('speaker-high') + listenLabel()
    touch.translate()
  }
  touchText()
  async function steerByTilt() {
    if (tilt.status === 'active') {
      tilt.center()
      diagnostics.count('centers')
      return notice(tr(words.touchCentered))
    }
    const enabled = await tilt.request()
    if (signal.aborted) return
    if ($('.commands')) refreshCommands()
    else if (session.screen === 'tutorial') tutorial()
    notice(enabled ? tr(words.touchReady) : tr(words.touchFallback))
  }
  function refreshCommands() {
    $('.commands').outerHTML = commands(
      session.screen === 'guide' ? mode === 'split' : session.world && session.local.length === 2,
      session.screen === 'room' || online
    )
  }
  // Resize on the next draw so a held frame survives rotation.
  let needsResize = false, displayAspect
  function resize() {
    needsResize = false
    // The stage and its tap targets follow CSS. Rounding a 719 × 720
    // screen to even drawing dimensions must not switch to landscape.
    const { innerWidth, innerHeight, devicePixelRatio } = window
    displayAspect = Math.max(1, innerWidth) / Math.max(1, innerHeight)
    const [width, height] = drawingSize(innerWidth, innerHeight, devicePixelRatio)
    resizeCanvas(canvas, width, height)
  }
  // A paused replay has no continuous draws. Invalidating its held frame
  // lets the Canvas renderer take over even without a seek or rotation.
  listen(document, 'webglcontextlost', () => { needsResize = true }, true)
  listen(window, 'resize', () => {
    needsResize = true
    if (followFocus && modal.open && document.activeElement.matches('.pad, :focus-visible'))
      revealControl(document.activeElement)
  })
  function startLocal() {
    const restart = cupActive(cup) && session.world && !session.world.done
    const seed = restart ? session.world.seed : setupSeed
    const series = cupActive(cup) ? cup : createCup(options, seed)
    const config = series ? { ...options, circuit: series.courses[series.played] } : options
    begin(seed, config, profiles.slice(0, mode === 'split' ? 2 : 1), undefined, series)
  }
  function begin(seed, config, drivers, slot, series, pending = false) {
    if (!pending) diagnostics.request()
    if (loading.wait(config.circuit, drivers[0], () => begin(seed, config, drivers, slot, series, true))) return
    diagnostics.end('restart')
    reset()
    silence()
    session.world = createGame(seed, config, stageGrid(series, drivers), true)
    touch.start()
    cup = series
    prepareCup(cup, session.world)
    if (slot === undefined && !config.practice) setupSeed = seedSource()
    if (config.practice) coach(session.world, controls)
    inputs.length = 0
    lastDrift = false
    online = slot !== undefined
    session.local = online ? [slot] : drivers.map((_, i) => i)
    diagnostics.begin(online, cup)
    assists = session.local.map(createAssist)
    session.paused = false
    film = session.world.lesson ? null : cameraRoll(session.world, session.local)
    prediction = online
      ? predictRace(session.world, slot, film, () => {
        diagnostics.network(true)
        notice(tr(words.menuUnstableConnection))
      }, (world, rebase) => diagnostics.confirm(world, rebase, confirmedAt))
      : null
    clips = []
    playback = null
    skip.hidden = true
    confirmedAt = last = performance.now()
    sent = acc = 0
    closeDialog()
    home.hidden = true
    canvas.hidden = false
    $('[data-go=pause]').hidden = false
    document.body.classList.add('playing')
    // Keep the first paint pending even if pause arrives before that frame.
    needsResize = true
    toast.hidden = true
    revealGrid(session.world.track, document)
  }
  function endRace() {
    diagnostics.end('left')
    playback?.bar?.remove()
    film = playback = null
    clips = []
    skip.hidden = true
    session.world = prediction = cup = null
    $('[data-go=pause]').hidden = true
    session.paused = online = false
    touch.show(false)
    canvas.hidden = true
    // Held previews and replays never reach this point. Release the
    // native HUD before leaving the race, including on a remount.
    canvas.width = 0
    home.hidden = false
    document.body.classList.remove('playing')
  }
  function quit() {
    disconnect()
    endRace()
    reset()
    silence()
    closeDialog()
  }
  function pause(keepPedals = false) {
    if (playback) return results()
    if (!session.world || session.screen === 'results' || session.screen === 'graduated') return
    if (modal.open) return back()
    diagnostics.count('pauses')
    diagnostics.interrupt()
    session.paused = !online || !!resumeBy
    touch.show(false)
    silence()
    session.world.lesson?.interrupt()
    reset(keepPedals === true)
    pauseMenu()
  }
  function displayRate() {
    const world = $('#world')
    const surface = world ?? canvas
    const rate = cadence.read()
    const speed = rate ? tr(words.menuFrameRate, decimal(rate)) + ' · ' : ''
    const pixels = surface.width + ' × ' + surface.height
    return speed + pixels + ' · ' + (world ? words.nameWebGL : words.nameCanvas)
  }
  function pauseMenu() {
    dialog(
      'pause',
      online ? tr(words.menuRaceTitle) : tr(words.pause),
      stack(
        (online ? `<p>${tr(words.menuOnlineRaceContinues)}</p>` : '') +
          action('resume', tr(words.menuResume), 'play') +
          (online ? '' : session.world.lesson ? lessonPause(button) : button('again', tr(words.menuRestart), 'arrow-clockwise')) +
          '<div class="pause-tools">' +
            button('settings', tr(words.settings), 'gear-six') +
            button('test', tr(words.controllers), 'game-controller') +
          '</div>' +
          button('quit', session.world.lesson ? tr(words.menuQuitTutorial) : cup ? tr(words.menuQuitCup) : tr(words.menuQuitRace), 'x') +
          '<p class="race-rate">' + displayRate() + '</p>'
      )
    )
  }
  function finishRace(officialCup) {
    diagnostics.end('finish')
    // Commit exactly once at the finish, before the replay can be skipped,
    // reopened or interrupted. Network finishes already carry the full result.
    if (online) cup = officialCup
    else scoreCup(cup, session.world)
    stopRumble()
    clips = film.cut()
    film = null
    session.paused = true
    touch.show(false)
    if(!settings.autoReplay || !clips.length || document.hidden) return results()
    const key = byScore(session.world) ? 'place' : 'finish'
    showReplay(clips.reduce((a,b)=>a[key] < b[key] ? a : b),true)
  }
  function showReplay(clip,auto=false) {
    if(!clip)return
    // Keep the selected standings with this replay only. Closing the
    // dialog discards the old buttons and the next round gets a new board.
    const origin = !auto && {
      id: clip.id,
      race: !!$('[data-go=score-1][aria-pressed=true]'),
      latter: !!$('.board.latter'),
    }
    reset()
    silence()
    closeDialog()
    session.screen='replay'
    playback = { clip, auto, origin, local: [clip.id], start: performance.now() }
    skip.hidden=false
    $('[data-go=pause]').hidden=true
    if (!auto) direct(playback)
  }
  function direct(tape) {
    const pass = lastPass(tape.clip)
    const bar = tape.bar = document.createElement('div')
    bar.id = 'director'
    const tool = (key, symbol, label) => button('clip-' + key,
      key === 'photo' ? padKey('square') : '', symbol, '', `aria-label="${label}" title="${label}"`)
    bar.innerHTML = tool('ok', 'pause', tr(words.pause)) +
      `<input type="range" aria-label="${tr(words.replayDirector)}" value="0" step="any" max="${motionLength}">` +
      (pass === undefined ? '' : tool('pass', 'lightning', tr(words.replayPass))) +
      tool('line', 'flag-checkered', tr(words.replayLine)) +
      tool('up', 'camera-rotate', tr(words.switchCamera)) +
      tool('photo', 'arrow-left', tr(words.replayPhoto))
    skip.before(bar)
    const slider = tape.slider = bar.querySelector('input')
    tape.angle = 0
    tape.command = key => {
      tape.painted = false
      if (key === 'up') {
        tape.angle = (tape.angle + 1) % 3
        return
      }
      const t = slider.valueAsNumber
      const paused = tape.freeze !== undefined
      if (key === 'ok' && paused) {
        tape.start = performance.now() - (t < motionLength ? t * 1000 : 0)
        tape.freeze = undefined
        bar.firstElementChild.outerHTML = tool('ok', 'pause', tr(words.pause))
        return
      }
      if (!paused) {
        silence()
        bar.firstElementChild.outerHTML = tool('ok', 'play', tr(words.menuReplay))
      }
      if (key === 'photo') tape.save = true
      if (key === 'down') key = Math.abs(t - pass) > 0.001 ? 'pass' : 'line'
      slider.value = key === 'line' ? motionLength : key === 'pass' ? pass
        : key === 'left' ? t - 0.08 : key === 'right' ? t + 0.08 : t
      tape.freeze = slider.valueAsNumber >= motionLength ? showLength : slider.valueAsNumber
    }
    slider.oninput = () => tape.command('seek')
  }
  // Read both layers inside the drawing frame, before WebGL discards it.
  // The chrome lives outside the scene so it never covers the photo.
  function photo() {
    const error = () => notice(tr(words.replayPhotoError))
    try {
      const frame = document.createElement('canvas')
      frame.width = canvas.width
      frame.height = canvas.height
      const c = frame.getContext('2d'), world = $('#world:not([hidden])')
      if (world) c.drawImage(world, 0, 0, frame.width, frame.height)
      c.drawImage(canvas, 0, 0)
      frame.toBlob(blob => {
        if (!downloadFile(window, '.jpg', blob)) error()
      }, 'image/jpeg', 0.95)
    } catch { error() }
  }
  function results() {
    if (session.screen === 'results') return
    const repeat = playback?.origin
    playback?.bar?.remove()
    playback = null
    skip.hidden = true
    const { world } = session
    const podiumResult = resultBoard(world, session.local, cup)
    const { finale, overall, race, mine, winner, won, decided, team, runnerUp, tiebreak } = podiumResult
    const scored = byScore(world)
    const fresh = session.screen !== 'guide' && !repeat
    silence()
    if (fresh) cue(won ? 'finish' : 'place')
    session.paused = true
    touch.show(false)
    const split = session.local.length === 2
    const seat = (id) => driverLabel(session.world.players[id], session.local)
    const badge = (p) => {
      const kind = p.bot ? 'ai' : mine(p) ? 'you' : 'human'
      const label = p.bot ? tr(words.menuComputer) : kind === 'you' ? tr(words.menuYourDriver) : tr(words.player)
      const text = driverLabel(p, session.local)
      return `<em class="driverTag ${kind}" aria-label="${label} · ${text}">${text}</em>`
    }
    const place = team && decided ? tr(words.resultTeamWin, team) : won
      ? split
        ? tr(words.menuPlayerVictory, seat(winner.id))
        : tr(words.menuVictory)
      : decided
        ? tr(words.menuStandings)
        : tr(words.menuTimeUp)
    const outcome = won ? tr(words.menuCupWon) : tr(words.menuFinalStandings)
    const format = world.format && formatName(world)
    const track = circuits[world.track.circuit]
    const title = cup
      ? `<span>${finale ? outcome : tr(words.menuCupRound, cup.played, cup.courses.length)}</span><small>${finale ? tr(words.menuRaceCount, cup.played) : track}${format ? ' · ' + format : ''}</small>`
      : `<span>${place}</span><small>${track} · ${format || lapCount(world.laps)}<i> · ${choices.power[1][world.power]}</i></small>`
    const progress = (p) => Math.min(99, Math.floor((100 * Math.max(0, p.d)) / world.end))
    const mark = (p) => crossing(world, p) ? formatTime(p.finish) : tr(words.percent, progress(p))
    const leader = race[0]
    const gapText = (p, ahead = leader, sign = '') => {
      const seconds = (p.finish - ahead.finish) / hz
      if (!seconds) return tr(words.seconds, 0)
      if (seconds < 0.001) return '&lt; ' + tr(words.menuGapMilliseconds, 1)
      if (seconds < 0.1) return tr(words.menuGapMilliseconds, sign + Math.round(seconds * 1000))
      return tr(words.seconds, sign + decimal(seconds, 2))
    }
    // A split-screen duel may be decided by milliseconds even if the two
    // seats finish behind the leaders. Compare their unrounded clock times.
    const [first, other] = split && !scored ? race.filter((p) => mine(p) && crossing(world, p)) : []
    let drivers = `<span>${tr(words.driver)}</span>`
    if (other && !cup) {
      const duel =
        first.finish === other.finish
          ? tr(words.menuSplitTie)
          : tr(words.menuSplitGap, seat(first.id), gapText(other, first), seat(other.id))
      drivers = '<span class="duel">' + duel + '</span>'
    }
    const flag = crossing(world, leader) ? icon('flag-checkered') : '—'
    // Split a large field into two balanced groups only on compact screens.
    // Both groups stay in order, so rotating a phone never loses a result.
    const sheet = race.length > 6 ? Math.ceil(race.length / 2) : 0
    const pager = sheet
      ? button(
          'ranks',
          `<span>${team ? '2/2' : sheet + 1 + '–' + race.length}${icon('caret-right')}</span>` +
          `<span>${icon('caret-left')}${team ? '1/2' : '1–' + sheet}</span>`,
          '',
          'rankSwitch',
          `title="${tr(words.menuOtherPositions)}"`
        )
      : ''
    const board = (general) => {
      const tab = (id, label, active) =>
        button('score-' + id, label, '', 'cupTab', 'aria-pressed="' + active + '"')
      const tabs = cup
        ? `<span class="cupTabs" role="group" aria-label="${tr(words.menuStandings)}">` +
          tab(0, tr(words.overall), general) +
          tab(1, tr(words.menuRace), !general) +
          '</span>'
        : drivers
      const resultColumn = general ? tr(words.menuRound) : tr(words.menuResult)
      const scoreColumn = general || scored ? tr(words.menuPoints) : tr(words.menuGap)
      const columns = `<span>${resultColumn}</span><span>${scoreColumn}</span>`
      const rows = (general ? overall : race)
        .map((p, i) => {
          const name = cleanPlayer(p).name
          const row = mine(p) ? (p.id === session.local[1] ? ' mine second' : ' mine') : ''
          const group = sheet && i >= sheet ? ' backfield' : ''
          const number = team ? general ? p.place : racePlace(world, p.id) : i + 1
          const detail = team ? tr(words.hudTeam, world.contest.team[p.id] + 1) : cars[p.car]
          // Show actual course progress for racers still on the track.
          const result = general
            ? '<strong class="award">' +
              p.last +
              suffix(p.last, true) +
              ' · +' +
              p.award +
              '</strong>'
            : '<time>' + mark(p) + '</time>'
          const gap = general
            ? pointsLabel(p.points)
            : scored ? pointsLabel(world.contest.score[p.id])
            : world.contest?.out[p.id] ? tr(words.resultOut)
            : i === 0 ? flag
            : crossing(world, p) ? gapText(p, leader, '+') : tr(words.meters, Math.ceil(leader.d - p.d))
          return `<div class="standing${row}${group}" data-rank="${number}" style="--place:${i}">
        <b>${number}</b>${avatar(p)}
        <span title="${name}">${name}<small>${detail}</small></span>${badge(p)}
        ${result}<output>${gap}</output>
      </div>`
        })
        .join('')
      return `<div class="raceColumns"><div class="rankTools">${tabs}${pager}</div>${columns}</div>${rows}`
    }
    const replayButtons = clips
      .map(({ id }) =>
        button(
          'replay-' + id,
          split ? seat(id) : tr(words.menuReplay),
          'play',
          'replayBtn',
          `aria-label="${split ? tr(words.menuReplayPlayerFinish, seat(id)) : tr(words.menuReplayMyFinish)}"`
        )
      )
      .join('')
    let margin = tr(words.menuTrackProgress, progress(leader))
    if (finale) {
      let record = winner.wins === 0 ? tr(words.menuNoWins)
        : winner.wins === 1 ? tr(words.menuOneWin) : tr(words.menuWinCount, winner.wins)
      if (winner.points === runnerUp.points) {
        const best = countback(winner, runnerUp)
        record =
          best < 0
            ? tr(words.menuFinalRaceTiebreak)
            : best
              ? tr(words.menuPositionTiebreak, (best + 1) + suffix(best + 1, true))
              : tr(words.menuMoreWins)
      }
      margin = pointsLabel(winner.points) + ' · ' + record
    } else if (tiebreak) {
      margin = tr(words.resultScoreTiebreak, mark(tiebreak))
    } else if (scored) {
      const score = pointsLabel(world.contest.score[winner.id])
      margin = team ? score : tr(words.resultHeist, score)
    } else if (crossing(world, winner)) {
      const secondFinish = crossing(world, runnerUp)
      const start = clips.find((c) => c.id === winner.id)?.frames?.[0]
      const gain = start ? standings(start).findIndex((p) => p.id === winner.id) : 0
      if (secondFinish === winner.finish) margin = tr(words.menuSameTime)
      else if (gain > 0) margin = gain === 1 ? tr(words.menuLastMomentLead) : tr(words.menuPlacesGained, gain)
      else if (secondFinish && runnerUp !== other) margin = tr(words.menuWinningMargin, gapText(runnerUp))
      else margin = tr(words.menuFinishSpeed, Math.round(winner.v * 3.6))
    } else if (world.contest?.out[runnerUp.id]) margin = tr(words.resultSurvivor)
    const card = podium(podiumResult, margin, replayButtons, badge(winner))
    let actions
    if (cupActive(cup)) {
      const next = circuits[cup.courses[cup.played]]
      actions = action(
        online ? 'return' : 'next',
        online ? tr(words.menuReturnToRoom, next) : tr(words.menuNextTrack, next),
        'caret-double-right',
        'data-primary data-advance'
      )
    } else if (online) actions = action('return', tr(words.rematch), 'users', 'data-primary')
    else
      actions =
        button('change', tr(words.edit), 'wrench') +
        action('again', tr(words.raceAgain), 'arrow-clockwise', 'data-primary')
    dialog(
      'results',
      title,
      `<div class="summary map${session.world.track.circuit}${fresh ? ' debut' : ''}">${card}<div class="board${team ? ' teamRanks' : ''}${sheet ? ' largeField' : ''}" style="--field:${race.length}">${board(!!cup && !repeat?.race)}</div></div>` +
        footer(button('quit', tr(words.menu)) + actions),
      true
    )
    if (cup || sheet) {
      const pane = modal.querySelector('.board')
      // Start with the local result in view, even when a rival is up front.
      const showMyPlace = () =>
        pane.classList.toggle('latter', !!pane.querySelector('.mine')?.classList.contains('backfield'))
      if (repeat) pane.classList.toggle('latter', repeat.latter)
      else showMyPlace()
      pane.onclick = (event) => {
        if (event.target.closest('.rankSwitch')) {
          pane.classList.toggle('latter')
          return
        }
        const tab = event.target.closest('.cupTab')
        if (tab && tab.getAttribute('aria-pressed') !== 'true') {
          pane.innerHTML = board(tab.dataset.go === 'score-0')
          showMyPlace()
        }
      }
    }
    if (repeat) restoreControl($('[data-go=replay-' + repeat.id + ']'))
    if (fresh && decided) celebrate($('.podium'),session.world.seed ^ Math.floor(session.world.tick))
  }
  function back() {
    if (loading.cancel()) {
      if (session.screen === 'setup') loading.wait(options.circuit)
      return
    }
    if (session.screen === 'room' && remove) return dispatch('remove')
    if(session.screen==='rename'){
      nameKey=null
      setup('return')
      if(focusByPad)highlight($('[data-go=rename]'))
      return
    }
    if (session.screen === 'language') return leaveLanguages()
    if (session.screen === 'reports') {
      if (!reports.cancel()) preferences()
      return
    }
    if (session.screen === 'settings' && prefs.cancel()) return
    if (session.screen === 'bindings') {
      if (!bindUI.back()) preferences()
      return
    }
    if (session.screen === 'help' && helpFromSettings) return preferences()
    if (session.screen === 'playlist') return leavePlaylist()
    if (session.screen === 'race-rules') return leaveRules()
    if (session.screen === 'browse') {
      const key = $('[data-primary]').dataset.go.split('-')[1]
      setup('return')
      if (focusByPad) highlight($('[data-go="browse-' + key + '"]'))
      return
    }
    if (session.screen === 'guide' && !session.world) return setup('return')
    if (session.screen === 'guide' && session.world.done) return results()
    if (session.screen === 'help' || session.screen === 'settings' || session.screen === 'guide') {
      if (session.world) pauseMenu()
      else closeDialog()
    } else if (session.screen === 'test' || session.screen === 'pair') {
      stopRumble()
      if (testParent) dispatch(testParent)
      else testReturn()
    } else if (session.screen === 'items') help()
    else if (session.screen === 'setup' && mode === 'edit') {
      returnToLobby(wasReady)
    } else if (session.screen === 'setup' && mode === 'split' && setupStep) {
      setupStep--
      setup()
    } else if (session.screen === 'setup' && ['host', 'join', 'split'].includes(mode)) {
      if (publicRoom && mode !== 'split') directory()
      else multiplayer()
    } else if (session.screen === 'rooms' || session.screen === 'room' || session.screen === 'connecting') {
      disconnect()
      multiplayer()
    } else if (session.screen === 'results' || session.screen === 'graduated') quit()
    else if (session.screen === 'pause') {
      session.paused = !!resumeBy
      closeDialog()
      diagnostics.resume(!!resumeBy)
      last = performance.now()
    } else closeDialog()
  }
  function dispatch(go) {
    if (!go) return
    if (localPlay && go === 'multi') go = 'split'
    const [act, key, dir] = go.split('-')
    if (localPlay && ['rooms', 'host', 'join'].includes(act)) return
    if (!['sound', 'listen', 'preview'].includes(act)) cue((act==='pick'||act==='cycle') && catalogs[key] ? key : 'tap')
    if (act === 'rules' || act === 'format') {
      if (key) return editor.press(key, dir)
      editor = raceEditor(options, { modal, dialog, button, action, leave: leaveRules }, editingRules, act)
      if (focusByPad) highlight($('[data-primary]'))
      return
    }
    if (act === 'playlist') {
      if (key) return editor.press(key, dir, focusByPad)
      const ui = { modal, dialog, button, action, highlight, leave: leavePlaylist }
      editor = cupEditor(options, chart, ui, focusByPad)
      return
    }
    if (session.screen === 'settings' && prefs.press(go)) return
    if (act === 'reports') {
      if (session.screen === 'settings' && !key) return reports.open()
      if (session.screen === 'reports') return reports.press(key)
      return
    }
    if (act === 'language') return key ? chooseLanguage(key, true) : languageMenu()
    if (act === 'bindings') return bindUI.open(settingsSeat())
    if (act === 'bind') return bindUI.press(go)
    if (act==='tutorial') return tutorial()
    if (act === 'tilt') return steerByTilt()
    if (act === 'camera') return cycleCamera(Number(key ?? 0))
    if (act==='rename'){
      if(key)return nameKey?.(key)
      nameKey=renameEditor({dialog,button,input:$('#name'),avatar:avatar(setupDriver()),save:(text,edited)=>{
        if(edited)changeName(text)
        back()
      }})
      return
    }
    if(act==='padHome' && !session.world){
      stopRumble()
      return closeDialog()
    }
    if((act==='sony' || act==='releaseSony') && session.screen==='test'){
      const seq=dialogSeq
      const revision=padRevision
      const current=()=>session.screen==='test' && seq===dialogSeq && (key===undefined || revision===padRevision)
      const job = act === 'releaseSony'
        ? sonyPads.release()
        : sonyPads.select(key===undefined ? null : connected(Number(key)),current)
      job.then(message=>{
        if(!current())return
        showPads()
        if(message)notice(message)
        if(focusByPad)initialFocus()
      })
      return
    }
    if (act==='pair') {
      padReturn('pair')
      stopRumble()
      return pairing(dialog, button, action, key, dir)
    }
    if (act==='learn') return begin(...practice(profiles[0]))
    if (act==='lesson' && session.world?.lesson){
      if (key==='race'){
        quit()
        return dispatch('quick')
      }
      const replay = session.world.done
      session.world.lesson.control(key)
      if (replay && !session.world.done) diagnostics.begin(false, null, performance.now())
      session.paused=false
      closeDialog()
      last=performance.now()
      return
    }
    if (act === 'strength') {
      stopRumble()
      settings.rumble = (settings.rumble + 1) % rumbleLevels.length
      save()
      padTest()
    } else if (act === 'rumble') {
      if (document.hidden || !document.hasFocus()) return
      const seat = Number(key)
      const seq = dialogSeq
      testRumble(connected(seat), settings.rumble).then((ok) => {
        if (session.screen !== 'test' && seq === dialogSeq && ok !== undefined)
          notice(ok ? tr(words.menuVibrationSent, seat + 1) : tr(words.menuVibrationUnavailable, seat + 1))
      })
    } else if (act === 'racers') fieldSize(key === 'prev' ? -1 : 1)
    else if (act === 'pick') {
      const delta = Number(dir) - currentChoice(key)
      cycle(key, delta)
      setup(key, delta < 0 ? 'prev' : 'next')
      if (focusByPad && catalogs[key]) highlight($('[data-go="browse-' + key + '"]'))
    } else if (act === 'browse') browse(key)
    else if (act === 'cycle') {
      cycle(key, dir === 'next' ? 1 : -1)
      setup(key, dir)
    } else if (['sound', 'listen', 'preview'].includes(act)) {
      enableSound(settings, act !== 'sound' || !soundEnabled(settings) || audioState() !== 'running')
      unlock(settings, soundIcon, settings.sound)
      save()
      soundIcon()
      if (session.screen === 'settings') {
        prefs.sync()
        const info = $('#audio-info')
        if (act === 'preview' && !info.textContent)
          info.textContent =
            !settings.music && !settings.effects
              ? tr(words.menuMusicAndEffectsOff)
              : tr(words.menuCheckAudioOutput)
      } else {
        if (audioState() === 'unavailable') notice(tr(words.menuBrowserSoundUnavailable))
        else if (audio.samplesMissing && settings.sound)
          notice(tr(words.menuFallbackSounds))
      }
    } else if (['quick', 'garage', 'split', 'host', 'join', 'edit'].includes(act)) {
      if (act === 'join') {
        code = roomCode(key || $('#code')?.value)
        if (!code) return notice(tr(words.menuCheckRoomCode, codeSize))
      }
      publicRoom = session.screen === 'rooms'
      if (publicRoom) disconnect()
      if (act === 'edit') {
        wasReady = mySeat().ready
        if (!isHost()) setReady(false)
      }
      editingRules = act === 'edit' && isHost()
      if (editingRules) options = { ...session.room.options }
      setupStep = 0
      mode = act
      setup()
    } else if (act === 'random') {
      const shuffle = (key, count = choices[key][1].length) => {
        const current = currentChoice(key)
        // Leave the mystery slot out of the draw and avoid an unchanged pick.
        const next = newSeed() % (current < count ? count - 1 : count)
        cycle(key, next + Number(next >= current) - current)
      }
      if (!sharedSetup()) {
        shuffle('skin')
        shuffle('car')
      }
      if (sharedSetup() || (canSetRules() && !options.playlist && mode !== 'edit'))
        shuffle('circuit', circuits.length)
      setup('random')
    } else if (act === 'fullscreen') {
      const promise = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()
      promise.catch(() => notice(tr(words.menuFullscreenUnavailable)))
    } else if (act === 'keypad') {
      const pad = $('#keys')
      pad.hidden = !pad.hidden
      $('[data-go=keypad]').setAttribute('aria-expanded', String(!pad.hidden))
    } else if (act === 'key') {
      const entry = $('#code')
      entry.value =
        key === 'erase' ? entry.value.slice(0, -1) : (entry.value + key).slice(0, entry.maxLength)
    } else if (act === 'panel') {
      panel = key
      remove = null
      lobby()
    } else if (['invite', 'copycode', 'share'].includes(act)) {
      invite(act, key)
    } else if (act === 'remove') {
      const previous = remove
      remove = key ? Number(key) : null
      lobby()
      if (focusByPad && previous && !remove) highlight($('[data-go="remove-' + previous + '"]'))
    } else if (act === 'expel') {
      send({ type: 'remove', id: Number(key) })
      remove = null
    } else if (act === 'ready') {
      setReady(!mySeat().ready)
    } else if (act === 'vote') {
      send({ type: 'vote', circuit: mySeat().vote === Number(key) ? -1 : Number(key), revision: session.room.revision })
    } else if (act === 'react') {
      send({ type: 'react', index: Number(key) })
    } else if (act === 'skip') {
      if(playback) results()
    } else if (act === 'clip') playback?.command(key)
    else if (act === 'replay') showReplay(clips.find(c=>c.id===Number(key)))
    else if (act === 'return') {
      endRace()
      if (!session.room) return multiplayer()
      returnToLobby(true)
    } else if (act === 'again') guide()
    else if (act === 'race' || (act === 'next' && !online && session.world?.done && cupActive(cup))) startLocal()
    else if (act === 'change') {
      quit()
      dispatch(mode)
    } else if (act === 'start') send({ type: 'start', revision: session.room.revision })
    else
      ({
        back,
        help,
        test: padTest,
        items: bonuses,
        multi: multiplayer,
        rooms: directory,
        settings: preferences,
        launch,
        leave: back,
        pause,
        resume: back,
        quit,
      })[act]?.()
  }
  function changeName(value){
    const name = cleanName(value)
    const p = setupDriver()
    named[setupSeat()] = !!name
    p.name = name || pilots[p.skin]
    save()
  }
  listen(document, 'input', e => {
    if(e.target.id==='name')changeName(e.target.value)
    if (session.screen === 'settings' && e.target.type === 'range') prefs.input(e.target)
  })
  // A thumb steering or holding drift owns the primary touch. Browsers may
  // omit click for a second finger, so finish that tap on the tool itself.
  const tools = $('#tools')
  let toolPress, secondaryTool
  listen(tools, 'pointerdown', e => {
    const b = e.target.closest('button')
    if (!b || session.screen !== 'race' || !b.matches('[data-go=pause],[data-go=camera]')) return
    secondaryTool = e.pointerType === 'touch' && !e.isPrimary ? b : null
    if (!secondaryTool) return
    toolPress = { id: e.pointerId, x: e.clientX, y: e.clientY, seq: dialogSeq }
    b.setPointerCapture(e.pointerId)
  })
  function finishTool(e) {
    const down = toolPress
    if (!down || e.pointerId !== down.id) return
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12
    if (!moved && e.type === 'pointermove') return
    toolPress = null
    if (!moved && e.type === 'pointerup' && down.seq === dialogSeq && session.screen === 'race' &&
        secondaryTool?.contains(document.elementFromPoint(e.clientX, e.clientY))) secondaryTool.click()
  }
  for (const event of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'])
    listen(tools, event, finishTool)
  listen(document, 'click', (e) => {
    const b = e.target.closest('button[data-go]')
    if (!b || b.getAttribute('aria-disabled') === 'true') return
    // Ignore a compatibility click until a fresh pointerdown on this tool.
    if (e.detail && b === secondaryTool) return
    // Only a deliberate tap on Resume can hand auto-gas to the touch driver.
    if (b.dataset.go === 'resume' && e.isTrusted && (e.pointerType === 'touch' || e.sourceCapabilities?.firesTouchEvents) &&
        !document.hidden && document.hasFocus() &&
        session.screen === 'pause' && !online && !session.controllers && session.local.length === 1 &&
        !session.world.lesson && touch.visible(false) && touch.throttle() && assists[0].resumeTouch())
      controls.takeTouch()
    // Pointer arrows should not hijack the first keyboard action.
    if (e.detail && b.matches('.carousel .round, #director button')) b.blur()
    dispatch(b.dataset.go)
  })
  listen(modal, 'cancel', (e) => {
    e.preventDefault()
    back()
  })
  function available() {
    const selector = session.screen === 'room' && remove
      ? 'dialog [data-go=remove], dialog [data-go^=expel-]'
      : modal.open ? 'dialog button' : '#home button, #tools button'
    return [...document.querySelectorAll(selector)].filter(
      (b) => b.offsetWidth && !b.disabled && !b.closest('header')
    )
  }
  // Follow a menu selection through rotation, but leave a manually scrolled
  // list or a page of instructions where the player is reading it.
  let followFocus = false
  function stopFollowing() {
    followFocus = false
  }
  for (const name of ['pointerdown', 'wheel'])
    document.addEventListener(name, stopFollowing, { signal, capture: true, passive: true })
  function revealControl(b) {
    const row = b.closest('.pref-line, .bind-scale') || b
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function highlight(b, reveal = true) {
    followFocus = !!b && reveal
    document.querySelectorAll('.pad').forEach((el) => el.classList.remove('pad'))
    if (!b) return
    b.classList.add('pad')
    if (session.screen === 'setup' && document.body.dataset.device) {
      const label = b.matches('.rail .browse') ? tr(words.menuGallery) : b.matches('.choice.picked') ? tr(words.menuNext) : tr(words.confirm)
      const hint = padHints.querySelector('[data-pad=ok]')
      if (hint.textContent !== label) hint.textContent = label
    }
    b.focus({ preventScroll: true })
    if (reveal) revealControl(b)
  }
  function initialFocus(preferred) {
    if (preferred?.matches('.pref-range')) return highlight(preferred)
    const list=available()
    let target = list.includes(preferred) ? preferred : null
    if (!target && session.screen==='test' && session.controllers) {
      for(const action of ['rumble-'+activeSeat,'sony-'+activeSeat,'strength']){
        target=list.find(b=>b.dataset.go===action)
        if(target) break
      }
    }
    if (session.screen === 'setup' && mode === 'split') target ??= list.find(b => b.matches('.browse'))
    target ??= list.find(b => b.hasAttribute('data-primary'))
    if (!target && session.screen === 'room') target = list.find(b => b.matches('.pitTab[aria-pressed=true]'))
    target ??= list[0]
    highlight(target,!['tutorial','items','guide','help'].includes(session.screen))
  }
  function markDevice(slot,pad) {
    activeSeat=slot
    const brand=xbox(pad)?'xbox':'ps'
    const attrs=document.body.dataset
    if (attrs.device!==brand)attrs.device=brand
    focusByPad=true
  }
  function useDevice(slot, pad) {
    markDevice(slot, pad)
    if (session.screen==='race'||playback)return
    const current=document.activeElement
    if (current.id === 'name') initialFocus($('[data-go=rename]'))
    else if (current.id === 'code') initialFocus($('[data-go=keypad]'))
    else if (!current.matches('.pad') || !current.offsetWidth || current.disabled) initialFocus(current)
  }
  function clearDevice(){
    delete document.body.dataset.device
    focusByPad=false
    highlight(null)
  }
  // Keep the target stable until pointerup. Switching prompts on pointerdown
  // can shrink a button underneath a real mouse or touch before its click.
  listen(document, 'click',e=>{
    if(e.isTrusted && e.detail>0 && document.body.dataset.device)clearDevice()
  },true)
  // A touch slider can finish without a click, focus or even a value change.
  // Keep its geometry stable until the finger lifts.
  listen(document, 'pointerup', (e) => {
    if (!e.isTrusted || e.pointerType === 'mouse' || !e.isPrimary || e.target.type !== 'range') return
    if (document.body.dataset.device) clearDevice()
    e.target.focus({ preventScroll: true })
  })
  listen(document, 'keydown',e=>{
    if(e.target.closest?.('.rename-open') && ['Enter','Space'].includes(e.code))return
    if(!e.repeat && document.body.dataset.device) clearDevice()
    // The browser handles tab order and both ends of a native slider.
    if (e.key === 'Tab') followFocus = true
    if (e.target.type === 'range' && (e.key === 'Home' || e.key === 'End')) highlight(e.target)
  },true)

  // Long instructions can start above the first button. Keep them readable
  // with the same pad even when the footer is already in focus.
  function pageText(direction, current, next) {
    if (!['up','down'].includes(direction) || !['items','help','guide'].includes(session.screen)) return
    const step = direction === 'up' ? -1 : 1
    const viewport = modal.getBoundingClientRect()
    const rect = current.getBoundingClientRect()
    if (rect.top >= viewport.top && rect.bottom <= viewport.bottom &&
      step * (next.getBoundingClientRect().top - rect.top) > rect.height / 2) return
    const before = modal.scrollTop
    modal.scrollTop += step * viewport.height * 0.72
    if (modal.scrollTop === before) return false
    stopFollowing()
    return true
  }
  function activate(button) {
    const previous = session.screen, step = setupStep
    const go = button.dataset.go
    button.click()
    if (session.screen !== previous || setupStep !== step || !focusByPad) return
    if (session.screen === 'multi') {
      if (go === 'keypad' && !$('#keys').hidden) return highlight($('#keys button'))
      if (go.startsWith('key-') && $('#code').value.length === codeSize)
        return highlight($('#keys [data-go=join]'))
    }
    restoreControl(button)
  }
  function changeCategory(direction) {
    const step = direction === 'tabPrev' ? -1 : 1
    if (session.screen === 'room') {
      const tabs = [...modal.querySelectorAll('.pitTab')]
      const selected = tabs.findIndex((b) => b.getAttribute('aria-pressed') === 'true')
      return activate(tabs[mod(selected + step, tabs.length)])
    }
    if (sharedSetup()) return
    const names = Object.keys(catalogs).filter(key => key !== 'circuit' || canSetRules())
    const control = session.screen === 'browse' ? $('.model.inspect') : document.activeElement
    const index = names.indexOf(control.dataset.go?.split('-')[1])
    const key = names[mod((index < 0 && step < 0 ? 0 : index) + step, names.length)]
    if (session.screen === 'browse') dispatch('browse-' + key)
    else highlight($('[data-go="browse-' + key + '"]'))
  }
  function shortcut(direction) {
    if (session.screen === 'room' && remove) return
    if (session.screen === 'browse') {
      const model = $('.model.inspect')
      inspections.set(model.dataset.go.split('-')[1], Number(model.dataset.index))
    }
    if (direction === 'tabPrev' || direction === 'tabNext') return changeCategory(direction)
    if (direction === 'name') return $('[data-go=rename]')?.click()
    if (direction === 'random') return dispatch('random')
    const next = proceedButton(document, session.screen)
    if (next && !next.disabled) activate(next)
  }
  function nav(direction, slot) {
    if (session.screen === 'bindings' && bindUI.navigate(direction, slot)) return
    if (session.screen === 'settings' && direction !== 'back' && direction !== 'testPad') return prefs.navigate(direction)
    if(session.screen==='rename' && direction.startsWith('rename-'))return dispatch(direction)
    if (direction === 'testPad') {
      if (session.screen === 'home' || session.screen === 'pause') {
        focusByPad = true
        dispatch('test')
      } else if (session.screen === 'test') $('[data-go="rumble-' + slot + '"]')?.click()
      return
    }
    if (playback) {
      if (direction === 'back' || (playback.auto && direction === 'ok')) results()
      else playback.command?.(direction)
      return
    }
    focusByPad = true
    if (direction === 'back') {
      if (session.screen === 'multi' && !$('#keys').hidden) return activate($('[data-go=keypad]'))
      return modal.open && back()
    }
    if (['tabPrev', 'tabNext', 'name', 'random', 'proceed'].includes(direction)) {
      if (!modal.hasAttribute('data-boarding')) shortcut(direction)
      return
    }
    if (session.screen === 'playlist') return editor.navigate(direction)
    const list = available()
    if (!list.length) return
    const horizontal = direction === 'left' || direction === 'right'
    let current = document.activeElement
    if (!list.includes(current)) {
      if (session.screen === 'setup' && horizontal) current = $('.browse')
      else current = list.find((b) => b.matches('[data-primary]')) || list[0]
    }
    if (direction === 'ok') {
      if (session.screen === 'setup' && current.matches('.choice.picked'))
        return highlight(destination(session.screen, list, current, 'down'))
      return activate(current)
    }
    const carousel = current.closest('.carousel')
    if (horizontal && carousel) {
      // The controller steers the whole row from its center button.
      const center = carousel.querySelector('.browse')
      carousel.querySelector(direction === 'left' ? 'button:first-child' : 'button:last-child').click()
      return restoreControl(center)
    }
    const next = destination(session.screen, list, current, direction)
    if (pageText(direction, current, next)) return
    if (horizontal && next !== current &&
        next.matches('.choice,.pair-choice,.pitTab,.cupTab,.lap-strip button')) return activate(next)
    highlight(next)
  }
  // A short item press can be waiting for the next simulation tick, even
  // after held controls were cleared. Send neutral input before the browser
  // can suspend animation frames and leave the server driving on a stale pad.
  function releaseInputs() {
    tilt.stop()
    controls.consumeItems(true)
    if (session.world && online && !session.paused && prediction && !prediction.stalled()) transmit(performance.now(), idle, true)
  }
  const poll = bind({
    canvas,
    interrupt: () => session.world?.lesson?.interrupt(),
    suspend(reason, first) {
      toolPress = null
      sonyPads.suspend(reason)
      if (first) {
        diagnostics.interrupt()
        session.world?.lesson?.interrupt()
        releaseInputs()
      }
    },
    resume() {
      diagnostics.resume(!!resumeBy)
      return sonyPads.resume()
    },
    menu: () => session.screen !== 'race',
    menuOwner,
    // Replays and results share navigation, but a split rematch or next
    // cup round still belongs to the original pair of controllers.
    players: () => session.world && (!session.world.done || session.local.length === 2) ? session.local.length : 0,
    camera: cycleCamera,
    nav,
    pause,
    unlock: wake,
    device: useDevice,
    testing:()=>session.screen==='test',
    view:()=>session.screen,
    transform: sonyPads.apply,
    alive: sonyPads.alive,
    changed: (n, lost, devices, driverLost) => {
      session.controllers = n
      if (driverLost) {
        diagnostics.count('padDrops')
        if (online) releaseInputs()
      }
      padRevision++
      if(session.screen==='test')showPads(devices)
      if (session.screen === 'bindings') bindUI.refresh()
      showControllerTools()
      if (menuOwner() !== undefined && document.body.dataset.device) syncSetupPad(devices)
      else if(n){
        if (lost && document.body.dataset.device) {
          const slot=controls.connection(0,devices,true)?0:1
          useDevice(slot,connected(slot,devices))
        }
      }else{
        clearDevice()
      }
      if ($('.commands')) refreshCommands()
      if ($('#pads')) $('#pads').textContent = session.screen === 'setup' ? seatInfo(devices) : padInfo()
      if (driverLost && session.screen === 'race') {
        if (!online) pause(true)
        notice(lost ? tr(words.menuControllerDisconnected) : tr(words.menuSignalLost))
      } else if (session.screen === 'home' && lost) notice(padInfo())
    },
  })
  listen(document, 'visibilitychange', () => {
    if (document.hidden) {
      diagnostics.count('hidden')
      diagnostics.interrupt()
      interruptScene()
      reset()
      silence()
      if (session.screen === 'race' && !online) pause()
    } else {
      if (online) cadence.reset()
      if (audioState() !== 'initial') wake()
    }
  })

  let prediction, confirmedAt, retiring, connectionTimer
  function transmit(now, input, force = false) {
    if(resumeBy) return
    // If reliable delivery stalls, queued input changes become stale before
    // they can reach the race. Send only a heartbeat until snapshots resume.
    if (prediction.stalled()) {
      if (now - confirmedAt > replaceAfterMs && session.room && ticket && film) {
        // Reclaim the same seat before closing its previous transport.
        retiring=socket
        resumeBy=performance.now()+reconnectMs
        waitForRecovery()
        notice(tr(words.reconnecting))
        connect(true)
        return
      }
      if (now - sent < stalledInputMs) return
    } else if (!force && now - sent < inputThresholdMs && !input.use && lastDrift===input.drift) return
    if (socket?.readyState!==WebSocket.OPEN) return
    lastDrift=input.drift
    socket.send(socket.encodeInput(prediction.sent(input), input, !!socket.compact))
    sent=now
    controls.consumeItems()
  }
  const interpolate = createInterpolation()
  const inputs = []
  const previewSeat = [0], previewPads = []
  let exhibit, framing
  let lastDrift = false
  function frame(now) {
    const entry = diagnostics.mark()
    const pads = poll(now)
    if (session.screen === 'test') showPads(pads)
    if (session.screen === 'pair') showPairing(pads)
    if (session.screen === 'setup' && !modal.hasAttribute('data-boarding') && (exhibit || sceneReady(options.circuit)) && !document.hidden) {
      if (needsResize || exhibit?.opened !== dialogSeq) framing = stageFit(modal, sharedSetup())
      if (canvas.hidden || needsResize) {
        resize()
        canvas.hidden = false
      }
      // Keep driving the current road until the selected scenery is decoded.
      const preview = sceneReady(options.circuit) ? options : { ...options, circuit: exhibit.circuit }
      exhibit = previewKart(exhibit, setupDriver(), preview, now, displayAspect, sharedSetup() ? profiles[1] : undefined, framing)
      render(exhibit, previewSeat, settings, false)
      if (exhibit.opened!==dialogSeq) {
        revealStage($('.stage.warming'))
        exhibit.opened=dialogSeq
      }
    } else {
      if (!playback && (!session.world || session.paused || modal.open)) interruptScene()
      if (!holdsPreview(session.screen)){
        if(!session.world && !canvas.hidden) canvas.hidden=true
        exhibit=null
      }
    }
    if (needsResize && session.world) {
      resize()
      if (playback) playback.painted = false
      else if (session.paused) {
        render(session.world, session.local, settings, touch.visible(session.local.length === 2), online, null, pads)
        const rate = $('.race-rate')
        if (rate) rate.textContent = displayRate()
      }
    }
    // The live preview can replace the warming portrait on this very frame.
    if (modal.open && !document.hidden && (session.screen === 'setup' || session.screen === 'browse' ||
      session.screen === 'playlist' || session.screen === 'results' || modal.hasAttribute('data-boarding'))) {
      const owner = menuOwner()
      if (owner !== undefined) {
        const active = connected(owner, pads)
        previewPads.length = 0
        if (active && !active.awaitingInput) previewPads.push(active)
      }
      studio.stageActors(now, owner === undefined ? pads : previewPads)
    }
    if (playback) {
      const elapsed = playback.freeze ?? Math.max(0, (now - playback.start) / 1000)
      if (document.hidden || (elapsed >= showLength && playback.auto)) results()
      else if (!playback.painted) {
        if (elapsed >= showLength) playback.command('line')
        const reel = replayAt(session.world, playback.clip, elapsed, canvas.width / canvas.height, playback.angle)
        if (playback.slider) playback.slider.value = elapsed
        reel.still = playback.painted = playback.freeze !== undefined
        render(reel.world, playback.local, settings, false, online, reel)
        if (playback.save) {
          playback.save = false
          photo()
        }
        if (!reel.still) mixReplay(reel)
      }
    } else if (session.world && !session.paused) {
      const split = session.local.length === 2
      const mobile = touch.visible(split)
      const spectating = watching(session.world, session.local[0])
      const showTouch = mobile && !spectating
      touch.show(mobile && !modal.open, spectating, !session.world.lesson && assists[0].waiting())
      const focused = !modal.open && !document.hidden && document.hasFocus()
      let stepped, steps
      if (!document.hidden || online) {
        // An online host owns its clock. Locally, run the same fixed steps
        // faster once every driver is out, within the normal frame budget.
        const pace = online ? 1 : spectatorPace(session.world)
        const elapsed = Math.min(catchUpSeconds, Math.max(0, now - last) * pace / 1000)
        acc += elapsed
        let count = frameSteps(elapsed * hz, acc * hz)
        // Deliberate fast-forward is not a backlog of missed frames.
        steps = pace === 1 ? count : Math.round(count / pace)
        if (online) prediction.flush()
        const active = (online || count > 0) && focused && !prediction?.stalled()
        const auto = active && touch.automatic
        const tilting = active && touch.status === 'active'
        for (let i = 0; i < session.local.length; i++) {
          const id = session.local[i]
          const input = modal.open ? { ...idle } : read(i, split, pads, count === 0)
          if (i ? watching(session.world, id) : spectating) {
            // Drain taps for this seat without queuing a use or enabling
            // assists. Camera and pause controls continue to be polled.
            inputs[id] = Object.assign(input, idle)
            continue
          }
          const seat = controls.connection(i, pads, split)
          if (tilting && !input.steer) input.steer = touch.steer
          assists[i](session.world, session.world.players[id], input, settings.aids?.[i], seat, active, auto)
          controls.queueItem(i, input, seat)
          inputs[id] = input
          if (!online && session.world.tick < -3 * hz && input.gas > 0.25) session.world.tick = -3 * hz
        }
        if (online) transmit(now, inputs[session.local[0]])
        while (count-- > 0) {
          if (online) prediction.advance(inputs[session.local[0]])
          else if (session.world.lesson) session.world.lesson.step(inputs[0], connected(0, pads, false), auto, tilting)
          else {
            step(session.world, inputs)
            film.capture()
          }
          for (const id of session.local) inputs[id].use = false
          if (!online) controls.consumeItems()
          acc -= 1 / hz
          if (!online && session.world.done) break
        }
        stepped = diagnostics.mark()
        if (!modal.open && !document.hidden) {
          if (session.controllers && settings.rumble && document.hasFocus()) {
            for (let i = 0; i < session.local.length; i++)
              driveRumble(connected(i, pads, split), session.world.players[session.local[i]], session.world.tick, settings.rumble, now, i)
          }
        }
        if (!online && session.world.done) {
          if (session.world.lesson){
            diagnostics.end('finish')
            session.paused=true
            touch.show(false)
            silence()
            reset()
            graduate(session.world,{dialog,action,button,stack})
          } else finishRace()
        }
      }
      const scene = online ? prediction.display() : session.world
      if (!session.paused && !modal.open && !document.hidden) mix(scene, spectatorMix(scene, session.local))
      if (!document.hidden) {
        if (showTouch) touch.bonus(scene.players[session.local[0]])
        const stalled = online && prediction.stalled()
        const rendering = diagnostics.mark()
        const surface = render(interpolate(scene, acc * hz, stalled), session.local, settings, mobile, online, null, pads)
        if (!session.paused) diagnostics.draw(inputs[session.local[0]], controls.padDriving, stalled, focused,
          entry, stepped, rendering, steps, surface)
        if (!modal.open && !session.paused) cadence.draw(now)
      }
    }
    if ((!session.world || session.screen === 'guide') && !document.hidden) menuMix()
    if (session.screen==='results' && session.world && !document.hidden) mixPodium(session.world,session.local,cup)
    last = now
    if (!signal.aborted) animation = window.requestAnimationFrame(frame)
  }
  if (code) multiplayer()
  if (locale.active !== locale.wanted) notice(tr(words.localeLoadError))
  let animation = window.requestAnimationFrame(frame)
  // Work only in a spare title-screen slot. A direct first click still
  // takes the same immediate path, including on mobile browsers.
  const warmAudio = window.requestIdleCallback?.(() => {
    if (session.screen === 'home' && !document.hidden && soundEnabled(settings)) prepareAudio()
  })
  const warmMap = window.requestIdleCallback?.(() => {
    if (session.screen === 'home' && !document.hidden) prepareMap(options.circuit, setupSeed, options)
  })

  function dispose() {
    if (signal.aborted) return
    diagnostics.end('close')
    lifetime.abort()
    locale.cancel()
    window.cancelAnimationFrame(animation)
    window.cancelIdleCallback?.(warmAudio)
    window.cancelIdleCallback?.(warmMap)
    window.clearTimeout(toastTimer)
    disconnect()
    endRace()
    exhibit = editor = null
    session.screen = 'home'
    dialogSeq++
    if (modal.open) modal.close()
    toast.hidden = true
    dialogContents('')
    clearDevice()
    delete document.body.dataset.pads
    document.body.classList.remove('blocked')
    $('#home [data-go=test] [data-key=test]')?.remove()
  }
  listen(window, 'pagehide', (event) => {
    if (!event.persisted) dispose()
  })
  return session
}
