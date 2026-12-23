import type { Bar } from '../../shared/model.ts'
import type { Frame } from './sessionClock.ts'
import { study } from './script.ts'

export const initial = { capital: 10000, allocation: 100, fee: 0, slip: 2 }
export type Settings = typeof initial
export const controls = {
  capital: { label: 'Capital ($)', min: 1, max: 1e9 },
  allocation: { label: 'Position (%)', min: 0.01, max: 100 },
  fee: { label: 'Fee / order ($)', min: 0, max: 1000 },
  slip: { label: 'Slippage (bp)', min: 0, max: 1000 },
}

export interface Trade {
  entry: number
  exit?: number
  quantity: number
  entryPrice: number
  buy?: number
  sell?: number
  pnl: number
}

export function validateSettings(settings: Settings) {
  for (const key of Object.keys(controls) as (keyof Settings)[]) {
    const control = controls[key]
    const v = settings[key]
    if (!Number.isFinite(v) || v < control.min || v > control.max)
      throw Error(control.label + ' must be between ' + control.min + ' and ' + control.max + '.')
  }
}
function validate(bars: readonly Bar[], settings: Settings) {
  validateSettings(settings)
  if (
    !bars.length ||
    bars.some(
      (b, i) =>
        !Number.isSafeInteger(b.time) ||
        b.time < 0 ||
        b.time > 253402300799 ||
        (i > 0 && b.time <= bars[i - 1].time) ||
        ![b.open, b.close, b.low, b.high].every((v) => Number.isFinite(v) && v > 0 && v <= 1e15) ||
        (b.volume !== null && (!Number.isFinite(b.volume) || b.volume < 0)) ||
        b.low > Math.min(b.open, b.close) ||
        b.high < Math.max(b.open, b.close),
    )
  )
    throw Error('A valid sequence of historical bars is required.')
}

// Decisions use a completed bar and execute only at the following available open.
// Open positions are marked at the observed close without an invented final sale.
export function simulate(bars: readonly Bar[], script: string, settings: Settings, frame?: Frame) {
  validate(bars, settings)
  const series = study(script, bars, frame)
  const { capital, allocation, fee, slip } = settings
  // An unknown exit condition cannot authorize an entry. Wait for the exit
  // study to warm up so it can veto the trade, including on the final bar.
  const mayEnter = (i: number) => !!series.enter?.[i] && series.exit?.[i] === 0
  const short = series.side === 'short'
  const sign = short ? -1 : 1
  const friction = slip / 10000
  const trades: Trade[] = []
  const equity: number[] = [],
    benchmark: number[] = []
  const basis = bars[0].open * (1 + friction)
  const held = Math.max(0, Math.floor((capital - fee) / basis))
  if (!Number.isSafeInteger(held))
    throw Error('The first open is too small for reliable whole-share sizing.')
  let active: Trade | undefined
  let cash = capital,
    peak = capital,
    drawdown = 0,
    wins = 0,
    closed = 0,
    skipped = 0
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    if (i > 0 && active && series.exit?.[i - 1]) {
      const price = b.open * (1 - sign * friction)
      if (short) active.buy = price
      else active.sell = price
      active.exit = i
      active.pnl = sign * (price - active.entryPrice) * active.quantity - 2 * fee
      cash += sign * price * active.quantity - fee
      closed++
      if (active.pnl > 0) wins++
      active = undefined
    } else if (i > 0 && !active && mayEnter(i - 1)) {
      const price = b.open * (1 + sign * friction)
      // Do not size a short from sale proceeds. Both sides reserve the
      // underlying notional before entry, including adverse price friction.
      const cap = Math.floor(((cash * allocation) / 100 - fee) / (b.open * (1 + friction)))
      const quantity = series.fixedShares ?? cap
      if (quantity > 0 && Number.isSafeInteger(quantity) && quantity <= cap) {
        active = {
          entry: i,
          entryPrice: price,
          ...(short ? { sell: price } : { buy: price }),
          quantity,
          pnl: 0,
        }
        trades.push(active)
        cash -= sign * price * quantity + fee
      } else skipped++
    }
    if (active) active.pnl = sign * (b.close - active.entryPrice) * active.quantity - fee
    const value = cash + sign * (active?.quantity ?? 0) * b.close
    if (!Number.isFinite(value)) throw Error('Invalid portfolio value.')
    equity.push(value)
    benchmark.push(capital + held * (b.close - basis) - (held ? fee : 0))
    peak = Math.max(peak, value)
    drawdown = Math.min(drawdown, (100 * (value - peak)) / peak)
  }
  const last = bars.length - 1
  const pending = active
    ? series.exit?.[last]
      ? short
        ? 'Cover'
        : 'Sell'
      : null
    : mayEnter(last)
      ? short
        ? 'Sell short'
        : 'Buy'
      : null
  return {
    series,
    trades,
    equity,
    benchmark,
    drawdown,
    skipped,
    closed,
    winRate: closed ? (100 * wins) / closed : null,
    pending,
    total: equity[last],
    net: equity[last] - capital,
    returnPct: 100 * (equity[last] / capital - 1),
    holdPct: 100 * (benchmark[last] / capital - 1),
  }
}
export type Result = ReturnType<typeof simulate>
