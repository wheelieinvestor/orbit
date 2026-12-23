import { expect, test } from 'vitest'
import { eventDates, eventWindow, locateEvents, groupEvents } from '../src/charts/eventDates.ts'
import { eventKinds, type MarketEvent } from '../shared/research.ts'

function bars(...days: string[]) {
  return days.map((s) => ({ open: 1, high: 1, low: 1, close: 1, volume: 5, time: Date.parse(s) / 1000 }))
}
const sample = (
  day: string,
  category: MarketEvent['category'] = 'Earnings',
  symbol: string | undefined = 'NVDA',
): MarketEvent => ({ day, symbol, category, title: category + ' ' + day, publisher: 'Local fixture' })
test('event dates retain ET after 00 UTC, map to the first bar and never fill a gap', () => {
  const dates = eventDates(
    bars('2026-12-08T00:55:00Z', '2026-12-08T11:00:00Z', '2026-12-08T15:30:00Z', '2026-12-10T19:00:00Z'),
    '1m',
  )
  expect([...dates]).toEqual([
    ['2026-12-07', 0],
    ['2026-12-08', 1],
    ['2026-12-10', 3],
  ])
  const entries = [
    sample('2026-12-09'),
    sample('2026-12-08', 'Dividends'),
    sample('2026-12-07'),
    sample('2026-12-07', 'Earnings', 'AMD'),
    sample('2027-01-01'),
    { ...sample('2026-12-10', 'Economy'), symbol: undefined },
  ]
  const pick = locateEvents(entries, 'NVDA', '2026-12', eventKinds, dates, '1m', '2026-12-10')
  expect(pick.map((e) => e.index)).toEqual([0, 1, null, 3])
  expect(locateEvents(entries, 'NVDA', '2026-12', ['Dividends'], dates, '1m', null)).toEqual([pick[1]])
})
test('Monday-based weeks mark known dates only and daily labels never shift across a time zone', () => {
  const d = bars('2026-12-07', '2026-12-14')
  const entries = [
    sample('2026-12-07'),
    sample('2026-12-11'),
    sample('2026-12-16'),
    sample('2026-12-18'),
  ]
  const daily = eventDates(d, '1d')
  expect(
    locateEvents(entries, 'NVDA', '2026-12', eventKinds, daily, '1d', null).map((r) => r.index),
  ).toEqual([0, null, null, null])
  const weekly = eventDates(d, '1w')
  expect(
    locateEvents(entries, 'NVDA', '2026-12', eventKinds, weekly, '1w', '2026-12-17').map((r) => r.index),
  ).toEqual([0, 0, 1, null])
})
test('dense labels cluster without crossing the axis and a jump stays inside the price history', () => {
  const items = [0, 0, 1, 3, 4, null, 12].map((index) => ({ index, event: sample('2026-12-17') }))
  expect(groupEvents(items, (x) => x * 25, 100).map((c) => [c.left, c.items.length])).toEqual([
    [0, 3],
    [63, 2],
  ])
  expect(groupEvents(items, () => null, 100)).toEqual([])
  expect(groupEvents(items, (x) => x, 21)).toEqual([])
  expect(eventWindow(3, 4, 90)).toEqual({ from: -0.5, to: 3.5 })
  expect(eventWindow(10, 10, 18)).toBeNull()
  expect(eventWindow(-1, 25, 4)).toBeNull()
  expect(eventWindow(120, 250, 400)).toEqual({ from: 74.5, to: 164.5 })
})
