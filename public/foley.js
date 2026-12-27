import { siteSound } from './site-sound.js'

const phrases = {
  pick: [
    [1, 3],
    [2, 4, 5],
    [1, 4, 6],
    [3, 4],
  ],
  reserve: [
    [0, 1, 3],
    [2, 4],
    [1, 2, 4],
  ],
  shield: [
    [0, 2, 3],
    [1, 2, 4],
  ],
  guard: [
    [4, 3, 2],
    [3, 2, 0],
  ],
  star: [
    [0, 1, 2, 3, 5],
    [2, 3, 4, 5, 6],
  ],
  event: [
    [2, 1, 3],
    [3, 2, 4],
    [1, 3, 4],
  ],
  burst: [
    [0, 1, 2, 3, 4],
    [1, 2, 4, 3, 5],
  ],
  overflow: [
    [2, 3, 4, 5],
    [1, 3, 4, 5],
  ],
  volley: [
    [0, 2],
    [2, 3],
    [1, 2],
  ],
}

const variations = {
  tap: [0, 1, 2, 3],
  skin: [[1, 2], [2, 4], [3, 2]],
  circuit: [[0, 2, 3], [2, 1, 3], [1, 4, 3]],
  finish: [[2, 3, 4, 5, 4, 5], [0, 2, 3, 5, 4, 3], [1, 2, 3, 4, 6, 5]],
  place: [[1, 2, 3, 4], [0, 2, 1, 3], [2, 1, 0, 2]],
  glacier: [[3, 2, 0], [2, 0, 3], [0, 2, 3]],
  soar: [[0, 2, 3], [1, 3, 5], [2, 4, 5]],
  float: [[3, 2], [4, 1], [2, 0]],
  shuffle: [[0, 4, 1], [3, 1, 5], [1, 5, 3]],
  cash: [[3, 5, 6], [2, 4, 6], [1, 3, 5]],
  team: [[0, 2, 3], [1, 3, 4], [2, 4, 5]],
  echo: [[1, 3], [0, 2], [2, 4]],
}

// Each octave repeats the root, third and fifth.
function chord(degree, third) {
  const note = degree % 3
  return 60 + 12 * Math.floor(degree / 3) + (note === 2 ? 7 : note ? third : 0)
}

