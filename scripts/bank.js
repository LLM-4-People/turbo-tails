// Individual strikes from Versilian Studios' VSCO 2 CE and VCSL, both CC0.
// https://versilian-studios.com/vsco-community/
// https://versilian-studios.com/vcsl/
import { strikePath, strikeRate as rate, strikeSeconds, strikes } from '../public/recordings.js'
import { decode, encode } from './recordings.js'
import files from './sources.json' with { type: 'json' }

export async function bank(output) {
  if (files.length !== strikes.length) throw Error('Each instrument needs one source recording')
  const frames = rate * strikeSeconds
  const out = new Float32Array(frames * files.length)
  for (const [id, { url, sha256 }] of files.entries()) {
    const a = await decode(id + '.wav', url, sha256, rate, ['-t', '2'])
    const peak = a.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
    if (!peak) throw Error('Empty recording ' + id)
    const pos = Math.max(0, a.findIndex((x) => Math.abs(x) > 0.03 * peak) - Math.floor(0.0025 * rate))
    for (let i = 0; i < frames; i++)
      out[frames * id + i] =
        ((a[i + pos] || 0) / peak) * Math.min(1, i / 40, Math.max(0, (frames - i - 400) / 3600))
  }
  encode(output, strikePath, rate, out, ['-q:a', '3'])
}
