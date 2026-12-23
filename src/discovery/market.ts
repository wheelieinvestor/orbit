import type { Quote, Source } from '../../shared/model.ts'
import { indices, isSymbol, names } from '../../shared/symbols.ts'
import { historyDate } from '../../shared/optionHistory.ts'
import { change, percent, valid } from '../lib/format.ts'
import { activeRule, issueFor, meets, parseRules, type Rule } from './criteria.ts'
import {
  stockMetric,
  stockMetrics,
  stockFields,
  providerFields,
  ratioField,
  type StockRow,
  type StockField,
} from './stockMetrics.ts'
import type { Watchlist } from '../lib/store.ts'
import { readSavedStudy, type SavedStudy } from './stockStudySettings.ts'

export interface DiscoveryProps {
  phone: boolean
  quotes: Map<string, Quote>
  universe: string[]
  lists: Watchlist[]
  selected: string
  onSelect: (symbol: string) => void
  onOpen: (symbol: string, tab: 'Charts' | 'Options') => void
  onSaveList: (name: string, symbols: string[]) => boolean
  source: Source
  loading: boolean
  error: string | null
  asOf: number
  closeDate?: string
}

// These are curated workstation categories, not exchange sectors or index membership.
const groups = {
  Semiconductors: 'NVDA AMD AVGO INTC MU ARM TSM AMAT',
  'Platforms & software': 'AAPL MSFT META GOOGL GOOG PLTR CRM ADBE ORCL PANW CRWD SNOW DELL SOUN CSCO',
  'Consumer & media': 'TSLA AMZN NFLX DIS UBER SHOP RBLX BABA WMT COST KO PEP HD NKE',
  'Financials & digital assets': 'JPM GS BAC V MA XYZ PYPL SOFI HOOD COIN MSTR BRK.B',
  'Health, industry & energy': 'LLY JNJ PFE XOM BA CAT RKLB GE',
  Funds: 'RSP SPY QQQ DIA IWM GLD TLT SOXX SMH SOXL TQQQ SQQQ',
  'Sector ETFs': 'XLK XLC XLY XLF XLE XLV XLU XLI XLB XLP XLRE',
}
const groupLookup = new Map(
  Object.entries(groups).flatMap(([group, symbols]) =>
    symbols.split(' ').map((symbol) => [symbol, group] as const),
  ),
)
export const groupOf = (symbol: string) =>
  indices.has(symbol) ? 'Indices' : (groupLookup.get(symbol) ?? 'Other')
export const companyOf = (symbol: string) => names[symbol] ?? symbol

export interface Row {
  symbol: string
  last: number
  delta: number | null
  pct: number | null
  volume: number | null
  spread: number | null
  bid: number | null
  ask: number | null
  lastTime: number | null
}
export type SortKey = keyof Row | StockField
export type SortOrder = { key: SortKey; asc: boolean }
export const columns: Record<keyof Row, string> = {
  symbol: 'Symbol',
  last: 'Last',
  pct: 'Day %',
  delta: 'Change',
  volume: 'Volume',
  bid: 'Bid',
  ask: 'Ask',
  spread: 'Spread %',
  lastTime: 'Trade time',
}

export function coverage(
  props: Pick<DiscoveryProps, 'universe' | 'quotes' | 'lists'>,
  scope: string,
  intersect = '',
  exclude = '',
) {
  const universe = new Set(props.universe.filter(isSymbol))
  const list = scope ? props.lists.find((item) => item.name === scope) : null
  const membership = (name: string) => (name ? props.lists.find((l) => l.name === name)?.symbols : null)
  const inclusion = membership(intersect),
    omission = membership(exclude)
  if (inclusion === undefined || omission === undefined)
    return { rows: [] as StockRow[], total: 0, missingList: true }
  const included = inclusion ? new Set(inclusion) : null
  const omitted = new Set(omission ?? [])
  const candidates = scope ? [...new Set(list?.symbols.filter(isSymbol) ?? [])] : [...universe]
  const targets = candidates.filter((s) => (!included || included.has(s)) && !omitted.has(s))
  const rows: StockRow[] = []
  for (const symbol of targets) {
    const q = props.quotes.get(symbol)
    if (!universe.has(symbol) || !q || q.symbol !== symbol || !valid(q.last) || q.last < 0) continue
    const bid = !q.closeDate && valid(q.bid) && q.bid > 0 ? q.bid : null
    const ask = !q.closeDate && valid(q.ask) && q.ask > 0 ? q.ask : null
    rows.push({
      symbol,
      last: q.last,
      metrics: stockMetrics(q, q.last),
      delta: change(q),
      pct: percent(q),
      volume: valid(q.volume) && q.volume >= 0 ? q.volume : null,
      spread: bid != null && ask != null && ask >= bid ? (200 * (ask - bid)) / (ask + bid) : null,
      bid,
      ask,
      lastTime:
        !q.closeDate && valid(q.lastTime) && q.lastTime > 0 && q.lastTime < 253402300800
          ? q.lastTime
          : null,
    })
  }
  return { rows, total: targets.length, missingList: !!scope && !list }
}

