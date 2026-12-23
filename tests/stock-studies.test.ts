import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { demoBars, DEMO_TIME } from '../src/fixtures/demo.ts'
import { patternHistoryLimit, scanPause } from '../src/discovery/patternHistory.ts'
import {
  defaultStudy,
  studyPlan,
  studyReading,
  runStudies,
  studyNames,
  studyBatch,
  type StudyConfig,
  type Reading,
} from '../src/discovery/stockStudies.ts'

const at = (stamp: string) => Date.parse(stamp + 'Z') / 1000
const open = at('2026-12-17T14:30')
const bar = (time: number, close: number, volume: number | null = 10): Bar => ({
  time,
  open: close,
  close,
  low: close - 1,
  high: close + 1,
  volume,
})
const config: StudyConfig = {
  ...defaultStudy,
  interval: '5m',
  kind: 'custom',
  code: 'plot value = close;',
  threshold: '50',
  comparison: 'up',
}
const read = (bars: Bar[], patch: Partial<StudyConfig> = {}, ceiling = DEMO_TIME) =>
  studyReading('AMD', studyPlan({ ...config, ...patch }), bars, ceiling)

describe('Stock Hacker study filters', () => {
  it('uses the bounded chart interpreter for every built-in and single-plot study', () => {
    for (const kind of Object.keys(studyNames) as StudyConfig['kind'][]) {
      const r = read(demoBars('AMD', '1d', 'regular'), { ...defaultStudy, kind })
      expect(r.value, kind).toBeTypeOf('number')
      expect(r.end, kind).toBe(at('2026-12-16T12:00'))
    }
    const bars = Array.from({ length: 350 }, (_, i) => bar(open + i * 60, i + 2))
    const row = read(bars, { interval: '1m', comparison: 'above' })
    expect(row.start).toBe(bars[bars.length - patternHistoryLimit].time)
    expect(row.value).toBe(351)
    expect(row.match).toBe(true)
  })
  it('computes percentages and lagged volume using the requested number of previous bars', () => {
    const bars = [bar(open, 40, 10), bar(open + 300, 60, 30), bar(open + 600, 50, 40)]
    const pair = { length: '2', comparison: 'above' as const, threshold: '1' }
    expect(read(bars, { ...pair, kind: 'volume' })).toMatchObject({ value: 2, match: true })
    expect(read(bars, { ...pair, kind: 'change' })).toMatchObject({ value: 25, match: true })
    expect(read(bars, { ...pair, kind: 'sma' })).toMatchObject({ value: 55, match: true })
    expect(read(bars.slice(-2), { ...pair, kind: 'volume' }).match).toBeUndefined()
    expect(read([...bars, bar(open + 900, 55, null)], { ...pair, kind: 'volume' }).match).toBeUndefined()
    expect(
      read(
        bars.map((b) => ({ ...b, volume: 0 })),
        { ...pair, kind: 'volume' },
      ).match,
    ).toBeUndefined()
  })
  it('filters strict levels and requires a real last-bar cross, including equality on the prior bar', () => {
    const pair = [bar(open, 50), bar(open + 300, 51)]
    expect(read(pair)).toMatchObject({ prior: 50, value: 51, match: true })
    expect(read(pair, { comparison: 'down' }).match).toBe(false)
    expect(read(pair, { comparison: 'either' }).match).toBe(true)
    expect(read([...pair, bar(open + 600, 52)]).match).toBe(false)
    expect(read([...pair, bar(open + 600, 49)], { comparison: 'down' }).match).toBe(true)
    expect(read([pair[0]], { comparison: 'below' }).match).toBe(false)
    expect(read([pair[0]], { comparison: 'above' }).match).toBe(false)
    expect(read(pair, { code: 'plot condition = close < 20;', comparison: 'nonzero' }).match).toBe(false)
    expect(read(pair, { code: 'plot condition = close > 20;', comparison: 'nonzero' }).match).toBe(true)
  })
  it('declines to classify missing, forming, malformed or nonadjacent bars as a crossing', () => {
    const r = read([bar(open, 49), bar(open + 300, 60)], {}, open + 599)
    expect(r).toMatchObject({ issue: 'No prior value', value: 49, end: open })
    expect(r.match).toBeUndefined()
    expect(read([bar(open, 49), bar(open + 600, 60)])).toMatchObject({ issue: 'Gap before last bar' })
    expect(read([bar(open, 49), bar(open, 60)]).issue).toBe('Invalid bars')
    expect(read([{ ...bar(open, 49), low: 51 }]).issue).toBe('Invalid bars')
    expect(read([bar(open, 49)], {}, open + 299).issue).toBe('No completed bars')
    expect(read([], {}, NaN).issue).toBe('Invalid clock')
  })
  it('respects segment boundaries, short bars, overnight continuity and early closes in extended hours', () => {
    const options = { session: 'extended', interval: '1h' } as const
    const pair = [bar(open - 1800, 50), bar(open, 60)]
    expect(read(pair, options, open + 3600).match).toBe(true)
    expect(read(pair, { interval: '1h' }, open + 3600).issue).toBe('No prior value')
    expect(read(pair, options, open + 3599).issue).toBe('No prior value')
    const morning = at('2026-12-17T09:00')
    expect(read([bar(morning - 9 * 3600, 40), bar(morning, 60)], options).match).toBe(true)
    expect(read([bar(morning - 10 * 3600, 40), bar(morning, 60)], options).issue).toBe(
      'Gap before last bar',
    )
    const close = at('2026-11-27T18:00')
    expect(
      read([bar(close - 1800, 49), bar(close, 51), bar(close + 4 * 3600, 45)], options),
    ).toMatchObject({ end: close, prior: 49, value: 51, match: true })
  })
  it('rejects extra plots, orders, invalid inputs, JavaScript and unsupported extended frames before reading history', async () => {
    const reader = vi.fn()
    for (const patch of [
      { kind: 'ema', length: '251' },
      { kind: 'rsi', length: '0' },
      { threshold: 'NaN' },
      { threshold: '1e400' },
      { session: 'extended', interval: '1d' },
      { session: 'extended', interval: '1w' },
      { code: 'plot a = close; plot b = high;' },
      { code: 'plot a = close; enter = close > 2; exit = close < 1;' },
      { code: 'plot a = window.prompt("exec");' },
      { code: 'plot a = close[-1];' },
    ] satisfies Partial<StudyConfig>[]) {
      await expect(
        runStudies(
          'demo',
          ['AMD'],
          { ...config, ...patch },
          DEMO_TIME,
          new AbortController().signal,
          reader,
          vi.fn(),
          { next: 0 },
        ),
      ).rejects.toThrow()
    }
    expect(reader).not.toHaveBeenCalled()
  })
})

