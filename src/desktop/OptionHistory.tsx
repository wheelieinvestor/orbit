import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, History } from 'lucide-react'
import type { OptionContract, Source } from '../../shared/model.ts'
import { tradingDay } from '../../shared/sessions.ts'
import {
  bases,
  breakEvenPrice,
  compare,
  historyIssue,
  intrinsic,
  marks,
  parseSeries,
  priorDay,
  type Basis,
  type Direction,
  type Finding,
  type HistoryDay,
  type HistoryResponse,
  type Series,
} from '../../shared/optionHistory.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { chainOptions, client, get, useExpirations } from '../lib/data.ts'
import { money, time, timestamp, tone, unitPrice } from '../lib/format.ts'
import './optionHistory.css'
import { historyMatches, listedSeries, type HistoryLeg } from './historyStrategy.ts'
import { AddHistoryLeg, HistoryStrategy, type LegPicker } from './HistoryStrategy.tsx'
import { OptionPremiumChart } from './OptionPremiumChart.tsx'
import { simulatedSamples } from './optionSamples.ts'

const ok = <T,>(data: T): Finding<T> => ({ status: 'ready', data })
const warning = (result: Finding<unknown>) =>
  result.status === 'restricted'
    ? 'Restricted'
    : result.status === 'unavailable'
      ? 'Unavailable'
      : result.status === 'missing'
        ? 'No record'
        : ''
