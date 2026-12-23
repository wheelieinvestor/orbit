import { tradingDay } from '../../shared/sessions.ts'
import { replaySessionHours, wallTime, type ReplayTape } from '../replay/tape.ts'

// Historical replay only. Keep eight price decimals and five share decimals.
// All reservations, fills and remaining cost basis use their integer product.
const shareScale = 100000
const cashScale = 10000000000000n
export const cents = (value: number) => BigInt(Math.round(value * 100)) * (cashScale / 100n)
export const ticks = (v: number) => BigInt(v.toFixed(8).replace('.', ''))
export const shares = (units: number) => units / shareScale
export const units = (quantity: number) => Math.round(quantity * shareScale)
export const proceeds = (price: number, quantity: number) => ticks(price) * BigInt(units(quantity))
export const amount = (value: bigint) => Number(value) / Number(cashScale)
export function exactMoney(value: bigint) {
  const n = value < 0n ? -value : value
  const fraction = (n % cashScale).toString().padStart(13, '0').replace(/0+$/, '').padEnd(2, '0')
  return (value < 0n ? '−$' : '$') + (n / cashScale).toLocaleString('en-US') + '.' + fraction
}

export function dollarShares(target: number, price: number, buy: boolean, limit: boolean) {
  const denominator = ticks(price)
  if (!denominator) return 0
  const budget = cents(target)
  if (limit) {
    // Legacy notional limits convert once at the entered limit to whole shares.
    const full = denominator * BigInt(shareScale)
    return Number((budget + full / 2n) / full)
  }
  const step = buy ? 10n : 1n
  const lots = (budget / denominator / step) * step
  return shares(Number(lots))
}

export function closingClock(tape: ReplayTape, index: number) {
  if (tape.daily) return { error: 'Choose intraday bars for closing orders.' }
  const time = tape.frames[index]
  const day = tradingDay(time)
  if (day < '2021-01-01' || day > '2028-12-31')
    return { error: 'Closing schedule available for 2021–2028 only.' }
  const { open, close } = replaySessionHours(day)
  if (time <= open || time >= close)
    return { error: 'Closing orders need a completed regular-session bar before the close.' }
  const entry = close - 15 * 60
  const freeze = close - 10 * 60
  if (time >= entry) return { error: 'Submit closing orders before ' + wallTime(entry) + ' ET.' }
  return { day, close, entry, freeze }
}
