import type { Quote, Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { fillKey, parseFill, type PaperFill } from './paperFill.ts'

export const MAX_ACTIVE_SYMBOLS = 20
export const MAX_ALERTS = 100
export const MAX_ENTRIES = 150
export const MAX_NOTES = 250
export const MAX_TEXT = 1200
export const MAX_AGE = 60

export type Direction = 'above' | 'below'
export const fields = {
  last: 'Last',
  bid: 'Bid',
  ask: 'Ask',
  spread: 'Bid/ask spread',
  change: 'Day change',
  volume: 'Volume',
} as const
export type AlertField = keyof typeof fields
const validField = (v: unknown): v is AlertField | undefined =>
  v === undefined || (typeof v === 'string' && Object.hasOwn(fields, v))
export interface AlertRule {
  field?: AlertField
  repeat?: boolean
  latched?: boolean
  transitionTime?: number
  id: string
  symbol: string
  direction: Direction
  threshold: number
  enabled: boolean
  triggeredAt: number | null
  revision: number
}
export interface JournalEntry {
  drawing?: string
  drawingNote?: string
  field?: AlertField
  id: string
  alertId: string
  symbol: string
  direction: Direction
  threshold: number
  price: number
  at: number
  quoteTime: number
  read: boolean
}
export interface Note {
  id: string
  symbol: string
  text: string
  createdAt: number
  editedAt: number | null
  fill?: PaperFill
}

export interface JournalState {
  alerts: AlertRule[]
  entries: JournalEntry[]
  notes: Note[]
}

type Operation = { state: JournalState; error?: string }
export function blank(): JournalState {
  return { alerts: [], entries: [], notes: [] }
}

const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,96}$/.test(v)
const validDirection = (v: unknown): v is Direction => v === 'above' || v === 'below'
const price = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9
export function validThreshold(v: unknown, field: AlertField = 'last'): v is number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false
  if (field === 'change') return v >= -100 && v < 1e9
  if (field === 'volume') return Number.isSafeInteger(v) && v >= 0
  return price(v) || (field === 'spread' && v === 0)
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 4,
})
export const alertValue = (v: number, field: AlertField = 'last') =>
  field === 'volume'
    ? v.toLocaleString('en-US')
    : field === 'change'
      ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) + '%'
      : dollars.format(v)
const time = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e11
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const validText = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_TEXT && !!v.trim()
const drawingText = (v: unknown): v is string =>
  validText(v) && v.length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(v)
export function getSymbols(alerts: AlertRule[]) {
  return [...new Set(alerts.filter((r) => r.enabled).map((r) => r.symbol))].slice(0, MAX_ACTIVE_SYMBOLS)
}

export function parseJournal(data: unknown, source?: Source) {
  const state = blank()
  if (!object(data)) return state
  const alertIds = new Set<string>(),
    entryIds = new Set<string>(),
    noteIds = new Set<string>()
  if (Array.isArray(data.alerts))
    for (const r of data.alerts.slice(0, MAX_ALERTS)) {
      if (
        !object(r) ||
        !validId(r.id) ||
        alertIds.has(r.id) ||
        !isSymbol(r.symbol) ||
        !validDirection(r.direction) ||
        !validField(r.field) ||
        !validThreshold(r.threshold, r.field) ||
        (r.repeat !== undefined && typeof r.repeat !== 'boolean') ||
        ((r.latched !== undefined || r.transitionTime !== undefined) &&
          (!r.repeat || typeof r.latched !== 'boolean' || !time(r.transitionTime))) ||
        typeof r.enabled !== 'boolean' ||
        (r.triggeredAt !== null && !time(r.triggeredAt)) ||
        (r.enabled && r.triggeredAt !== null) ||
        typeof r.revision !== 'number' ||
        !Number.isSafeInteger(r.revision) ||
        r.revision < 0 ||
        r.revision >= 1e9
      )
        continue
      alertIds.add(r.id)
      const enabled = r.enabled && !checkActive(state, r.symbol, r.direction, r.threshold, r.field)
      state.alerts.push({
        id: r.id,
        ...(r.field ? { field: r.field } : {}),
        ...(r.repeat ? { repeat: true } : {}),
        ...(time(r.transitionTime) ? { latched: !!r.latched, transitionTime: r.transitionTime } : {}),
        symbol: r.symbol,
        direction: r.direction,
        threshold: r.threshold,
        enabled,
        triggeredAt: r.triggeredAt,
        revision: r.revision,
      })
    }
  if (Array.isArray(data.entries))
    for (const e of data.entries.slice(0, MAX_ENTRIES)) {
      if (
        !object(e) ||
        !validId(e.id) ||
        entryIds.has(e.id) ||
        !validId(e.alertId) ||
        !isSymbol(e.symbol) ||
        !validDirection(e.direction) ||
        !validField(e.field) ||
        !validThreshold(e.threshold, e.field) ||
        !validThreshold(e.price, e.field) ||
        !time(e.at) ||
        !time(e.quoteTime) ||
        typeof e.read !== 'boolean'
      )
        continue
      entryIds.add(e.id)
      const drawing = e.field === undefined && drawingText(e.drawing) ? e.drawing : undefined
      state.entries.push({
        id: e.id,
        ...(drawing ? { drawing } : {}),
        ...(drawing && drawingText(e.drawingNote) ? { drawingNote: e.drawingNote } : {}),
        ...(e.field ? { field: e.field } : {}),
        alertId: e.alertId,
        symbol: e.symbol,
        direction: e.direction,
        threshold: e.threshold,
        price: e.price,
        at: e.at,
        quoteTime: e.quoteTime,
        read: e.read,
      })
    }
  if (Array.isArray(data.notes))
    for (const n of data.notes.slice(0, MAX_NOTES)) {
      if (
        !object(n) ||
        !validId(n.id) ||
        noteIds.has(n.id) ||
        !isSymbol(n.symbol) ||
        !validText(n.text) ||
        !time(n.createdAt) ||
        (n.editedAt !== null && !time(n.editedAt))
      )
        continue
      const fill = parseFill(n.fill, source)
      if (n.fill !== undefined && (!fill || n.symbol !== fill.symbol)) continue
      noteIds.add(n.id)
      state.notes.push({
        id: n.id,
        symbol: n.symbol,
        text: n.text,
        createdAt: n.createdAt,
        editedAt: n.editedAt,
        ...(fill ? { fill } : {}),
      })
    }
  return state
}

