import { test, expect, type Page } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const combo = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true })
test.beforeEach(async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'Options').click()
  await expect(combo(page, 'Expiration')).toHaveValue('2026-12-18')
})

test('column sets retain exact order, mirror puts and keep executable quotes at the strike', async ({
  page,
}) => {
  await button(page, 'Customize option columns').click()
  await combo(page, 'Custom layout').selectOption('Custom 2')
  await button(page, 'Move B/E up').click()
  await page.getByRole('checkbox', { name: 'Ask minus bid' }).check()
  await button(page, 'Apply columns').click()
  await expect(combo(page, 'Option columns')).toHaveValue('Custom 2')
  const chain = page.getByRole('table', { name: 'Options chain' })
  await expect(chain.locator('thead tr').last().getByRole('columnheader')).toHaveText([
    'Intrinsic',
    'B/E',
    'Extrinsic',
    'Width',
    'Bid',
    'Ask',
    'Ask',
    'Bid',
    'Width',
    'Extrinsic',
    'B/E',
    'Intrinsic',
  ])
  await expect(chain.locator('tr[data-strike="185"] td')).toHaveText([
    '0.00',
    '186.40',
    '1.390',
    '0.02',
    '1.38',
    '1.40',
    '1.66',
    '1.64',
    '0.02',
    '1.370',
    '183.34',
    '0.28',
  ])
  await page.reload()
  await expect(combo(page, 'Option columns')).toHaveValue('Custom 2')
  await button(page, 'Customize option columns').click()
  await button(page, 'Remove B/E').click()
  await page.keyboard.press('Escape')
  await expect(chain.getByRole('columnheader', { name: 'B/E', exact: true })).toHaveCount(2)
  await combo(page, 'Option columns').selectOption('Liquidity')
  await expect(chain.getByRole('columnheader', { name: 'Width %', exact: true })).toHaveCount(2)
})

test('custom strike windows, empty matches and date filters use only the selected expiration', async ({
  page,
}) => {
  const count = combo(page, 'Strikes shown')
  await count.selectOption({ label: '4 strikes' })
  await expect(page.locator('.op-chain-table tbody tr')).toHaveCount(4)
  await count.selectOption('±1σ')
  await expect(page.locator('.op-chain-table tbody th')).toHaveText(['182.5', '185', '187.5'])
  await count.selectOption('custom')
  await combo(page, 'Display strikes by').selectOption('percent')
  const size = page.getByLabel('Strike range value')
  await size.fill('0')
  await expect(button(page, 'Apply range')).toBeDisabled()
  await size.fill('0.01')
  await button(page, 'Apply range').click()
  await expect(page.locator('.op-empty')).toContainText('No listed strikes')
  await button(page, 'Show all strikes').click()
  await expect(page.locator('.op-chain-table tbody tr')).toHaveCount(61)
  await button(page, 'Find expiration').click()
  await combo(page, 'Days to expiration').selectOption('7')
  await expect(page.locator('.oc-dates button')).toHaveCount(2)
  await combo(page, 'Expiration month').selectOption('2027-01')
  await expect(page.getByRole('dialog')).toContainText('No open expirations')
  await combo(page, 'Expiration month').selectOption('2026-12')
  await button(page, 'Dec 24, 2026 7 DTE').click()
  await expect(combo(page, 'Expiration')).toHaveValue('2026-12-24')
  await expect(button(page, 'Buy 185 put at ask')).toHaveText('4.05')
})

