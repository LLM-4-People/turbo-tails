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

// Seat location and windscreen edge for the illustrated chassis.
// The same crew and chassis sheets are already used by the selector.
const seats = [
  [60, 49, '25% 48%,34% 42%,48% 40%,61% 42%,68% 47%,72% 57%'],
  [60, 45, '28% 46%,44% 39%,54% 40%,65% 43%,72% 53%'],
  [58, 44, '28% 50%,37% 39%,46% 36%,61% 37%,66% 40%,70% 53%'],
  [58, 50, '25% 48%,39% 40%,53% 39%,61% 40%,68% 48%,73% 58%'],
  [61, 48, '27% 49%,39% 39%,51% 39%,62% 40%,69% 46%,74% 56%'],
  [59, 48, '25% 52%,37% 39%,47% 37%,55% 37%,65% 41%,72% 54%'],
  [57, 44, '25% 51%,39% 39%,49% 35%,60% 36%,65% 42%,71% 53%'],
  [59, 48, '26% 47%,41% 39%,50% 39%,62% 40%,71% 48%,74% 53%'],
  [52, 51, '25% 53%,34% 47%,41% 46%,52% 50%,63% 54%,72% 56%'],
  [52, 51, '25% 54%,36% 43%,47% 46%,58% 49%,64% 54%,73% 58%'],
  [52, 49, '25% 50%,34% 43%,47% 45%,59% 47%,67% 50%,72% 56%'],
  [52, 51, '25% 53%,36% 44%,47% 46%,56% 50%,63% 52%,72% 58%'],
]

export function lineup({ skin, car }) {
  const [x, y, edge] = seats[car]
  return `<div class="lineup" style="--seat:${x}%;--dash:${y}%;--bonnet:polygon(0 67%,${edge},100% 68%,100% 100%,0 100%)">
    <span class="shell pos${car}"></span>
    <span class="seat">${portrait(skin)}</span>
    <span class="shell bonnet pos${car}"></span>
  </div>`
}