describe('requested history batches', () => {
  afterEach(() => vi.useRealTimers())
  const signal = () => new AbortController().signal
  const pair = [bar(open, 49), bar(open + 300, 51)]
  it('bounds symbols, skips unsupported sessions, and pins history to the earlier timestamp', async () => {
    const reader = vi
      .fn()
      .mockResolvedValueOnce({ bars: pair, at: open + 599 })
      .mockResolvedValueOnce({ bars: pair, at: open + 600 })
    const seen: Reading[] = []
    const push = (r: Reading) => seen.push(r)
    for (const invalid of [
      [],
      ['AMD', 'AMD'],
      ['../AMD'],
      Array.from({ length: studyBatch + 1 }, (_, i) => 'S' + i),
    ]) {
      await expect(
        runStudies('demo', invalid, config, DEMO_TIME, signal(), reader, push, { next: 0 }),
      ).rejects.toThrow()
    }
    expect(reader).not.toHaveBeenCalled()
    await runStudies(
      'demo',
      ['SPX', 'AMD'],
      { ...config, session: 'extended' },
      DEMO_TIME,
      signal(),
      reader,
      push,
      { next: 0 },
    )
    await runStudies('demo', ['NVDA'], config, open + 599, signal(), reader, push, { next: 0 })
    expect(reader).toHaveBeenCalledTimes(2)
    expect(reader).toHaveBeenNthCalledWith(1, 'demo', 'AMD', '5m', expect.any(AbortSignal), 'extended')
    expect(seen.map((r) => r.issue)).toEqual(['No extended session', 'No prior value', 'No prior value'])
  })
  it('paces across batches and aborts a pending wait without publishing extra rows', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const pace = { next: 0 }
    const reader = vi.fn().mockResolvedValue({ bars: pair, at: DEMO_TIME })
    const publish = vi.fn()
    const go = (symbols: string[]) =>
      runStudies('aries', symbols, config, DEMO_TIME, controller.signal, reader, publish, pace)
    await go(['NVDA'])
    const next = go(['AMD', 'TSLA'])
    await vi.advanceTimersByTimeAsync(scanPause - 1)
    expect(reader).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(reader).toHaveBeenCalledTimes(2)
    controller.abort()
    await expect(next).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(2 * scanPause)
    expect(publish).toHaveBeenCalledTimes(2)
    expect(reader).toHaveBeenCalledTimes(2)
  })
  it('drops stale responses and stops immediately on limits or data failures', async () => {
    const controller = new AbortController(),
      publish = vi.fn()
    const late = vi.fn(async () => {
      controller.abort()
      return { bars: pair, at: DEMO_TIME }
    })
    await expect(
      runStudies('demo', ['NVDA', 'AMD'], config, DEMO_TIME, controller.signal, late, publish, {
        next: 0,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(late).toHaveBeenCalledTimes(1)
    for (const [message, expected] of [
      ['HTTP 429', 'Request limit reached'],
      ['provider offline', 'History unavailable'],
    ]) {
      const reader = vi.fn().mockRejectedValue(Error(message))
      await expect(
        runStudies('aries', ['NVDA', 'AMD'], config, DEMO_TIME, signal(), reader, publish, { next: 0 }),
      ).rejects.toThrow(expected)
      expect(reader).toHaveBeenCalledTimes(1)
    }
    expect(publish).not.toHaveBeenCalled()
  })
})
