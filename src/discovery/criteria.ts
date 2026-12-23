// Numeric predicates shared by the equity, option and spread scanners. Empty
// inputs are inert. Missing measurements are never a reason to include a row.
export const groups = ['All', 'Any', 'None'] as const
export interface Rule<K extends string> {
  group: (typeof groups)[number]
  field: K
  min: string
  max: string
}
export type Measure = { label: string; signed?: boolean; whole?: boolean }
export type Measures<K extends string> = Record<K, Measure>
export function parseRules<K extends string>(raw: unknown, fields: Measures<K>, cap: number) {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > cap) return null
  const clean: Rule<K>[] = []
  for (const row of raw) {
    if (
      !row ||
      !groups.includes(row.group) ||
      typeof row.field !== 'string' ||
      !Object.hasOwn(fields, row.field) ||
      typeof row.min !== 'string' ||
      typeof row.max !== 'string' ||
      row.min.length > 32 ||
      row.max.length > 32
    )
      return null
    clean.push({ group: row.group, field: row.field, min: row.min, max: row.max })
  }
  return clean
}
export const activeRule = (rule: Pick<Rule<string>, 'min' | 'max'>) => !!(rule.min || rule.max)
export function issueFor<K extends string>(fields: Measures<K>, rules: Rule<K>[], limit: number) {
  if (rules.length > limit) return 'Remove a filter to stay within the scan limit.'
  for (const { field, min, max } of rules) {
    const def = fields[field]
    for (const v of [min, max]) {
      if (!v) continue
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v) ||
        !Number.isFinite(+v) ||
        Math.abs(+v) > Number.MAX_SAFE_INTEGER
      )
        return 'Enter a number for ' + def.label + '.'
      if (!def.signed && +v < 0) return def.label + ' cannot be negative.'
      if (def.whole && !Number.isInteger(+v)) return def.label + ' needs whole numbers.'
    }
    if (min && max && +min > +max) return 'Minimum exceeds maximum for ' + def.label + '.'
  }
  return ''
}
export function within(value: number, min: string, max: string) {
  return (!min || value >= +min) && (!max || value <= +max)
}
// A true result can be known for Any even when another value is absent.
// Changes need a complete observation so a missing field cannot cause an exit.
export function meets<K extends string>(rules: Rule<K>[], value: (field: K) => number | null) {
  let hasAny = false,
    anyMatch = false
  for (const rule of rules) {
    if (!activeRule(rule)) continue
    const v = value(rule.field)
    if (rule.group === 'Any') {
      hasAny = true
      if (v != null && Number.isFinite(v) && within(v, rule.min, rule.max)) anyMatch = true
    } else if (
      v == null ||
      !Number.isFinite(v) ||
      within(v, rule.min, rule.max) !== (rule.group === 'All')
    )
      return false
  }
  return !hasAny || anyMatch
}

export interface Bin {
  lo: number
  hi: number
  count: number
  inside: number
}
export function distribution(values: (number | null)[], min: string, max: string) {
  let lo = Infinity,
    hi = -Infinity,
    eligible = 0
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) continue
    eligible++
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const n = eligible === 0 ? 0 : lo === hi ? 1 : 16
  const bins: Bin[] = Array.from({ length: n }, () => ({
    lo: Infinity,
    hi: -Infinity,
    count: 0,
    inside: 0,
  }))
  // Halve only when the span of two finite endpoints overflows.
  const scale = Number.isFinite(hi - lo) ? 1 : 0.5
  const span = hi * scale - lo * scale
  let peak = 0,
    matched = 0
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) continue
    const bin = bins[n === 1 ? 0 : Math.min(n - 1, Math.floor(((v * scale - lo * scale) / span) * n))]
    bin.lo = Math.min(bin.lo, v)
    bin.hi = Math.max(bin.hi, v)
    peak = Math.max(peak, ++bin.count)
    if (within(v, min, max)) {
      matched++
      bin.inside++
    }
  }
  return { bins, peak, matched, eligible }
}

// Use the observed extrema, including tiny decimals, so a chosen bin always
// contains its endpoints without borrowing a value from a neighboring bin.
export function decimalInput(value: number) {
  return /e/i.test(String(value))
    ? new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 }).format(value)
    : String(value)
}
