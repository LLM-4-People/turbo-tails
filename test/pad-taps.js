// Use the same polling loop as a physical pad. One down frame and one
// release frame catch lost rapid taps without wall-clock sleeps.
export const padTaps = (page) => (index, ...buttons) =>
  page.evaluate(
    async ([index, ...buttons]) => {
      const frame = () => new Promise(requestAnimationFrame)
      const pad = devices[index]
      for (const input of buttons) {
        if (typeof input === 'number') {
          const button = pad.buttons[input]
          button.pressed = true
          button.value = 1
          await frame()
          button.pressed = false
          button.value = 0
        } else {
          const axis = input === 'left' || input === 'right' ? 0 : 1
          pad.axes[axis] = input === 'left' || input === 'up' ? -1 : 1
          await frame()
          pad.axes[axis] = 0
        }
        await frame()
      }
    },
    [index, ...buttons]
  )
