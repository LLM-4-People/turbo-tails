import assert from 'node:assert/strict'

// Delay a real atlas rather than timing a synthetic progress animation.
// A cancelled request can still populate the cache, but never start a race.
export async function loadingBrowser({ page, go, wait }) {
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
  console.log('Cold setup, cancelled launch, instant cache hit and online asset retry passed')
}
