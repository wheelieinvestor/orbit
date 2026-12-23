import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Data source' })).toHaveText('Demo')
  await page.getByRole('button', { name: 'Workspaces', exact: true }).click()
  await page.getByRole('button', { name: 'Active Trader', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Price ladder', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('Active Trader shows only the two reported sizes and stages a buy without sending it', async ({
  page,
}) => {
  const ticket = page.getByRole('complementary', { name: 'Paper order ticket' })
  const ladder = ticket.getByRole('region', { name: 'NVDA price ladder' })
  await expect(ladder.getByText('Top of book')).toBeVisible()
  await expect(ladder.getByText('No Level II')).toBeVisible()
  await expect(ladder.getByRole('button', { name: 'Jump to last price 184.72' })).toContainText(
    '15:42:00 ET',
  )
  const bid = ladder.getByRole('button', { name: 'Stage paper buy NVDA at 184.71 · Bid size 1199' })
  const ask = ladder.getByRole('button', { name: 'Stage paper sell NVDA at 184.73 · Ask size 645' })
  await expect(bid).toHaveText('1199')
  await expect(ask).toHaveText('645')
  await expect(ladder.getByRole('button', { name: /Stage paper .* size / })).toHaveCount(2)

  await bid.click()
  await expect(ticket.getByRole('button', { name: 'Buy', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(ticket.getByLabel('Order type')).toHaveValue('limit')
  await expect(ticket.getByLabel('Limit price')).toHaveValue('184.71')
  await expect(ticket.getByText('0 sh', { exact: true })).toBeVisible()
  await expect(ticket.getByRole('button', { name: '0 working' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Explicit review is a separate action. Back must leave the simulated book untouched.
  await ticket.getByRole('button', { name: 'Review paper buy · NVDA' }).click()
  const review = page.getByRole('dialog', { name: 'Review paper order' })
  await expect(review).toContainText('NVDA · limit at $184.71')
  await expect(review.getByRole('button', { name: 'Confirm paper buy' })).toBeEnabled()
  await review.getByRole('button', { name: 'Back' }).click()
  await expect(review).toHaveCount(0)
  await expect(ticket.getByRole('button', { name: '0 working' })).toBeVisible()
  await expect(ticket.getByLabel('Limit price')).toHaveValue('184.71')
})

test('the ladder survives reload, jumps to off-screen prices and stages the exact keyboard selection', async ({
  page,
}) => {
  const ticket = page.getByRole('complementary', { name: 'Paper order ticket' })
  const ladder = ticket.getByRole('region', { name: 'NVDA price ladder' })
  await expect(ladder.getByRole('button', { name: 'Jump to bid 184.71' })).toBeEnabled()
  await page.reload()
  const step = ladder.getByLabel('Price spacing')
  await expect(step).toBeEnabled()
  await step.selectOption({ label: '$0.0001' })
  const ask = ladder.getByRole('button', { name: /Stage paper sell NVDA at 184\.73 ·/ })
  await expect(ask).not.toBeInViewport()
  await ladder.getByRole('button', { name: 'Jump to ask 184.73' }).click()
  await expect(ask).toBeInViewport()
  await ladder.getByRole('button', { name: 'Jump to bid 184.71' }).click()
  const bid = ladder.getByRole('button', { name: /Stage paper buy NVDA at 184\.71 ·/ })
  await expect(bid).toBeInViewport()
  await bid.press('ArrowRight')
  await page.keyboard.press('ArrowUp')
  const chosen = ladder.getByRole('button', { name: 'Stage paper sell NVDA at 184.7101', exact: true })
  await expect(chosen).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(ticket.getByRole('button', { name: 'Sell', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(ticket.getByLabel('Order type')).toHaveValue('limit')
  await expect(ticket.getByLabel('Limit price')).toHaveValue('184.7101')
  await expect(ticket.getByRole('button', { name: 'Review paper sell · NVDA' })).toBeDisabled()
  await expect(ticket.getByRole('button', { name: '0 working' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await ticket.getByRole('button', { name: 'Price ladder' }).click()
  await page
    .getByRole('complementary', { name: 'Watchlist' })
    .getByRole('button', { name: /^AAPL/ })
    .click()
  const next = ticket.getByRole('region', { name: 'AAPL price ladder' })
  await expect(next.getByRole('button', { name: 'Jump to bid 246.11' })).toBeEnabled()
  await expect(ladder).toHaveCount(0)
  await expect(ticket.getByRole('button', { name: /Stage paper .* NVDA/ })).toHaveCount(0)
})
