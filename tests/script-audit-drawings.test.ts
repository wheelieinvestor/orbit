import { appendCommand, commentLines, snippets } from '../src/strategy/scriptEdits.ts'
import { describe, it, expect, vi } from 'vitest'
import { study, examples, signalAt } from '../src/strategy/script.ts'
import { formulaGroup, readLibrary } from '../src/strategy/formulas.ts'
import { ink } from '../src/strategy/studyDisplay.ts'
import { cloudPaths, eventsByBar, eventJump, captionLayout } from '../src/strategy/displayGeometry.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
import { scan } from '../src/strategy/scan.ts'
import { makeRule, observeStudy } from '../src/strategy/alertRules.ts'

const start = Date.parse('2026-12-16T14:30:00Z') / 1000
const data = [10, 11, 12, 9, 8, 15].map((close, i) => ({
  open: 10,
  high: Math.max(10, close) + 1,
  low: Math.min(10, close) - 1,
  close,
  time: start + i * 60,
  volume: 400 + i,
}))
const read = (code: string, bars = data) => study(code, bars, '1m')
const formula = (code: string) => ({ id: 'abc', name: 'My signal', code, favorite: false })
const visuals = (code: string) => read(code).display!
const raw = 'plot scan=close > open;enter=scan;exit=close < open;'
const drawings =
  'AddCloud(open,close);AddLabel(yes,AsDollars(HighestAll(close)));AddChartBubble(scan,close,"Up");AddVerticalLine(GetLastMonth()==GetMonth(),"Month");scan.Hide();'

