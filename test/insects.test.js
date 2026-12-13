import assert from 'node:assert/strict'
import test from 'node:test'
import { insect } from '../public/insects.js'
import { sections, wave } from '../public/expansion.js'

function shape(trim, beat, transform = p => p) {
  const faces = []
  const tail = insect((a, b, c, d) => faces.push([a, b, c, d]),
    transform([3, 5, 7]), transform([4, 5, 7]), 1, -2, .7, .3, beat, .23, 0x4bf9ea, trim)
  assert.equal(tail, faces[0][0])
  return faces
}

test('insects keep closed bodies and hinged wings through a full stroke and camera rotation', () => {
  const turn = ([x, y, z]) => [z, y, -x]
  for (const trim of [undefined, 0xffbd45]) {
    const folded = shape(trim, 1), open = shape(trim, -1)
    assert.equal(open.length, trim ? 14 : 6)
    const body = open.slice(0, 4)
    assert.deepEqual(folded.slice(0, 4), body)
    assert.notDeepEqual(folded, open)
    const points = [...new Set(body.flat())]
    assert.equal(points.length, 6)
    const counts = new Map()
    for (const [a, b, c, d] of body) {
      for (const [u, v] of [[a, b], [b, c], [c, d], [d, a]]) {
        const key = [points.indexOf(u), points.indexOf(v)].sort().join()
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    assert.equal(counts.size, 8)
    for (const count of counts.values()) assert.equal(count, 2)
    const wings = open.slice(4).flat()
    for (const shoulder of [body[0][1], body[0][3]]) assert.ok(wings.includes(shoulder))
    const rotated = shape(trim, -1, turn).flat(2)
    open.flat().map(turn).flat().forEach((v, i) => assert.ok(Math.abs(v - rotated[i]) < 1e-10))
  }
})

test('canopy butterflies bank back without teleporting across the road at the turnaround', () => {
  const [z, length, , meadow] = sections[2][0]
  function sample(delta) {
    const wings = []
    const scene = {
      seed: 145, length: 1750, pt: (x, y, z) => [x, y, z],
      billboard() {},
      quad(a, b, c, d) { wings.push(...a, ...b, ...c, ...d) },
    }
    scene.t = 192 - wave(scene, z + length / 2) + delta
    meadow(scene, z, length, (_, range) => range === 146)
    return wings
  }
  const a = sample(-.001), b = sample(.001)
  assert.ok(a.length > 0)
  assert.equal(a.length, b.length)
  assert.deepEqual(sample(-.001), a)
  assert.ok(a.every((v, i) => Math.abs(v - b[i]) < .003))
})
