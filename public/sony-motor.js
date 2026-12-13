// Sony reports set motor speeds until the next report. Keep just the latest
// requested pulse, and serialize writes so an old stop cannot cut it short.
export function sonyMotor(device, output, release, started) {
  let sequence = 0
  let active, closing
  let busy = false
  let spinning = false
  let stopping = false

  async function write(strong, weak) {
    let timer
    try {
      const data = output.encode(strong, weak, sequence++)
      // A missing Bluetooth acknowledgement must not block the stop forever.
      await Promise.race([
        device.sendReport(output.reportId, data),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Motor write timed out')), 300)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async function flush() {
    if (busy) return
    busy = true
    while (active) {
      const pulse = active
      if (pulse.on) {
        spinning = true
        pulse.started = true
        try {
          started?.()
          await write(pulse.strong, pulse.weak)
          if (active === pulse && pulse.on) break
        } catch (error) {
          // A failed send might still have reached the controller.
          clearTimeout(pulse.timer)
          pulse.error = error
          pulse.on = false
        }
        continue
      }
      if (spinning) {
        stopping = true
        try {
          await write(0, 0)
          spinning = false
        } catch (error) {
          if (pulse !== active) continue
          if (!pulse.retry) {
            pulse.retry = true
            continue
          }
          pulse.error ??= error
        } finally {
          stopping = false
        }
      }
      if (active !== pulse) continue
      active = null
      if ('error' in pulse) pulse.reject(pulse.error)
      else pulse.resolve(pulse.started ? 'complete' : 'preempted')
    }
    busy = false
  }

  function replace(duration = 0, strong, weak) {
    if (active) {
      clearTimeout(active.timer)
      active.resolve('preempted')
    }
    return new Promise((resolve, reject) => {
      const pulse = { resolve, reject, strong, weak, on: duration > 0, started: !duration }
      active = pulse
      // Start the clock when the event occurs. A delayed write must never
      // replay an expired cue from a collision or a previous race.
      if (pulse.on)
        pulse.timer = setTimeout(() => {
          pulse.on = false
          flush()
        }, duration)
      flush()
    })
  }

  const type = 'dual-rumble'
  return {
    type,
    async playEffect(effect, { duration, strongMagnitude = 0, weakMagnitude = 0 } = {}) {
      if (closing) throw new DOMException('Closed motor', 'InvalidStateError')
      if (effect !== type) throw new DOMException('Unknown effect', 'NotSupportedError')
      if (!(duration > 0) || (!strongMagnitude && !weakMagnitude)) return replace()
      return replace(Math.min(1000, duration), strongMagnitude, weakMagnitude)
    },
    reset: () => closing || replace(),
    close(immediate = false) {
      // A page entering the back/forward cache can freeze pending promises
      // and timers. Submit the stop before yielding, even during a write.
      if (immediate) {
        if (active) {
          clearTimeout(active.timer)
          active.resolve('preempted')
          active = null
        }
        if (spinning && !stopping) {
          try {
            device.sendReport(output.reportId, output.encode(0, 0, sequence++)).catch(() => {})
          } catch {}
        }
        spinning = false
      }
      return (closing ??= (immediate ? Promise.resolve() : replace()).finally(release))
    },
  }
}