describe('Bounded text, colors and annotations', () => {
  it('retains original capitalization, delimiters and supported escapes, including across comments', () => {
    const source =
      'AddLabel(yes, "Report #1; \\"ABC\\" \\\\ X\\nLine Two",Color.CYAN); # "not a string\n' +
      'AddLabel(yes, "Gross " + AsDollars(12345.678) + " " + AsPercent(0.1245),CreateColor(10,40,250),Location.BOTTOM_RIGHT,FontSize.VERY_LARGE,"row ownership"=yes);'
    const result = visuals(source)
    expect(result.labels).toEqual([
      {
        text: 'Report #1; "ABC" \\ X\nLine Two',
        color: '#00FFFF',
        location: 'top_left',
        own: false,
        size: 11,
      },
      {
        text: 'Gross $12,345.68 12.45%',
        color: '#0A28FA',
        location: 'bottom_right',
        own: true,
        size: 18,
      },
    ])
    expect(ink('#FFFFFF')).toBe('#000')
    expect(ink('#000000')).toBe('#fff')
    expect(readLibrary(JSON.stringify([formula(source)]))[0].code).toBe(source)
  })
  it('chooses the last label value, respects visibility and never interprets markup', () => {
    const d = visuals(
      'AddLabel(no,"Quiet");AddLabel(close>open, Concat("<img src=x> ",AsText(1/3, NumberFormat.THREE_DECIMAL_PLACES)), if close>open then Color.GREEN else Color.RED);AddLabel(yes, if close > open then "Rising" else "Falling");AddLabel(yes, AsText(-23.5, NumberFormat.DOLLAR));AddLabel(yes, "N " + BarNumber() + " / " + AsText(5));',
    )
    expect(d.labels.map((l) => l.text)).toEqual(['<img src=x> 0.333', 'Rising', '-$23.50', 'N 6 / 5.00'])
    expect(d.labels[0].color).toBe('#00FF00')
    expect(visuals('AddLabel(yes,AsPercent(Double.NaN));').labels[0].text).toBe('N/A')
    expect(
      visuals('AddLabel(yes,"' + 'a'.repeat(110) + '" + "' + 'b'.repeat(70) + '")').labels[0].text,
    ).toHaveLength(160)
  })
  it('accepts only already-declared colors and prevents recursive assignment', () => {
    const r = read(
      'DefineGlobalColor("Down",CreateColor(green=30,blue=70,red=90)); plot p=close;p.DefineColor("Up",Color.CYAN); p.SetDefaultColor(GetColor(-11)); p.AssignValueColor(if close > open then p.Color("Up") else GlobalColor("Down")); AssignPriceColor(p.TakeValueColor()); AddLabel(yes, "Trend",p.TakeValueColor());AssignBackgroundColor(if close>open then Color.UPTICK else Color.CURRENT);',
    )
    expect(r.plots[0].color).toBe('#ae8bf5')
    expect(r.plots[0].valueColor?.(4)).toBe('#5A1E46')
    expect(r.display?.priceColor?.(5)).toBe('#00FFFF')
    expect(r.display?.labels[0].color).toBe('#00FFFF')
    expect(r.display?.background).toBe('#038000')
    expect(read('plot p=close;p.AssignValueColor(p.TakeValueColor());').plots[0].valueColor?.(0)).toBe(
      '#efbf47',
    )
  })
  it('splits the cloud on a sign change and never bridges missing bars', () => {
    const c = visuals('AddCloud(if close==9 then Double.NaN else close,open,Color.GREEN,Color.RED,yes);')
      .clouds[0]
    expect(c).toMatchObject({ above: '#00FF00', below: '#FF0000', border: true })
    const pts = cloudPaths(c, 0, (v) => v)
    expect(pts.above).not.toContain('NaN')
    expect(pts.above).not.toContain('3.5 ')
    expect(pts.below).not.toContain('3.5 ')
    expect(pts.above).toContain('4.7857 10')
    expect(pts.below).toContain('4.7857 10')
    const gap = cloudPaths(
      { ...c, first: new Float64Array([1, 1, NaN, 1, 1]), second: new Float64Array(5) },
      0,
      (v) => v,
    )
    expect(gap.above.split('M')).toHaveLength(3)
    expect(gap.below).toBe('')
  })
  it('keeps all marker times, skips warm-up prices and samples captions independently', () => {
    const d = visuals(
      'AddChartBubble(yes, high[1], "H " + AsText(high[1]),Color.LIME, no);AddVerticalLine(close crosses above open,"Cross",Color.YELLOW,Curve.POINTS);',
    )
    expect(d.markers[0].text(1)).toBe('H 11.00')
    const events = eventsByBar(d.markers, 0, data.length)
    expect([...events.keys()]).toEqual([1, 2, 3, 4, 5])
    expect(events.get(1)).toHaveLength(2)
    expect(events.get(5)).toHaveLength(2)
    expect(eventJump([...events.keys()], 1, -1)).toBe(5)
    expect(eventJump([...events.keys()], 5, 1)).toBe(1)
    expect(captionLayout(events, 3, 0, 6, 120).map((c) => c.index)).toContain(3)
    expect(captionLayout(events, 3, 0, 6, 120).length).toBeLessThan(5)
    expect(eventsByBar(d.markers, 4, 6).size).toBe(2)
  })
  it('excludes hidden lines without changing plot order, palette or numeric results', () => {
    const code =
      'plot first=high;first.Hide();plot second=low;second.HideBubble();second.HideTitle();plot third=close;third.SetHiding(close>open);AddLabel(yes,"Actual " + AsDollars(close), Color.LIME);'
    const g = formulaGroup(formula(code), data, 'auto', '1m')!
    expect(g.lines).toHaveLength(1)
    expect(g.lines[0]).toMatchObject({ title: 'second', color: '#ae8bf5', hideTitle: true })
    expect(g.labels?.[0].text).toBe('Actual $15.00')
    expect(read(code).plots[1].hideBubble).toBe(true)
    const firstBar = formulaGroup(formula(code), data.slice(0, 1), 'price', '1m')!
    expect(firstBar.lines.map((l) => l.title)).toEqual(['second', 'third'])
    expect(formulaGroup(formula('plot x=close;x.Hide()'), data)).toBeNull()
    expect(formulaGroup(formula('declare lower;AddLabel(yes,"Text");'), data, 'lower')?.id).toBe(
      'formula-upper',
    )
    expect(formulaGroup(formula(examples['Trend cloud']), data)?.advanced).toBe(true)
  })
})

