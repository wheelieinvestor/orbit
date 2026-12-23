import { expect, test, type Page } from '@playwright/test'
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const arrange = async (page: Page) => {
  await click(page, 'Workspaces')
  await click(page, 'Arrange panels…')
  await expect(page.getByRole('dialog', { name: 'Arrange panels' })).toBeVisible()
}
test('Docked panels swap, resize by keyboard, adapt to a narrower screen and restore', async ({
  page,
}) => {
  await page.goto('/demo')
  const watch = page.getByRole('separator', { name: 'Watchlist width' })
  const ticket = page.getByRole('separator', { name: 'Order entry width' })
  await expect(ticket).toHaveAttribute('aria-valuenow', '280')
  await ticket.press('ArrowLeft')
  await expect(ticket).toHaveAttribute('aria-valuenow', '290')
  await arrange(page)
  await click(page, 'Swap sides')
  await page
    .getByRole('group', { name: 'Benchmark strip' })
    .getByRole('button', { name: 'Hide', exact: true })
    .click()
  await click(page, 'Roomy')
  await click(page, 'Apply layout')
  await expect(page.locator('.terminal')).toHaveAttribute('data-watch-side', 'right')
  await expect(page.locator('.terminal')).toHaveAttribute('data-density', 'relaxed')
  await expect(page.locator('.ribbon')).toHaveCount(0)
  await ticket.press('ArrowRight')
  await expect(ticket).toHaveAttribute('aria-valuenow', '300')
  await watch.press('ArrowLeft')
  await expect(watch).toHaveAttribute('aria-valuenow', '278')
  const box = await ticket.boundingBox()
  expect(box!.x).toBeLessThan(320)
  const left = box!.x + box!.width / 2
  await page.mouse.move(left, box!.y + 42)
  await page.mouse.down()
  await page.mouse.move(left + 36, box!.y + 42, { steps: 4 })
  await page.mouse.up()
  expect(Number(await ticket.getAttribute('aria-valuenow'))).toBeGreaterThan(330)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(ticket).toHaveCount(0)
  await expect(watch).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(watch).toHaveAttribute('aria-valuenow', '278')
  await page.reload()
  await expect(watch).toHaveAttribute('aria-valuenow', '278')
  await ticket.press('Enter')
  await expect(ticket).toHaveAttribute('aria-valuenow', '280')
  await click(page, 'Workspaces')
  await click(page, 'Hide side panels')
  await expect(ticket).toHaveCount(0)
  await expect(watch).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(watch).toBeVisible()
  await expect(ticket).toBeVisible()
})
test('Mobile can arrange a desktop, cancel, and restore its default without overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  await arrange(page)
  const modal = page.getByRole('dialog')
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await click(page, 'Swap sides')
  await click(page, 'Cancel')
  await expect(page.locator('.terminal')).toHaveAttribute('data-watch-side', 'left')
  await arrange(page)
  await click(page, 'Drawer')
  await click(page, 'Swap sides')
  await click(page, 'Apply layout')
  await page.setViewportSize({ width: 1450, height: 900 })
  await expect(page.locator('.terminal')).toHaveAttribute('data-watch-side', 'right')
  await expect(page.getByRole('separator', { name: 'Order entry width' })).toHaveCount(0)
  await click(page, 'Show order entry')
  await expect(page.locator('.ticket-wrap.floating')).toBeVisible()
  await click(page, 'Hide order entry')
  await arrange(page)
  await click(page, 'Defaults')
  await click(page, 'Apply layout')
  await expect(page.locator('.terminal')).toHaveAttribute('data-watch-side', 'left')
  await expect(page.getByRole('separator', { name: 'Order entry width' })).toBeVisible()
})

test('A low laptop window fits three charts and respects the manually selected arrangement', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 })
  await page.goto('/demo')
  const grid = page.locator('.cs-grid')
  await expect(grid).toHaveAttribute('data-arrangement', 'left')
  expect(await grid.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(grid).toHaveAttribute('data-arrangement', 'rows')
  await click(page, 'Chart layout')
  await click(page, 'Chart setup…')
  await click(page, 'Rows')
  await click(page, 'Apply setup')
  await page.setViewportSize({ width: 1280, height: 640 })
  await expect(grid).toHaveAttribute('data-arrangement', 'rows')
  await page.setViewportSize({ width: 820, height: 1068 })
  await expect(page.getByRole('button', { name: 'Show order entry' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show watchlist' })).toBeVisible()
})

test('Phone keeps eight readable tabs in reach without touching adjacent labels', async ({ page }) => {
  await page.goto('/demo')
  const nav = page.getByRole('navigation', { name: 'Workstation' })
  for (const width of [320, 360, 390, 428, 480, 520]) {
    await page.setViewportSize({ width, height: 812 })
    await expect(nav).toHaveClass('phone-nav')
    await page.evaluate(() => document.fonts.ready)
    const buttons = nav.getByRole('button')
    await expect(buttons).toHaveCount(8)
    expect(
      await buttons.evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.scrollWidth > n.clientWidth + 1 ||
              parseFloat(getComputedStyle(n).fontSize) < 9.5 ||
              n.clientWidth < 31 ||
              n.clientHeight < 44,
          )
          .map((n) => n.getAttribute('aria-label')),
      ),
      'tab widths at ' + width,
    ).toEqual([])
    await nav.getByRole('button', { name: 'MarketWatch' }).click()
    await expect(page.getByRole('group', { name: 'MarketWatch sections' })).toBeVisible()
  }
})
