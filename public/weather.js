import { elevation, lightAt } from './exposure.js'
import * as words from './dictionary.js'
import { labels } from './i18n.js'
import { smooth, fromSeed, shuffle, sectionAt, indexSections } from './math.js'

// Atmospheric fronts are stretches of road shared by every seat. Distance
// drives the onset, so two drivers can be under very different skies.
export const rain=1, sandstorm=2, fog=3, blizzard=4, frost=5, fire=6
const forecast = (title, tip, effects) => Object.assign(labels({ title, tip }), effects)
export const calmForecast = forecast(words.weatherClearSkies, words.weatherClearSkiesTip)
const climates=[
  [rain, fog, sandstorm],
  [sandstorm, fog, rain],
  [rain, frost, fog],
  [blizzard, frost, fog],
  [fire, sandstorm, fog],
  [fog, rain, frost],
]
export const weatherTypes = [
  null,
  forecast(words.weatherDownpour, words.weatherDownpourTip, {haze:0x88accd, wind:.08, sight:49, grip:.79}),
  forecast(words.weatherSandstorm, words.weatherSandstormTip, {haze:0xe39b58, wind:.31, sight:30, grip:.82}),
  forecast(words.weatherFogBank, words.weatherFogBankTip, {haze:0xc3dae3, wind:.02, sight:26, grip:.96}),
  forecast(words.weatherBlizzard, words.weatherBlizzardTip, {haze:0xc4e6ff, wind:.2, sight:36, grip:.67}),
  forecast(words.weatherFlashFreeze, words.weatherFlashFreezeTip, {haze:0x7dbde1, wind:.06, sight:55, grip:.92}),
  forecast(words.weatherInferno, words.weatherInfernoTip, {haze:0xdc6340, wind:.12, sight:44, grip:1})
]
export function fronts(id, length, seed, roadsByLap) {
  // Shuffle conditions independently of their placement. Each course
  // usually opens with its signature weather. Exhaust the local palette
  // before repeating a storm, even if a fourth or fifth lap is added.
  const weatherSeed = Math.imul(seed, 0x9e3779b9) ^ Math.imul(id + 1, 0x85ebca6b)
  const draw = fromSeed(weatherSeed)
  const rand = fromSeed(weatherSeed ^ 0x3997231)
  const deck = climates[id]
  const signature = draw() < .66
  const order = shuffle(deck.slice(1), draw)
  order.splice(signature ? 0 : 1, 0, deck[0])
  const laps = roadsByLap.length
  while (order.length < laps) {
    const next = shuffle([...deck], draw)
    if (next[0] === order.at(-1)) next.push(next.shift())
    if (next[0] === order[0] && next[1] === order[1]) next.push(...next.splice(1, 1))
    order.push(...next)
  }

  const result = []
  for (let lap = 0; lap < laps; lap++) {
    const type = order[lap]
    const earlier = result.find(f => f.type === type)
    const origin = lap * length
    const clear = []
    let low = origin + 255
    for (const section of roadsByLap[lap]) {
      clear.push([low, section.start - 80])
      low = section.end + 35
    }
    clear.push([low, origin + length - 66])
    // Keep both exits and the finish clear. Favor a new stretch of road
    // on each pass, while allowing full fade-in and fade-out distances.
    const roll = rand()
    let best = -Infinity, a, b
    for (const [start, end] of clear) {
      const space = end - start
      const center = (start + end) / 2 - origin
      const repeat = result.some(f => Math.abs((f.start + f.end) / 2 % length - center) < 154)
      const score = space < 176 ? space - 500 : Math.min(480, space) - (repeat ? 178 : 0) + roll * (start - origin) * .076
      if (score > best) {
        best = score
        a = start
        b = end
      }
    }
    const span = Math.min(b - a, 339 + rand() * 149)
    const start = a + rand() * (b - a - span)
    const side = rand() < .5 ? 1 : -1
    const phase = rand() * 79
    const power = .72 + rand() * .28
    // Returning fronts blow across the track from the other side. A
    // previous squall becomes a milder shower and vice versa.
    result.push({
      type, start, end: start + span, phase,
      side: earlier ? -earlier.side : side,
      power: earlier ? (earlier.power > .86 ? .63 : .9) + draw() * .1 : power,
    })
  }
  return indexSections(result, length)
}

export function frontAt(track,d,lead=0,tail=0) {
  return sectionAt(track.weather,track.length,d,lead,tail) ?? undefined
}
export const amount=(f,d)=>f ? f.power*smooth(Math.min((d-f.start)/84,(f.end-d)/88)) : 0
export function weatherLine(f,d) {
  return .4+.19*Math.sin(d*.046+f.phase)+.085*Math.sin(d*.092+f.phase)
}
export function sunlight(track,d,f,shade){
  if(d<0 || track.id===2 || track.id===3 || track.id===4)return 0
  const slope=(elevation(track,d+16)-elevation(track,d-10))/26
  if(slope<=.087)return 0
  if(f===undefined)f=frontAt(track,d,168)
  const lid=f?smooth((d+168-f.start)/161)*smooth((f.end-d)/100):0
  return smooth((slope-.087)/.093)*(1-lid)*(1-(shade ?? lightAt(track,d).shade))
}
// Front strength is shared across the entire road. A pilot
// can test every lane at this distance against one moving boundary.
export function weatherPatch(track,f,d,shade=lightAt(track,d).shade){
  return {strength:amount(f,d)*(1-shade), edge:weatherLine(f,d), side:f.side}
}
export const weatherDepth=(patch,x)=>patch.strength>.22 ? patch.side*x-patch.edge : -1

const clear={type:0, strength:0, grip:1, wind:0, range:80, edge:0, depth:-1, side:0, lane:false}
function sample(track,f,d,tick,x,limit,shade){
  const type=f.type, spec=weatherTypes[type]
  const patch=weatherPatch(track,f,d,shade)
  const {strength,edge,side}=patch
  const depth=weatherDepth(patch,x)
  const gust=.76+.33*Math.sin(f.phase+tick*.042+d*.013)+.15*Math.sin(d*.067+tick*.021)
  const wind=spec.wind*gust*strength*side
  const grip=1-(1-spec.grip)*strength
  return {type,strength,grip,wind,range:Math.min(limit,80-(80-spec.sight)*strength),edge,depth,side,lane:depth>=0}
}
// Physical effects depend on shelter inside a front. Only visibility
// needs the approach to the next storm, glare and recovery at a portal.
export function roadConditions(track,d,tick,x=0){
  const f=frontAt(track,d)
  return f ? sample(track,f,d,tick,x,80) : clear
}
export function conditions(track,d,tick,x=0,remaining){
  const f=frontAt(track,d)
  const light=lightAt(track,d,remaining)
  const sun=sunlight(track,d,f,light.shade)
  const limit=80-Math.max(29*sun,63*light.tunnel,53*light.exit)
  return f ? sample(track,f,d,tick,x,limit,light.shade) : limit===80 ? clear : {...clear,range:limit}
}
