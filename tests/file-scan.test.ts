import { it, describe, expect } from 'vitest'
import { parseSnapshot, readSnapshot } from '../src/discovery/fileScan.ts'
import { scan, emptyQuery, initialSort } from '../src/discovery/market.ts'

describe('isolated scanner CSVs', () => {
  it('accepts standard quotes and aliases, computes spread and change with the shared quote conventions', () => {
    const rows = parseSnapshot(
      '\uFEFFTicker,Company,Price,Previous Close,Vol,Bid,Ask,Timestamp,Change %\r\n"brk.b","A, ""B""","$1,000.00",800,"1,000,000",990,1010,2026-01-02T14:33:00Z,-5%\r\nNVDA,Demo,20,,1000,21,19,1700000000,-4.5%\n',
    )
    expect(rows[0]).toMatchObject({
      symbol: 'BRK.B',
      last: 1000,
      delta: 200,
      pct: 25,
      volume: 1e6,
      spread: 2,
      lastTime: Date.parse('2026-01-02T14:33:00Z') / 1000,
    })
    expect(rows[1]).toMatchObject({ pct: -4.5, delta: null, spread: null })
    expect(scan(rows, { ...emptyQuery, spreadMax: '2', volMin: '1000000' }, initialSort)).toEqual([
      rows[0],
    ])
  })
  it('preserves missing fields and handles case-insensitive headers', () => {
    const rows = parseSnapshot('sYMBOL,last_price,Volume\nAAPL,1,\nXYZ,20,N/A\n')
    expect(rows[0]).toMatchObject({
      pct: null,
      delta: null,
      bid: null,
      ask: null,
      volume: null,
      lastTime: null,
    })
    expect(scan(rows, { ...emptyQuery, pctMax: '0' }, initialSort)).toHaveLength(0)
  })
  it('accepts exactly 10,000 rows with or without a trailing newline and rejects larger files before rendering', () => {
    const csv = 'symbol,last\n' + Array.from({ length: 10000 }, (_, i) => 'A' + i + ',' + i).join('\n')
    expect(parseSnapshot(csv)).toHaveLength(10000)
    expect(parseSnapshot(csv + '\n')).toHaveLength(10000)
    expect(() => parseSnapshot(csv + '\nZZ,1')).toThrow(/10,000/)
    expect(() => parseSnapshot(csv + '\n\n\n')).toThrow(/10,000/)
  })
  it.each([
    'AAPL,200',
    'symbol,price,last\nAMD,5,10',
    'symbol,last\nF,10\nf,11',
    'symbol,last\nF,-1',
    'symbol,last\nF,1e9',
    'symbol,last\nAMD,=5+1',
    'symbol,last\n@cmd,100',
    'symbol,last\n"F"x,200',
    'symbol,last\n""F",1',
    'symbol,last\nF,"1',
    'symbol,last\nF,1,2',
    'symbol,last\nF,',
    'symbol,last\nF,\0',
    'symbol,last,volume\nF,1,1.25',
    'symbol,last,volume\nF,1,"1,23"',
    'symbol,last,lastTime\nF,1,2026-02-30T00:00:00Z',
    'symbol,last,bid\nF,1,-2',
    'symbol,last,notes\nF,1,' + 'x'.repeat(2048),
    Array.from({ length: 65 }, () => 'x').join(','),
  ])('rejects invalid or ambiguous input #%#', (csv) => expect(() => parseSnapshot(csv)).toThrow())
  it('checks the byte limit before reading and refuses non UTF-8', async () => {
    await expect(readSnapshot({ size: 4194305 } as File)).rejects.toThrow(/4 MiB/)
    await expect(readSnapshot(new File([new Uint8Array([255])], 'invalid.csv'))).rejects.toThrow(/UTF-8/)
  })
})
