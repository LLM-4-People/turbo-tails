import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sonyMotor } from '../public/sony-motor.js'

function rig(t, send = () => {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const reports = []
  const output = {
    reportId: 0x31,
    encode: (left, right, seq) => new Uint8Array([seq, 100 * left, 100 * right]),
  }
  const device = {
    sendReport(id, data) {
      assert.equal(id, output.reportId)
      reports.push([...data])
      return send(data[0])
    },
  }
  const motor = sonyMotor(device, output, () => reports.push('released'))
  const play = (duration = 80, strongMagnitude = 0.3, weakMagnitude = 0.7) =>
    motor.playEffect('dual-rumble', { duration, strongMagnitude, weakMagnitude })
  function advance(ms = 0) {
    t.mock.timers.tick(ms)
    // Let every pending I/O callback settle before advancing again.
    return new Promise((resolve) => setImmediate(resolve))
  }
  return { motor, reports, play, advance }
}

test('a pulse stops both motors at its deadline and waits for the zero acknowledgement', async (t) => {
  const stop = Promise.withResolvers()
  const { play, reports, advance, motor } = rig(t, (seq) => seq === 1 && stop.promise)
  let completed = false
  const result = play().then((status) => {
    completed = true
    return status
  })
  await advance(79)
  assert.deepEqual(reports, [[0, 30, 70]])
  await advance(1)
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
  ])
  assert.equal(completed, false)
  stop.resolve()
  assert.equal(await result, 'complete')
  await motor.close()
  assert.deepEqual(reports, [[0, 30, 70], [1, 0, 0], 'released'])
})

test('in-flight reports serialize and only the latest queued impact survives', async (t) => {
  const old = Promise.withResolvers()
  const { play, reports, advance } = rig(t, (seq) => seq === 0 && old.promise)
  const first = play()
  const next = play(100, 1, 0.2)
  const last = play(160, 0.8, 0)
  assert.equal(await first, 'preempted')
  assert.equal(await next, 'preempted')
  assert.deepEqual(reports, [[0, 30, 70]])
  old.reject(Error('Late failure'))
  await advance()
  await advance(159)
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 80, 0],
  ])
  await advance(1)
  assert.equal(await last, 'complete')
  assert.deepEqual(reports.at(-1), [2, 0, 0])
})

test('queued impulses expire while the device is busy', async (t) => {
  const old = Promise.withResolvers()
  const { play, reports, advance } = rig(t, (seq) => seq === 0 && old.promise)
  const first = play()
  const second = play(40)
  await advance(41)
  old.resolve()
  assert.equal(await first, 'preempted')
  assert.equal(await second, 'preempted')
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
  ])
})

test('reset supersedes the active cue and a stale stop cannot cancel the next one', async (t) => {
  const old = Promise.withResolvers()
  const { play, reports, motor, advance } = rig(t, (seq) => seq === 1 && old.promise)
  const first = play()
  await advance(15)
  const reset = motor.reset()
  const next = play(160, 0.8, 0.9)
  assert.equal(await first, 'preempted')
  assert.equal(await reset, 'preempted')
  old.resolve()
  await advance()
  await advance(160)
  assert.equal(await next, 'complete')
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
    [2, 80, 90],
    [3, 0, 0],
  ])
})

test('an ambiguous start error triggers a zero report, then the next pulse can recover', async (t) => {
  const { play, reports, advance } = rig(t, (seq) => {
    if (!seq) throw Error('Bluetooth send failed')
  })
  await assert.rejects(play(), /Bluetooth send failed/)
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
  ])
  const next = play()
  await advance(80)
  assert.equal(await next, 'complete')
  assert.deepEqual(reports.slice(-2), [
    [2, 30, 70],
    [3, 0, 0],
  ])
})

test('close retries a failed stop, waits for it and releases once even on disconnect', async (t) => {
  const stop = Promise.withResolvers()
  const { play, reports, advance, motor } = rig(t, (seq) => {
    if (seq === 1) return Promise.reject(Error('Interference'))
    if (seq === 2) return stop.promise
  })
  const playing = play()
  const closing = motor.close()
  assert.equal(await playing, 'preempted')
  await advance()
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
    [2, 0, 0],
  ])
  assert.equal(closing, motor.close())
  await assert.rejects(play(), { name: 'InvalidStateError' })
  stop.reject(Error('Disconnected'))
  await assert.rejects(closing, /Disconnected/)
  await advance(1000)
  assert.deepEqual(reports.slice(3), ['released'])
})

test('a missing acknowledgement cannot suppress the stop or revive a stale request', async (t) => {
  const lost = Promise.withResolvers()
  const { play, reports, advance, motor } = rig(t, (seq) => seq === 0 && lost.promise)
  const result = assert.rejects(play(), /timed out/)
  await advance(350)
  await result
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
  ])
  await motor.close()
  lost.reject(Error('Late response'))
  await advance(1000)
  assert.deepEqual(reports.slice(2), ['released'])
})

test('an unused controller stays in its original Bluetooth mode', async (t) => {
  const { play, reports, motor } = rig(t)
  await assert.rejects(motor.playEffect('trigger-rumble'), { name: 'NotSupportedError' })
  await play(0)
  await motor.reset()
  await motor.close()
  assert.deepEqual(reports, ['released'])
})

test('an empty I/O rejection cannot be mistaken for a successful device test', async (t) => {
  const { play, reports } = rig(t, (seq) => (seq === 0 ? Promise.reject() : undefined))
  await assert.rejects(play())
  assert.deepEqual(reports, [
    [0, 30, 70],
    [1, 0, 0],
  ])
})

test('all stalled writes still release the device with two stop attempts', async (t) => {
  const { play, reports, advance, motor } = rig(t, () => new Promise(() => {}))
  const started = play()
  const closing = assert.rejects(motor.close(), /timed out/)
  assert.equal(await started, 'preempted')
  for (let i = 0; i < 3; i++) await advance(310)
  await closing
  assert.deepEqual(reports, [[0, 30, 70], [1, 0, 0], [2, 0, 0], 'released'])
})

test('pagehide submits a stop and releases without waiting for a frozen write or timer', async t => {
  const lost = Promise.withResolvers()
  const { play, reports, advance, motor } = rig(t, () => lost.promise)
  const started = play()
  const normal = motor.close()
  const forced = motor.close(true)
  assert.equal(normal, forced)
  assert.deepEqual(reports, [[0, 30, 70], [1, 0, 0]])
  assert.equal(await started, 'preempted')
  await forced
  assert.deepEqual(reports.at(-1), 'released')
  lost.reject(Error('Disconnected'))
  await advance(1000)
  assert.equal(reports.length, 3)
})

test('freezing a tab during a pending stop does not send a duplicate report', async t => {
  const stop = Promise.withResolvers()
  const { play, reports, advance, motor } = rig(t, seq => seq === 1 && stop.promise)
  const pulse = play()
  await advance()
  const closing = motor.close()
  assert.deepEqual(reports.at(-1), [1, 0, 0])
  await motor.close(true)
  await closing
  await pulse
  stop.resolve()
  await advance()
  assert.deepEqual(reports, [[0, 30, 70], [1, 0, 0], 'released'])
})
