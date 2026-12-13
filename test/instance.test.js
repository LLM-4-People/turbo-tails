import { test } from 'node:test'
import assert from 'node:assert/strict'
import { instance, instanceBy } from '../public/instance.js'

test('private slots initialize once per owner, including missing results and explicit invalidation', () => {
  const slot = Symbol('frame'), other = Symbol('frame')
  const game = { players: 4 }
  let builds = 0
  function frame({ players }, pass, lane) {
    builds++
    return { players, pass, lane }
  }
  const first = instance(game, slot, frame, 2, 5)
  assert.deepEqual(first, { players: 4, pass: 2, lane: 5 })
  assert.equal(instance(game, slot, frame), first)
  assert.notEqual(instance(game, other, frame), first)
  assert.notEqual(instance(Object.create(game), slot, frame), first)
  assert.equal(builds, 3)
  delete game[slot]
  assert.notEqual(instance(game, slot, frame), first)
  assert.equal(builds, 4)
  const empty = Symbol()
  assert.equal(instance(game, empty, () => undefined), undefined)
  assert.equal(instance(game, empty, assert.fail), undefined)
})

test('copied owners and structured clones rebuild lazily without serializing transient resources', () => {
  const key = Symbol('pose')
  const car = { id: 7 }
  const create = () => ({ release() {} })
  const slot = instance(car, key, create)
  assert.equal(JSON.stringify(car), '{"id":7}')
  for (const copy of [{ ...car }, structuredClone(car), Object.assign({}, car)]) {
    assert.deepEqual(Reflect.ownKeys(copy), ['id'])
    assert.notEqual(instance(copy, key, create), slot)
  }
})

test('a failed build can be retried and a non-extensible owner still works', () => {
  const key = Symbol('plan')
  const track = Object.create(null)
  assert.throws(() => instance(track, key, () => { throw Error('failure') }), /failure/)
  const create = () => []
  const prior = instance(track, key, create)
  assert.equal(instance(Object.freeze(track), key, create), prior)
  for (const owner of [Object.freeze({}), Object.seal({}), Object.preventExtensions({})]) {
    assert.notEqual(instance(owner, key, create), instance(owner, key, create))
    assert.equal(Object.hasOwn(owner, key), false)
  }
})

test('only the current version is retained and a failed replacement leaves the last result intact', () => {
  const key = Symbol('layout')
  const track = { length: 42 }
  function plan(owner, seed, scale) {
    return { span: owner.length * scale, seed }
  }
  const first = instanceBy(track, key, undefined, plan, 2)
  assert.deepEqual(first, { span: 84, seed: undefined })
  assert.equal(instanceBy(track, key, undefined, assert.fail), first)
  assert.throws(() => instanceBy(track, key, 8, () => { throw Error('retry') }), /retry/)
  assert.equal(instanceBy(track, key, undefined, assert.fail), first)
  const next = instanceBy(track, key, 8, plan, 3)
  assert.deepEqual(next, { span: 126, seed: 8 })
  assert.equal(instanceBy(track, key, 8, assert.fail), next)
  assert.notEqual(instanceBy(track, key, undefined, plan, 2), first)
  assert.notEqual(instanceBy(structuredClone(track), key, 8, plan, 3), next)
})
