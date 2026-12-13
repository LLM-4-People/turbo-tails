import { padName, xbox } from './controls.js'
import { axes, buttonLabel } from './bindings.js'
import { diagram } from './pad-art.js'
import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'

const actions = labels({ gas: words.gas, brake: words.brakeKey, drift: words.drift, use: words.item })
const issues = labels({
  disconnected: words.padBrowserDisconnect,
  missing: words.padNotDetected,
  replaced: words.padReplaced,
  unavailable: words.padReadFailed,
  'sony-gap': words.padSonySignalLost,
})
const feedback = labels({
  waiting: words.reconnecting,
  ready: words.padRumbleTestHint,
  testing: words.padRumbleSending,
  accepted: words.padRumbleCableHint,
  unavailable: words.padRumbleUnavailable,
  unsupported: words.padRumbleUnsupported,
  blocked: words.padRumbleBlocked,
  retry: words.padRumbleSendFailed,
  interrupted: words.padRumbleInterrupted,
  off: words.padChooseStrength,
})

function card(button, seat) {
  return `<section class="padcheck" hidden>
    <div class="pad-stage">
      <div class="pad-pressure">
        ${[6, 7].map((i) => `<div data-trigger="${i}"><b></b> <em></em></div>`).join('')}
      </div>
      <div class="pad-picture"></div>
      <div class="pad-steering"><span></span><b></b></div>
    </div>
    <div class="pad-panel">
      <h3><b>${tr(words.playerTag, seat + 1)}</b> <span></span><small class="pad-source" role="status" aria-label="${tr(words.padPlayerInput, seat + 1)}"></small></h3>
      <div class="pad-actions">
        ${Object.entries(actions)
          .map(([action, name]) => `<div><b></b><span data-action="${action}">${name}</span></div>`)
          .join('')}
      </div>
      <div class="pad-motors">
        ${button('rumble-' + seat, '', '', 'soft', 'disabled aria-label="' + tr(words.padTestPlayerRumble, seat + 1) + '"')}
        ${button('sony-' + seat, '', '', 'soft', 'hidden aria-pressed="false"')}
      </div>
      <output aria-live="polite"></output>
    </div>
  </section>`
}

