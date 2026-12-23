import { historyDate } from '../../shared/optionHistory.ts'
import { openDate, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import type { Measure } from './criteria.ts'
import type { Query, SortOrder } from './market.ts'

export const sizzleFields = {
  sizzle: { label: 'Sizzle (×)' },
  callSizzle: { label: 'Call Sizzle (×)' },
  putSizzle: { label: 'Put Sizzle (×)' },
  optionTotal: { label: 'Option volume', whole: true },
  optionMean: { label: '5-session avg' },
  callVolume: { label: 'Calls', whole: true },
  putVolume: { label: 'Puts', whole: true },
  snapshotCap: { label: 'CSV market cap ($)', whole: true },
} as const satisfies Record<string, Measure>
export const sizzleRanks = ['sizzle', 'callSizzle', 'putSizzle'] as const
export type SizzleRank = (typeof sizzleRanks)[number]
export type SizzleField = keyof typeof sizzleFields
type Pair = { calls: number; puts: number }
type Window = { columns: Pair[]; dates: string[] }
export type SizzleSnapshot = { dates: string[]; asOf: number }

export function sizzleColumns(headers: string[], now: number): Window | null {
  const pairs = new Map<string, Partial<Pair>>()
  headers.forEach((name, index) => {
    if (!/^(calls|puts)@/i.test(name)) return
    const [key, date, ...trailing] = name.toLowerCase().split('@')
    if (
      trailing.length ||
      !historyDate(date) ||
      date < '2021-01-01' ||
      date > '2028-12-31' ||
      !openDate(date) ||
      date > tradingDay(now)
    )
      throw Error('Use valid U.S. equity sessions through today for calls@ and puts@.')
    const pair = pairs.get(date) ?? {}
    if (Object.hasOwn(pair, key)) throw Error('Duplicate ' + key + ' volume for ' + date + '.')
    pairs.set(date, { ...pair, [key]: index })
  })
  if (!pairs.size) return null
  const dates = [...pairs.keys()].sort().reverse()
  if (dates.length !== 6) throw Error('Include calls and puts for exactly six consecutive sessions.')
  const columns = dates.map((date, i) => {
    const pair = pairs.get(date)!
    if (pair.calls === undefined || pair.puts === undefined)
      throw Error('Missing calls or puts column for ' + date + '.')
    if (i) {
      let time = Date.parse(dates[i - 1])
      let expected: string
      do {
        time -= 86400000
        expected = new Date(time).toISOString().slice(0, 10)
      } while (!openDate(expected))
      if (expected !== date) throw Error('Missing regular session ' + expected + '.')
    }
    return { calls: pair.calls, puts: pair.puts }
  })
  return { columns, dates }
}

export function sizzleTime(
  date: string,
  asOf: number | null,
  last: number | null,
  prior: number | undefined,
  now: number,
) {
  if (
    asOf === null ||
    asOf > now ||
    tradingDay(asOf) !== date ||
    !['Regular hours', 'After hours'].includes(sessionLabel(asOf))
  )
    return 'Use an optionsAsOf timestamp during or after the latest regular session and no later than now.'
  if (prior !== undefined && prior !== asOf) return 'Use the same optionsAsOf snapshot for every symbol.'
  if (last !== null && (last > asOf || tradingDay(last) !== date))
    return 'The last trade must be in the same session and no later than optionsAsOf.'
  return ''
}

function mean(values: (number | null)[]) {
  let sum = 0
  for (const v of values.slice(1)) {
    if (v === null) return null
    sum += v
  }
  return sum / 5
}
function ratio(value: number | null, average: number | null) {
  return value !== null && average !== null && average > 0 ? value / average : null
}
export function sizzleMetrics(
  window: Window,
  read: (index: number) => number | null,
  snapshotCap: number | null,
): Record<SizzleField, number | null> {
  const calls = window.columns.map((pair) => read(pair.calls)),
    puts = window.columns.map((pair) => read(pair.puts))
  if (
    [...calls, ...puts].some(
      (v) => v !== null && (!Number.isSafeInteger(v) || v < 0 || v > Number.MAX_SAFE_INTEGER / 10),
    )
  )
    throw Error('Invalid option volume.')
  const totals = calls.map((v, i) => (v === null || puts[i] === null ? null : v + puts[i]!))
  const optionMean = mean(totals)
  return {
    snapshotCap,
    callVolume: calls[0],
    putVolume: puts[0],
    optionTotal: totals[0],
    optionMean,
    sizzle: ratio(totals[0], optionMean),
    callSizzle: ratio(calls[0], mean(calls)),
    putSizzle: ratio(puts[0], mean(puts)),
  }
}
export function sizzleDefaults(empty: Query): { query: Query; sort: SortOrder } {
  return {
    query: {
      ...empty,
      priceMin: '5',
      volMin: '100000',
      rules: [{ group: 'All', field: 'snapshotCap', min: '35000000', max: '' }],
    },
    sort: { key: 'sizzle', asc: false },
  }
}

// A frozen illustration. No symbol list, user file or workspace state is exported.
const dates = ['2026-11-27', '2026-11-25', '2026-11-24', '2026-11-23', '2026-11-20', '2026-11-19']
export const sizzleExample = [
  [
    'symbol',
    'last',
    'volume',
    'marketCapUSD',
    'optionsAsOf',
    ...dates.flatMap((date) => ['calls@' + date, 'puts@' + date]),
  ].join(','),
  'EXAMPLE,20,200000,80000000,2026-11-27T12:00:00-05:00,300,100,100,100,100,100,100,100,100,100,100,100',
].join('\n')
