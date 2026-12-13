import { diagram } from './pad-art.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

const models = [words.nameDualSense, words.nameDualShock4, words.nameXbox]
const systems = [words.nameWindows, words.nameAppleDevices, words.nameAndroid]
const connections = [words.nameBluetooth, words.nameUSB]
const settings = [
  words.padWindowsSettings,
  words.padIosSettings,
  words.padAndroidSettings,
]

function pairingNote(model, system) {
  if (model === 2) return tr(words.padXboxUsbHint)
  if (system === 1) return tr(words.padIosMinimum, model ? '13' : '14.5')
  if (system === 2) return tr(words.padAndroidMinimum, model ? 10 : 12)
  return model ? tr(words.padPcCableHint) : tr(words.padPcRumbleHint)
}

export function createPairing({ window, controls, localPlay }) {
  const { document, navigator } = window
  const { connected, haptics: { canRumble } } = controls

  // The OS name only preselects an instruction. All pages remain reachable
  // on every device, including a computer used to set up someone else's phone.
  const choice = { model: 0, system: null, cable: 0 }
  let seats

  function platform() {
    const ua = navigator.userAgent
    if (/Android/i.test(ua)) return 2
    return /iPhone|iPad/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 1 : 0
  }

  function connectionIssue() {
    return !window.isSecureContext
      ? tr(words.padSecureContextRequired)
      : !navigator.getGamepads
        ? tr(words.padBrowserUnsupported)
        : controls.unavailable ? tr(words.padCheckPermissions) : ''
  }

  function pairing(dialog, button, action, key, index) {
    choice.system ??= platform()
    const selector = (field, label, titles) => {
      if (key === field && titles[index]) choice[field] = Number(index)
      return `<div class="pair-switch" role="group" aria-label="${label}">${titles
        .map((name, i) =>
          button(
            'pair-' + field + '-' + i,
            name,
            '',
            'pair-choice',
            'aria-pressed="' + (choice[field] === i) + '"'
          )
        )
        .join('')}</div>`
    }
    const modelBar = selector('model', tr(words.controller), models)
    const modeBar = selector('cable', tr(words.connection), connections)
    const systemBar = selector('system', tr(words.padDevice), systems)
    const { model, system, cable } = choice
    const xbox = model === 2
    const powerKey = xbox ? words.nameXbox : words.namePS
    const keyName = xbox ? tr(words.pairButton) : model ? words.nameShare : tr(words.padCreateButton)
    const strong = name => '<strong>' + name + '</strong>'
    const step = (n, title, copy, tools = '') =>
      `<li><span>${n}</span><div><h3>${title}</h3>${tools}<p>${copy}</p></div></li>`
    let details
    if (cable) {
      const plug = xbox ? tr(words.padXboxCableTypes) : model ? words.nameMicroUSB : words.nameUSBC
      details = step(
        1,
        tr(words.padPlugIn),
        tr(words.padDataCableHint, strong(plug))
      ) + step(
        2,
        tr(words.padPowerOn),
        tr(words.padPowerHint, strong(powerKey))
      )
    } else {
      const chord = xbox
        ? tr(words.padXboxPairingSteps, strong(powerKey), strong(keyName))
        : tr(words.padSonyPairingSteps, strong(keyName + ' + ' + powerKey))
      const path = tr(settings[system])
      details = step(1, tr(words.padStartPairing), chord) + step(
        2,
        tr(words.padOpenSettings),
        tr(words.padSelectBluetooth, path),
        systemBar
      )
    }
    const unavailable = connectionIssue()
    const stick = tr(words.inputLeftStick).toLowerCase()
    const split = tr(words.splitScreen)
    const splitPath = localPlay ? split : tr(words.multiplayer) + ' → ' + split
    const content = `
      <div class="pair-content">
        <div class="pair-demo">
          ${modelBar}
          ${diagram(xbox, { cable, key: keyName, caption: cable ? words.nameUSB : powerKey })}
          ${modeBar}
          ${!cable ? '<p>' + pairingNote(model, system) + '</p>' : ''}
        </div>
        <ol>${details}${step(
          3,
          tr(words.padReturnToGame),
          tr(words.padRegisterPlayers, strong(stick), '<b>' + splitPath + '</b>')
        )}</ol>
      </div>
      ${unavailable ? '<p class="pair-offline">' + unavailable + '</p>' : ''}
      <div class="pair-seats" role="status">${[1, 2].map((i) => `<div><b>${tr(words.playerTag, i)}</b><span>${tr(words.waiting)}</span></div>`).join('')}</div>
      <footer>${button('back', tr(words.back), 'arrow-left')}${action('test', tr(words.testControllers), 'game-controller', 'data-primary')}</footer>`
    dialog('pair', tr(words.pairing), content, true)
    seats = document.querySelectorAll('.pair-seats > div')
  }

  // Read the existing per-seat mapping. A disconnect can leave J2 active
  // while the first seat waits for another device.
  function showPairing(pads) {
    for (let i = 0; i < seats.length; i++) {
      const pad = connected(i, pads),
        seat = seats[i]
      const state = !pad || pad.awaitingInput ? '' : pad.buttons[10]?.pressed ? 'check' : canRumble(pad) ? 'rumble' : 'ready'
      if (seat.dataset.pad === state) continue
      seat.dataset.pad = state
      seat.querySelector('span').textContent = !state
        ? tr(words.waiting)
        : state === 'check'
          ? tr(words.padStickDetected)
          : state === 'rumble'
            ? tr(words.padConnectedWithRumble)
            : tr(words.padConnected)
    }
  }

  return { connectionIssue, pairing, showPairing }
}
