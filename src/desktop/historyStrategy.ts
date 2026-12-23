import type { OptionContract, Source } from '../../shared/model.ts'
import { tradingDay } from '../../shared/sessions.ts'
import {
  bases,
  compare,
  historyIssue,
  historySampleLimit,
  marks,
  parseSeries,
  priorDay,
  type Basis,
  type DayBar,
  type Direction,
  type Finding,
  type HistoryDay,
  type HistoryResponse,
  type QuoteTick,
  type TradeTick,
} from '../../shared/optionHistory.ts'

export type HistoryLeg = {
  code: string
  origin: 'Listed' | 'Manual'
  direction: Direction
  quantity: string
  multiplier: string
  fee: string
  from: string
  to: string
  basis: Basis
}
export type HistoryRequest = Pick<HistoryLeg, 'code' | 'from' | 'to'>
export type LegMarks = {
  entry: number
  exit: number
  entryCash: number
  exitCash: number
  gross: number
  fees: number
  net: number
  smallSize: boolean
}
export type LegResult = { issue: string; values: null } | { issue: ''; values: LegMarks }

export const legLimit = 4
export const historyDelay = 1200
export const clockDay = (source: Source) =>
  source === 'demo' ? '2026-12-17' : tradingDay(Date.now() / 1000)
export const demoStart = '2026-12-01'

export function listedSeries(option: OptionContract) {
  const series = parseSeries(option.symbol)
  return series &&
    series.code === option.symbol &&
    series.expiry === option.expiration &&
    series.strike === option.strike &&
    series.right.toLowerCase() === option.type
    ? series
    : null
}

export function historyLeg(
  code: string,
  direction: Direction,
  origin: HistoryLeg['origin'],
  multiplier: number | null,
  today: string,
  first?: HistoryLeg,
): HistoryLeg {
  const series = parseSeries(code)
  if (!series) throw Error('Choose an exact option series.')
  const latest =
    series.expiry < today
      ? new Date(Date.parse(series.expiry) + 86400000).toISOString().slice(0, 10)
      : today
  const end = priorDay(latest)
  const copy = first && !historyIssue(series, first.from, first.to, today) ? first : undefined
  return {
    code: series.code,
    origin,
    direction,
    quantity: '1',
    multiplier:
      multiplier && Number.isSafeInteger(multiplier) && multiplier > 0 && multiplier <= 10000
        ? String(multiplier)
        : '',
    fee: first?.fee ?? '0',
    from: copy?.from ?? priorDay(end),
    to: copy?.to ?? end,
    basis: copy?.basis ?? 'Close to close',
  }
}

const numberPattern = /^(?:\d+(?:\.\d*)?|\.\d+)$/
const whole = (s: string) => /^\d+$/.test(s) && +s > 0 && +s <= 10000

