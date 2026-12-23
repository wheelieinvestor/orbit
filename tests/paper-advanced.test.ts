import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Quote, Source } from '../shared/model.ts'
import {
  applyPaperEvent,
  emptyBook,
  orderKey,
  submission,
  pendingFill,
  preview,
  amendDraft,
  type PaperDraft,
  type PaperBook,
} from '../src/broker/engine.ts'
import { PaperStore } from '../src/broker/store.ts'
import { workingLevels, stopLevels } from '../src/ladder/levels.ts'
import { ladderExits, linkedLevel, readColumns, stageProblem } from '../src/ladder/staging.ts'
import { readPreferences, allocate, exitLevels } from '../src/broker/templates.ts'
import { sessionProfit } from '../src/broker/engine.ts'
import { activity } from '../src/desktop/statement.ts'

const t = Date.parse('2026-12-17T20:42:00Z') / 1000
const buy: PaperDraft = { symbol: 'SPY', side: 'buy', type: 'market', quantity: 10 }
const bracket: PaperDraft = { ...buy, bracket: [{ quantity: 10, target: 110, stop: 90 }] }
const resting: PaperDraft = { ...bracket, type: 'limit', limitPrice: 95 }
const trailing: PaperDraft = { ...buy, type: 'trailing-limit', trailAmount: 2, limitOffset: 0.5 }
function q(bid = 99, ask = 100, time = t): Quote {
  return {
    symbol: 'SPY',
    last: 99,
    lastTime: time,
    bid,
    ask,
    bidTime: time,
    askTime: time,
    bidSize: 60,
    askSize: 200,
    volume: 900,
    previousClose: 97,
  }
}
function quotes(...data: Parameters<typeof q>) {
  return new Map([['SPY', q(...data)]])
}
const place = (draft: PaperDraft, book = emptyBook('demo'), at = t) =>
  applyPaperEvent(book, submission(book, draft, q(99, 100, at), at, 'id' + book.revision, at * 1000))
const fill = (book: PaperBook, bid: number, ask: number, time = t) =>
  applyPaperEvent(book, pendingFill(book.orders[0], q(bid, ask, time), time, book.source)!)
