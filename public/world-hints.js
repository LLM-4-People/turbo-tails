import { junction } from './branches.js'
import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'
import { clamp, smooth } from './math.js'
import { catLocked } from './play-house.js'
import { cruiseSpeed } from './roster.js'
import { shortcutStatus } from './shortcut.js'
import { firstSite } from './world-state.js'
import { siteRole, siteX } from './worlds.js'

const actions = labels({
  spoon: words.worldSpoon,
  orange: words.worldOrange,
  jets: words.worldJets,
  steps: words.worldSteps,
  domino: words.worldDomino,
  cat: words.worldCat,
  leaf: words.worldLeaf,
  hose: words.worldHose,
  pea: words.worldPea,
  butterfly: words.worldButterfly,
  mower: words.worldMower,
  shrink: words.worldShrink,
  spring: words.worldSpring,
  circuit: words.worldCircuit,
  plug: words.worldPlug,
  aquarium: words.worldAquarium,
  drain: words.worldDrain,
  grow: words.worldGrow,
  moon: words.worldMoon,
  core: words.worldCore,
  sling: words.worldSling,
  rift: words.worldRift,
  rewind: words.worldRewind,
  ruins: words.worldRuins,
  pole: words.worldPole,
  coil: words.worldCoil,
  polarity: words.worldPolarity,
  tab: words.worldTab,
  page: words.worldPage,
  bridge: words.worldBridge,
  bucket: words.worldBucket,
  dryer: words.worldDryer,
  roller: words.worldRoller,
  rpm: words.worldRpm,
  platter: words.worldPlatter,
  needle: words.worldNeedle,
  coaster: words.worldCoaster,
  wheel: words.worldWheel,
  relay: words.worldRelay,
  haunt: words.worldHaunt,
  gear: words.worldGear,
  pendulum: words.worldPendulum,
  piston: words.worldPiston,
})

// A shortcut opened by another kart replaces the switch or hazard.
function instruction(track, site, role) {
  if (role === 'shortcut') {
    if (site.kind === 'haunt') return tr(words.worldHauntPath)
    if (site.kind === 'ruins') return tr(words.worldRuinsPath)
    if (site.kind === 'domino') return tr(words.worldDominoPath)
  }
  if (site.kind === 'spring' && track.world === 'clock') return tr(words.worldWind)
  return actions[site.kind]
}

const warning = '#ff8992'
const reveal = (distance, pace) => smooth(distance / (pace * .18))

// Road cross-section. The white pip follows the kart. The coloured lane
// tracks the exact swept target, including the width of a moving hazard.
function lane(c, pens, y, half, p, target, radius, hue) {
  const left = clamp(target - radius, -1, 1)
  const right = clamp(target + radius, -1, 1)
  pens.stripe(c, -half, y - 2, 2 * half, 4, '#6688aa')
  if (right > left) pens.stripe(c, left * half, y - 3, (right - left) * half, 6, hue)
  const x = half * clamp(p.x, -1, 1)
  pens.oval(c, pens.ink, x, y, 6)
  pens.oval(c, 'white', x, y, 4)
}

function banner(c, pens, y, width, text, hue, p, target, radius, alpha) {
  if (!alpha) return false
  const opacity = c.globalAlpha
  c.globalAlpha *= alpha
  const height = radius ? 48 : 36
  pens.plate(c, -width / 2, y - height / 2, width - 12, height, hue)
  pens.label(c, text, 0, radius ? y - 7 : y, 21, hue, 'center', 0, true, width - 32)
  if (radius) lane(c, pens, y + 10, width * .36, p, target, radius, hue)
  c.globalAlpha = opacity
  return true
}

export function worldCue(c, w, p, y, span, pens, urgentOnly = false) {
  const { track } = w
  const width = Math.min(278, span ?? Infinity)
  if (!track.world || width < 142 || p.finish || p.rescue) return false

  // Give boosted karts the same reaction time. Keep enough lead for a
  // driver accelerating out of a slow corner. Never point down a branch
  // toward an object that can only be reached after the merge.
  const pace = Math.max(p.v, .62 * cruiseSpeed(p.car, w.power))
  const lead = pace * 2
  const fork = junction(track, p.d, lead)
  if (p.route && (!fork || fork.end - p.d > .45 * pace)) return false
  const approaching = !p.route && fork && p.d < fork.start
  const status = approaching && shortcutStatus(w, fork)
  // Interrupt race notices only for the last crossing, a blocked lane or
  // an immediate hazard. Keep the final second clear for a dodge.
  const critical = status && status.remaining <= 1
  const dangerOnly = critical || urgentOnly
  const sites = track.sites
  if (sites?.length) {
    const end = Math.min(p.d + (dangerOnly ? pace : lead), approaching ? fork.start : Infinity)
    for (let i = firstSite(sites, p.d); i < sites.length; i++) {
      const site = sites[i]
      if (site.d > end) break
      if (site.d <= p.d || (p.route && site.d < fork.end)) continue
      const role = siteRole(w, site)
      if (!role) continue
      // On later laps keep routine launches and boosts brief. Save the
      // full approach for switches, moving hazards and changes in scale.
      const familiar = site.lap > 0 && site.radius < 1 && (role === 'jump' || role === 'boost')
      const range = familiar ? 1.35 * pace : lead
      if (site.d > p.d + range) break
      const bait = site.kind === 'cat' && !catLocked(w, site)
      if (dangerOnly && (role !== 'danger' || bait)) break
      const text = bait ? tr(words.worldBait) : instruction(track, site, role)
      if (!text) continue
      const hue = role === 'danger' ? warning : role === 'switch' || role === 'shortcut' ? pens.yellow : pens.ice
      const radius = p.route || bait || site.radius >= 1 ? 0 : site.radius
      const fade = reveal(p.d + range - site.d, pace)
      return banner(c, pens, y, width, text, hue, p, siteX(w, site), radius, fade)
    }
  }
  if (!status || (urgentOnly && !critical)) return false
  const text = status.closed ? tr(words.worldClosed) : status.closing ? tr(words.worldClosing)
    : status.remaining === 1 ? tr(words.worldLast) : tr(words.worldOpen, status.remaining)
  const hue = status.remaining > 0 ? pens.yellow : warning
  return banner(c, pens, y, width, text, hue, p, 0, 0, reveal(p.d + lead - fork.start, pace))
}