export function legIssue(leg: HistoryLeg, source: Source, today: string) {
  const series = parseSeries(leg.code)
  if (!series || leg.code !== series.code) return 'Choose an exact OCC contract.'
  const issue = historyIssue(series, leg.from, leg.to, today)
  if (issue) return issue
  if (source === 'demo' && (leg.from < demoStart || leg.to >= '2026-12-17'))
    return 'Demo dates run from December 1 to 16, 2026.'
  if (!bases.includes(leg.basis) || (leg.from === leg.to && leg.basis !== 'Open to close'))
    return 'Use Open to close for a single session.'
  if (leg.direction !== 'Long' && leg.direction !== 'Short') return 'Choose Long or Short.'
  if (!whole(leg.quantity)) return 'Use 1–10,000 whole contracts.'
  if (!whole(leg.multiplier)) return 'Confirm a contract multiplier from 1 to 10,000.'
  if (!numberPattern.test(leg.fee) || +leg.fee > 10000)
    return 'Enter a fee from $0 to $10,000 per contract per side.'
  return ''
}
export function strategyIssue(legs: HistoryLeg[], source: Source, today = clockDay(source)) {
  if (legs.length < 2 || legs.length > legLimit) return 'Choose 2–4 different contracts.'
  if (new Set(legs.map((l) => l.code)).size !== legs.length)
    return 'Use the quantity field for repeated contracts.'
  for (const [i, leg] of legs.entries()) {
    const issue = legIssue(leg, source, today)
    if (issue) return 'Leg ' + (i + 1) + ' · ' + issue
  }
  return ''
}
const price = (n: number | null) => n === null || (Number.isFinite(n) && n > 0 && n <= 1e8)
const count = (n: number | null) => n === null || (Number.isSafeInteger(n) && n >= 0)
function validBar(b: DayBar) {
  return (
    [b.close, b.open, b.low, b.high].every(price) &&
    count(b.volume) &&
    b.volume !== 0 &&
    (b.low === null || b.high === null || b.low <= b.high) &&
    [b.open, b.close].every(
      (v) => v === null || ((b.low === null || b.low <= v) && (b.high === null || b.high >= v)),
    )
  )
}
function validTick(t: number, date: string) {
  return (
    Number.isSafeInteger(t) && t >= 946684800000 && t < 4102444800000 && tradingDay(t / 1000) === date
  )
}
function validFinding<T>(item: Finding<T>, test: (data: T) => boolean) {
  return (
    !!item &&
    (item.status === 'ready'
      ? !!item.data && test(item.data)
      : ['restricted', 'missing', 'unavailable'].includes(item.status) && item.data === null)
  )
}
function validChartRows<T extends { time: number }>(
  rows: T[],
  finding: Finding<T>,
  validate: (tick: T) => boolean,
) {
  return (
    Array.isArray(rows) &&
    rows.length <= historySampleLimit &&
    (!rows.length || finding.status === 'ready' || finding.status === 'missing') &&
    rows.every((row, i) => row && validate(row) && (i === 0 || row.time >= rows[i - 1].time))
  )
}
function validDay(day: HistoryDay, date: string) {
  const trade = (t: TradeTick) =>
    validTick(t.time, date) && price(t.price) && !!t.price && count(t.size) && t.size > 0
  const quote = (q: QuoteTick) =>
    validTick(q.time, date) && price(q.bid) && price(q.ask) && count(q.bidSize) && count(q.askSize)
  return (
    day?.date === date &&
    validFinding(day.bar, validBar) &&
    validFinding(day.trade, trade) &&
    validFinding(day.quote, quote) &&
    (day.samples === undefined ||
      (!!day.samples &&
        validChartRows(day.samples.trades, day.trade, trade) &&
        validChartRows(day.samples.quotes, day.quote, quote)))
  )
}
// The server already normalizes ticks. Check again before using a response so
// stale caches, shifted samples and malformed day records cannot price a leg.
export function historyMatches(response: HistoryResponse, source: Source, request: HistoryRequest) {
  const { code, from, to } = request
  const dates = from === to ? [from] : [from, to]
  return (
    !!response &&
    response.source === source &&
    response.contract === code &&
    response.from === from &&
    response.to === to &&
    Number.isSafeInteger(response.checked) &&
    response.checked > 0 &&
    response.checked < 4102444800 &&
    tradingDay(response.checked) > to &&
    Array.isArray(response.days) &&
    response.days.length === dates.length &&
    dates.every((d, i) => validDay(response.days[i], d))
  )
}
const safe = (v: number) => Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER
function reason(day: HistoryDay, leg: HistoryLeg, first: boolean) {
  const basis = leg.basis
  const part = basis === 'Bid / ask' ? day.quote : basis === 'Trade to trade' ? day.trade : day.bar
  const name = first ? 'Entry' : 'Exit'
  const prefix = name + ' · ' + day.date + ' · '
  if (part.status !== 'ready')
    return (
      prefix +
      (part.status === 'restricted'
        ? 'Access restricted'
        : part.status === 'missing'
          ? 'No record'
          : 'Unavailable')
    )
  if (basis === 'Bid / ask') {
    const q = day.quote.data
    if (!q || !q.bid || !q.ask) return prefix + 'Incomplete quote'
    if (q.bid > q.ask) return prefix + 'Crossed quote'
    const buy = (leg.direction === 'Long') === first
    if ((buy ? q.askSize : q.bidSize) === 0) return prefix + 'No displayed size on the required side'
  } else if (basis !== 'Trade to trade') {
    const open = first && basis === 'Open to close'
    if (!(open ? day.bar.data?.open : day.bar.data?.close))
      return prefix + (open ? 'Open unavailable' : 'Close unavailable')
  }
  return ''
}

