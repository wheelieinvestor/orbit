import { describe, expect, it } from 'vitest'
import {
  day,
  capacity,
  messagesFor,
  matchMessages,
  readArchive,
  receive,
  orderEvent,
  toMessageCsv,
  type DeskEvent,
} from '../src/messages/events.ts'
import type { PaperOrder } from '../src/broker/engine.ts'

const stamp = Date.parse('2026-12-21T22:00Z')
const raw: PaperOrder = {
  id: 'a',
  symbol: 'NVDA',
  quantity: 5,
  side: 'buy',
  type: 'limit',
  limitPrice: 125.75,
  status: 'working',
  fillPrice: null,
  createdAt: 1800000000,
  updatedAt: 1800000000,
  fee: 0,
}
const row = orderEvent(raw)
describe('Message Center', () => {
  it('keeps each state change once and retains distinct market and received timestamps', () => {
    const filled = orderEvent({ ...raw, status: 'filled', fillPrice: 125.5 })
    const first = receive([], [row, row], stamp)
    const second = receive(first, [row, filled], stamp + 1)
    expect(second).toHaveLength(2)
    expect(second[0]).toMatchObject({ read: false, at: raw.updatedAt, received: stamp + 1 })
    expect(second[0].text).toContain('$125.50')
    expect(second[1].text).toContain('$125.75')
    expect(new Set([row.id, filled.id, orderEvent({ ...raw, status: 'canceled' }).id]).size).toBe(3)
  })
  it('applies the 24-hour receipt boundary, invalid clocks, duplicate rows and the cap', () => {
    const old = receive([], [row], stamp)
    expect(readArchive(old, stamp + day - 1)).toHaveLength(1)
    expect(readArchive(old, stamp + day)).toHaveLength(0)
    expect(readArchive(old, stamp - 1)).toHaveLength(0)
    expect(
      readArchive(
        [
          null,
          { ...old[0], at: Infinity },
          { ...old[0], category: 'broker' },
          { ...old[0], symbol: 'malformed' },
          ...old,
          ...old,
        ],
        stamp,
      ),
    ).toEqual(old)
    const batch = Array.from({ length: capacity + 5 }, (_, i) => ({ ...row, id: String(i) }))
    expect(receive([], batch, stamp)).toHaveLength(capacity)
  })
  it('keeps alert, study, option and stock identities separate', () => {
    const events = messagesFor(
      [raw],
      [{ id: 'a', underlying: 'NVDA', expiry: '2026-12-18', opened: 90, legs: [] }],
      [
        {
          id: 'a',
          alertId: 'b',
          symbol: 'NVDA',
          threshold: 150,
          price: 151,
          direction: 'above',
          quoteTime: 55,
          at: 56,
          read: false,
        },
      ],
      [
        {
          key: 'a',
          symbol: 'AAPL',
          time: 45,
          value: 40,
          title: 'RSI',
          interval: '5m',
          threshold: 42,
          side: 'below',
        },
      ],
    )
    const entries = receive([], events, stamp)
    expect(entries).toHaveLength(4)
    expect(matchMessages(entries, 'All', 'nvda', false)).toHaveLength(3)
    expect(matchMessages(entries, 'Studies', 'rsi', true)[0]).toMatchObject({ at: 45, symbol: 'AAPL' })
    expect(matchMessages([{ ...entries[0], read: true }], 'All', '', true)).toEqual([])
  })
  it('escapes untrusted spreadsheet cells and control characters when exporting a local selection', () => {
    const bad: DeskEvent = { ...row, text: '\t=VALUE("12")\r\n,+12' }
    const csv = toMessageCsv(receive([], [bad], stamp))
    expect(csv).toContain(`"' =VALUE(""12"")  ,+12"`)
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2)
  })
})
