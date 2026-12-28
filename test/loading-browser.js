import assert from 'node:assert/strict'

// Delay a real atlas rather than timing a synthetic progress animation.
// A cancelled request can still populate the cache, but never start a race.
async function cancelledLaunch({ page, go }) {
  const p = await page(false, true)
  const first = Promise.withResolvers()
  try {
    await p.route('**/art/props.avif', async (route) => {
      await first.promise
      await route.continue()
    })
    await go(p, 'quick')
    const gauge = p.locator('.priming [role="progressbar"]')
    await gauge.waitFor()
    const n = Number(await gauge.getAttribute('aria-valuenow'))
    assert.ok(n >= 0 && n < 100)
    await go(p, 'cycle-car-next')
    await go(p, 'launch')
    await go(p, 'race')
    const departure = p.locator('.departure')
    await departure.waitFor()
    // The selected kart and its pilot must take the stage even while
    // the circuit artwork is still waiting for the network.
    const preview = departure.locator('.lineup > canvas.assembled[data-driver][data-lineup="1"]')
    await preview.waitFor()
    assert.ok(await preview.evaluate(c => c.width > 1 && c.height > 1))
    await p.keyboard.press('Escape')
    assert.equal(await p.evaluate(() => document.activeElement.dataset.go), 'race')
    await p.keyboard.press('Enter')
    await departure.locator('button').click()
    first.resolve()
    await p.evaluate(() => game().graphics.loadScene(0))
    assert.deepEqual(await p.evaluate(() => [game().screen, !!game().world]), ['guide', false])
    // The ready path must launch in the same task, with no transition timer.
    assert.equal(
      await p.evaluate(() => {
        document.querySelector('[data-go="race"]').click()
        return game().screen
      }),
      'race'
    )
  } finally {
    first.resolve()
    await p.close()
  }
}

// A failed shared atlas must offer a retry before opening the room.
async function sharedAtlasRetry({ page, go, wait }) {
  const host = await page(false, true)
  const second = Promise.withResolvers()
  try {
    await host.route(
      '**/art/wilds.avif',
      async (route) => {
        await second.promise
        await route.fulfill({ status: 200, contentType: 'image/avif', body: 'incomplete' })
      },
      { times: 1 }
    )
    await go(host, 'multi')
    await go(host, 'host')
    await go(host, 'launch')
    await host.locator('.departure').waitFor()
    assert.equal(await host.evaluate(() => !!game().room), false)
    second.resolve()
    await host.locator('#notice').filter({ hasText: 'Réessaie' }).waitFor()
    await wait(host, 'setup')
    await go(host, 'launch')
    await wait(host, 'room')
  } finally {
    second.resolve()
    await host.close()
  }
}

// Online asset retries recover after two aborts without losing the selection.
async function onlineAtlasRetry({ page, go, wait }) {
  const retry = await page(false, true)
  try {
    let attempts = 0
    const path = '**/art/surfaces.avif'
    await retry.route(path, route => ++attempts < 3 ? route.abort() : route.continue())
    await retry.reload()
    await retry.waitForFunction(() => window.game?.().screen === 'home')
    await go(retry, 'quick')
    await retry.locator('#notice').filter({ hasText: 'Réessaie' }).waitFor()
    await go(retry, 'cycle-car-next')
    await go(retry, 'launch')
    await go(retry, 'race')
    await retry.waitForFunction(() => game().graphics.sceneProgress(0).stage === 'failed' &&
      document.activeElement?.dataset.go === 'race')
    assert.equal(attempts, 2)
    await go(retry, 'race')
    await wait(retry, 'race')
    assert.equal(attempts, 3)
    assert.equal(await retry.evaluate(() => game().world.players[0].car), 1)
  } finally {
    await retry.close()
  }
}

export async function loadingBrowser(context) {
  await Promise.all([
    cancelledLaunch(context),
    sharedAtlasRetry(context),
    onlineAtlasRetry(context),
  ])
  console.log('Cold setup, cancelled launch, instant cache hit, shared and online asset retries passed')
}