const simpleQuery = {
  scope: '',
  search: '',
  priceMin: '',
  priceMax: '',
  pctMin: '',
  pctMax: '',
  volMin: '',
  spreadMax: '',
}
export const emptyQuery = {
  ...simpleQuery,
  intersect: '',
  exclude: '',
  ratioDate: '',
  rules: [] as Rule<StockField>[],
}
export type Query = typeof emptyQuery
export function usesRatios(q: Query) {
  return q.rules.some((r) => ratioField(r.field) && activeRule(r))
}
export const changeModes = ['Off', 'Added', 'Removed', 'Both'] as const
export type AlertMode = (typeof changeModes)[number]
export type Saved = {
  name: string
  query: Query
  sort: SortOrder
  study?: SavedStudy
  alert?: AlertMode
}
type Scans = { query: Query; sort: SortOrder; saved: Saved[]; manual?: string }
export const stockLimit = 25
export function plainCount(q: Query) {
  return (
    Number(!!(q.priceMin || q.priceMax)) +
    Number(!!(q.pctMin || q.pctMax)) +
    Number(!!q.volMin) +
    Number(!!q.spreadMax)
  )
}
export const initialSort: SortOrder = { key: 'pct', asc: false }
export const presets: Saved[] = [
  { name: 'All symbols', query: emptyQuery, sort: initialSort },
  { name: 'Up 3% or more', query: { ...emptyQuery, pctMin: '3' }, sort: initialSort },
  { name: 'Down 3% or more', query: { ...emptyQuery, pctMax: '-3' }, sort: { key: 'pct', asc: true } },
  {
    name: '10M+ volume',
    query: { ...emptyQuery, volMin: '10000000' },
    sort: { key: 'volume', asc: false },
  },
  {
    name: 'Tight spread ≤ 0.1%',
    query: { ...emptyQuery, spreadMax: '0.1' },
    sort: { key: 'spread', asc: true },
  },
]

function parseQuery(input: unknown): Query | null {
  if (!input || typeof input !== 'object' || Object.hasOwn(input, 'study')) return null
  const raw = input as Partial<Query>
  const result = { ...emptyQuery }
  for (const key of Object.keys(simpleQuery) as Array<keyof typeof simpleQuery>) {
    const value = raw[key]
    if (typeof value !== 'string' || value.length > 64) return null
    result[key] = value
  }
  for (const key of ['intersect', 'exclude'] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || value.length > 64) return null
    result[key] = value
  }
  if (raw.ratioDate !== undefined && raw.ratioDate !== '') {
    if (!historyDate(raw.ratioDate)) return null
    result.ratioDate = raw.ratioDate
  }
  const rules = parseRules(raw.rules, providerFields, stockLimit)
  return rules ? { ...result, rules } : null
}
function parseSort(input: SortOrder | undefined): SortOrder {
  return input &&
    typeof input.key === 'string' &&
    (Object.hasOwn(columns, input.key) || Object.hasOwn(providerFields, input.key)) &&
    typeof input.asc === 'boolean'
    ? { key: input.key, asc: input.asc }
    : initialSort
}

// Legacy quote scans may predate exclusions and nested rules. A manual scan
// is always written with those fields. Missing ones could broaden its scope.
function completeStudyQuery(raw: Query, clean: Query) {
  return (
    Object.keys(raw).length === Object.keys(clean).length &&
    Object.keys(clean).every((key) => Object.hasOwn(raw, key)) &&
    Array.isArray(raw.rules) &&
    raw.rules.every((rule, i) => Object.keys(rule).length === Object.keys(clean.rules[i]).length)
  )
}
export function parseScans(input: unknown): Scans {
  const raw = input as Partial<Scans> | null
  const saved: Saved[] = []
  const known = new Set<string>()
  if (Array.isArray(raw?.saved)) {
    for (const item of raw.saved.slice(0, 24)) {
      if (!item || typeof item.name !== 'string') continue
      const name = item.name.trim().slice(0, 36)
      const query = parseQuery(item.query)
      if (!name || known.has(name.toLowerCase()) || !query || filterError(query)) continue
      const manual = Object.hasOwn(item, 'study')
      if (!manual && name === raw.manual) continue
      const study = manual ? readSavedStudy(item.study) : null
      const sort = parseSort(item.sort)
      if (
        manual &&
        (!study ||
          !completeStudyQuery(item.query, query) ||
          plainCount(query) + query.rules.length >= stockLimit ||
          sort.key !== item.sort?.key ||
          sort.asc !== item.sort?.asc)
      )
        continue
      saved.push({
        name,
        query,
        sort,
        ...(study ? { study } : {}),
        ...(item.alert && !study && !usesRatios(query) && changeModes.includes(item.alert)
          ? { alert: item.alert }
          : {}),
      })
      known.add(name.toLowerCase())
    }
  }
  const active = raw?.manual ? saved.find((item) => item.study && item.name === raw.manual) : undefined
  return {
    query: active?.query ?? parseQuery(raw?.query) ?? emptyQuery,
    sort: active?.sort ?? parseSort(raw?.sort),
    saved,
    ...(raw?.manual !== undefined ? { manual: active?.name ?? '' } : {}),
  }
}

