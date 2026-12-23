import { describe, expect, it } from 'vitest'
import type { CompanyResponse, Income } from '../shared/company.ts'
import type { DigestFeed, MarketEvent, MarketSchedule } from '../shared/research.ts'
import {
  digestRows,
  move,
  visibleDays,
  symbolPage,
  sampleSchedule,
  validDigest,
  validSchedule,
} from '../src/research/model.ts'
import { eventFile, reminderChoices } from '../src/research/calendarFile.ts'
import { basis, initialDrivers, forecast, splitSegment, combineLast } from '../src/research/valuation.ts'

const day = '2026-12-17'
const stamp = Date.parse(day + 'T16:00Z')
const news: DigestFeed = {
  source: 'aries',
  symbols: ['AAPL', 'MSFT'],
  updated: stamp,
  omitted: 0,
  stories: [
    {
      symbols: ['AAPL'],
      publisher: 'Agency',
      authors: 'Jane',
      title: 'First',
      date: day + 'T14:00:00.000Z',
    },
    { symbols: ['AAPL', 'MSFT'], publisher: 'Wire', title: 'Joint', date: day + 'T11:00:00.000Z' },
  ],
}
const release: MarketEvent = {
  day,
  category: 'Earnings',
  symbol: 'AAPL',
  publisher: 'Wire',
  title: 'Reported',
}
const calendar: MarketSchedule = {
  source: 'aries',
  month: '2026-12',
  symbols: news.symbols,
  updated: stamp,
  omitted: 0,
  events: [release],
  restricted: [],
  unavailable: [],
  partial: [],
}

