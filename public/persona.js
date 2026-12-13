// Time between gestures, natural lean and the amount of bounce. The
// portrait and the driver in the rolling preview share the same cadence.
export const temperaments = [
  [4.3, -6, 2.3],
  [3.75, 6, 4.4],
  [5.25, 4, 1.7],
  [4.8, -9, 1.9],
  [4.15, -4, 3.1],
  [5.4, 8, 2.1],
  [3.32, 5, 3.9],
  [5.8, -7, 1.6],
  [3.94, -5, 3.5],
  [5.56, 5, 1.8],
  [4.63, -8, 2.7],
  [3.51, 7, 4.7],
]

// Each portrait is a real camera view of the race model. The square
// retains the layout of a badge as the character turns through depth.
export function portrait(skin) {
  return '<span class="persona pos'+skin+'" aria-hidden="true"><canvas width="1" height="1" data-driver="'+skin+'"></canvas></span>'
}
export function respond(scene) {
  const actor = scene.querySelector('canvas[data-driver]')
  if (actor) actor.cue = actor.ownerDocument.defaultView.performance.now()
}

// The same canvas follows the selected pilot into the kart while the
// track loads. The studio draws both models into one depth buffer.
export function lineup({ skin, car }) {
  return `<div class="lineup"><canvas width="1" height="1" data-driver="${skin}" data-lineup="${car}"></canvas></div>`
}
