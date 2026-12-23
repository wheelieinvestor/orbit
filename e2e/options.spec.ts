import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Data source' })).toHaveText('Demo')
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await expect(page.getByLabel('Expiration', { exact: true })).toHaveValue('2026-12-18')
})

test('a keyboard-built call spread keeps its entry and payoff anchored as time and IV change', async ({
  page,
}) => {
  const chain = page.getByRole('table', { name: 'Options chain' })
  const buy = chain.getByRole('button', { name: 'Buy 185 call at ask' })
  const sell = chain.getByRole('button', { name: 'Sell 187.5 call at bid' })
  await expect(buy).toHaveText('1.40')
  await expect(sell).toHaveText('0.54')
  await buy.click()
  await buy.press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  await expect(sell).toBeFocused()
  await page.keyboard.press('Enter')

  const risk = page.getByRole('region', { name: 'Simulated options risk' })
  await expect(risk).toContainText('NVDA · 2026-12-18 · 2 legs')
  // $0.86 debit on a $2.50 spread, with the demo's 100-share multiplier.
  const summary = risk.locator('dl').filter({ hasText: 'Breakeven at expiry' })
  await expect(summary.locator('dt')).toHaveText([
    'Net debit',
    'Max profit',
    'Max loss',
    'Breakeven at expiry',
  ])
  const totals = ['$86', '$164', '$86', '$185.86']
  await expect(summary.locator('dd')).toHaveText(totals)

  await risk.getByRole('button', { name: 'Expand risk profile' }).click()
  const graph = risk.getByRole('slider', { name: /Inspect underlying price/ })
  await graph.press('Home')
  await expect(graph).toHaveAttribute('aria-valuetext', /expiry P\/L -\$86,/)
  await graph.press('End')
  await expect(graph).toHaveAttribute('aria-valuetext', /expiry P\/L \$164,/)

  const slices = risk.getByRole('table', { name: 'Estimated position P/L by underlying price' })
  const spot = slices.getByRole('row', { name: /Spot/ }).getByRole('cell')
  await expect(spot.last()).toHaveText('-$86')
  const model = spot.nth(1)
  const before = await model.innerText()
  await risk.getByLabel('Implied volatility shift').press('PageUp')
  await expect(model).not.toHaveText(before)
  await expect(spot.last()).toHaveText('-$86')
  await risk.getByLabel('Time toward expiration').press('End')
  await expect(slices.getByRole('columnheader', { name: 'Model · Expiry' })).toBeVisible()
  await expect(spot).toHaveText(['184.72', '-$86', '-$86'])
  await expect(summary.locator('dd')).toHaveText(totals)
  await expect(risk.getByLabel('Entry price for 185 call')).toHaveValue('1.40')
  await expect(risk.getByLabel('Entry price for 187.5 call')).toHaveValue('0.54')
})

test('edited option drafts survive a reload and stay separate by expiration and ticker', async ({
  page,
}) => {
  const expiry = page.getByLabel('Expiration', { exact: true })
  const risk = page.getByRole('region', { name: 'Simulated options risk' })
  const watch = page.getByRole('complementary', { name: 'Watchlist' })
  const buy = page.getByRole('button', { name: 'Buy 185 call at ask' })
  const entry = risk.getByLabel('Entry price for 185 call')
  await buy.click()
  await entry.fill('1.25')
  await entry.press('Enter')
  await buy.click()
  await expect(risk.getByLabel('Quantity for 185 call')).toHaveValue('2')
  await expect(entry).toHaveValue('1.25')
  await expect(risk.locator('dd')).toHaveText(['$250', 'Unlimited', '$250', '$186.25'])

  await expiry.selectOption('2026-12-24')
  const put = page.getByRole('button', { name: 'Buy 185 put at ask' })
  // Dec 24 ends at 1 pm ET. At 39.07% IV the simulated put is 4.03 plus 0.02.
  await expect(put).toHaveText('4.05')
  await expect(risk).toHaveCount(0)
  await put.click()
  await expect(risk).toContainText('NVDA · 2026-12-24 · 1 leg')

  await watch.getByRole('button', { name: /^AAPL/ }).click()
  await expect(page.getByRole('button', { name: 'Buy 245 call at ask' })).toHaveText('2.66')
  await expect(risk).toHaveCount(0)
  await page.getByRole('button', { name: 'Straddle', exact: true }).click()
  await expect(risk).toContainText('AAPL · 2026-12-18 · 2 legs')
  await expect(risk.locator('dd')).toHaveText(['$417', 'Unlimited', '$417', '$240.83 · $249.17'])

  await watch.getByRole('button', { name: /^NVDA/ }).click()
  await expect(expiry).toHaveValue('2026-12-24')
  await expect(risk.getByLabel('Entry price for 185 put')).toHaveValue('4.05')
  await expect(entry).toHaveCount(0)
  await expiry.selectOption('2026-12-18')
  await expect(entry).toHaveValue('1.25')
  await page.reload()
  await expect(entry).toHaveValue('1.25')
  await expect(risk.getByLabel('Quantity for 185 call')).toHaveValue('2')
  await risk.getByRole('button', { name: 'Reprice' }).click()
  await expect(entry).toHaveValue('1.40')
  await expect(risk.locator('dd')).toHaveText(['$280', 'Unlimited', '$280', '$186.4'])
  await risk.getByRole('button', { name: 'Clear simulated legs' }).click()
  await risk.getByRole('button', { name: 'Clear legs' }).click()
  await expect(risk).toHaveCount(0)
  await expiry.selectOption('2026-12-24')
  await expect(risk.getByLabel('Entry price for 185 put')).toHaveValue('4.05')
})