describe('market research pages', () => {
  it('clamps pages after positions drop out and keeps symbols stable without duplicates', () => {
    expect(symbolPage(['NVDA', 'AAPL', 'NVDA', 'bad?ticker', 'SPY'], 2, 10)).toEqual({
      all: ['NVDA', 'AAPL', 'SPY'],
      pages: 2,
      page: 1,
      symbols: ['SPY'],
    })
    expect(symbolPage([], 10, 7)).toEqual({ all: [], pages: 0, page: 0, symbols: [] })
  })
  it('sorts relevant or recent items without mutating and limits results after searching', () => {
    const rows = [...news.stories, ...Array(40).fill(news.stories[0])]
    expect(digestRows(rows, '', 'Relevance', '')[0].title).toBe('Joint')
    expect(digestRows(rows, '', 'Newest', '')[0].title).toBe('First')
    expect(digestRows(rows, ' jane ', 'Newest', '')).toHaveLength(20)
    expect(digestRows(rows, 'agency', 'Newest', 'MSFT')).toEqual([])
    expect(digestRows(rows, 'wire', 'Newest', 'MSFT')).toHaveLength(1)
    expect(rows[0].title).toBe('First')
  })
  it('rejects leaked tags, wrong dates and structurally unsafe digest content', () => {
    expect(validDigest(news, news.symbols)).toBe(true)
    expect(validDigest(news, ['AAPL'])).toBe(false)
    for (const patch of [
      { authors: {} },
      { title: '' },
      { symbols: ['NDX'] },
      { symbols: ['MSFT', 'MSFT'] },
      { date: '2026-02-29T10:00:00Z' },
      { date: day + 'T23:00:00Z' },
      { date: day + 'T11:00:00' },
    ])
      expect(
        validDigest(
          { ...news, stories: [{ ...news.stories[0], ...patch }] } as DigestFeed,
          news.symbols,
        ),
      ).toBe(false)
  })
  it('keeps the NY calendar day, handles leap days, DST and month-end navigation', () => {
    expect(move('2024-01-31', 'Month', 1)).toBe('2024-02-29')
    expect(move('2025-03-31', 'List', -1)).toBe('2025-02-28')
    expect(move('2026-12-31', 'Day', 1)).toBe('2027-01-01')
    expect(move('2026-03-06', 'Week', 1)).toBe('2026-03-13')
    const week = visibleDays('2026-11-01', 'Week')
    expect(week).toHaveLength(7)
    expect(week.at(-1)).toBe('2026-11-07')
    expect(visibleDays('2026-05-01', 'Month')).toHaveLength(42)
    expect(
      sampleSchedule(['MSFT', 'AMD', 'AAPL', 'NVDA', 'TSLA', 'GOOGL'], '2026-12').some(
        (e) => e.day === '2026-12-25',
      ),
    ).toBe(false)
  })
  it('checks optional event details, symbol ownership and ET date even after midnight UTC', () => {
    const valid = (event: MarketEvent) =>
      validSchedule({ ...calendar, events: [event] }, news.symbols, calendar.month)
    expect(valid(release)).toBe(true)
    expect(valid({ ...release, instant: Date.parse('2026-12-18T02:00Z') / 1000 })).toBe(true)
    expect(valid({ ...release, instant: Date.parse('2026-12-18T07:00Z') / 1000 })).toBe(false)
    expect(valid({ ...release, symbol: 'META' })).toBe(false)
    expect(valid({ ...release, day: '2027-02-01' })).toBe(false)
    expect(valid({ ...release, when: [] as unknown as string })).toBe(false)
    expect(valid({ ...release, category: 'Economy' })).toBe(false)
    expect(valid({ ...release, category: 'Economy', symbol: undefined })).toBe(true)
    expect(validSchedule(calendar, news.symbols, '2026-11')).toBe(false)
  })
  it('escapes calendar text and folds UTF-8 bytes without injecting properties or off-by-one dates', () => {
    const file = eventFile(
      { ...release, day: '2024-02-29', title: 'é'.repeat(100) + '\r\nATTENDEE:x; y, z' },
      'aries',
      new Date(stamp),
      'stub',
    )
    const lines = file.trimEnd().split('\r\n')
    expect(lines.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true)
    expect(file).toContain('DTSTART;VALUE=DATE:20240229\r\nDTEND;VALUE=DATE:20240301')
    expect(file).not.toContain('\r\nATTENDEE:')
    expect(file.replaceAll('\r\n ', '')).toContain('é'.repeat(100) + '  ATTENDEE:x\\; y\\, z')
    const timed = eventFile({ ...release, instant: stamp / 1000 }, 'demo', new Date(stamp), 'demo')
    expect(timed).toContain('DTSTART:20261217T160000Z')
    expect(timed).toContain('Orbit demo')
    expect(timed).not.toContain('VALUE=DATE')
    expect(timed).not.toContain('VALARM')
  })
  it('writes only selected future display reminders in UTC on both sides of DST', () => {
    const now = new Date('2026-01-01T12:00:00Z')
    const winter = { ...release, day: '2026-01-08' }
    const summer = { ...release, day: '2026-03-09' }
    const alarm = reminderChoices(winter, now.getTime())[0]
    expect(alarm.at).toBe(Date.parse('2026-01-07T14:00Z'))
    expect(reminderChoices(summer, now.getTime())[0].at).toBe(Date.parse('2026-03-08T13:00Z'))
    const file = eventFile(winter, 'aries', now, 'winter', alarm.at)
    expect(file).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER;VALUE=DATE-TIME:20260107T140000Z')
    expect(file).not.toContain('ACTION:EMAIL')
    expect(() => eventFile(winter, 'aries', new Date(alarm.at), 'expired', alarm.at)).toThrow('upcoming')
    expect(() => eventFile(summer, 'aries', now, 'wrong', alarm.at)).toThrow('upcoming')
    expect(reminderChoices({ ...release, instant: stamp / 1000 }, stamp - 3600000)).toEqual([
      { at: stamp - 900000, label: '15 minutes before' },
    ])
  })
})

