import { describe, expect, it } from 'vitest'
import {
  advance,
  flatten,
  fresh,
  parseTape,
  replayFillLimit,
  sampleTape,
  stage,
  type Instruction,
  type Tape,
} from '../src/tools/replay.ts'
import { eurUsd, fxAmount, fxCsv, fxReport } from '../src/tools/fxReport.ts'
import {
  priceTypes,
  replayNumber,
  replayPrices,
  replayScale,
  volumeAvailable,
} from '../src/tools/replayPrices.ts'

const start = '2026-12-17'
const end = '2026-12-18'
const at = Date.parse(start + 'T23:59:59.999Z')
const tape: Tape = {
  label: 'File · Currency replay',
  step: 1,
  multiplier: 2,
  ticks: [99, 103, 97, 94].map((bid, i) => ({
    time: at + i,
    venue: 'SIM',
    bids: [[bid, 45]],
    asks: [[bid + 1, 90]],
    trade: i === 1 ? [107, 8] : i === 3 ? [709, 170] : null,
  })),
}
const buy: Instruction = {
  side: 1,
  qty: 5,
  kind: 'Market',
  stop: 0,
  limit: 0,
  trail: 0,
  riskTicks: 0,
  targetTicks: 0,
}
function roundTrip() {
  const opening = stage(fresh(), tape, buy)
  const partial = stage(advance(opening, tape), tape, { ...buy, side: -1, qty: 2 })
  const reversal = stage(advance(partial, tape), tape, { ...buy, side: -1, qty: 4 })
  return flatten(reversal, tape)
}

describe('replay chart observations', () => {
  it('keeps the same prices and scales when future frames change', () => {
    const trimmed = { ...tape, ticks: tape.ticks.slice(0, 2) }
    for (const type of priceTypes) {
      const actual = replayPrices(tape, 1, type, 90)
      const known = replayPrices(trimmed, 1, type, 90)
      expect(actual).toEqual(known)
      expect(replayScale(actual, type)).toEqual(replayScale(known, type))
      expect(replayScale(actual, type).maxVolume).toBe(8)
    }
    for (const i of [-1, 0.1, 4, Infinity, NaN]) expect(replayPrices(tape, i, 'Last', 90)).toEqual([])
  })

  it('uses actual trade sizes only, skips missing trades and includes prints outside the spread', () => {
    const first = replayPrices(tape, 0, 'Last', 90)
    expect(first).toMatchObject([{ value: null, volume: null }])
    expect(replayScale(first, 'Last')).toEqual({ low: null, high: null, maxVolume: 0 })
    const recent = replayPrices(tape, 2, 'Last', 2)
    expect(recent.map((r) => r.value)).toEqual([107, null])
    expect(replayScale(recent, 'Last')).toEqual({ low: 107, high: 107, maxVolume: 8 })
    expect(replayScale(recent, 'Spread')).toEqual({ low: 97, high: 107, maxVolume: 8 })
    expect(replayScale(replayPrices(tape, 2, 'Bid', 90), 'Bid').high).toBe(103)
    expect(replayScale(replayPrices(tape, 2, 'Ask', 90), 'Ask').high).toBe(104)
    expect(priceTypes.filter((t) => volumeAvailable('forex', t))).toEqual(['Last'])
    expect(priceTypes.every((t) => volumeAvailable('futures', t))).toBe(true)
  })

  it('preserves odd half ticks, locked quotes and tiny currency amounts', () => {
    const raw = parseTape(
      JSON.stringify({
        ...tape,
        label: 'Currency replay',
        step: 0.00001,
        ticks: tape.ticks
          .slice(0, 2)
          .map((t, i) => ({ ...t, bids: [[1.00001, 5]], asks: [[i ? 1.00001 : 1.00002, 8]] })),
      }),
    )
    expect(replayPrices(raw, 1, 'Mark', 90).map((r) => replayNumber(r.value!))).toEqual([
      '1.000015',
      '1.00001',
    ])
    expect(fxAmount(-0.00001000000000001, true)).toBe('−$0.00001')
    expect(fxAmount(0.2, false)).toBe('0.20')
  })
})

