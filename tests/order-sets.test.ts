import { beforeEach, afterEach, it, describe, expect, vi } from 'vitest'
import type { Quote, Source } from '../shared/model.ts'
import {
  applyPaperEvent,
  confirmOrderSet,
  emptyBook,
  evaluateQuote,
  isPending,
  paperSymbols,
  reviewOrderSet,
  submission,
  type PaperDraft,
  type PaperEvent,
  type OrderSetMode,
} from '../src/broker/engine.ts'
import { PaperStore } from '../src/broker/store.ts'
import { cancellationImpact, reviewSymbol } from '../src/broker/symbolActions.ts'
import { paperStatus } from '../src/broker/presentation.ts'
import { workingLevels, stopLevels } from '../src/ladder/levels.ts'
import { orderEvent } from '../src/messages/events.ts'
import { activity, toCsv } from '../src/desktop/statement.ts'
const t = Date.parse('2026-11-27T17:59:50Z') / 1000
const tickers = ['SPY', 'QQQ', 'IWM', 'AAPL', 'MSFT', 'VTI', 'VXX', 'NVDA']
const buy = (symbol = 'SPY', quantity = 1): PaperDraft => ({
  symbol,
  side: 'buy',
  type: 'market',
  quantity,
  tif: 'gtc',
})
const sell = (symbol = 'SPY', quantity = 1): PaperDraft => ({ ...buy(symbol, quantity), side: 'sell' })
const resting = (symbol = 'SPY', quantity = 1): PaperDraft => ({
  ...buy(symbol, quantity),
  type: 'limit',
  limitPrice: 95,
})
const stop = (symbol = 'SPY'): PaperDraft => ({ ...buy(symbol), type: 'stop', stopPrice: 110 })
function feed(patches: Record<string, Partial<Quote>> = {}, at = t) {
  const result = new Map<string, Quote>()
  for (const symbol of tickers)
    result.set(symbol, {
      symbol,
      bid: 99,
      ask: 100,
      bidTime: at,
      askTime: at,
      lastTime: at,
      last: 99,
      bidSize: 20,
      askSize: 10,
      volume: 600,
      previousClose: 94,
      ...patches[symbol],
    })
  return result
}
function setup(source: Source = 'demo') {
  const storage = new Map<string, string>()
  const mock = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      storage.set(key, value)
    }),
  }
  const open = () => {
    const store = new PaperStore(source, () => mock)
    store.setWriter(true)
    return store
  }
  const store = open()
  const book = () => store.snapshot().book
  const orders = () => book().orders
  const status = () => orders().map((o) => o.status)
  const review = (mode: OrderSetMode, drafts: PaperDraft[], quotes = feed(), time = t) =>
    reviewOrderSet(book(), mode, drafts, quotes, time, true)
  const submit = (mode: OrderSetMode, drafts: PaperDraft[], quotes = feed(), time = t) =>
    store.submitSet(review(mode, drafts, quotes, time), quotes, time, true)
  const journal = (): PaperEvent[] => JSON.parse(storage.get(store.key)!).events
  const fail = () =>
    mock.setItem.mockImplementationOnce(() => {
      throw new Error('quota')
    })
  return { store, open, book, status, orders, review, submit, journal, fail, mock, storage }
}
beforeEach(() => {
  vi.useFakeTimers({ now: t * 1000 })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
describe('paper order sets', () => {
  it('commits Blast All in one entry with independent fills, reservations, cancellation, and filled-only statement rows', () => {
    const { store, book, orders, submit, status, journal, open } = setup()
    expect(submit('blast', [buy('SPY', 2), resting('QQQ'), stop('IWM')])).toBe(true)
    expect(status()).toEqual(['filled', 'working', 'working'])
    expect(book()).toMatchObject({ cash: 99800, reserved: 205, revision: 1 })
    expect(journal()).toHaveLength(1)
    expect(journal()[0].op).toBe('order-set')
    expect(JSON.stringify(journal())).not.toMatch(
      /bidSize|previousClose|lastTime|positions|account|accessToken/,
    )
    expect(store.cancel(orders()[1].id, t)).toBe(true)
    expect(book().reserved).toBe(110)
    store.match(feed({ IWM: { ask: 111 } }), t, true)
    expect(status()).toEqual(['filled', 'canceled', 'filled'])
    expect(book()).toMatchObject({ cash: 99689, reserved: 0 })
    expect(open().snapshot().book).toEqual(book())
    const data = activity(book(), '', '', '')
    expect(data.net).toBe(-311)
    expect(toCsv(data)).not.toContain('QQQ')
    expect(toCsv(data)).toContain('IWM,buy,stop,1,111')
  })
  it('reserves nothing for queued orders and stages two independent exits once the entry fills', () => {
    const { store, book, orders, submit, status, open } = setup()
    expect(
      submit('all', [
        resting('SPY', 3),
        { ...sell(), type: 'limit', limitPrice: 110 },
        { ...sell('SPY', 2), type: 'stop', stopPrice: 90 },
      ]),
    ).toBe(true)
    const prior = book()
    expect(status()).toEqual(['working', 'queued', 'queued'])
    expect(workingLevels(orders(), 'SPY').size).toBe(1)
    expect(stopLevels(orders(), 'SPY').size).toBe(0)
    expect(paperStatus(orders()[1])).toMatch(/after row 1/)
    expect(orderEvent(orders()[1]).text).toMatch(/^Queued/)
    expect(book().reserved).toBe(285)
    store.match(feed({ SPY: { bid: 93, ask: 94 } }), t, true)
    expect(prior.orders.map((o) => o.status)).toEqual(['working', 'queued', 'queued'])
    expect(prior.positions).toEqual([])
    expect(book()).toMatchObject({ cash: 99718, reserved: 0, positions: [{ quantity: 3, reserved: 3 }] })
    expect(status()).toEqual(['filled', 'working', 'working'])
    expect(store.cancel(orders()[1].id, t)).toBe(true)
    expect(book().positions[0].reserved).toBe(2)
    store.match(feed({ SPY: { bid: 89, ask: 90 } }), t, true)
    expect(status()).toEqual(['filled', 'canceled', 'filled'])
    expect(book().positions[0]).toMatchObject({ quantity: 1, reserved: 0 })
    expect(open().snapshot().book).toEqual(book())
  })
  it('walks eight sequential rows on a single fresh tick and retains subscriptions while queued', () => {
    const { book, store, submit, status, open, mock } = setup()
    const sequence = tickers.map((s) => buy(s))
    sequence[0] = resting()
    expect(submit('sequence', sequence)).toBe(true)
    expect(paperSymbols(book())).toEqual(tickers)
    expect(book().reserved).toBe(95)
    expect(status().filter((s) => s === 'queued')).toHaveLength(7)
    const before = book()
    store.match(feed({ SPY: { bid: 93, ask: 94 } }), t, false)
    expect(book()).toBe(before)
    store.match(feed({ SPY: { bid: 93, ask: 94 } }), t, true)
    expect(status()).toEqual(tickers.map(() => 'filled'))
    expect(book().cash).toBe(99206)
    expect(mock.setItem).toHaveBeenCalledTimes(2)
    expect(open().snapshot().book).toEqual(book())
    store.match(feed(), t, true)
    expect(mock.setItem).toHaveBeenCalledTimes(2)
  })
  it('does not spend future assets across independent siblings or rely on a delayed limit improving', () => {
    const { review, book } = setup()
    expect(() => review('blast', [buy(), sell()])).toThrow(/unreserved shares/)
    expect(() => review('all', [buy(), sell(), { ...sell(), type: 'limit', limitPrice: 104 }])).toThrow(
      /Row 3.*shares/,
    )
    expect(() => review('blast', [buy('SPY', 800), buy('QQQ', 201)])).toThrow(/Row 2.*cash/)
    expect(() => review('all', [resting(), { ...resting('QQQ', 100), limitPrice: 1001 }])).toThrow(
      /Row 2.*cash/,
    )
    const projected = review('sequence', [resting(), { ...resting('QQQ'), limitPrice: 110 }])
    expect(projected.projectedCash).toBe(99795)
    const sameTick = review('sequence', [buy(), { ...resting('QQQ'), limitPrice: 110 }])
    expect(sameTick.projectedCash).toBe(99800)
    expect(book()).toEqual(emptyBook('demo'))
  })
  it('rejects invalid and duplicate legs before committing any row', () => {
    const { review, book } = setup()
    for (const drafts of [
      [],
      [buy()],
      [...tickers.map((s) => buy(s)), buy('NVDA', 2)],
      [buy(), buy()],
      [buy(), buy('SPX')],
      [buy(), { ...buy('IWM'), quantity: 0.1 }],
      [buy(), { ...stop('IWM'), stopPrice: 99 }],
      [buy(), { ...stop('IWM'), type: 'stop-limit', limitPrice: 105 }],
      [buy(), { ...buy('QQQ'), bracket: [{ quantity: 1, stop: 90, target: 110 }] }],
      [buy(), { ...buy('QQQ'), type: 'trailing', trailAmount: 3 }],
      [buy(), { ...resting('QQQ'), rules: { join: 'any', conditions: [], submitAt: t + 2 } }],
    ] as PaperDraft[][])
      expect(() => review('sequence', drafts)).toThrow()
    expect(() => review('constructor' as OrderSetMode, [buy(), sell()])).toThrow(/type/)
    for (const patch of [{ ask: 96 }, { bidSize: 0 }, { askTime: t - 1 }, { closeDate: '2026-11-27' }]) {
      expect(() => review('blast', [buy(), buy('IWM')], feed({ IWM: patch }))).toThrow(/Row 2/)
    }
    expect(book().orders).toHaveLength(0)
  })
})
describe('release pricing, cancellation and expiry', () => {
  it('gives older sets priority when two newly released rows compete for the same cash', () => {
    const { store, submit, orders, book } = setup()
    expect(submit('sequence', [resting(), buy('QQQ', 650)])).toBe(true)
    expect(submit('sequence', [resting('AAPL'), buy('IWM', 650)])).toBe(true)
    store.match(feed({ SPY: { bid: 91, ask: 92 }, AAPL: { bid: 91, ask: 92 } }), t, true)
    expect(orders().find((o) => o.symbol === 'QQQ')?.status).toBe('filled')
    expect(orders().find((o) => o.symbol === 'IWM')?.status).toBe('canceled')
    expect(book().cash).toBe(34816)
  })
  it('holds a released market order for a post-fill quote across reloads and ignores stale or crossed sides', () => {
    const { store, open, orders, book, submit, status } = setup('aries')
    expect(submit('sequence', [resting(), buy('QQQ'), buy('IWM')])).toBe(true)
    vi.setSystemTime((t + 2) * 1000)
    const late = feed({ SPY: { bid: 93, ask: 94 }, QQQ: { askTime: t + 1 } }, t + 2)
    store.match(late, t + 2, true)
    expect(status()).toEqual(['filled', 'queued', 'queued'])
    expect(paperStatus(orders()[1])).toContain('fresh quote')
    expect(orderEvent(orders()[1]).text).toMatch(/^Awaiting quote/)
    expect(orders()[1].batch?.eligibleAt).toBe(t + 2)
    const replay = open()
    expect(replay.snapshot().book).toEqual(book())
    replay.match(feed({ QQQ: { bid: 101, ask: 100 } }, t + 2), t + 2, true)
    replay.match(feed({ QQQ: { askTime: t } }, t + 2), t + 2, true)
    expect(replay.snapshot().book).toEqual(book())
    vi.setSystemTime((t + 4) * 1000)
    replay.match(feed({ QQQ: { bid: 106, ask: 107 } }, t + 4), t + 4, true)
    expect(replay.snapshot().book.cash).toBe(99699)
    expect(replay.snapshot().book.orders.map((o) => o.status)).toEqual(['filled', 'filled', 'filled'])
  })
  it('does not release a marketable successor whose executable side predates an immediate entry', () => {
    const { store, orders, submit, status } = setup('aries')
    expect(submit('all', [buy(), buy('QQQ'), buy('IWM')], feed({ QQQ: { askTime: t - 1 } }))).toBe(true)
    expect(status()).toEqual(['filled', 'queued', 'filled'])
    expect(orders()[1].batch?.eligibleAt).toBe(t)
    store.match(feed(), t, true)
    expect(status()).toEqual(['filled', 'filled', 'filled'])
  })
  it('does not consume another reservation after funding changes while a row waits', () => {
    const { store, submit, orders, book, open } = setup()
    expect(submit('sequence', [resting(), buy('QQQ', 900), buy('IWM')])).toBe(true)
    expect(store.submit(resting('AAPL', 500), feed(), t, true)).toBe(true)
    expect(book().reserved).toBe(47595)
    store.match(feed({ SPY: { bid: 93, ask: 94 } }), t, true)
    expect(orders().map((o) => o.status)).toEqual(['working', 'filled', 'canceled', 'canceled'])
    expect(orders()[2].cancelReason).toMatch(/cash/)
    expect(orders()[3].cancelReason).toMatch(/Predecessor/)
    expect(book()).toMatchObject({ cash: 99906, reserved: 47500 })
    expect(open().snapshot().book).toEqual(book())
  })
  it('rechecks share capacity at release and cancels only the unfunded sibling', () => {
    const { book, orders, store, submit } = setup()
    expect(store.submit(buy('IWM', 3), feed(), t, true)).toBe(true)
    expect(submit('all', [resting(), sell('IWM', 3), buy('QQQ')])).toBe(true)
    expect(store.submit({ ...sell('IWM', 2), type: 'limit', limitPrice: 120 }, feed(), t, true)).toBe(
      true,
    )
    store.match(feed({ SPY: { bid: 90, ask: 91 } }), t, true)
    expect(orders().find((o) => o.batch?.index === 2)?.cancelReason).toMatch(/shares/)
    expect(orders().find((o) => o.batch?.index === 3)?.status).toBe('filled')
    expect(book().positions.find((p) => p.symbol === 'IWM')).toMatchObject({ quantity: 3, reserved: 2 })
  })
  it('resolves same-tick funding conflicts in row order for eligible siblings after a missing quote', () => {
    const { book, orders, store, submit } = setup('aries')
    expect(
      submit(
        'all',
        [buy(), buy('QQQ', 490), buy('IWM', 490)],
        feed({ QQQ: { askTime: t - 1 }, IWM: { askTime: t - 1 } }),
      ),
    ).toBe(true)
    store.match(feed({ QQQ: { ask: 150 }, IWM: { ask: 150 } }), t, true)
    expect(orders().map((o) => o.status)).toEqual(['filled', 'filled', 'canceled'])
    expect(book().cash).toBe(26400)
  })
  it('activates a gapped stop-limit at release without filling above its limit', () => {
    const { book, orders, store, submit, status } = setup()
    const stopLimit: PaperDraft = { ...stop('QQQ'), type: 'stop-limit', limitPrice: 111 }
    expect(submit('sequence', [resting(), stopLimit, buy('IWM')])).toBe(true)
    store.match(feed({ SPY: { bid: 92, ask: 94 }, QQQ: { bid: 119, ask: 120 } }), t, true)
    expect(status()).toEqual(['filled', 'working', 'queued'])
    expect(orders()[1].triggeredAt).toBe(t)
    expect(book().reserved).toBe(111)
    store.match(feed({ QQQ: { bid: 108, ask: 109 } }), t, true)
    expect(status()).toEqual(['filled', 'filled', 'filled'])
    expect(book()).toMatchObject({ cash: 99697, reserved: 0 })
  })
  it('expires DAY at the early close even without a feed, keeps independent GTC orders and removes descendants', () => {
    const { store, book, submit, status, open } = setup('aries')
    expect(submit('sequence', [resting(), { ...buy('QQQ'), tif: 'day' }, buy('IWM')])).toBe(true)
    expect(
      submit('all', [{ ...resting('VTI'), tif: 'day' }, buy('AAPL'), { ...buy('MSFT'), tif: 'day' }]),
    ).toBe(true)
    vi.setSystemTime((t + 10) * 1000)
    store.match(new Map(), t + 10, false)
    expect(status()).toEqual(['canceled', 'canceled', 'canceled', 'working', 'canceled', 'canceled'])
    expect(book().reserved).toBe(95)
    expect(open().snapshot().book).toEqual(book())
  })
  it('previews every cross-symbol dependent of a cancel, and refuses stale and incomplete reviews', () => {
    const { book, store, orders, status, submit } = setup()
    expect(submit('sequence', [resting(), buy('QQQ'), buy('AAPL'), buy('MSFT')])).toBe(true)
    const selected = orders()[1]
    const affected = cancellationImpact(orders(), [selected])
    expect(affected.map((o) => o.symbol)).toEqual(['QQQ', 'AAPL', 'MSFT'])
    expect(store.cancelGroup([selected], t)).toBe(false)
    const previous = reviewSymbol(book(), 'SPY', 'buy')
    expect(previous.orders).toHaveLength(4)
    expect(store.cancelGroup(affected, t)).toBe(true)
    expect(status()).toEqual(['working', 'canceled', 'canceled', 'canceled'])
    expect(book().reserved).toBe(95)
    expect(store.actOnSymbol(previous, feed(), t, true)).toBe(false)
    expect(store.actOnSymbol(reviewSymbol(book(), 'SPY', 'all'), feed(), t, true)).toBe(true)
    expect(book().reserved).toBe(0)
    expect(orders().some(isPending)).toBe(false)
  })
  it('flattens a symbol and cancels its cross-symbol dependency chain in one write only', () => {
    const { book, orders, store, submit, mock, open } = setup()
    expect(store.submit(buy('SPY', 5), feed(), t, true)).toBe(true)
    expect(submit('sequence', [resting(), buy('QQQ'), buy('IWM')])).toBe(true)
    const action = reviewSymbol(book(), 'SPY', 'flatten', feed().get('SPY'))
    expect(action.orders).toHaveLength(3)
    expect(store.actOnSymbol(action, feed(), t, true)).toBe(true)
    expect(mock.setItem).toHaveBeenCalledTimes(3)
    expect(book()).toMatchObject({ cash: 99995, positions: [], reserved: 0 })
    expect(orders().some(isPending)).toBe(false)
    expect(open().snapshot().book).toEqual(book())
  })
})
describe('order set journal and review hardening', () => {
  it('guards both directions of duplicates and blocks a second confirmation after a revision', () => {
    const { book, store, review, mock } = setup()
    const reviewed = review('blast', [buy(), buy('QQQ')])
    expect(store.submitSet(reviewed, feed(), t, true)).toBe(true)
    expect(store.submitSet(reviewed, feed(), t, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/account changed/)
    expect(store.submit(buy('QQQ'), feed(), t, true)).toBe(false)
    const next = review('all', [buy('IWM'), buy()])
    expect(store.submitSet(next, feed(), t, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/Duplicate/)
    expect(mock.setItem).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(900)
    expect(store.submit(buy('IWM'), feed(), t, true)).toBe(true)
    expect(store.submitSet(review('all', [buy('IWM'), buy()]), feed(), t, true)).toBe(false)
    expect(book().orders).toHaveLength(3)
  })
  it('takes an immutable review snapshot, rejects stale clock, feed, writer and quote regressions', () => {
    const { review, book, store, mock } = setup('aries')
    const drafts = [resting(), buy('IWM')]
    const checked = review('sequence', drafts)
    drafts[0].quantity = 200
    expect(checked.entries[0].draft.quantity).toBe(1)
    expect(Object.isFrozen(checked.entries[0].draft)).toBe(true)
    store.setWriter(false)
    expect(store.submitSet(checked, feed(), t, true)).toBe(false)
    store.setWriter(true)
    expect(store.submitSet(checked, feed(), t, false)).toBe(false)
    expect(store.submitSet(checked, feed({ IWM: { ask: 103 } }), t, true)).toBe(false)
    expect(store.submitSet(checked, feed({ SPY: { askTime: t - 1 } }), t, true)).toBe(false)
    expect(store.submitSet(checked, feed({ IWM: { bid: 101 } }), t, true)).toBe(false)
    vi.setSystemTime((t + 16) * 1000)
    expect(store.submitSet(checked, feed({}, t + 16), t + 16, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/expired/)
    expect(mock.setItem).not.toHaveBeenCalled()
    expect(book()).toEqual(emptyBook('aries'))
    expect(() =>
      confirmOrderSet(emptyBook('demo'), checked, feed(), t, true, 'wrong', t * 1000),
    ).toThrow(/changed/)
  })
  it('does not overwrite another writer’s changes during confirmation', () => {
    const { book, store, review, open, mock } = setup()
    const next = review('all', [buy(), buy('QQQ')])
    const other = open()
    expect(other.submit(buy('IWM'), feed(), t, true)).toBe(true)
    expect(store.submitSet(next, feed(), t, true)).toBe(false)
    expect(book()).toEqual(other.snapshot().book)
    expect(mock.setItem).toHaveBeenCalledTimes(1)
    expect(store.snapshot().error).toMatch(/another tab/)
  })
  it('preserves the entire prior state if any set write fails and recovers in a single retry', () => {
    const { book, store, review, status, fail, open, journal } = setup()
    const next = review('sequence', [resting(), buy('QQQ'), buy('IWM')])
    const first = book()
    fail()
    expect(store.submitSet(next, feed(), t, true)).toBe(false)
    expect(book()).toBe(first)
    expect(store.submitSet(next, feed(), t, true)).toBe(true)
    const before = book()
    fail()
    const update = feed({ SPY: { bid: 90, ask: 91 } })
    store.match(update, t, true)
    expect(book()).toBe(before)
    expect(status()).toEqual(['working', 'queued', 'queued'])
    expect(journal()).toHaveLength(1)
    expect(open().snapshot().book).toEqual(before)
    store.match(update, t, true)
    expect(status()).toEqual(['filled', 'filled', 'filled'])
    expect(book().cash).toBe(99709)
    expect(journal().map((e) => e.op)).toEqual(['order-set', 'fill', 'release', 'release'])
    expect(open().snapshot().book).toEqual(book())
  })
  it('rejects malformed events, guessed member IDs, unproven fills, disabled replacement and ineligible releases', () => {
    const { store, book, submit, journal, orders } = setup()
    expect(submit('sequence', [resting(), buy('IWM')])).toBe(true)
    const [first, child] = orders()
    const previous = book()
    const event = journal()[0]
    if (event.op !== 'order-set') throw new Error('Missing set')
    for (const bad of [
      { ...event, mode: 'bogus' },
      { ...event, id: 'second', entries: [event.entries[0]] },
      { ...event, id: 'third', entries: event.entries.map((row) => ({ ...row, quotedAt: t + 1 })) },
      { ...event, id: 'fourth', entries: [event.entries[0], event.entries[0]] },
      { ...event, id: 'fifth', entries: event.entries.map((row) => ({ ...row, reference: -1 })) },
    ])
      expect(() => applyPaperEvent(emptyBook('demo'), bad as PaperEvent)).toThrow()
    expect(() => applyPaperEvent(previous, event)).toThrow()
    for (const id of [first.id, child.id, event.id]) {
      expect(() =>
        applyPaperEvent(previous, submission(previous, buy(), feed().get('SPY'), t, id, t * 1000)),
      ).toThrow()
    }
    for (const bad of [
      { op: 'release', id: child.id, time: t, price: 100, quotedAt: t },
      { op: 'fill', id: child.id, time: t, price: 100, quotedAt: t },
      { op: 'fill', id: first.id, time: t, price: 94 },
      { op: 'fill', id: first.id, time: t, price: 94, quotedAt: t - 1 },
      { op: 'release', id: first.id, time: t, price: 100, quotedAt: t },
    ] as PaperEvent[])
      expect(() => applyPaperEvent(previous, bad)).toThrow()
    expect(store.submit(resting('SPY', 3), feed(), t, true, first)).toBe(false)
    expect(store.snapshot().error).toMatch(/order set/)
    expect(book()).toBe(previous)
    expect(evaluateQuote(child, feed().get('IWM'), t, 'demo')).toBeNull()
  })
  it('refuses a corrupted dependency journal instead of publishing partial replay', () => {
    const { store, submit, journal, orders, storage, open } = setup()
    expect(submit('all', [resting(), buy('IWM')])).toBe(true)
    const corrupt = [
      ...journal(),
      { op: 'release', id: orders()[1].id, time: t, price: 100, quotedAt: t },
    ]
    storage.set(store.key, JSON.stringify({ v: 1, source: 'demo', events: corrupt }))
    const damaged = open()
    expect(damaged.snapshot().writable).toBe(false)
    expect(damaged.snapshot().error).toContain('could not be verified')
    expect(damaged.snapshot().book).toEqual(emptyBook('demo'))
    expect(damaged.submit(buy(), feed(), t, true)).toBe(false)
    expect(damaged.reset()).toBe(true)
    expect(open().snapshot().writable).toBe(true)
  })
})
