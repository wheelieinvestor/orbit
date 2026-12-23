import { MAX_LEGS } from '../options/chain.ts'
import type { Bar } from '../../shared/model.ts'
import { modelValue, signedUnits, type Leg } from '../options/payoff.ts'
import { maxBars } from './script.ts'

export interface OptionSettings {
  hold: number
  term: number
  fee: number
  slip: number
  iv: number | null // Fixed annualized percentage or historical volatility
}
export const optionDefaults: OptionSettings = { hold: 5, term: 21, fee: 0.65, slip: 1, iv: null }

function realized(bars: readonly Bar[], entry: number) {
  // Estimate from 20 returns strictly before the entry open. Keep that estimate
  // fixed to isolate historical price movement and passage of modeled time.
  const returns = []
  for (let j = entry - 20; j < entry; j++) returns.push(Math.log(bars[j].close / bars[j - 1].close))
  const mean = returns.reduce((sum, x) => sum + x, 0) / returns.length
  const variance = returns.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (returns.length - 1)
  return Math.sqrt(variance * 252)
}

export function optionHistory(
  bars: readonly Bar[],
  legs: readonly Leg[],
  reference: number | null,
  s: OptionSettings,
) {
  if (reference === null || !Number.isFinite(reference) || reference <= 0)
    throw Error('A reference price is required.')
  if (
    !legs.length ||
    legs.length > MAX_LEGS ||
    legs.some(
      (l) =>
        !Number.isFinite(l.strike) ||
        l.strike <= 0 ||
        !Number.isSafeInteger(l.multiplier) ||
        l.multiplier <= 0 ||
        !Number.isSafeInteger(l.quantity) ||
        l.quantity <= 0 ||
        !['call', 'put'].includes(l.type) ||
        !['buy', 'sell'].includes(l.side),
    )
  )
    throw Error('Choose valid option legs.')
  if (
    !Number.isInteger(s.hold) ||
    !Number.isInteger(s.term) ||
    s.hold < 1 ||
    s.term < s.hold ||
    s.term > 252
  )
    throw Error('Choose 1–252 sessions and hold no longer than the modeled term.')
  if (
    !Number.isFinite(s.fee) ||
    s.fee < 0 ||
    s.fee > 1000 ||
    !Number.isFinite(s.slip) ||
    s.slip < 0 ||
    s.slip > 1000 ||
    (s.iv !== null && (!Number.isFinite(s.iv) || s.iv <= 0 || s.iv > 500))
  )
    throw Error('Check fees, slippage and volatility.')
  if (
    bars.length > maxBars ||
    bars.some(
      (b, i) =>
        !Number.isFinite(b.open) ||
        b.open <= 0 ||
        !Number.isFinite(b.close) ||
        b.close <= 0 ||
        !Number.isFinite(b.time) ||
        (i && b.time <= bars[i - 1].time),
    )
  )
    throw Error('Invalid daily history.')
  const start = s.iv === null ? 21 : 0
  const settlement = s.term === s.hold
  const rows = []
  let total = 0,
    peak = 0,
    drawdown = 0,
    wins = 0
  for (let i = start; i + s.hold <= bars.length; i += s.hold) {
    const first = bars[i],
      last = bars[i + s.hold - 1]
    const vol = s.iv === null ? realized(bars, i) : s.iv / 100
    let debit = 0,
      mark = 0,
      fees = 0
    for (const leg of legs) {
      const strike = first.open * (leg.strike / reference)
      const units = signedUnits(leg)
      const change = (Math.sign(units) * s.slip) / 100
      const entry = modelValue(leg.type, first.open, strike, s.term / 252, vol)
      const exit = modelValue(leg.type, last.close, strike, (s.term - s.hold) / 252, vol)
      debit += units * Math.max(0, entry + change)
      mark += units * (settlement ? exit : Math.max(0, exit - change))
      fees += leg.quantity * s.fee * (settlement ? 1 : 2)
    }
    const pnl = mark - debit - fees
    total += pnl
    if (!Number.isFinite(total)) throw Error('Unable to price these legs.')
    if (pnl > 0) wins++
    peak = Math.max(peak, total)
    drawdown = Math.min(drawdown, total - peak)
    rows.push({
      start: first.time,
      end: last.time,
      entry: first.open,
      close: last.close,
      vol,
      debit,
      mark,
      fees,
      pnl,
      total,
    })
  }
  if (!rows.length) throw Error('Need at least ' + (start + s.hold) + ' completed daily bars.')
  return {
    rows,
    total,
    drawdown,
    winRate: (100 * wins) / rows.length,
    mean: total / rows.length,
    unused: (bars.length - start) % s.hold,
  }
}
