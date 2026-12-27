import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'
import { indexSections } from './math.js'
import { hz } from './chassis.js'
import { contestTuning } from './contest.js'

export const minimumLaps = options => options?.format === 'echo' ? 2 : 1

export const raceFormats = {
  classic: [words.rulesClassicDirection, words.formatClassicTip],
  elimination: [words.formatElimination, words.formatEliminationTip],
  potato: [words.formatPotato, words.formatPotatoTip],
  heist: [words.formatHeist, words.formatHeistTip],
  leapfrog: [words.formatLeapfrog, words.formatLeapfrogTip],
  echo: [words.formatEcho, words.formatEchoTip],
  chaos: [words.formatChaos, words.formatChaosTip],
}

// Each row owns its wire values, display order and default (the first entry).
// Only active overrides cross the network or survive in a saved race setup.
export const raceFields = [
  {
    key: 'format', get title() { return tr(words.formatTitle) },
    parameters: {
      elimination: contestTuning.eliminationTicks / hz,
      potato: contestTuning.potatoTicks / hz,
      echo: minimumLaps({ format: 'echo' }),
    },
    values: { ...raceFormats },
  },
  {
    key: 'route', get title() { return tr(words.rulesLayout) },
    values: {
      varied: [words.random, words.rulesRandomLayoutHint],
      fixed: [words.rulesFixedLayout, words.rulesFixedLayoutHint],
    },
  },
  {
    key: 'direction', get title() { return tr(words.rulesDirection) },
    values: {
      mixed: [words.rulesVariable, words.rulesVariableDirectionHint],
      normal: [words.rulesClassicDirection, words.rulesClassicDirectionHint],
      mirror: [words.rulesMirrorDirection, words.rulesMirrorDirectionHint],
    },
  },
  {
    key: 'weather', get title() { return tr(words.rulesWeather) },
    values: {
      dynamic: [words.rulesWeatherEveryLap, words.rulesWeatherEveryLapHint],
      occasional: [words.rulesOccasionalWeather, words.rulesOccasionalWeatherHint],
      off: [words.rulesCalmWeather, words.rulesCalmWeatherHint],
    },
  },
  {
    key: 'intensity', get title() { return tr(words.rulesIntensity) }, depends: 'weather',
    values: {
      varied: [words.rulesVariable, words.rulesVariableIntensityHint],
      mild: [words.rulesMildIntensity, words.rulesMildIntensityHint],
      strong: [words.rulesStrongIntensity, words.rulesStrongIntensityHint],
    },
  },
  {
    key: 'events', get title() { return tr(words.rulesEvents) },
    values: {
      normal: [words.rulesRegularEvents, words.rulesRegularEventsHint],
      rapid: [words.rulesFrequentEvents, words.rulesFrequentEventsHint],
      rare: [words.rulesRareEvents, words.rulesRareEventsHint],
      off: [words.none, words.rulesNoEventsHint],
    },
  },
  {
    key: 'variety', get title() { return tr(words.rulesEventSelection) }, depends: 'events',
    values: {
      all: [words.rulesAllEvents, words.rulesAllEventsHint],
      speed: [words.speed, words.rulesSpeedEventsHint],
      skill: [words.rulesAgilityEvents, words.rulesAgilityEventsHint],
    },
  },
  {
    key: 'boxes', get title() { return tr(words.rulesBoxes) },
    values: {
      normal: [words.rulesSingleBoxes, words.rulesSingleBoxesHint],
      double: [words.rulesDoubleBoxes, words.rulesDoubleBoxesHint],
      off: [words.noneFeminine, words.rulesNoBoxesHint],
    },
  },
  {
    key: 'gear', get title() { return tr(words.rulesItems) }, depends: 'boxes',
    values: {
      all: [words.all, words.rulesAllItemsHint],
      friendly: [words.rulesNoAttacks, words.rulesNoAttacksHint],
      turbo: [words.rulesBoostOnly, words.rulesBoostOnlyHint],
    },
  },
  {
    key: 'perils', get title() { return tr(words.rulesTrackHazards) },
    values: {
      on: [words.rulesHazardsOn, words.rulesHazardsOnHint],
      off: [words.rulesHazardsOff, words.rulesHazardsOffHint],
    },
  },
  {
    key: 'prize', get title() { return tr(words.rulesGiantBall) },
    values: {
      on: [words.rulesBallOn, words.rulesBallOnHint],
      off: [words.rulesBallOff, words.rulesBallOffHint],
    },
  },
].map(field => {
  field.choices = Object.keys(field.values)
  for (const key of field.choices) {
    const parameter = field.parameters?.[key]
    field.values[key] = labels(field.values[key], parameter ? word => tr(word, parameter) : undefined)
  }
  return field
})

export const formatField = raceFields.find(field => field.key === 'format')
const formatText = options => formatField.values[options?.format] ?? formatField.values[formatField.choices[0]]
export const formatName = options => formatText(options)[0]
export const formatTip = options => formatText(options)[1]

export function raceOverrides(input) {
  const overrides = {}
  for (const { key, choices, depends } of raceFields) {
    const value = input?.[key]
    if (overrides[depends] !== 'off' && choices.indexOf(value) > 0)
      overrides[key] = value
  }
  return overrides
}

// Time and event type use the same seeded draw as the standard race. Changing
// the event mix must not move a glider gate, a jump or a pickup in the preview.
const themes = { speed: [0, 2, 4, 6, 7, 11], skill: [1, 9, 10, 12] }
const supplies = [3, 8, 13]
export function raceEvents(schedule, options, ticks, hz) {
  const { events, variety, boxes } = options
  if (events === 'off') return []
  if (!events && !variety && boxes !== 'off') return schedule
  const pool = themes[variety]
  const deck = schedule.filter(({ type }) =>
    (!pool || pool.includes(type)) && (boxes !== 'off' || !supplies.includes(type))
  )
  const result = []
  let start = schedule[0].start
  for (let i = 0, j = 0; start < ticks; i++) {
    const timing = schedule[i % schedule.length]
    const next = schedule[(i + 1) % schedule.length]
    let entry = deck[j++ % deck.length]
    if (entry.type === result.at(-1)?.type) entry = deck[j++ % deck.length]
    const end = start + timing.end - timing.start
    result.push({ ...entry, start, end })
    const rest = next.start > timing.end ? next.start - timing.end : 4 * hz
    start = end + (events === 'rapid' ? hz : events === 'rare' ? rest + 7 * hz : rest)
  }
  return result
}

// Keep reserved clearances on the road even when the host turns storms off.
export function raceWeather(fronts, { weather, intensity }, length) {
  if (weather === 'off') return []
  if (!weather && !intensity) return fronts
  const active = fronts.map((front, lap) => {
    if (weather === 'occasional' && lap % 2) return null
    const inset = weather === 'occasional' ? (front.end - front.start) * .2 : 0
    const power = intensity === 'strong' ? 1 : intensity === 'mild' ? front.power * .55 : front.power
    return { ...front, start: front.start + inset, end: front.end - inset, power }
  })
  return indexSections(active, length)
}
