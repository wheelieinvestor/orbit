import { isSymbol } from '../../shared/symbols.ts'
import { parseRules } from '../discovery/criteria.ts'
import {
  deferred,
  derivativeFields,
  derivativeIssue,
  fields,
  parseSymbols,
  planIssue,
  twoRights,
  type ScanFamily,
  type Search,
  type Sort,
  type SortField,
} from './derivativeScan.ts'

export type DerivativeSettings = {
  family: ScanFamily
  scope: string
  custom: string
  selection: string
  date: string
  minDte: string
  maxDte: string
  steps: number
  body: number
  filter: Search
  sort: Sort
}
export type Template = { name: string; setup: DerivativeSettings }
export const savedLimit = 24

// Store controls only. Never serialize a connected scanner's data or candidate rows.
export function parseSetup(
  v: DerivativeSettings | undefined,
  single: boolean,
): DerivativeSettings | null {
  if (!v || typeof v !== 'object') return null
  const { family, scope, custom, selection, date, minDte, maxDte, steps, body, filter, sort } = v
  const all = family === 'All'
  const pair = deferred(family)
  if (
    typeof family !== 'string' ||
    (family === 'Single') !== single ||
    typeof scope !== 'string' ||
    !(scope === 'symbol' || scope === 'custom' || /^list:.{1,64}$/.test(scope)) ||
    typeof custom !== 'string' ||
    custom.length > 800 ||
    typeof date !== 'string' ||
    typeof minDte !== 'string' ||
    typeof maxDte !== 'string' ||
    !['1', '2', '3', 'date'].includes(selection) ||
    !filter ||
    !sort ||
    typeof sort.desc !== 'boolean' ||
    ![
      'symbol',
      'expiry',
      'low',
      'spot',
      'bid',
      'ask',
      'premium',
      'volume',
      'oi',
      'ratio',
      'wide',
      'delta',
      'iv',
      'gain',
      'loss',
      'time',
      'gamma',
      'theta',
      'vega',
    ].includes(sort.field)
  )
    return null
  const exact = selection === 'date'
  if ((exact && !date) || (!exact && (!/^\d{1,4}$/.test(minDte) || !/^\d{1,4}$/.test(maxDte))))
    return null
  const symbols = scope === 'custom' ? parseSymbols(custom) : ['SPY']
  if (
    !symbols.every(isSymbol) ||
    planIssue({
      symbols,
      source: 'demo',
      family,
      steps,
      body,
      date: exact ? date : '',
      minDte: +minDte,
      maxDte: +maxDte,
      count: pair || all ? 2 : exact ? 1 : +selection,
    })
  )
    return null
  if (
    !['all', 'call', 'put'].includes(filter.side) ||
    !['all', 'credit', 'debit'].includes(filter.cash) ||
    !['all', 'ITM', 'OTM', 'ATM'].includes(filter.money) ||
    typeof filter.text !== 'string' ||
    filter.text.length > 15 ||
    (twoRights(family) && filter.side !== 'all') ||
    (single ? filter.cash !== 'all' : filter.money !== 'all') ||
    !filter.limits ||
    Array.isArray(filter.limits) ||
    typeof filter.limits !== 'object'
  )
    return null
  const limits: Search['limits'] = {}
  for (const [k, val] of Object.entries(filter.limits)) {
    if (!Object.hasOwn(fields, k) || typeof val !== 'string' || val.length > 16) return null
    if (
      (['iv', 'ratio'].includes(k) && !single) ||
      (k === 'minGain' && single) ||
      (pair && ['maxLoss', 'minGain'].includes(k))
    )
      return null
    if (val) limits[k as keyof typeof fields] = val
  }
  const rules = parseRules(filter.rules, derivativeFields, single ? 25 : 8)
  if (!rules) return null
  const search: Search = {
    side: filter.side,
    cash: filter.cash,
    money: filter.money,
    text: filter.text,
    limits,
    rules,
  }
  if (derivativeIssue(search, family)) return null
  return {
    family,
    scope,
    custom: scope === 'custom' ? symbols.join(', ') : '',
    selection: exact ? 'date' : pair || all ? '1' : selection,
    date: exact ? date : '',
    minDte: exact ? '0' : minDte,
    maxDte: exact ? '60' : maxDte,
    steps,
    body,
    filter: search,
    sort: { field: sort.field as SortField, desc: sort.desc },
  }
}
export function readTemplates(value: unknown, single: boolean) {
  const result: Template[] = []
  if (Array.isArray(value)) {
    const seen = new Set<string>()
    for (const item of value.slice(0, savedLimit)) {
      if (
        typeof item?.name !== 'string' ||
        !item.name.trim() ||
        item.name.length > 36 ||
        seen.has(item.name.trim().toLowerCase())
      )
        continue
      const setup = parseSetup(item.setup, single)
      if (setup) {
        const name = item.name.trim()
        seen.add(name.toLowerCase())
        result.push({ name, setup })
      }
    }
  }
  return result
}
