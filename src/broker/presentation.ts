import type { PaperDraft, PaperOrder } from './engine.ts'
import { isTrailing, isStopLimit, SET_LABELS } from './engine.ts'
import { shareValue, timestamp, unitPrice } from '../lib/format.ts'
import { describeRules } from './rules.ts'

export const orderNames: Record<PaperDraft['type'], string> = {
  market: 'Market',
  limit: 'Limit',
  stop: 'Stop',
  'stop-limit': 'Stop limit',
  trailing: 'Trailing stop',
  'trailing-limit': 'Trailing stop limit',
  oco: 'OCO exit',
}

export function trailLabel(order: PaperDraft) {
  return order.trailUnit === 'percent' ? order.trailAmount + '%' : shareValue(order.trailAmount)
}

export function ticketDetail(draft: PaperDraft, stop?: number, initialLimit?: number) {
  if (draft.rules) return describeRules(draft.rules)
  const buy = draft.side === 'buy'
  const trigger = buy ? 'ask reaches or exceeds' : 'bid reaches or falls below'
  const price = shareValue(stop)
  const limit = shareValue(draft.limitPrice)
  if (draft.type === 'oco')
    return (
      'Sell once at a bid of ' +
      limit +
      ' or higher, or sell at market if the bid falls to ' +
      price +
      ' or below. Either exit cancels the other.'
    )
  if (draft.type === 'stop-limit')
    return (
      'When the ' +
      trigger +
      ' ' +
      price +
      ', the ' +
      limit +
      ' limit becomes active. It may stay unfilled.'
    )
  if (isTrailing(draft))
    return (
      'The stop follows the ' +
      (buy ? 'lowest ask' : 'highest bid') +
      ' by ' +
      trailLabel(draft) +
      '. Initial stop ' +
      price +
      (draft.type === 'trailing-limit'
        ? '. The limit starts at ' +
          shareValue(initialLimit) +
          ' and follows the stop until triggered. A gap can leave it unfilled.'
        : '. A trigger submits a simulated market ' + draft.side + '.')
    )
  if (draft.type === 'stop')
    return 'When the ' + trigger + ' ' + price + ', this becomes a market order.'
  return 'This order will wait locally for a matching quote.'
}

export function paperPrices(o: PaperOrder) {
  if (o.type === 'market' && o.fillPrice == null) return 'Market'
  if (o.type === 'oco') return 'Target ' + unitPrice(o.limitPrice) + ' · Stop ' + unitPrice(o.stopPrice)
  if (o.type === 'stop-limit')
    return 'Stop ' + unitPrice(o.stopPrice) + ' · Limit ' + unitPrice(o.limitPrice)
  if (o.type === 'trailing') return trailLabel(o) + ' · Stop ' + unitPrice(o.stopPrice)
  if (o.type === 'trailing-limit')
    return trailLabel(o) + ' · Stop ' + unitPrice(o.stopPrice) + ' · Limit ' + unitPrice(o.limitPrice)
  if (o.type === 'stop') return 'Stop ' + unitPrice(o.stopPrice)
  return unitPrice(o.fillPrice ?? o.limitPrice)
}

export function paperStatus(o: PaperOrder) {
  if (o.cancelReason) return 'canceled · ' + o.cancelReason
  if (o.status === 'queued' && o.batch)
    return o.batch.eligibleAt !== undefined
      ? 'queued · waiting for fresh quote'
      : 'queued · after row ' + (o.batch.mode === 'all' ? 1 : o.batch.index - 1)
  if (o.status === 'working' && o.rules)
    return o.triggeredAt == null ? 'working · waiting for rules' : 'working · limit active'
  if (o.status === 'working' && isStopLimit(o) && o.triggeredAt != null) return 'working · limit active'
  if (o.filledLeg)
    return 'filled · ' + o.filledLeg + ' · ' + (o.filledLeg === 'stop' ? 'target' : 'stop') + ' canceled'
  return o.status
}

export function orderSetLabel(o: PaperOrder) {
  return o.batch
    ? SET_LABELS[o.batch.mode] +
        ' · ' +
        o.batch.index +
        '/' +
        o.batch.count +
        ' · ' +
        o.batch.id.slice(0, 8)
    : ''
}

export function orderTimes(o: PaperOrder) {
  const parts = ['Created ' + timestamp(o.createdAt)]
  if (o.batch) parts.push(orderSetLabel(o))
  if (o.batch?.eligibleAt !== undefined) parts.push('Eligible ' + timestamp(o.batch.eligibleAt))
  if (o.rules) parts.push(describeRules(o.rules))
  if (o.parentId) parts.push('Triggered by entry ' + o.parentId.slice(0, 8))
  if (o.replaces) parts.push('Replaces ' + o.replaces.slice(0, 8))
  if (o.trailAnchor != null)
    parts.push((o.side === 'buy' ? 'Lowest ask ' : 'Highest bid ') + shareValue(o.trailAnchor))
  if (o.triggeredAt != null) parts.push('Triggered ' + timestamp(o.triggeredAt))
  if (o.lastQuoteAt != null) parts.push('Quote ' + timestamp(o.lastQuoteAt))
  return parts.join(' · ')
}
