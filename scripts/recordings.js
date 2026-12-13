// Only an explicit audio rebuild can fetch licensed recordings. A supplied
// sample folder is strictly offline, including when a file is missing.
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export async function decode(name, url, sha256, rate, options) {
  const local = process.env.ASSET_SAMPLES
  const dir = local || join(import.meta.dirname, '../node_modules/.cache/turbo-tails-samples')
  const path = join(dir, name)
  const download = !local && !existsSync(path)
  let input
  if (download) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw Error('Missing recording ' + url + ' (' + response.status + ')')
    input = Buffer.from(await response.arrayBuffer())
  } else input = readFileSync(path)
  if (hash('sha256', input) !== sha256) throw Error('Source recording changed for ' + name)
  if (download) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, input)
  }
  const bytes = execFileSync('ffmpeg', [
    '-loglevel', 'error', '-i', path, ...options, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-',
  ])
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
}

export function encode(output, name, rate, samples, options) {
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0',
    '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'libmp3lame', ...options, join(output, basename(name)),
  ], { input: Buffer.from(samples.buffer) })
}
