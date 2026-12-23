import { marketName } from '../../shared/model.ts'
import { useState } from 'react'
import { CandlestickChart, ChevronDown } from 'lucide-react'
import type { HistoryResponse, Series } from '../../shared/optionHistory.ts'
import type { Source } from '../../shared/model.ts'
import {
  chartSamples,
  premiumSources,
  sampleBars,
  sampleIntervals,
  sampleModel,
  type PremiumSource,
  type SampleInterval,
} from './optionSamples.ts'
import { PremiumPlot, type VolumeMode } from './PremiumPlot.tsx'
import './optionPremium.css'

interface Assumptions {
  spot: string
  iv: string
  interest: string
}
const blank: Assumptions = { spot: '', iv: '', interest: '' }
export function OptionPremiumChart({
  series,
  data,
  source,
  startOpen = false,
}: {
  series: Series
  data: HistoryResponse | null | undefined
  source: Source
  startOpen?: boolean
}) {
  const [expanded, toggle] = useState(startOpen)
  const [choice, selectDay] = useState('')
  const [price, selectPrice] = useState<PremiumSource>('Last')
  const [minutes, interval] = useState<SampleInterval>(source === 'demo' ? 30 : 0)
  const [volume, display] = useState<VolumeMode>('Separate')
  const [extended, extend] = useState(false)
  const [shade, highlight] = useState(true)
  const [open, anchor] = useState(true)
  const [studies, setStudies] = useState(false)
  const [showOi, setOi] = useState(false)
  const [showTheo, setTheo] = useState(false)
  const [byDate, store] = useState<Record<string, Assumptions>>({})
  if (!data) return null
  const day = data.days.find((d) => d.date === choice) ?? data.days[data.days.length - 1]
  const { trades, quotes } = chartSamples(day)
  const inputs = byDate[day.date] ?? blank
  function edit(key: keyof Assumptions, value: string) {
    store((old) => ({ ...old, [day.date]: { ...(old[day.date] ?? blank), [key]: value } }))
  }
  const allowOi = studies && showOi && volume !== 'Hidden'
  const oi =
    allowOi && /^\d+$/.test(inputs.interest) && Number.isSafeInteger(+inputs.interest)
      ? +inputs.interest
      : null
  const allowTheo = studies && showTheo && !/\d/.test(series.root)
  const bars = expanded
    ? sampleBars(day, { price, minutes, extended, atOpen: open }).map((b) => ({
        ...b,
        theoretical:
          allowTheo && b.close !== null ? sampleModel(series, b.end, +inputs.spot, +inputs.iv) : null,
      }))
    : []
  const hasPrice = bars.some((b) => b.close !== null)
  const hasVolume = bars.some((b) => b.volume !== null)
  const kind = price === 'Last' ? day.trade : day.quote
  const none = price === 'Last' ? 'trade' : 'quote'
  const missing =
    kind.status === 'restricted'
      ? 'Access to this ' + none + ' sample is restricted.'
      : kind.status === 'unavailable'
        ? 'The ' + none + ' sample is unavailable.'
        : !extended && (price === 'Last' ? trades : quotes).length
          ? 'No eligible ' + price.toLowerCase() + ' prices during regular hours. Try extended hours.'
          : 'No eligible ' + price.toLowerCase() + ' prices in this sample.'
  return (
    <section className="oprem-root" aria-label="Option chart">
      <button
        type="button"
        className="oprem-toggle"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        <CandlestickChart size={15} />
        <b>Contract chart</b>
        <span>
          {day.date} · {trades.length} prints · {quotes.length} quotes
        </span>
        <ChevronDown size={15} />
      </button>
      {expanded && (
        <>
          <div className="oh-fields oprem-toolbar">
            {data.days.length > 1 && (
              <label>
                Chart session
                <select value={day.date} onChange={(e) => selectDay(e.target.value)}>
                  {data.days.map((d) => (
                    <option key={d.date}>{d.date}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Price type
              <select value={price} onChange={(e) => selectPrice(e.target.value as PremiumSource)}>
                {premiumSources.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Interval
              <select value={minutes} onChange={(e) => interval(+e.target.value as SampleInterval)}>
                {sampleIntervals.map((n) => (
                  <option key={n} value={n}>
                    {n ? n + ' min' : 'By timestamp'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Volume
              <select value={volume} onChange={(e) => display(e.target.value as VolumeMode)}>
                <option>Separate</option>
                <option>Overlay</option>
                <option>Hidden</option>
              </select>
            </label>
            <button type="button" aria-pressed={extended} onClick={() => extend(!extended)}>
              Extended hours
            </button>
            {extended ? (
              <button type="button" aria-pressed={shade} onClick={() => highlight(!shade)}>
                Highlight extended
              </button>
            ) : (
              minutes === 60 && (
                <button type="button" aria-pressed={open} onClick={() => anchor(!open)}>
                  Start at market open
                </button>
              )
            )}
            <button type="button" aria-pressed={studies} onClick={() => setStudies(!studies)}>
              Show studies
            </button>
          </div>
          {studies && (
            <div className="oh-fields oprem-assumptions">
              <button type="button" aria-pressed={showOi} onClick={() => setOi(!showOi)}>
                Open interest
              </button>
              {showOi &&
                (volume === 'Hidden' ? (
                  <span>Show volume to see the OI reference.</span>
                ) : (
                  <>
                    <label>
                      Session OI · contracts
                      <input
                        type="number"
                        step="1"
                        min="0"
                        inputMode="numeric"
                        value={inputs.interest}
                        placeholder="Manual"
                        onChange={(e) => edit('interest', e.target.value)}
                      />
                    </label>
                    {oi === null && <span>Enter a whole number for this date.</span>}
                  </>
                ))}
              <button type="button" aria-pressed={showTheo} onClick={() => setTheo(!showTheo)}>
                Theoretical price
              </button>
              {showTheo &&
                (!allowTheo ? (
                  <span>Model unavailable for potentially adjusted contracts.</span>
                ) : (
                  <>
                    <label>
                      Assumed spot
                      <input
                        type="number"
                        min="0"
                        step="any"
                        max="100000000"
                        inputMode="decimal"
                        placeholder="USD"
                        value={inputs.spot}
                        onChange={(e) => edit('spot', e.target.value)}
                      />
                    </label>
                    <label>
                      Assumed IV %
                      <input
                        type="number"
                        min="0"
                        max="1000"
                        step="any"
                        inputMode="decimal"
                        placeholder="Annual"
                        value={inputs.iv}
                        onChange={(e) => edit('iv', e.target.value)}
                      />
                    </label>
                    {!(
                      +inputs.spot > 0 &&
                      +inputs.spot <= 1e8 &&
                      +inputs.iv > 0 &&
                      +inputs.iv <= 1000
                    ) && <span>Use a positive spot up to $100M and annual IV up to 1,000%.</span>}
                  </>
                ))}
              <span>
                Session inputs stay in this view. Historical open interest is not in the tick data.
              </span>
            </div>
          )}
          {hasPrice ? (
            <PremiumPlot
              key={[day.date, price, minutes, extended, open].join('/')}
              bars={bars}
              price={price}
              volume={volume}
              oi={oi}
              shade={extended && shade}
            />
          ) : (
            <p className="oh-note oh-warn" role="status">
              {missing}
            </p>
          )}
          <div className="oprem-foot">
            <span>
              {data.source === 'demo' ? 'Simulated' : marketName(data.source)} · One ET session · Only
              observed intervals are spaced evenly. Point to a sample or use the arrow keys.
            </span>
            {price === 'Mark' && <span>Mark uses the midpoint of two usable sides of one quote.</span>}
            {volume !== 'Hidden' && (
              <span>
                {hasVolume
                  ? 'Volume counts sampled contracts only.'
                  : 'No prints match the displayed timestamps.'}
                {!minutes && price !== 'Last'
                  ? ' Select a minute interval to group prints with quotes.'
                  : ''}
              </span>
            )}
            {allowTheo && (
              <span className="oprem-theo">
                Model · European pricing at your fixed spot and IV, zero rates and dividends, through the
                assumed expiry close.
              </span>
            )}
            {allowOi && oi !== null && (
              <span className="oprem-oi">Dashed line · Manual OI on the sample volume scale.</span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