const annual: Income = {
  year: 2025,
  period: '2025-12-31',
  filed: '2026-01-23',
  quarter: null,
  net: 100,
  revenue: 1000,
  dilutedShares: 50,
  gross: 150,
  operating: 105,
  ebitda: 111,
  research: null,
  dilutedEPS: 1.86,
}
function company(income = [annual], currency = 'USD'): CompanyResponse {
  const empty = { status: 'empty', data: null } as const
  return {
    symbol: 'AAPL',
    source: 'aries',
    checked: stamp / 1000,
    today: day,
    profile: {
      status: 'ready',
      data: {
        currency,
        name: 'Example',
        industry: '',
        sector: '',
        description: '',
        exchange: '',
        location: '',
        employees: null,
        ipo: '',
        estimateCurrency: '',
      },
    },
    income: { status: 'ready', data: income },
    cash: empty,
    metrics: empty,
    earnings: empty,
    moves: empty,
  }
}
const quote = { symbol: 'AAPL', last: 40, lastTime: stamp / 1000 }
describe('company valuation assumptions', () => {
  it('selects the newest filed annual revision and computes its own EPS proxy', () => {
    const restated = { ...annual, net: 150, filed: '2026-01-28' }
    const base = basis(
      company([
        { ...annual, quarter: 4, net: 50 },
        annual,
        { ...annual, net: 0, filed: '2027-01-01' },
        restated,
      ]),
      quote,
    )!
    expect(base).toMatchObject({
      year: 2025,
      filed: restated.filed,
      eps: 3,
      margin: 15,
      multiple: '13.3333',
    })
    expect(forecast(base, initialDrivers(base)).points.at(-1)?.value).toBeCloseTo(40)
  })
  it('never silently uses an older filing when the newest annual statement is incomplete', () => {
    const older = { ...annual, year: 2024, period: '2024-12-31' }
    for (const missing of [
      { net: null },
      { revenue: 0 },
      { dilutedShares: -30 },
      { dilutedShares: null },
    ]) {
      expect(basis(company([{ ...annual, ...missing }, older]), quote)).toBeUndefined()
    }
    expect(basis(company([{ ...annual, quarter: 1 }]))).toBeUndefined()
  })
  it('leaves P/E unseeded for wrong symbols, unmatched currencies and undated or future prices', () => {
    for (const wrong of [
      { lastTime: null },
      { last: 0 },
      { symbol: 'AMD' },
      { closeDate: '2026-12-18' },
      { lastTime: 1e300 },
    ])
      expect(basis(company(), { ...quote, ...wrong })?.multiple).toBe('')
    expect(basis(company([annual], 'EUR'), quote)?.price).toBeUndefined()
    expect(basis(company(), { ...quote, lastTime: null, closeDate: day })?.price).toEqual({
      day,
      last: 40,
      at: null,
    })
    const loss = basis(company([{ ...annual, net: -12 }]), quote)!
    expect(loss.multiple).toBe('')
    const sample = forecast(loss, { ...initialDrivers(loss), multiple: '5' })
    expect(sample.points[0].eps).toBeCloseTo(-0.24)
    expect(sample.points[0].value).toBeNull()
  })
  it('compounds each segment separately and adjusts earnings for dilution', () => {
    const base = basis(company(), quote)!
    const controls = initialDrivers(base)
    const segments = splitSegment(controls.segments)
    expect(segments.map((s) => s.weight)).toEqual(['50', '50'])
    segments[0].growth = '20'
    segments[1].margin = '30'
    const result = forecast(base, { ...controls, segments, years: 2, dilution: '10' })
    expect(result.error).toBe('')
    expect(result.points[1]).toMatchObject({
      year: 2027,
      revenue: 1220,
      net: 222,
      contributions: [720, 500],
    })
    expect(result.points[1].eps).toBeCloseTo(222 / 60.5)
    expect(result.points[1].value).toBeCloseTo((222 / 60.5) * 20)
    expect(result.points[1].values?.reduce((total, n) => total + n, 0)).toBeCloseTo(
      result.points[1].value!,
    )
    expect(forecast(base, { ...controls, years: 7 }).points.at(-1)?.year).toBe(2032)
    expect(combineLast(segments)[0]).toMatchObject({ weight: '100', growth: '20', margin: '10' })
    expect(controls.segments[0].growth).toBe('0')
  })
  it('does not value invalid assumptions or overflows and still models earnings without a P/E', () => {
    const base = basis(company())!
    const drivers = initialDrivers(base)
    expect(forecast(base, drivers).points[0]).toMatchObject({ eps: 2, value: null })
    for (const patch of [
      { years: 0 },
      { years: 8 },
      { dilution: '-100' },
      { multiple: 'Infinity' },
      { multiple: '0' },
      { multiple: '0x20' },
    ]) {
      expect(forecast(base, { ...drivers, ...patch }).points).toEqual([])
    }
    for (const patch of [
      { growth: '' },
      { growth: '-101' },
      { weight: '99.8' },
      { margin: 'invalid' },
      { margin: '9'.repeat(500) },
    ]) {
      expect(
        forecast(base, { ...drivers, segments: [{ ...drivers.segments[0], ...patch }] }).points,
      ).toEqual([])
    }
    expect(
      forecast(
        { ...base, revenue: Number.MAX_VALUE },
        { ...drivers, segments: [{ ...drivers.segments[0], growth: '90' }] },
      ).points,
    ).toEqual([])
  })
})
