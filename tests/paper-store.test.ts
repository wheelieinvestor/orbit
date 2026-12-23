import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PaperStore } from '../src/broker/store.ts'
import { emptyBook, type PaperDraft } from '../src/broker/engine.ts'
import type { Quote, Source } from '../shared/model.ts'

const time = Date.parse('2026-12-17T20:42:00Z') / 1000
const draft: PaperDraft = { symbol: 'SPY', quantity: 1, side: 'buy', type: 'market' }
function quotes(changes: Partial<Quote> = {}) {
  const quote: Quote = {
    symbol: 'SPY',
    last: 99.5,
    bid: 99,
    ask: 100,
    volume: 123456789,
    lastTime: time,
    bidTime: time,
    askTime: time,
    bidSize: 100,
    askSize: 100,
    previousClose: 100,
    ...changes,
  }
  return new Map([[quote.symbol, quote]])
}

function setup() {
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
  }
  const open = (source: Source = 'demo') => {
    const store = new PaperStore(source, () => storage)
    store.setWriter(true)
    return store
  }
  return { memory, storage, open }
}
beforeEach(() => {
  vi.useFakeTimers({ now: time * 1000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Paper persistence and duplicate protection', () => {
  it('prevents double submits across instances but allows deliberate repeats and separate accounts', () => {
    const { open, memory } = setup()
    const store = open()
    expect(store.submit(draft, quotes(), time, true)).toBe(true)
    expect(store.submit(draft, quotes(), time, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/Duplicate/)
    const restored = open()
    expect(restored.submit(draft, quotes(), time, true)).toBe(false)
    expect(restored.snapshot().book.orders).toHaveLength(1)
    vi.advanceTimersByTime(901)
    expect(restored.submit(draft, quotes(), time, true)).toBe(true)
    expect(restored.snapshot().book.cash).toBe(99800)
    const second = open('aries')
    expect(second.snapshot().book).toEqual(emptyBook('aries'))
    expect(second.submit(draft, quotes(), time, true)).toBe(true)
    expect(second.snapshot().book.cash).toBe(99900)
    expect(restored.reset()).toBe(true)
    expect(open('demo').snapshot().book).toEqual(emptyBook('demo'))
    expect(open('aries').snapshot().book.cash).toBe(99900)
    expect(memory.get(second.key)).not.toContain('123456789')
  })

  it('stores limits and evaluates them once while available, never by historical crossings or another name', () => {
    const { open } = setup()
    const store = open()
    const limit = { ...draft, type: 'limit' as const, quantity: 3, limitPrice: 97 }
    expect(store.submit(limit, quotes(), time, true)).toBe(true)
    expect(store.snapshot().book.reserved).toBe(291)
    const revived = open()
    revived.match(quotes({ ask: 96, bid: 95, symbol: 'NVDA' }), time, true)
    revived.match(quotes({ ask: 96, bid: 95 }), time, false)
    revived.match(quotes({ last: 95 }), time, true)
    expect(revived.snapshot().book.orders[0].status).toBe('working')
    revived.match(quotes({ ask: 96, bid: 95 }), time, true)
    revived.match(quotes({ ask: 95, bid: 94 }), time, true)
    expect(revived.snapshot().book.orders[0]).toMatchObject({
      symbol: 'SPY',
      status: 'filled',
      fillPrice: 96,
    })
    expect(revived.snapshot().book).toMatchObject({ cash: 99712, reserved: 0, revision: 2 })
    expect(open().snapshot().book).toEqual(revived.snapshot().book)
  })

  it('retains cost, reservations and canceled records after restart, without duplicate cancellation', () => {
    const { open } = setup()
    const store = open()
    store.submit({ ...draft, quantity: 5 }, quotes(), time, true)
    store.submit(
      { ...draft, side: 'sell', type: 'limit', quantity: 3, limitPrice: 109 },
      quotes(),
      time,
      true,
    )
    store.submit({ ...draft, type: 'limit', quantity: 4, limitPrice: 92 }, quotes(), time, true)
    const [buy, sell] = store.snapshot().book.orders
    expect(store.cancel(buy.id, time)).toBe(true)
    expect(store.cancel(buy.id, time)).toBe(false)
    const recovered = open()
    expect(recovered.snapshot().book.reserved).toBe(0)
    expect(recovered.snapshot().book.positions[0].reserved).toBe(3)
    expect(recovered.cancel(sell.id, time)).toBe(true)
    expect(open().snapshot().book.positions[0].reserved).toBe(0)
    expect(
      open()
        .snapshot()
        .book.orders.map((o) => o.status),
    ).toEqual(['canceled', 'canceled', 'filled'])
  })

  it('checks current wall time again on public submit and fill, including missed refreshes', () => {
    const { open } = setup()
    const store = open('aries')
    expect(store.submit({ ...draft, type: 'limit', limitPrice: 98 }, quotes(), time, true)).toBe(true)
    vi.advanceTimersByTime(16000)
    expect(store.submit(draft, quotes(), time, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/stale/i)
    store.match(quotes({ ask: 97, bid: 96 }), time, true)
    expect(store.snapshot().book.orders[0].status).toBe('working')
    const closed = Date.parse('2026-12-17T21:00:00Z') / 1000
    vi.setSystemTime(closed * 1000)
    store.match(quotes({ ask: 97, bid: 96, askTime: closed, bidTime: closed }), time, true)
    expect(store.snapshot().book.orders[0].status).toBe('working')
    expect(store.cancel(store.snapshot().book.orders[0].id, time)).toBe(true)
  })

  it('keeps the paper account unchanged on quote errors, write failures, lost leases and stale tabs', () => {
    const { open, storage } = setup()
    const first = open(),
      second = open()
    const changes = vi.fn()
    const stop = first.subscribe(changes)
    expect(first.submit(draft, quotes(), time, false)).toBe(false)
    expect(first.snapshot().book.orders).toHaveLength(0)
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => {
      throw new Error('over quota')
    })
    expect(first.submit(draft, quotes(), time, true)).toBe(false)
    expect(first.snapshot().book).toEqual(emptyBook('demo'))
    expect(first.submit(draft, quotes(), time, true)).toBe(true)
    expect(second.submit({ ...draft, quantity: 3 }, quotes(), time, true)).toBe(false)
    expect(second.snapshot().error).toMatch(/changed in another tab/)
    expect(second.snapshot().book).toEqual(first.snapshot().book)
    first.setWriter(false)
    expect(first.reset()).toBe(false)
    expect(first.submit({ ...draft, quantity: 2 }, quotes(), time, true)).toBe(false)
    expect(first.snapshot().writable).toBe(false)
    expect(open().snapshot().book.cash).toBe(99900)
    expect(changes).toHaveBeenCalled()
    stop()
  })

  it('preserves unparseable or inconsistent ledgers until an explicit successful reset', () => {
    const { open, memory } = setup()
    const key = open().key
    for (const record of [
      '{incomplete',
      JSON.stringify({ v: 1, source: 'aries', events: [] }),
      JSON.stringify({ v: 1, source: 'demo', events: [{ op: 'fill', id: 'unknown', time, price: 1 }] }),
      JSON.stringify({
        v: 1,
        source: 'demo',
        events: [
          {
            op: 'submit',
            id: 'oops',
            time,
            wall: time * 1000,
            price: 10,
            draft: { ...draft, side: 'sell' },
          },
        ],
      }),
    ]) {
      memory.set(key, record)
      const store = open()
      expect(store.snapshot().writable).toBe(false)
      expect(store.snapshot().error).toMatch(/verified/)
      expect(store.submit(draft, quotes(), time, true)).toBe(false)
      expect(memory.get(key)).toBe(record)
      expect(store.reset()).toBe(true)
      expect(store.snapshot().book).toEqual(emptyBook('demo'))
      expect(open().snapshot().writable).toBe(true)
    }
  })

  it('does not clear a prior account when access to browser storage is blocked', () => {
    const { storage, open, memory } = setup()
    const store = open()
    store.submit(draft, quotes(), time, true)
    const previous = memory.get(store.key)
    vi.spyOn(storage, 'getItem').mockImplementation(() => {
      throw new Error('disabled')
    })
    store.reload()
    expect(store.snapshot().writable).toBe(false)
    expect(store.reset()).toBe(false)
    expect(memory.get(store.key)).toBe(previous)
  })

  it('applies multiple eligible limits in a single refresh and never spends reserved cash twice', () => {
    const { open } = setup()
    const store = open()
    for (const limitPrice of [92, 94, 96])
      expect(
        store.submit({ ...draft, type: 'limit', limitPrice, quantity: 300 }, quotes(), time, true),
      ).toBe(true)
    expect(store.submit({ ...draft, quantity: 200 }, quotes(), time, true)).toBe(false)
    store.match(quotes({ ask: 91, bid: 90 }), time, true)
    expect(store.snapshot().book).toMatchObject({ reserved: 0, cash: 18100, revision: 6 })
    expect(store.snapshot().book.positions[0].quantity).toBe(900)
    expect(open().snapshot().book).toEqual(store.snapshot().book)
  })
})