describe('isolated simulated FX reports', () => {
  it('tracks same-frame fills in order, partial closes, reversals and the tape multiplier', () => {
    const sim = roundTrip()
    const report = fxReport(tape, sim, start, end)
    expect(
      report.fills.map((f) => [f.number, f.qty, f.closedUnits, f.positionAfter, f.realized]),
    ).toEqual([
      [1, 5, 0, 5, 0],
      [2, -2, 2, 3, 12],
      [3, -4, 3, -1, -18],
      [4, 1, 1, 0, -2],
    ])
    expect(report.realized).toBe(sim.realized)
    expect(report).toMatchObject({
      omitted: 0,
      bought: 6,
      sold: 6,
      closed: 6,
      realized: -8,
      unit: 'Tape units',
      days: [
        { day: start, count: 1, bought: 5, position: 5, realized: 0, running: 0 },
        { day: end, count: 3, sold: 6, position: 0, realized: -8, running: -8 },
      ],
    })
    expect(sim.fills.map((f) => f.number)).toEqual([4, 3, 2, 1])
  })

  it('uses inclusive UTC dates and preserves the actual cost of earlier entries', () => {
    const sim = roundTrip()
    const current = fxReport(tape, sim, end, end)
    expect(current).toMatchObject({ bought: 1, sold: 6, closed: 6, realized: -8 })
    expect(current.fills[0].realized).toBe(12)
    expect(fxReport(tape, sim, start, start).fills).toHaveLength(1)
    const before = fxReport(tape, { ...sim, cursor: 0 }, start, start)
    expect(before.realized).toBe(0)
    expect(before.fills).toHaveLength(1)
    expect(fxCsv(before, 'Fill detail')).not.toContain('Flatten')
  })

  it('excludes pending and rejected orders and tape prints; includes a filled linked exit only once', () => {
    const pending = stage(fresh(), tape, { ...buy, kind: 'Limit', limit: 50 })
    const rejected = stage(fresh(), tape, { ...buy, qty: 0 })
    for (const sim of [pending, rejected, advance(fresh(), tape), fresh()]) {
      const report = fxReport(tape, sim, start, start)
      expect(report.fills).toEqual([])
      expect(fxCsv(report, 'Daily P/L')).toBe('')
    }
    const filled = advance(stage(fresh(), tape, { ...buy, targetTicks: 3, riskTicks: 1 }), tape)
    const report = fxReport(tape, advance(filled, tape), end, end)
    expect(report.fills).toMatchObject([{ reason: 'Profit target', price: 103, realized: 30 }])
    expect(filled.bracket).toBeNull()
  })

  it('blocks impossible, inverted and unrevealed dates, without leaking aggregate P/L', () => {
    for (const [a, b] of [
      ['', end],
      ['2026-02-29', end],
      [end, start],
      [start, '2026-12-19'],
      [start, 'bad'],
    ]) {
      const report = fxReport(tape, roundTrip(), a, b)
      expect(report.error).toBeTruthy()
      expect(report.realized).toBe(0)
      expect(fxCsv(report, 'Fill detail')).toBe('')
    }
  })

  it('flags truncation and exports only the retained records', () => {
    let sim = fresh()
    for (let i = 0; i < replayFillLimit / 2 + 1; i++)
      sim = flatten(stage(sim, tape, { ...buy, qty: 1 }), tape)
    const report = fxReport(tape, sim, start, start)
    expect(report.fills).toHaveLength(replayFillLimit)
    expect(report.fills[0].number).toBe(3)
    expect(report.omitted).toBe(2)
    expect(report.realized).toBe(-500)
    expect(sim.realized).toBe(-502)
    expect(fxCsv(report, 'Fill detail').trimEnd().split('\r\n')).toHaveLength(501)
  })

  it('downloads numeric, chronological CSV, escapes text and never exports imported fields', () => {
    const untrusted = { ...tape, label: ' =SUM(A1,A2)"\r\n', private: 'ignore-me' }
    const report = fxReport(untrusted, roundTrip(), end, end)
    const csv = fxCsv(report, 'Fill detail')
    expect(csv).toContain(`"' =SUM(A1,A2)""  "`)
    expect(csv).not.toContain('ignore-me')
    expect(csv.trimEnd().split('\r\n')).toHaveLength(4)
    expect(csv).toContain(',2,2026-12-18T00:00:00.000Z,Sell,2,103,Market,2,3,12\r\n')
    expect(csv).toContain(',4,2026-12-18T00:00:00.001Z,Buy,1,98,Flatten,1,0,-2\r\n')
    expect(fxCsv(report, 'Daily P/L')).toContain(',2026-12-18,3,1,6,6,0,-8,-8\r\n')
    const fx = sampleTape(eurUsd, 1.08532, 0.00001, 1, at)
    expect(fxReport(fx, stage(fresh(), fx, buy), start, start).unit).toBe('USD')
  })
})
