import { describe, expect, it } from 'vitest'
import {
  blank,
  checkQuote,
  enable,
  getSymbols,
  markObserved,
  MAX_ACTIVE_SYMBOLS,
  MAX_AGE,
  MAX_ENTRIES,
  MAX_NOTES,
  MAX_TEXT,
  newAlert,
  observe,
  parseJournal,
  removeAlert,
  removeEntry,
  removeNote,
  saveNote,
} from '../src/journal/state.ts'
import type { Quote } from '../shared/model.ts'

const t = Date.parse('2026-12-17T20:42:00Z') / 1000
const q: Quote = {
  symbol: 'XYZ',
  last: 80,
  lastTime: t - 1,
  previousClose: 76,
  ask: 80.05,
  bid: 79.95,
  askSize: 14,
  bidSize: 60,
  askTime: t,
  bidTime: t,
  volume: 1200,
}
const ticks = new Map([['XYZ', q]])
const armed = newAlert(blank(), 'rule', 'XYZ', 'above', 80).state

describe('local price alerts', () => {
  it('triggers on an inclusive threshold once, preserving observed and trade times', () => {
    const fired = observe(armed, ticks, t, true).state
    expect(fired.entries[0]).toEqual({
      id: 'rule.0',
      alertId: 'rule',
      symbol: 'XYZ',
      direction: 'above',
      threshold: 80,
      price: 80,
      at: t,
      quoteTime: t - 1,
      read: false,
    })
    expect(fired.alerts[0]).toMatchObject({ enabled: false, triggeredAt: t })
    expect(getSymbols(fired.alerts)).toEqual([])
    expect(observe(fired, ticks, t + 10, true).state).toBe(fired)
    expect(markObserved(fired).state.entries[0].read).toBe(true)
    expect(fired.entries[0].read).toBe(false)
    const again = observe(enable(fired, 'rule', true).state, ticks, t + 15, true).state
    expect(again.entries.map((e) => e.id)).toEqual(['rule.1', 'rule.0'])
  })
  it('ignores unavailable, wrong-symbol, stale, missing, invalid and future observations', () => {
    expect(observe(armed, ticks, t, false).state).toBe(armed)
    expect(observe(armed, new Map(), t, true).state).toBe(armed)
    for (const patch of [
      { symbol: 'ABC' },
      { lastTime: t + 1 },
      { lastTime: null },
      { lastTime: t - MAX_AGE - 1 },
      { last: null },
      { last: NaN },
      { last: Infinity },
      { last: 0 },
    ]) {
      const tick = { ...q, ...patch }
      expect(checkQuote(tick, 'XYZ', t)).toBeNull()
      expect(observe(armed, new Map([['XYZ', tick]]), t, true).state).toBe(armed)
    }
    expect(checkQuote({ ...q, lastTime: t - MAX_AGE }, 'XYZ', t)).toEqual({
      last: 80,
      time: t - MAX_AGE,
    })
    expect(observe(armed, ticks, t + MAX_AGE, true).state).toBe(armed)
  })
  it('observes only last prices, independent of bid or ask', () => {
    const next = newAlert(armed, 'other', 'XYZ', 'below', 79.96).state
    const observed = observe(next, ticks, t, true).state
    expect(observed.entries.map((e) => e.alertId)).toEqual(['rule'])
    const lower = new Map([['XYZ', { ...q, last: 79.96 }]])
    expect(observe(observed, lower, t + 1, true).state.entries.map((e) => e.alertId)).toEqual([
      'other',
      'rule',
    ])
  })
  it('pauses, resumes, deletes, and retains trigger history independently', () => {
    const paused = enable(armed, 'rule', false).state
    expect(observe(paused, ticks, t, true).state).toBe(paused)
    expect(getSymbols(paused.alerts)).toEqual([])
    expect(getSymbols(enable(paused, 'rule', true).state.alerts)).toEqual(['XYZ'])
    const fired = observe(armed, ticks, t, true).state
    const del = removeAlert(fired, 'rule').state
    expect(del.entries).toHaveLength(1)
    expect(del.alerts).toEqual([])
    expect(removeEntry(del, del.entries[0].id).state).toEqual(blank())
  })
  it('normalizes distinct active symbols and blocks duplicates on add and rearm', () => {
    expect(newAlert(armed, 'id-2', 'XYZ', 'above', 80).error).toBeTruthy()
    const paused = enable(armed, 'rule', false).state
    const replacement = newAlert(paused, 'id-2', 'XYZ', 'above', 80).state
    expect(enable(replacement, 'rule', true).error).toBeTruthy()
    let active = newAlert(armed, 'id-2', 'XYZ', 'below', 80).state
    for (let i = 1; i < MAX_ACTIVE_SYMBOLS; i++)
      active = newAlert(active, 'r' + i, 'A' + i, 'above', 5).state
    expect(getSymbols(active.alerts).length).toBe(MAX_ACTIVE_SYMBOLS)
    expect(newAlert(active, 'one-more', 'B', 'above', 10).error).toBeTruthy()
    expect(newAlert(active, 'same-symbol', 'XYZ', 'above', 100).error).toBeFalsy()
    expect(newAlert(armed, 'test', 'not valid', 'above', 5).error).toBeTruthy()
    for (const price of [0, -1, NaN, Infinity])
      expect(newAlert(armed, 'test', 'ABC', 'above', price).error).toBeTruthy()
  })
  it('caps the local observation history without replaying old triggers', () => {
    let current = armed
    for (let i = 0; i < MAX_ENTRIES + 2; i++) {
      const at = t + i
      current = observe(
        enable(current, 'rule', true).state,
        new Map([['XYZ', { ...q, lastTime: at }]]),
        at,
        true,
      ).state
    }
    expect(current.entries.length).toBe(MAX_ENTRIES)
    expect(current.entries.at(-1)?.at).toBe(t + 2)
    expect(parseJournal(JSON.parse(JSON.stringify(current)))).toEqual(current)
  })
  it('filters malformed saved rules without opening duplicate subscriptions', () => {
    const rule = armed.alerts[0]
    const data = {
      alerts: [
        rule,
        rule,
        { ...rule, id: 'b' },
        { ...rule, id: 'c', threshold: '80' },
        { ...rule, id: 'd', direction: 'equal' },
        null,
        4,
      ],
      entries: [false, {}],
    }
    const saved = parseJournal(data)
    expect(saved.alerts.map((a) => a.enabled)).toEqual([true, false])
    expect(saved.entries.length).toBe(0)
    expect(parseJournal(null)).toEqual(blank())
  })
})

