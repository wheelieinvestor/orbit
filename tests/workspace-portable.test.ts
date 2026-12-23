import { it, expect, describe } from 'vitest'
import { defaultWorkspace } from '../src/lib/store.ts'
import { exportPortable, parsePortable, readPortable } from '../src/components/workspacePortable.ts'

const envelope = () => JSON.parse(exportPortable(defaultWorkspace()))
describe('workspace file v1', () => {
  it('round-trips the supported layout and lists without serializing unrelated state at any depth', () => {
    const original = defaultWorkspace()
    original.layout = 'Three stacked'
    original.dense = true
    original.classic = true
    original.columns = ['bid', 'ask']
    original.sort = { key: 'bid', direction: -1 }
    original.panes[2].group = 2
    original.panes[1].session = 'extended'
    original.activeList = 'Daily'
    original.watchlists = [
      { name: 'Daily', symbols: ['AMD', 'NVDA'] },
      { name: 'Empty', symbols: [] },
    ]
    Object.assign(original, {
      account: 'EXCLUDED',
      notes: 'EXCLUDED',
      source: 'EXCLUDED',
      key: 'EXCLUDED',
    })
    for (const obj of [original.sort, original.panes[1], original.sizes, original.watchlists[0]])
      Object.assign(obj, { other: 'EXCLUDED' })
    const text = exportPortable(original)
    expect(text).not.toContain('EXCLUDED')
    const result = parsePortable(text)
    for (const k of ['links', 'group', 'symbol', 'tab', 'account', 'notes', 'source', 'key'])
      expect(result).not.toHaveProperty(k)
    expect(result).toMatchObject({
      classic: true,
      dense: true,
      layout: 'Three stacked',
      columns: ['bid', 'ask'],
      sort: { key: 'bid', direction: -1 },
      activeList: 'Daily',
      watchlists: [
        { name: 'Daily', symbols: ['AMD', 'NVDA'] },
        { name: 'Empty', symbols: [] },
      ],
    })
    expect(result.panes[1].session).toBe('extended')
    expect(result.panes[2].group).toBe(2)
    const raw = JSON.parse(text)
    expect(
      parsePortable(
        JSON.stringify({ workspace: raw.workspace, format: raw.format, version: raw.version }),
      ),
    ).toEqual(result)
  })
  it('supports the upper bounds and verifies the UTF-8 file on read', async () => {
    const w = defaultWorkspace()
    w.watchlists = Array.from({ length: 24 }, (_, i) => ({
      name: 'X'.repeat(34) + i,
      symbols: Array.from({ length: 50 }, (_, j) => 'A' + String(i * 50 + j).padStart(9, '0') + '.ABCD'),
    }))
    w.activeList = w.watchlists[23].name
    const result = await readPortable(new File([exportPortable(w)], 'workspace.json'))
    expect(result.watchlists).toEqual(w.watchlists)
  })
  it('rejects unknown, missing, nested and prototype fields', () => {
    const raw = envelope()
    const w = raw.workspace
    for (const field of [raw, w, w.watchlists[0], w.sizes, w.sort, w.panes[0]]) {
      expect(() =>
        parsePortable(JSON.stringify(raw, (_k, v) => (v === field ? { ...field, other: 'data' } : v))),
      ).toThrow()
    }
    expect(() =>
      parsePortable(JSON.stringify(raw).replace('"workspace":', '"__proto__":{},"workspace":')),
    ).toThrow()
    expect(() => parsePortable(JSON.stringify({ ...raw, version: 2 }))).toThrow()
    expect(() => parsePortable(JSON.stringify({ ...raw, format: 'other' }))).toThrow()
    delete w.panes[0].interval
    expect(() => parsePortable(JSON.stringify(raw))).toThrow()
  })
  it('rejects invalid settings rather than repairing or clipping', () => {
    const raw = envelope()
    const w = raw.workspace
    const invalid = [
      { sideWidth: 431 },
      { sideWidth: 227 },
      { sideWidth: '228' },
      { classic: 1 },
      { layout: 'Unknown' },
      { sizes: { x: 29, y: 50 } },
      { sizes: { x: 30, y: 71 } },
      { columns: ['last', 'last'] },
      { sort: { key: 'ask', direction: 1 } },
      { sort: { key: 'manual', direction: 0 } },
      { panes: w.panes.slice(0, 3) },
      ...['interval', 'session', 'group', 'pinned'].map((k) => ({
        panes: [{ ...w.panes[0], [k]: 'bad!' }, ...w.panes.slice(1)],
      })),
      { benchmark: 'INVALID' },
      { activeList: 'Unknown' },
      { watchlists: [] },
      {
        watchlists: Array.from({ length: 25 }, (_, i) => ({ name: 'X' + i, symbols: [] })),
        activeList: 'X0',
      },
      ...['leaders', 'Q'.repeat(37), 'A\u202eB', 'A\nB', ''].map((name) => ({
        watchlists: [...w.watchlists, { name, symbols: [] }],
      })),
      ...[['AMD', 'AMD'], ['INVALID!'], Array.from({ length: 51 }, (_, i) => 'T' + i)].map(
        (symbols) => ({ watchlists: [{ name: 'Leaders', symbols }] }),
      ),
    ]
    for (const patch of invalid)
      expect(() => parsePortable(JSON.stringify({ ...raw, workspace: { ...w, ...patch } }))).toThrow()
  })
  it('rejects malformed JSON, invalid encoding and oversized bytes before parsing', async () => {
    expect(() => parsePortable('{')).toThrow()
    expect(() => parsePortable('🦊'.repeat(20000))).toThrow(/64 KiB/)
    await expect(readPortable({ size: 65537 } as File)).rejects.toThrow(/64 KiB/)
    await expect(readPortable(new File([new Uint8Array([255])], 'x.json'))).rejects.toThrow(/UTF-8/)
  })
})
