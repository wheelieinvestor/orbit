import { expect, it } from 'vitest'
import { overviewPoints, overviewWindow, selectWindow } from '../src/charts/navigator.ts'
import { exportDisplay, parseDisplay } from '../src/desktop/displayFile.ts'
import { readSettings } from '../src/charts/settings.ts'

it('seeks bar centres without changing the chart zoom or losing the right-hand gap', () => {
  const view = overviewWindow({ from: 849.5, to: 1002.5 }, 1000, 3)!
  expect(view).toMatchObject({ first: 850, last: 999, width: 153, full: false })
  expect(view.seek(848.5)).toEqual({ from: 848.5, to: 1001.5 })
  expect(view.seek(-Infinity)).toEqual({ from: -0.5, to: 152.5 })
  expect(view.seek(Infinity)).toEqual({ from: 849.5, to: 1002.5 })
  expect(overviewWindow({ from: -1, to: 110 }, 100, 0)?.full).toBe(true)
  expect(overviewWindow({ from: -0.5, to: 9.5 }, 10, 4)?.full).toBe(true)
  expect(overviewWindow({ from: 9, to: 12 }, 10, 30)?.seek(1000)).toEqual({ from: 8.5, to: 11.5 })
  expect(overviewWindow({ from: NaN, to: 1 }, 2, 0)).toBe(null)
  expect(overviewWindow(null, 0, 0)).toBe(null)
})

it('allows reverse selection and clamps short, missing and overshooting drags', () => {
  expect(selectWindow(15, 4, 20)).toEqual({ from: 3.5, to: 14.5 })
  expect(selectWindow(99, 100, 20)).toEqual({ from: 16.5, to: 19.5 })
  expect(selectWindow(-10, 3.8, 20)).toEqual({ from: -0.5, to: 3.5 })
  expect(selectWindow(1, 4, 2)).toBe(null)
  expect(selectWindow(0, Infinity, 10)).toBe(null)
})

it('keeps peaks, troughs, endpoints and flat runs in a bounded overview', () => {
  const bars = (values: number[]) =>
    values.map((close, i) => ({ time: i + 1, close, high: close, low: close, open: close, volume: 1 }))
  expect(overviewPoints(bars([10]))).toBe('0,18 1000,18')
  expect(overviewPoints(bars([2, 4, 1, 2]), 1)).toBe(
    '125.00,23.00 375.00,3.00 625.00,33.00 875.00,23.00',
  )
  expect(overviewPoints(bars([2, 2]))).toBe('250.00,18.00 750.00,18.00')
  expect(overviewPoints(bars([1, NaN]))).toBe('')
  expect(overviewPoints(bars(Array(20000).fill(4))).split(' ').length).toBeLessThanOrEqual(1602)
})

it('reads old display files, round-trips enabled panes and rejects non-boolean settings', () => {
  const json = exportDisplay('demo', {
    getItem: (key) =>
      key === 'current:charts:v1:demo-0' ? JSON.stringify({ appearance: { navigator: true } }) : null,
    setItem: () => {},
    removeItem: () => {},
  })
  const parsed = parseDisplay(json)
  expect(parsed.panes.map((p) => p.settings.appearance.navigator)).toEqual([true, false, false, false])
  const old = JSON.stringify(parsed, (k, v) => (k === 'navigator' ? undefined : v))
  expect(parseDisplay(old).panes.every((p) => !p.settings.appearance.navigator)).toBe(true)
  expect(() => parseDisplay(json.replace('"navigator":true', '"navigator":"true"'))).toThrow()
  expect(() => parseDisplay(old.replace('"hollow":false', '"hidden":false'))).toThrow()
  expect(readSettings({ appearance: { navigator: 1 } }).appearance.navigator).toBe(false)
})
