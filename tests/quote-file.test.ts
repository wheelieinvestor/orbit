import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import {
  excelLookup,
  linkSnapshot,
  quoteTable,
  requireSnapshot,
  type LocalQuoteFile,
  type Sheet,
} from '../src/desktop/quoteFile.ts'
import { quoteFields } from '../src/lib/store.ts'

const q: Quote = {
  symbol: 'NVDA',
  last: 90,
  previousClose: 100,
  bid: 89.98,
  ask: 90.05,
  bidSize: 5,
  askSize: 8,
  volume: 5000,
  lastTime: 1704067200,
  bidTime: 1704067201,
  askTime: null,
}
const data = new Map([
  [q.symbol, q],
  ['BRK.B', { ...q, symbol: 'BRK.B', last: 505 }],
])
const plan: Sheet = {
  symbols: ['BRK.B', 'NVDA'],
  columns: ['last', 'change', 'spread', 'lastTime'],
  source: 'demo',
}

describe('single-cell workbook lookups', () => {
  it('isolates formulas from both values-only exports and the quote source', () => {
    const table = quoteTable(plan, data)
    const formula = excelLookup(plan, 'BRK.B', 'change')!
    expect(formula).toMatch(/^=IFERROR\(IF\(AND\(/)
    expect(formula).toContain('MATCH("BRK.B",OrbitQuotes!$A$2:$A$1025,0)')
    expect(formula).toContain('MATCH("Chg %",OrbitQuotes!$A$1:$T$1,0)')
    expect(formula).toContain('="Simulated"')
    expect(formula).toContain('COUNTBLANK(')
    expect(formula).toContain('COUNT(INDEX(')
    expect(formula).not.toMatch(/Aries|505|https?:|\[|\]|\|/i)
    expect(excelLookup({ ...plan, source: 'aries' }, 'NVDA', 'last')).toContain('="Aries"')
    expect(table.csv + table.tsv).not.toContain('=')
  })
  it('accepts only reviewed numeric fields, trusted symbols and current quote sheets', () => {
    expect(excelLookup(plan, 'X', 'last')).toBeNull()
    expect(excelLookup(plan, 'NVDA', 'ask')).toBeNull()
    expect(excelLookup(plan, 'NVDA', 'lastTime')).toBeNull()
    expect(excelLookup({ ...plan, closeDate: '2026-12-18' }, 'NVDA', 'last')).toBeNull()
    for (const symbol of ['*', '?', 'NVDA"', 'ABC|D', 'AAA\nZZZ', "='[book]Data'!A1"]) {
      expect(excelLookup({ ...plan, symbols: [symbol] }, symbol, 'last')).toBeNull()
    }
    const invalid = 'Name"!' as 'last'
    expect(excelLookup({ ...plan, columns: [invalid] }, 'NVDA', invalid)).toBeNull()
    for (const field of quoteFields) {
      if (field !== 'lastTime')
        expect(excelLookup({ ...plan, columns: [field] }, 'NVDA', field)).toBeTruthy()
    }
  })
})

function local() {
  const f = {
    bytes: 'ok',
    writes: 0,
    closed: 0,
    aborted: 0,
    blocked: false,
    onWrite: () => {},
    onLock: () => {},
  }
  const file: LocalQuoteFile = {
    name: 'quotes.csv',
    async getFile() {
      return new Blob([f.bytes])
    },
    async requestPermission() {
      return 'granted'
    },
    async createWritable(options) {
      expect(options.mode).toBe('exclusive')
      if (f.blocked) throw new Error('denied')
      f.onLock()
      let tmp = ''
      return {
        async write(data) {
          f.writes++
          tmp = data
          f.onWrite()
        },
        async close() {
          f.closed++
          f.bytes = tmp
        },
        async abort() {
          f.aborted++
        },
      }
    },
  }
  const controller = new AbortController()
  return { state: f, controller, file, write: linkSnapshot(file, f.bytes, controller.signal) }
}

describe('local quote tables', () => {
  it('preserves order, raw percent units, precise spread and UTC provenance with no custom formula text', () => {
    const out = quoteTable(
      {
        ...plan,
        custom: new Map([
          ['BRK.B', NaN],
          ['NVDA', -1.25],
        ]),
      },
      data,
    )
    expect(out.rows[1]).toEqual([
      'NVDA',
      '-1.25',
      '90',
      '-10',
      '0.07',
      '2024-01-01T00:00:00.000Z',
      '2024-01-01T00:00:01.000Z',
      '',
      '',
      'Simulated',
    ])
    expect(out.csv.split('\r\n')[1]).toMatch(/^BRK.B,,505,/)
    expect(out.tsv).toContain('Symbol\tCustom snapshot\tLast')
    expect(out.csv).not.toContain('NaN')
  })
  it('labels closing prices without claiming an active market or print timestamp', () => {
    const closeDate = '2026-12-18'
    const out = quoteTable(
      { ...plan, columns: ['last', 'bid'], symbols: ['NVDA'], source: 'aries', closeDate },
      new Map([['NVDA', { ...q, closeDate }]]),
    )
    expect(out.header).toEqual(['Symbol', 'Close', 'Bid', 'Trade UTC', 'Session close date', 'Source'])
    expect(out.rows[0]).toEqual(['NVDA', '90', '', '', closeDate, 'Aries'])
  })
  it('rejects changed sessions, missing or mismatched symbols, excessive columns and untrusted fields', () => {
    for (const changed of [
      { symbols: ['=SUM(1,1)'] },
      { symbols: ['NVDA', 'NVDA'] },
      { symbols: ['NVDA', 'GOOD'] },
      { columns: ['@name'] },
      { columns: quoteFields.slice(0, 13) },
      { source: '-unsafe' },
      { closeDate: '2026-12-18' },
      { closeDate: '\t=1' },
      { symbols: [] },
    ])
      expect(() => quoteTable({ ...plan, ...changed } as Sheet, data)).toThrow()
    expect(() => quoteTable(plan, new Map([['BRK.B', q]]))).toThrow()
  })
  it('all selectable column sets are rectangular, with no stray commas or duplicate headings', () => {
    for (let i = 0; i < quoteFields.length; i += 12) {
      const out = quoteTable({ ...plan, columns: quoteFields.slice(i, i + 12) }, data)
      expect(new Set(out.header).size).toBe(out.header.length)
      for (const line of out.csv.trim().split('\r\n'))
        expect(line.split(',')).toHaveLength(out.header.length)
    }
  })
})

describe('limited file updates', () => {
  it('requires the exact CSV before linking, including original byte count and type', async () => {
    const { state, file } = local()
    await expect(requireSnapshot({ ...file, name: 'bank.xlsx' }, 'ok')).rejects.toThrow()
    for (const mismatch of ['\uFEFFok', 'no', 'too long', '']) {
      state.bytes = mismatch
      await expect(requireSnapshot(file, 'ok')).rejects.toThrow()
    }
    expect(state.writes).toBe(0)
  })
  it('skips duplicate values and overlapping writes, preserving the last successful snapshot', async () => {
    const { write, state } = local()
    expect(await write('ok')).toBe(false)
    expect(await Promise.all([write('next'), write('newer')])).toEqual([true, false])
    expect(await write('next')).toBe(false)
    expect(await write('newer')).toBe(true)
    expect(state).toMatchObject({ bytes: 'newer', writes: 2, closed: 2, aborted: 0 })
  })
  it.each(['before', 'lock', 'write'])('does not replace an edited file (%s)', async (stage) => {
    const { write, state } = local()
    const edit = () => {
      state.bytes = 'me'
    }
    if (stage === 'before') edit()
    if (stage === 'lock') state.onLock = edit
    if (stage === 'write') state.onWrite = edit
    await expect(write('new')).rejects.toThrow()
    expect(state).toMatchObject({ closed: 0, bytes: 'me', aborted: stage === 'before' ? 0 : 1 })
  })
  it('aborts a pending write when leaving the desk and never resumes it', async () => {
    const { write, state, controller } = local()
    state.onWrite = () => controller.abort()
    await expect(write('hidden')).rejects.toThrow()
    expect(await write('later')).toBe(false)
    expect(state).toMatchObject({ closed: 0, bytes: 'ok', aborted: 1 })
  })
  it('fails closed when access is revoked or the stream fails', async () => {
    const { write, state } = local()
    state.blocked = true
    await expect(write('new')).rejects.toThrow('denied')
    state.blocked = false
    state.onWrite = () => {
      throw new Error('storage')
    }
    await expect(write('new')).rejects.toThrow('storage')
    expect(state).toMatchObject({ closed: 0, bytes: 'ok', aborted: 1 })
  })
})
