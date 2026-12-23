import { expect, test } from '@playwright/test'
test('linked chart follows a symbol group, supports pinning and closes with its parent', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Chart layout' }).click()
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await child
  view.on('pageerror', (e) => errors.push(e.message))
  await expect(view).toHaveTitle(/NVDA/)
  await expect(view.locator('canvas').first()).toBeVisible()
  expect(await view.evaluate(() => window.opener === null)).toBe(true)
  await view.getByRole('button', { name: 'Studies', exact: true }).click()
  await expect(view.getByRole('dialog', { name: 'Studies' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await view.keyboard.press('Escape')
  await view.getByLabel('Bar replay', { exact: true }).click()
  await view.getByLabel('Jump or loop', { exact: true }).click()
  await expect(view.getByRole('dialog', { name: 'Jump or loop' })).toBeVisible()
  await view.getByLabel('Close dialog').click()
  await view.getByLabel('Bar replay', { exact: true }).click()
  await view.getByRole('button', { name: 'Pin NVDA' }).click()
  await page.locator('.ticker-row[data-symbol="AAPL"]').click()
  await expect(page.getByLabel('Find a symbol', { exact: true })).toContainText('AAPL')
  await expect(view).toHaveTitle(/NVDA/)
  await view.getByRole('button', { name: 'Unpin NVDA' }).click()
  await expect(view).toHaveTitle(/AAPL/)
  await view.getByLabel('Follow symbol group').selectOption('1')
  await expect(view).toHaveTitle(/SPY/)
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await expect(view.locator('.chart-window')).toBeVisible()
  await page.reload()
  await expect.poll(() => view.isClosed()).toBe(true)
  expect(errors).toEqual([])
})

test('portable workspace requires confirmation, rejects unexpected fields and preserves the source', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Workspace settings', { exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByText('Export JSON', { exact: true }).click()
  const stream = await (await download).createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk)
  const parsed = JSON.parse(Buffer.concat(chunks).toString())
  const load = (obj: unknown) =>
    page.getByLabel('Workspace JSON file').setInputFiles({
      name: 'desktop.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(obj)),
    })
  await load({ ...parsed, source: 'aries' })
  await expect(page.locator('.wf-error')).toBeVisible()
  parsed.workspace.layout = 'Four charts'
  await load(parsed)
  await expect(page.getByText('Review before replacing')).toBeVisible()
  await expect(page.locator('.ct-chart')).toHaveCount(1)
  await page.getByText('Apply workspace', { exact: true }).click()
  await page.getByLabel('Close dialog').click()
  await expect(page.locator('.ct-chart')).toHaveCount(4)
  await expect(page.locator('.terminal')).toHaveAttribute('data-source', 'demo')
})
