import { describe, expect, it, vi } from 'vitest'
import { initial } from '../src/strategy/backtest.ts'
import { study } from '../src/strategy/script.ts'
import { scan, type ScanRow } from '../src/strategy/scan.ts'
import { quoteCell, quoteColors, quoteOutputs, exportQuoteNumbers } from '../src/strategy/quoteCells.ts'
const sample = Array.from({ length: 5 }, (_, i) => ({
  time: i + 1,
  open: i + 1,
  close: i + 2,
  high: i + 3,
  low: i + 1,
  volume: i < 4 ? 100 : null,
}))
const plot = { kind: 'plot', index: 0 } as const
const label = { kind: 'label' } as const
const cell = (script: string) => quoteCell(study(script, sample), 4, plot)
const text = (script: string) => quoteCell(study(script, sample), 4, label)
describe('custom column output', () => {
  it('uses the last available bar only and keeps colors local to the chosen plot', () => {
    const code =
      'plot p=close[1]; plot last=close; p.SetDefaultColor(Color.CYAN); last.AssignValueColor(if last>5 then Color.LIGHT_GREEN else Color.RED); AssignBackgroundColor(if close>5 then Color.DARK_GREEN else Color.DARK_RED); AddLabel(yes, "Value "+AsText(last), last.TakeValueColor());'
    const result = study(code, sample)
    expect(quoteOutputs(study(code, []))).toEqual(['p', 'last', 'First visible label'])
    expect(quoteCell(result, 4, plot)).toMatchObject({
      value: 5,
      text: '5',
      style: { color: '#00FFFF', backgroundColor: '#006400' },
    })
    expect(quoteCell(result, 4, { kind: 'plot', index: 1, digits: 4 })).toMatchObject({
      value: 6,
      text: '6.0000',
      style: { color: '#90EE72', backgroundColor: '#006400' },
    })
    expect(quoteCell(result, 4, label)).toMatchObject({
      value: 'Value 6.00',
      style: { color: '#90EE72' },
    })
    expect(quoteCell(result, -1, label)).toBeNull()
    expect(cell('plot missing = volume; AssignBackgroundColor(Color.DARK_RED)')).toBeNull()
    expect(cell('plot p=close; AssignBackgroundColor(Color.CURRENT)')?.style).toBeUndefined()
  })
  it('suppresses hidden, unavailable and blank text but allows chosen condition branches and literal text', () => {
    expect(text('AddLabel(yes,"Avg "+AsText(Average(close,10)));AddLabel(yes,"other")')).toBeNull()
    expect(text('AddLabel(yes,"V "+volume)')).toBeNull()
    expect(text('AddLabel(yes,if volume > 0 then "Large" else "Small")')).toBeNull()
    expect(text('AddLabel(no,"Empty");AddLabel(yes,"   ")')).toBeNull()
    expect(
      text(
        'AddLabel(no,"Hidden"); AddLabel(yes,if close>open then "N/A" else AsText(volume)); AddLabel(yes,"Other")',
      )?.text,
    ).toBe('N/A')
    expect(text('AddLabel(yes, "Q\\n Move " + AsText(close,"%1$.4f"))')?.value).toBe('Q Move 6.0000')
    expect(text('AddLabel(yes, "color: red; <img>")')?.text).toContain('<img>')
  })
  it('supports bounded decimal formatting, rejecting printf commands, dynamic widths and extra arguments', () => {
    for (let i = 0; i <= 8; i++)
      expect(text('AddLabel(yes,AsText(1/3,"%1$.' + i + 'f"));')?.value).toBe((1 / 3).toFixed(i))
    for (const bad of [
      '%f',
      '%1$.9f',
      '%1$.*f',
      '%1$.99999f',
      '%1$.4f%2$s',
      '%2$.2f',
      '%1$.2g',
      '0.00',
    ]) {
      expect(() => text('AddLabel(yes,AsText(close,"' + bad + '"))')).toThrow('fixed format')
    }
    expect(() => text('AddLabel(yes,AsText(close,"%1$.1f",100))')).toThrow()
  })
  it('never conveys raw CSS and maintains a 4.5:1 contrast threshold', () => {
    const luminance = (color: string) => {
      const raw =
        color.length === 4
          ? color
              .slice(1)
              .split('')
              .map((v) => v + v)
              .join('')
          : color.slice(1)
      const comp = [0, 2, 4]
        .map((i) => parseInt(raw.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * comp[0] + 0.7152 * comp[1] + 0.0722 * comp[2]
    }
    expect(quoteColors('red', 'url(unsafe)')).toBeUndefined()
    for (const fg of [undefined, '#FF0000', '#123456', '#102010', '#FFFFFF', '#000000', '#353535']) {
      for (const bg of ['#103020', '#767676', '#777777', '#797979', '#11FF11', '#FFFFFF', '#000000']) {
        const pair = quoteColors(fg, bg)!
        const a = luminance(pair.color),
          b = luminance(pair.backgroundColor)
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
  it('keeps display preferences separate from numeric values and excludes text from spreadsheet exports', () => {
    const n = quoteCell(study('plot score=1/3;', sample), 4, { ...plot, digits: 2 })
    expect(n?.text).toBe('0.33')
    const values = new Map([
      ['AAA', n],
      ['BBB', text('AddLabel(yes,"=A1+B1")')],
      ['CCC', null],
    ])
    expect(exportQuoteNumbers({ label: 'Title', textOutput: false, values })).toEqual(
      new Map([
        ['AAA', 1 / 3],
        ['BBB', null],
        ['CCC', null],
      ]),
    )
    expect(exportQuoteNumbers({ label: 'Label', textOutput: true, values })).toBeUndefined()
  })
  it('allows a label-only quote while keeping study scans numeric and the original number of reads', async () => {
    const rows: ScanRow[] = [],
      read = vi.fn(async (symbol: string) => (symbol === 'AAPL' ? sample : []))
    const code = 'AddLabel(yes,AsText(close, "%1$.4f"), Color.WHITE);'
    const run = (quote?: typeof label | typeof plot) =>
      scan(
        ['AAPL', 'MSFT'],
        { code, settings: initial, quote },
        new AbortController().signal,
        read,
        (r) => rows.push(r),
        false,
      )
    await expect(run()).rejects.toThrow('numeric plot')
    await expect(run(plot)).rejects.toThrow('valid quote output')
    expect(read).not.toHaveBeenCalled()
    await run(label)
    expect(read).toHaveBeenCalledTimes(2)
    expect(rows[0].cell?.text).toBe('6.0000')
    expect(rows[1].cell).toBeUndefined()
  })
})
