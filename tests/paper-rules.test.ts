import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Quote, Source } from '../shared/model.ts'
import { PaperStore } from '../src/broker/store.ts'
import {
  applyPaperEvent,
  amendDraft,
  emptyBook,
  invalidDraft,
  orderKey,
  pendingFill,
  preview,
  submission,
  type PaperDraft,
  type PaperEvent,
  type PaperOrder,
} from '../src/broker/engine.ts'
import {
  describeRules,
  easternInput,
  parseEastern,
  ruleIssue,
  type OrderRules,
  type PriceCondition,
} from '../src/broker/rules.ts'
import { paperStatus } from '../src/broker/presentation.ts'
import { readPreferences } from '../src/broker/templates.ts'
import { workingLevels } from '../src/ladder/levels.ts'
import { chartLevels } from '../src/broker/chartLevels.ts'

const t = Date.parse('2026-12-17T20:42:00Z') / 1000
const c1: PriceCondition = { symbol: 'SPY', method: 'bid', comparison: 'gte', threshold: 500 }
const c2: PriceCondition = { symbol: 'QQQ', method: 'mark', comparison: 'lte', threshold: 300 }
const all: OrderRules = { join: 'all', conditions: [c1, c2] }
const timed: OrderRules = { join: 'any', conditions: [], submitAt: t + 60, cancelAt: t + 180 }
const draft: PaperDraft = {
  symbol: 'NVDA',
  side: 'buy',
  type: 'limit',
  quantity: 10,
  limitPrice: 100,
  rules: all,
}
const quote = (
  symbol: string,
  bid: number,
  ask: number,
  time = t,
  patch: Partial<Quote> = {},
): Quote => ({
  symbol,
  bid,
  ask,
  bidTime: time,
  askTime: time,
  lastTime: time,
  last: bid,
  volume: 123,
  previousClose: bid,
  bidSize: 1,
  askSize: 1,
  ...patch,
})
const stock = (at = t, ask = 100) => quote('NVDA', ask - 1, ask, at)
const spy = (at = t, bid = 500) => quote('SPY', bid, bid + 1, at)
const qqq = (at = t) => quote('QQQ', 299, 301, at)
const quotes = (...rows: Quote[]) => new Map(rows.map((q) => [q.symbol, q]))
const at = (time: number) => vi.setSystemTime(time * 1000)
function harness(source: Source = 'aries') {
  const memory = new Map<string, string>()
  const adapter = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v)
    },
  }
  const open = () => {
    const store = new PaperStore(source, () => adapter)
    store.setWriter(true)
    return store
  }
  const store = open()
  const book = () => store.snapshot().book
  const first = () => book().orders[0]
  const events = (): PaperEvent[] => JSON.parse(memory.get(store.key)!).events
  const send = (d: PaperDraft = draft, replace?: PaperOrder) =>
    store.submit(
      d,
      quotes(stock(source === 'demo' ? t : Math.floor(Date.now() / 1000)), spy(), qqq()),
      t,
      true,
      replace,
    )
  const match = (time: number, ...rows: Quote[]) => {
    at(time)
    store.match(quotes(...rows), time, true)
  }
  return { open, store, book, first, events, send, match, adapter }
}
beforeEach(() => {
  vi.useFakeTimers({ now: t * 1000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('New York rule times', () => {
  it('round trips EST and EDT independent of the host zone, with ambiguous minutes and missing dates rejected', () => {
    expect(parseEastern('2026-12-17T15:42')).toBe(t)
    expect(easternInput(t)).toBe('2026-12-17T15:42')
    expect(parseEastern('2027-07-06T09:30')).toBe(Date.parse('2027-07-06T13:30Z') / 1000)
    for (const text of [
      '2027-03-14T02:15',
      '2027-11-07T01:15',
      '2027-02-29T10:20',
      '2027-10-12T24:00',
      '2026-12-17T15:42Z',
      '2029-01-04T12:35',
      '',
    ])
      expect(parseEastern(text)).toBeNull()
    expect(ruleIssue({ ...timed, cancelAt: Date.parse('2027-11-07T05:15Z') / 1000 }, t)).toMatch(
      /unique/,
    )
  })
  it('checks chronology, session bounds, early closes and DAY at preview and replay', () => {
    const early = parseEastern('2026-12-24T12:59')!
    const rule = { ...timed, submitAt: early, cancelAt: early + 60 }
    expect(ruleIssue(rule, early - 1, 'day')).toBeNull()
    expect(ruleIssue({ ...rule, submitAt: early + 60 }, t)).toMatch(/regular/)
    expect(ruleIssue({ ...rule, cancelAt: early + 120 }, early - 1, 'day')).toMatch(/DAY/)
    expect(ruleIssue(rule, t, 'day')).toMatch(/DAY/)
    expect(ruleIssue(rule, t, 'gtc')).toBeNull()
    expect(ruleIssue({ ...timed, submitAt: t }, t)).toMatch(/after/)
    expect(ruleIssue({ ...timed, cancelAt: t + 60 }, t)).toMatch(/later/)
    const late = { ...draft, rules: { ...timed, submitAt: t } }
    expect(preview(emptyBook('aries'), late, stock(), t, 'aries').ok).toBe(false)
    expect(() =>
      applyPaperEvent(emptyBook('aries'), {
        op: 'submit',
        draft: late,
        id: 'a',
        price: null,
        time: t,
        wall: t * 1000,
      }),
    ).toThrow()
  })
  it('never activates on a pre-start quote or a frozen demo clock, and expires first even when eligible', () => {
    const { send, match, first, book, open } = harness()
    expect(send({ ...draft, rules: timed })).toBe(true)
    expect(book().reserved).toBe(1000)
    match(t + 59, stock(t + 59))
    match(t + 60, stock(t + 59))
    expect(first().triggeredAt).toBeUndefined()
    match(t + 60, stock(t + 60, 104))
    expect(first().triggeredAt).toBe(t + 60)
    match(t + 180, stock(t + 180, 97))
    expect(paperStatus(first())).toMatch(/Rule expired/)
    expect(book().cash).toBe(100000)
    expect(book().reserved).toBe(0)
    expect(open().snapshot().book).toEqual(book())
    const demo = harness('demo')
    expect(demo.send({ ...draft, rules: timed })).toBe(true)
    demo.match(t, stock())
    expect(demo.first().triggeredAt).toBeUndefined()
  })
  it('expires a waiting order through a missing feed and honors DAY before a later match', () => {
    const { send, store, first, book } = harness()
    expect(send({ ...draft, rules: timed })).toBe(true)
    expect(send({ ...draft, tif: 'day' })).toBe(true)
    at(t + 180)
    store.match(new Map(), t, false)
    expect(book().reserved).toBe(1000)
    expect(book().orders[1].cancelReason).toBe('Rule expired')
    at(t + 18 * 60)
    store.match(new Map(), t, false)
    expect(first().cancelReason).toBe('DAY expired')
    expect(book().reserved).toBe(0)
  })
})

describe('quote conditions', () => {
  it('requires a matching snapshot, post-gate quote times, and an executable side at or after the signal', () => {
    const { send, match, book, first, open } = harness()
    expect(send({ ...draft, rules: { ...all, submitAt: t + 60 } })).toBe(true)
    expect(first().status).toBe('working')
    expect(workingLevels(book().orders, 'NVDA').size).toBe(0)
    expect(chartLevels(book(), [], 'NVDA')).toEqual([])
    const gate = t + 60
    match(gate, stock(gate), spy(gate), qqq(gate - 1))
    match(gate + 1, stock(gate), spy(gate + 1), qqq(gate + 1))
    match(gate + 2, stock(gate + 2), spy(gate + 2, 400), qqq(gate + 2))
    match(gate + 3, stock(gate + 3), spy(gate + 3))
    expect(first().triggeredAt).toBeUndefined()
    match(gate + 4, stock(gate + 4, 102), spy(gate + 4), qqq(gate + 4))
    expect(first().triggeredAt).toBe(gate + 4)
    expect(workingLevels(book().orders, 'NVDA').get(100 * 10000)?.buy).toBe(10)
    expect(chartLevels(book(), [], 'NVDA')[0].title).toContain('buy 10 LMT')
    expect(book().reserved).toBe(1000)
    const restored = open()
    restored.match(quotes(stock(gate + 3)), gate + 4, true)
    expect(restored.snapshot().book.reserved).toBe(1000)
    at(gate + 5)
    restored.match(quotes(stock(gate + 5, 99)), gate + 5, true)
    expect(restored.snapshot().book.cash).toBe(99010)
    expect(restored.snapshot().book.reserved).toBe(0)
    expect(restored.snapshot().book.positions[0].quantity).toBe(10)
    expect(open().snapshot().book).toEqual(restored.snapshot().book)
  })
  it('Any accepts one fresh match with an exact half-tick mark, ignoring other missing or later quotes', () => {
    const { send, match, first, book } = harness()
    expect(send({ ...draft, rules: { ...all, join: 'any' } })).toBe(true)
    match(t + 1, stock(t + 1), quote('QQQ', 300, 300.0001, t + 1))
    expect(first().status).toBe('working')
    match(t + 2, stock(t + 1), spy(t + 2), quote('QQQ', 299.9999, 300.0001, t + 1))
    expect(first().fillPrice).toBe(100)
    expect(first().triggeredAt).toBe(t + 2)
    expect(book().reserved).toBe(0)
  })
  it('rejects a stale, invalid or out-of-order trigger, including a late mark side while the stock was missing', () => {
    const { send, match, first, store } = harness()
    expect(send()).toBe(true)
    const now = t + 20
    for (const patch of [
      { bidTime: t },
      { askTime: now + 1 },
      { closeDate: '2026-12-17' },
      { bidSize: 0 },
      { bid: 302 },
      { ask: null },
    ]) {
      match(now, stock(now), spy(now), { ...qqq(now), ...patch })
      expect(first().triggeredAt).toBeUndefined()
    }
    match(now + 1, spy(now + 1, 499), quote('QQQ', 303, 304, now + 1))
    match(now + 2, stock(now + 2), spy(now), qqq(now + 2))
    match(now + 3, stock(now + 3), spy(now + 3), { ...qqq(now + 3), askTime: now })
    store.match(quotes(stock(now + 3), spy(now + 3), qqq(now + 3)), now + 3, false)
    expect(first().triggeredAt).toBeUndefined()
    match(now + 4, stock(now + 4), spy(now + 4), qqq(now + 4))
    expect(first().status).toBe('filled')
  })
  it('preserves the order limit, holds shares once, and drops the satisfied condition on replacement', () => {
    const { send, first, book, match, store } = harness()
    expect(send({ symbol: 'NVDA', side: 'buy', quantity: 10, type: 'market' })).toBe(true)
    const sell: PaperDraft = {
      ...draft,
      side: 'sell',
      limitPrice: 105,
      rules: { ...all, cancelAt: t + 180 },
    }
    expect(send(sell)).toBe(true)
    const before = first()
    expect(book().positions[0].reserved).toBe(10)
    expect(send({ ...sell, quantity: 1 })).toBe(false)
    match(t + 1, stock(t + 1), spy(t + 1), qqq(t + 1))
    expect(book().positions[0].reserved).toBe(10)
    expect(send({ ...sell, quantity: 9 }, before)).toBe(false)
    expect(store.cancelGroup([before], t + 1)).toBe(false)
    const edit = amendDraft(first())
    expect(edit.rules).toEqual({ join: 'any', conditions: [], cancelAt: t + 180 })
    expect(send({ ...edit, quantity: 7 }, first())).toBe(true)
    expect(book().positions[0].reserved).toBe(7)
    match(t + 2, stock(t + 2, 110))
    expect(book().positions[0]).toMatchObject({ quantity: 3, reserved: 0 })
    expect(first().fillPrice).toBe(109)
  })
})

describe('paper rule audit trail', () => {
  it('does not accept a generic fill, changed evidence, an early or expired transition, or a repeat activation', () => {
    const base = emptyBook('aries')
    const d = { ...draft, rules: { ...all, cancelAt: t + 60 } }
    const event = submission(base, d, stock(), t, 'ticket', t * 1000)
    if (event.op !== 'submit') throw new Error('Missing submission')
    const waiting = applyPaperEvent(base, event)
    expect(() => applyPaperEvent(base, { ...event, price: 100 })).toThrow()
    expect(pendingFill(waiting.orders[0], stock(), t, 'aries')).toBeNull()
    const activate: Extract<PaperEvent, { op: 'rule' }> = {
      op: 'rule',
      id: 'ticket',
      time: t,
      quotedAt: t,
      price: 102,
      matches: [
        { index: 0, from: t, through: t, price: 500 },
        { index: 1, from: t, through: t, price: 300 },
      ],
    }
    const [a, b] = activate.matches
    for (const matches of [
      [],
      [a],
      [a, a],
      [a, { ...b, index: 2 }],
      [{ ...a, price: 499 }, b],
      [a, { ...b, price: 300.00005 }],
      [a, { ...b, from: t - 1 }],
      [a, { ...b, through: t + 1 }],
      [a, { ...b, price: 299.99998 }],
    ])
      expect(() => applyPaperEvent(waiting, { ...activate, matches })).toThrow()
    for (const time of [t - 1, t + 60])
      expect(() => applyPaperEvent(waiting, { ...activate, time })).toThrow()
    const active = applyPaperEvent(waiting, activate)
    expect(() => applyPaperEvent(active, activate)).toThrow()
    for (const book of [waiting, active])
      expect(() => applyPaperEvent(book, { op: 'fill', id: 'ticket', price: 100, time: t })).toThrow()
    expect(applyPaperEvent(active, { ...activate, price: 99, matches: [] }).cash).toBe(99010)
  })
  it('repairs no malformed template or replay silently, and requires a coherent same-side trigger', () => {
    const rule: OrderRules = {
      join: 'any',
      conditions: [{ ...c1, symbol: 'NVDA', method: 'ask', threshold: 100 }],
    }
    const d = { ...draft, rules: rule }
    const base = emptyBook('demo')
    const waiting = applyPaperEvent(base, submission(base, d, stock(), t, 'a', t * 1000))
    const action = pendingFill(waiting.orders[0], stock(), t, 'demo')!
    if (action.op !== 'rule') throw new Error('Missing rule observation')
    expect(() => applyPaperEvent(waiting, { ...action, price: 98 })).toThrow()
    expect(applyPaperEvent(waiting, action).orders[0].fillPrice).toBe(100)
    expect(invalidDraft({ ...d, type: 'market' })).toMatch(/plain limit/)
    expect(invalidDraft({ ...d, bracket: [{ target: 105, stop: 90, quantity: 10 }] })).toMatch(
      /plain limit/,
    )
    for (const value of [
      null,
      { ...all, conditions: [] },
      { ...all, conditions: [c1, c2, c1] },
      { ...all, join: 'or' },
      { ...all, extra: true },
      { ...all, conditions: [{ ...c1, method: 'last' }] },
      { ...all, conditions: [{ ...c1, threshold: 0.00005 }] },
      { ...all, conditions: [c1, c1] },
      { ...all, conditions: [{ ...c1, symbol: 'SPX' }] },
    ])
      expect(invalidDraft({ ...d, rules: value as OrderRules })).toBeTruthy()
    expect(
      readPreferences({
        templates: [
          { name: 'a', draft: d },
          { name: 'b', draft: { ...d, rules: {} } },
        ],
      }).templates,
    ).toHaveLength(1)
    expect(orderKey(d)).not.toBe(orderKey(draft))
    expect(describeRules(all)).toBe('Submit when SPY BID ≥ $500.00 AND QQQ MARK ≤ $300.00')
  })
  it('keeps a failed write atomic, limits duplicate orders, frees reserved cash only once and refuses a broken replay', () => {
    const { send, store, book, first, adapter, match, events, open } = harness('demo')
    expect(send()).toBe(true)
    expect(send()).toBe(false)
    expect(send({ ...draft, quantity: 1000 })).toBe(false)
    const held = first()
    vi.spyOn(adapter, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota')
    })
    match(t, stock(), spy(), qqq())
    expect(first()).toBe(held)
    expect(book().reserved).toBe(1000)
    expect(events()).toHaveLength(1)
    expect(store.cancel(held.id, t)).toBe(true)
    expect(store.cancel(held.id, t)).toBe(false)
    expect(open().snapshot().book.reserved).toBe(0)
    adapter.setItem(
      store.key,
      JSON.stringify({
        v: 1,
        source: 'demo',
        events: [events()[0], { op: 'fill', id: held.id, time: t, price: 99 }],
      }),
    )
    const damaged = open()
    expect(damaged.snapshot().writable).toBe(false)
    expect(damaged.snapshot().error).toMatch(/could not be verified/)
  })
})

describe('quote cancellation priority and replay', () => {
  const cancelOnly: OrderRules = { join: 'any', conditions: [], cancelWhen: all }
  const order = { ...draft, rules: cancelOnly }

  it('cancels before submit time on one Any match without an executable quote, but never on an unavailable feed', () => {
    const { send, store, match, book, first, open } = harness()
    expect(send({ ...draft, rules: { ...timed, cancelWhen: { ...all, join: 'any' } } })).toBe(true)
    store.match(quotes(spy()), t, false)
    expect(first().status).toBe('working')
    match(t + 1, spy(t + 1))
    expect(first()).toMatchObject({
      status: 'canceled',
      cancelReason: 'Quote condition met',
      fillPrice: null,
    })
    expect(first().triggeredAt).toBeUndefined()
    expect(book().reserved).toBe(0)
    expect(book().cash).toBe(100000)
    expect(open().snapshot().book).toEqual(book())
  })

  it('All takes precedence over simultaneous activation and successful fill. Expiry takes precedence over a quote cancellation', () => {
    const { send, match, book, first, open } = harness()
    expect(send({ ...draft, rules: { ...all, cancelWhen: all } })).toBe(true)
    match(t, stock(), spy(), qqq())
    expect(first().cancelReason).toBe('Quote condition met')
    expect(first().triggeredAt).toBeUndefined()
    expect(send({ ...draft, rules: { ...cancelOnly, cancelAt: t + 60 } })).toBe(true)
    match(t + 60, stock(t + 60), spy(t + 60), qqq(t + 60))
    expect(first().cancelReason).toBe('Rule expired')
    expect(book().reserved).toBe(0)
    expect(book().positions).toHaveLength(0)
    expect(open().snapshot().book).toEqual(book())
  })

  it('pauses both activation and settlement when cancel data is absent, stale, crossed, out of order or newer than the executable side', () => {
    const { send, match, first, book, open } = harness()
    expect(send(order)).toBe(true)
    match(t, stock(), spy(t, 490))
    match(t + 1, stock(), spy(t + 1, 490), qqq(t + 1))
    match(t + 2, stock(t + 2), spy(t + 2, 490), quote('QQQ', 303, 302, t + 2))
    match(t + 20, stock(t + 20), spy(t + 20, 490), qqq(t))
    match(t + 21, stock(t + 21), spy(t + 19), qqq(t + 21))
    expect(first().triggeredAt).toBeUndefined()
    match(t + 22, stock(t + 22, 102), spy(t + 22, 490), qqq(t + 22))
    expect(first().triggeredAt).toBe(t + 22)
    match(t + 23, stock(t + 23), spy(t + 23, 490))
    expect(first().status).toBe('working')
    expect(book().reserved).toBe(1000)
    match(t + 24, stock(t + 24), spy(t + 24, 490), qqq(t + 24))
    expect(first().fillPrice).toBe(100)
    expect(book().reserved).toBe(0)
    expect(open().snapshot().book).toEqual(book())
  })

  it('keeps one share reservation after replacement and atomically cancels an active sell, including after a failed save', () => {
    const { send, match, first, book, adapter, open } = harness()
    expect(send({ symbol: 'NVDA', type: 'market', side: 'buy', quantity: 10 })).toBe(true)
    expect(send({ ...order, side: 'sell', limitPrice: 102 })).toBe(true)
    match(t, stock(), spy(t, 490), qqq())
    expect(first().triggeredAt).toBe(t)
    const replacement = amendDraft(first())
    expect(replacement.rules).toEqual(cancelOnly)
    expect(send({ ...replacement, quantity: 8 }, first())).toBe(true)
    match(t + 1, stock(t + 1), spy(t + 1, 490), qqq(t + 1))
    const before = book()
    expect(before.positions[0].reserved).toBe(8)
    vi.spyOn(adapter, 'setItem').mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    match(t + 2, stock(t + 2, 105), spy(t + 2), qqq(t + 2))
    expect(book()).toBe(before)
    expect(open().snapshot().book).toEqual(before)
    match(t + 3, stock(t + 3, 105), spy(t + 3), qqq(t + 3))
    expect(first().cancelReason).toBe('Quote condition met')
    expect(book().positions[0]).toMatchObject({ reserved: 0, quantity: 10 })
    expect(book().cash).toBe(99000)
    expect(open().snapshot().book).toEqual(book())
  })

  it('verifies cancellation evidence, negative clearance and the exact same snapshot on both sides of an instruction', () => {
    const { send, match, events, first } = harness()
    expect(send({ ...order, rules: { ...cancelOnly, conditions: [{ ...c1, threshold: 480 }] } })).toBe(
      true,
    )
    match(t, stock(t, 102), spy(t, 490), qqq())
    match(t + 1, stock(t + 1), spy(t + 1), qqq(t + 1))
    const [posted, active, canceled] = events()
    if (active.op !== 'rule' || !active.cancelReadings || canceled.op !== 'rule-cancel')
      throw new Error('Missing cancellation history')
    const waiting = applyPaperEvent(emptyBook('aries'), posted)
    const working = applyPaperEvent(waiting, active)
    expect(applyPaperEvent(working, canceled).orders[0]).toEqual(first())
    const [a, b] = active.cancelReadings
    for (const cancelReadings of [
      undefined,
      [],
      [a],
      [a, a],
      [a, { ...b, from: t - 1 }],
      [{ ...a, price: 499 }, b],
      [{ ...a, price: 510 }, b],
    ])
      expect(() => applyPaperEvent(waiting, { ...active, cancelReadings })).toThrow()
    const [high, low] = canceled.matches
    for (const matches of [
      [],
      [high],
      [high, high],
      [{ ...high, price: 499 }, low],
      [{ ...high, through: t + 2 }, low],
    ])
      expect(() => applyPaperEvent(working, { ...canceled, matches })).toThrow()
    expect(() =>
      applyPaperEvent(working, {
        ...active,
        price: 99,
        matches: [],
        cancelReadings: canceled.matches,
        time: t + 1,
        quotedAt: t + 1,
      }),
    ).toThrow()
  })

  it('preserves legacy submit-only journals, rejects malformed cancel groups and isolates nested copies in saved templates', () => {
    const { send, match, events, open, book } = harness('demo')
    expect(send()).toBe(true)
    match(t, stock(), spy(), qqq())
    expect(events()[1]).not.toHaveProperty('cancelReadings')
    expect(open().snapshot().book).toEqual(book())
    const saved = readPreferences({ templates: [{ name: 'Conditional', draft: order }] }).templates[0]
      .draft
    expect(saved.rules?.cancelWhen).toEqual(all)
    expect(saved.rules?.cancelWhen?.conditions[0]).not.toBe(c1)
    expect(orderKey(saved)).not.toEqual(
      orderKey({ ...order, rules: { ...cancelOnly, cancelWhen: { ...all, join: 'any' } } }),
    )
    for (const cancelWhen of [
      null,
      {},
      'bad',
      { join: 'any', conditions: [] },
      { ...all, extra: true },
      { ...all, join: 'bad' },
      { ...all, conditions: [c1, c2, c1] },
    ])
      expect(invalidDraft({ ...draft, rules: { ...all, cancelWhen } as OrderRules })).toBeTruthy()
  })
})
