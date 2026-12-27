import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes, biomeFor } from '../public/catalog.js'
import { courseGround, family, materials } from '../public/shaders.js'
import { groundPairs } from '../scripts/ground-pairs.js'

test('source and compacted ground programs fix only the selected course, biome and theme', async () => {
  const generic = materials[Math.log2(family(0))]
  const pairs = await groundPairs()
  assert.equal(pairs.length, routes.length)
  for (const [course, [source, packed]] of pairs.entries()) {
    assert.deepEqual(source.baseline, generic)
    assert.deepEqual(courseGround(course), source.candidate)
    assert.match(source.candidate[1], /\/\/ @glsl/)
    assert.doesNotMatch(packed.candidate[1], /\/\/ @glsl/)
    for (const { baseline, candidate } of [source, packed]) {
      assert.equal(candidate[0], baseline[0])
      let fragment = candidate[1]
      for (const [kind, key, value] of [
        ['int', 'course', course],
        ['int', 'circuit', biomeFor(course)],
        ['bool', 'themed', !!routes[course].world],
      ]) {
        const declaration = `const ${kind} ${key}=${value};`
        assert.equal(fragment.split(declaration).length, 2)
        fragment = fragment.replace(declaration, `uniform ${kind} ${key};`)
      }
      assert.equal(fragment, baseline[1])
    }
  }
})

test('unexpected course indices cannot produce a specialized shader', () => {
  for (const course of [-1, routes.length, 2.5, NaN, Infinity, null, undefined, '0', 'length', {}]) {
    assert.equal(courseGround(course), null)
  }
})
