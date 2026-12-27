// On the first rise of this circuit, a cone falls directly under the former
// prize banner. Compare frames at the very same pickup tick. The changed
// scene pixels locate the cone without assuming a resolution or GPU palette.
export async function pickupVisibility() {
  const { createGame, idle, step } = await import('/game.js')
  const { nativeDefinition } = await import('/visual-options.js')
  const { graphics, settings } = game()
  const circuit = 13
  await graphics.loadScene(circuit)
  const hud = document.querySelector('#race')
  const image = document.createElement('canvas')
  const ctx = image.getContext('2d', { willReadFrequently: true })
  hud.width = image.width = 960
  hud.height = image.height = 540
  const options = { ...settings, definition: nativeDefinition(), nameplates: 0 }
  for (const seats of [[0], [0, 1]]) {
    const race = createGame(8, { circuit, laps: 1, racers: 4 }, seats.map(() => ({})))
    const input = seats.map(() => ({ ...idle, gas: 1 }))
    const p = race.players[0]
    while (!p.pickup && race.tick < 240) step(race, input)
    const cone = race.track.objects.find(o => o.type === 'cone')
    if (!p.item || !cone || cone.d <= p.d) throw Error('Missed bubble before cone')
    function capture() {
      if (graphics.render(race, seats, options, false) !== 'full') throw Error('Pickup lost WebGL')
      ctx.drawImage(document.querySelector('#world'), 0, 0)
      return ctx.getImageData(0, 0, image.width / seats.length, image.height).data
    }
    const scene = capture()
    const overlay = hud.getContext('2d').getImageData(0, 0, image.width / seats.length, image.height).data
    race.track.objects = race.track.objects.filter(o => o !== cone)
    const road = capture()
    let visible = 0, total = 0
    for (let i = 0; i < scene.length; i += 4) {
      const delta = Math.abs(scene[i] - road[i]) + Math.abs(scene[i + 1] - road[i + 1]) + Math.abs(scene[i + 2] - road[i + 2])
      if (delta < 24) continue
      total++
      if (overlay[i + 3] < 128) visible++
    }
    if (total < 8 || visible < .75 * total)
      throw Error('Pickup hid the next cone, ' + visible + '/' + total + ' pixels clear with ' + seats.length + ' seats')
  }
}