export function priceHistoryLeg(
  leg: HistoryLeg,
  reply: HistoryResponse,
  source: Source,
  today = clockDay(source),
): LegResult {
  const issue = legIssue(leg, source, today)
  if (issue) return { issue, values: null }
  if (!historyMatches(reply, source, leg))
    return { issue: 'History does not match this contract and its dates.', values: null }
  const first = reply.days[0],
    last = reply.days.at(-1)!
  const badMark = reason(first, leg, true) || reason(last, leg, false)
  if (badMark) return { issue: badMark, values: null }
  const pair = marks(reply.days, leg.basis, leg.direction)
  if (!pair) return { issue: 'Two valid marks are required.', values: null }
  const spec = {
    quantity: +leg.quantity,
    multiplier: +leg.multiplier,
    fee: +leg.fee,
    direction: leg.direction,
  }
  const result = compare(pair, spec)
  const factor = spec.quantity * spec.multiplier * (spec.direction === 'Long' ? 1 : -1)
  const entryCash = -pair.entry * factor,
    exitCash = pair.exit * factor
  if (!result || ![entryCash, exitCash, result.net].every(safe))
    return { issue: 'Trade values exceed the comparison range.', values: null }
  const sizes =
    leg.basis === 'Bid / ask'
      ? spec.direction === 'Long'
        ? [first.quote.data?.askSize, last.quote.data?.bidSize]
        : [first.quote.data?.bidSize, last.quote.data?.askSize]
      : leg.basis === 'Trade to trade'
        ? [first.trade.data?.size, last.trade.data?.size]
        : []
  return {
    issue: '',
    values: {
      ...pair,
      entryCash,
      exitCash,
      gross: result.gross,
      fees: result.fees,
      net: result.net,
      smallSize: sizes.some((n) => n == null || n < spec.quantity),
    },
  }
}
export function compareStrategy(
  legs: HistoryLeg[],
  responses: HistoryResponse[],
  source: Source,
  today = clockDay(source),
) {
  if (
    legs.length !== responses.length ||
    legs.length < 2 ||
    legs.length > legLimit ||
    new Set(legs.map((l) => l.code)).size !== legs.length
  )
    return null
  const rows = legs.map((leg, i) => priceHistoryLeg(leg, responses[i], source, today))
  const sums = { entryCash: 0, exitCash: 0, gross: 0, fees: 0, net: 0 }
  for (const row of rows) {
    if (!row.values) return { rows, totals: null }
    for (const key of Object.keys(sums) as (keyof typeof sums)[]) sums[key] += row.values[key]
  }
  return { rows, totals: Object.values(sums).every(safe) ? sums : null }
}

function rest(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, historyDelay)
    signal.addEventListener('abort', abort, { once: true })
  })
}
export type HistoryReader = (path: string, signal: AbortSignal) => Promise<HistoryResponse>
export async function readHistoryStrategy(
  legs: HistoryLeg[],
  signal: AbortSignal,
  read: HistoryReader,
  progress: (i: number) => void,
  today = clockDay('aries'),
) {
  const issue = strategyIssue(legs, 'aries', today)
  if (issue) throw Error(issue)
  const results: HistoryResponse[] = []
  for (const [i, leg] of legs.entries()) {
    signal.throwIfAborted()
    if (i) await rest(signal)
    signal.throwIfAborted()
    progress(i)
    const params = new URLSearchParams({ contract: leg.code, from: leg.from, to: leg.to })
    const response = await read('option-history?' + params, signal)
    signal.throwIfAborted()
    if (!historyMatches(response, 'aries', leg))
      throw Error('Unexpected history for leg ' + (i + 1) + '. All results discarded.')
    results.push(response)
  }
  return results
}
