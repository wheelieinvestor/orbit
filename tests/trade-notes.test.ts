import { expect, it } from 'vitest'
import type { PaperOrder } from '../src/broker/engine.ts'
import { fillKey, paperFill, parseFill } from '../src/journal/paperFill.ts'
import { blank, noteUnchanged, parseJournal, saveNote } from '../src/journal/state.ts'

const at = 1797540120
const order: PaperOrder = {
  id: 'example_s1_exit_2',
  symbol: 'NVDA',
  status: 'filled',
  side: 'sell',
  type: 'oco',
  createdAt: at - 90,
  updatedAt: at,
  fee: 0,
  quantity: 3,
  fillPrice: 184.1234,
  stopPrice: 182,
  parentId: 'example_s1',
}
const fill = paperFill('demo', order)!

it('links only a completed execution and stores just its immutable paper terms', () => {
  for (const status of ['working', 'queued', 'canceled'] as const)
    expect(paperFill('demo', { ...order, status })).toBeUndefined()
  expect(paperFill('demo', { ...order, fillPrice: null })).toBeUndefined()
  expect(fill).toEqual({
    source: 'demo',
    orderId: order.id,
    symbol: 'NVDA',
    side: 'sell',
    quantity: 3,
    price: 184.1234,
    at,
  })
  expect(parseFill({ ...fill, extra: 'drop this field' })).toEqual(fill)
  for (const change of [
    { orderId: 'fresh_s1_exit_2' },
    { source: 'aries' as const },
    { symbol: 'AMD' },
    { at: at + 1 },
    { side: 'buy' as const },
    { price: 184.1235 },
    { quantity: 4 },
  ])
    expect(fillKey({ ...fill, ...change })).not.toBe(fillKey(fill))
})

it('rejects malformed or cross-source attachments and preserves plain notes', () => {
  const base = saveNote(blank(), 'plain', 'AMD', 'Plain', at, false).state
  const saved = saveNote(base, 'linked', 'NVDA', 'First exit', at, false, fill).state
  expect(parseJournal(JSON.parse(JSON.stringify(saved)), 'demo')).toEqual(saved)
  expect(parseJournal(saved, 'aries')).toEqual(base)
  expect(saveNote(base, 'bad', 'AMD', 'No', at, false, fill).state).toBe(base)
  for (const changed of [
    { source: 'other' },
    { orderId: 'bad id' },
    { symbol: 'AMD' },
    { quantity: 1.5 },
    { quantity: 0 },
    { price: NaN },
    { price: 3.12345 },
    { price: -1 },
    { at: 0 },
    { side: 'other' },
  ])
    expect(parseJournal({ notes: [{ ...saved.notes[0], fill: { ...fill, ...changed } }] })).toEqual(
      blank(),
    )
})

it('keeps note identity during edits and distinguishes two edits in the same second', () => {
  const saved = saveNote(blank(), 'n', 'NVDA', 'First exit', at, false, fill).state
  const edited = saveNote(saved, 'n', 'NVDA', 'Target', at, true).state
  expect(edited.notes[0].fill).toEqual(fill)
  expect(
    saveNote(edited, 'n', 'NVDA', 'Wrong fill', at, true, { ...fill, orderId: 'other' }).state,
  ).toBe(edited)
  expect(noteUnchanged(parseJournal(edited), edited.notes[0])).toBe(true)
  expect(
    noteUnchanged(saveNote(edited, 'n', 'NVDA', 'Other edit', at, true).state, edited.notes[0]),
  ).toBe(false)
  expect(noteUnchanged(blank(), edited.notes[0])).toBe(false)
  expect(noteUnchanged(edited, { ...edited.notes[0], fill: { ...fill, orderId: 'other' } })).toBe(false)
})