// A chart supplies a completed observation. Do not add a subscription or
// convert a moving line to a standing fixed-price rule.
export function recordDrawing(state: JournalState, input: JournalEntry): Operation {
  if (state.entries.some((entry) => entry.id === input.id)) return { state }
  const [event] = parseJournal({ entries: [input] }).entries
  if (
    !event?.drawing ||
    event.quoteTime > event.at ||
    event.at - event.quoteTime > MAX_AGE ||
    !matches(event.direction, event.price, event.threshold)
  )
    return { state }
  return { state: { ...state, entries: [event, ...state.entries].slice(0, MAX_ENTRIES) } }
}

function checkActive(
  s: JournalState,
  symbol: string,
  direction: Direction,
  threshold: number,
  field: AlertField = 'last',
) {
  if (
    !isSymbol(symbol) ||
    !validDirection(direction) ||
    !validField(field) ||
    !validThreshold(threshold, field)
  )
    return 'Enter a valid symbol, condition and threshold.'
  const active = getSymbols(s.alerts)
  if (!active.includes(symbol) && active.length >= MAX_ACTIVE_SYMBOLS)
    return 'Pause a symbol first. Up to 20 symbols can be monitored.'
  if (
    s.alerts.some(
      (r) =>
        r.enabled &&
        r.symbol === symbol &&
        r.direction === direction &&
        r.threshold === threshold &&
        (r.field ?? 'last') === field,
    )
  ) {
    return 'This alert is already active.'
  }
  return ''
}

export function newAlert(
  state: JournalState,
  id: string,
  symbol: string,
  direction: Direction,
  threshold: number,
  field: AlertField = 'last',
  repeat = false,
): Operation {
  const error = checkActive(state, symbol, direction, threshold, field)
  if (error) return { state, error }
  if (state.alerts.length >= MAX_ALERTS)
    return { state, error: 'Rule limit reached. Remove a rule first.' }
  if (!validId(id) || state.alerts.some((a) => a.id === id))
    return { state, error: 'Could not create an alert. Try again.' }
  const rule: AlertRule = {
    ...(field !== 'last' ? { field } : {}),
    ...(repeat ? { repeat: true } : {}),
    id,
    symbol,
    direction,
    threshold,
    enabled: true,
    triggeredAt: null,
    revision: 0,
  }
  return { state: { ...state, alerts: [rule, ...state.alerts] } }
}

export function enable(state: JournalState, id: string, enabled: boolean): Operation {
  const found = state.alerts.find((r) => r.id === id)
  if (!found || found.enabled === enabled) return { state }
  if (enabled) {
    const error = checkActive(state, found.symbol, found.direction, found.threshold, found.field)
    if (error) return { state, error }
  }
  const alerts = state.alerts.map((a) =>
    a.id === id
      ? {
          ...a,
          latched: undefined,
          transitionTime: undefined,
          enabled,
          triggeredAt: null,
          revision: a.revision + 1,
        }
      : a,
  )
  return { state: { ...state, alerts } }
}

export function removeAlert(state: JournalState, id: string): Operation {
  return { state: { ...state, alerts: state.alerts.filter((a) => a.id !== id) } }
}