export function filterError(q: Query) {
  for (const k of ['priceMin', 'priceMax', 'pctMin', 'pctMax', 'volMin', 'spreadMax'] as const) {
    const v = q[k]
    if (!v) continue
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v) || !Number.isFinite(+v))
      return 'Enter a numeric limit for each active filter.'
    if (k !== 'pctMin' && k !== 'pctMax' && +v < 0) return 'Only day change can be negative.'
    if (k === 'volMin' && !Number.isInteger(+v)) return 'Volume must be a whole number of shares.'
  }
  if (q.priceMin && q.priceMax && +q.priceMin > +q.priceMax)
    return 'Minimum price exceeds maximum price.'
  if (q.pctMin && q.pctMax && +q.pctMin > +q.pctMax) return 'Minimum change exceeds maximum change.'
  return issueFor(stockFields, q.rules, stockLimit - plainCount(q)) || null
}

// A missing prerequisite is unknown, not evidence a symbol failed its rule.
export function canEvaluate(row: Row, q: Query) {
  return (
    (!(q.pctMin || q.pctMax) || valid(row.pct)) &&
    (!q.volMin || valid(row.volume)) &&
    (!q.spreadMax || valid(row.spread)) &&
    q.rules.every((rule) => !activeRule(rule) || stockMetric(row, rule.field) != null)
  )
}

export function scan(rows: Row[], q: Query, order: SortOrder) {
  if (filterError(q)) return []
  const search = q.search.trim().toUpperCase()
  const lower = (v: number | null, min: string) => !min || (valid(v) && v + 1e-10 >= +min)
  const upper = (v: number | null, max: string) => !max || (valid(v) && v - 1e-10 <= +max)
  return rows
    .filter(
      (row) =>
        (!search ||
          row.symbol.includes(search) ||
          companyOf(row.symbol).toUpperCase().includes(search)) &&
        lower(row.last, q.priceMin) &&
        upper(row.last, q.priceMax) &&
        lower(row.pct, q.pctMin) &&
        upper(row.pct, q.pctMax) &&
        lower(row.volume, q.volMin) &&
        upper(row.spread, q.spreadMax) &&
        meets(q.rules, (field) => stockMetric(row, field)),
    )
    .sort((a, b) => {
      const x =
          order.key === 'lastTime' || order.key === 'symbol' ? a[order.key] : stockMetric(a, order.key),
        y = order.key === 'lastTime' || order.key === 'symbol' ? b[order.key] : stockMetric(b, order.key)
      if (x === y) return a.symbol.localeCompare(b.symbol)
      if (x === null || y === null) return x === null ? 1 : -1
      return (x < y ? -1 : 1) * (order.asc ? 1 : -1)
    })
}

// Stale updates cannot create a crossing, including a revised match on an
// unchanged timestamp that would otherwise look like an exit on the next tick.
export function canCompare(previous: number[], current: number[], changed: boolean) {
  return (
    previous.length === current.length &&
    current.every((v, i) => v >= previous[i]) &&
    (!changed || current.some((v, i) => v > previous[i]))
  )
}

export interface Membership {
  rule: string
  at: number
  checked: Set<string>
  matches: Set<string>
  entered: Map<string, number>
  times?: Map<string, number[]>
}
export function observe(
  previous: Membership | null,
  rule: string,
  at: number,
  covered: string[],
  matching: string[],
  times?: Map<string, number[]>,
): Membership {
  const baseline = previous?.rule === rule && at - previous.at <= 90 ? previous : null
  if (baseline && at <= baseline.at) return baseline
  const checked = new Set(covered)
  const matches = new Set(matching)
  if (times && baseline?.times)
    for (const symbol of checked) {
      const prior = baseline.times.get(symbol)
      if (
        prior &&
        !canCompare(prior, times.get(symbol) ?? [], baseline.matches.has(symbol) !== matches.has(symbol))
      )
        checked.delete(symbol)
    }
  const entered = new Map<string, number>()
  for (const symbol of matching) {
    if (!checked.has(symbol) || !baseline?.checked.has(symbol)) continue
    const since = baseline.matches.has(symbol) ? baseline.entered.get(symbol) : at
    if (since && at - since < 90) entered.set(symbol, since)
  }
  return { rule, at, checked, matches, entered, ...(times ? { times } : {}) }
}
