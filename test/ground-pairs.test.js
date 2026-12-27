import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routes, biomeFor } from '../public/catalog.js'
import { recipeFor } from '../public/ground-recipe.js'
import { courseGround, family, materials } from '../public/shaders.js'
import { groundPairs } from '../scripts/ground-pairs.js'

// Count only complete, executable single-selector conditions. Expressions
// combining a selector with fragment inputs and all ternaries are excluded.
function guards(fragment, key) {
  const code = fragment.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
  const condition = String.raw`\bif\s*\(\s*!?${key}(?:\s*(?:==|>=)\s*\d+)?\s*\)`
  return [...code.matchAll(new RegExp(condition,'g'))].length
}

function compare(course, mask, {baseline, candidate}) {
  assert.equal(candidate[0], baseline[0])
  assert.notEqual(candidate[1], baseline[1])
  assert(Number.isInteger(mask) && mask >= 1 && mask <= 7)
  let fragment = candidate[1], opportunities = 0
  for (const [bit, kind, key, value] of [
    [1, 'int', 'course', course],
    [2, 'int', 'circuit', biomeFor(course)],
    [4, 'bool', 'themed', !!routes[course].world],
  ]) {
    const uniform = `uniform ${kind} ${key};`
    assert.equal(baseline[1].split(uniform).length,2)
    if (mask & bit) {
      const fixed = `const ${kind} ${key}=${value};`
      assert.equal(fragment.split(fixed).length,2)
      assert(!fragment.includes(uniform))
      const count = guards(fragment,key)
      assert(count >= 6, key + ' needs real compile-time branches')
      opportunities += count
      fragment = fragment.replace(fixed,uniform)
    } else {
      assert.equal(fragment.split(uniform).length,2)
    }
  }
  assert.equal(fragment, baseline[1])
  return opportunities
}

test('source and packed shaders specialize only the proven selectors and retain every other byte', async () => {
  const generic = materials[Math.log2(family(0))]
  // Exercise the release selection and all seven real alternatives, even
  // where a particular release needed only one or two of them.
  const alternatives = routes.map((_, i) => 1 + i % 7)
  for (const choices of [undefined, alternatives]) {
    const pairs = await groundPairs(choices)
    assert.equal(pairs.length, routes.length)
    for (const [course, [source, packed]] of pairs.entries()) {
      const mask = choices?.[course] ?? recipeFor(course)
      assert.deepEqual(source.baseline, generic)
      assert.deepEqual(courseGround(course,mask), source.candidate)
      assert.match(source.candidate[1], /\/\/ @glsl/)
      assert.doesNotMatch(packed.candidate[1], /\/\/ @glsl/)
      assert.equal(compare(course,mask,source),compare(course,mask,packed))
    }
  }
})

test('invalid courses and empty, malformed or unknown recipes cannot produce a specialized shader', () => {
  for (const course of [-1, routes.length, 2.5, NaN, Infinity, null, undefined, '0', 'length', {}]) {
    assert.equal(courseGround(course), null)
    assert.equal(courseGround(course,7), null)
  }
  for (const mask of [0,-1,8,257,3.25,NaN,Infinity,null,'6',true,{}])
    assert.equal(courseGround(0,mask), null)
})
