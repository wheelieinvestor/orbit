import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const sample = [
  'observation_date,AAA|Fixture A|%|Rates,BBB|Fixture B|Units|Costs,CCC',
  '2023-01-01,3,4,1',
  '2024-01-01,4,.,2',
  '2024-01-31,6,10,3',
  '2024-02-01,0,20,4',
  '2024-02-29,8,,5',
  '2024-04-01,12,40,6',
].join('\r\n')
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => btn(p, name).click()
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const lab = (p: Page) => p.getByRole('region', { name: 'Economic Data', exact: true })
const review = (p: Page) => p.getByRole('dialog', { name: 'Review local series' })
const plot = (p: Page) => p.getByRole('slider', { name: 'Inspect local observations' })
const table = (p: Page) => p.getByRole('table', { name: 'Local study values' }).locator('tbody tr')
const upload = (p: Page, csv: string | Buffer = sample) =>
  field(p, 'Import local CSV').setInputFiles({
    name: 'local.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  })
const snapshot = async (p: Page, name: string) => {
  if (process.env.LANE_DIR)
    await p.screenshot({ path: process.env.LANE_DIR + '/econ-' + name + '.jpg', quality: 75 })
}
async function open(p: Page) {
  await p.goto('/demo')
  await click(p, 'Analyze')
  await click(p, 'Economic Data')
  await expect(btn(p, 'Treasury yields')).toHaveAttribute('aria-pressed', 'true')
  await click(p, 'Local series')
  await expect(lab(p)).toContainText('Local CSV · Unverified')
  await expect(lab(p).getByRole('table')).toHaveCount(0)
  const unexpected: string[] = []
  p.on('request', (r) => {
    const url = new URL(r.url())
    if (
      r.method() !== 'GET' ||
      r.url().includes('LOCAL_SENTINEL') ||
      /\/api\/(economy|private|orders|trade)/.test(url.pathname)
    )
      unexpected.push(url.pathname)
  })
  p.on('websocket', () => unexpected.push('socket'))
  return unexpected
}
async function add(p: Page, csv = sample) {
  await upload(p, csv)
  await expect(review(p)).toBeVisible()
  await click(p, 'Add series')
  await expect(plot(p)).toBeVisible()
}

test('review, search, browse, compare and remove only imported series, with no request or account change', async ({
  page,
}) => {
  const unexpected = await open(page)
  const account = () => page.evaluate(() => localStorage.getItem('current.paper.v1.demo'))
  const before = await account()
  await upload(page)
  await expect(field(page, 'Include AAA')).toBeFocused()
  await expect(review(page)).toContainText('4 reported · 2 missing')
  await field(page, 'Name for CCC').fill('LOCAL_SENTINEL')
  await field(page, 'Category for CCC').fill('Test class')
  await field(page, 'Unit for CCC').fill('%')
  await click(page, 'Add series')
  await expect(plot(page)).toHaveAttribute('aria-valuemax', '6')
  await expect(lab(page)).toContainText('Separate scales')
  await snapshot(page, 'desktop')
  await click(page, 'Browse library (3)')
  await field(page, 'Search local series').fill('sentinel')
  await expect(lab(page)).toContainText('1 of 3 series')
  await field(page, 'Series category').selectOption('Rates')
  await expect(lab(page)).toContainText('No matching local series')
  await field(page, 'Series category').selectOption('Test class')
  await click(page, 'Compare CCC')
  await expect(field(page, 'Compare local series')).toHaveValue('CCC')
  await expect(lab(page)).toContainText('Shared scale')
  await click(page, 'Swap A and B')
  await expect(field(page, 'Primary local series')).toHaveValue('CCC')
  await click(page, 'Remove CCC')
  await click(page, 'Keep')
  await expect(field(page, 'Primary local series')).toHaveValue('CCC')
  await click(page, 'Remove CCC')
  await click(page, 'Remove')
  await expect(field(page, 'Primary local series')).toHaveValue('AAA')
  await expect(field(page, 'Compare local series')).toHaveValue('')
  await click(page, 'Treasury yields')
  await expect(btn(page, 'Yield curve')).toBeVisible()
  await click(page, 'Local series')
  await expect(btn(page, 'Browse library (2)')).toBeVisible()
  await click(page, 'Clear library')
  await click(page, 'Remove')
  await expect(plot(page)).toHaveCount(0)
  expect(await account()).toBe(before)
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('LOCAL_SENTINEL')),
  ).toBe(false)
  expect(unexpected).toEqual([])
})

