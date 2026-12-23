import { isSymbol } from '../../shared/symbols.ts'
import type { PaperOrder } from '../broker/engine.ts'
import type { JournalEntry } from '../journal/state.ts'
import { fields, alertValue } from '../journal/state.ts'
import type { StudyNotice } from '../strategy/alertRules.ts'
import type { OptionLot } from '../options/paper.ts'
import { shareValue, unitPrice } from '../lib/format.ts'

export const categories = ['Orders', 'Options', 'Alerts', 'Studies', 'System'] as const
export type MessageType = (typeof categories)[number]
export type DeskEvent = { id: string; category: MessageType; symbol?: string; text: string; at?: number }
export type Delivered = DeskEvent & { received: number; read: boolean }
export const day = 86_400_000
export const capacity = 250

export function orderEvent(o: PaperOrder): DeskEvent {
  const action =
    o.status === 'filled'
      ? 'Filled'
      : o.status === 'canceled'
        ? 'Canceled'
        : o.status === 'queued'
          ? o.batch?.eligibleAt !== undefined
            ? 'Awaiting quote'
            : 'Queued'
          : o.triggeredAt
            ? 'Triggered'
            : o.replaces
              ? 'Replaced'
              : 'Working'
  const price = o.fillPrice ?? o.limitPrice ?? o.stopPrice
  return {
    id: 'order/' + o.id + '/' + action,
    category: 'Orders',
    symbol: o.symbol,
    at: o.updatedAt,
    text:
      action +
      ' · Paper ' +
      o.side +
      ' ' +
      o.quantity +
      ' ' +
      o.symbol +
      ' · ' +
      o.type +
      (price != null ? ' · ' + shareValue(price) : '') +
      (o.cancelReason ? ' · ' + o.cancelReason : ''),
  }
}

export function messagesFor(
  orders: PaperOrder[],
  lots: OptionLot[],
  alerts: JournalEntry[],
  studies: StudyNotice[],
): DeskEvent[] {
  return [
    ...orders.map(orderEvent),
    ...lots.map((l): DeskEvent => ({
      id: 'option/' + l.id + (l.exit ? '/closed' : '/opened'),
      category: 'Options',
      symbol: l.underlying,
      at: l.exit?.at ?? l.opened,
      text:
        (l.exit ? 'Closed' : 'Opened') +
        ' · Paper ' +
        l.underlying +
        ' · ' +
        l.expiry +
        ' · ' +
        l.legs.length +
        (l.legs.length === 1 ? ' leg' : ' legs'),
    })),
    ...alerts.map((e): DeskEvent => ({
      id: 'alert/' + e.id,
      category: 'Alerts',
      symbol: e.symbol,
      at: e.quoteTime,
      text:
        e.symbol +
        ' · ' +
        (e.drawing ?? fields[e.field ?? 'last']) +
        ' ' +
        alertValue(e.price, e.field) +
        ' · ' +
        e.direction +
        ' ' +
        alertValue(e.threshold, e.field),
    })),
    ...studies.map((e): DeskEvent => ({
      id: 'study/' + e.key,
      category: 'Studies',
      symbol: e.symbol,
      at: e.time,
      text:
        e.side === 'condition'
          ? e.symbol + ' · ' + e.interval + ' · Alert · ' + e.title
          : e.symbol +
            ' · ' +
            e.interval +
            ' · ' +
            e.title +
            ' ' +
            unitPrice(e.value) +
            ' crossed ' +
            e.side +
            ' ' +
            unitPrice(e.threshold),
    })),
  ]
}

export function readArchive(input: unknown, now = Date.now()): Delivered[] {
  if (!Array.isArray(input)) return []
  const result: Delivered[] = []
  const ids = new Set<string>()
  for (const v of input.slice(0, capacity)) {
    if (
      !v ||
      typeof v !== 'object' ||
      !categories.includes(v.category) ||
      typeof v.id !== 'string' ||
      !v.id ||
      v.id.length > 300 ||
      ids.has(v.id) ||
      typeof v.text !== 'string' ||
      !v.text.trim() ||
      v.text.length > 300 ||
      !Number.isSafeInteger(v.received) ||
      v.received > now ||
      v.received <= now - day ||
      (v.symbol !== undefined && !isSymbol(v.symbol)) ||
      (v.at !== undefined && (!Number.isSafeInteger(v.at) || v.at <= 0 || v.at > 1e11))
    )
      continue
    ids.add(v.id)
    result.push({
      id: v.id,
      text: v.text,
      category: v.category,
      at: v.at,
      symbol: v.symbol,
      received: v.received,
      read: v.read === true,
    })
  }
  return result.sort((a, b) => b.received - a.received)
}
export function receive(archive: Delivered[], updates: DeskEvent[], now: number) {
  const seen = new Set(archive.map((m) => m.id))
  const arrivals = updates
    .filter((e) => !seen.has(e.id))
    .map((m) => ({ ...m, text: m.text.slice(0, 300), received: now, read: false }))
  return readArchive([...arrivals, ...archive], now)
}
export function matchMessages(
  items: Delivered[],
  category: MessageType | 'All',
  term: string,
  unread: boolean,
) {
  const q = term.trim().toLowerCase()
  return items.filter(
    (m) =>
      (category === 'All' || m.category === category) &&
      (!unread || !m.read) &&
      (!q || [m.text, m.category, m.symbol].some((v) => v?.toLowerCase().includes(q))),
  )
}
function csvField(value: string) {
  const line = value.replace(/\p{Cc}/gu, ' ')
  const cell = /^\s*[=+@-]/.test(line) ? "'" + line : line
  return '"' + cell.replaceAll('"', '""') + '"'
}
export function toMessageCsv(items: Delivered[]) {
  return (
    [
      'Received UTC,Market timestamp UTC,Category,Symbol,Message',
      ...items.map((item) =>
        [
          new Date(item.received).toISOString(),
          item.at ? new Date(item.at * 1000).toISOString() : '',
          item.category,
          item.symbol ?? '',
          item.text,
        ]
          .map(csvField)
          .join(','),
      ),
    ].join('\r\n') + '\r\n'
  )
}
