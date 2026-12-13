import * as words from './dictionary.js'
import { labels, language, tr } from './i18n.js'
import { touchKeys } from './controls.js'
import { bonusReady, items, tournis } from './track.js'
import { bottleIcon } from './bottle.js'

const tips = labels([
  '',
  words.gameTurboTip,
  words.gameShieldTip,
  words.gameShockwaveTip,
  words.gameGumTip,
  words.gameSuperJumpTip,
  words.gameShootingStarTip,
  words.gameMagnetTip,
  words.gameStormTip,
  words.gameFeatherTip,
  words.gameFrostTip,
  words.gameSpringTip,
  words.gameSlipstreamTip,
  words.gameDizzyTip,
])

export const itemTip = item => tips[item] ?? ''

// The collection envelope includes both this pearl and the kart.
export const pearlScale = 1.18

// The HUD, help cards and touch key share the same two sprite sheets.
export const itemTile = item => item > 6 ? item - 7 : item

export function itemArt(item) {
  if (!item) return ''
  if (item === tournis) return '<i class="fizz" aria-hidden="true"><canvas width="144" height="144"></canvas></i>'
  const tile = itemTile(item)
  const extra = tile !== item
  const pos = (tile % 3) * 50 + '% ' + Math.floor(tile / 3) * (extra ? 100 : 50) + '%'
  return `<i class="${extra ? 'powerup' : ''}" aria-hidden="true" style="--reward:${pos}"></i>`
}

export function paintBottle(root) {
  const canvas = root.querySelector('.fizz canvas')
  const size = canvas.width
  bottleIcon(canvas.getContext('2d'), size / 2, size / 2, size)
}

export function touchBonus(button) {
  button.classList.add('bonus')
  button.setAttribute('aria-live', 'polite')
  button.setAttribute('aria-atomic', 'true')
  let current = 0, enabled, locale = language()
  return p => {
    const { item } = p
    const ready = bonusReady(p)
    const next = language()
    if (item === current && ready === enabled && locale === next) return
    // Keep the same button and pointer capture while a reserve moves up.
    if (item !== current || locale !== next) {
      current = item
      locale = next
      button.innerHTML = itemArt(item) + touchKeys.use
      button.title = itemTip(item)
      if (item === tournis) paintBottle(button)
    }
    if (enabled !== ready) button.setAttribute('aria-disabled', String(!ready))
    enabled = ready
    button.setAttribute('aria-label', ready ? tr(words.gameUseItem, items[item])
      : item ? tr(words.gameItemUnavailable, items[item]) : tr(words.gameNoItem))
  }
}
