// GiocoSound's exterior BMW 120d recordings, CC0 1.0
// https://creativecommons.org/publicdomain/zero/1.0/
// https://freesound.org/people/GiocoSound/sounds/401556/  low RPM
// https://freesound.org/people/GiocoSound/sounds/401551/  high RPM
import { enginePath, engineLoops, engineRate as rate } from '../public/recordings.js'
import { decode, encode } from './recordings.js'

export async function engine(output) {
  const takes = [
    [401556, 6000, '8e778dd772c0f1d8df27854d89b35e33dff4b887d076111bb2cb86351c9d6396'],
    [401551, 7920, '2b905450a59ee1eed51738af8ee829c3afd9e616f517b44938aa0a37e47d4b7f'],
  ]
  if (takes.length !== engineLoops.length) throw Error('Each engine loop needs one source recording')
  const bank = new Float32Array(rate * 2.73)
  const fade = rate * 0.15
  const pad = rate * 0.085
  for (const [i, { offset, frames }] of engineLoops.entries()) {
    const [id, head, sha256] = takes[i]
    const url = 'https://cdn.freesound.org/previews/401/' + id + '_5820033-hq.mp3'
    const samples = await decode(id + '.mp3', url, sha256, rate, [
      '-af', 'highpass=f=55,highpass=f=44,lowpass=f=4000',
    ])
    if (samples.length < head + frames + fade) throw Error('Truncated engine recording ' + id)
    const clip = samples.slice(head, head + frames)
    // The chosen windows line up combustion pulses over a 150 ms crossfade.
    for (let j = 0; j < fade; j++) {
      const mix = 0.5 + 0.5 * Math.cos((j * Math.PI) / fade)
      clip[j] += (samples[head + frames + j] - clip[j]) * mix
    }
    const gain = 0.18 / Math.sqrt(clip.reduce((sum, x) => sum + x * x, 0) / frames)
    // Repeat both ends so decoder padding never brings a different engine
    // into the loop.
    for (let j = -pad; j < frames + pad; j++)
      bank[offset * rate + j] = gain * clip[(j + frames) % frames]
  }
  encode(output, enginePath, rate, bank, ['-b:a', '40k'])
}