describe('The annotation environment cannot supply signals or future information', () => {
  it('uses the last available day and extremes of each replay prefix only inside drawings', () => {
    const d = [...data, { ...data[4], time: Date.parse('2027-01-04T14:30:00Z') / 1000 }]
    const code =
      'AddLabel(yes, GetLastYear()+"-"+GetLastMonth()+"-"+GetLastDay());AddLabel(yes,HighestAll(close)+" "+LowestAll(close));'
    expect(read(code, d).display!.labels.map((x) => x.text)).toEqual(['2027-1-4', '15 8'])
    expect(read(code, d.slice(0, 3)).display!.labels.map((x) => x.text)).toEqual([
      '2026-12-350',
      '12 10',
    ])
    expect(read('AddLabel(yes,HighestAll(Double.NaN));').display?.labels[0].text).toBe('N/A')
    for (let i = 1; i <= data.length; i++) {
      const bars = data.slice(0, i)
      const baseline = simulate(bars, raw, initial, '1m'),
        annotated = simulate(bars, raw + drawings, initial, '1m')
      expect(annotated.trades).toEqual(baseline.trades)
      expect(annotated.equity).toEqual(baseline.equity)
      expect(signalAt(annotated.series, i - 1)).toEqual(signalAt(baseline.series, i - 1))
    }
  })
  it('retains numeric scans and alert crossings even when the plot is hidden', async () => {
    const code = 'plot scan=close > open;' + drawings
    const present = vi.fn()
    await scan(
      ['ABC'],
      { code, settings: initial },
      new AbortController().signal,
      async () => data,
      present,
      false,
      0,
      '1m',
    )
    expect(present.mock.calls[0][0]).toMatchObject({ signal: 'Match', plot: 1 })
    const rule = makeRule(
      {
        symbol: 'ABC',
        interval: '1m',
        code,
        direction: 'above',
        index: 0,
        threshold: 0,
        duration: 15,
        repeat: true,
      },
      [],
      0,
      'sample',
    )
    const base = observeStudy(rule, data.slice(0, 1), 1)
    expect(observeStudy(base.rule, data.slice(0, 2), 2).event?.side).toBe('above')
    const readBars = vi.fn(async () => data)
    await expect(
      scan(
        ['ABC'],
        { code: 'AddLabel(yes,"Only")', settings: initial },
        new AbortController().signal,
        readBars,
        vi.fn(),
        false,
        0,
        '1m',
      ),
    ).rejects.toThrow('numeric plot')
    expect(readBars).not.toHaveBeenCalled()
  })
  it.each([
    'plot x=HighestAll(close);',
    'AddLabel(yes,HighestAll(close));plot x=LowestAll(low);',
    'AddCloud(low,high);enter=GetLastYear();exit=yes;',
    'def day=GetLastDay();AddLabel(yes,day);',
    'plot x=GetLastMonth();',
    'plot x=AsDollars(close);',
    'plot x="text";',
    'AddLabel(yes,"text\\t")',
    'AddLabel(yes,"text);',
    'AddLabel(yes,"x\u202E")',
    'AddLabel(yes,"' + 'x'.repeat(161) + '")',
    'AddChartBubble(no,0,"a",Color.constructor);',
    'AddCloud(open,close,"red");',
    'AddLabel(yes, "A", CreateColor(-1, 50, 90))',
    'AddLabel(yes, "A", CreateColor(0,257,3))',
    'AddLabel(yes,"B",CreateColor(1.2,2,3));',
    'AddLabel(yes,"C",GlobalColor("Late"));',
    'AddLabel(yes, "A", Color.RED, Location.UNKNOWN)',
    'AddLabel(yes, "A", Color.BLUE, size=FontSize.UNKNOWN)',
    'AddLabel(yes, AsText(close, NumberFormat.PRICE))',
    'AddCloud(low,high,showBorder=close)',
    'AddChartBubble(yes,high,"Hi", up=yes, up=no);',
    'plot p=close;p.Hide();p.Hide();',
    'plot p=close;p.SetPaintingStrategy(PaintingStrategy.constructor);',
    'plot p=close;p.DefineColor("A",Color.RED);p.DefineColor("A",Color.LIME);',
    'AddCloud(high,low);'.repeat(4),
    'AddLabel(yes,"text");'.repeat(9),
    'AddVerticalLine(yes);'.repeat(9),
    'AddLabel(yes,' + 'Concat("a",'.repeat(12) + '"b"' + ')'.repeat(12) + ')',
  ])('refuses %s even with no data', (code) => expect(() => read(code, [])).toThrow())
})

