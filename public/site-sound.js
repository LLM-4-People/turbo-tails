// Layer the material of the contact under its ordinary hit, jump or power
// sound. Short gates keep the little transients clear in a crowded start.
export function siteSound(kind, { hit, burst }, level, root, r) {
  const knock = (voice, key, delay = 0, bend = 0, gate = 0.14, volume = 0.26) =>
    hit(voice, key, volume * level, delay * r, gate, bend)
  const wash = (from, to, seconds, delay = 0, q = 1.2, attack = 0.008, volume = 0.17) =>
    burst(from * r, to, seconds * r, volume * level, delay, attack, q)

  switch (kind) {
    case 'spoon':
    case 'spring':
      knock(11, kind === 'spoon' ? 4 : -8, 0, 10, 0.27)
      knock(6, 72 + root, 0.047, -2, 0.26, 0.16)
      break
    case 'orange':
    case 'pea':
      for (let i = 0; i < 3; i++)
        knock(10, (kind === 'pea' ? 8 : -8) - 3 * i, 0.119 * i - 0.015 * i * i, -5, 0.068, 0.31 - i * 0.06)
      break
    case 'jets':
    case 'hose':
    case 'drain':
    case 'aquarium': {
      const fall = kind === 'drain' || kind === 'aquarium'
      const pitch = kind === 'jets' ? 6600 : 3210
      wash(fall ? pitch : 460, fall ? 120 : pitch, 0.45, 0, 1.7, 0.059)
      for (let i = 0; i < (kind === 'hose' ? 3 : 5); i++)
        knock(10, (fall ? -1 : 1) * (i * 5 - 8), i * 0.054, 13, 0.072, 0.16)
      if (kind === 'aquarium') knock(6, 79 + root, 0.154, 0, 0.42, 0.14)
      break
    }
    case 'domino':
    case 'steps':
    case 'gear':
    case 'coaster': {
      // A falling row accelerates, the escapement ticks evenly.
      const wood = kind === 'domino' || kind === 'steps'
      const count = kind === 'domino' ? 8 : kind === 'coaster' ? 5 : 4
      for (let i = 0; i < count; i++) {
        const time = kind === 'gear' ? 0.064 * i : 0.082 * i - i * i * 0.004
        knock(wood ? 12 : 11, (i % 2 ? 3 : -3) - i, time, -4, 0.052, 0.25 - i * 0.021)
      }
      break
    }
    case 'cat':
      wash(3200, 640, 0.21)
      knock(4, 69 + root, 0.027, 7, 0.109, 0.18)
      knock(4, 76 + root, 0.12, -12, 0.28, 0.19)
      break
    case 'bucket':
    case 'roller':
      knock(10, -6, 0, 9)
      wash(1690, 310, kind === 'bucket' ? 0.32 : 0.64, 0, 2.3)
      for (let i = 1; i <= 3; i++) wash(430, 2000 + 900 * i, 0.101, i * 0.058)
      break
    case 'dryer':
    case 'mower':
    case 'wheel':
      wash(168, 2580, 0.63, 0, 2, 0.18, 0.25)
      knock(3, kind === 'mower' ? 36 : 48, 0, kind === 'wheel' ? 13 : -3, 0.38, 0.21)
      if (kind === 'wheel') knock(6, 84 + root, 0.12)
      break
    case 'tab':
    case 'page':
    case 'bridge':
    case 'leaf':
    case 'butterfly':
      // Thin pages and wings make a pair of opposing sweeps.
      if (kind === 'tab' || kind === 'bridge') knock(12, kind === 'tab' ? 9 : -6)
      wash(kind === 'leaf' ? 4700 : 2930, 520, 0.16, 0, 0.8, 0.03, 0.27)
      wash(750, 6430, 0.19, 0.094 * r)
      if (kind === 'butterfly') wash(5040, 740, 0.17, 0.216)
      break
    case 'rpm':
    case 'needle':
    case 'platter':
      if (kind === 'rpm') knock(12, 3)
      wash(3930, 330, 0.146, 0, 5.6)
      wash(330, 3240, 0.104, 0.111, 4.3)
      knock(4, 64 + root, 0.039, kind === 'needle' ? -17 : 14, 0.19, 0.22)
      break
    case 'pole':
    case 'coil':
    case 'polarity':
    case 'circuit':
    case 'plug': {
      const sign = kind === 'pole' || kind === 'plug' ? -1 : 1
      const spread = kind === 'polarity' ? 12 : kind === 'circuit' ? 3 : 7
      knock(11, -5, 0, 12 * sign, 0.21)
      knock(6, 72 + root + spread * sign, 0.078, -spread * sign, 0.26, 0.17)
      if (kind === 'plug') knock(12, -4)
      break
    }
    case 'rewind':
    case 'rift':
    case 'ruins':
      for (let i = 0; i < 4; i++) {
        const gap = kind === 'rewind' ? 3 - i : i
        knock(12, i * 3, (gap * gap + gap) * 0.022, 0, 0.07, 0.16 + gap * 0.04)
      }
      wash(119, kind === 'ruins' ? 1800 : 5100, 0.47, 0, 3.2, 0.314, 0.24)
      break
    case 'piston':
    case 'pendulum':
      knock(7, -7, 0, -5)
      wash(272, 4300, kind === 'piston' ? 0.291 : 0.53, 0.043)
      knock(11, -5, 0.06, 3)
      break
    case 'haunt':
      knock(2, 60 + root, 0, -9, 0.52)
      wash(637, 2830, 0.63, 0, 6, 0.26)
      break
    case 'moon':
    case 'core':
    case 'sling':
    case 'relay':
    case 'shrink':
    case 'grow': {
      const bend = kind === 'grow' || kind === 'core' ? -12 : 12
      const height = kind === 'moon' ? 7 : kind === 'relay' ? 12 : 0
      const span = kind === 'shrink' || kind === 'grow' ? 0.53 : 0.31
      knock(6, 72 + root + height, 0, bend, span, 0.21)
      knock(5, 67 + root + height, 0.079, bend, span, 0.23)
      wash(bend < 0 ? 2810 : 180, bend < 0 ? 140 : 3930, span + 0.13, 0, 2.8, 0.108)
      break
    }
  }
}