test('strategy review keeps an existing draft until confirmed, then transfers exact legs to Spread lab', async ({
  page,
}) => {
  await button(page, 'Buy 185 put at ask').click()
  const plan = combo(page, 'Chain strategy')
  await plan.selectOption('Call vertical')
  const review = button(page, 'Review Call vertical at 185')
  await expect(review).toHaveText('$86 DR')
  await button(page, 'Reverse strategy').click()
  await expect(review).toHaveText('$82 CR')
  await button(page, 'Reverse strategy').click()
  await combo(page, 'Listed strike spacing').selectOption('2')
  await review.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('NVDA261218C00190000')
  await expect(dialog).toContainText('replace the current simulated legs')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Entry price for 185 put')).toHaveValue('1.66')
  await combo(page, 'Listed strike spacing').selectOption('1')
  await review.click()
  await expect(dialog).toContainText('NVDA261218C00185000')
  await expect(dialog).toContainText('NVDA261218C00187500')
  await button(page, 'Replace simulation').click()
  await expect(page.getByLabel('Entry price for 185 put')).toHaveCount(0)
  await expect(page.getByLabel('Entry price for 185 call')).toHaveValue('1.40')
  await expect(page.getByLabel('Entry price for 187.5 call')).toHaveValue('0.54')
  await expect(plan).toHaveValue('Single')
  await button(page, 'Compare option expirations').click()
  await expect(dialog.locator('.term-leg')).toHaveCount(2)
  await expect(dialog).toContainText('Single expiry')
})

test('phone fits custom quotes and a four-leg review, then returns to the chain in landscape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await combo(page, 'Option columns').selectOption('Custom 1')
  await expect(button(page, 'Buy 185 put at ask')).toBeInViewport({ ratio: 1 })
  await expect(button(page, 'Sell 185 call at bid')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.op-groups span').first()).toBeInViewport({ ratio: 1 })
  await expect(button(page, 'Find expiration').locator('svg')).toBeVisible()
  await combo(page, 'Chain strategy').selectOption('Iron butterfly')
  await button(page, 'Review Iron butterfly at 185').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.oc-leg')).toHaveCount(4)
  await expect(dialog).toContainText('$179 CR')
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  await button(page, 'Use in risk profile').click()
  await expect(button(page, 'Chain')).toBeVisible()
  await page.setViewportSize({ width: 568, height: 320 })
  await button(page, 'Chain').click()
  await expect(button(page, 'Risk (4)')).toBeInViewport()
  await expect(button(page, 'Sell 185 call at bid')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.locator('.op-toolbar').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(
    2,
  )
})

test('strike inspection allows precise staging from a narrow Greeks layout and retains keyboard movement', async ({
  page,
}) => {
  const call = button(page, 'Buy 185 call at ask')
  const put = button(page, 'Buy 185 put at ask')
  await call.press('ArrowRight')
  await expect(put).toBeFocused()
  await page.setViewportSize({ width: 320, height: 568 })
  await combo(page, 'Option columns').selectOption('Greeks')
  await expect(put).toHaveCount(0)
  await button(page, 'Inspect strike 185').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('NVDA261218C00185000')
  await expect(dialog).toContainText('NVDA261218P00185000')
  await expect(dialog.getByRole('table', { name: 'Strike comparison' }).locator('tbody tr')).toHaveCount(
    16,
  )
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  await button(page, 'Simulate buy put at ask').click()
  await combo(page, 'Option columns').selectOption('Quotes')
  await expect(put).toHaveAttribute('aria-pressed', 'true')
  await expect(call).toHaveAttribute('aria-pressed', 'false')
  await button(page, 'Risk (1)').click()
  await expect(page.getByLabel('Entry price for 185 put')).toHaveValue('1.66')
})
test('quoted-only filtering removes unmatched wings without shifting a selected anchor', async ({
  page,
}) => {
  await combo(page, 'Chain strategy').selectOption('Iron butterfly')
  const rows = page.locator('.oc-spreads tbody tr')
  await expect(rows).toHaveCount(30)
  await page.getByRole('checkbox', { name: /Quoted only/ }).check()
  await expect(rows).toHaveCount(5)
  await expect(button(page, 'Review Iron butterfly at 185')).toHaveText('$179 CR')
  await combo(page, 'Listed strike spacing').selectOption('10')
  await expect(page.locator('.oc-spreads')).toContainText('No complete quotes')
  await expect(page.locator('.oc-cost')).toHaveCount(0)
})