function record(source: Source = 'demo') {
  const data = new Map<string, string>()
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    },
  }
  const open = () => {
    const store = new PaperStore(source, () => storage)
    store.setWriter(true)
    return store
  }
  const store = open()
  const book = () => store.snapshot().book
  const events = () => JSON.parse(data.get(store.key)!).events
  const fail = () =>
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota')
    })
  return { open, store, book, events, fail }
}
beforeEach(() => {
  vi.useFakeTimers({ now: t * 1000 })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('First Triggers OCO', () => {
  it('reserves deterministic child IDs during replay while an entry still waits', () => {
    const waiting = place(resting)
    const collision = submission(waiting, buy, q(), t, waiting.orders[0].id + '_exit_1', t * 1000)
    expect(() => applyPaperEvent(waiting, collision)).toThrow()
    expect(fill(waiting, 94, 95).orders[0].type).toBe('oco')
  })
  it('keeps exits inactive until a full fill, reserves once and closes only the purchased shares', () => {
    const before = place(buy)
    const pending = place(resting, before)
    expect(pending.orders).toHaveLength(2)
    expect(pending.reserved).toBe(950)
    expect(pending.positions[0].reserved).toBe(0)
    expect(pendingFill(pending.orders[0], q(120, 121), t, 'demo')).toBeNull()
    const triggered = fill(pending, 92, 93)
    expect(triggered).toMatchObject({
      cash: 98070,
      reserved: 0,
      positions: [{ quantity: 20, reserved: 10 }],
    })
    const [child, parent] = triggered.orders
    expect(child).toMatchObject({
      type: 'oco',
      status: 'working',
      parentId: parent.id,
      side: 'sell',
      quantity: 10,
      stopPrice: 90,
      limitPrice: 110,
    })
    expect(parent).toMatchObject({ status: 'filled', fillPrice: 93 })
    expect(() => place({ ...buy, side: 'sell', quantity: 11 }, triggered)).toThrow(/shares/)
    const closed = fill(triggered, 111, 112)
    expect(closed).toMatchObject({
      cash: 99180,
      realized: 145,
      reserved: 0,
      positions: [{ quantity: 10, reserved: 0 }],
    })
    expect(closed.orders[0]).toMatchObject({ status: 'filled', filledLeg: 'target', fillPrice: 111 })
    expect(pendingFill(closed.orders[0], q(85, 86), t, 'demo')).toBeNull()
    expect(activity(closed, '', '', '').net).toBe(-820)
    expect(pending.positions[0].quantity).toBe(10)
  })
  it('keeps absolute protective prices on price improvement through the stop, requires an observed eligible bid', () => {
    const book = fill(place(resting, emptyBook('aries')), 80, 81, t + 1)
    expect(book.orders[0]).toMatchObject({ createdAt: t + 1, stopPrice: 90, status: 'working' })
    expect(pendingFill(book.orders[0], q(80, 81, t), t + 2, 'aries')).toBeNull()
    expect(pendingFill(book.orders[0], q(100, 80, t + 1), t + 2, 'aries')).toBeNull()
    expect(fill(book, 78, 79, t + 2)).toMatchObject({ cash: 99970, realized: -30, positions: [] })
  })
  it('protects filled stop-limit entries after a gap and never arms an unfunded stop', () => {
    const offsets = [{ quantity: 10, stop: 98, target: 113 }]
    const entry = place({
      ...buy,
      type: 'stop-limit',
      limitPrice: 107,
      stopPrice: 105,
      bracket: offsets,
    })
    const gapped = fill(entry, 110, 111)
    expect(gapped.orders).toHaveLength(1)
    expect(gapped.reserved).toBe(1070)
    const recovered = fill(gapped, 104, 105)
    expect(recovered.positions[0].reserved).toBe(10)
    const pending = place({
      ...buy,
      type: 'stop',
      quantity: 900,
      stopPrice: 110,
      bracket: [{ quantity: 900, target: 120, stop: 100 }],
    })
    const blocked = fill(pending, 112, 113)
    expect(blocked).toMatchObject({ positions: [], reserved: 0, orders: [{ status: 'canceled' }] })
  })
  it('uses one submitted record, releases exit lots independently, replays and rejects double-clicks after reload', () => {
    const { store, events, book, open } = record()
    const multi: PaperDraft = {
      ...buy,
      bracket: [
        { quantity: 3, target: 105, stop: 97 },
        { quantity: 5, target: 110, stop: 96 },
        { quantity: 2, target: 115, stop: 95 },
      ],
    }
    expect(store.submit(multi, quotes(), t, true)).toBe(true)
    expect(events()).toHaveLength(1)
    expect(book().positions[0].reserved).toBe(10)
    expect(book().orders).toHaveLength(4)
    expect(open().submit(multi, quotes(), t, true)).toBe(false)
    expect(open().snapshot().book).toEqual(book())
    store.match(quotes(106, 107), t, true)
    expect(book().positions[0]).toMatchObject({ reserved: 7, quantity: 7 })
    expect(store.cancel(book().orders[1].id, t)).toBe(true)
    expect(book().positions[0].reserved).toBe(2)
    store.match(quotes(93, 94), t, true)
    expect(book()).toMatchObject({ cash: 99504, realized: 4, positions: [{ quantity: 5, reserved: 0 }] })
    expect(open().snapshot().book).toEqual(book())
    expect(events()).toHaveLength(4)
  })
  it('creates no exits after a canceled parent and never partially publishes an entry or bracket', () => {
    const { store, open, book, fail } = record()
    expect(store.submit(resting, quotes(), t, true)).toBe(true)
    const pending = book()
    fail()
    store.match(quotes(92, 93), t, true)
    expect(book()).toBe(pending)
    expect(open().snapshot().book).toEqual(pending)
    expect(store.cancel(pending.orders[0].id, t)).toBe(true)
    store.match(quotes(92, 93), t, true)
    expect(book()).toMatchObject({
      cash: 100000,
      reserved: 0,
      positions: [],
      orders: [{ status: 'canceled' }],
    })
    expect(open().snapshot().book).toEqual(book())
  })
  it.each<Partial<PaperDraft>>([
    { side: 'sell' },
    { type: 'trailing', trailAmount: 5 },
    { type: 'market', bracket: [] },
    { quantity: 40, bracket: Array(4).fill({ quantity: 10, target: 110, stop: 90 }) },
    { bracket: [{ quantity: 9, target: 110, stop: 90 }] },
    { bracket: [{ quantity: 10, target: 110, stop: 100 }] },
    { bracket: [{ quantity: 10, target: 100, stop: 90 }] },
    { type: 'limit', limitPrice: 85 },
    { type: 'stop-limit', limitPrice: 112, stopPrice: 105 },
    { bracket: [{ quantity: 10, target: 1e11, stop: 90 }] },
    { bracket: [{ quantity: 10, target: 111.00001, stop: 90 }] },
    { bracket: [{ quantity: 10, target: 111, stop: NaN }] },
    { bracket: [{ quantity: 10, target: 110, stop: 0 }] },
  ])('refuses malformed or unbalanced tiers %j', (d) =>
    expect(() => place({ ...bracket, ...d })).toThrow(),
  )
  it('requires verifiable references on replay, including limits and market parents', () => {
    for (const d of [bracket, resting]) {
      const book = emptyBook('demo')
      const event = submission(book, d, q(), t, 'entry', t * 1000)
      if (event.op !== 'submit') throw Error()
      for (const changes of [
        { quotedAt: t - 2 },
        { reference: 88 },
        { price: 99 },
        { id: '0'.repeat(74) },
        { reference: null },
        { draft: { ...d, quantity: 2 } },
      ])
        expect(() => applyPaperEvent(book, { ...event, ...changes } as typeof event)).toThrow()
      const placed = applyPaperEvent(book, event)
      expect(() => applyPaperEvent(placed, event)).toThrow()
    }
  })
})

describe('Trailing stop limits', () => {
  it('ratchets both prices in integer units, then freezes the triggered buy limit through a gap', () => {
    const working = place(trailing)
    expect(working.reserved).toBe(1025)
    const low = fill(working, 94, 95.0001)
    expect(low.reserved).toBe(975.001)
    expect(low.orders[0]).toMatchObject({
      limitPrice: 97.5001,
      stopPrice: 97.0001,
      trailAnchor: 95.0001,
    })
    expect(workingLevels(low.orders, 'SPY').size).toBe(0)
    const active = fill(low, 106, 107)
    expect(active.orders[0]).toMatchObject({ status: 'working', triggeredAt: t, limitPrice: 97.5001 })
    expect(workingLevels(active.orders, 'SPY').get(975001)?.buy).toBe(10)
    expect(amendDraft(active.orders[0])).toEqual({ ...buy, type: 'limit', limitPrice: 97.5001 })
    expect(fill(active, 90, 91).orders[0]).toMatchObject({
      status: 'filled',
      fillPrice: 91,
      limitPrice: 97.5001,
    })
  })
  it('ratchets a percentage sell upward, waits below the limit, survives a reload, then takes improvement', () => {
    const { book, store, open } = record()
    store.submit(buy, quotes(), t, true)
    store.submit({ ...trailing, side: 'sell', trailUnit: 'percent', trailAmount: 10 }, quotes(), t, true)
    store.match(quotes(120, 121), t, true)
    expect(book().orders[0]).toMatchObject({ limitPrice: 107.5, stopPrice: 108, trailAnchor: 120 })
    store.match(quotes(95, 96), t, true)
    expect(book().positions[0].reserved).toBe(10)
    const reopened = open()
    expect(reopened.snapshot().book).toEqual(book())
    reopened.match(quotes(110, 111), t, true)
    expect(reopened.snapshot().book).toMatchObject({ realized: 100, positions: [], cash: 100100 })
  })
  it('rejects impossible offsets and includes dollar offset, duration and tiers in duplicate identity', () => {
    for (const offset of [undefined, -1, 0.00001, Infinity, NaN])
      expect(() => place({ ...trailing, limitOffset: offset })).toThrow()
    expect(() => place({ ...trailing, side: 'sell', limitOffset: 97 }, place(buy))).toThrow(/offset/)
    expect(() => place({ ...buy, limitOffset: 1 })).toThrow()
    expect(place({ ...trailing, limitOffset: 0 }).orders[0].limitPrice).toBe(102)
    expect(orderKey({ ...trailing, tif: 'gtc' })).toBe(orderKey(trailing))
    expect(
      new Set(
        [
          trailing,
          { ...trailing, limitOffset: 0.51 },
          { ...trailing, tif: 'day' as const },
          buy,
          bracket,
        ].map(orderKey),
      ).size,
    ).toBe(5)
  })
})

describe('Duration, amend and cancellation', () => {
  it.each([
    ['2026-12-17T20:59:59Z', '2026-12-17T21:00:00Z'],
    ['2026-12-24T17:59:59Z', '2026-12-24T18:00:00Z'],
    ['2027-05-03T19:59:59Z', '2027-05-04T13:30:00Z'],
  ])('expires DAY at or after the regular or early close without a valid book %s', (created, ended) => {
    const start = Date.parse(created) / 1000,
      end = Date.parse(ended) / 1000
    const { store, book, open } = record('aries')
    vi.setSystemTime(start * 1000)
    expect(store.submit({ ...resting, tif: 'day' }, quotes(99, 100, start), start, true)).toBe(true)
    expect(store.submit({ ...resting, tif: 'gtc' }, quotes(99, 100, start), start, true)).toBe(true)
    expect(store.submit({ ...bracket, tif: 'day' }, quotes(99, 100, start), start, true)).toBe(true)
    const prev = book()
    expect(() => applyPaperEvent(prev, { op: 'expire', id: prev.orders[0].id, time: start })).toThrow()
    expect(() =>
      applyPaperEvent(prev, { op: 'fill', id: prev.orders[3].id, time: end, price: 80 }),
    ).toThrow()
    vi.setSystemTime(end * 1000)
    store.match(new Map(), end, false)
    expect(book()).toMatchObject({ reserved: 950, positions: [{ reserved: 0, quantity: 10 }] })
    expect(book().orders.map((o) => o.status)).toEqual(['canceled', 'filled', 'working', 'canceled'])
    expect(book().orders[0].cancelReason).toMatch(/expired/)
    expect(open().snapshot().book).toEqual(book())
  })
  it('does not use the device wall clock to expire a frozen demo trade', () => {
    const { store, book } = record()
    store.submit({ ...bracket, tif: 'day' }, quotes(), t, true)
    vi.advanceTimersByTime(86400000)
    store.match(quotes(), t, true)
    expect(book().orders[0].status).toBe('working')
    expect(() => place({ ...buy, tif: 'forever' } as unknown as PaperDraft)).toThrow()
    expect(() => place({ ...buy, tif: 'day' }, emptyBook('demo'), t + 3600)).toThrow()
  })
  it('amends with released collateral in one verified write and rejects stale identities or changed side', () => {
    const { store, book, open, fail, events } = record()
    const draft: PaperDraft = { ...buy, type: 'limit', quantity: 1000, limitPrice: 94 }
    store.submit(draft, quotes(), t, true)
    const order = book().orders[0]
    const replacement = { ...draft, limitPrice: 96 }
    for (const invalid of [
      draft,
      { ...replacement, side: 'sell' as const },
      { ...replacement, quantity: 5000 },
      { ...buy, quantity: 1000 },
    ])
      expect(store.submit(invalid, quotes(), t, true, order)).toBe(false)
    expect(store.submit(replacement, quotes(100, 98), t, true, order)).toBe(false)
    fail()
    expect(store.submit(replacement, quotes(), t, true, order)).toBe(false)
    expect(book().orders).toEqual([order])
    expect(book().reserved).toBe(94000)
    expect(store.submit(replacement, quotes(), t, true, order)).toBe(true)
    expect(events()).toHaveLength(2)
    expect(book().orders[0].replaces).toBe(order.id)
    expect(book().orders[1]).toMatchObject({ cancelReason: 'Replaced', status: 'canceled' })
    expect(book().reserved).toBe(96000)
    expect(open().snapshot().book).toEqual(book())
    expect(store.submit({ ...replacement, limitPrice: 95 }, quotes(), t, true, order)).toBe(false)
  })
  it('amends triggered limits without re-arming the trigger and keeps linked exit quantities', () => {
    const { store, book, open } = record()
    store.submit({ ...buy, type: 'stop-limit', stopPrice: 105, limitPrice: 106 }, quotes(), t, true)
    const reviewed = book().orders[0]
    store.match(quotes(108, 109), t, true)
    const next = { ...buy, type: 'limit' as const, limitPrice: 107 }
    expect(store.submit(next, quotes(108, 109), t, true, reviewed)).toBe(false)
    expect(store.submit(next, quotes(108, 109), t, true, book().orders[0])).toBe(true)
    expect(book().orders[0].type).toBe('limit')
    store.submit(bracket, quotes(), t, true)
    const child = book().orders[0]
    const better = { ...amendDraft(child), limitPrice: 112 }
    expect(store.submit({ ...better, quantity: 5 }, quotes(), t, true, child)).toBe(false)
    expect(store.submit(better, quotes(), t, true, child)).toBe(true)
    expect(book().orders[0]).toMatchObject({ parentId: child.parentId, limitPrice: 112 })
    expect(book().positions[0].reserved).toBe(10)
    expect(open().snapshot().book).toEqual(book())
  })
  it('cancels just the reviewed selection atomically and never acts on stale or duplicate group members', () => {
    const { store, book, open, fail } = record()
    store.submit(resting, quotes(), t, true)
    store.submit(trailing, quotes(), t, true)
    const before = book()
    expect(store.cancelGroup([before.orders[0], before.orders[0]], t)).toBe(false)
    store.match(quotes(97, 98), t, true)
    expect(store.cancelGroup(before.orders, t)).toBe(false)
    const group = book().orders
    store.submit(bracket, quotes(), t, true)
    fail()
    expect(store.cancelGroup(group, t)).toBe(false)
    expect(book().reserved).toBe(1955)
    expect(store.cancelGroup(group, t)).toBe(true)
    expect(book().reserved).toBe(0)
    expect(book().positions[0].reserved).toBe(10)
    expect(open().snapshot().book).toEqual(book())
    expect(preview(book(), { ...buy, side: 'sell' }, q(), t, 'demo').ok).toBe(false)
  })
})

describe('ticket presets and ladder markers', () => {
  it('restores only validated, symbol-specific templates and strips extra fields', () => {
    const original = {
      ...bracket,
      privateField: 'drop',
      bracket: [{ ...bracket.bracket![0], bad: true }],
    }
    const prefs = readPreferences({
      size: Infinity,
      increment: -3,
      type: '__proto__',
      tif: 'day',
      templates: [
        { name: ' My entry ', draft: original },
        { name: 'my entry', draft: buy },
        { name: 'my entry', draft: { ...buy, symbol: 'AMD' } },
        { name: 'invalid' },
        null,
        { name: 'bad\nname', draft: buy },
        { name: 'unsupported', draft: { ...buy, type: 'live' } },
        { name: 'qty', draft: { ...buy, quantity: -5 } },
      ],
    })
    expect(prefs).toMatchObject({ size: 10, increment: 1, type: 'market', tif: 'day' })
    expect(prefs.templates.map((t) => t.name)).toEqual(['My entry', 'my entry'])
    expect(prefs.templates[0].draft).toEqual({ ...bracket, limitPrice: null })
    original.bracket[0].quantity = 20
    expect(prefs.templates[0].draft.bracket![0].quantity).toBe(10)
    expect(readPreferences(undefined).templates).toEqual([])
  })
  it('preserves target and stop prices, allocating indivisible shares only once', () => {
    const fields = exitLevels(bracket)
    const split = allocate([...fields, ...fields, ...fields], 11)
    expect(split.map((s) => s.quantity)).toEqual(['4', '4', '3'])
    expect(split.every((s) => s.target === '110' && s.stop === '90')).toBe(true)
    expect(fields[0].quantity).toBe('10')
  })
  it('draws OCO targets and stop triggers separately and removes obsolete triggers', () => {
    const lot = place(bracket)
    expect(stopLevels(lot.orders, 'SPY').get(90e4)).toEqual({ buy: 0, sell: 10, count: 1 })
    expect(workingLevels(lot.orders, 'SPY').get(110e4)).toEqual({ buy: 0, sell: 10, count: 1 })
    expect(stopLevels(lot.orders, 'AMD').size).toBe(0)
    const pending = place(trailing)
    expect(stopLevels(pending.orders, 'SPY').get(102e4)?.buy).toBe(10)
    const triggered = fill(pending, 105, 106)
    expect(stopLevels(triggered.orders, 'SPY').size).toBe(0)
    expect(workingLevels(triggered.orders, 'SPY').get(102.5e4)?.buy).toBe(10)
  })
})
describe('session P/L', () => {
  it('uses actual fills for opening buys and partial exits, even without a prior close', () => {
    const open = place(buy)
    const sold = place({ ...buy, quantity: 4, side: 'sell' }, open)
    const price = new Map([['SPY', { ...q(), last: 101, previousClose: null }]])
    expect(sessionProfit(sold, price, t).get('SPY')).toBe(2)
    expect(sessionProfit(open, price, t).get('SPY')).toBe(10)
  })
  it('uses prior close only for overnight shares and rejects stale dates or missing data', () => {
    const previous = place(buy, emptyBook('demo'), t - 86400)
    const sold = place({ ...buy, quantity: 4, side: 'sell' }, previous)
    const price = new Map([['SPY', { ...q(), last: 101 }]])
    expect(sessionProfit(sold, price, t).get('SPY')).toBe(32)
    expect(sessionProfit(sold, price, t + 86400).size).toBe(0)
    expect(sessionProfit(sold, new Map([['SPY', { ...q(), previousClose: null }]]), t).size).toBe(0)
    expect(sessionProfit(sold, new Map([['SPY', { ...q(), closeDate: '2026-12-16' }]]), t).size).toBe(0)
    expect(
      sessionProfit(
        sold,
        new Map([['SPY', { ...q(), closeDate: '2026-12-17', lastTime: null }]]),
        t + 86400,
      ).get('SPY'),
    ).toBe(20)
  })
})

describe('linked ladder prices and bracket staging', () => {
  it('uses signed price units, rounds a half-unit mark up and rejects unsafe inputs', () => {
    expect(linkedLevel(10001, 10004, 'mark', '-.0002')).toBe(10001)
    expect(linkedLevel(10001, 10004, 'bid', '+1.23')).toBe(22301)
    expect(linkedLevel(10001, 10004, 'ask', '-0.0001')).toBe(10003)
    for (const value of ['1.23456', '-2', '-.', '1e2', 'NaN', '--1', ''])
      expect(linkedLevel(10001, 10004, 'mark', value)).toBeNull()
    expect(linkedLevel(10001, null, 'bid', '0')).toBeNull()
    expect(linkedLevel(10005, 10004, 'mark', '0')).toBeNull()
    expect(linkedLevel(1, 3, 'bid', '-0.0001')).toBeNull()
  })
  it('enforces wrong-side blocks and rejects incomplete or unsafe exit arrangements', () => {
    expect(stageProblem('stop', 'buy', 120, 100, 120, 5)).toMatch(/above/)
    expect(stageProblem('stop', 'sell', 100, 100, 120, 5)).toMatch(/below/)
    expect(stageProblem('bracket3', 'sell', 110, 100, 120, 5)).toMatch(/buy/)
    expect(stageProblem('bracket3', 'buy', 110, 100, 120, 2)).toMatch(/one share/)
    expect(stageProblem('bracket3', 'buy', 110, 100, 120, 3)).toBeNull()
    expect(ladderExits('bracket3', 2, 100e4, 100e4, '1', '5')).toBeNull()
    expect(ladderExits('bracket3', 11, 100e4, 90e4, '1', '5')).toBeNull()
    expect(ladderExits('bracket2', 10, 100e4, 100e4, '0', '1')).toBeNull()
    expect(ladderExits('bracket2', 10, 100e4, 100e4, '1', '100')).toBeNull()
    expect(ladderExits('bracket2', 5, 100e4, 100e4)).toEqual([
      { quantity: '3', target: '', stop: '' },
      { quantity: '2', target: '', stop: '' },
    ])
    expect(ladderExits('bracket3', 11, 100e4, 100e4, '1.0001', '2.50')).toEqual([
      { quantity: '4', target: '101.0001', stop: '97.50' },
      { quantity: '4', target: '102.0002', stop: '97.50' },
      { quantity: '3', target: '103.0003', stop: '97.50' },
    ])
  })
  it('allowlists saved columns only, independent of staged prices and symbols', () => {
    expect(
      readColumns({ book: 'offset', height: 'large', orders: false, ticker: 'NVDA', limit: 100 }),
    ).toEqual({ book: 'offset', height: 'large', orders: false })
    expect(readColumns({ book: 'invalid', height: 1, orders: 0 })).toEqual({
      book: 'size',
      height: 'standard',
      orders: true,
    })
  })
})