describe('ticker notes', () => {
  it('preserves note symbols, chronology and exact personal text through edits', () => {
    const first = saveNote(blank(), 'n1', 'XYZ', ' first line\n<watch> ', t, false).state
    const second = saveNote(first, 'n2', 'ABC', 'newer', t + 1, false).state
    expect(second.notes.map((n) => n.text)).toEqual(['newer', 'first line\n<watch>'])
    expect(saveNote(second, 'n1', 'ABC', 'wrong ticker', t + 2, true).error).toBeTruthy()
    const edited = saveNote(second, 'n1', 'XYZ', 'revised', t + 3, true).state
    expect(edited.notes[1]).toMatchObject({
      createdAt: t,
      editedAt: t + 3,
      text: 'revised',
      symbol: 'XYZ',
    })
    expect(parseJournal(edited)).toEqual(edited)
    expect(removeNote(edited, 'n2').state.notes).toEqual([edited.notes[1]])
  })
  it('protects existing notes at the limit and rejects malformed or empty drafts', () => {
    expect(saveNote(blank(), 'id', 'XYZ', '   ', t, false).error).toBeTruthy()
    expect(saveNote(blank(), 'id', 'XYZ', 'X'.repeat(MAX_TEXT + 1), t, false).error).toBeTruthy()
    const notes = Array.from({ length: MAX_NOTES }, (_, i) => ({
      id: 'n' + i,
      symbol: 'ABC',
      createdAt: t + i,
      editedAt: null,
      text: 'x',
    }))
    const s = { ...blank(), notes }
    expect(saveNote(s, 'n1000', 'XYZ', 'X', t, false).state).toBe(s)
    expect(saveNote(s, 'n0', 'ABC', 'edited at limit', t, true).state.notes[0].text).toBe(
      'edited at limit',
    )
    expect(
      parseJournal({ notes: [...notes.slice(0, 2), null, 'invalid', { ...notes[0], text: 100 }] }).notes,
    ).toEqual(notes.slice(0, 2))
  })
})
