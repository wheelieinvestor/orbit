import { sessionLabel, tradingDay } from '../../shared/sessions.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { shareValue } from '../lib/format.ts'

export interface PriceCondition {
  symbol: string
  method: 'bid' | 'ask' | 'mark'
  comparison: 'gte' | 'lte'
  threshold: number
}
export interface ConditionGroup {
  join: 'any' | 'all'
  conditions: PriceCondition[]
}
export interface OrderRules extends ConditionGroup {
  submitAt?: number
  cancelAt?: number
  cancelWhen?: ConditionGroup
}

const et = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
export const easternInput = (t: number) => tradingDay(t) + 'T' + et.format(t * 1000)
export const ruleTime = (t: number) => easternInput(t).replace('T', ' ') + ' ET'

// datetime-local carries no zone. Only accept an unambiguous round trip through
// New York, independent of the browser's zone, including the two DST weekends.
export function parseEastern(text: string) {
  if (!/^202[6-8]-\d\d-\d\dT\d\d:\d\d$/.test(text)) return null
  const wall = Date.parse(text + 'Z') / 1000
  if (!Number.isFinite(wall)) return null
  const candidates = [wall + 4 * 3600, wall + 5 * 3600].filter((t) => easternInput(t) === text)
  return candidates.length === 1 ? candidates[0] : null
}

function validTime(t: number) {
  return Number.isSafeInteger(t) && t > 0 && t < 10_000_000_000 && parseEastern(easternInput(t)) === t
}

export function ruleIssue(rules: OrderRules, asOf?: number, tif?: 'day' | 'gtc') {
  if (
    !rules ||
    typeof rules !== 'object' ||
    Object.keys(rules).some(
      (key) => !['conditions', 'join', 'submitAt', 'cancelAt', 'cancelWhen'].includes(key),
    )
  )
    return 'Check your order rules.'
  const { submitAt, cancelAt, conditions, cancelWhen } = rules
  const submitIssue = groupIssue(rules)
  if (submitIssue) return submitIssue
  if (cancelWhen !== undefined) {
    if (!cancelWhen || Object.keys(cancelWhen).some((key) => key !== 'join' && key !== 'conditions'))
      return 'Check the cancellation conditions.'
    const cancelIssue = groupIssue(cancelWhen)
    if (cancelIssue) return cancelIssue
    if (!cancelWhen.conditions.length) return 'Add a cancellation condition.'
  }
  if (submitAt === undefined && cancelAt === undefined && !conditions.length && !cancelWhen)
    return 'Choose a time or add a price condition.'
  for (const t of [submitAt, cancelAt]) {
    if (t === undefined) continue
    if (!validTime(t)) return 'Enter a unique New York date and minute in 2026–2028.'
    if (asOf !== undefined && t <= asOf) return 'Set both enabled times after the current feed time.'
  }
  if (submitAt !== undefined) {
    if (sessionLabel(submitAt) !== 'Regular hours')
      return 'Choose a submit time during regular market hours.'
    if (cancelAt !== undefined && cancelAt <= submitAt) return 'Cancel at must be later than Submit at.'
  }
  if (
    asOf !== undefined &&
    tif === 'day' &&
    ((submitAt !== undefined && tradingDay(asOf) !== tradingDay(submitAt)) ||
      (cancelAt !== undefined &&
        (tradingDay(asOf) !== tradingDay(cancelAt) || sessionLabel(cancelAt - 1) !== 'Regular hours')))
  )
    return 'DAY rules must fit in today’s session. Choose GTC for later times.'
  return null
}

function groupIssue({ conditions, join }: ConditionGroup) {
  if (!Array.isArray(conditions) || conditions.length > 2 || !['all', 'any'].includes(join))
    return 'Choose Any or All and up to two price conditions.'
  for (const row of conditions) {
    if (!row || !isSymbol(row.symbol) || indices.has(row.symbol))
      return 'Select a stock or ETF for each condition.'
    if (
      Object.keys(row).some((key) => !['symbol', 'method', 'comparison', 'threshold'].includes(key)) ||
      !['bid', 'ask', 'mark'].includes(row.method) ||
      !['gte', 'lte'].includes(row.comparison)
    )
      return 'Choose a quote method and comparison.'
    const price = row.threshold
    if (
      typeof price !== 'number' ||
      !(price > 0 && price < 1e8) ||
      Math.round(price * 1e4) / 1e4 !== price
    )
      return 'Enter a positive threshold with up to four decimal places.'
  }
  const [a, b] = conditions
  if (b && a.symbol === b.symbol && a.method === b.method) {
    if (a.comparison === b.comparison && a.threshold === b.threshold)
      return 'These conditions are identical.'
    if (
      join === 'all' &&
      a.comparison !== b.comparison &&
      (a.comparison === 'gte' ? a.threshold > b.threshold : b.threshold > a.threshold)
    )
      return 'These thresholds cannot both be true.'
  }
  return null
}

export function copyRules({ submitAt, cancelAt, cancelWhen, ...submit }: OrderRules): OrderRules {
  return {
    ...(submitAt !== undefined ? { submitAt } : {}),
    ...(cancelAt !== undefined ? { cancelAt } : {}),
    ...copyGroup(submit),
    ...(cancelWhen ? { cancelWhen: copyGroup(cancelWhen) } : {}),
  }
}

function copyGroup({ join, conditions }: ConditionGroup): ConditionGroup {
  return {
    join: conditions.length < 2 ? 'any' : join,
    conditions: conditions.map(({ symbol, method, comparison, threshold }) => ({
      symbol,
      method,
      comparison,
      threshold,
    })),
  }
}

export const matchesCondition = (row: PriceCondition, price: number) =>
  row.comparison === 'gte' ? price >= row.threshold : price <= row.threshold

function describeGroup({ join, conditions }: ConditionGroup) {
  return conditions
    .map(
      (row) =>
        row.symbol +
        ' ' +
        row.method.toUpperCase() +
        (row.comparison === 'gte' ? ' ≥ ' : ' ≤ ') +
        shareValue(row.threshold),
    )
    .join(join === 'all' ? ' AND ' : ' OR ')
}

export function describeRules({ submitAt, cancelAt, cancelWhen, ...submit }: OrderRules) {
  const parts = []
  if (submitAt) parts.push((submit.conditions.length ? 'From ' : 'Submit at ') + ruleTime(submitAt))
  if (submit.conditions.length) parts.push('Submit when ' + describeGroup(submit))
  if (cancelWhen) parts.push('Cancel when ' + describeGroup(cancelWhen))
  if (cancelAt) parts.push('Cancel at ' + ruleTime(cancelAt))
  return parts.join(' · ')
}