export function createFoley(random) {
  // Pitched cues answer the band's current chord. The scale keeps them
  // recognisable through key changes. Only repeat a voicing after another.
  const previous = new Map()
  function pick(key, rows = variations[key]) {
    const last = previous.get(key)
    const index =
      last === undefined
        ? Math.floor(random() * rows.length)
        : (last + 1 + Math.floor(random() * (rows.length - 1))) % rows.length
    previous.set(key, index)
    return rows[index]
  }

  // Match the two axles touching down to actual spring compression. A
  // nose-first landing has a different spacing from landing nearly level.
  function touchdown({ hit, burst }, p, spray, speed) {
    const force = 0.18 + 0.82 * Math.min(1, (Math.abs(p.heaveRate) + 20 * Math.abs(p.heave)) / 3.75)
    const gap = 0.013 + Math.min(0.061, Math.abs(p.pitch) * 0.37 + Math.abs(p.pitchRate) * 0.009)
    const timbre = random() * 3
    hit(7, 4 - 6 * force + timbre, 0.37 * force, 0, 0.24, -3)
    hit(12, -12 - timbre, 0.216 * force, gap, 0.071)
    const side = Math.max(-0.56, Math.min(0.56, 4 * p.roll))
    burst(
      spray ? 2440 : p.terrain === 1 ? 1340 : 921,
      235,
      0.24,
      0.22 * force,
      gap * 0.63,
      0.005,
      1.1,
      side
    )
    // Trailing axle spins up as weight returns. A wet tyre parts the
    // remaining sheet of water, a dry one chirps under lateral load.
    const scrub = Math.min(1, Math.abs(p.lateral) * 0.52 + Math.abs(p.steer) * 0.34)
    if (speed > 0.2)
      burst(
        spray ? 4310 : 940 + 490 * speed,
        spray ? 1020 : 2480 + 820 * scrub,
        spray ? 0.61 : 0.32,
        (0.063 + 0.092 * force + 0.067 * scrub) * speed,
        gap,
        0.019,
        spray ? 0.75 : 3.2,
        -side
      )
  }

  const variation = () => 0.9 + random() * 0.2
  function impact({ hit, burst }, key, intensity) {
    const graze = key === 'contact'
    const hard = key === 'hit'
    const r = variation()
    const force = intensity * (graze ? 0.72 : 1)
    hit(11, (hard ? -6 : -13) * r, 0.49 * force, 0, graze ? 0.08 : 0.203, -3)
    hit(7, hard ? -4 : 2, 0.446 * force, 0.015 * r, 0.18, -6)
    if (!graze) hit(12, -14, 0.22 * force, 0.024 * r, 0.06)
    burst((graze ? 1560 : 2580) * r, 219, graze ? 0.13 : 0.29, 0.34 * force)
  }

  function perform(key, output, intensity, root, third) {
    if (key === 'hit' || key === 'bump') return impact(output, key, intensity)
    const { hit, burst } = output
    const r = variation()
    function play(ids, degrees, level, pace = 0.059, delay = 0) {
      for (let i = 0; i < degrees.length; i++) {
        const voice = ids[i % ids.length]
        const up = voice >= 5 ? 12 : voice === 2 ? -12 : 0
        hit(voice, Math.min(96, chord(degrees[i], third) + root + up), level, delay + pace * i * r)
      }
    }

    if (key.startsWith('site.')) return siteSound(key.slice(5), output, intensity, root, r)
    if (Object.hasOwn(phrases, key)) {
      const call = pick(key, phrases[key])
      if (key === 'reserve') hit(12, 3 * r, 0.31)
      if (key === 'burst' || key === 'volley') hit(10, key === 'burst' ? 1 : -6, 0.35)
      if (key === 'overflow') hit(13, 2, 0.4)
      if (key === 'event') play([1, 0], call, 0.26, 0.083)
      else play(['star', 'pick', 'guard'].includes(key) ? [6, 5] : [5, 6], call, 0.314)
    } else if (key === 'collapse') {
      hit(11, -2, 0.31, 0, 0.28, -13)
      burst(2770 * r, 131, 0.71, 0.34, 0.021, 0.105)
      hit(7, -5, 0.48, 0.133, 0.31, -5)
      for (let i = 0; i < 4; i++) hit(12, 4 - i * 5, 0.22 - 0.029 * i, (0.19 + i * 0.083) * r)
    } else if (key === 'change' || key === 'shuffle') {
      const change = key === 'change'
      burst(421, 3010 * r, 0.41, 0.16, 0, 0.129)
      play(change ? [5, 6] : [2, 4], change ? [4, 2, 4] : pick(key), 0.205, 0.094, 0.072)
    } else if (key === 'crack') {
      hit(11, -8 * r, 0.32 * intensity, 0.046, 0.21, -17)
      hit(12, -6, 0.27 * intensity, 0.138)
      hit(12, -9, 0.19 * intensity, 0.201)
    } else if (key === 'mend') {
      hit(11, 3, 0.29, 0, 0.074)
      hit(12, 0, 0.28, 0.079)
      play([5], [2, 3], 0.21, 0.052, 0.087)
    } else if (key === 'clock') {
      hit(12, -2 + intensity * 9, 0.364 * intensity, 0, 0.083)
      hit(7, -2, 0.281 * intensity, 0.063)
    } else if (key === 'fuse') {
      burst(2490 * r, 5580, 0.62, 0.18)
      hit(10, 7, 0.34, 0.061, 0.216, -13)
      hit(12, -5, 0.314, 0.17)
    } else if (key === 'detonate') {
      // The impact itself is mixed with the kart's ordinary hit cue.
      burst(4110 * r, 119, 0.67, 0.32, 0, 0.062)
      hit(7, -10, 0.48, 0.114, 0.42, -7)
    } else if (key === 'toss' || key === 'steal') {
      burst(284, 3800 * r, 0.33, 0.173)
      play(key === 'toss' ? [4, 5] : [5, 6], [2, 4], 0.27, 0.073)
    } else if (key === 'lost' || key === 'out') {
      play([2, 4], key === 'out' ? [3, 2, 1, 0] : [2, 0], 0.281, 0.106)
      if (key === 'out') hit(7, -7 * r, 0.326, 0.329, 0.4, -5)
    } else if (key === 'cash' || key === 'team') {
      play(key === 'cash' ? [5, 6] : [1, 0], pick(key), 0.258, 0.078)
      hit(13, 2 * r, 0.24, 0.161)
    } else if (key === 'echo') {
      const line = pick(key)
      play([6], line, 0.24, 0.062)
      play([5], line, 0.145, 0.062, 0.153)
      play([6], line, 0.082, 0.062, 0.306)
    } else if (key === 'tap') {
      hit(12, (r - 1) * 22, 0.333, 0, 0.052)
      hit(5, 12 + chord(pick(key), third) + root, 0.115, 0.015, 0.053)
    } else if (key === 'skin') {
      hit(12, 1, 0.243)
      play([5, 6], pick(key), 0.19, 0.047)
    } else if (key === 'car') {
      hit(11, -8, 0.244, 0, 0.065)
      hit(7, 4, 0.241, 0.006, 0.085, 4)
      burst(274, 1322, 0.23, 0.185, 0.014, 0.041)
    } else if (key === 'circuit') {
      burst(920, 3869, 0.29, 0.149, 0, 0.064)
      play([5, 4, 5], pick(key), 0.146, 0.051)
    } else if (key === 'count') {
      hit(10, 2, 0.51)
      burst(632, 136, 0.118, 0.14, 0.016)
    } else if (key === 'go') {
      hit(1, 69, 0.374)
      hit(0, 76, 0.311)
      burst(340, 1610, 0.28, 0.142, 0.02, 0.05)
    } else if (key === 'photo') {
      hit(12, -6, 0.43)
      hit(11, 5, 0.21, 0.043, 0.041)
      burst(6120, 574, 0.13, 0.32, 0, 0.004)
      hit(13, 1, 0.36, 0.081)
    } else if (key === 'finish' || key === 'place') {
      const line = pick(key)
      play(key === 'finish' ? [1, 0] : [5, 4], line, 0.301, 0.115)
      play([2], line, 0.17, 0.115, 0.008)
      hit(7, 1, 0.32)
      hit(13, 2, 0.48, line.length * 0.107)
    } else if (key === 'launch' || key === 'ring' || key === 'sky') {
      const degrees = key === 'launch' ? [1, 2] : key === 'ring' ? [2, 3, 4] : [1, 2, 3, 4, 5]
      play([5, 6], degrees, 0.337, 0.048)
      if (key === 'sky') hit(0, 72 + root, 0.294, 0.07)
      burst(166, 2700 * r, 0.38, 0.22, 0, 0.058)
    } else if (key === 'drift' || key === 'pass' || key === 'draft' || key === 'turbo') {
      const length = (0.36 + random() * 0.2) * r
      const punch = intensity * (key === 'pass' ? 0.83 : 1)
      burst(370, 2910 * r, length, 0.302 * punch, 0, 0.065)
      if (key === 'drift') hit(11, -2, 0.27 * punch, 0, 0.15, 7)
      if (key === 'pass') hit(9, -6, 0.195 * punch, 0, 0.138, -4)
      if (key === 'draft') hit(10, 8, 0.294 * punch, 0.047, 0.056)
      if (key === 'turbo') {
        hit(7, 1, 0.378 * punch, 0.01, 0.21, 3)
        hit(9, -5, 0.174 * punch, 0.052, 0.112, 7)
        burst(3300, 213, 0.251, 0.166 * punch, 0.085)
      }
    } else if (key === 'splash' || key === 'sand' || key === 'ice') {
      if (key === 'ice') {
        play([6], [3, 5], 0.17, 0.058)
        burst(5800, 1830, 0.231, 0.131 * intensity, 0, 0.009, 3)
      } else {
        const water = key === 'splash'
        hit(water ? 10 : 9, water ? -4 : -9, 0.147 * r)
        if (water) hit(12, 3, 0.107, 0.07 * r)
        burst(water ? 270 : 1820 * r, water ? 2740 * r : 510, 0.44 * r, 0.23 * intensity)
        burst(water ? 3800 : 1130 * r, 310, 0.31 * r, 0.19 * intensity, 0.065)
      }
    } else if (key === 'glacier') {
      // The first crack of the ice opens into a ringing fifth. Keep
      // the interval on the band's chord, even after a key change.
      burst(6710 * r, 790, 0.183, 0.157 * intensity, 0, 0.004, 2.2)
      burst(410, 2940 * r, 0.61, 0.161 * intensity, 0.032, 0.115)
      play([6, 5, 6], pick(key), 0.166, 0.081, 0.021)
    } else if (key === 'snow') {
      // A short, dry crunch as the tyres bite. The loose powder
      // following the rear axle has a slower attack.
      hit(12, -15 * r, 0.108 * intensity, 0, 0.047, -6)
      burst(1830 * r, 380, 0.135, 0.207 * intensity, 0, 0.005)
      burst(850, 2210 * r, 0.277, 0.138 * intensity, 0.053 * r, 0.046, 0.71)
    } else if (key === 'bank') {
      hit(7, -4 * r, 0.285 * intensity, 0, 0.179, -7)
      hit(10, -12, 0.185 * intensity, 0.03 * r, 0.107, -4)
      burst(1170 * r, 181, 0.234, 0.323 * intensity, 0, 0.009, 0.63)
      burst(2970 * r, 620, 0.56, 0.241 * intensity, 0.042, 0.084, 0.94)
    } else if (key === 'shock') {
      hit(2, 53, 0.354, 0, 0.32, -8)
      hit(11, -10, 0.36)
      burst(4200, 101, 0.54, 0.293)
    } else if (key === 'lob') {
      // Woodblock for the cork, then bend the bongo up as it leaves.
      hit(12, -8 * r, 0.31, 0, 0.048, 9)
      hit(10, -4 * r, 0.33, 0.012, 0.101, 12)
      burst(486, 2230 * r, 0.231, 0.145, 0.014, 0.042)
    } else if (key === 'fizz') {
      // Smaller bubbles pop farther apart as the spray settles.
      burst(3570 * r, 6200, 0.42, 0.22, 0, 0.026, 0.73)
      for (let i = 0; i < 4; i++)
        hit(10, i * 4 - 5 + random() * 7, 0.28 - i * 0.044, 0.019 + i * i * 0.024 * r, 0.048, 9)
    } else if (key === 'magnet') {
      hit(11, -6, 0.299, 0, 0.26, 12)
      burst(1702, 462, 0.34, 0.15, 0.015, 0.097)
    } else if (key === 'storm') {
      hit(11, -3, 0.316)
      burst(5800 * r, 130, 0.54, 0.407)
      hit(7, -4, 0.48, 0.06, 0.368, -3)
      hit(7, -9, 0.31, 0.21, 0.38, -6)
    } else if (key === 'slow') {
      hit(2, 55, 0.29, 0, 0.36, -8)
      burst(2270, 191, 0.42, 0.105)
    } else if (key === 'feather') {
      burst(850 * r, 4800, 0.72, 0.237, 0, 0.071)
      play([5, 6, 6], [2, 4, 5], 0.237, 0.126)
    } else if (key === 'frost') {
      burst(6100 * r, 1200, 0.43, 0.286)
      play([6], [5, 4, 2], 0.266, 0.075)
    } else if (key === 'spring' || key === 'jump') {
      hit(10, -3, 0.396, 0, 0.134, 11)
      hit(key === 'jump' ? 10 : 12, 7, 0.247, 0.064, 0.116, -6)
      burst(371, 1920, 0.36, 0.165, 0, 0.063)
    } else if (key === 'trail') {
      hit(3, 43 + root, 0.353)
      hit(9, -4, 0.155, 0.03, 0.123, 7)
      burst(340, 3300 * r, 0.5, 0.315, 0, 0.157)
    } else if (key === 'gum') {
      hit(10, 3, 0.283, 0, 0.14, -11)
      hit(12, -5, 0.191, 0.053, 0.09)
    } else if (key === 'soar') {
      burst(153, 3730 * r, 0.742, 0.316, 0, 0.118)
      hit(11, -4, 0.193, 0.013, 0.089)
      play([4, 5, 6], pick(key), 0.222, 0.074, 0.075)
    } else if (key === 'float') {
      burst(3710 * r, 139, 0.59, 0.232, 0, 0.054)
      hit(10, -9 * r, 0.213, 0.046, 0.185, 4)
      hit(10, -4, 0.162, 0.108, 0.24, -8)
      play([5], pick(key), 0.185, 0.067, 0.137)
    } else if (key === 'stream') {
      hit(7, 3, 0.317)
      burst(2330, 179, 0.56, 0.298)
      play([1, 0, 6], [2, 3, 5], 0.275, 0.093)
    } else if (key === 'fall') {
      hit(11, -6, 0.31, 0, 0.172, -4)
      hit(2, 57, 0.355, 0.024, 0.541, -13)
      burst(2646, 109, 0.733, 0.38, 0.019, 0.176)
    } else if (key === 'reform') {
      burst(214, 2930, 0.731, 0.315, 0, 0.247)
      play([6, 5], [0, 1, 2, 3, 4, 5], 0.199, 0.08)
    } else if (key === 'return') {
      hit(7, -1, 0.366)
      play([1, 0], [2, 3], 0.275, 0.057)
    } else if (key === 'trick') {
      hit(10, 5, 0.239)
      burst(562, 3829, 0.49, 0.332, 0, 0.132)
      play([6, 5], [1, 2, 3, 5], 0.185, 0.058)
    } else if (key === 'perfect' || key === 'stunt') {
      hit(13, -1, 0.437)
      if (key === 'perfect') play([1, 5, 0], [2, 4, 5], 0.263, 0.058)
      else play([5], [2, 3], 0.228, 0.043)
    }
  }

  return { random, perform, touchdown, impact }
}