export function createPadcheck({ window, controls, connectionIssue }) {
  const { document } = window
  const { connected, profileSlot, lastPadIssue, padActions, trigger, actionLabel, getBindings, haptics } = controls
  const { canRumble, rumbleStatus, rumbleAdapter } = haptics
  const panels = new WeakMap()

  // Device permission needs a deliberate click. Keep this control separate
  // from the normal motor test and expose it even if input has gone missing.
  function directAccess(el, pad, sony, busy, enabled) {
    const label = sony?.(pad) || ''
    const loading = !!busy?.()
    if (el.hidden !== !label) el.hidden = !label
    if (el.textContent !== label) el.textContent = label
    if (el.hasAttribute('aria-disabled') !== loading) {
      if (loading) el.setAttribute('aria-disabled', 'true')
      else el.removeAttribute('aria-disabled')
    }
    return enabled || loading ? '' : label
  }

  function controllerTest({ dialog, button, rumbleControl, settings, home, sony, busy, active }) {
    const content = `
      <div class="testbench">
        <div class="test-strip">${rumbleControl()}<p role="status"></p>
          ${button('releaseSony', tr(words.padReleaseSony), '', 'soft release-sony', 'hidden')}
        </div>
        <div class="pad-issues" role="status"></div>
        <div class="test-cards">
          ${[0, 1].map((i) => card(button, i)).join('')}
          <div class="pad-wait" hidden>${diagram(false, { seat: 2 })}
            <p>${connectionIssue() || tr(words.padDetectionHint)}</p>
            ${button('sony', '', '', 'soft', 'hidden')}
          </div>
        </div>
        <footer>
          ${button('back', tr(words.back), 'arrow-left')}
          ${button('pair', tr(words.pairing), 'link-simple')}
          ${home ? button('padHome', tr(words.mainMenu), 'flag-checkered') : ''}
        </footer>
      </div>`
    dialog('test', tr(words.controllers), content, true)
    const host = document.querySelector('.testbench')
    const seats = [...host.querySelectorAll('.padcheck')].map((card, i) =>
      monitor(card, i, settings, sony, busy)
    )
    const wait = host.querySelector('.pad-wait')
    const recover = wait.querySelector('button')
    const strip = host.querySelector('.test-strip')
    const release = strip.querySelector('[data-go="releaseSony"]')
    const hint = host.querySelector('.test-strip p')
    const history = host.querySelector('.pad-issues')
    const strength = host.querySelector('[data-go=strength]')
    const pair = host.querySelector('[data-go=pair]')
    let primary, first, second
    panels.set(host, (pads) => {
      // The cards disappear on loss. Keep the last interruption visible
      // even when the player opens the tester after both pads have gone.
      const a = lastPadIssue(0), b = lastPadIssue(1)
      if (a !== first || b !== second) {
        first = a
        second = b
        const notes = [a, b].map((reason, i) => reason && tr(words.playerTag, i + 1) + ' — ' + issues[reason]).filter(Boolean)
        history.textContent = notes.length ? tr(words.padLastIssue, notes.join('  •  ')) : ''
      }
      let n = 0,
        focus
      for (const seat of seats) {
        const test = seat(pads)
        if (test) {
          n++
          if (!test.disabled) focus ??= test
        }
      }
      const linked = active?.() || !!settings.sony?.length
      if (release.hidden === linked) release.hidden = !linked
      // No native Sony slot may remain when a Bluetooth controller switches
      // modes. Keep both release and recovery reachable beside another pad.
      const alone = n === 1
      const parent = alone ? strip : wait
      if (recover.parentNode !== parent) parent.append(recover)
      if (!n || alone) directAccess(recover, null, sony, busy)
      const hideHint = linked || (alone && !recover.hidden)
      if (hint.hidden !== hideHint) hint.hidden = hideHint
      if (host.dataset.seats !== String(n)) {
        host.dataset.seats = n
        wait.hidden = n > 0
        hint.textContent =
          n === 0
            ? ''
            : n === 1
              ? tr(words.padAddAnotherHint)
              : tr(words.padTestEachHint)
      }
      focus ??= n ? strength : pair
      if (primary !== focus) {
        primary?.removeAttribute('data-primary')
        primary = focus
        primary.setAttribute('data-primary', '')
      }
    })
    showPads()
  }
  function showPads(pads) {
    panels.get(document.querySelector('.testbench'))?.(pads)
  }

  // Refresh the artwork only on a device change. All other writes are driven by
  // individual input deltas so quiet pads do not redraw the menu every frame.
  function monitor(card, seat, settings, sony, busy) {
    // A solo driver can use either physical pad with the J1 race profile.
    const slot = profileSlot(seat)
    let [test, access] = card.querySelectorAll('button')
    const hint = card.querySelector('output')
    const model = card.querySelector('h3 span')
    const source = card.querySelector('.pad-source')
    const picture = card.querySelector('.pad-picture')
    const controls = card.querySelectorAll('[data-action]')
    const triggers = Array.from(card.querySelectorAll('[data-trigger]'), gauge =>
      ({ gauge, index: Number(gauge.dataset.trigger), value: -1 }))
    const steering = card.querySelector('.pad-steering')
    let last, keys, alt, lastSteer, route, motor
    return (pads) => {
      const pad = connected(seat, pads)
      if (!pad) {
        if (!card.hidden) {
          card.hidden = test.disabled = true
          for (const action of controls) action.classList.remove('active')
          delete card.dataset.rumble
          last = null
        }
        return
      }
      const input = pad.awaitingInput ? words.waiting : pad.sony ? words.padSonyDirect : words.padBrowserInput
      if (route !== input) {
        route = input
        source.textContent = tr(input)
      }
      if (card.hidden || last !== pad.id) {
        card.hidden = false
        last = pad.id
        model.textContent = padName(pad)
        model.title = last
        const ms = xbox(pad)
        const { axis, invert } = getBindings()[slot]
        picture.innerHTML = diagram(ms, { seat })
        keys = [...picture.querySelectorAll('[data-key]')].map((el) => [el, Number(el.dataset.key)])
        // The pressure bars identify physical triggers. The action lights
        // below them follow this player's current race bindings.
        for (const { gauge, index } of triggers) gauge.firstChild.textContent = buttonLabel(index, pad)
        for (const el of controls)
          el.previousElementSibling.textContent = actionLabel(slot, 'buttons', el.dataset.action, pad)
        steering.firstElementChild.textContent = axis >= 0 && invert ? tr(words.padInvertedAxis, axes[axis]) : axes[axis]
        test.dataset.shortcut = buttonLabel(10, pad)
        delete card.dataset.rumble
      }
      const status = !settings.rumble ? 'off' : pad.awaitingInput ? 'waiting' : rumbleStatus(pad)
      const next = pad.awaitingInput ? undefined : rumbleAdapter(pad)
      if (motor !== next) {
        // A press begun on Activate must never release a newly attached pad.
        motor = next
        const old = access
        access = old.cloneNode()
        old.replaceWith(access)
        access.classList.toggle('on', !!motor)
        access.setAttribute('aria-pressed', String(!!motor))
      }
      const label = directAccess(access, pad, sony, busy, motor)
      if (card.dataset.rumble !== status || alt !== label) {
        alt = label
        card.dataset.rumble = status
        test.disabled = !settings.rumble || !canRumble(pad)
        test.textContent = !settings.rumble
          ? tr(words.padRumbleDisabled)
          : test.disabled
            ? tr(words.padNoRumble)
            : tr(words.padTestShortcut, test.dataset.shortcut)
        hint.textContent =
          label && status === 'accepted'
            ? tr(words.padRumbleSonyHint, label)
            : label && (status === 'unsupported' || status === 'unavailable')
              ? tr(words.padAllowRumble, label)
              : feedback[status]
      }
      for (const [el, key] of keys) {
        const on = !!pad.buttons[key]?.pressed
        if (el.classList.contains('lit') !== on) el.classList.toggle('lit', on)
        if (key === 10 || key === 11) {
          const offset = (key - 10) * 2
          const x = pad.axes[offset] || 0,
            y = pad.axes[offset + 1] || 0
          const travel = 11 / Math.max(1, Math.hypot(x, y))
          const transform = 'translate(' + Math.round(x * travel) + ' ' + Math.round(y * travel) + ')'
          if (transform !== el.getAttribute('transform')) el.setAttribute('transform', transform)
        }
      }
      const inputs = padActions(pad, slot)
      const steer = Math.round(inputs.steer * 100)
      if (steer !== lastSteer) {
        lastSteer = steer
        steering.lastElementChild.textContent =
          (steer < 0 ? '← ' : steer > 0 ? '→ ' : '') + tr(words.percent, Math.abs(steer))
        steering.style.setProperty('--steer', 50 + steer / 2 + '%')
      }
      for (const action of controls) {
        const active = !!inputs[action.dataset.action]
        if (action.classList.contains('active') !== active) action.classList.toggle('active', active)
      }
      for (const meter of triggers) {
        const value = Math.round(trigger(pad, meter.index, slot) * 100)
        if (meter.value === value) continue
        meter.value = value
        meter.gauge.style.setProperty('--pressure', value + '%')
        meter.gauge.lastChild.textContent = tr(words.percent, value)
      }
      return test
    }
  }

  return { controllerTest, showPads }
}
