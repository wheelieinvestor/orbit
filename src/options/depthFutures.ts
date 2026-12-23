import { historyDate } from '../../shared/optionHistory.ts'
export const futuresHeader = 'root,date,month,last,mark'
export const maxImportChars = 90_000
export type FutureContract = { month: string; last: number; mark: number | null }
export type FutureSnapshot = {
  root: string
  date: string
  contracts: FutureContract[]
}
export type FutureCurve = FutureSnapshot & {
  color: string
  price: 'last' | 'mark'
  hidden: boolean
  excluded: string[]
}
export function curveId(curve: FutureSnapshot) {
  return curve.root + ' · ' + curve.date
}
export function contractMonth(m: string) {
  return Number(m.slice(0, 4)) * 12 + Number(m.slice(-2)) - 1
}
function labelMonth(n: number) {
  return Math.floor(n / 12) + '-' + String((n % 12) + 1).padStart(2, '0')
}

// This is deliberately a narrow numeric format. No coercion, formulas or guessed date ordering.
function price(v: string) {
  return /^-?(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/.test(v) ? Number(v) : null
}
export function parseFutures(text: string, today: string): FutureSnapshot[] {
  if (!historyDate(today) || text.length > maxImportChars) throw Error('Use up to 90,000 characters.')
  const [header, ...rows] = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
  if (header !== futuresHeader || !rows.length)
    throw Error('Start with ' + futuresHeader + ' and include contract rows.')
  if (rows.length > 1200) throw Error('Use up to 1,200 contract rows.')
  const minDate = Number(today.slice(0, 4)) - 10 + today.slice(4)
  const curves = new Map<string, FutureSnapshot>()
  for (const [i, line] of rows.entries()) {
    const fields = line.split(',')
    const [root, date, month, last, mark] = fields
    const issue = (message: string) => new Error('Line ' + (i + 2) + ' · ' + message)
    if (fields.length !== 5 || !/^\/[A-Z0-9]{1,8}$/.test(root) || !/[A-Z]/.test(root))
      throw issue('Expected five fields and a root like /ES.')
    if (!historyDate(date) || date < minDate || date > today)
      throw issue('Use an observation date within the past ten years, through ' + today + '.')
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month < date.slice(0, 7))
      throw issue('Use a YYYY-MM contract month on or after the observation month.')
    const trade = price(last)
    const mid = price(mark)
    if (trade === null || (mark !== '' && mid === null))
      throw issue('Use plain decimal prices. Last is required.')
    if (date !== today && mark !== '') throw issue('Historical rows use last only. Leave mark empty.')
    const id = curveId({ root, date, contracts: [] })
    const group = curves.get(id) ?? { root, date, contracts: [] as FutureContract[] }
    if (group.contracts.some((c) => c.month === month)) throw issue('Duplicate root, date and month.')
    if (group.contracts.length >= 120) throw issue('Use up to 120 months per curve.')
    group.contracts.push({ month, last: trade, mark: mid })
    curves.set(id, group)
    if (curves.size > 10) throw issue('Use up to 10 curves.')
  }
  for (const c of curves.values()) {
    if (c.contracts.length < 2) throw Error(curveId(c) + ' needs at least two contract months.')
    c.contracts.sort((a, b) => a.month.localeCompare(b.month))
  }
  return [...curves.values()]
}

export function futuresData(curves: FutureCurve[], relative: boolean, ordinal: boolean) {
  const visible = curves
    .filter((c) => !c.hidden)
    .map((c) => ({
      ...c,
      contracts: c.contracts.filter((p) => !c.excluded.includes(p.month)),
    }))
  const axis = [
    ...new Set(
      visible.flatMap((c) => c.contracts.map((p, i) => (ordinal ? i + 1 : contractMonth(p.month)))),
    ),
  ].sort((a, b) => a - b)
  const labels = axis.map((n) => (ordinal ? '#' + n : labelMonth(n)))
  const plotted = visible.map((c) => {
    const base = c.contracts[0]?.[c.price]
    const blocked = relative && (base == null || base <= 0)
    const samples = axis.map((n) =>
      ordinal ? c.contracts[n - 1] : c.contracts.find((p) => p.month === labelMonth(n)),
    )
    const values = samples.map((p) => {
      const v = p?.[c.price]
      if (blocked || v == null) return null
      return relative && base != null ? ((v - base) / base) * 100 : v
    })
    return { label: curveId(c), color: c.color, samples, values, blocked }
  })
  // Differences are always last vs last at the same root and actual delivery month.
  // Ordinal position alone never joins unmatched contracts.
  const differences = visible.flatMap((c, i) => {
    const latest = visible
      .filter((s) => s.root === c.root)
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    if (latest === c) return []
    const values = plotted[i].samples.map((p) => {
      const current = latest.contracts.find((v) => v.month === p?.month)
      return current && p ? current.last - p.last : null
    })
    return [{ label: c.root + ' · ' + latest.date + ' − ' + c.date, color: c.color, values }]
  })
  return { axis, labels, plotted, differences }
}
