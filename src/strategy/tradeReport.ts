import type { Bar, Interval, Source } from '../../shared/model.ts'
import { isSymbol, intervals } from '../../shared/symbols.ts'
import { validateSettings, type Result, type Settings } from './backtest.ts'

export interface Fill {
  id: number
  leg: 'Buy to open' | 'Buy to close' | 'Sell to open' | 'Sell to close'
  time: number
  shares: number
  price: number
  cash: number
  net: number | null
  realized: number
  position: number
}
export function tradeReport(
  result: Result,
  bars: readonly Bar[],
  settings: Settings,
  symbol: string,
  interval: Interval,
  origin: Source | 'CSV',
) {
  if (
    !isSymbol(symbol) ||
    !intervals.includes(interval) ||
    !['CSV', 'aries', 'public', 'demo'].includes(origin) ||
    bars.length !== result.equity.length
  )
    throw Error('Choose a valid simulation sample.')
  const side = result.series.side === 'short' ? -1 : 1
  let gains = 0,
    losses = 0,
    realized = 0,
    open = 0,
    exposure = 0
  let best: number | null = null,
    worst: number | null = null
  const fills: Fill[] = []
  for (const [index, t] of result.trades.entries()) {
    const position = side * t.quantity
    const id = index + 1
    fills.push({
      id,
      leg: side === 1 ? 'Buy to open' : 'Sell to open',
      time: bars[t.entry].time,
      shares: t.quantity,
      price: t.entryPrice,
      cash: -position * t.entryPrice - settings.fee,
      net: null,
      realized,
      position,
    })
    exposure += (t.exit ?? bars.length) - t.entry
    if (t.exit === undefined) {
      open = t.pnl
      continue
    }
    const price = (side === 1 ? t.sell : t.buy)!
    realized += t.pnl
    if (t.pnl > 0) gains += t.pnl
    if (t.pnl < 0) losses -= t.pnl
    best = Math.max(best ?? t.pnl, t.pnl)
    worst = Math.min(worst ?? t.pnl, t.pnl)
    fills.push({
      id,
      leg: side === 1 ? 'Sell to close' : 'Buy to close',
      time: bars[t.exit].time,
      shares: t.quantity,
      price,
      cash: position * price - settings.fee,
      net: t.pnl,
      realized,
      position: 0,
    })
  }
  return {
    symbol,
    interval,
    origin,
    settings,
    from: bars[0].time,
    to: bars[bars.length - 1].time,
    lastClose: bars[bars.length - 1].close,
    fills,
    realized,
    open,
    best,
    worst,
    closed: result.closed,
    skipped: result.skipped,
    pending: result.pending,
    exposure: (100 * exposure) / bars.length,
    cost: fills.length * settings.fee,
    average: result.closed ? realized / result.closed : null,
    profitFactor: losses ? gains / losses : null,
  }
}
export type TradeReport = ReturnType<typeof tradeReport>
// Only fixed labels, validated tickers, timestamps and finite numbers are exported.
// User code, names, credentials and free-form text are never spreadsheet cells.
export function reportCsv(report: TradeReport) {
  const { origin, symbol, interval, fills, settings } = report
  validateSettings(settings)
  if (
    !isSymbol(symbol) ||
    !intervals.includes(interval) ||
    !['CSV', 'aries', 'public', 'demo'].includes(origin)
  )
    throw Error('Invalid report.')
  const header =
    'Simulation,Source,Symbol,Interval,Trade,Side,UTC,Shares,Price,Fee,Net cash flow,Trade P/L,Cumulative closed P/L,Position,Starting cash,Allocation %,Slippage bp'
  return (
    [
      header,
      ...fills.map((f) => {
        if (
          !['Buy to open', 'Buy to close', 'Sell to open', 'Sell to close'].includes(f.leg) ||
          ![
            f.id,
            f.time,
            f.shares,
            f.price,
            settings.fee,
            f.cash,
            f.net ?? 0,
            f.realized,
            f.position,
          ].every(Number.isFinite)
        )
          throw Error('Invalid fill.')
        return [
          'Orbit',
          origin,
          symbol,
          interval,
          f.id,
          f.leg,
          new Date(f.time * 1000).toISOString(),
          f.shares,
          f.price.toFixed(8),
          settings.fee.toFixed(8),
          f.cash.toFixed(8),
          f.net?.toFixed(8) ?? '',
          f.realized.toFixed(8),
          f.position,
          settings.capital,
          settings.allocation,
          settings.slip,
        ].join(',')
      }),
    ].join('\r\n') + '\r\n'
  )
}
