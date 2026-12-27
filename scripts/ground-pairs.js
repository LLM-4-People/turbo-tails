import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build, stop } from 'esbuild'
import { routes } from '../public/catalog.js'
import { courseGround, family, materials } from '../public/shaders.js'
import { compactEntry, mathModule } from './client.js'

// Bundle local shader modules in isolation, with the page compiler's syntax
// transforms. Evaluate their templates after compacting the JavaScript. A
// compacted, already-interpolated GLSL string can have different line breaks.
export async function shaderBundle(entry) {
  const { outputFiles: [file] } = await build({
    stdin: { contents: entry.join('\n'), resolveDir: join(import.meta.dirname, '../public') },
    target: 'esnext', minifyWhitespace: true, minifyIdentifiers: true, minifySyntax: true,
    inject: [mathModule()], format: 'iife', bundle: true, write: false,
  })
  return file.text
}

export async function groundPairs(recipes) {
  const packed = {}
  try {
    const source = await shaderBundle([
      'import { courseGround, family, materials } from "./shaders.js"',
      'globalThis.ground = { courseGround, family, materials }',
    ])
    runInNewContext(compactEntry(source), packed)
  } finally {
    stop()
  }
  const programs = [{ courseGround, family, materials }, packed.ground]
  return routes.map((_, course) => programs.map(shader => ({
    baseline: [...shader.materials[Math.log2(shader.family(0))]],
    candidate: [...shader.courseGround(course, recipes?.[course])],
  })))
}
