import { cleanPlayer } from './game.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { fromSeed } from './math.js'
import { portrait } from './persona.js'

export function podium({ rank, finale, decided, team, champions }, margin, replays, badge) {
  const winners = (team ? champions : rank.slice(0, 3)).map(cleanPlayer)
  const winner = decided ? 'champion winner' : 'champion'
  const label = team ? tr(words.hudTeam, team) : winners[0].name
  const racers = winners
    .map(
      (driver, place) =>
        `<div class="${place && !team ? 'companion' : winner}" data-skin="${driver.skin}">${portrait(driver.skin)}</div>`
    )
    .join('')
  return `<div class="podium${finale ? ' coronation' : ''}">
    <div aria-hidden="true" class="applause${team ? ' partners' : ''}">${racers}</div>
    <b><span><i>${label}</i>${team ? '' : badge}</span><small>${margin}</small></b>
    <div class="replays">${replays}</div>
  </div>`
}

// The signatures use the same pivot at the collar. Each beat gives
// lift and lean for Roxy's feint, Pixel's two hops, Bao's deep bow, Moka's
// stretch, Kiko's roar, Nori's surf, Pico's flutter and Luna's salutes.
const cheers = [
  [
    [-1, -8],
    [7, 6],
    [3, 9],
    [0, -4],
    [2, -3],
  ],
  [
    [-1, -3],
    [7, 5],
    [0, 1],
    [9, -4],
    [0, 0],
  ],
  [
    [-3, 6],
    [-3, 9],
    [5, 0],
    [3, -7],
    [0, 3],
  ],
  [
    [2, -7],
    [4, -9],
    [5, -4],
    [-1, 8],
    [2, 1],
  ],
  [
    [-2, 0],
    [6, -5],
    [6, -3],
    [5, 3],
    [-1, 2],
  ],
  [
    [3, -9],
    [0, 0],
    [4, 9],
    [0, 1],
    [2, -7],
  ],
  [
    [5, -7],
    [1, 0],
    [7, 7],
    [2, -1],
    [6, -4],
  ],
  [
    [0, 9],
    [5, 6],
    [-1, 0],
    [5, -7],
    [0, -6],
  ],
  [[2, 6], [5, -8], [3, -4], [4, 8], [0, 2]], // Corail sways with her frills.
  [[-2, 3], [-5, -3], [-1, -5], [4, -1], [2, 4]], // Érable dips the antlers.
  [[1, -4], [6, -9], [2, 2], [5, 8], [3, 0]], // Squal banks and cuts back.
  [[-4, 0], [9, 3], [1, 0], [8, -4], [-2, 1]], // Flip rebounds twice.
]

export function celebrate(stage, seed) {
  const document = stage.ownerDocument
  if (!stage.querySelector('.winner')) return
  const rand = fromSeed(seed)
  const finale = stage.classList.contains('coronation')
  const dance = (actor, frames, duration, delay, entry = false) =>
    actor.animate(frames, {
      duration,
      delay,
      fill: entry ? 'backwards' : 'none',
      easing: entry ? 'ease-out' : 'linear',
    })
  const side = rand() < 0.5 ? 1 : -1
  const tempo = 1 + rand() * 0.24
  const hoist = 660 * tempo
  const actors = stage.querySelectorAll('.champion,.companion')
  actors.forEach((actor, index) => {
    const hero = index === 0
    const hand = hero ? side : index === 1 ? 1 : -1
    const skin = +actor.dataset.skin
    const amp = hero ? 1 : 0.72 + rand() * 0.33
    // The two runners-up lean towards the winner as the trophy rises.
    dance(
      actor,
      [
        {
          transform: `translate(${hero ? 0 : -hand * 67}%, 68%) rotate(${hand * 16}deg) scale(.64)`,
          opacity: 0,
        },
        { transform: `translateY(-4%) rotate(${-hand * 4}deg) scale(1.02)`, opacity: 1, offset: 0.65 },
        { transform: 'none', opacity: 1 },
      ],
      560,
      hero ? 90 : 220 + rand() * 195,
      true
    )
    const pose = ([rise, lean]) => ({
      transform: `translate(${lean * hand * amp * 0.6}%,${-rise * amp}%) rotate(${hand * lean * amp}deg) scaleY(${1 + rise * 0.004})`,
      easing: 'ease-in-out',
    })
    const beats = [[0, 0], ...cheers[skin], [0, 0]].map(pose)
    dance(actor, beats, tempo * (1250 + rand() * 460), hero ? hoist : 1080 + rand() * 350)
    // The series ends with all three holding a group pose for the photo.
    if (finale) {
      const close = hero ? [4, 0] : [9, 6]
      dance(actor, [[0, 0], [-1, -3], close, close, [0, 0]].map(pose), 1750, 3090 + rand() * 150)
    }
  })
  // Keep every streamer inside the picture. Container units let the paths
  // follow a phone's rotation without reading layout or handling resize.
  const area = document.createElement('div')
  area.className = 'confetti'
  stage.prepend(area)
  const colors = ['#fff5b4', '#ff5779', 'var(--ice)', 'var(--sun)', 'white']
  const breeze = rand() * 17 - 8
  let lastFlight
  for (let i = 0; i < (finale ? 54 : 32); i++) {
    const piece = document.createElement('i')
    const sign = i % 2 ? 1 : -1
    piece.style.background =
      i < 32 ? colors[Math.floor(rand() * colors.length)] : i % 3 ? 'var(--sun)' : 'white'
    piece.style.left = sign > 0 ? '0' : '100%'
    area.append(piece)
    const arc = 56 + rand() * 56
    const spread = 7 + rand() * 60
    const twist = sign * (300 + rand() * 780)
    const path = []
    for (let j = 0; j <= 10; j++) {
      const t = j / 10
      const x = breeze * t + sign * spread * (1 - (1 - t) ** 3)
      const y = 85 - arc * 4 * t * (1 - t)
      path.push({
        transform: `translate(${x}cqw,${y}cqh) rotate(${t * twist}deg) rotateY(${t * 640}deg)`,
        opacity: Math.min(1, t * 9, (1 - t) * 3),
      })
    }
    const duration = 1380 + rand() * 730
    const delay = (i < 32 ? hoist - 190 : 3340) + rand() * 410
    const flight = piece.animate(path, { duration, delay, fill: 'both' })
    if (!lastFlight || duration + delay > lastFlight.end)
      lastFlight = { flight, end: duration + delay }
  }
  lastFlight.flight.onfinish = () => area.remove()
}
