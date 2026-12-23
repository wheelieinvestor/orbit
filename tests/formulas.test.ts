import { expect, it } from 'vitest'
import { formulaGroup, readLibrary, saveFormula, maxFormulas } from '../src/strategy/formulas.ts'
import { maxBars } from '../src/strategy/script.ts'
import { scan } from '../src/strategy/scan.ts'
import { initial } from '../src/strategy/backtest.ts'
const item = {
  id: 'alpha',
  name: 'Off high %',
  code: 'declare lower; plot price=close; plot pct=close/Highest(high,3);',
  favorite: false,
}
const sample = [1, 2, 3, 4, 5].map((p, i) => ({
  open: p,
  high: p + 1,
  low: p,
  close: p,
  volume: 50,
  time: i + 1,
}))
it('keeps formula identities, strips untrusted fields, rejects invalid scripts and duplicate names', () => {
  const existing = readLibrary(
    JSON.stringify([
      { ...item, account: 'not saved' },
      { ...item, id: 'beta' },
      { ...item, id: 'gamma', code: 'plot ex=window.location' },
      { ...item, id: 'delta', name: 'My anchor', favorite: true },
    ]),
  )
  expect(existing.map((x) => x.id)).toEqual(['delta', 'alpha'])
  expect(existing[1]).toEqual(item)
  expect(() => saveFormula(existing, { ...item, id: 'new' })).toThrow('another name')
  expect(() => saveFormula([], { ...item, code: 'plot a=close[-1]' })).toThrow()
  expect(readLibrary('[')).toEqual([])
  const many = Array.from({ length: maxFormulas + 1 }, (_, i) => ({
    ...item,
    id: 'id' + i,
    name: 'Rule ' + i,
  }))
  expect(readLibrary(JSON.stringify(many))).toHaveLength(maxFormulas)
  expect(() => saveFormula(many, item)).toThrow('full')
})
it('honors the pane, preserving alignment through replay and a truncated history window', () => {
  const output = formulaGroup(item, sample)!
  expect(output.id).toBe('formula-lower')
  expect([...output.lines[1].values]).toEqual([NaN, NaN, 3 / 4, 4 / 5, 5 / 6])
  expect(formulaGroup(item, sample.slice(0, 3), 'price')?.lines[1].values.at(-1)).toBe(3 / 4)
  expect(formulaGroup(item, sample, 'price')?.id).toBe('formula-upper')
  const many = Array.from({ length: maxBars + 1 }, (_, i) => ({ ...sample[0], time: i + 1 }))
  const vals = formulaGroup(item, many)!.lines[0].values
  expect(vals[0]).toBeNaN()
  expect(vals[1]).toBe(1)
  expect(formulaGroup({ ...item, code: 'enter=1;exit=0;' }, sample)).toBeNull()
})
it('scores the selected plot across symbols rather than always returning plot one', async () => {
  const values: number[] = []
  await scan(
    ['A', 'B'],
    { code: item.code, settings: initial },
    new AbortController().signal,
    async () => sample,
    (row) => values.push(row.plot!),
    false,
    1,
  )
  expect(values).toEqual([5 / 6, 5 / 6])
})
it('preserves validated plot colors when mounting an editor formula on a chart pane', () => {
  const result = formulaGroup(
    { ...item, code: 'plot data = close; data.SetDefaultColor(Color.CYAN);' },
    sample,
  )!
  expect(result.lines[0].color.toLowerCase()).toBe('#00ffff')
})