test('dates, transformations, hover, keyboard inspection and CSV use the same filtered periods', async ({
  page,
}) => {
  const unexpected = await open(page)
  await add(page)
  await field(page, 'Aggregation').selectOption('Monthly')
  await expect(table(page)).toHaveCount(4)
  await plot(page).press('Home')
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /2023-01 · AAA 3 %/)
  await plot(page).press('ArrowRight')
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /2024-01 · AAA 5 %/)
  await field(page, 'Method').selectOption('End of period')
  await plot(page).press('ArrowRight')
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /2024-02 · AAA 8 % · BBB —/)
  await plot(page).hover({ position: { x: 82, y: 105 } })
  await expect(plot(page)).toHaveAttribute('aria-valuenow', '1')
  await plot(page).click({ position: { x: 82, y: 105 } })
  await expect(btn(page, '2023-01')).toHaveAttribute('aria-pressed', 'true')
  await plot(page).press('End')
  await expect(btn(page, '2024-04')).toHaveAttribute('aria-pressed', 'true')
  await field(page, 'Alignment').selectOption('Both reported')
  await expect(table(page)).toHaveCount(3)
  await field(page, 'Transform').selectOption('Percent from year ago')
  await expect(table(page)).toHaveCount(1)
  await expect(table(page).first().locator('td').nth(1)).toHaveText('100')
  await expect(table(page).first().locator('td').nth(2)).toHaveText('150')
  await click(page, 'Custom')
  await field(page, 'Study from').fill('2024-01-01')
  await field(page, 'Study through').fill('2024-01-31')
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, 'Export study CSV')])
  const csv = await readFile(await download.path(), 'utf8')
  expect(download.suggestedFilename()).toBe('orbit-local-series-2024-01-01-2024-01-31.csv')
  expect(csv.trimEnd().split('\r\n')).toHaveLength(2)
  expect(csv).toContain('2024-01,AAA,%,100,2024-01-31,2,0,BBB,%,150,2024-01-31,1,1')
  expect(csv).not.toContain('2023-01')
  await field(page, 'Study through').fill('2023-12-31')
  await expect(lab(page).getByRole('alert')).toContainText('From on or before Through')
  await expect(btn(page, 'Export study CSV')).toHaveCount(0)
  await click(page, 'Reset format')
  await field(page, 'Transform').selectOption('Index to 100')
  await expect(lab(page)).toContainText('Base 100 at 2023-01-01')
  await lab(page).getByText('Chart settings', { exact: true }).click()
  await field(page, 'Style').selectOption('Dots')
  await field(page, 'Colors').selectOption('White and blue')
  await field(page, 'Grid').uncheck()
  await expect(plot(page).locator('.ed-grid')).toHaveCount(0)
  await field(page, 'Cursor').uncheck()
  await expect(plot(page).locator('.ed-guide')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('a rejected file, canceled or duplicate import and leaving Analyze preserve the stated boundaries', async ({
  page,
}) => {
  const unexpected = await open(page)
  await upload(page)
  await field(page, 'Include BBB').uncheck()
  await field(page, 'Include CCC').uncheck()
  await click(page, 'Add series')
  await expect(btn(page, 'Browse library (1)')).toBeVisible()
  for (const csv of ['date,AAA\n2024-04-01,=2+2', Buffer.from([255, 255])]) {
    await upload(page, csv)
    await expect(lab(page).getByRole('alert')).toBeVisible()
    await expect(table(page)).toHaveCount(6)
  }
  const newer = 'date,AAA\n2025-01-01,7'
  await upload(page, newer)
  await expect(btn(page, 'Add series')).toBeDisabled()
  await click(page, 'Cancel')
  await expect(table(page)).toHaveCount(6)
  await upload(page, newer)
  await review(page)
    .getByLabel(/Replace the entire/)
    .check()
  await click(page, 'Add series')
  await expect(table(page)).toHaveCount(1)
  await expect(table(page).first()).toContainText('2025-01-01')
  await field(page, 'Transform').selectOption('Change')
  await expect(btn(page, 'Export study CSV')).toBeDisabled()
  await expect(lab(page)).toContainText('No calculated values')
  await click(page, 'Fundamentals')
  // Analyze loads the destination asynchronously. A second navigation before
  // it commits can leave the current workspace mounted.
  await expect(lab(page)).toHaveCount(0)
  await expect(page.locator('.view-body')).toContainText('NVIDIA Corporation')
  await click(page, 'Economic Data')
  await click(page, 'Local series')
  await expect(plot(page)).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('phones fit the import review, filters, chart and study controls and can page by date', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page)
  await upload(
    page,
    [
      'date,SHORT,SECOND',
      ...Array.from(
        { length: 28 },
        (_, i) => '2024-02-' + String(i + 1).padStart(2, '0') + ',' + i + ',' + (i + 20),
      ),
    ].join('\n'),
  )
  const fits = async (selector: string) =>
    expect(
      await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      selector,
    ).toBe(true)
  await expect(review(page)).toBeVisible()
  await fits('dialog.modal')
  await snapshot(page, 'review')
  await click(page, 'Add series')
  await expect(plot(page)).toBeVisible()
  await click(page, 'Older')
  await expect(table(page)).toHaveCount(8)
  await click(page, 'Newer')
  await expect(table(page)).toHaveCount(20)
  await click(page, 'Custom')
  await field(page, 'Transform').selectOption('Percent change')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await plot(page).scrollIntoViewIfNeeded()
    for (const selector of ['.ed-root', '.el-library', '.el-format', '.el-select', '.el-plot'])
      await fits(selector)
    await snapshot(page, 'phone-' + width)
    await plot(page).press('End')
    await expect(plot(page)).toHaveAttribute('aria-valuenow', '28')
  }
})
