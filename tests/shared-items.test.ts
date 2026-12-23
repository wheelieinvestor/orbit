import { describe, expect, it } from 'vitest'
import { defaultWorkspace } from '../src/lib/store.ts'
import { exportPortable } from '../src/components/workspacePortable.ts'
import { exportDisplay } from '../src/desktop/displayFile.ts'
import { encode, maxHistory, parseHistory, parseItem, summary } from '../src/transfers/catalog.ts'
const list = { name: 'Set A', symbols: ['BRK.B', 'NVDA'] }
const raw = { format: 'orbit.watchlist', version: 1, watchlist: list }
const text = JSON.stringify(raw)
const file = (x: unknown) => parseItem(JSON.stringify(x))
const row = { at: 1748000, id: '0a123', action: 'Imported', text }
describe('Shared Items', () => {
  it('transfers only the validated parts of each format', () => {
    const display = exportDisplay('demo', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    })
    const docs = [exportPortable(defaultWorkspace()), display, text]
    expect(docs.map((doc) => parseItem(doc).kind)).toEqual(['Workspace', 'Chart settings', 'Watchlist'])
    for (const doc of docs) {
      const item = parseItem(doc)
      expect(summary(item)).toBeTruthy()
      expect(parseItem(encode(item))).toEqual(item)
      expect(() => file({ ...JSON.parse(doc), account: 'untrusted' })).toThrow()
    }
    const extra = { ...list, positions: ['private data'] }
    expect(encode({ kind: 'Watchlist', data: extra })).toEqual(text)
  })
  it('rejects malformed, empty, duplicated and oversized lists and hidden name overrides', () => {
    const malicious = [
      null,
      {},
      [],
      { ...raw, version: '1' },
      { ...raw, format: 'orbit.order' },
      { ...raw, positionId: '1' },
    ]
    for (const bad of malicious) expect(() => file(bad)).toThrow()
    for (const name of [
      '',
      null,
      {},
      [],
      'a '.repeat(22),
      'AA\u202eZ',
      '  A',
      '\nfoo',
      'bad\u0000end',
      '\u2066x',
      'Z\ud800',
    ])
      expect(() => file({ ...raw, watchlist: { ...list, name } })).toThrow()
    for (const symbols of [
      [],
      [123],
      ['NVDA', 'NVDA'],
      ['aapl'],
      ['NVDA?'],
      Array.from({ length: 51 }, (_, i) => 'AAA' + i),
    ])
      expect(() => file({ ...raw, watchlist: { ...list, symbols } })).toThrow()
    expect(() => file({ ...raw, watchlist: { ...list, private: 1 } })).toThrow()
    expect(() => parseItem(text + ' '.repeat(65536))).toThrow()
    expect(() => parseItem('["' + '☀'.repeat(25000) + '"]')).toThrow()
    expect(() =>
      parseItem(
        '{"format":"orbit.watchlist","version":1,"watchlist":{"name":"A","symbols":["Q"],"__proto__":{}}}',
      ),
    ).toThrow()
    expect(Object.hasOwn({}, 'symbols')).toBe(false)
  })
  it('caps and revalidates tab history, recovers good rows and never echoes file metadata', () => {
    expect(
      parseHistory(
        [
          null,
          { ...row, id: 'a', text: '{}' },
          { ...row, id: 'b', at: Infinity },
          { ...row, id: 'z', action: 'Submitted' },
          { ...row, filename: 'private' },
          row,
        ],
        row.at,
      ),
    ).toEqual([{ at: row.at, id: row.id, item: parseItem(text), action: 'Imported' }])
    expect(parseHistory([row], row.at - 1)).toEqual([])
    expect(
      parseHistory(Array.from({ length: 100 }, (_, i) => ({ ...row, id: String(i) }))),
    ).toHaveLength(maxHistory)
    expect(
      parseHistory(
        Array.from({ length: 100 }, (_, i) => ({ ...row, id: String(i), text: text.padEnd(65536) })),
      ),
    ).toHaveLength(8)
  })
})
