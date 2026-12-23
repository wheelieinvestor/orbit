import { expect, test, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const picker = (p: Page) => p.getByRole('dialog', { name: 'Strategy presets' })
const field = (p: Page, name: string) => picker(p).getByLabel(name, { exact: true })
const menu = (p: Page, name: string) => picker(p).getByRole('combobox', { name, exact: true })
const search = (p: Page) => field(p, 'Search strategy presets')
const draft = (p: Page) => p.getByLabel('Strategy script', { exact: true })
const preview = (p: Page) => field(p, 'Generated script')
async function open(p: Page, phone = false) {
  if (phone) await p.setViewportSize({ width: 320, height: 630 })
  await p.goto('/demo')
  await button(p, 'Tools').click()
  await expect(p.locator('.sl-metrics')).toBeVisible()
  if (phone) await button(p, 'Edit script').click()
  await expect(draft(p)).toBeVisible()
}
async function snap(p: Page, name: string) {
  if (process.env.LANE_DIR)
    await p.screenshot({ path: process.env.LANE_DIR + '/presets-' + name + '.jpg', quality: 74 })
}

test('lazy picker validates parameters, exposes editable code and keeps the prior simulation and undo selection', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (/StrategyPresets[-.].*js/.test(r.url())) requests.push(r.url())
  })
  await open(page)
  const original = 'plot sample = close;'
  await draft(page).fill(original)
  await draft(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 11))
  const applied = await page.locator('.sl-metrics').innerText()
  expect(requests).toHaveLength(0)
  await button(page, 'Strategy presets').click()
  await expect(search(page)).toBeFocused()
  expect(requests.length).toBeGreaterThan(0)
  await expect(picker(page).getByRole('heading', { name: 'RSIStrat' })).toBeVisible()
  await snap(page, 'desktop')
  await search(page).fill('MAcD')
  await search(page).press('ArrowDown')
  await expect(button(page, 'MACDStrat')).toBeFocused()
  await field(page, 'Fast length').fill('50')
  await expect(picker(page).getByRole('alert')).toContainText('Fast length')
  await expect(button(page, 'Load draft')).toBeDisabled()
  await field(page, 'Fast length').fill('9')
  await menu(page, 'Method').selectOption({ label: 'SIMPLE' })
  await expect(preview(page)).toContainText('input fastLength = 9;')
  await expect(preview(page)).toContainText('AverageType.SIMPLE')
  await button(page, 'Load draft').click()
  await expect(draft(page)).toBeFocused()
  await expect(draft(page)).toHaveValue(/MACDStrat/)
  await expect(page.locator('.sl-note')).toContainText('Run test to apply edits')
  expect(await page.locator('.sl-metrics').innerText()).toBe(applied)
  await button(page, 'Undo').click()
  await expect(draft(page)).toHaveValue(original)
  expect(
    await draft(page).evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('sample')
  await button(page, 'Strategy presets').click()
  await search(page).fill('Donchian')
  await menu(page, 'Test side').selectOption('Short')
  await expect(preview(page)).toContainText('SELL_TO_OPEN')
  await button(page, 'Load draft').click()
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-blotter')).toContainText('Short')
  await expect(page.locator('.sl-chart .sl-legend')).toContainText('ceiling')
  await expect(page.locator('.sl-problem')).toHaveCount(0)
})

test('entry and exit components require an explicit match, while stop observations stay separate', async ({
  page,
}) => {
  await open(page)
  await page.getByLabel('Strategy interval', { exact: true }).selectOption('5m')
  await button(page, 'Strategy presets').click()
  await search(page).fill('Four Day Breakout')
  await expect(picker(page)).toContainText('The current 5m interval leaves this signal blank')
  await search(page).fill('')
  await field(page, 'Preset type').selectOption('Exit')
  await expect(picker(page).getByRole('heading', { name: 'KeyRevLX' })).toBeVisible()
  await expect(preview(page)).not.toContainText('AddOrder(')
  await expect(picker(page)).toContainText('Choose a matching entry')
  await menu(page, 'Matching entry').selectOption('KeyRevLE')
  await field(page, 'Prior lows').fill('4')
  await expect(preview(page)).toContainText('BUY_TO_OPEN')
  await expect(preview(page)).toContainText('SELL_TO_CLOSE')
  await menu(page, 'Matching entry').selectOption('GapUpLE')
  await expect(preview(page)).not.toContainText('priorLows')
  await field(page, 'Preset type').selectOption('Touch study')
  await search(page).fill('momentum le')
  await expect(preview(page)).toContainText('plot touched')
  await expect(preview(page)).not.toContainText('AddOrder(')
  await expect(picker(page)).toContainText('No intrabar fills')
  await search(page).fill('impossible unknown')
  await expect(picker(page)).toContainText('No matching presets')
  await button(page, 'Clear filters').click()
  await field(page, 'Preset category').selectOption('Patterns')
  await search(page).fill('gap down')
  await expect(preview(page)).toContainText('high < low[1]')
  await button(page, 'Load draft').click()
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-scroll')).toContainText('Study only')
  await expect(page.locator('.sl-blotter')).not.toContainText('Short')
})

test('phone preset selection, editing, explicit pairing and short simulation fit portrait and landscape', async ({
  page,
}) => {
  await open(page, true)
  await button(page, 'Strategy presets').click()
  await search(page).fill('three bar inside')
  await button(page, 'ThreeBarInsideBarSE').click()
  await expect(picker(page)).toContainText('Choose a matching exit')
  await menu(page, 'Matching exit').selectOption('Donchian · short exit')
  await field(page, 'Exit bars').fill('4')
  await expect(preview(page)).toContainText('Highest(high, exitBars)[1]')
  await snap(page, 'phone')
  for (const size of [
    { width: 320, height: 630 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size)
    expect(await picker(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
  }
  await page.setViewportSize({ width: 320, height: 630 })
  await button(page, 'Load draft').click()
  await expect(draft(page)).toHaveValue(/exitBars = 4/)
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-blotter')).toContainText('Short')
  await button(page, 'Edit script').click()
  await button(page, 'Strategy presets').click()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Strategy presets')).toBeFocused()
})

test('declarations display preview states at the replay cursor without arming an alert', async ({
  page,
}) => {
  await open(page)
  await draft(page).fill(
    'plot x=close; Alert(BarNumber()>1,"Sample advanced"); Alert(close[1]>0,"Has prior close");',
  )
  await button(page, 'Run test').click()
  const preview = page.locator('.sl-alert-preview')
  await expect(preview).toContainText('Preview only')
  await preview.locator('summary').click()
  await expect(preview.locator('div').first()).toContainText('Sample advancedTrue')
  await expect(preview.locator('div').last()).toContainText('Has prior closeTrue')
  await button(page, 'Replay').click()
  await page.getByLabel('Replay bar', { exact: true }).press('Home')
  await expect(preview.locator('div').first()).toContainText('Sample advancedFalse')
  await expect(preview.locator('div').last()).toContainText('Has prior closeWarm-up')
})