const count = (n?: number | null) => (n == null ? '—' : n.toLocaleString('en-US'))
function simulated(
  option: Pick<OptionContract, 'symbol' | 'strike' | 'last'>,
  from: string,
  to: string,
): HistoryResponse {
  const day = (date: string): HistoryDay => {
    const index = +date.slice(-2)
    const round = (n: number) => Math.max(0.01, Math.round(100 * n) / 100)
    const anchor = Math.max(0.12, option.last ?? 0.12)
    const open = round(anchor * (1 + 0.25 * Math.cos(index + option.strike))),
      close = round(anchor * (1 + 0.22 * Math.sin(index + option.strike)))
    const now = Date.parse(date + 'T20:58:00Z')
    return {
      date,
      samples: simulatedSamples(date, open, close, now),
      bar: ok({
        open,
        close,
        low: round(Math.min(open, close) * 0.86),
        high: round(Math.max(open, close) * 1.14),
        volume: 348 + index * 77,
      }),
      trade: ok({ time: now, price: close, size: 3 }),
      quote: ok({
        time: now - 3000,
        bid: round(close * 0.96),
        ask: round(close * 1.04),
        bidSize: 12,
        askSize: 10,
      }),
    }
  }
  return {
    source: 'demo',
    contract: option.symbol,
    from,
    to,
    days: from === to ? [day(from)] : [day(from), day(to)],
    checked: Date.parse('2026-12-17T20:42:00Z') / 1000,
  }
}
// Fictional examples use only contract identity and selected past dates.
// A manually entered code gets the same fixture as the listed equivalent.
function strategyExample(leg: HistoryLeg) {
  const series = parseSeries(leg.code)!
  const anchor = Math.max(
    0.1,
    series.strike * 0.011 +
      (series.right === 'Put' ? 0.31 : 0.15) +
      Number(series.expiry.slice(-2)) * 0.01,
  )
  return simulated({ symbol: series.code, strike: series.strike, last: anchor }, leg.from, leg.to)
}
function Day({ day }: { day: HistoryDay }) {
  const { date, bar, quote, trade } = day,
    b = bar.data,
    q = quote.data,
    t = trade.data
  return (
    <section className="oh-day">
      <h3>
        {date}
        <span>Daily premium</span>
      </h3>
      {b ? (
        <div className="oh-ohlc">
          {(['Open', 'High', 'Low', 'Close', 'Volume'] as const).map((name, i) => (
            <span key={name}>
              {name}
              <b>{i === 4 ? count(b.volume) : unitPrice([b.open, b.high, b.low, b.close][i])}</b>
            </span>
          ))}
        </div>
      ) : (
        <p className="oh-subtle">Daily prices · {warning(bar)}</p>
      )}
      <div className="oh-tick">
        <span>Last sampled trade</span>
        {t ? (
          <>
            <b>
              {unitPrice(t.price)} × {count(t.size)}
            </b>
            <time>{time(t.time / 1000)} ET</time>
          </>
        ) : (
          <span>{warning(trade)}</span>
        )}
      </div>
      <div className="oh-tick">
        <span>Bid / ask</span>
        {q ? (
          <>
            <b>
              {unitPrice(q.bid)} / {unitPrice(q.ask)}
            </b>
            <time>{time(q.time / 1000)} ET</time>
          </>
        ) : (
          <span>{warning(quote)}</span>
        )}
      </div>
      {q && (
        <div className="oh-tick">
          <span>Bid / ask size</span>
          <b>
            {count(q.bidSize)} / {count(q.askSize)}
          </b>
          {q.bid !== null && q.ask !== null && q.bid > q.ask && <time>Crossed</time>}
        </div>
      )}
    </section>
  )
}
function rangeLabel(n: number) {
  return (n > 0 ? '+' : '') + unitPrice(n)
}
// The dates change the pricing sample. Keep comparison inputs in the
// contract-keyed form so fetching a new sample cannot discard user edits.
function useComparison(series: Series, factor: number | undefined) {
  const [direction, side] = useState<Direction>('Long')
  const [preferredBasis, select] = useState<Basis>('Close to close')
  const [quantity, size] = useState('1'),
    [multiplier, multiply] = useState(factor ? String(factor) : ''),
    [fee, cost] = useState('0')
  const [spot, setSpot] = useState(String(series.strike))
  return {
    direction,
    side,
    preferredBasis,
    select,
    quantity,
    size,
    multiplier,
    multiply,
    fee,
    cost,
    spot,
    setSpot,
  }
}
function Simulation({
  result,
  series,
  inputs,
}: {
  result: HistoryResponse
  series: Series
  inputs: ReturnType<typeof useComparison>
}) {
  const {
    direction,
    side,
    preferredBasis,
    select,
    quantity,
    size,
    multiplier,
    multiply,
    fee,
    cost,
    spot,
    setSpot,
  } = inputs
  const basis = result.days.length === 1 ? 'Open to close' : preferredBasis
  const spec = {
    direction,
    quantity: Number(quantity),
    multiplier: Number(multiplier),
    fee: fee.trim() ? Number(fee) : NaN,
  }
  const values = marks(result.days, basis, direction)
  const output = values ? compare(values, spec) : null
  const unit = values ? (direction === 'Long' ? 1 : -1) * (values.exit - values.entry) : null
  const atExpiry = intrinsic(series, spot.trim() ? Number(spot) : NaN)
  const projection =
    values && atExpiry !== null ? compare({ entry: values.entry, exit: atExpiry }, spec) : null
  const breakEven = values && output ? breakEvenPrice(series, values.entry, spec) : null
  const range = Math.max(series.strike * 0.12, (values?.entry ?? 0) * 1.75)
  const samples = [-1, -0.5, 0, 0.5, 1].map((x) => {
    const spot = series.strike + x * (x < 0 ? Math.min(series.strike, range) : range),
      exit = intrinsic(series, spot)
    const net = values && exit !== null ? compare({ entry: values.entry, exit }, spec)?.net : null
    return { spot, net }
  })
  const scale = Math.max(0.01, ...samples.map((p) => Math.abs(p.net ?? 0)))
  const adjusted = /\d/.test(series.root)
  return (
    <section className="oh-result">
      <h3>
        Paper comparison<span>Hypothetical · No orders</span>
      </h3>
      <div className="oh-fields">
        <label>
          Position
          <select value={direction} onChange={(e) => side(e.target.value as Direction)}>
            <option>Long</option>
            <option>Short</option>
          </select>
        </label>
        <label>
          Price basis
          <select value={basis} onChange={(e) => select(e.target.value as Basis)}>
            {bases.map((name) => (
              <option key={name} disabled={result.days.length === 1 && name !== 'Open to close'}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Contracts
          <input
            type="number"
            min={1}
            max={10000}
            step={1}
            value={quantity}
            onChange={(e) => size(e.target.value)}
          />
        </label>
        <label>
          Multiplier
          <input
            type="number"
            min={1}
            max={10000}
            step={1}
            placeholder="Enter"
            value={multiplier}
            onChange={(e) => multiply(e.target.value)}
          />
        </label>
        <label>
          Fee / contract / side
          <input
            type="number"
            min={0}
            max={10000}
            step="any"
            value={fee}
            onChange={(e) => cost(e.target.value)}
          />
        </label>
      </div>
      {basis === 'Bid / ask' && (
        <p className="oh-note">
          Long entries use the ask and exits use the bid. Short entries use the bid and exits use the
          ask. Displayed size does not guarantee a fill.
        </p>
      )}
      <div className="oh-values">
        <span>
          Entry premium<b>{unitPrice(values?.entry)}</b>
        </span>
        <span>
          Exit premium<b>{unitPrice(values?.exit)}</b>
        </span>
        <span>
          Gross / unit<b className={tone(unit)}>{unit === null ? '—' : rangeLabel(unit)}</b>
        </span>
        <span>
          Total fees<b>{money(output?.fees)}</b>
        </span>
        <span>
          Paper P/L<b className={tone(output?.net)}>{money(output?.net)}</b>
        </span>
      </div>
      {!values ? (
        <p className="oh-note oh-warn">
          The selected basis needs two valid marks. Choose another basis or different dates.
        </p>
      ) : !output ? (
        <p className="oh-note oh-warn">
          Confirm a positive whole contract count and multiplier, and a nonnegative fee. Check the
          contract specifications.
        </p>
      ) : null}
      {values && output && !adjusted && (
        <>
          <h3>
            Expiration scenario<span>Standard deliverable only</span>
          </h3>
          <div className="oh-scenario">
            <div className="oh-sim-vals">
              <label>
                Underlying at expiry
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={spot}
                  onChange={(e) => setSpot(e.target.value)}
                />
              </label>
              <span>
                Intrinsic / unit <b>{unitPrice(atExpiry)}</b>
              </span>
              <span>
                Expiry P/L <b className={tone(projection?.net)}>{money(projection?.net)}</b>
              </span>
              <span>
                Break-even <b>{breakEven !== null && breakEven >= 0 ? unitPrice(breakEven) : '—'}</b>
              </span>
            </div>
            <div className="oh-samples" role="group" aria-label="Expiration scenarios">
              {samples.map(({ spot: mark, net }, i) => (
                <button
                  key={i}
                  onClick={() => setSpot(String(+mark.toFixed(4)))}
                  aria-pressed={Math.abs(mark - Number(spot)) < 0.000051}
                >
                  <span>{unitPrice(mark)}</span>
                  <i>
                    {net != null && (
                      <em
                        className={tone(net)}
                        style={{
                          width: (Math.abs(net) / scale) * 50 + '%',
                          left: (net < 0 ? 50 - (Math.abs(net) / scale) * 50 : 50) + '%',
                        }}
                      />
                    )}
                  </i>
                  <b className={tone(net)}>{money(net)}</b>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <p className="oh-note">
        {adjusted
          ? 'Use the verified contract terms for adjusted roots. Expiration scenarios are disabled. '
          : 'An expiration scenario uses intrinsic value at the chosen underlying price. '}
        Fees apply on both sides. No actual fills, liquidity, margin, early exercise, assignment or
        settlement are modeled.
      </p>
    </section>
  )
}
function HistoryForm({
  source,
  series,
  option,
  chartOnly = false,
}: {
  source: Source
  series: Series
  option?: OptionContract
  chartOnly?: boolean
}) {
  const today = source === 'demo' ? '2026-12-17' : tradingDay(Date.now() / 1000)
  const end = priorDay(today)
  const [from, start] = useState(chartOnly ? end : priorDay(end)),
    [exit, finish] = useState(end)
  const to = chartOnly ? from : exit
  const [submitted, submit] = useState('')
  const [chartSession, resetChart] = useState(0)
  useEffect(() => {
    if (source !== 'aries') return
    const forget = () => resetChart((session) => session + 1)
    window.addEventListener('aries:disconnect', forget)
    return () => window.removeEventListener('aries:disconnect', forget)
  }, [source])
  const inputs = useComparison(series, option?.multiplier ?? undefined)
  const problem =
    historyIssue(series, from, to, today) ||
    (source === 'demo' && from < '2026-12-01' ? 'The simulated date window is December 1–16, 2026.' : '')
  const key = new URLSearchParams({ contract: series.code, from, to }).toString()
  const query = useQuery({
    queryKey: ['market', source, 'option-history', key],
    enabled: false,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (problem || source !== 'aries') throw Error('Use a connected Aries session.')
      const reply = await get<HistoryResponse>('option-history?' + key, signal)
      if (!historyMatches(reply, source, { code: series.code, from, to }))
        throw Error('The history response did not match this contract or date.')
      return reply
    },
  })
  useEffect(() => {
    if (!submitted || source !== 'aries') return
    const stop = () =>
      void client.cancelQueries({
        queryKey: ['market', source, 'option-history', submitted],
        exact: true,
      })
    const cancel = () => {
      stop()
      submit('')
    }
    const hidden = () => {
      if (
        document.hidden &&
        client.isFetching({ queryKey: ['market', source, 'option-history', submitted], exact: true })
      )
        cancel()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', cancel)
    window.addEventListener('aries:disconnect', cancel)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('aries:disconnect', cancel)
      stop()
    }
  }, [source, submitted])
  const data = problem
    ? null
    : source === 'demo'
      ? option
        ? simulated(option, from, to)
        : null
      : submitted === key && !query.isFetching && !query.isError
        ? query.data
        : null
  const max = series.expiry < end ? series.expiry : end
  const manual = !option
  // Keep preferences and date-specific assumptions local to this contract while
  // dates change. An invalid, loading or mismatched response has no visible plot.
  const chart = (
    <OptionPremiumChart
      key={chartSession}
      series={series}
      source={source}
      data={data}
      startOpen={chartOnly}
    />
  )
  return (
    <>
      <div className="oh-contract">
        <strong>
          {series.root} · {series.expiry} · {unitPrice(series.strike)} {series.right}
        </strong>
        <code>{series.code}</code>
        {manual && <span>Manual series</span>}
      </div>
      <form
        className="oh-fields oh-dates"
        onSubmit={(event) => {
          event.preventDefault()
          if (!document.hidden && source === 'aries' && !problem && !query.isFetching) {
            submit(key)
            void query.refetch()
          }
        }}
      >
        <label>
          {chartOnly ? 'History date' : 'Entry date'}
          <input
            type="date"
            max={max}
            value={from}
            onChange={(e) => {
              submit('')
              start(e.target.value)
            }}
          />
        </label>
        {!chartOnly && (
          <>
            <label>
              Exit date
              <input
                type="date"
                max={max}
                value={to}
                onChange={(e) => {
                  submit('')
                  finish(e.target.value)
                }}
              />
            </label>
            <button
              type="button"
              disabled={!from}
              onClick={() => {
                submit('')
                finish(from)
              }}
            >
              Same day
            </button>
            {series.expiry < end && (
              <button
                type="button"
                onClick={() => {
                  const last = priorDay(
                    new Date(Date.parse(series.expiry) + 86400000).toISOString().slice(0, 10),
                  )
                  submit('')
                  start(priorDay(last))
                  finish(last)
                }}
              >
                End at expiry
              </button>
            )}
          </>
        )}
        {source === 'aries' && (
          <button className="oh-primary" type="submit" disabled={!!problem || query.isFetching}>
            <History size={14} />
            {query.isFetching ? 'Loading…' : 'Load history'}
          </button>
        )}
        {query.isFetching && (
          <button type="button" onClick={() => submit('')}>
            Cancel history
          </button>
        )}
      </form>
      {chartOnly && chart}
      {problem ? (
        <p className="oh-note oh-warn" role="status">
          {problem}
        </p>
      ) : source === 'aries' && submitted === key && query.error ? (
        <p role="alert" className="oh-note oh-warn">
          {query.error.message}
        </p>
      ) : data ? (
        <>
          <div className="oh-days">
            {data.days.map((d) => (
              <Day key={d.date} day={d} />
            ))}
          </div>
          <p className="oh-note">
            {source === 'demo'
              ? 'Simulated example · These prices, ticks and sizes are fictional.'
              : 'Aries · Checked ' +
                timestamp(data.checked) +
                '. The newest matching ticks from each sample can differ from the daily close.'}
          </p>
        </>
      ) : (
        <p role="status" className="oh-note">
          {query.isFetching
            ? 'Checking the selected dates…'
            : chartOnly
              ? 'Choose a past session and load history for this exact contract. Records depend on coverage and permissions.'
              : 'Choose past trading dates, then load the exact contract. Records depend on coverage and permissions.'}
        </p>
      )}
      {!chartOnly && chart}
      {!chartOnly && data && <Simulation result={data} series={series} inputs={inputs} />}
    </>
  )
}
export function StrikeHistory({ option, source }: { option: OptionContract; source: Source }) {
  const series = listedSeries(option)
  return series ? (
    <HistoryForm
      key={source + '/' + series.code}
      option={option}
      source={source}
      series={series}
      chartOnly
    />
  ) : (
    <p role="status" className="oh-note oh-warn">
      This listing does not identify one historical contract.
    </p>
  )
}
function Current({ source, selected, quotes, picker }: DiscoveryProps & { picker?: LegPicker }) {
  const expiries = useExpirations(source, selected)
  const [chosen, setExpiry] = useState(''),
    [type, right] = useState<'call' | 'put'>('call'),
    [code, choose] = useState('')
  const options = expiries.error ? [] : (expiries.data?.data ?? [])
  const expiry = options.includes(chosen) ? chosen : (options[0] ?? '')
  const chain = useQuery({
    ...chainOptions(source, selected, expiry),
    refetchInterval: false,
    refetchOnWindowFocus: false,
    staleTime: 120000,
  })
  const rows = useMemo(
    () =>
      chain.error
        ? []
        : (chain.data?.data ?? [])
            .filter(
              (c) =>
                c.underlying === selected &&
                c.expiration === expiry &&
                c.type === type &&
                !!listedSeries(c),
            )
            .sort((a, b) => a.strike - b.strike || a.symbol.localeCompare(b.symbol)),
    [selected, expiry, type, chain.data, chain.error],
  )
  const spot = quotes.get(selected)?.last
  const near = spot
    ? rows.reduce<OptionContract | undefined>(
        (best, item) =>
          !best || Math.abs(item.strike - spot) < Math.abs(best.strike - spot) ? item : best,
        undefined,
      )
    : rows[0]
  // Pin the initial series. A move across an ATM boundary must not change the
  // contract while its history is being read or a paper position is edited.
  useEffect(() => {
    if (!code && near) choose(near.symbol)
  }, [code, near])
  const active = code ? rows.find((c) => c.symbol === code) : near
  const series = parseSeries(active?.symbol)
  const error = expiries.error ?? chain.error
  return (
    <>
      <div className="oh-fields">
        <label>
          Listed expiration
          <select
            disabled={!options.length}
            value={expiry}
            onChange={(e) => {
              setExpiry(e.target.value)
              choose('')
            }}
          >
            {options.map((day) => (
              <option key={day}>{day}</option>
            ))}
          </select>
        </label>
        <label>
          Right
          <select
            value={type}
            onChange={(e) => {
              right(e.target.value as 'call' | 'put')
              choose('')
            }}
          >
            <option value="call">Call</option>
            <option value="put">Put</option>
          </select>
        </label>
        <label>
          Strike
          <select
            disabled={!active}
            value={active?.symbol ?? ''}
            onChange={(e) => choose(e.target.value)}
          >
            {rows.map((item) => (
              <option key={item.symbol} value={item.symbol}>
                {unitPrice(item.strike)} · {parseSeries(item.symbol)?.root}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!spot || !near} onClick={() => choose(near?.symbol ?? '')}>
          Nearest strike
        </button>
      </div>
      {error ? (
        <p role="alert" className="oh-note oh-warn">
          {error.message} {source === 'aries' && 'You can enter a contract code directly.'}
        </p>
      ) : active && series ? (
        picker ? (
          <AddHistoryLeg picker={picker} series={series} multiplier={active.multiplier} />
        ) : (
          <HistoryForm key={series.code} source={source} series={series} option={active} />
        )
      ) : (
        <p role="status" className="oh-note">
          {expiries.isFetching || chain.isFetching
            ? 'Loading listed contracts…'
            : 'No listed contracts available. Choose another symbol or series.'}
        </p>
      )}
    </>
  )
}
function Manual({ picker }: { picker?: LegPicker }) {
  const [raw, edit] = useState('')
  const series = parseSeries(raw)
  return (
    <>
      <div className="oh-fields">
        <label>
          OCC contract
          <input
            className="oh-code"
            value={raw}
            placeholder="AAPL251219C00150000"
            maxLength={32}
            spellCheck={false}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => edit(e.target.value.toUpperCase())}
          />
        </label>
        <span>Use the exact series, including expired contracts. The code sets its own underlying.</span>
      </div>
      {series ? (
        picker ? (
          <AddHistoryLeg picker={picker} series={series} />
        ) : (
          <HistoryForm key={series.code} source="aries" series={series} />
        )
      ) : (
        <p className="oh-note" role="status">
          {raw ? 'Check the code. ' : ''}Use root + YYMMDD + C or P + eight strike digits in thousandths.
          An O: prefix is optional.
        </p>
      )}
    </>
  )
}
function Workspace(props: DiscoveryProps) {
  const [manual, enter] = useState(false)
  const [strategy, build] = useState(false)
  const { source, selected, onOpen } = props
  return (
    <section className="oh-root" aria-label="thinkBack">
      <header>
        <h2>thinkBack</h2>
        <span>{source === 'demo' ? 'Simulated example' : 'Aries · Historical options'}</span>
        <button type="button" onClick={() => onOpen(selected, 'Options')}>
          {selected} chain <ArrowUpRight size={14} />
        </button>
      </header>
      <div className="oh-mode">
        <div role="group" className="hs-modes" aria-label="Comparison mode">
          <button
            aria-pressed={!strategy}
            onClick={() => {
              build(false)
              if (source === 'demo') enter(false)
            }}
          >
            Single contract
          </button>
          <button aria-pressed={strategy} onClick={() => build(true)}>
            Strategy · 2–4 legs
          </button>
        </div>
        {(source === 'aries' || strategy) && (
          <div role="group" aria-label="Contract source">
            <button aria-pressed={!manual} onClick={() => enter(false)}>
              Current chain
            </button>
            <button aria-pressed={manual} onClick={() => enter(true)}>
              Enter OCC code
            </button>
          </div>
        )}
        <span>
          {manual
            ? 'Historical availability varies by contract.'
            : 'The current chain selects a contract. Historical prices apply to that exact series only.'}
        </span>
      </div>
      <HistoryStrategy
        source={source}
        active={strategy}
        renderDay={(day) => <Day day={day} key={day.date} />}
        example={strategyExample}
      >
        {(picker) => (manual ? <Manual picker={picker} /> : <Current {...props} picker={picker} />)}
      </HistoryStrategy>
    </section>
  )
}
export function OptionHistory(props: DiscoveryProps) {
  return <Workspace key={props.source + '/' + props.selected} {...props} />
}
