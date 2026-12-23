import type { Bar, Interval } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { simulate, type Settings } from './backtest.ts'
import { maxBars, signalAt, study } from './script.ts'
import { quoteCell, type QuoteCell, type QuoteChoice } from './quoteCells.ts'

export const maxSymbols = 500
export const maxFile = 5_000_000

export function tickers(symbols: string[]) {
  const items = [...new Set(symbols.map((x) => x.trim().toUpperCase()).filter(Boolean))]
  if (!items.length || items.length > maxSymbols || !items.every(isSymbol))
    throw Error('Use 1 to 500 distinct ticker symbols.')
  return items
}

function time(label: string) {
  if (/^\d{9,10}$/.test(label)) return +label
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?$/.test(label)) return NaN
  const ms = Date.parse(label)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === label.slice(0, 10)
    ? ms / 1000
    : NaN
}
function numeric(raw: string) {
  return /^\d+(\.\d+)?$/.test(raw) && Number(raw) <= 1e15 ? Number(raw) : NaN
}

// Deliberately narrow local format. Never interpret spreadsheet formulas,
// include a rejected field in a message, or send imported tickers to a service.
export function candles(csv: string) {
  if (csv.length > maxFile) throw Error('Select a CSV file up to 5 MB.')
  const lines = csv.trim().split(/\r?\n/, 50002)
  if (
    lines[0].toLowerCase() !== 'symbol,time,open,high,low,close,volume' ||
    lines.length < 2 ||
    lines.length > 50001
  )
    throw Error('Use the shown header and 1 to 50,000 rows.')
  const data = new Map<string, Bar[]>()
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',', 8).map((x) => x.trim())
    const name = cells[0].toUpperCase()
    const t = time(cells[1])
    const [open, high, low, close, v] = cells.slice(2).map(numeric)
    const volume = cells[6] === '' ? null : v
    const items = data.get(name) ?? []
    if (
      cells.length !== 7 ||
      !isSymbol(name) ||
      !(t > 0) ||
      t <= (items.at(-1)?.time ?? 0) ||
      !(low > 0 && high >= Math.max(open, close) && low <= Math.min(open, close)) ||
      (volume !== null && !Number.isFinite(volume))
    )
      throw Error('Check the symbol, date, order and prices on row ' + (i + 1) + '.')
    items.push({ time: t, open, high, low, close, volume })
    data.set(name, items)
    if (data.size > maxSymbols || items.length > maxBars)
      throw Error('Use up to 500 symbols and 2,500 bars per symbol.')
  }
  return data
}
export type ScanRow = {
  symbol: string
  bars: Bar[]
  signal: string
  plot?: number
  cell?: QuoteCell | null
  gain?: number
  dd?: number
  closed?: number
}
function wait(signal: AbortSignal, ms: number) {
  return new Promise<void>((done, reject) => {
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      done()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}
export async function scan(
  symbols: string[],
  params: { code: string; settings: Settings; quote?: QuoteChoice },
  signal: AbortSignal,
  read: (symbol: string, signal: AbortSignal) => Promise<Bar[]>,
  publish: (row: ScanRow) => void,
  pace: boolean,
  plotIndex = 0,
  frame?: Interval,
) {
  const universe = tickers(symbols)
  // Catch formula and cost errors before any request.
  const { series } = simulate(
    [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: null }],
    params.code,
    params.settings,
    frame,
  )
  if (params.quote) {
    if (params.quote.kind === 'label' ? !series.display?.hasLabels : !series.plots[params.quote.index])
      throw Error('Select a valid quote output.')
  } else if (!series.plots.length && !series.enter)
    throw Error('Add a numeric plot or entry and exit rules before scanning.')
  let misses = 0
  for (const [i, symbol] of universe.entries()) {
    signal.throwIfAborted()
    if (i > 0 && (pace || i % 8 === 0)) await wait(signal, pace ? 1100 : 0)
    signal.throwIfAborted()
    let bars: Bar[]
    try {
      bars = await read(symbol, signal)
    } catch (error) {
      signal.throwIfAborted()
      const msg = error instanceof Error ? error.message : ''
      if (/429|budget|limit|too many|throttl|busy/i.test(msg))
        throw Error('Scan stopped at a request limit. Wait before scanning again.', { cause: error })
      if (/session|connect|credential|authoriz|authenticat|offline|source mismatch/i.test(msg))
        throw Error('Connection interrupted. Scan stopped.', { cause: error })
      publish({ symbol, bars: [], signal: 'Unavailable' })
      if (++misses >= 3)
        throw Error('Scan stopped after three consecutive data errors.', { cause: error })
      continue
    }
    signal.throwIfAborted()
    misses = 0
    if (!bars.length) {
      publish({ symbol, bars: [], signal: 'No bars' })
      continue
    }
    const r = simulate(bars, params.code, params.settings, frame)
    const last = bars.length - 1
    publish({
      symbol,
      bars,
      signal: signalAt(r.series, last),
      plot: r.series.plots[plotIndex]?.values[last],
      ...(params.quote ? { cell: quoteCell(r.series, last, params.quote) } : {}),
      gain: r.returnPct,
      dd: r.drawdown,
      closed: r.closed,
    })
  }
}
export const firstPlot = (code: string) => study(code, []).plots[0]?.name

export type ScanSort = 'symbol' | 'signal' | 'time' | 'plot' | 'gain' | 'dd' | 'closed'
export function sortRows(rows: ScanRow[], key: ScanSort, reverse: boolean) {
  const get = (row: ScanRow) => (key === 'time' ? row.bars.at(-1)?.time : row[key])
  return rows.slice().sort((a, b) => {
    const x = get(a),
      y = get(b)
    const sign = reverse ? -1 : 1
    if (typeof x === 'string' && typeof y === 'string')
      return sign * x.localeCompare(y) || a.symbol.localeCompare(b.symbol)
    const missingX = !Number.isFinite(x),
      missingY = !Number.isFinite(y)
    if (missingX || missingY)
      return Number(missingX) - Number(missingY) || a.symbol.localeCompare(b.symbol)
    return sign * (Number(x) - Number(y)) || a.symbol.localeCompare(b.symbol)
  })
}