export function checkQuote(
  q: Quote | undefined | null,
  symbol: string,
  asOf: number,
  field: AlertField = 'last',
) {
  if (!q || q.symbol !== symbol || q.closeDate || !time(asOf) || !validField(field)) return null
  const recent = (stamp: number | null): stamp is number =>
    time(stamp) && stamp <= asOf && asOf - stamp <= MAX_AGE
  if (field === 'bid' || field === 'ask') {
    const value = q[field],
      stamp = field === 'bid' ? q.bidTime : q.askTime
    return price(value) && recent(stamp) ? { last: value, time: stamp } : null
  }
  if (field === 'spread') {
    if (!price(q.bid) || !price(q.ask) || q.bid > q.ask || !recent(q.bidTime) || !recent(q.askTime))
      return null
    return { last: Number((q.ask - q.bid).toFixed(8)), time: Math.max(q.bidTime, q.askTime) }
  }
  if (!price(q.last) || !recent(q.lastTime)) return null
  // Volume and day change share the most recent trade timestamp on this feed.
  const value =
    field === 'volume'
      ? q.volume
      : field === 'change'
        ? price(q.previousClose)
          ? Number((((q.last - q.previousClose) / q.previousClose) * 100).toFixed(8))
          : null
        : q.last
  return validThreshold(value, field) ? { last: value, time: q.lastTime } : null
}
export function matches(direction: Direction, last: number, threshold: number) {
  return direction === 'above' ? last >= threshold : last <= threshold
}

/** One local observation per arming. Missing intervals are not backfilled. */
export function observe(
  state: JournalState,
  quotes: ReadonlyMap<string, Quote>,
  asOf: number,
  available: boolean,
): Operation {
  if (!available) return { state }
  const events: JournalEntry[] = []
  const alerts = state.alerts.map((rule) => {
    if (!rule.enabled) return rule
    const tick = checkQuote(quotes.get(rule.symbol), rule.symbol, asOf, rule.field)
    if (!tick || (rule.transitionTime !== undefined && tick.time <= rule.transitionTime)) return rule
    const hit = matches(rule.direction, tick.last, rule.threshold)
    if (rule.latched) return hit ? rule : { ...rule, latched: false, transitionTime: tick.time }
    if (!hit) return rule
    const { id: alertId, symbol, direction, threshold, revision } = rule
    const id = alertId + '.' + revision
    if (!state.entries.some((e) => e.id === id))
      events.push({
        ...(rule.field ? { field: rule.field } : {}),
        id,
        alertId,
        symbol,
        direction,
        threshold,
        price: tick.last,
        at: asOf,
        quoteTime: tick.time,
        read: false,
      })
    if (rule.repeat) return { ...rule, latched: true, transitionTime: tick.time, revision: revision + 1 }
    return { ...rule, enabled: false, triggeredAt: asOf }
  })
  if (!events.length && alerts.every((a, i) => a === state.alerts[i])) return { state }
  return { state: { ...state, alerts, entries: [...events, ...state.entries].slice(0, MAX_ENTRIES) } }
}
export function markObserved(state: JournalState): Operation {
  if (!state.entries.some((e) => !e.read)) return { state }
  return { state: { ...state, entries: state.entries.map((e) => (e.read ? e : { ...e, read: true })) } }
}
export function removeEntry(state: JournalState, id: string): Operation {
  return { state: { ...state, entries: state.entries.filter((e) => e.id !== id) } }
}
// Check the version the editor actually displayed after refreshing storage.
// A stale edit or delete must not affect a replacement note with the same ID.
export function noteUnchanged(state: JournalState, expected: Note) {
  const current = state.notes.find((n) => n.id === expected.id)
  return (
    !!current &&
    current.symbol === expected.symbol &&
    current.text === expected.text &&
    current.createdAt === expected.createdAt &&
    current.editedAt === expected.editedAt &&
    (current.fill && fillKey(current.fill)) === (expected.fill && fillKey(expected.fill))
  )
}

export function saveNote(
  state: JournalState,
  id: string,
  symbol: string,
  text: string,
  at: number,
  editing: boolean,
  link?: PaperFill,
): Operation {
  const trimmed = text.trim()
  if (!isSymbol(symbol) || !validId(id) || !validText(trimmed) || !time(at))
    return { state, error: 'Add a note up to 1,200 characters.' }
  const found = state.notes.find((n) => n.id === id)
  if (editing) {
    if (!found || found.symbol !== symbol || link)
      return { state, error: 'This note has changed. Reopen it and try again.' }
    const notes = state.notes.map((n) => (n.id === id ? { ...n, text: trimmed, editedAt: at } : n))
    return { state: { ...state, notes } }
  }
  if (found) return { state, error: 'Could not save the note. Try again.' }
  if (state.notes.length >= MAX_NOTES)
    return { state, error: 'Note limit reached. Delete a note first.' }
  const fill = parseFill(link)
  if (link !== undefined && (!fill || fill.symbol !== symbol))
    return { state, error: 'Reopen this paper fill from Account Statement.' }
  const note: Note = {
    id,
    symbol,
    text: trimmed,
    createdAt: at,
    editedAt: null,
    ...(fill ? { fill } : {}),
  }
  return { state: { ...state, notes: [note, ...state.notes] } }
}
export function removeNote(state: JournalState, id: string): Operation {
  return { state: { ...state, notes: state.notes.filter((n) => n.id !== id) } }
}