describe('Chart rendering controls, assertions and editing', () => {
  it('can change style, connect gaps and paint a gradient without changing the observed values', () => {
    const r = read(
      'plot signed=close-open; signed.AssignNormGradientColor(3, Color.RED, Color.GREEN); plot hi=if close>open then high else Double.NaN;hi.EnableApproximation();SetChartType(ChartType.HEIKIN_ASHI);',
    )
    const color = r.plots[0].valueColor!
    expect([color(0), color(1), color(2), color(3), color(4), color(5)]).toEqual([
      '#808000',
      '#00FF00',
      '#00FF00',
      '#FF0000',
      '#FF0000',
      '#00FF00',
    ])
    expect(r.display?.chartType).toBe('heikin_ashi')
    expect(r.plots[1].approximate).toBe(true)
    expect([...r.plots[1].values]).toEqual([NaN, 12, 13, NaN, NaN, 16])
    const long = Array.from({ length: 2500 }, (_, j) => ({
      ...data[j % data.length],
      time: start + 60 * j,
      close: Math.sin(j / 3) * 3,
    }))
    const gradient = read('plot p=close;p.AssignNormGradientColor(9,Color.BLACK,Color.WHITE);', long)
      .plots[0].valueColor!
    const colors = long.map((b, j) => {
      const window = long.slice(Math.max(0, j - 8), j + 1).map((x) => x.close)
      const ratio =
        b.close > 0 ? b.close / Math.max(...window) : b.close < 0 ? -b.close / Math.min(...window) : 0
      const v = Math.round((255 * (16 + Math.round(16 * ratio))) / 32)
      const expected = '#' + v.toString(16).padStart(2, '0').toUpperCase().repeat(3)
      if (gradient(j) !== expected) throw Error('Bad gradient at ' + j)
      return expected
    })
    expect(new Set(colors).size).toBeLessThanOrEqual(33)
  })
  it('preserves fills, sizing and decisions when changing the displayed price series', () => {
    const r = simulate(data, raw, initial, '1m')
    for (const style of ['BAR', 'CANDLE', 'CANDLE_TREND', 'HEIKIN_ASHI', 'LINE', 'AREA']) {
      const view = simulate(data, raw + 'SetChartType(ChartType.' + style + ');', initial, '1m')
      expect(view.trades).toEqual(r.trades)
      expect(view.equity).toEqual(r.equity)
      expect(view.series.display?.chartType).toBe(style.toLowerCase())
    }
    expect(visuals('HidePricePlot(); plot p=close;').hidePrice).toBe(true)
    expect(visuals('HidePricePlot(no);plot p=close;').hidePrice).toBe(false)
  })
  it('validates numeric assertions on an empty history before any reads', async () => {
    const code =
      'input fast=5;input slow=3;\nAssert(fast < slow and fast > 0, "Choose a faster period");plot p=close;'
    expect(() => read(code, [])).toThrow('Line 2 · Choose a faster period')
    expect(() => read(code.replace('fast=5', 'fast=1'), [])).not.toThrow()
    const readBars = vi.fn(async () => data)
    await expect(
      scan(
        ['ABC'],
        { code, settings: initial },
        new AbortController().signal,
        readBars,
        vi.fn(),
        false,
        0,
        '1m',
      ),
    ).rejects.toThrow('faster')
    expect(readBars).not.toHaveBeenCalled()
  })
  it('leaves adjoining lines, indentation and blank lines intact when toggling a selected block', () => {
    const source = 'plot a=close;\n  plot b=high;\n\nplot c=low;'
    const range = commentLines(source, source.indexOf('b='), source.indexOf('plot c'))
    expect(range.code).toBe('plot a=close;\n  # plot b=high;\n\nplot c=low;')
    expect(commentLines(range.code, range.start, range.end).code).toBe(source)
    for (const snippet of snippets.values()) {
      const edit = appendCommand('plot p=high', snippet)
      expect(edit.code.slice(edit.start, edit.end)).toBe(snippet)
      expect(read(edit.code).plots[0].name).toBe('p')
    }
  })
  it.each([
    'plot p=close;p.AssignNormGradientColor(251,Color.GREEN,Color.RED)',
    'plot p=close;p.EnableApproximation();p.EnableApproximation();',
    'SetChartType(ChartType.CANDLE);SetChartType(ChartType.BAR);',
    'SetChartType(ChartType.OTHER);',
    'Assert(close>0,"No quote");plot x=close;',
    'Assert(1/0);plot x=close;',
    'Assert(0,"Invalid");plot x=close;',
    'Assert(1,close);plot x=close;',
  ])('refuses unsupported settings on empty history %s', (code) =>
    expect(() => read(code, [])).toThrow(),
  )
})
