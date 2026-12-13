import { instance } from './instance.js'

// All four selectors and the grid briefing belong to one garage. Keep
// the last track frame behind them without running another render loop.
const preview = new Set(['setup', 'browse', 'playlist', 'race-rules', 'rename', 'guide'])
export const holdsPreview = (name) => preview.has(name)
const transitions = Symbol('garage transitions')
const easing = 'cubic-bezier(.18,.82,.24,1)'
const initialTransitions = () => ({ shown: new WeakSet(), frames: new Set() })

// A remount can reuse the document and modal while an old frame is
// pending. Cancel that work before the next gallery paints its entrance.
export function bindTransitions(document, signal) {
  const state = instance(document, transitions, initialTransitions)
  signal.addEventListener('abort', () => {
    if (document[transitions] !== state) return
    interrupt(document)
    for (const frame of state.frames) document.defaultView.cancelAnimationFrame(frame)
    if (state.entering) delete state.entering.dataset.entrance
    delete document[transitions]
  }, { once: true })
}

function interrupt(document) {
  const state = document[transitions]
  state.wipe?.remove()
  state.returning?.cancel()
  state.wipe = state.returning = null
  return state
}

function arrive(node, opacity, transform, duration) {
  if (!node) return
  return node.animate(
    [
      { opacity, transform },
      { opacity: 1, transform: 'none' },
    ],
    {
      duration,
      easing,
    }
  )
}

// Move artwork and labels independently. Buttons and scroll containers
// are already in their final positions on the very first input frame.
export function animateDialog(modal, previous, name) {
  const document = modal.ownerDocument
  const win = document.defaultView
  const state = interrupt(document)
  const nextFrame = (callback) => {
    const frame = win.requestAnimationFrame(() => {
      state.frames.delete(frame)
      callback()
    })
    state.frames.add(frame)
  }
  const find = (selector) => modal.querySelector(selector)
  if (name === 'setup') {
    const stage = find('.stage.warming')
    // A rebuilt selector can reuse the previous live frame, even while
    // the next region decodes. Avoid a one-frame flash of the display car.
    if (holdsPreview(previous) && !document.querySelector('#race').hidden) {
      stage?.classList.remove('warming')
    } else {
      // Only dissolve a stand-in if a paint actually showed it.
      nextFrame(() => {
        if (stage?.isConnected && stage.classList.contains('warming')) state.shown.add(stage)
      })
    }
  }
  if (previous === name) return
  if (name === 'setup') {
    if (!state.premiered) {
      state.premiered = true
      const room = find('.showroom')
      // The first cold paint can compile every shadow and ring shader
      // at once. Let the controls land first, then add depth and shine.
      for (const el of room.querySelectorAll('.miniature')) el.classList.add('arrival')
      state.entering = modal
      modal.dataset.entrance = 'paint'
      const detail = ['light', 'shade', 'trim']
      function finish() {
        if (!room.isConnected || !detail.length) {
          state.entering = null
          delete modal.dataset.entrance
          return
        }
        modal.dataset.entrance = detail.shift()
        nextFrame(finish)
      }
      nextFrame(() => nextFrame(finish))
    }
    const back = holdsPreview(previous)
    arrive(find('h2'), 0.66, back ? 'translateX(-.42em)' : 'translateX(.42em)', 205)
    arrive(find('.course-tools .course-chart'), 0.38, 'translateY(.65em) scale(.94)', 280)
    for (const title of modal.querySelectorAll('.raceOptions h3'))
      arrive(title, 0.65, 'translateY(.45em)', 220)
    return
  }

  // The full-screen galleries already animate their backgrounds and models.
  // Leave the controls legible on the first frame even on a cold GPU.
  const page = name === 'browse' || name === 'playlist'
  const podium = name === 'results' || name === 'graduated'
  const quick = name === 'pause' || name === 'connecting'
  if (!page) arrive(modal, 0.65, 'none', quick ? 105 : podium ? 210 : 165)
  if (quick) return
  const back = previous === 'test' || previous === 'pair' || previous === 'items'
  arrive(
    find('h2'),
    0.72,
    podium ? 'translateY(.3em)' : back ? 'translateX(-.36em)' : 'translateX(.36em)',
    215
  )

  if (name === 'test' || name === 'pair') {
    for (const pad of modal.querySelectorAll('.pad-picture, .pair-demo .pair-pad'))
      arrive(pad, 0.5, 'translateY(.6em) scale(.95)', 260)
  } else if (name === 'guide' || name === 'room' || name === 'tutorial') {
    arrive(find('.race-line b'), 0.38, 'translateX(-.72em)', 265)
  }
}

export function revealStage(stage) {
  if (!stage) return
  const end = () => stage.classList.remove('warming')
  if (!stage.ownerDocument[transitions]?.shown.has(stage)) return end()
  const car = stage.querySelector('.lineup')
  // Fade the last studio frame without competing with the live race.
  car.querySelector('canvas').removeAttribute('data-driver')
  const backdrop = stage.parentElement.querySelector('.backstretch')
  // Let the showroom car clear before exposing its moving counterpart. A
  // regular crossfade shows two drivers and doubles the wheel silhouettes.
  const depart = car.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 105,
    easing: 'ease-in',
    fill: 'forwards',
  })
  const dissolve = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
    delay: 88,
    duration: 220,
    easing: 'ease-out',
    fill: 'forwards',
  })
  dissolve.onfinish = () => {
    end()
    depart.cancel()
    dissolve.cancel()
  }
}

export function revealHome(home) {
  const state = interrupt(home.ownerDocument)
  state.returning = arrive(home.querySelector('#scene'), 0.62, 'scale(1.022)', 230)
}

// Run the edge in the direction of the first bend. The photograph moves
// more slowly than the edge, keeping the skyline level through the cut.
export function revealGrid(track, document) {
  const state = interrupt(document)
  if (document.hidden) return
  const edge = document.createElement('div')
  const view = document.createElement('i')
  const sign = track.direction
  const angle = 11 * sign
  edge.className = 'wipe map' + track.circuit + (sign < 0 ? ' reverse' : '')
  edge.setAttribute('aria-hidden', 'true')
  edge.append(view)
  document.body.append(edge)
  state.wipe = edge
  const timing = { duration: 445, easing: 'cubic-bezier(.4,.03,.28,1)' }
  const skew = (tilt) => 'skewX(' + tilt + 'deg)'
  const slide = (end, tilt) => [
    { transform: 'translateX(0%) ' + skew(tilt) },
    { transform: 'translateX(' + end * sign + '%) ' + skew(tilt) },
  ]
  view.animate(slide(-93, angle), timing)
  edge.animate(slide(100, -angle), timing).onfinish = () => {
    edge.remove()
    if (state.wipe === edge) state.wipe = null
  }
}
