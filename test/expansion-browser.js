import assert from 'node:assert/strict'
import { routes } from '../public/catalog.js'
import { courseHint } from '../public/briefing.js'
import { hudRecordLap, hudTeam } from '../public/dictionary.js'
import { tr } from '../public/i18n.js'
import { formatName, formatTip, raceFormats } from '../public/race-rules.js'
import { advanceToRaceSetup } from './page-session.js'

async function selectRace(p, go, world, format) {
  const circuit = routes.findIndex(route => route.world === world)
  const formats = Object.keys(raceFormats)
  const steps = formats.length - formats.indexOf(format)
  await go(p, 'pick-laps-0')
  await go(p, 'pick-power-2')
  await go(p, 'browse-circuit')
  await go(p, 'pick-circuit-' + circuit)
  await go(p, 'format')
  for (let i = 0; i < steps; i++) await go(p, 'rules-format-prev')
  assert.equal(await p.textContent('[data-go=rules-format] strong'), formatName({ format }))
  await go(p, 'rules-save')
  await go(p, 'launch')
  return circuit
}

// Track actual HUD text in screen space. A score drawn twice on one
// driver's side must not count as a working split-screen objective.
async function observeObjective(p, title) {
  await p.evaluate(expected => {
    window.objectivePanes = new Set()
    const draw = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
      if (text === expected && game().world?.tick > 0) {
        const pos = this.getTransform().transformPoint({ x, y })
        const { width, height } = this.canvas
        if (pos.x > 0 && pos.x < width && pos.y > 0 && pos.y < height)
          objectivePanes.add(pos.x >= width / 2)
      }
      return draw.call(this, text, x, y, ...args)
    }
  }, title)
}

async function splitEcho({ page, go, wait }) {
  // Accelerate only the offline simulation clock; menus keep real time.
  const p = await page({ clock: 250 })
  try {
    await p.evaluate(() => devices.push(pad(0), pad(1)))
    await p.waitForFunction(() => game().controllers === 2)
    await go(p, 'multi')
    await go(p, 'split')
    await advanceToRaceSetup(p, go)
    const circuit = await selectRace(p, go, 'nested', 'echo')
    await wait(p, 'guide')
    assert.equal(await p.textContent('.race-line .course-hint'), courseHint(circuit))
    assert.ok((await p.textContent('#modal')).includes(formatTip({ format: 'echo' })))
    await observeObjective(p, tr(hudRecordLap))
    await go(p, 'race')
    await wait(p, 'race')
    await p.evaluate(() => { devices[1].buttons[7].value = 1 })
    await p.waitForFunction(() => game().world.players[1].v > 15 && objectivePanes.size === 2, null, { timeout: 25000 })
    const grid = await p.evaluate(() => {
      const { local, world } = game()
      devices[0].buttons[7].value = 1
      return [local, world.track.world, world.format, world.laps, world.players[0].v]
    })
    assert.deepEqual(grid, [[0, 1], 'nested', 'echo', 2, 0])
    await p.waitForFunction(() => game().world.players[0].v > 12)
  } finally {
    await p.close()
  }
}

async function teamScore(p, slot) {
  await p.waitForFunction(() => game().world.contest.score[0] > 0 && objectivePanes.size,
    null, { timeout: 45000 })
  const state = await p.evaluate(() => {
    const { local, world: { track, players, seed, format, contest } } = game()
    return {
      local, format, seed, world: track.world, score: contest.score.slice(0, 2),
      team: contest.team.slice(0, 2), humans: players.filter(p => !p.bot).map(p => p.id),
    }
  })
  assert.deepEqual(state.local, [slot])
  assert.deepEqual(state.humans, [0, 1])
  assert.deepEqual(state.team, [0, 0])
  assert.equal(state.score[0], state.score[1])
  assert.equal(state.world, 'tiny')
  assert.equal(state.format, 'leapfrog')
  return state.seed
}

async function onlineTeam({ page, go, wait }) {
  const [host, guest] = await Promise.all([page(), page({ mobile: true })])
  const clients = [host, guest]
  try {
    await Promise.all(clients.map(async p => {
      await observeObjective(p, tr(hudTeam, 1))
      await go(p, 'multi')
    }))
    await go(host, 'host')
    const circuit = await selectRace(host, go, 'tiny', 'leapfrog')
    await wait(host, 'room')
    await guest.fill('#code', await host.textContent('.code'))
    for (const action of ['join', 'launch']) await go(guest, action)
    await wait(guest, 'room')
    for (const p of clients) assert.equal(await p.textContent('.raceBanner .course-hint'), courseHint(circuit))
    assert.ok((await guest.textContent('#modal')).includes(formatTip({ format: 'leapfrog' })))
    // Steering assist keeps the auto-gas karts centered for the shared gate score.
    for (const p of clients) await p.evaluate(() => {
      game().settings.aids[0].steeringAssist = 2
    })
    await go(host, 'start')
    await Promise.all(clients.map(p => wait(p, 'race')))
    await host.keyboard.down('ArrowUp')
    const [a, b] = await Promise.all(clients.map(teamScore))
    assert.equal(a, b)
  } finally {
    await Promise.all(clients.map(p => p.close()))
  }
}

export async function expansionBrowser(api) {
  await Promise.all([splitEcho(api), onlineTeam(api)])
  console.log('Two-pad Echo objectives and shared online Leapfrog gate scores passed')
}
