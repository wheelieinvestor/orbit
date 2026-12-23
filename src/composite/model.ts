import type { Bar, DataResponse, Interval, Session, Source } from '../../shared/model.ts'
import { intervals, supportsExtended } from '../../shared/symbols.ts'
import { completedSession, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import { prepareBars } from '../charts/studies.ts'
import { parseExpression, type Component, type Expression } from './expression.ts'

export interface Recipe extends Expression {
  interval: Interval
  session: Session
}
export function recipe(text: string, interval: Interval, session: Session): Recipe {
  const expression = parseExpression(text)
  if (!intervals.includes(interval) || !['regular', 'extended'].includes(session))
    throw Error('Choose an available interval and session.')
  if (
    session === 'extended' &&
    expression.legs.some(({ symbol }) => !supportsExtended(symbol, interval))
  )
    throw Error('Extended hours require intraday stock or ETF components. Choose the regular session.')
  return { ...expression, interval, session }
}
export const codeOf = (item: Recipe) => [item.text, item.interval, item.session].join('|')
export const maxSaved = 24
export function readSaved(raw: unknown): Recipe[] {
  const unique = new Map<string, Recipe>()
  if (Array.isArray(raw)) {
    for (const v of raw.slice(0, maxSaved)) {
      try {
        // Never trust leg names, arbitrary fields or previously parsed coefficients in storage.
        const item = recipe(v?.text, v?.interval, v?.session)
        unique.set(codeOf(item), item)
      } catch {
        /* Another damaged entry should not hide a valid saved spread. */
      }
    }
  }
  return [...unique.values()]
}

export interface Series extends Component {
  asOf: number
  latest: number
  bars: Map<number, Bar>
  ignored: number
}
export interface CompositeResult {
  recipe: Recipe
  rows: Series[]
  bars: Bar[]
  missing: number
  unmatchedLatest: boolean
  asOf: number
  until: number
}

// An endpoint retrieval clock says nothing about the age of its last bar.
// Only compare to known session boundaries. Weekly bars are dated by Monday.
export function historyWarning(latest: number, at: number, item: Pick<Recipe, 'interval' | 'session'>) {
  const phase = sessionLabel(at)
  if (phase === 'ET session') return ''
  const completed = completedSession(at)
  if (item.interval === '1w') {
    const week = new Date(completed + 'T00:00:00Z')
    week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7))
    return latest < week.getTime() / 1000 ? 'The latest completed session is in a later week.' : ''
  }
  const lastDate =
    item.interval === '1d' ? new Date(latest * 1000).toISOString().slice(0, 10) : tradingDay(latest)
  if (lastDate < completed) return 'Last joint bar predates the latest completed session.'
  if (item.interval === '1d') return ''
  const active = phase === 'Regular hours' || (item.session === 'extended' && phase !== 'Market closed')
  const seconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 }[item.interval]
  return active && at - latest > seconds * 2 ? 'Last joint bar is over two intervals old.' : ''
}
function checkFrame(leg: Component, data: DataResponse<Bar[]>, source: Source, now: number) {
  if (
    !data ||
    data.source !== source ||
    !Number.isSafeInteger(data.at) ||
    data.at <= 0 ||
    data.at > 253402300799 ||
    (source !== 'demo' && (data.at > now + 60 || data.at < now - 600)) ||
    !Array.isArray(data.data) ||
    data.data.length > 50000
  )
    throw Error(leg.symbol + ' returned an invalid or stale snapshot. Refresh the chart.')
  const clean = prepareBars(data.data).filter((b) => b.time > 0 && b.time <= data.at)
  if (!clean.length)
    throw Error('No valid bars for ' + leg.symbol + '. Check the symbol, session and interval.')
  return {
    ...leg,
    asOf: data.at,
    latest: clean[clean.length - 1].time,
    bars: new Map(clean.map((b) => [b.time, b])),
    ignored: data.data.length - clean.length,
  }
}

function combine(time: number, rows: Series[]) {
  let open = 0,
    high = 0,
    low = 0,
    close = 0
  let capacity = Infinity,
    known = true
  let scale = 0
  for (const row of rows) {
    const b = row.bars.get(time)
    if (!b) return null
    const w = row.weight
    scale += Math.abs(w) * b.high
    open += w * b.open
    high += w * (w > 0 ? b.high : b.low)
    low += w * (w > 0 ? b.low : b.high)
    close += w * b.close
    if (b.volume === null) known = false
    else capacity = Math.min(capacity, b.volume / Math.abs(w))
  }
  // A bound is not evidence that the legs reached their highs at the same instant.
  // Negative prices and zero are legitimate spreads. Do not use the raw-stock
  // normalizer on these results, as it would silently drop them.
  if (
    !Number.isFinite(scale) ||
    ![open, high, low, close].every((n) => Number.isFinite(n) && Math.abs(n) < 1e12)
  )
    throw Error('Composite values are out of range. Reduce the coefficients.')
  const volume = known && Number.isFinite(capacity) ? capacity : null
  // Equal decimal legs can leave a signed machine-rounding residue at zero.
  // Scale the cutoff to the expression instead of discarding small spreads.
  const error = scale * Number.EPSILON * rows.length
  const tidy = (value: number) => (Math.abs(value) <= error ? 0 : value)
  return { time, open: tidy(open), high: tidy(high), low: tidy(low), close: tidy(close), volume }
}
export type Reader = (
  symbol: string,
  interval: Interval,
  session: Session,
  signal: AbortSignal,
) => Promise<DataResponse<Bar[]>>

export async function loadComposite(
  input: Recipe,
  source: Source,
  read: Reader,
  signal: AbortSignal,
  now = () => Math.floor(Date.now() / 1000),
): Promise<CompositeResult> {
  // Reparse the allowlisted representation even when called from a saved item.
  const item = recipe(input.text, input.interval, input.session)
  const rows: Series[] = []
  const union = new Set<number>()
  for (const leg of item.legs) {
    signal.throwIfAborted()
    const data = await read(leg.symbol, item.interval, item.session, signal)
    signal.throwIfAborted()
    const row = checkFrame(leg, data, source, now())
    rows.push(row)
    for (const time of row.bars.keys()) union.add(time)
  }
  // Never pair by array offset, nearest clock, forward fill or a coarser date.
  const bars: Bar[] = []
  for (const time of rows[0].bars.keys()) {
    const bar = combine(time, rows)
    if (bar) bars.push(bar)
  }
  if (!bars.length) throw Error('No common bars. Choose another interval or check the trading sessions.')
  const latest = bars[bars.length - 1].time
  const stamps = rows.map((r) => r.asOf)
  const asOf = Math.min(...stamps),
    until = Math.max(...stamps)
  if (until - asOf > 120 || (source !== 'demo' && now() - asOf > 180))
    throw Error('The sources were too far apart in time. Refresh the chart.')
  return {
    recipe: item,
    rows,
    bars,
    missing: union.size - bars.length,
    unmatchedLatest: rows.some((row) => row.latest > latest),
    asOf,
    until,
  }
}
